"""Prueba el motor empaquetado con firmas de laboratorio. No accede a Internet."""
from hashlib import sha256
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
from zipfile import ZipFile, ZIP_DEFLATED


def probar(motor):
    origen = json.loads(Path(__file__).with_name("origen-linux.json").read_text())
    for archivo, esperado in origen["archivos"].items():
        if sha256((motor/archivo).read_bytes()).hexdigest() != esperado:
            raise ValueError("SHA-256 incorrecto: " + archivo)
    print('5 archivos del motor corresponden al .deb original')
    with tempfile.TemporaryDirectory(dir=Path.cwd(), prefix='prueba con espacios ') as tmp:
        ruta=Path(tmp)
        db=ruta/'firmas de laboratorio'
        db.mkdir()
        remoto = motor/'bin'/'freshclam'
        local = motor/'bin'/'clamscan'
        entorno = dict(LD_LIBRARY_PATH=str(motor/'lib'), HOME=str(ruta), LC_ALL='C', TZ='UTC', TMPDIR=str(ruta))
        def lanzar(args, datos=b'', codigo=0):
            p = subprocess.run(args, cwd=tmp, input=datos, timeout=20, env=entorno, capture_output=True)
            if p.returncode!=codigo or (p.stderr.strip() and codigo==0):
                raise RuntimeError((p.returncode,p.stdout,p.stderr))
            return p.stdout
        config=ruta/'freshclam.conf'
        config.write_text('DatabaseMirror database.clamav.net\nTestDatabases yes\n')
        ver = b'ClamAV ' + origen['version'].encode()
        assert lanzar([remoto,'--config-file='+str(config),'--datadir='+str(db),'--version']).strip()==ver
        consulta=[local,'--database='+str(db),'--version']
        assert lanzar(consulta).strip()==ver
        print('FreshClam y ClamScan 1.4.7, carpeta privada y ausencia de daily detectada')
        parametros=[local,'--database='+str(db),'--tempdir='+str(ruta),'--alert-encrypted','--alert-exceeds-max',
                    '--max-filesize=64M','--max-scansize=128M','--max-files=5000','--max-recursion=16','--max-scantime=90000']
        limpio=b'Ensayo el jueves, sala 2.\n'
        assert b'stdin: OK' not in lanzar([*parametros,'--official-db-only=yes','-'],limpio,2)
        eicar=(b"X5O!P%@AP[4\\PZX54(P^)7CC)7}$" + b"EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*")
        assert len(eicar)==68
        (db/'prueba.hsb').write_text(sha256(eicar).hexdigest()+':68:Win.Test.EICAR\n')
        assert lanzar(consulta).strip()==ver
        assert b'stdin: OK' not in lanzar([*parametros,'--official-db-only=yes','-'],limpio,2)
        print('Una carpeta vacía o con una firma ajena no habilita el modo oficial')
        for prueba in (False, True):
            for zip_ in (False, True):
                datos=eicar if prueba else limpio
                if zip_:
                    buffer=io.BytesIO()
                    with ZipFile(buffer,'w',ZIP_DEFLATED) as z:
                        z.writestr('ejemplo.txt',datos)
                    datos=buffer.getvalue()
                resultado=lanzar([*parametros,'-'],datos,int(prueba))
                assert b'Scanned files: 1' in resultado
                if prueba:
                    assert b'stdin: Win.Test.EICAR.UNOFFICIAL FOUND' in resultado
                    assert b'Infected files: 1' in resultado
                else:
                    assert b'stdin: OK' in resultado and b'Infected files: 0' in resultado
                print('OK', 'EICAR' if prueba else 'control', 'ZIP Deflate' if zip_ else 'directo')


if __name__=='__main__':
    if not __debug__: raise RuntimeError("Ejecutar sin -O")
    probar(Path(sys.argv[1] if len(sys.argv)>1 else 'motor').resolve())
