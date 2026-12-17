// Genera extension/correo/datos.js a partir de herramientas/datos-correo.json.
// Uso: node herramientas/datos-correo.js
// Los datos van en un archivo aparte (y versionado) para poder revisarlos y
// actualizarlos sin tocar el motor.
"use strict";
const fs = require("fs");
const path = require("path");
const raiz = path.join(__dirname, "..");
const datos = JSON.parse(fs.readFileSync(path.join(__dirname, "datos-correo.json"), "utf8"));
const js = "// Generado por herramientas/datos-correo.js. No editar a mano.\n" +
  "// Datos del módulo Correo seguro: marcas, listas y reglas de texto.\n" +
  "globalThis.CENTINELA_DATOS_CORREO = " + JSON.stringify(datos) + ";\n";
fs.writeFileSync(path.join(raiz, "extension", "correo", "datos.js"), js);
console.log("extension/correo/datos.js:", js.length, "bytes");
