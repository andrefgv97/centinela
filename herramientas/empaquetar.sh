#!/bin/sh
# Construye la distribución instalable sin perfiles, índices, correos ni cachés.
set -eu
cd "$(dirname "$0")/.."
version=$(python3 -c 'import json;print(json.load(open("extension/manifest.json"))["version"])')
nombre="centinela-v$version"
salida=$(cd "$1" && pwd)
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
mkdir -p "$temp/$nombre/antivirus"
cp -R extension "$temp/$nombre/"
cp antivirus/*.py antivirus/LEEME.md "$temp/$nombre/antivirus/"
cp LICENSE README.md AUDITORIA.md PRUEBAS-CORREO.md "$temp/$nombre/"
cd "$temp"
zip -qr "$nombre.zip" "$nombre" -x '*/_metadata/*' '*/.DS_Store' '*/__pycache__/*' '*.pyc'
mv "$nombre.zip" "$salida/"
