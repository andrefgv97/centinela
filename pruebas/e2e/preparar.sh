#!/bin/sh
# Prepara el navegador de las pruebas en GitHub Actions, en Linux, Windows o Mac.
# Playwright y Chromium se instalan fuera del repositorio y no se empaquetan.
set -eu
destino="$RUNNER_TEMP/pw"
npm install --no-save --no-audit --no-fund --ignore-scripts --prefix "$destino" playwright@1.63.0
node "$destino/node_modules/playwright/cli.js" install --with-deps chromium
echo "NODE_PATH=$destino/node_modules" >> "$GITHUB_ENV"
# La pantalla virtual con ratón y teclado que usan permisos.js y compañía.
[ "$(uname)" != Linux ] || sudo apt-get install -y -qq xvfb libxtst6
