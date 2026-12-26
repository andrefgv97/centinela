#!/bin/sh
# Prepara el navegador de las pruebas en GitHub Actions, en Linux, Windows o Mac.
# Playwright (que lo maneja) y Chrome for Testing se ponen fuera del repositorio
# y no se empaquetan.
#
#   sh pruebas/e2e/preparar.sh [120]
#
# Sin nada, el Chrome que tiene hoy la gente; con 120, el más antiguo que admite
# el manifiesto (solo en Linux). Los dos salen del almacén de Google, y de cada
# archivo se comprueba la huella. Para pasar a otro Chrome se cambian aquí la
# versión y las cuatro huellas.
set -eu
almacen=https://storage.googleapis.com/chrome-for-testing-public
version=159.0.8154.112
case "$(uname -s)-$(uname -m)" in
  Linux-*) sistema=linux64 huella=6b10f4a9d82f26bff4c2ad4884f3ff955245de7cd8c9ec0745eee485fdd2f4eb ;;
  Darwin-arm64) sistema=mac-arm64 huella=5e17989f49537c43cc79c976d395f59fdae24d3e5c819922fd7ead662d9ad743 ;;
  Darwin-*) sistema=mac-x64 huella=01d22a50096e9d46979845ec0b71ae54c2bc13334a474575ef7c7bd3f6c3a2dd ;;
  *) sistema=win64 huella=15213afbf51b58d415731ad42d53fac7e2151b534c4325c2b14c5899e9ca9f31 ;;
esac
if [ "${1:-}" = 120 ]; then
  version=120.0.6099.109 sistema=linux64 huella=bcb22c5242aabf184c6fadd86ee58b3ae35739177edac9de3938ed33791d4ddf
fi
case $sistema in
  win64) programa=chrome.exe ;;
  mac-*) programa="Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing" ;;
  *) programa=chrome ;;
esac

# En Windows las rutas se escriben D:/así: las entienden Node y las órdenes de aquí.
temporal=$RUNNER_TEMP
! command -v cygpath > /dev/null || temporal=$(cygpath -m "$temporal")
destino="$temporal/navegador"
mkdir -p "$destino"
npm install --no-save --no-audit --no-fund --ignore-scripts --prefix "$destino" playwright@1.63.0
curl -sSf --retry 3 -o "$destino/chrome.zip" "$almacen/$version/$sistema/chrome-$sistema.zip"
echo "$huella  $destino/chrome.zip" | if command -v sha256sum > /dev/null; then sha256sum -c -; else shasum -a 256 -c -; fi
case $sistema in   # en Windows no hay unzip, pero su tar abre los ZIP
  win64) "$SYSTEMROOT/System32/tar.exe" -xf "$destino/chrome.zip" -C "$destino" ;;
  *) unzip -q "$destino/chrome.zip" -d "$destino" ;;
esac
# La pantalla virtual, con ratón y teclado, que usan permisos.js y compañía.
[ "$sistema" != linux64 ] || sudo apt-get install -y -qq xvfb libxtst6 > /dev/null

echo "NODE_PATH=$destino/node_modules" >> "$GITHUB_ENV"
echo "CENTINELA_CHROMIUM=$destino/chrome-$sistema/$programa" >> "$GITHUB_ENV"
