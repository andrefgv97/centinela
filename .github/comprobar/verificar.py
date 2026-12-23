"""Publica solo contenidos idénticos a la versión ensayada. Recupera las fechas de archivo del ZIP original."""
import hashlib, json, os, sys, zipfile
from pathlib import Path
def sha(data):
    return hashlib.sha256(data).hexdigest()
def comparar(p, ref):
    with zipfile.ZipFile(p) as src:
        if src.testzip() or len(set(src.namelist())) != len(src.namelist()) or set(src.namelist()) != set(ref['archivos']):
            raise ValueError('Inventario diferente en '+p.name)
        dest = p.with_suffix('.temporal')
        with zipfile.ZipFile(dest, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=7) as z:
            for nombre, (fecha, modo, hash_original) in ref['archivos'].items():
                anterior = src.getinfo(nombre)
                contenido = src.read(anterior)
                if sha(contenido) != hash_original or (anterior.external_attr >> 16) != modo:
                    raise ValueError('Contenido o permisos distintos en '+nombre+' (SHA-256 '+sha(contenido)+')')
                i = zipfile.ZipInfo(nombre, tuple(fecha))
                i.external_attr = modo << 16
                i.create_system = 3
                z.writestr(i, contenido, compress_type=zipfile.ZIP_DEFLATED, compresslevel=7)
    os.replace(dest, p)
    h = sha(p.read_bytes())
    print(p.name, len(ref['archivos']), 'archivos idénticos. SHA-256:',h, 'ZIP idéntico:',h==ref['sha256'], flush=True)
    p.with_suffix('.zip.sha256').write_text(h+'  '+p.name+'\n')
def main():
    folder=Path(sys.argv[1])
    refs=json.loads(Path(__file__).with_name('originales.json').read_text())
    if set(refs) != {p.name for p in folder.glob('*.zip')}:
        raise ValueError('Distribuciones imprevistas')
    for name, ref in refs.items():
        comparar(folder/name, ref)
if __name__=='__main__': main()
