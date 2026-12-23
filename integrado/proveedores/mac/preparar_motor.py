"""Prepara la edición privada macOS Universal de ClamAV para Centinela.

Python 3.9 o posterior y rcodesign 0.29.0. Recibe el PKG original de Cisco Talos.
No usa la red, no ejecuta esos binarios ni instala componentes de sistema.
Modificación del 22 de diciembre de 2026. Licencia del script GPL-2.0-only.
"""
import argparse
import gzip
import hashlib
import io
import pathlib
import stat
import struct
import subprocess
import tempfile
import xml.etree.ElementTree as ET
import zlib
from verificar_firma import inspect, require

PKG_SHA = '283368d9c4c3a44308caf3ed1924cc88612d5a0513301f1b0a199379c96613e1'
PKG_URL = 'https://github.com/Cisco-Talos/clamav/releases/download/clamav-1.4.7/clamav-1.4.7.macos.universal.pkg'
PARTS = {
    'bin/clamscan': 'bin/clamscan',
    'bin/freshclam': 'bin/freshclam',
    'lib/libclammspack.0.8.0.dylib': 'lib/libclammspack.0.dylib',
    'lib/libfreshclam.3.0.2.dylib': 'lib/libfreshclam.3.dylib',
    'lib/libclamav.12.0.3.dylib': 'lib/libclamav.12.dylib',
}
OLD = b'/usr/local/clamav/lib\0'
NEW = b'@loader_path/../lib\0'
PREFIX = './usr/local/clamav/'

def extract_cpio(source, dest):
    with gzip.GzipFile(fileobj=io.BytesIO(source)) as stream:
        while True:
            h = stream.read(76)
            require(len(h)==76 and h[:6]==b'070707', 'formato cpio')
            mode, namesize, size = int(h[18:24],8), int(h[59:65],8), int(h[65:],8)
            path = stream.read(namesize)[:-1].decode()
            if path == 'TRAILER!!!':
                return
            if stat.S_ISREG(mode) and path.startswith(PREFIX) and path[len(PREFIX):] in PARTS:
                name=PARTS[path[len(PREFIX):]]
                file = dest/name
                require(not file.exists(), 'archivo duplicado')
                data=stream.read(size)
                # Una LC_RPATH por arquitectura. libclamav usa además SEARCH_LIBDIR
                # para los módulos opcionales, que se restringe al directorio local.
                count = 4 if name == 'lib/libclamav.12.dylib' else 2
                require(len(data)==size and data.count(OLD)==count, 'rutas originales')
                data=data.replace(OLD,NEW.ljust(len(OLD),b'\0'))
                file.write_bytes(data)
                file.chmod(0o755)
            else:
                stream.seek(size,1)

def extract(pkg, dest):
    require(hashlib.sha256(pkg).hexdigest() == PKG_SHA,'SHA-256 del PKG original incorrecto')
    magic, head, ver, compressed, uncompressed, _ = struct.unpack_from('>IHHQQI',pkg)
    require(magic == 0x78617221 and ver == 1,'formato XAR')
    base = head+compressed
    toc = zlib.decompress(pkg[head:base])
    require(len(toc)==uncompressed,'índice XAR')
    (dest/'bin').mkdir()
    (dest/'lib').mkdir()
    for folder in ET.fromstring(toc).findall('./toc/file'):
        if folder.findtext('name') not in ('clamav-1.4.7.macos.universal-programs.pkg','clamav-1.4.7.macos.universal-libraries.pkg'):
            continue
        for f in folder.findall('file'):
            if f.findtext('name')=='Payload':
                pos=base+int(f.findtext('data/offset'))
                extract_cpio(pkg[pos:pos+int(f.findtext('data/length'))],dest)

def check(file,identifier):
    names = set()
    require(OLD not in file.read_bytes(),'referencia antigua a librerías')
    for arch, ident, flags, cmds in inspect(file):
        require(ident==identifier and flags == 0x302,'firma ad hoc de desarrollo')
        names.add(arch)
        rpaths=[]
        for cmd, data in cmds:
            if cmd==0x32:
                require(struct.unpack_from('<II',data,8)==(1,0xe0800),'versión mínima macOS')
            if cmd not in (0x8000001c, 12, 13, 0x80000018, 0x8000001f, 0x80000023):
                continue
            ptr=struct.unpack_from('<I',data,8)[0]
            value=data[ptr:data.index(b'\0',ptr)].decode()
            if cmd==0x8000001c:
                rpaths.append(value)
            elif value.startswith('@rpath/'):
                name='lib/'+value[len('@rpath/'):]
                require(name in PARTS.values(),'dependencia ausente')
            else:
                require(value.startswith(('/usr/lib/','/System/Library/Frameworks/')), 'dependencia externa')
        require(rpaths==[NEW[:-1].decode()],'RPATH no local')
    require(names=={'x86_64','arm64'},'se requiere una compilación universal')

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('pkg',type=pathlib.Path, help=PKG_URL)
    p.add_argument('destino',type=pathlib.Path,help='carpeta nueva donde se escribirán bin y lib')
    p.add_argument('--rcodesign',default='rcodesign')
    args=p.parse_args()
    require(not args.destino.exists(), 'el directorio ya existe')
    require(subprocess.check_output([args.rcodesign, '--version']).strip()==b'apple-codesign 0.29.0', 'versión de rcodesign')
    with tempfile.TemporaryDirectory(dir=args.destino.parent) as tmp:
        dest=pathlib.Path(tmp)/'motor'
        dest.mkdir()
        extract(args.pkg.read_bytes(), dest)
        for path in PARTS.values():
            file=dest/path
            ident='com.centinela.motor.'+file.name
            subprocess.run([args.rcodesign,'sign','-C','/dev/null','--binary-identifier',ident,
                            '--code-signature-flags','hard','--code-signature-flags','kill',str(file)],check=True)
            check(file,ident)
        dest.rename(args.destino)

if __name__=='__main__':
    main()
