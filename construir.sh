#!/bin/sh
# Regenera lo que la extensión lleva dentro a partir de las listas de ./listas
# (que se traen a mano con herramientas/listas.py y se revisan antes; nunca en
# tiempo de ejecución). Si las listas son nuevas, antes hay que ejecutar
# «node herramientas/regex-chrome.js».
set -e
cd "$(dirname "$0")"
python3 -I herramientas/listas.py --comprobar
python3 -I herramientas/convertir.py extension > informe-conversion.json
echo "Listo. Reglas en extension/reglas y extension/ocultar; resumen en informe-conversion.json"
