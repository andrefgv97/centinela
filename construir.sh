#!/bin/sh
# Regenera las reglas de la extensión a partir de las listas en ./listas
# (que se actualizan a mano, revisándolas antes; nunca en tiempo de ejecución).
set -e
cd "$(dirname "$0")"
python3 -I herramientas/convertir.py extension listas/easylist.txt:anuncios listas/easyprivacy.txt:rastreadores > informe-conversion.json
sha256sum listas/*.txt > listas/SHA256SUMS
echo "Listo. Reglas en extension/reglas, resumen en informe-conversion.json"
