"""Crea el instalador local de Centinela. No descarga nada ni accede al perfil de usuario."""
import argparse, hashlib, json, os, pathlib, plistlib, re, shutil, struct, subprocess, tempfile
P = pathlib.Path
here = P(__file__).resolve().parent
repo = here.parent
def digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()
def run(*args, **kw):
    subprocess.run(args, cwd=here, check=True, **kw)
def armar_fat(dest, bins):
    data=bytearray(8+20*len(bins))
    struct.pack_into('>II',data,0,0xcafebabe,len(bins))
    for i,p in enumerate(bins):
        data.extend(bytes(-len(data) % 16384))
        code=p.read_bytes()
        magic,cpu,sub=struct.unpack_from('<III',code)
        assert magic==0xfeedfacf and cpu==[0x1000007,0x100000c][i]
        struct.pack_into('>IIIII',data,8+i*20,cpu,sub,len(data),len(code),14)
        data.extend(code)
    dest.write_bytes(data)
    dest.chmod(0o755)
def build(os_name,arch,dest,flags):
    run('go','build','-trimpath','-buildvcs=false','-ldflags','-s -w -buildid= '+flags,'-o',dest,'.',
        env=dict(os.environ,CGO_ENABLED='0',GOOS=os_name,GOARCH=arch,GOTOOLCHAIN='local',GOPROXY='off'))
def paquete(motor,out,mac,sign):
    if out.exists(): raise FileExistsError(out)
    out.mkdir(parents=True)
    src=repo/'extension'
    info=json.loads((src/'manifest.json').read_text())
    # El instalador lleva su versión compilada: tiene que ser la de la extensión.
    assert info['version']==re.search(r'^const version = "([\d.]+)"',(here/'instalar.go').read_text(),re.M)[1]
    x,y,z=map(int,info['version'].split('.'))
    if mac:
        expected={r.split()[1]:r.split()[0] for r in (here/'proveedores/mac/MOTOR-SHA256SUMS').read_text().splitlines()}
        app=out/'Iniciar Centinela.app'
        c=app/'Contents'
        res=c/'Resources'
        srcdir=res/'paquete'
        exe=c/'MacOS/Centinela'
        exe.parent.mkdir(parents=True)
        res.mkdir()
        # Reutiliza el icono PNG de la extensión en un contenedor ICNS.
        logo=(src/'iconos/icono128.png').read_bytes()
        (res/'Centinela.icns').write_bytes(struct.pack('>4sI4sI',b'icns',len(logo)+16,b'ic07',len(logo)+8)+logo)
        (c/'Info.plist').write_bytes(plistlib.dumps(dict(CFBundleName='Iniciar Centinela',CFBundleDisplayName='Iniciar Centinela',
            CFBundleExecutable='Centinela',CFBundleIdentifier='com.centinela.activacion',CFBundleIconFile='Centinela.icns',
            CFBundlePackageType='APPL',CFBundleInfoDictionaryVersion='6.0',CFBundleVersion=str(x*10000+y*100+z),CFBundleShortVersionString=info['version'],
            CFBundleDevelopmentRegion='es',LSMinimumSystemVersion='14.8',LSUIElement=True,NSHighResolutionCapable=True)))
    else:
        expected={'motor/'+n:h for n,h in json.loads((here/'proveedores/linux/origen-linux.json').read_text())['archivos'].items()}
        srcdir=out/'recursos'
        exe=out/'Iniciar Centinela'
    shutil.copytree(src,srcdir/'extension',ignore=shutil.ignore_patterns('_metadata','.DS_Store','__pycache__','*.pyc'))
    shutil.copytree(motor,srcdir/'motor')
    inv={p.relative_to(srcdir).as_posix():digest(p) for p in sorted(srcdir.rglob('*')) if p.is_file()}
    assert {k:v for k,v in inv.items() if k.startswith('motor/')}==expected
    index=srcdir/'contenido.json'
    index.write_text(json.dumps(inv,sort_keys=True,indent=2)+'\n')
    flags='-X main.paqueteSHA='+digest(index)
    if mac:
        with tempfile.TemporaryDirectory() as td:
            bins=[P(td)/a for a in ('amd64','arm64')]
            def universal(target,params):
                for dest in bins: build('darwin',dest.name,dest,params)
                armar_fat(target,bins)
            host=srcdir/'anfitrion'
            universal(host,flags)
            run(sign,'sign','-C','/dev/null','--binary-identifier','com.centinela.integrado',host)
            h=digest(host)
            universal(exe,flags+' -X main.hostSHA='+h)
            run(sign,'sign','-C','/dev/null','--exclude','**',app)
            assert digest(host)==h
            run('python3',here/'proveedores/mac/verificar_firma.py',exe,host,*(srcdir/n for n in expected))
    else:
        build('linux','amd64',exe,flags)
    assert all(digest(srcdir/n)==h for n,h in inv.items())
    print('Conjunto verificado',len(inv),'archivos, clave',digest(index))
if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('plataforma',choices=['mac','linux'])
    parser.add_argument('motor',type=P)
    parser.add_argument('salida',type=P)
    parser.add_argument('--rcodesign',type=P)
    a=parser.parse_args()
    paquete(a.motor.resolve(),a.salida.resolve(),a.plataforma=='mac',a.rcodesign.resolve() if a.rcodesign else 'rcodesign')
