#!/usr/bin/env python3
"""
Convierte las listas de filtros de ./listas (sintaxis Adblock Plus, uBlock
Origin y AdGuard) en lo que lleva dentro la extensión:

  reglas/<conjunto>.json   reglas estáticas de declarativeNetRequest
  ocultar/genericos.css    lo que se oculta en todas las webs
  ocultar/sensibles.css    lo mismo, pero con alguna web exceptuada
  ocultar/sitios.js        lo que se oculta solo en ciertas webs
  ocultar/cookies*.{css,js}  igual, para los avisos de cookies (opcional)
  ocultar/excepciones.js   en qué webs no entra cada hoja
  listas.js                fecha y tamaño de las listas, para enseñarlos

Diseño conservador (seguridad primero):
  * Solo se generan acciones "block" y "allow". Nunca "redirect",
    "modifyHeaders" ni "upgradeScheme".
  * Se descartan: scriptlets (##+js, #%#), redirecciones ($redirect/$rewrite),
    cabeceras ($csp, $permissions, $referrerpolicy), $removeparam, $replace,
    $jsonprune, filtros de HTML (##^, $$) y cualquier opción desconocida.
  * Una excepción de página completa (@@…$document) solo permite abrir la
    página: no apaga el bloqueo dentro de ella.
  * Se descartan las excepciones globales que permitirían en todas partes un
    dominio que las propias listas bloquean, salvo las revisadas a mano.
  * De las reglas de aspecto solo sale CSS: selectores para ocultar y unas pocas
    propiedades inofensivas, nunca con url(). Las que buscan por texto se
    guardan como datos y las interpreta ocultar/ocultar.js.

Uso (lo normal es ./construir.sh, que lo llama):
  python3 -I herramientas/convertir.py SALIDA [--listas DIR] [--regex ARCHIVO]
"""
import argparse
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent

# De qué listas sale cada cosa. El orden importa solo para el informe.
LISTAS = [
    # archivo, conjunto de reglas, grupo de ocultación
    ("easylist.txt", "anuncios", "sitios"),
    ("easyprivacy.txt", "rastreadores", "sitios"),
    ("easylist-es.txt", "regionales", "sitios"),
    ("adguard-es-pt.txt", "regionales", "sitios"),
    ("ublock-peligrosos.txt", "peligrosos", None),
    ("easylist-cookies.txt", "cookies", "cookies"),
]
CONJUNTOS = ["anuncios", "rastreadores", "regionales", "emergentes", "peligrosos", "cookies"]

TIPOS = {
    "script": "script", "image": "image", "stylesheet": "stylesheet", "css": "stylesheet",
    "object": "object", "xmlhttprequest": "xmlhttprequest", "xhr": "xmlhttprequest",
    "subdocument": "sub_frame", "frame": "sub_frame", "ping": "ping", "beacon": "ping", "media": "media",
    "font": "font", "websocket": "websocket", "other": "other",
}
TODOS_LOS_TIPOS = sorted({*TIPOS.values(), "main_frame", "csp_report", "webtransport", "webbundle"})
# Opciones que hacen que la regla se descarte entera: cambian la página, piden
# algo que Chrome no puede cumplir o no se sabe qué significan aquí.
FUERA = {
    "csp", "redirect", "redirect-rule", "rewrite", "removeparam", "queryprune", "replace", "header",
    "urltransform", "uritransform", "urlskip", "permissions", "referrerpolicy", "cookie", "stealth", "jsonprune", "xmlprune",
    "hls", "cname", "inline-script", "inline-font", "empty", "mp4", "sitekey", "strict1p", "strict3p",
    "ipaddress", "app", "network", "extension", "content", "jsinject", "specifichide", "shide",
    "genericblock", "webrtc", "object-subrequest", "noop",
}
# Excepciones globales que sí se respetan aunque su dominio esté bloqueado: sin
# ellas se rompe algo que no es publicidad. Cada una, revisada a mano.
EXCEPCIONES_REVISADAS = {
    "||c.paypal.com/da/r/fb.js",   # comprobación antifraude: sin ella PayPal no deja pagar
}

PRIO_BLOQUEAR, PRIO_PERMITIR, PRIO_IMPORTANTE = 1, 2, 3
# Lo que se suma a las páginas peligrosas. Un sitio en pausa puede abrir ventanas
# de publicidad, pero no estas (ver PRIORIDAD_VENTANAS en extension/comun.js).
PRIO_PELIGROSOS = 10
# Los permisos se numeran aparte para poder contar solo lo bloqueado.
ID_PERMITIR = 500000

# Terminaciones de dominio. Una ventana emergente la abre OTRA página: pedir que
# quien la abre termine en alguna de estas deja fuera lo que escribes tú en la
# barra o abres desde tus marcadores, que no tiene quien lo abra.
PAISES = """ac ad ae af ag ai al am ao aq ar as at au aw ax az ba bb bd be bf bg bh bi bj bm bn bo br bs bt bw by bz ca
cc cd cf cg ch ci ck cl cm cn co cr cu cv cw cx cy cz de dj dk dm do dz ec ee eg er es et eu fi fj fk fm fo fr ga gb gd
ge gf gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht hu id ie il im in io iq ir is it je jm jo jp ke kg kh ki
km kn kp kr kw ky kz la lb lc li lk lr ls lt lu lv ly ma mc md me mg mh mk ml mm mn mo mp mq mr ms mt mu mv mw mx my mz
na nc ne nf ng ni nl no np nr nu nz om pa pe pf pg ph pk pl pm pn pr ps pt pw py qa re ro rs ru rw sa sb sc sd se sg sh
si sk sl sm sn so sr ss st su sv sx sy sz tc td tf tg th tj tk tl tm tn to tr tt tv tw tz ua ug uk us uy uz va vc ve vg
vi vn vu wf ws ye yt za zm zw""".split()
GENERALES = """com net org info biz edu gov int name pro mobi xyz online site website space club live top vip lat lol app
dev fun one link ink shop store tech cloud icu cam cat tube video stream watch movie film news media blog wiki life world
today guide host press win bid loan work men party racing review science trade date faith download webcam buzz monster
cyou quest bond sbs cfd rest bar click help zone agency center city digital email expert games game group guru land market
network ninja plus social solutions studio systems tips tools town vision works wtf xxx porn adult sex sexy dating cash
money casino bet bingo poker gratis radio audio music art design fashion beauty fit fitness health care run ltd company
global asia africa eus gal page pics photos pictures gallery gift gifts hair baby skin autos homes kim red blue pink black
green rocks ooo moe how zip mov day channel academy education school best cool love style menu pizza cafe coffee""".split()
TERMINACIONES = sorted({*PAISES, *GENERALES})
TERMINACIONES_FRECUENTES = """com net org io co info tv me to cc xyz online site website space club live pro top vip lat
lol app dev fun one link ink es mx ar br pt cl pe uy ve ec bo py cr gt hn ni sv pa do us ca uk ie de fr it nl be ch at pl
ru ua cz ro hu gr tr se no dk fi jp cn in id vn th my sg ph au nz za is li lu su ws la ag gg re nu st sx im am bz so sh
ac ai icu cam porn xxx sex tube video stream watch click sbs cfd""".split()
# Lo que abres desde un buscador (o desde Gmail) lo elegiste tú.
BUSCADORES = ["bing.com", "brave.com", "duckduckgo.com", "ecosia.org", "google.com", "google.com.ar", "google.com.br",
              "google.com.co", "google.com.mx", "google.com.pe", "google.cl", "google.es", "google.pt", "qwant.com",
              "startpage.com", "yahoo.com", "yandex.com"]
# Para «ejemplo.*» en las listas: con qué terminaciones se prueba.
ENTIDAD = """com net org info io co me tv to cc xyz online site website space club live pro top vip lat lol app dev fun
one link ink es com.es mx com.mx ar com.ar br com.br pt com.pt cl co com.co pe com.pe uy com.uy ve com.ve ec com.ec
us ca uk co.uk ie de fr it nl be ch at pl com.pl ru com.tr tr se no dk fi jp co.jp in co.in au com.au nz co.nz za co.za
ag gg nu sx am bz sh ac ai icu cam""".split()

DOMINIO = re.compile(r"^(?:[a-z0-9_](?:[a-z0-9_-]*[a-z0-9_])?\.)*[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$")
SOLO_DOMINIO = re.compile(r"^\|\|([a-z0-9._-]+\.[a-z0-9-]+)\^$")
SEPARADOR = re.compile(r"#(@?)(\$\?|\?|\$|%)?#")
ANTES_DEL_SEPARADOR = re.compile(r"^(?:~?[^\s#/$|^=?&%\[\]]+(?:,\s*~?[^\s#/$|^=?&%\[\]]+)*)?$")

cuenta = Counter()   # lo que se acepta y lo que se descarta, con su motivo


# ------------------------------------------------------------------ dominios
def normalizar(dominio):
    """Un dominio en minúsculas y en su forma técnica, o None si no lo es."""
    d = dominio.strip().lower().rstrip(".")
    if not d.isascii():
        try:
            d = d.encode("idna").decode()
        except UnicodeError:
            return None
    return d if DOMINIO.match(d) and ".." not in d else None


def expandir(dominio):
    """«ejemplo.*» no existe en Chrome: se prueba con las terminaciones de siempre."""
    if not dominio.endswith(".*"):
        d = normalizar(dominio)
        return [d] if d else []
    base = normalizar(dominio[:-2])
    return [f"{base}.{t}" for t in ENTIDAD] if base else []


def lista_de_dominios(valor):
    """Separa «a.com|~b.com» en (sí, no). None si algún «sí» no se entiende."""
    si, no, rotos = [], [], 0
    for d in valor.split("|"):
        d = d.strip()
        if not d:
            continue
        negado = d.startswith("~")
        if negado and d.startswith("~["):
            continue   # una dirección IPv6: ninguna web vive ahí
        reales = expandir(d.lstrip("~"))
        if not reales:
            # Un «sí» ilegible se puede saltar; un «no» ilegible, no: la regla
            # actuaría justo donde la lista dice que no debe.
            if negado:
                return None
            rotos += 1
        (no if negado else si).extend(reales)
    if rotos and not si:
        return None
    return sorted(set(si)), sorted(set(no))


def compactar(dominios):
    """Quita los subdominios de otro que ya está: su dominio los cubre."""
    todos = set(dominios)
    def cubierto(d):
        partes = d.split(".")
        return any(".".join(partes[i:]) in todos for i in range(1, len(partes)))
    return sorted(d for d in todos if not cubierto(d))


def cubre(host, dominios):
    partes = host.split(".")
    return any(".".join(partes[i:]) in dominios for i in range(len(partes)))


# ------------------------------------------------------------- reglas de red
def separar_opciones(cuerpo):
    """(patrón, opciones). Un patrón entre barras es una expresión regular."""
    if cuerpo.startswith("/"):
        i = cuerpo.rfind("/$")
        if i > 0:
            return cuerpo[:i + 1], cuerpo[i + 2:]
        if cuerpo.endswith("/") and len(cuerpo) > 1:
            return cuerpo, ""
    if "$" not in cuerpo:
        return cuerpo, ""
    patron, opciones = cuerpo.rsplit("$", 1)
    return patron, opciones


def leer_regla(linea):
    """Una regla de red como diccionario, o None si se descarta (con su motivo)."""
    permitir = linea.startswith("@@")
    cuerpo = linea[2:] if permitir else linea
    # Estas opciones llevan dentro cualquier cosa, también «$» y comas.
    raro = re.search(r"\$(?:[^$]*,)?(replace|jsonprune|xmlprune|hls|header)=", cuerpo)
    if raro:
        return descartar(f"opción ${raro.group(1)}")
    patron, opciones = separar_opciones(cuerpo)
    r = {"permitir": permitir, "patron": patron, "regex": None, "tipos": set(), "no_tipos": set(), "pagina": None,
         "parte": None, "de": [], "no_de": [], "a": [], "no_a": [], "importante": False, "mayus": False,
         "metodos": [], "malfiltro": False, "ocultacion": None}
    partes = [o.strip() for o in re.split(r"(?<!\\),", opciones) if o.strip()]
    for o in partes:
        negada = o.startswith("~")
        nombre, _, valor = o.lstrip("~").partition("=")
        nombre = nombre.lower()
        if nombre in FUERA or nombre.strip("_") == "":
            if nombre.strip("_") == "":
                continue   # «_____» es relleno, no significa nada
            return descartar(f"opción ${nombre}")
        if nombre in TIPOS:
            (r["no_tipos"] if negada else r["tipos"]).add(TIPOS[nombre])
        elif nombre in ("popup", "popunder", "document", "doc", "all"):
            if negada:
                continue   # sin decirlo, una regla no toca la página entera
            if nombre == "all":
                r["tipos"].update(TODOS_LOS_TIPOS)
                r["tipos"].discard("main_frame")
            r["pagina"] = "emergente" if nombre in ("popup", "popunder") and r["pagina"] is None else "pagina"
        elif nombre in ("third-party", "3p"):
            r["parte"] = "firstParty" if negada else "thirdParty"
        elif nombre in ("first-party", "1p"):
            r["parte"] = "thirdParty" if negada else "firstParty"
        elif nombre in ("domain", "from", "to"):
            hallados = lista_de_dominios(valor)
            if hallados is None or not any(hallados):
                return descartar("dominios que no se entienden")
            if nombre == "to":
                r["a"], r["no_a"] = hallados
            else:
                r["de"], r["no_de"] = hallados
        elif nombre == "denyallow":
            hallados = lista_de_dominios(valor)
            if hallados is None:
                return descartar("dominios que no se entienden")
            r["no_a"] = sorted({*r["no_a"], *hallados[0]})
        elif nombre == "method":
            r["metodos"] = sorted({m.lower() for m in valor.split("|") if not m.startswith("~")})
            if not r["metodos"] or not set(r["metodos"]) <= {"get", "post", "put", "delete", "head", "options", "patch", "connect"}:
                return descartar("opción $method")
        elif nombre in ("generichide", "ghide"):
            r["ocultacion"] = "genericos"
        elif nombre in ("elemhide", "ehide"):
            r["ocultacion"] = "todo"
        elif nombre == "important":
            r["importante"] = True
        elif nombre == "match-case":
            r["mayus"] = True
        elif nombre == "badfilter":
            r["malfiltro"] = True
        elif nombre == "reason":
            continue
        else:
            return descartar(f"opción desconocida ${nombre[:20]}")
    r["clave"] = json.dumps([permitir, patron, sorted(o for o in partes if o != "badfilter")])
    if r["malfiltro"]:
        return r
    if r["ocultacion"]:
        return r if permitir else descartar("ocultación sin excepción")
    if not patron.isascii():
        return descartar("caracteres no ASCII")
    if patron.startswith("/") and patron.endswith("/") and len(patron) > 2:
        dentro = patron[1:-1]
        if not re.search(r"[\\^$.*+?()\[\]{}|]", dentro):
            r["patron"] = dentro   # una palabra entre barras: no hace falta más
        else:
            r["regex"], r["patron"] = dentro, ""
            if re.search(r"\(\?(?:[=!]|<[=!])|\\[1-9]", dentro):
                return descartar("expresión regular que Chrome no admite")
    if re.match(r"^\|?(?:blob|data|dddata|javascript|about):", r["patron"]) or (r["regex"] or "").startswith("about:"):
        return descartar("dirección interna, no pasa por la red")
    vacio = r["patron"] in ("", "*", "|", "||") and not r["regex"]
    if vacio and not (r["de"] or r["a"]):
        return descartar("patrón vacío")
    if re.match(r"^\|\|\*", r["patron"]):
        r["patron"] = r["patron"][2:]   # Chrome no admite «||*»
    return r


def descartar(motivo):
    cuenta[f"descartada: {motivo}"] += 1
    return None


def alcance(r):
    """¿La excepción vale solo en ciertas webs o dentro de la propia web?"""
    return bool(r["de"]) or r["parte"] == "firstParty"


def condicion(r, tipos=None, excluidos=None, pagina=False):
    c = {}
    solo = SOLO_DOMINIO.match(r["patron"])
    a, no_a, de, no_de = list(r["a"]), list(r["no_a"]), list(r["de"]), list(r["no_de"])
    if pagina == "pagina":
        # Para una página entera, «domain=» habla de la propia página.
        a, no_a, de, no_de = a or de, sorted({*no_a, *no_de}), [], []
    if r["regex"]:
        c["regexFilter"] = r["regex"]
        c["isUrlFilterCaseSensitive"] = r["mayus"]
    elif solo and not r["mayus"] and not a and normalizar(solo.group(1)):
        a = [solo.group(1)]
    elif r["patron"] not in ("", "*", "|", "||"):
        c["urlFilter"] = r["patron"]
        c["isUrlFilterCaseSensitive"] = r["mayus"]
    if a:
        c["requestDomains"] = sorted(set(a))
    if no_a:
        c["excludedRequestDomains"] = sorted(set(no_a))
    if tipos:
        c["resourceTypes"] = sorted(tipos)
    elif excluidos:
        c["excludedResourceTypes"] = sorted({*excluidos, "main_frame"})
    if r["parte"]:
        c["domainType"] = r["parte"]
    if de:
        c["initiatorDomains"] = sorted(set(de))
    if no_de:
        c["excludedInitiatorDomains"] = sorted(set(no_de))
    if r["metodos"]:
        c["requestMethods"] = r["metodos"]
    return c


def a_dnr(r):
    """[(¿es de página entera?, regla)] para declarativeNetRequest."""
    if r["permitir"]:
        accion, prioridad = "allow", PRIO_IMPORTANTE + 1 if r["importante"] else PRIO_PERMITIR
    else:
        accion, prioridad = "block", PRIO_IMPORTANTE if r["importante"] else PRIO_BLOQUEAR
    base = lambda c: {"priority": prioridad, "action": {"type": accion}, "condition": c}
    salida = []
    tipos = r["tipos"] - r["no_tipos"]
    if r["tipos"] and not tipos and not r["pagina"]:
        return salida
    if r["pagina"] == "pagina" and len(tipos) == len(TODOS_LOS_TIPOS) - 1 and not r["de"] and not r["no_de"]:
        return [("pagina", base(condicion(r, TODOS_LOS_TIPOS, pagina="pagina")))]   # $all: una sola regla
    if tipos or not r["pagina"]:
        salida.append((None, base(condicion(r, tipos, r["no_tipos"]))))
    if r["pagina"]:
        c = condicion(r, {"main_frame"}, pagina=r["pagina"])
        if r["pagina"] == "emergente" and not r["permitir"]:
            # Solo cuenta si otra página la abre (ver TERMINACIONES).
            c["excludedInitiatorDomains"] = sorted({*c.get("excludedInitiatorDomains", []), *BUSCADORES})
            if "initiatorDomains" not in c:
                simple = "urlFilter" not in c and "regexFilter" not in c
                c["initiatorDomains"] = TERMINACIONES if simple else sorted(TERMINACIONES_FRECUENTES)
        salida.append((r["pagina"], base(c)))
    return salida


def fundir(reglas):
    """Une las reglas que solo se distinguen en el dominio y las numera."""
    sueltas, grupos = [], defaultdict(set)
    for d in reglas:
        c = d["condition"]
        if "requestDomains" in c and "urlFilter" not in c and "regexFilter" not in c:
            clave = json.dumps({**d, "condition": {k: v for k, v in c.items() if k != "requestDomains"}}, sort_keys=True)
            grupos[clave].update(c["requestDomains"])
        else:
            sueltas.append(json.dumps(d, sort_keys=True))
    for clave, dominios in grupos.items():
        d = json.loads(clave)
        d["condition"]["requestDomains"] = compactar(dominios)
        sueltas.append(json.dumps(d, sort_keys=True))
    vistas, final = set(), []
    for s in sueltas:
        if s not in vistas:
            vistas.add(s)
            final.append(json.loads(s))
    n = {"block": 0, "allow": ID_PERMITIR}
    for d in final:
        n[d["action"]["type"]] += 1
        d["id"] = n[d["action"]["type"]]
    return final


# ------------------------------------------------------- reglas de ocultación
OPERADORES = {"has-text", "contains", "-abp-contains", "upward", "nth-ancestor"}
SIN_SOPORTE = re.compile(r":(?:-abp-properties|xpath|matches-[a-z-]+|min-text-length|watch-attr|others|if|if-not|properties|remove-(?:attr|class)|shadow|matches-prop)\(")


def argumento(texto, i):
    """texto[i] es «(»: devuelve (contenido, posición tras el cierre) o None."""
    nivel, comilla, j = 0, None, i
    while j < len(texto):
        x = texto[j]
        if x == "\\":
            j += 2
            continue
        if comilla:
            if x == comilla:
                comilla = None
        elif x in "\"'":
            comilla = x
        elif x == "(":
            nivel += 1
        elif x == ")":
            nivel -= 1
            if nivel == 0:
                return texto[i + 1:j], j + 1
        j += 1
    return None


def argumento_de_texto(texto, i):
    """Como argumento(), pero el texto buscado puede llevar comillas sueltas."""
    if texto[i + 1:i + 2] == "/":
        fin = re.match(r"/(?:[^/\\]|\\.)*/[a-z]*\)", texto[i + 1:])
        if fin:
            return texto[i + 1:i + fin.end()], i + 1 + fin.end()
    nivel = 0
    for j in range(i, len(texto)):
        nivel += (texto[j] == "(") - (texto[j] == ")")
        if nivel == 0:
            return texto[i + 1:j], j + 1
    return None


def css_sano(s):
    """¿Cierra todo lo que abre? Un selector a medias se comería los siguientes."""
    if not s or re.search(r"[{}<\x00-\x1f]|/\*|\*/|\\$|^[>+~]|[>+~,]$", s):
        return False
    pila, comilla, i = [], None, 0
    while i < len(s):
        x = s[i]
        if x == "\\":
            i += 2
            continue
        if comilla:
            comilla = None if x == comilla else comilla
        elif x in "\"'":
            comilla = x
        elif x in "([":
            pila.append(x)
        elif x in ")]":
            if not pila or pila.pop() != {")": "(", "]": "["}[x]:
                return False
        i += 1
    return not pila and not comilla


def solo_ascii(s):
    """Lo que no es ASCII, en escapes de CSS: la tabla ocupa la mitad."""
    return "".join(x if x.isascii() else f"\\{ord(x):x} " for x in s)


def compilar(texto, dentro=False):
    """
    Un selector con búsqueda por texto, como lista de pasos: el primero es CSS
    corriente y cada uno de los demás, [operación, dato]:
      t  se queda con los que contienen el texto (o la expresión /…/)
      h  se queda con los que llevan dentro algo que cumple otro programa
      n  se queda con los que no
      u  sube N padres, o hasta el que cumpla un selector
      q  busca por dentro (sigue un combinador)     m  además cumple esto
    Devuelve None si usa algo que aquí no existe.
    """
    pasos, css, i, comilla, corchetes = [], "", 0, None, 0

    def soltar():
        nonlocal css
        if not pasos:
            pasos.append(css.strip())
        elif css.strip():
            pasos.append(["q" if css[0] in " >+~" else "m", css.strip()])
        css = ""

    while i < len(texto):
        x = texto[i]
        if x == "\\":
            css += texto[i:i + 2]
            i += 2
            continue
        if comilla:
            comilla = None if x == comilla else comilla
        elif x in "\"'":
            comilla = x
        elif x == "[":
            corchetes += 1
        elif x == "]":
            corchetes -= 1
        elif x == ":" and not corchetes:
            m = re.match(r":([a-z-]+)\(", texto[i:])
            nombre = m and m.group(1)
            if nombre in OPERADORES:
                a = (argumento_de_texto if "tains" in nombre or nombre == "has-text" else argumento)(texto, i + m.end() - 1)
                if not a or not a[0].strip():
                    return None
                dato, i = a[0].strip(), a[1]
                soltar()
                if nombre in ("upward", "nth-ancestor"):
                    if dato.isdigit():
                        if not 0 < int(dato) < 50:
                            return None
                        dato = int(dato)
                    elif nombre == "nth-ancestor" or not css_sano(dato):
                        return None
                    pasos.append(["u", dato])
                else:
                    if re.match(r"^(['\"]).*\1$", dato):
                        dato = dato[1:-1]
                    pasos.append(["t", dato])
                continue
            if nombre in ("has", "not", "-abp-has", "is"):
                a = argumento(texto, i + m.end() - 1)
                if not a:
                    return None
                if any(f":{o}(" in a[0] for o in OPERADORES):
                    if nombre == "is":
                        return None
                    otro = compilar(a[0].strip(), dentro=True)
                    if not otro:
                        return None
                    soltar()
                    pasos.append(["n" if nombre == "not" else "h", otro])
                    i = a[1]
                    continue
                css += texto[i:a[1]].replace(":-abp-has(", ":has(")
                i = a[1]
                continue
        css += x
        i += 1
    if comilla or corchetes:
        return None
    soltar()
    primero = pasos[0]
    # Dentro de :has() el primer trozo puede empezar por un combinador, o faltar.
    comprobar = [primero.lstrip(">+~ ")] if dentro and primero else [primero] if primero else []
    if not primero and not dentro:
        return None
    comprobar += [re.sub(r"^[>+~\s]+", "", p[1]) for p in pasos[1:] if p[0] in "qm"]
    return pasos if all(css_sano(x) for x in comprobar) else None


# Lo único que una regla de estilo puede cambiar, y con qué valores.
PROPIEDADES = re.compile(r"^(?:display|visibility|overflow(?:-[xy])?|position|(?:min-|max-)?(?:height|width)|top|left|right|bottom|"
                         r"(?:margin|padding)(?:-(?:top|left|right|bottom))?|opacity|float|clear|pointer-events|cursor|user-select|"
                         r"background(?:-(?:image|color))?|transform|filter|z-index)$")
VALOR = re.compile(r"^(?:-?[\d.]+(?:px|em|rem|%|vh|vw)?|auto|none|initial|unset|inherit|revert|hidden|visible|collapse|scroll|clip|"
                   r"static|relative|absolute|fixed|sticky|block|inline|inline-block|flex|grid|table|contents|left|right|both|"
                   r"fit-content|max-content|min-content|normal|text|all|transparent|pointer|default|"
                   r"\s)+$")


def estilo_sano(declaraciones):
    """Las declaraciones permitidas, todas con !important; None si hay otra cosa."""
    salida = []
    for d in declaraciones.split(";"):
        if not d.strip():
            continue
        nombre, dos_puntos, valor = d.partition(":")
        nombre, valor = nombre.strip().lower(), re.sub(r"\s*!\s*important\s*$", "", valor.strip().lower())
        if not dos_puntos or not PROPIEDADES.match(nombre) or not VALOR.match(valor):
            return None
        salida.append(f"{nombre}:{valor}!important")
    return ";".join(salida) or None


def leer_ocultacion(linea):
    """
    (dominios sí, dominios no, tipo, dato) o None. Tipos: «ocultar» (selector),
    «excepcion» (selector), «texto» (programa) y «estilo» (selector{…}).
    """
    m = SEPARADOR.search(linea)
    if not m or not ANTES_DEL_SEPARADOR.match(linea[:m.start()]):
        return None
    excepcion, clase = bool(m.group(1)), m.group(2) or ""
    cuerpo = re.sub(r"\s+", " ", linea[m.end():].strip())
    if cuerpo.startswith("+js") or cuerpo.startswith("script:") or clase == "%" or re.match(r"^[a-z-]+\s[^.#\[:>]*$", cuerpo) and clase == "$":
        return "fuera", "scriptlet"
    if cuerpo.startswith("^"):
        return "fuera", "filtro de HTML"
    if SIN_SOPORTE.search(cuerpo):
        return "fuera", "operador de ocultación sin soporte"
    si, no = [], []
    for d in filter(None, (x.strip() for x in linea[:m.start()].split(","))):
        d, negado = d.lstrip("~"), d.startswith("~")
        limpio = normalizar(d[:-2]) if d.endswith(".*") else normalizar(d)
        if limpio is None:
            return "fuera", "dominios que no se entienden"
        (no if negado else si).append(limpio + ".*" if d.endswith(".*") else limpio)
    estilo = None
    if m := re.match(r"^(.*):style\((.*)\)$", cuerpo):
        cuerpo, estilo = m.group(1), m.group(2)
    elif m := re.match(r"^(.*?)\s*\{(.*)\}$", cuerpo):
        cuerpo, estilo = m.group(1), m.group(2)
    if estilo is not None and re.match(r"^\s*remove\s*:\s*true\s*;?\s*$", estilo):
        estilo = None
    cuerpo = re.sub(r":remove\(\)$", "", cuerpo)
    if estilo is not None:
        sano = estilo_sano(estilo)
        if not sano or not si or not css_sano(cuerpo) or any(f":{o}(" in cuerpo for o in OPERADORES):
            return "fuera", "estilo no permitido"
        if sano == "display:none!important":
            return si, no, "excepcion" if excepcion else "ocultar", solo_ascii(cuerpo)
        return si, no, "excepcion-estilo" if excepcion else "estilo", solo_ascii(cuerpo) + "{" + sano + "}"
    if any(f":{o}(" in cuerpo for o in OPERADORES):
        programa = compilar(cuerpo)
        if not programa or excepcion or not si:
            return "fuera", "búsqueda por texto que no se entiende"
        return si, no, "texto", programa
    cuerpo = cuerpo.replace(":-abp-has(", ":has(")
    if not css_sano(cuerpo):
        return "fuera", "selector que no se entiende"
    return si, no, "excepcion" if excepcion else "ocultar", solo_ascii(cuerpo)


class Ocultacion:
    """Reúne lo que se oculta (de una o varias listas) y lo escribe."""

    def __init__(self):
        self.genericos, self.sitios = set(), defaultdict(dict)
        self.sin_genericos, self.sin_nada = set(), set()

    def apuntar(self, dominio, marca, dato):
        self.sitios[dominio][marca + dato] = None   # diccionario: sin repetir y en orden

    def anotar(self, regla):
        si, no, tipo, dato = regla
        if tipo == "texto":
            dato = json.dumps(dato, separators=(",", ":"))
        marca = {"ocultar": "", "excepcion": "!", "texto": "?", "estilo": "$", "excepcion-estilo": "!$"}[tipo]
        if not si and tipo == "ocultar":
            self.genericos.add(dato)
        elif not si:
            return False   # una excepción o un cambio en todas las webs: no se admite
        for d in si:
            self.apuntar(d, marca, dato)
        if tipo == "ocultar":
            for d in no:
                self.apuntar(d, "!", dato)
        return True

    def exceptuar(self, r):
        """@@…$generichide y $elemhide: en qué webs (y rutas) no entra el CSS."""
        destino = self.sin_nada if r["ocultacion"] == "todo" else self.sin_genericos
        m = re.match(r"^\|\|([a-z0-9.*_-]+?)\.?(?:\^|/|$)([^?$^|]*)", r["patron"])
        if r["patron"] in ("", "*") and r["de"]:
            hechos = [(d, "") for d in r["de"]]
        elif m:
            nombre, ruta = m.group(1), m.group(2)
            if r["patron"].startswith(f"||{nombre}.$") or r["patron"].endswith("."):
                nombre += ".*"
            hechos = [(d, ruta) for d in expandir(nombre)]
        elif m := re.match(r"^:?/?/?(localhost|127\.0\.0\.1)", r["patron"].lstrip(":/")):
            hechos = [(m.group(1), "")]
        else:
            return False
        for d, ruta in hechos:
            destino.add((d, "/" + ruta if ruta else ""))
        return bool(hechos)

    def cerrar(self):
        """Reparte lo genérico entre «vale en todas partes» y «con excepciones»."""
        exceptuados = {i[1:] for items in self.sitios.values() for i in items if i.startswith("!") and not i.startswith("!$")}
        self.sensibles = self.genericos & exceptuados
        self.con_excepcion = {d for d, items in self.sitios.items() if any(i.startswith("!") and i[1:] in self.sensibles for i in items)}
        # Lo que ya se oculta en todas partes sobra en la tabla de cada web.
        for d, items in list(self.sitios.items()):
            quedan = [i for i in items if i in self.sensibles or i not in self.genericos]
            # Una excepción que no quita nada a nadie tampoco hace falta.
            self.sitios[d] = dict.fromkeys(quedan)
            if not quedan:
                del self.sitios[d]
        for d, ruta in self.sin_genericos:
            if not ruta and d in self.con_excepcion:
                self.apuntar(d, "!", "*")
        for d, ruta in self.sin_nada:
            if not ruta:
                self.sitios[d] = {"!!": None}

    def css(self, selectores):
        # Una regla por selector: si Chrome no entiende uno, no arrastra a los demás.
        return "".join(f"{s}{{display:none!important}}\n" for s in sorted(selectores))

    def tabla(self):
        """
        Una sola cadena: «\\ndominio\\tdato\\tdato…\\n». Se busca por dominio sin
        tener que leerla entera. Lo que se repite en muchas webs va una vez, al
        final, y en su sitio queda «=número».
        """
        veces = Counter(i for items in self.sitios.values() for i in items)
        repetidos = {}
        for i, n in sorted(veces.items()):
            if n > 1 and (n - 1) * len(i) > n * 5 + 8:
                repetidos[i] = f"={len(repetidos)}"
        lineas = [d + "\t" + "\t".join(repetidos.get(i, i) for i in items) for d, items in sorted(self.sitios.items())]
        texto = "\n" + "\n".join(lineas) + "\n"
        comunes = "\n" + "\n".join(f"{v}\t{k}" for k, v in repetidos.items()) + "\n"
        assert texto.isascii() and comunes.isascii()
        return texto, comunes


def cadena_js(texto):
    """
    Una cadena para un archivo .js. Algunos selectores llevan dentro la dirección
    de un anunciante (a[href^="…"]): su barra va escapada, que para JavaScript es
    la misma cadena, y así la comprobación que prohíbe direcciones en el código
    de la extensión puede seguir sin hacer excepciones.
    """
    return json.dumps(texto).replace("://", ":\\/\\/")


def patrones_de_exclusion(pares):
    """Patrones de Chrome para no registrar una hoja en esas webs."""
    salida = set()
    for d, ruta in pares:
        comodin = "" if re.match(r"^(?:[\d.]+|localhost)$", d) else "*."
        salida.add(f"*://{comodin}{d}{ruta}/*" if not ruta else f"*://{comodin}{d}{ruta}*")
    return sorted(salida)


# ---------------------------------------------------------------------- todo
def leer(ruta):
    """Clasifica las líneas de una lista en reglas de red y de ocultación."""
    red, ocultacion = [], []
    for cruda in Path(ruta).read_text(encoding="utf-8").splitlines():
        linea = cruda.strip()
        if not linea or linea.startswith("!") or re.match(r"^\[Adblock", linea):
            continue
        if re.match(r"^\[\$", linea):
            descartar("ocultación con modificador de ruta")
            continue
        if re.search(r"^[^/|@#]*\$@?\$", linea):
            descartar("filtro de HTML")
            continue
        o = leer_ocultacion(linea)
        if o:
            if o[0] == "fuera":
                descartar(o[1])
            else:
                ocultacion.append(o)
            continue
        r = leer_regla(linea)
        if r:
            red.append(r)
    return red, ocultacion


def construir(salida, listas):
    salida, listas = Path(salida), Path(listas)
    for sub in ("reglas", "ocultar"):
        (salida / sub).mkdir(parents=True, exist_ok=True)
    fuera_regex = set()
    archivo_regex = listas / "regex-fuera.json"
    if archivo_regex.exists():
        fuera_regex = set(json.loads(archivo_regex.read_text(encoding="utf-8")))
    informe, leidas, grupos = {}, [], {"sitios": Ocultacion(), "cookies": Ocultacion()}
    for nombre, conjunto, grupo in LISTAS:
        cuenta.clear()
        red, ocultacion = leer(listas / nombre)
        for o in ocultacion:
            if grupo and grupos[grupo].anotar(o):
                cuenta["ocultación: " + {"ocultar": "por sitio" if o[0] else "genérica", "texto": "por texto", "estilo": "estilo"}.get(o[2], "excepción")] += 1
            else:
                descartar("ocultación que no se usa")
        leidas.append((nombre, conjunto, grupo, red, dict(cuenta)))

    # $badfilter anula la regla idéntica, esté en la lista que esté.
    anuladas = {r["clave"] for *_, red, _ in leidas for r in red if r["malfiltro"]}
    # Dominios que las listas bloquean en todas partes (no solo un tipo menor, ni solo en ciertas webs).
    bloqueados = {m.group(1) for _, conjunto, _, red, _ in leidas if conjunto != "cookies" for r in red
                  if not r["permitir"] and not r["malfiltro"] and not r["ocultacion"] and r["pagina"] != "emergente" and not r["de"]
                  and (not r["tipos"] or "script" in r["tipos"]) and (m := SOLO_DOMINIO.match(r["patron"]))}
    reglas, excepciones_fuera, usadas_regex = {c: [] for c in CONJUNTOS}, [], []
    for nombre, conjunto, grupo, red, n in leidas:
        cuenta.clear()
        cuenta.update(n)
        for r in red:
            if r["malfiltro"]:
                cuenta["anula otra regla"] += 1
                continue
            if r["clave"] in anuladas:
                descartar("anulada por $badfilter")
                continue
            if r["ocultacion"]:
                if grupo and grupos[grupo].exceptuar(r):
                    cuenta["ocultación: web exceptuada"] += 1
                else:
                    descartar("excepción de ocultación que no se entiende")
                continue
            if r["regex"]:
                if r["regex"] in fuera_regex:
                    descartar("expresión regular que Chrome no admite")
                    continue
                usadas_regex.append([r["regex"], r["mayus"]])
            host = re.match(r"^\|\|([a-z0-9._-]+)", r["patron"])
            global_a_bloqueado = r["permitir"] and not alcance(r) and host and cubre(host.group(1).strip("."), bloqueados)
            for pagina, d in a_dnr(r):
                if pagina is None and global_a_bloqueado and r["patron"] not in EXCEPCIONES_REVISADAS:
                    excepciones_fuera.append(f"[{conjunto}] @@{r['patron']}")
                    descartar("excepción global a dominio bloqueado")
                    continue
                if conjunto == "peligrosos":
                    d["priority"] += PRIO_PELIGROSOS
                destino = conjunto if pagina is None or conjunto == "peligrosos" else "emergentes"
                reglas[destino].append(d)
                cuenta["red: página entera" if pagina else "red: permitir" if r["permitir"] else "red: bloquear"] += 1
        informe[nombre] = {"conjunto": conjunto, "detalle": dict(sorted(cuenta.items()))}

    total = {}
    for c in CONJUNTOS:
        final = fundir(reglas[c])
        (salida / "reglas" / f"{c}.json").write_text(json.dumps(final, separators=(",", ":")), encoding="utf-8")
        total[c] = {"reglas_dnr": len(final), "con_regex": sum("regexFilter" in d["condition"] for d in final),
                    "dominios": len({x for d in final if d["action"]["type"] == "block" for x in d["condition"].get("requestDomains", [])})}

    excluir = {}
    for grupo, o in grupos.items():
        o.cerrar()
        prefijo = "" if grupo == "sitios" else "cookies-"
        (salida / "ocultar" / f"{prefijo}genericos.css").write_text(o.css(o.genericos - o.sensibles), encoding="utf-8")
        (salida / "ocultar" / f"{prefijo}sensibles.css").write_text(o.css(o.sensibles), encoding="utf-8")
        tabla, comunes = o.tabla()
        datos = {"sitios": tabla, "comunes": comunes, "sensibles": "\t".join(sorted(o.sensibles))}
        (salida / "ocultar" / f"{prefijo}sitios.js").write_text(
            "// Generado por herramientas/convertir.py a partir de ./listas. No se edita a mano.\n"
            f"(globalThis.CENTINELA_OCULTAR ||= {{}}).{grupo} = {{\n"
            + "".join(f"  {k}: {cadena_js(v)},\n" for k, v in datos.items()) + "};\n", encoding="utf-8")
        excluir[grupo] = {"genericos": patrones_de_exclusion(o.sin_genericos | o.sin_nada),
                          "sensibles": patrones_de_exclusion({(d, "") for d in (x for y in o.con_excepcion for x in expandir(y))})}
        total["ocultar_" + grupo] = {"en_todas_las_webs": len(o.genericos), "con_alguna_web_exceptuada": len(o.sensibles),
                                     "webs_con_reglas_propias": len(o.sitios), "reglas_por_web": sum(len(v) for v in o.sitios.values()),
                                     "webs_sin_genericos": len(o.sin_genericos)}
    (salida / "ocultar" / "excepciones.js").write_text(
        "// Generado por herramientas/convertir.py a partir de ./listas. No se edita a mano.\n"
        "// Webs donde no entra la hoja de lo genérico o la de lo que tiene excepciones.\n"
        f"export const EXCEPTO = {json.dumps(excluir, indent=1)};\n", encoding="utf-8")

    fuentes = json.loads((listas / "FUENTES.json").read_text(encoding="utf-8"))
    resumen = {"fecha": fuentes["fecha"], "listas": [
        {"archivo": n, "titulo": d["titulo"], "conjunto": next(c for f, c, _ in LISTAS if f == n), "reglas": d["reglas"], "revision": d["revision"][:12]}
        for n, d in fuentes["listas"].items()]}
    (salida / "listas.js").write_text(
        "// Generado por herramientas/convertir.py a partir de ./listas. No se edita a mano.\n"
        f"export const LISTAS = {json.dumps(resumen, ensure_ascii=False, indent=1)};\n", encoding="utf-8")
    return {"fecha": fuentes["fecha"], "resultado": total, "listas": informe,
            "excepciones_globales_descartadas": sorted(set(excepciones_fuera)),
            "excepciones_globales_revisadas": sorted(EXCEPCIONES_REVISADAS)}, usadas_regex


if __name__ == "__main__":
    p = argparse.ArgumentParser(description="Convierte las listas en reglas de Chrome")
    p.add_argument("salida")
    p.add_argument("--listas", default=str(RAIZ / "listas"))
    p.add_argument("--regex", help="escribe aquí las expresiones regulares usadas, para que Chrome las compruebe")
    a = p.parse_args()
    informe, regex = construir(a.salida, a.listas)
    if a.regex:
        Path(a.regex).write_text(json.dumps(regex), encoding="utf-8")
    json.dump(informe, sys.stdout, ensure_ascii=False, indent=1)
    print()
