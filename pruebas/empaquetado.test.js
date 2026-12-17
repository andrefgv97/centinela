// Comprobaciones sobre lo que se empaqueta en la extensión: ni red, ni eval, ni
// código en línea, y todo lo que las páginas piden existe dentro de la carpeta.
// La primera prueba repite aquí la comprobación del flujo de publicación
// (.github/workflows/release.yml) para enterarse antes de publicar.
// Ejecutar: node --test pruebas/*.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const EXT = path.join(__dirname, "..", "extension");
const leer = (...p) => fs.readFileSync(path.join(EXT, ...p), "utf8");
function archivos(dir = EXT, lista = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const ruta = path.join(dir, e.name);
    if (e.isDirectory()) archivos(ruta, lista); else lista.push(ruta);
  }
  return lista;
}
const TODOS = archivos();
const rel = (ruta) => path.relative(EXT, ruta).split(path.sep).join("/");

test("ni llamadas de red ni eval en el código (igual que el flujo de publicación)", () => {
  const flujo = fs.readFileSync(path.join(__dirname, "..", ".github", "workflows", "release.yml"), "utf8");
  const patron = /grep -nE '([^']+)' -r --include='\*\.js' --include='\*\.html' extension/.exec(flujo);
  assert.ok(patron, "el flujo de publicación sigue comprobando el código");
  // La misma expresión que usa grep -E (aquí no lleva nada que JavaScript lea distinto).
  const prohibido = new RegExp(patron[1]);
  const fallos = [];
  for (const ruta of TODOS.filter((r) => /\.(?:js|html)$/.test(r))) {
    fs.readFileSync(ruta, "utf8").split("\n").forEach((linea, i) => {
      if (prohibido.test(linea)) fallos.push(`${rel(ruta)}:${i + 1}: ${linea.trim().slice(0, 100)}`);
    });
  }
  assert.deepEqual(fallos, []);
});

test("manifiesto: permisos mínimos y política de contenido cerrada", () => {
  const m = JSON.parse(leer("manifest.json"));
  assert.equal(m.manifest_version, 3);
  assert.match(m.version, /^\d+\.\d+\.\d+$/);
  assert.deepEqual([...m.permissions].sort(), ["activeTab", "declarativeNetRequest", "scripting", "storage"]);
  assert.equal(m.host_permissions, undefined, "ningún sitio sin pedir permiso");
  assert.equal(m.content_scripts, undefined, "los scripts de contenido se registran solo al activar cada módulo");
  assert.equal(m.web_accessible_resources, undefined, "ninguna página web puede pedir archivos de la extensión");
  const csp = m.content_security_policy.extension_pages;
  for (const regla of ["default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self'", "font-src 'self'", "connect-src 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"]) {
    assert.ok(csp.includes(regla), regla);
  }
  assert.ok(!/unsafe|\*|https?:|data:|blob:/.test(csp), "sin excepciones en la política");
  // Descripción traducida: inglés por omisión y español.
  assert.equal(m.description, "__MSG_descripcion__");
  assert.equal(m.default_locale, "en");
  for (const idioma of ["en", "es"]) {
    const d = JSON.parse(leer("_locales", idioma, "messages.json")).descripcion.message;
    assert.ok(d.length > 40 && d.length <= 132, `${idioma}: ${d.length} caracteres`);
  }
});

test("las páginas no llevan código ni estilos en línea, y todo lo que piden existe", () => {
  const paginas = TODOS.filter((r) => r.endsWith(".html"));
  assert.deepEqual(paginas.map(rel).sort(), ["correo/analizar.html", "correo/demo.html", "panel.html"]);
  for (const ruta of paginas) {
    const html = fs.readFileSync(ruta, "utf8"), donde = rel(ruta);
    assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), `${donde}: script en línea`);
    assert.ok(!/<style[\s>]/i.test(html), `${donde}: estilos en línea`);
    assert.ok(!/\sstyle\s*=/i.test(html), `${donde}: atributo style`);
    assert.ok(!/\son[a-z]+\s*=/i.test(html), `${donde}: manejador en línea`);
    for (const [, , url] of html.matchAll(/\s(src|href)="([^"]+)"/g)) {
      if (url.startsWith("#")) continue;
      assert.ok(!/^[a-z][a-z0-9+.-]*:|^\/\//i.test(url), `${donde}: ${url} no es un archivo de la extensión`);
      assert.ok(fs.existsSync(path.resolve(path.dirname(ruta), url)), `${donde}: falta ${url}`);
    }
  }
});

test("los scripts que se registran en las páginas de correo existen", () => {
  const comun = leer("comun.js");
  const listas = [...comun.matchAll(/\b(?:js|css): \[([^\]]+)\]/g)].flatMap((m) => [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]));
  assert.ok(listas.includes("correo/correo.js") && listas.includes("textos.js") && listas.includes("dibujos.js"));
  for (const f of listas) assert.ok(fs.existsSync(path.join(EXT, f)), `falta ${f}`);
  // El aviso del correo no carga las tipografías ni el tema de las páginas.
  assert.ok(!listas.some((f) => /tema|fuentes/.test(f)));
});

test("las hojas de estilo propias no piden nada de fuera", () => {
  for (const ruta of TODOS.filter((r) => r.endsWith(".css") && !r.endsWith("cosmetico.css"))) {
    const css = fs.readFileSync(ruta, "utf8"), donde = rel(ruta);
    assert.ok(!/@import/i.test(css), `${donde}: @import`);
    for (const [, url] of css.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
      assert.ok(!/^[a-z][a-z0-9+.-]*:|^\/\//i.test(url), `${donde}: ${url}`);
      assert.ok(fs.existsSync(path.resolve(path.dirname(ruta), url)), `${donde}: falta ${url}`);
    }
  }
});

test("las tipografías son las auditadas, sin tocar", () => {
  // Huellas anotadas en AUDITORIA.md al descargarlas de google/fonts.
  const huellas = {
    "AtkinsonHyperlegibleNext.ttf": "5a455d1cfa099b601ab70751bb9673e8fe1854dc4500c80e1a220d0d75e31745",
    "AtkinsonHyperlegibleMono.ttf": "5ce8b1698d1ded7dff2178c1a3ad159470085a58ea239e8b2cb88f4fb4a6f646",
    "BigShouldersStencil.ttf": "758ec880296a8bdaf736a31fc57e90fa16673d8c357efc3c36bdb6582d625f0a",
  };
  for (const [nombre, esperada] of Object.entries(huellas)) {
    const real = crypto.createHash("sha256").update(fs.readFileSync(path.join(EXT, "fuentes", nombre))).digest("hex");
    assert.equal(real, esperada, nombre);
    assert.ok(fs.existsSync(path.join(EXT, "fuentes", nombre.replace(".ttf", "-OFL.txt"))), `licencia de ${nombre}`);
  }
  const fuentes = fs.readdirSync(path.join(EXT, "fuentes")).filter((f) => !f.endsWith(".txt"));
  assert.deepEqual(fuentes.sort(), Object.keys(huellas).sort());
});
