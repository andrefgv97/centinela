#!/usr/bin/env python3
"""
Busca en ./listas las reglas que piden algo más que bloquear, permitir u
ocultar: ejecutar código, cambiar lo que contesta una web o abrir la mano en
todas partes. Las cuenta tal como vienen, sin pasar por el conversor, para poder
comparar con lo que él dice que descartó en informe-conversion.json.

Uso:
  python3 -I herramientas/auditar.py           la tabla de AUDITORIA.md
  python3 -I herramientas/auditar.py CLAVE     las reglas de esa fila, una a una
"""
import json
import re
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
LISTAS = {
    "easylist.txt": "EasyList", "easyprivacy.txt": "EasyPrivacy", "easylist-es.txt": "EasyList Spanish",
    "adguard-es-pt.txt": "AdGuard ES/PT", "ublock-peligrosos.txt": "uBlock", "easylist-cookies.txt": "Cookies",
}
ASPECTO = re.compile(r"#@?[?$%]{0,2}#|\$@?\$")   # lo que separa un sitio de lo que se cambia en él


def opciones(regla):
    if ASPECTO.search(regla):
        return set()
    m = re.search(r"\$(~?[a-z][\w-]*(?:[=,].*)?)$", regla)
    return set(re.findall(r"(?:^|,)~?([a-z][\w-]*)(?==|,|$)", m[1])) if m else set()


def con(*nombres, permite=None):
    return lambda r: bool(opciones(r) & set(nombres)) and (permite is None or r.startswith("@@") == permite)


FILAS = {
    "scriptlets": ("Scriptlets: ejecutan JavaScript en las webs", lambda r: re.search(r"#@?#\+js|#@?%#|#@?\$#[^{]*$", r)),
    "html": ("Filtros de HTML: reescriben la página", lambda r: re.search(r"##\^|\$@?\$", r)),
    "redirigir": ("Cambian un recurso por otro (`$redirect`, `$rewrite`)", con("redirect", "redirect-rule", "rewrite")),
    "cabeceras": ("Cambian cabeceras (`$csp`, `$permissions`, `$referrerpolicy`)", con("csp", "permissions", "referrerpolicy")),
    "respuestas": ("Cambian peticiones o respuestas (`$removeparam`, `$replace`, `$jsonprune`…)",
                   con("removeparam", "queryprune", "replace", "header", "jsonprune", "xmlprune", "hls", "cookie", "urltransform", "uritransform", "urlskip")),
    "paginas": ("Excepciones de página entera (`@@…$document`, `$elemhide`)", con("document", "doc", "elemhide", "ehide", "genericblock", permite=True)),
    "genericos": ("Excepciones de lo genérico (`$generichide`)", con("generichide", "ghide", permite=True)),
    "emergentes": ("Ventanas emergentes (`$popup`)", con("popup", "popunder")),
    "cierran": ("Cierran una página entera (`$document`)", con("document", "doc", "all", permite=False)),
    "javascript": ("Llevan `javascript:` o `<script`", lambda r: re.search(r"javascript:|<script", r, re.I)),
}


def main():
    lineas = {n: [x.strip() for x in (RAIZ / "listas" / n).read_text(encoding="utf-8").splitlines()] for n in LISTAS}
    reglas = {n: list(dict.fromkeys(x for x in v if x and x[0] not in "![")) for n, v in lineas.items()}   # sin repetidas
    if len(sys.argv) > 1:
        if sys.argv[1] not in FILAS:
            sys.exit("Las filas son: " + ", ".join(FILAS))
        for n, v in reglas.items():
            for r in filter(FILAS[sys.argv[1]][1], v):
                print(f"{LISTAS[n]}: {r}")
        return
    informe = json.loads((RAIZ / "informe-conversion.json").read_text(encoding="utf-8"))["listas"]
    fila = lambda titulo, cifras: print("| " + " | ".join([titulo, *(f"{c:,}".replace(",", ".") for c in cifras)]) + " |")
    print("| Qué se buscó | " + " | ".join(LISTAS.values()) + " |\n|---|" + "---:|" * len(LISTAS))
    fila("Reglas en total", [len(v) for v in reglas.values()])
    for titulo, es in FILAS.values():
        fila(titulo, [sum(1 for r in v if es(r)) for v in reglas.values()])
    fila("Direcciones en los comentarios", [sum(1 for x in v if x.startswith("!") and re.search(r"https?://", x)) for v in lineas.values()])
    fila("Descartadas por el conversor, de cualquier tipo", [sum(c for k, c in informe[n]["detalle"].items() if k.startswith("descartada")) for n in LISTAS])


if __name__ == "__main__":
    main()
