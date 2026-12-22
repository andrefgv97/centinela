"""Centinela. Un archivo por proceso. Sin red, rutas recibidas, shell ni registros."""
import base64
import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import signal
import struct
import subprocess
import sys
import tempfile

LIMITE = 64 * 1024 * 1024
BLOQUE = 192 * 1024
ENTERO = struct.Struct("=I")
ORIGEN = re.compile(r"chrome-extension://[a-p]{32}/")


def recibir(entrada):
    tam, = ENTERO.unpack(entrada.read(ENTERO.size))
    if not 0 < tam <= 4 * BLOQUE // 3 + 256:
        raise ValueError()
    raw = entrada.read(tam)
    if len(raw) != tam:
        raise ValueError()
    mensaje = json.loads(raw.decode("utf-8"))
    if not isinstance(mensaje, dict):
        raise ValueError()
    return mensaje


def enviar(salida, **mensaje):
    raw = json.dumps(mensaje, separators=(",", ":")).encode("ascii")
    salida.write(ENTERO.pack(len(raw)) + raw)
    salida.flush()


def base_reciente(texto, ahora):
    # Se ejecuta con TZ=UTC y LC_ALL=C. Sin daily, clamscan solo da su versión.
    partes = texto.strip().split("/")
    if len(partes) != 3 or not partes[0].startswith("ClamAV ") or not partes[1].isdigit():
        return False
    try:
        fecha = datetime.datetime.strptime(partes[2], "%a %b %d %H:%M:%S %Y")
    except ValueError:
        return False
    return datetime.timedelta(hours=-1) <= ahora - fecha <= datetime.timedelta(days=7)


def interpretar(resultado):
    texto = resultado.stdout.decode("utf-8", errors="replace")
    detectado = re.search(r"^stdin: ([A-Za-z0-9_:.@+/-]{1,160}) FOUND$", texto, re.M)
    if resultado.returncode == 1 and detectado:
        firma = detectado[1]
        if firma.startswith(("Heuristics.Limits.Exceeded", "Heuristics.Encrypted")):
            return {"estado": "incompleto"}
        if re.fullmatch(r"(?:Win\.Test\.|Clamav\.Test\.)?Eicar(?:[-._][\w.-]+)?", firma, re.I):
            return {"estado": "prueba"}
        return {"estado": "detectado", "firma": firma}
    if (resultado.returncode == 0 and not resultado.stderr.strip()
            and re.search(r"^Known viruses: [1-9]\d*$", texto, re.M)
            and re.search(r"^Scanned files: 1$", texto, re.M)
            and re.search(r"^Infected files: 0$", texto, re.M)
            and re.search(r"^stdin: OK$", texto, re.M)
            and not re.search(r"FOUND|ERROR|WARNING|Total errors:", texto)):
        return {"estado": "sinCoincidencia"}
    return {"estado": "error"}


def analizar(motor, contenido):
    with tempfile.TemporaryDirectory(prefix="centinela-") as tmp:
        opciones = ["--tempdir=" + tmp, "--alert-encrypted", "--alert-exceeds-max",
                    "--max-filesize=64M", "--max-scansize=128M", "--max-files=5000",
                    "--max-recursion=16", "--max-scantime=90000", "-"]
        # El límite externo vence antes que el interno, que podría omitir datos.
        proceso = subprocess.run([motor, *opciones], input=contenido,
                                 capture_output=True, timeout=75, check=False)
        return interpretar(proceso)


def atender(entrada, salida, motor):
    inicio = recibir(entrada)
    if (set(inicio) != {"version", "tam", "huella"} or type(inicio["version"]) is not int
            or inicio["version"] != 1 or type(inicio["tam"]) is not int
            or not 0 < inicio["tam"] <= LIMITE
            or not re.fullmatch(r"[0-9a-f]{64}", inicio["huella"])):
        raise ValueError()
    version = subprocess.run([motor, "--version"], stdin=subprocess.DEVNULL,
                             capture_output=True, timeout=8, check=True)
    if not base_reciente(version.stdout.decode("ascii"), datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)):
        enviar(salida, estado="actualizar")
        return
    contenido = bytearray()
    while len(contenido) < inicio["tam"]:
        enviar(salida, estado="listo", pos=len(contenido))
        bloque = recibir(entrada)
        if (set(bloque) != {"pos", "datos"} or type(bloque["pos"]) is not int
                or bloque["pos"] != len(contenido)):
            raise ValueError()
        datos = base64.b64decode(bloque["datos"], validate=True)
        if len(datos) != min(BLOQUE, inicio["tam"] - len(contenido)):
            raise ValueError()
        contenido.extend(datos)
    huella = hashlib.sha256(contenido).hexdigest()
    if huella != inicio["huella"]:
        enviar(salida, estado="cambio")
        return
    enviar(salida, huella=huella, **analizar(motor, contenido))


def interrumpir(_senal, _marco):
    # Dar oportunidad a subprocess y TemporaryDirectory de cerrar y limpiar.
    raise SystemExit(1)


def main():
    os.umask(0o077)
    os.environ.update(TZ="UTC", LC_ALL="C")
    signal.signal(signal.SIGALRM, interrumpir)
    signal.signal(signal.SIGTERM, interrumpir)
    signal.alarm(115)
    carpeta = Path(__file__).resolve().parent
    with (carpeta / "config.json").open(encoding="utf-8") as f:
        config = json.load(f)
    if len(sys.argv) < 2 or not ORIGEN.fullmatch(sys.argv[1]) or sys.argv[1] != config["origen"]:
        return 1
    motor = config["motor"]
    if not Path(motor).is_absolute():
        return 1
    try:
        atender(sys.stdin.buffer, sys.stdout.buffer, motor)
    except subprocess.TimeoutExpired:
        enviar(sys.stdout.buffer, estado="agotado")
    except (ValueError, TypeError, struct.error, OSError, subprocess.SubprocessError, RecursionError):
        enviar(sys.stdout.buffer, estado="error")
    return 0


if __name__ == "__main__":
    sys.exit(main())
