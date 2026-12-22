"""Regenera las firmas desde un clon local de eset/malware-ioc. Sin red."""
import hashlib
from pathlib import Path
import re
import subprocess
import sys

REV = "b32ec0c4fba9c45421d72749fe09ae8b703d318f"
DESTINO = Path(__file__).resolve().parents[1] / "extension" / "correo"


def generar(repo):
    def git(*args):
        return subprocess.check_output(["git", "-C", repo, *args]).decode("utf-8")

    rutas = [p for p in git("ls-tree", "-r", "--name-only", REV).splitlines()
             if p.endswith("/samples.sha256")]
    hashes = set()
    for ruta in rutas:
        for valor in git("show", REV + ":" + ruta).splitlines():
            valor = valor.strip().lower()
            if not valor:
                continue
            if not re.fullmatch("[0-9a-f]{64}", valor) or valor == hashlib.sha256(b"").hexdigest():
                raise ValueError("Revisa " + ruta)
            hashes.add(valor)
    fecha = git("show", "-s", "--format=%cs", REV).strip()
    lista = "\n".join(sorted(hashes))
    sello = hashlib.sha256(lista.encode("ascii")).hexdigest()
    if not hashes or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", fecha):
        raise ValueError("Fuente incompleta")
    js = ('// Generado por herramientas/firmas.py. ESET, licencia en ESET-LICENSE.txt.\n'
          'globalThis.CentinelaFirmas = Object.freeze({\n'
          f'  revision: "{REV}", fecha: "{fecha}", total: {len(hashes)},\n'
          f'  sha256: "{sello}",\n'
          f'  lista: `{lista}`\n}});\n')
    licencia = git("show", REV + ":LICENSE")
    (DESTINO / "ESET-LICENSE.txt").write_text(licencia, encoding="utf-8")
    (DESTINO / "firmas.js").write_text(js, encoding="utf-8")
    print(len(rutas), "listas,", len(hashes), "huellas únicas.", sello)


if __name__ == "__main__":
    generar(sys.argv[1])
