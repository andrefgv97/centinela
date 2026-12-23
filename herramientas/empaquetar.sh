#!/bin/sh
# Solo para desarrollo en Linux x86_64. La descarga de dependencias es explícita.
set -eu
cd "$(dirname "$0")/.."
cache=${CENTINELA_CACHE:-"${XDG_CACHE_HOME:-$HOME/.cache}/centinela"}
destino=$1
shift
python3 integrado/distribuir.py "$destino" --cache "$cache" "$@"
