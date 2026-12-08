#!/usr/bin/env python3
"""
Convierte listas de filtros con sintaxis Adblock Plus (EasyList, EasyPrivacy)
a reglas estáticas de declarativeNetRequest (Manifest V3) y a una hoja CSS
de ocultación genérica.

Diseño conservador (seguridad primero):
  * Solo se generan acciones "block" y "allow". Nunca "redirect",
    "modifyHeaders" ni "upgradeScheme".
  * Se descartan: scriptlets (##+js), redirecciones ($redirect/$rewrite),
    cabeceras CSP ($csp), $removeparam, $replace, ventanas emergentes ($popup),
    reglas de excepción de página completa ($document/$elemhide/$generichide),
    expresiones regulares y cualquier opción desconocida.
  * Se descartan excepciones (@@) globales que permitirían en todas partes un
    dominio que la propia lista bloquea (debilitan la privacidad).
  * La ocultación cosmética solo usa selectores CSS genéricos, sin JavaScript.

Uso:
  python3 -I convertir.py SALIDA_DIR easylist.txt:anuncios easyprivacy.txt:rastreadores
"""
import json
import re
import sys
from pathlib import Path

TYPE_MAP = {
    "script": "script", "image": "image", "stylesheet": "stylesheet", "css": "stylesheet",
    "object": "object", "xmlhttprequest": "xmlhttprequest", "xhr": "xmlhttprequest",
    "subdocument": "sub_frame", "frame": "sub_frame", "ping": "ping", "media": "media",
    "font": "font", "websocket": "websocket", "other": "other", "webrtc": "webrtc",
}
# Opciones que, si aparecen, hacen que la regla se descarte entera.
DROP_OPTS = {
    "popup", "popunder", "csp", "redirect", "redirect-rule", "rewrite", "removeparam",
    "replace", "header", "urltransform", "document", "doc", "elemhide", "ehide",
    "generichide", "ghide", "genericblock", "specifichide", "shide", "badfilter",
    "method", "to", "denyallow", "permissions", "cname", "inline-script",
    "inline-font", "empty", "mp4", "all", "sitekey", "strict1p", "strict3p",
    "header", "ipaddress", "uritransform", "jsonprune", "xmlprune", "reason",
}
HOST_RE = re.compile(r"^[a-z0-9.-]+\.[a-z0-9-]+$")
PLAIN_DOMAIN_RULE = re.compile(r"^\|\|([a-z0-9.-]+\.[a-z0-9-]+)\^$")
PRIO_BLOCK, PRIO_ALLOW, PRIO_IMPORTANT = 1, 2, 3

stats = {}


def bump(k):
    stats[k] = stats.get(k, 0) + 1


def parse_domains(value):
    inc, exc = [], []
    for d in value.split("|"):
        d = d.strip().lower()
        neg = d.startswith("~")
        d = d.lstrip("~")
        if not d or d.endswith(".*") or "*" in d or not HOST_RE.match(d) or not d.isascii():
            continue  # p. ej. "ebay.*": no representable en DNR
        (exc if neg else inc).append(d)
    return inc, exc


def parse_network(line):
    """Devuelve dict intermedio o None (y motivo en stats)."""
    allow = line.startswith("@@")
    body = line[2:] if allow else line
    pattern, opts = body, ""
    if "$" in body and not body.startswith("/"):
        pattern, opts = body.rsplit("$", 1)
    if pattern.startswith("/") and pattern.endswith("/") and len(pattern) > 2:
        bump("descartada: expresión regular")
        return None
    if not pattern.isascii() or not opts.isascii():
        bump("descartada: caracteres no ASCII")
        return None
    rule = {"allow": allow, "pattern": pattern, "types": set(), "not_types": set(),
            "party": None, "inc": [], "exc": [], "important": False, "case": False}
    had_domain_opt = False
    for o in filter(None, (x.strip() for x in opts.split(","))):
        neg = o.startswith("~")
        name, _, val = o.lstrip("~").partition("=")
        name = name.lower()
        if name in DROP_OPTS:
            bump(f"descartada: opción ${name}")
            return None
        if name in TYPE_MAP:
            (rule["not_types"] if neg else rule["types"]).add(TYPE_MAP[name])
        elif name in ("third-party", "3p"):
            rule["party"] = "firstParty" if neg else "thirdParty"
        elif name in ("first-party", "1p"):
            rule["party"] = "thirdParty" if neg else "firstParty"
        elif name in ("domain", "from"):
            had_domain_opt = True
            rule["inc"], rule["exc"] = parse_domains(val)
            if not rule["inc"] and any(d and not d.startswith("~") for d in val.split("|")):
                # tenía dominios positivos pero ninguno representable
                bump("descartada: dominios no representables")
                return None
        elif name == "important":
            rule["important"] = True
        elif name == "match-case":
            rule["case"] = True
        else:
            bump(f"descartada: opción desconocida ${name}")
            return None
    rule["scoped"] = had_domain_opt and bool(rule["inc"]) or rule["party"] == "firstParty"
    if pattern in ("", "*", "|", "||") and not rule["inc"]:
        bump("descartada: patrón vacío")
        return None
    return rule


def to_dnr(rule):
    cond = {}
    m = PLAIN_DOMAIN_RULE.match(rule["pattern"])
    if m and not rule["case"]:
        cond["requestDomains"] = [m.group(1)]
    elif rule["pattern"] not in ("", "*"):
        cond["urlFilter"] = rule["pattern"]
        cond["isUrlFilterCaseSensitive"] = rule["case"]
    if rule["types"]:
        cond["resourceTypes"] = sorted(rule["types"] - rule["not_types"])
        if not cond["resourceTypes"]:
            return None
    elif rule["not_types"]:
        cond["excludedResourceTypes"] = sorted(rule["not_types"] | {"main_frame"})
    if rule["party"]:
        cond["domainType"] = rule["party"]
    if rule["inc"]:
        cond["initiatorDomains"] = sorted(set(rule["inc"]))
    if rule["exc"]:
        cond["excludedInitiatorDomains"] = sorted(set(rule["exc"]))
    if rule["allow"]:
        action, prio = "allow", PRIO_ALLOW
    else:
        action, prio = "block", PRIO_IMPORTANT if rule["important"] else PRIO_BLOCK
    return {"priority": prio, "action": {"type": action}, "condition": cond}


def convert(path):
    rules, blocked_hosts, allows, css = [], set(), [], []
    for raw in Path(path).read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("!") or line.startswith("["):
            continue
        if "#" in line and re.search(r"#[@?$%+]*#|#@?\$\?#|#@?%#", line):
            if line.startswith("##") and not re.search(r"#[@?$%+]#", line[:4]):
                sel = line[2:]
                if (sel.isascii() and not re.search(r":-abp-|:has-text|:xpath|:upward|:remove|"
                                                    r":matches-|:min-text|:watch-attr|\{|\}|<|>>", sel)
                        and not sel.startswith("+js")):
                    css.append(sel)
                    bump("cosmética genérica: aceptada")
                    continue
            bump("descartada: cosmética específica de sitio o scriptlet")
            continue
        r = parse_network(line)
        if not r:
            continue
        if r["allow"]:
            allows.append(r)
            continue
        m = PLAIN_DOMAIN_RULE.match(r["pattern"])
        if m:
            blocked_hosts.add(m.group(1))
        rules.append(r)
    return rules, allows, blocked_hosts, css


def host_of(pattern):
    m = re.match(r"^\|\|([a-z0-9.-]+)", pattern)
    return m.group(1) if m else None


def covered(host, hosts):
    parts = host.split(".")
    return any(".".join(parts[i:]) in hosts for i in range(len(parts) - 1))


def build(out_dir, sources):
    out = Path(out_dir)
    (out / "reglas").mkdir(parents=True, exist_ok=True)
    report, all_css = {}, []
    dropped_allows = []
    for spec in sources:
        path, rid = spec.split(":")
        stats.clear()
        rules, allows, hosts, css = convert(path)
        all_css += css
        kept_allows = []
        for a in allows:
            h = host_of(a["pattern"])
            if not a["scoped"] and h and covered(h, hosts):
                dropped_allows.append(f"[{rid}] @@{a['pattern']}")
                bump("descartada: excepción global a dominio bloqueado")
                continue
            kept_allows.append(a)
        dnr = [d for d in (to_dnr(r) for r in rules + kept_allows) if d]
        # Fusionar reglas "||dominio^" con idénticas condiciones en una sola.
        merged, groups = [], {}
        for d in dnr:
            c = d["condition"]
            if "requestDomains" in c:
                key = json.dumps({**d, "condition": {k: v for k, v in c.items() if k != "requestDomains"}},
                                 sort_keys=True)
                groups.setdefault(key, set()).update(c["requestDomains"])
            else:
                merged.append(d)
        for key, doms in groups.items():
            d = json.loads(key)
            d["condition"]["requestDomains"] = sorted(doms)
            merged.append(d)
        # Quitar duplicados exactos y numerar.
        seen, final = set(), []
        for d in merged:
            k = json.dumps(d, sort_keys=True)
            if k not in seen:
                seen.add(k)
                final.append(d)
        for i, d in enumerate(final, 1):
            d["id"] = i
        (out / "reglas" / f"{rid}.json").write_text(json.dumps(final, separators=(",", ":")))
        report[rid] = {"fuente": Path(path).name, "reglas_dnr": len(final),
                       "dominios_bloqueados": len(hosts), "detalle": dict(sorted(stats.items()))}
    # CSS genérica: una regla por selector para que un selector inválido no anule a los demás.
    uniq = sorted(set(all_css))
    (out / "cosmetico.css").write_text("".join(f"{s}{{display:none!important}}\n" for s in uniq))
    report["cosmetico"] = {"selectores": len(uniq)}
    report["excepciones_globales_descartadas"] = dropped_allows
    return report


if __name__ == "__main__":
    rep = build(sys.argv[1], sys.argv[2:])
    print(json.dumps(rep, ensure_ascii=False, indent=1))
