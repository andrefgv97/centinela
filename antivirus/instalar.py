"""Registro local del conector de Centinela en macOS y Linux. Sin sudo."""
import argparse
import json
import os
from pathlib import Path
import re
import shutil
import sys
import tempfile

NOMBRE = "com.centinela.clamav"
NAVEGADORES = {
    "edge": ("Microsoft Edge", "microsoft-edge"),
    "chrome": ("Google/Chrome", "google-chrome"),
    "chromium": ("Chromium", "chromium"),
    "brave": ("BraveSoftware/Brave-Browser", "BraveSoftware/Brave-Browser"),
}


def escribir(ruta, texto, modo=0o600):
    with tempfile.NamedTemporaryFile(dir=ruta.parent, delete=False) as f:
        f.write(texto.encode("utf-8"))
    os.chmod(f.name, modo)
    os.replace(f.name, ruta)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("navegador", choices=NAVEGADORES)
    p.add_argument("id", help="ID de la extensión de 32 letras")
    p.add_argument("--quitar", action="store_true", help="Quitar solamente este registro")
    args = p.parse_args()
    if not re.fullmatch("[a-p]{32}", args.id):
        p.error("ID de extensión inválido")
    if sys.platform not in ("darwin", "linux"):
        p.error("El conector requiere macOS o Linux")
    if os.getuid() == 0:
        p.error("Usa tu propia cuenta, sin sudo")
    os.umask(0o077)
    mac = sys.platform == "darwin"
    raiz = Path.home() / "Library/Application Support" if mac else Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config")
    if not raiz.is_absolute():
        p.error("El directorio de configuración debe ser absoluto")
    destino = raiz / NAVEGADORES[args.navegador][0 if mac else 1] / "NativeMessagingHosts"
    registro = destino / (NOMBRE + ".json")
    carpeta = raiz / "Centinela" / args.navegador
    origen = "chrome-extension://" + args.id + "/"
    ruta = carpeta / "conector.py"
    config = carpeta / "config.json"
    host = {"name": NOMBRE, "type": "stdio", "description": "Centinela / ClamAV",
            "allowed_origins": [origen], "path": str(ruta)}
    if registro.exists() and json.loads(registro.read_text(encoding="utf-8")) != host:
        p.error("Ya hay otro registro. Quítalo con el ID anterior antes de continuar.")
    if args.quitar:
        if not registro.exists():
            p.error("No existe este registro")
        registro.unlink()
        for archivo in (config, ruta):
            archivo.unlink(missing_ok=True)
        if not any(carpeta.iterdir()):
            carpeta.rmdir()
        print("Conector retirado. ClamAV no se ha modificado.")
        return
    motor = shutil.which("clamscan")
    if not motor or not Path(motor).is_absolute():
        p.error("Falta clamscan en el PATH. Instala ClamAV antes de continuar.")
    python = sys.executable
    if not Path(python).is_absolute() or re.search(r"\s", python):
        p.error("Usa una instalación de Python 3 con ruta absoluta y sin espacios.")
    carpeta.mkdir(parents=True, exist_ok=True, mode=0o700)
    destino.mkdir(parents=True, exist_ok=True)
    fuente = Path(__file__).with_name("conector.py").read_text(encoding="utf-8")
    escribir(ruta, "#!" + python + " -I\n" + fuente, 0o700)
    escribir(config, json.dumps({"motor": motor, "origen": origen}))
    escribir(registro, json.dumps(host, indent=2))
    print("Registrado solo para", args.navegador, args.id)
    print("Comprueba las firmas con clamscan --version. Usa freshclam para actualizarlas.")


if __name__ == "__main__":
    main()
