"""Pruebas del protocolo nativo, con una integración opcional con clamscan real."""
import base64
import datetime
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

from antivirus import conector as c

AV = Path(__file__).resolve().parents[1] / "antivirus"
ID = "abcdeffedcbaabcd" * 2
ORIGEN = "chrome-extension://" + ID + "/"
PRUEBA = (b"X5O!P%@AP[4\\PZX54(P^)7CC)7}$" + b"EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*")
LIMPIO = b"Ensayo el jueves, sala 2.\n"
AHORA = datetime.datetime.now(datetime.timezone.utc)
VERSION = b"ClamAV 1.4.6/100/" + AHORA.strftime("%a %b %d %H:%M:%S %Y").encode()
OK = b"stdin: OK\nKnown viruses: 10\nScanned files: 1\nInfected files: 0\n"


def proceso(salida, codigo=0, error=b""):
    return subprocess.CompletedProcess([], codigo, salida, error)


def tramas(b):
    salida = io.BytesIO()
    c.enviar(salida, version=1, tam=len(b), huella=hashlib.sha256(b).hexdigest())
    for pos in range(0, len(b), c.BLOQUE):
        c.enviar(salida, pos=pos, datos=base64.b64encode(b[pos:pos + c.BLOQUE]).decode())
    return salida.getvalue()


def respuestas(raw):
    buf = io.BytesIO(raw)
    while buf.tell() < len(raw):
        yield c.recibir(buf)


class Protocolo(unittest.TestCase):
    def test_bloques(self):
        datos = bytes(range(256)) * 1024
        salida = io.BytesIO()
        with patch("subprocess.run", side_effect=[proceso(VERSION), proceso(OK)]) as run:
            c.atender(io.BytesIO(tramas(datos)), salida, "/bin/clamscan")
            self.assertEqual(run.call_args.kwargs["input"], datos)
            self.assertNotIn("shell", run.call_args.kwargs)
            self.assertEqual(run.call_args.args[0][-1], "-")
        self.assertEqual(list(respuestas(salida.getvalue())), [
            {"estado": "listo", "pos": 0}, {"estado": "listo", "pos": c.BLOQUE},
            {"estado": "sinCoincidencia", "huella": hashlib.sha256(datos).hexdigest()}])

    def test_reciente(self):
        hoy = AHORA.replace(tzinfo=None)
        for dias, valido in ((-2, False), (0, True), (5, True), (9, False)):
            self.assertEqual(c.base_reciente(VERSION.decode(), hoy + datetime.timedelta(days=dias)), valido)
        for v in ("", "ClamAV 1.4.6", "ClamAV 1.4.6/0/unknown"):
            self.assertFalse(c.base_reciente(v, hoy))
        salida = io.BytesIO()
        with patch("subprocess.run", return_value=proceso(b"ClamAV 1.4.6")):
            c.atender(io.BytesIO(tramas(LIMPIO)), salida, "motor")
        self.assertEqual(list(respuestas(salida.getvalue())), [{"estado": "actualizar"}])

    def test_nunca_confundir_error_y_limpio(self):
        for r in (proceso(b""), proceso(b"stdin: OK"), proceso(OK, 2), proceso(OK, 1),
                  proceso(OK, 0, b"warning"), proceso(OK.replace(b": 10", b": 0")),
                  proceso(OK.replace(b"files: 1", b"files: 0")), proceso(OK + b"ERROR")):
            self.assertEqual(c.interpretar(r)["estado"], "error")
        for firma, estado in (("Heuristics.Limits.Exceeded.MaxFileSize", "incompleto"),
                              ("Heuristics.Encrypted.Zip", "incompleto"),
                              ("Win.Test.EICAR_HDB-1", "prueba"), ("Prueba.Valida", "detectado")):
            self.assertEqual(c.interpretar(proceso(("stdin: " + firma + " FOUND\n").encode(), 1))["estado"], estado)

    def test_no_acepta_rutas_formatos_invalidos_ni_datos_parciales(self):
        entrada = tramas(LIMPIO)
        cabecera = list(respuestas(entrada))[0]
        for raw in (entrada[:-1], c.ENTERO.pack(10**8), b"", b"abc",
                    entrada.replace(b'"pos":0', b'"pos":1'), entrada.replace(b'"datos":"', b'"datos":"/', 1)):
            with patch("subprocess.run", return_value=proceso(VERSION)), self.assertRaises((ValueError, c.struct.error)):
                c.atender(io.BytesIO(raw), io.BytesIO(), "motor")
        for cambio in ({"tam":0}, {"tam":c.LIMITE + 1}, {"tam":True}, {"ruta":"a"}, {"version":2}, {"huella":"a"}):
            buf = io.BytesIO()
            c.enviar(buf, **{**cabecera, **cambio})
            with self.assertRaises(ValueError):
                c.atender(io.BytesIO(buf.getvalue()), io.BytesIO(), "motor")

    def test_no_analiza_bytes_cambiados(self):
        datos = tramas(LIMPIO).replace(base64.b64encode(LIMPIO), base64.b64encode(b"X" * len(LIMPIO)))
        salida = io.BytesIO()
        with patch("subprocess.run", return_value=proceso(VERSION)) as run:
            c.atender(io.BytesIO(datos), salida, "motor")
            self.assertEqual(run.call_count, 1)
        self.assertEqual(list(respuestas(salida.getvalue()))[-1], {"estado": "cambio"})

    @unittest.skipUnless(sys.platform in ("darwin", "linux") and os.getuid() != 0, "instalación de usuario")
    def test_instalacion_y_origen(self):
        with tempfile.TemporaryDirectory() as tmp:
            raiz = Path(tmp)
            motor = raiz / "clamscan"
            motor.write_text("#!/bin/sh\necho 'ClamAV 1.4.6'\n")
            motor.chmod(0o700)
            env = dict(os.environ, HOME=tmp, XDG_CONFIG_HOME=tmp, PATH=tmp + os.pathsep + os.environ["PATH"])
            instalar = [sys.executable, str(AV / "instalar.py"), "edge", ID]
            subprocess.run(instalar, env=env, check=True, capture_output=True)
            ruta = next(raiz.rglob("com.centinela.clamav.json"))
            host = json.loads(ruta.read_text())
            self.assertEqual(host["allowed_origins"], [ORIGEN])
            self.assertEqual(Path(host["path"]).stat().st_mode & 0o777, 0o700)
            def ejecutar(origen):
                return subprocess.run([host["path"], origen], input=tramas(LIMPIO), capture_output=True, env=env)
            self.assertNotEqual(ejecutar(ORIGEN + "x").returncode, 0)
            self.assertEqual(list(respuestas(ejecutar(ORIGEN).stdout)), [{"estado": "actualizar"}])
            subprocess.run(instalar + ["--quitar"], env=env, check=True, capture_output=True)
            self.assertFalse(ruta.exists())
            self.assertFalse(Path(host["path"]).exists())

    @unittest.skipUnless(shutil.which("clamscan"), "instala clamscan para probar el motor")
    def test_clamav_real_con_base_de_prueba(self):
        # La firma local no suplanta una actualización oficial. Esta prueba
        # verifica el binario, el flujo por stdin, los ZIP y la lectura de la salida.
        with tempfile.TemporaryDirectory() as tmp:
            db = Path(tmp) / "centinela.hsb"
            db.write_text(f"{hashlib.sha256(PRUEBA).hexdigest()}:{len(PRUEBA)}:Win.Test.EICAR\n")
            original = subprocess.run
            def usar_base(cmd, **kwargs):
                return original([cmd[0], "-d", str(db), *cmd[1:]], **kwargs)
            zip_prueba = io.BytesIO()
            with zipfile.ZipFile(zip_prueba, "w", zipfile.ZIP_DEFLATED) as z:
                z.writestr("prueba.txt", PRUEBA)
            with patch("subprocess.run", side_effect=usar_base):
                for datos, estado in [(PRUEBA, "prueba"), (zip_prueba.getvalue(), "prueba"), (LIMPIO, "sinCoincidencia")]:
                    self.assertEqual(c.analizar(shutil.which("clamscan"), datos)["estado"], estado)


if __name__ == "__main__":
    unittest.main()
