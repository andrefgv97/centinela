#!/usr/bin/env python3
"""
Trae las listas de filtros a ./listas, en una revisión exacta y para revisarlas
ANTES de usarlas. Es una herramienta de quien mantiene Centinela: la extensión
nunca la ejecuta ni descarga nada.

Qué hace:
  1. Averigua en qué revisión (commit) está hoy cada repositorio y pide sus
     archivos en ESA revisión, no en «la última que haya».
  2. Une los trozos de cada lista en el orden de su plantilla.
  3. Se niega a guardar nada raro: archivos vacíos o enormes, caracteres de
     control, o una lista que de pronto encoge más de un tercio.
  4. Escribe listas/*.txt y listas/FUENTES.json (origen, revisión, fecha y
     huella SHA-256) y enseña qué cambió respecto a la copia anterior.

Después hay que revisar el resumen, ejecutar ./construir.sh y pasar las pruebas.

Uso:
  python3 -I herramientas/listas.py              trae y guarda todas
  python3 -I herramientas/listas.py --comprobar  solo compara las huellas de
                                                 ./listas con FUENTES.json
"""
import argparse
import datetime
import hashlib
import json
import re
import sys
import urllib.request
import zlib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
LISTAS = RAIZ / "listas"
CRUDO = "https://raw.githubusercontent.com"
ARCHIVO = "https://codeload.github.com"
MAX_BYTES = 12_000_000
REVISION = re.compile(r"^[0-9a-f]{40}$")

ES = "easylistspanish/easylistspanish_"
ES_ADULTOS = "easylistspanish_adult/adult_"

# Cada lista: de qué repositorio sale y con qué trozos se arma. «plantilla» es
# el archivo del propio repositorio que dice el orden; «trozos», cuando no hay.
FUENTES = {
    "easylist.txt": {
        "titulo": "EasyList", "repo": "easylist/easylist", "plantilla": "easylist.template",
        "licencia": "GPLv3 o CC BY-SA 3.0",
    },
    "easyprivacy.txt": {
        "titulo": "EasyPrivacy", "repo": "easylist/easylist", "plantilla": "easyprivacy.template",
        "licencia": "GPLv3 o CC BY-SA 3.0",
    },
    "easylist-cookies.txt": {
        "titulo": "EasyList Cookie List", "repo": "easylist/easylist", "plantilla": "easylist-cookie.template",
        "licencia": "GPLv3 o CC BY-SA 3.0",
    },
    "easylist-es.txt": {
        "titulo": "EasyList Spanish", "repo": "easylist/easylistspanish",
        "licencia": "GPLv3 o CC BY-SA 3.0",
        "trozos": [ES + x + ".txt" for x in (
            "general_block", "general_block_dimensions", "general_block_popup", "general_hide", "allowlist_general_hide",
            "adservers", "adservers_popup", "thirdparty", "thirdparty_popup",
            "specific_block", "specific_block_popup", "specific_hide",
            "allowlist", "allowlist_dimensions", "allowlist_popup")] + [ES_ADULTOS + x + ".txt" for x in (
            "adservers", "adservers_popup", "thirdparty", "thirdparty_popup",
            "specific_block", "specific_block_popup", "specific_hide", "allowlist", "allowlist_popup")],
    },
    "adguard-es-pt.txt": {
        "titulo": "AdGuard Spanish/Portuguese filter", "repo": "AdguardTeam/FiltersRegistry",
        "licencia": "GPLv3", "trozos": ["filters/filter_9_Spanish/filter.txt"],
    },
    "ublock-peligrosos.txt": {
        "titulo": "uBlock filters – Badware risks", "repo": "uBlockOrigin/uAssets",
        "licencia": "GPLv3", "trozos": ["filters/badware.txt"],
    },
}


class Rechazada(Exception):
    """Lo descargado no parece una lista de filtros."""


def pedir(url, limite=MAX_BYTES, trozo=None):
    peticion = urllib.request.Request(url, headers={"User-Agent": "listas/1"})
    with urllib.request.urlopen(peticion, timeout=60) as r:
        datos = r.read(trozo) if trozo else r.read(limite + 1)
    if len(datos) > limite:
        raise Rechazada(f"{url}: demasiado grande")
    return datos


def revision_actual(repo):
    """El commit de la rama principal. Va escrito en la cabecera del archivo
    comprimido que publica GitHub; basta con leer su principio."""
    cabeza = pedir(f"{ARCHIVO}/{repo}/tar.gz/refs/heads/master", trozo=65536)
    tar = zlib.decompressobj(31).decompress(cabeza, 4096)
    hallada = re.search(rb"comment=([0-9a-f]{40})\n", tar)
    if not hallada:
        raise Rechazada(f"{repo}: no se encontró la revisión")
    return hallada.group(1).decode()


def texto_seguro(datos, nombre):
    texto = datos.decode("utf-8")
    if re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", texto):
        raise Rechazada(f"{nombre}: lleva caracteres de control")
    if re.match(r"\s*<(?:!doctype|html)", texto, re.I):
        raise Rechazada(f"{nombre}: es una página web, no una lista")
    return texto.replace("\r\n", "\n")


def incluidos(plantilla):
    """Las líneas de una plantilla: texto suelto o («trozo», ruta)."""
    for linea in plantilla.splitlines():
        m = re.match(r"^%include [a-z]+:([A-Za-z0-9_./-]+)%$", linea.strip())
        if m:
            if ".." in m.group(1):
                raise Rechazada(f"ruta rara en la plantilla: {m.group(1)}")
            yield "trozo", m.group(1)
        else:
            yield "texto", linea


def armar(nombre, fuente, revision):
    base = f"{CRUDO}/{fuente['repo']}/{revision}/"
    if "plantilla" in fuente:
        plantilla = texto_seguro(pedir(base + fuente["plantilla"]), fuente["plantilla"])
        partes = list(incluidos(plantilla))
    else:
        partes = [("trozo", t) for t in fuente["trozos"]]
    rutas = [v for tipo, v in partes if tipo == "trozo"]
    with ThreadPoolExecutor(8) as hilos:
        trozos = dict(zip(rutas, hilos.map(lambda r: texto_seguro(pedir(base + r), r), rutas)))
    lineas = []
    if "plantilla" not in fuente:
        lineas += [f"! {fuente['titulo']} · {fuente['repo']}", "!"]
    for tipo, valor in partes:
        if tipo == "texto":
            lineas.append(valor)
            continue
        if len(partes) > 1 and "plantilla" not in fuente:
            lineas.append(f"!---- {valor}")
        # Los trozos llevan a veces su propia cabecera; solo vale la primera.
        lineas += [l for l in trozos[valor].splitlines() if not (lineas and re.match(r"^\[Adblock", l))]
    return "\n".join(l.rstrip() for l in lineas) + "\n"


def reglas(texto):
    return {l for l in (x.strip() for x in texto.splitlines()) if l and not l.startswith("!") and not l.startswith("[")}


def huella(texto):
    return hashlib.sha256(texto.encode("utf-8")).hexdigest()


def traer(args):
    repos = sorted({f["repo"] for f in FUENTES.values()})
    with ThreadPoolExecutor(4) as hilos:
        revisiones = dict(zip(repos, hilos.map(revision_actual, repos)))
    for repo, rev in revisiones.items():
        assert REVISION.match(rev), repo
    nuevas = {n: armar(n, f, revisiones[f["repo"]]) for n, f in FUENTES.items()}
    registro, resumen = {}, []
    for nombre, texto in nuevas.items():
        ruta, ahora = LISTAS / nombre, reglas(texto)
        antes = reglas(ruta.read_text(encoding="utf-8")) if ruta.exists() else set()
        if len(ahora) < 100:
            raise Rechazada(f"{nombre}: solo trae {len(ahora)} reglas")
        if antes and len(ahora) < len(antes) * 2 / 3 and not args.aceptar_menos:
            raise Rechazada(f"{nombre}: encoge de {len(antes)} a {len(ahora)} reglas; revísalo y usa --aceptar-menos")
        f = FUENTES[nombre]
        registro[nombre] = {"titulo": f["titulo"], "repositorio": f["repo"], "revision": revisiones[f["repo"]],
                            "licencia": f["licencia"], "reglas": len(ahora), "sha256": huella(texto)}
        resumen.append(f"{nombre}: {len(ahora)} reglas (+{len(ahora - antes)} / -{len(antes - ahora)})")
    # Solo se escribe cuando todas han pasado.
    LISTAS.mkdir(exist_ok=True)
    for nombre, texto in nuevas.items():
        (LISTAS / nombre).write_text(texto, encoding="utf-8")
    fecha = args.fecha or datetime.date.today().isoformat()
    (LISTAS / "FUENTES.json").write_text(json.dumps({"fecha": fecha, "listas": registro}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("\n".join(resumen))


def comprobar():
    fuentes = json.loads((LISTAS / "FUENTES.json").read_text(encoding="utf-8"))["listas"]
    mal = [n for n, d in fuentes.items() if huella((LISTAS / n).read_text(encoding="utf-8")) != d["sha256"]]
    sobran = [p.name for p in LISTAS.glob("*.txt") if p.name not in fuentes]
    if mal or sobran:
        sys.exit(f"No coinciden con FUENTES.json: {', '.join(mal + sobran)}")
    print(f"{len(fuentes)} listas coinciden con sus huellas")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description="Trae las listas de filtros en una revisión exacta")
    p.add_argument("--comprobar", action="store_true", help="solo compara las huellas")
    p.add_argument("--aceptar-menos", action="store_true", help="acepta una lista que encoge mucho")
    p.add_argument("--fecha", help="fecha que se anota (AAAA-MM-DD); si falta, hoy")
    a = p.parse_args()
    try:
        comprobar() if a.comprobar else traer(a)
    except Rechazada as e:
        sys.exit(f"Rechazada: {e}")
