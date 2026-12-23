"""Ensayo aislado de la distribución Linux. Solo --actualizar habilita FreshClam."""
import argparse, base64, contextlib, hashlib, io, json, os, pathlib, shutil, struct, subprocess, tempfile, zipfile
P=pathlib.Path
def mandar(p,obj):
    b=json.dumps(obj).encode()
    p.stdin.write(struct.pack('<I',len(b))+b)
    p.stdin.flush()
def leer(p):
    n,=struct.unpack('<I',p.stdout.read(4))
    assert 0<n<=1024
    return json.loads(p.stdout.read(n))
def probar(origen,dir_temporal,actualizar,db):
    home=dir_temporal/'Perfil con espacios'
    home.mkdir()
    config=home/'.config'
    env=dict(HOME=str(home),XDG_CONFIG_HOME=str(config),PATH='/usr/bin:/bin')
    if actualizar:
        for k in ('SSL_CERT_FILE','CURL_CA_BUNDLE','HTTPS_PROXY','https_proxy','NO_PROXY','no_proxy'):
            if k in os.environ:env[k]=os.environ[k]
    def instalar(*args,fallo=False):
        r=subprocess.run([origen/'Iniciar Centinela',*args],env=env,capture_output=True,timeout=30)
        assert (r.returncode!=0)==fallo,r.stdout
    reg=config/'google-chrome/NativeMessagingHosts/com.centinela.integrado.json'
    instalar('chrome')
    instalar('chrome')
    datos=json.loads(reg.read_text())
    host=P(datos['path'])
    assert host.is_file() and host.parent.parent==config/'Centinela/Integrado'
    extension=host.parent/'extension'
    key=json.loads((extension/'manifest.json').read_text())['key']
    id_ext=''.join(chr(ord('a')+int(c,16)) for c in hashlib.sha256(base64.b64decode(key)).hexdigest()[:32])
    sitio='chrome-extension://'+id_ext+'/'
    assert datos['allowed_origins']==[sitio] and datos['type']=='stdio'
    assert subprocess.run([host,sitio+'sobra'],env=env,input=b'',capture_output=True).returncode!=0
    print('OK · registro, repetición, ruta privada, rechazo de origen ajeno',flush=True)
    def abrir():
        return subprocess.Popen([host,sitio],env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE)
    def gestionar(op):
        with abrir() as p:
            mandar(p,dict(version=2,accion=op))
            r=leer(p)
            assert p.wait(timeout=5)==0
            return r
    def revisar(b):
        with abrir() as p:
            h=hashlib.sha256(b).hexdigest()
            mandar(p,dict(version=1,tam=len(b),huella=h))
            for pos in range(0,len(b),192*1024):
                assert leer(p)==dict(estado='listo',pos=pos)
                mandar(p,dict(pos=pos,datos=base64.b64encode(b[pos:pos+192*1024]).decode()))
            r=leer(p)
            assert r['huella']==h and p.wait(timeout=5)==0
            return r['estado']
    assert gestionar('estado')['estado']=='ausente'
    with abrir() as p:
        mandar(p,dict(version=1,tam=1,huella='0'*64))
        assert leer(p)['estado']=='actualizar'
    print('OK · sin base no se transfieren datos ni se da un resultado limpio',flush=True)
    firmas=host.parent.parent/'firmas'
    if db:
        # Solo los archivos de base, nunca preferencias ni credenciales.
        for f in db.iterdir():
            if f.stem in ('main','daily','bytecode') and f.suffix in ('.cld','.cvd') and not f.is_symlink():
                shutil.copyfile(f,firmas/f.name)
        assert gestionar('estado')['estado']=='actualizar'
    if actualizar:
        respuesta=gestionar('actualizar')
        print('FreshClam',respuesta,flush=True)
        assert respuesta['estado']=='vigente' and gestionar('estado')==respuesta
        with abrir() as p:
            mandar(p,dict(version=1,tam=1,huella='0'*64))
            assert leer(p)['estado']=='listo'
            assert gestionar('estado')['estado']=='ocupado'
            mandar(p,dict(pos=0,datos='QQ=='))
            assert leer(p)['estado']=='cambio'
        print('OK · exclusión concurrente y rechazo de huella incorrecta',flush=True)
        for b,esperado in [(b'Prueba de ensayo en sala 8.\n','sinCoincidencia'),
              (b'X5O!P%@AP[4\\PZX54(P^)7CC)7}$'+b'EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*','prueba')]:
            temp=io.BytesIO()
            with zipfile.ZipFile(temp,'w',zipfile.ZIP_DEFLATED) as z:z.writestr('ejemplo.txt',b)
            veredicto=revisar(temp.getvalue())
            print('ZIP, motor real',veredicto,flush=True)
            assert veredicto==esperado
        bc=next(firmas.glob('bytecode.c?d'))
        original=bc.read_bytes()
        try:
            bc.write_bytes(original[:1024])
            assert gestionar('estado')['estado']=='actualizar'
        finally:bc.write_bytes(original)
        assert gestionar('estado')['estado']=='vigente'
        print('OK · base truncada rechazada y restauración comprobada',flush=True)
    original=reg.read_bytes()
    reg.write_text('{}')
    instalar('chrome',fallo=True)
    instalar('chrome','--quitar',fallo=True)
    assert reg.read_bytes()==b'{}'
    reg.write_bytes(original)
    instalar('chrome','--quitar')
    assert not reg.exists() and host.exists()
    instalar('chrome')
    print('OK · conservación de registros ajenos, desvinculación y nueva activación',flush=True)
if __name__=='__main__':
    if not __debug__: raise RuntimeError('Ejecuta sin -O')
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('paquete',type=P)
    ap.add_argument('--actualizar',action='store_true')
    ap.add_argument('--base-inicial',type=P)
    ap.add_argument('--perfil-temporal',type=P,help='Carpeta nueva. Conserva el perfil aislado para las pruebas de navegador.')
    a=ap.parse_args()
    if a.perfil_temporal: a.perfil_temporal.mkdir(mode=0o700)
    with (contextlib.nullcontext(a.perfil_temporal) if a.perfil_temporal else tempfile.TemporaryDirectory()) as td:
        probar(a.paquete.resolve(),P(td).resolve(),a.actualizar,a.base_inicial)
