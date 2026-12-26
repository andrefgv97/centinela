# Un ratón y un teclado de verdad para la pantalla virtual de permisos.js: el
# servidor gráfico recibe lo mismo que si alguien los tocara (extensión XTest).
#
#   DISPLAY=:7 python3 raton.py clic:640,300 espera:1 Tab Return
import ctypes
import sys
import time

X = ctypes.CDLL("libX11.so.6")
T = ctypes.CDLL("libXtst.so.6")
X.XOpenDisplay.restype = ctypes.c_void_p
X.XStringToKeysym.restype = ctypes.c_ulong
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
    else:
        tecla(orden)
    time.sleep(0.1)
