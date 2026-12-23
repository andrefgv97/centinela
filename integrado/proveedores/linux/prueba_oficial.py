"""Comprobaciones de ClamAV con la base local oficial ya instalada por FreshClam."""
from pathlib import Path
import subprocess
import io
import tempfile
import sys
import re
from zipfile import ZipFile, ZIP_DEFLATED

def probar(motor, db):
    firmas=[]
    for nombre in ('daily','main','bytecode'):
        halladas=[db / (nombre + ext) for ext in ('.cvd','.cld') if (db / (nombre + ext)).is_file()]
        if len(halladas)!=1 or halladas[0].is_symlink(): raise ValueError(nombre)
        firmas.append('--database='+str(halladas[0]))
    with tempfile.TemporaryDirectory(dir=Path.cwd(), prefix='ensayo ') as tmp:
        cli=motor/'bin'/'clamscan'
        entorno=dict(LD_LIBRARY_PATH=str(motor/'lib'), HOME=tmp, LC_ALL='C', TZ='UTC', TMPDIR=tmp)
        version=subprocess.check_output([cli,'--database='+str(db),'--version'],env=entorno).decode().strip()
        print(version, flush=True)
        assert re.match(r'^ClamAV 1\.4\.7/\d+/.+$',version)
        parametros=[cli,*firmas,'--official-db-only=yes','--tempdir='+tmp,'--alert-encrypted','--alert-exceeds-max',
                    '--max-filesize=64M','--max-scansize=128M','--max-files=5000','--max-recursion=16','--max-scantime=90000','-']
        limpio=b'Ensayo el jueves, sala 2.\n'
        eicar=(b"X5O!P%@AP[4\\PZX54(P^)7CC)7}$" + b"EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*")
        for prueba in (False, True):
            for zip_ in (False, True):
                datos=eicar if prueba else limpio
                if zip_:
                    buffer=io.BytesIO()
                    with ZipFile(buffer,'w',ZIP_DEFLATED) as z:
                        z.writestr('ejemplo.txt',datos)
                    datos=buffer.getvalue()
                p=subprocess.run(parametros,cwd=tmp,input=datos,timeout=75,env=entorno,capture_output=True)
                print(('EICAR' if prueba else 'Control'), ('ZIP Deflate' if zip_ else 'Directo'), 'exit',p.returncode, flush=True)
                print(p.stdout.decode().strip(),p.stderr.decode().strip(),flush=True)
                assert p.returncode==int(prueba)
                assert b'Scanned files: 1' in p.stdout
                if prueba:
                    assert b'FOUND' in p.stdout and b'eicar' in p.stdout.lower()
                    assert b'Infected files: 1' in p.stdout
                else:
                    assert b'stdin: OK' in p.stdout and b'Infected files: 0' in p.stdout and not p.stderr.strip()


if __name__=='__main__':
    if not __debug__:raise RuntimeError("Ejecutar sin -O")
    probar(Path(sys.argv[1]).resolve(),Path(sys.argv[2]).resolve())
