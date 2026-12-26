# Un ratón y un teclado de verdad para la pantalla virtual de permisos.js: el
# servidor gráfico recibe lo mismo que si alguien los tocara (extensión XTest).
#
#   DISPLAY=:7 python3 raton.py clic:640,300 espera:1 Tab Return
#
# «oscuro» y «claro» esperan a que la pantalla lo esté: Chrome oscurece la página
# mientras hace una pregunta.
import ctypes
import sys
import time

X = ctypes.CDLL("libX11.so.6")
T = ctypes.CDLL("libXtst.so.6")
X.XOpenDisplay.restype = ctypes.c_void_p
X.XStringToKeysym.restype = ctypes.c_ulong
X.XDefaultRootWindow.restype = ctypes.c_ulong
X.XGetImage.restype = ctypes.c_void_p
X.XGetPixel.restype = ctypes.c_ulong
pantalla = ctypes.c_void_p(X.XOpenDisplay(None))


def mover(x, y):
    T.XTestFakeMotionEvent(pantalla, -1, x, y, 0)
    X.XFlush(pantalla)
    time.sleep(0.15)


def clic(x, y):
    mover(x, y)
    for pulsado in (1, 0):
        T.XTestFakeButtonEvent(pantalla, 1, pulsado, 0)
        X.XFlush(pantalla)
        time.sleep(0.05)


def tecla(nombre):
    codigo = X.XKeysymToKeycode(pantalla, ctypes.c_ulong(X.XStringToKeysym(nombre.encode())))
    for pulsada in (1, 0):
        T.XTestFakeKeyEvent(pantalla, codigo, pulsada, 0)
    X.XFlush(pantalla)


def luz(x, y):
    """Suma de rojo, verde y azul en ese punto: de 0 a 765."""
    raiz = ctypes.c_ulong(X.XDefaultRootWindow(pantalla))
    imagen = ctypes.c_void_p(X.XGetImage(pantalla, raiz, x, y, 1, 1, ctypes.c_ulong(0xFFFFFFFF), 2))
    punto = X.XGetPixel(imagen, 0, 0)
    X.XDestroyImage(imagen)
    return sum(punto >> d & 255 for d in (0, 8, 16))


def hasta(se_cumple, que):
    limite = time.monotonic() + 10
    while not se_cumple(luz(6, 880)):   # abajo a la izquierda, donde no hay nada escrito
        if time.monotonic() > limite:
            sys.exit(f"la pantalla no se puso {que}: ¿no salió la pregunta, o no se fue?")
        time.sleep(0.05)


if not pantalla.value:
    sys.exit("no hay pantalla")
for orden in sys.argv[1:]:
    que, _, datos = orden.partition(":")
    if que == "clic":
        clic(*map(int, datos.split(",")))
    elif que == "mover":
        mover(*map(int, datos.split(",")))
    elif que == "espera":
        time.sleep(float(datos))
    elif que == "oscuro":
        hasta(lambda suma: suma < 340, que)
    elif que == "claro":
        hasta(lambda suma: suma > 500, que)
    else:
        tecla(orden)
    time.sleep(0.1)
