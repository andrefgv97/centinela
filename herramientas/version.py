#!/usr/bin/env python3
"""
La versión de Centinela. Está escrita en dos sitios que tienen que decir lo
mismo, extension/manifest.json e integrado/instalar.go, y cada una tiene su
apartado en CAMBIOS.md, que es también la nota de su descarga.

Uso:
  python3 -I herramientas/version.py                      dice la versión
  python3 -I herramientas/version.py --notas              la nota de su descarga
  python3 -I herramientas/version.py --subir 1.7.0 -m "…"  la cambia en todas
      partes y abre su apartado en CAMBIOS.md; sin número, sube el último
"""
import argparse
import re
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
MANIFIESTO, INSTALADOR, CAMBIOS = RAIZ / "extension/manifest.json", RAIZ / "integrado/instalar.go", RAIZ / "CAMBIOS.md"
DONDE = {
    MANIFIESTO: re.compile(r'^  "version": "(\d+\.\d+\.\d+)",$', re.M),
    INSTALADOR: re.compile(r'^const version = "(\d+\.\d+\.\d+)"', re.M),
}
DESCARGAS = """
### Qué descargar

| Archivo | Para quién |
| --- | --- |
| `Centinela-{v}-Extension.zip` | Cualquier sistema: Windows, Mac, Linux o ChromeOS. Todo menos el antivirus ClamAV |
| `Centinela-{v}-Mac-Universal.zip` | macOS 14.8 o posterior, con ClamAV. Sin notarizar por Apple: si macOS no la deja abrir, `LEEME.txt` dice qué hacer |
| `Centinela-{v}-Linux-x64.zip` | Linux x86_64 con glibc 2.34 o posterior, con ClamAV |
| `Centinela-{v}-Fuentes.zip` | El código, las listas y las fuentes de ClamAV |

Descomprime y sigue `LEEME.txt`. Si ya tenías la 1.5.0 o posterior, la nueva ocupa su sitio y conserva tus ajustes. Cada ZIP lleva al lado su huella SHA-256.
"""


def leer(ruta):
    return ruta.read_text(encoding="utf-8")


def actual():
    vistas = {ruta: patron.search(leer(ruta))[1] for ruta, patron in DONDE.items()}
    if len(set(vistas.values())) != 1:
        sys.exit("Versiones distintas: " + ", ".join(f"{r.relative_to(RAIZ)} {v}" for r, v in vistas.items()))
    return vistas[MANIFIESTO]


def notas(v):
    m = re.search(rf"^## {re.escape(v)}\n(.*?)(?=^## |\Z)", leer(CAMBIOS), re.M | re.S)
    if not m or not m[1].strip():
        sys.exit(f"CAMBIOS.md no cuenta nada de la {v}")
    return m[1].strip() + "\n" + DESCARGAS.format(v=v)


def subir(v, texto):
    antes = actual()
    x, y, z = map(int, antes.split("."))
    v = v or f"{x}.{y}.{z + 1}"
    if not re.fullmatch(r"\d+\.\d+\.\d+", v) or tuple(map(int, v.split("."))) <= (x, y, z):
        sys.exit(f"{v} no es posterior a la {antes}")
    for ruta, patron in DONDE.items():
        ruta.write_text(patron.sub(lambda m: m[0].replace(antes, v), leer(ruta), count=1), encoding="utf-8")
    ruta = CAMBIOS
    ruta.write_text(re.sub(r"^## ", lambda _: f"## {v}\n\n{texto.strip()}\n\n## ", leer(ruta), count=1, flags=re.M), encoding="utf-8")
    return v


if __name__ == "__main__":
    p = argparse.ArgumentParser(description="La versión de Centinela")
    p.add_argument("--notas", action="store_true", help="la nota de la descarga de esta versión")
    p.add_argument("--subir", nargs="?", const="", metavar="X.Y.Z", help="pasa a esta versión")
    p.add_argument("-m", "--mensaje", help="qué cambia, para CAMBIOS.md")
    a = p.parse_args()
    if a.subir is not None:
        if not a.mensaje:
            p.error("di con -m qué cambia")
        print(subir(a.subir, a.mensaje))
    elif a.notas:
        print(notas(actual()), end="")
    else:
        print(actual())
