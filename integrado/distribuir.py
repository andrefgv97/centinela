"""Construye los paquetes que se publican con cada versión.

  Extension      la extensión sola, para cualquier sistema. Sale del repositorio
                 y de nada más: --solo-extension la construye sin descargar.
  Linux-x64      extensión, instalador y ClamAV.
  Mac-Universal  lo mismo para macOS.
  Fuentes        este repositorio y el código de ClamAV.

Los tres últimos se construyen en Linux x86_64."""
from pathlib import Path
import argparse, json, shutil, subprocess, sys, tarfile, tempfile, urllib.request, zipfile
from empaquetar import digest, paquete
raiz=Path(__file__).resolve().parent.parent
proveedores=raiz/'integrado/proveedores'
version=json.loads((raiz/'extension/manifest.json').read_text())['version']
nombre='Centinela-'+version
linux=json.loads((proveedores/'linux/origen-linux.json').read_text())
url_apple='https://github.com/indygreg/apple-platform-rs/releases/download/apple-codesign/0.29.0/apple-codesign-0.29.0-x86_64-unknown-linux-musl.tar.gz'
url_mac='https://github.com/Cisco-Talos/clamav/releases/download/clamav-1.4.7/clamav-1.4.7.macos.universal.pkg'

def obtener(url,h,cache,red):
    p=cache/url.split('/')[-1]
    if not p.exists() and red:
        with urllib.request.urlopen(url,timeout=150) as r, tempfile.NamedTemporaryFile(dir=cache,delete=False) as f:
            shutil.copyfileobj(r,f)
        if digest(Path(f.name))!=h:raise ValueError('Huella incorrecta para '+url)
        Path(f.name).replace(p)
    if not p.exists() or digest(p)!=h:raise ValueError('Falta el archivo correcto en '+str(p))
    return p

# La fecha de las listas, igual en todos los archivos: con ella, dos personas que
# construyan la misma versión obtienen el mismo ZIP.
fecha=tuple(map(int,json.loads((raiz/'listas/FUENTES.json').read_text())['fecha'].split('-')))+(0,0,0)

def incluir(src,zip_,prefix):
    for p in sorted(src.rglob('*')):
        rel=p.relative_to(src)
        if not p.is_file() or {'.DS_Store','_metadata','__pycache__','.git'}.intersection(rel.parts) or p.suffix=='.pyc': continue
        if p.is_symlink():raise ValueError(str(p))
        info=zipfile.ZipInfo((Path(prefix)/rel).as_posix(),fecha)
        info.external_attr=(0o100755 if p.stat().st_mode&0o100 else 0o100644)<<16
        info.compress_type=zipfile.ZIP_DEFLATED
        info.create_system=3
        zip_.writestr(info,p.read_bytes(),compresslevel=7)

def guia(nombre_,dest):
    """Copia una guía con el número de esta versión."""
    (dest/'LEEME.txt').write_text((raiz/'integrado'/nombre_).read_text(encoding='utf-8').replace('{VERSION}',version),encoding='utf-8')

def licencias(dest):
    dest.mkdir(exist_ok=True)
    shutil.copyfile(raiz/'LICENSE',dest/'Centinela.txt')
    shutil.copyfile(raiz/'listas/licencias/LEEME.md',dest/'Listas.md')
    shutil.copyfile(raiz/'listas/licencias/GPL-3.0.txt',dest/'GPL-3.0.txt')

def guardar(dir_,salida,sufijo):
    out=salida/(nombre+'-'+sufijo+'.zip')
    with zipfile.ZipFile(out,'w') as z:
        incluir(dir_,z,out.stem)
    with zipfile.ZipFile(out) as z:
        if z.testzip() is not None or len(z.namelist())!=len(set(z.namelist())):raise ValueError(out)
    suma=digest(out)+'  '+out.name
    (salida/(out.name+'.sha256')).write_text(suma+'\n')
    print(suma)

def extension_sola(salida):
    salida.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory() as work:
        dest=Path(work)/'Extension'
        shutil.copytree(raiz/'extension',dest/'extension',ignore=shutil.ignore_patterns('_metadata','.DS_Store'))
        guia('Inicio-Extension.txt',dest)
        licencias(dest/'Licencias')
        guardar(dest,salida,'Extension')

def distribuir(salida,cache,red):
    cache.mkdir(parents=True,exist_ok=True)
    extension_sola(salida)
    src=obtener(linux['fuente']['url'],linux['fuente']['sha256'],cache,red)
    obtener(linux['paquete']['url'],linux['paquete']['sha256'],cache,red)
    pkg=obtener(url_mac,'283368d9c4c3a44308caf3ed1924cc88612d5a0513301f1b0a199379c96613e1',cache,red)
    firma=obtener(url_apple,'dbe85cedd8ee4217b64e9a0e4c2aef92ab8bcaaa41f20bde99781ff02e600002',cache,red)
    with tempfile.TemporaryDirectory() as work:
        d=Path(work)
        rc=d/'rcodesign'
        with tarfile.open(firma) as t:
            with t.extractfile('apple-codesign-0.29.0-x86_64-unknown-linux-musl/rcodesign') as f, rc.open('xb') as g:
                shutil.copyfileobj(f,g)
        rc.chmod(0o700)
        call=lambda *a:subprocess.run([sys.executable,*a],check=True,cwd=d)
        call(proveedores/'linux/preparar_linux.py',d/'lin','--cache',cache)
        call(proveedores/'linux/prueba_linux.py',d/'lin/motor')
        call(proveedores/'mac/preparar_motor.py',pkg,d/'mac','--rcodesign',rc)
        for mac,sufijo,motor in ((False,'Linux-x64',d/'lin/motor'),(True,'Mac-Universal',d/'mac')):
            dest=d/sufijo
            paquete(motor,dest,mac,rc)
            if not mac:call(raiz/'pruebas/instalacion_integrada.py',dest)
            guia('Inicio-Mac.txt' if mac else 'Inicio-Linux.txt',dest)
            shutil.copyfile(raiz/'antivirus/LEEME.md',dest/'Guia-del-antivirus.md')
            shutil.copytree(d/'lin/licencias',dest/'Licencias/ClamAV')
            licencias(dest/'Licencias')
            shutil.copyfile(raiz/'integrado/GO-LICENSE.txt',dest/'Licencias/Go.txt')
            shutil.copyfile(raiz/'integrado/AVISOS.md',dest/'Licencias/AVISOS.md')
            guardar(dest,salida,sufijo)
        fuentes=d/'Fuentes'
        fuentes.mkdir()
        shutil.copyfile(src,fuentes/src.name)
        shutil.copytree(d/'lin/licencias',fuentes/'Licencias-ClamAV')
        # Lista explícita. Se omiten perfiles, descargas, CSV y registros privados.
        for nombre_dir in ('.github','capturas','extension','listas','pruebas','herramientas','antivirus','integrado'):
            shutil.copytree(raiz/nombre_dir,fuentes/'Centinela'/nombre_dir,
                ignore=shutil.ignore_patterns('_metadata','*.pyc','__pycache__','.DS_Store','*.zip'))
        for doc in ['.gitattributes','.gitignore','LICENSE','AUDITORIA.md','CAMBIOS.md','README.md','PRUEBAS-CORREO.md','construir.sh','informe-conversion.json']:
            shutil.copyfile(raiz/doc,fuentes/'Centinela'/doc)
        (fuentes/'Centinela/construir.sh').chmod(0o755)
        shutil.copyfile(raiz/'integrado/AVISOS.md',fuentes/'LEEME.md')
        guardar(fuentes,salida,'Fuentes')

if __name__=='__main__':
    if not __debug__:raise RuntimeError('Ejecutar sin -O')
    ap=argparse.ArgumentParser(description=__doc__,formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('salida',type=Path)
    ap.add_argument('--cache',type=Path,help='carpeta con el motor y las herramientas de construcción')
    ap.add_argument('--descargar',action='store_true',help='descarga lo que falte en esa carpeta y comprueba su huella')
    ap.add_argument('--solo-extension',action='store_true',help='solo el paquete sin motor, sin descargar nada')
    a=ap.parse_args()
    if a.solo_extension:extension_sola(a.salida.resolve())
    elif a.cache:distribuir(a.salida.resolve(),a.cache.resolve(),a.descargar)
    else:ap.error('hace falta --cache')
