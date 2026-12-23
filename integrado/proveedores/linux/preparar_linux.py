"""Reproduce el subconjunto portátil de la distribución oficial de ClamAV, sin sudo."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
from urllib.request import urlopen


def verificar(ruta, huella):
    h = sha256()
    with ruta.open('rb') as f:
        for bloque in iter(lambda: f.read(2**20), b''):
            h.update(bloque)
    if h.hexdigest() != huella:
        raise ValueError("SHA-256 incorrecto: " + str(ruta))


def preparar(paquete, origen, ruta, descargar):
    destino = ruta / origen['url'].rsplit('/', 1)[1]
    if not destino.exists() and descargar:
        with urlopen(origen['url'], timeout=120) as respuesta, destino.open('xb') as archivo:
            shutil.copyfileobj(respuesta, archivo)
    verificar(destino, origen['sha256'])
    print(paquete, origen['sha256'])
    return destino


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('destino', type=Path, help='directorio nuevo que contendrá motor/ y licencias/')
    parser.add_argument('--cache', type=Path, default=Path.cwd(), help='directorio del .deb y la fuente .tar.gz')
    parser.add_argument('--descargar', action='store_true', help='descargar solo los paquetes oficiales que falten')
    args = parser.parse_args()
    origen = json.loads(Path(__file__).with_name('origen-linux.json').read_text())
    args.cache.mkdir(parents=True, exist_ok=True)
    paquete, tar = (preparar(k, origen[k], args.cache, args.descargar) for k in ('paquete','fuente'))
    dest = args.destino
    dest.mkdir(mode=0o700)
    with tempfile.TemporaryDirectory(dir=dest) as d:
        subprocess.run(['dpkg-deb','-x',str(paquete.resolve()),d], check=True)
        for nombre, huella in origen['archivos'].items():
            fuente = Path(d)/'usr/local'/nombre
            ruta = dest/'motor'/nombre
            ruta.parent.mkdir(exist_ok=True, parents=True)
            verificar(fuente, huella)
            shutil.copyfile(fuente,ruta)
            ruta.chmod(0o755 if nombre.startswith('bin/') else 0o644)
    with tarfile.open(tar) as src:
        patron = 'clamav-' + origen['version'] + '/'
        nombres = {'libclammspack/COPYING.LIB': 'COPYING.LIB', 'libclamunrar/license.txt': 'COPYING.unrar.txt',
                   'COPYING.txt': 'COPYING.txt','README.md':'README.md'}
        for miembro in src:
            if not miembro.isfile() or not miembro.name.startswith(patron):
                continue
            nombre = miembro.name[len(patron):]
            copia = nombres.get(nombre, nombre if nombre.startswith('COPYING/') else None)
            if copia and '..' not in Path(copia).parts:
                destino = dest/'licencias'/copia
                destino.parent.mkdir(exist_ok=True, parents=True)
                with src.extractfile(miembro) as f, destino.open('xb') as out:
                    shutil.copyfileobj(f, out)
    print('Motor preparado en', dest)


if __name__=='__main__':
    main()
