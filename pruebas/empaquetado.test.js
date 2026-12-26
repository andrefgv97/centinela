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
const vm = require("node:vm");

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
  // Lo que se puede pedir con un clic: todas las webs (para ocultar) o solo las de un módulo.
  assert.deepEqual(m.optional_host_permissions, ["<all_urls>", ...["youtube.com", "youtube-nocookie.com", "youtubekids.com"].map((d) => `*://*.${d}/*`),
    ...["mail.google.com", "outlook.live.com", "outlook.office.com", "outlook.office365.com", "outlook.cloud.microsoft"].map((d) => `*://${d}/*`)]);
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

test("la versión es la misma en todas partes y CAMBIOS.md la cuenta", () => {
  const raiz = path.join(__dirname, ".."), version = JSON.parse(leer("manifest.json")).version;
  const de = (...p) => fs.readFileSync(path.join(raiz, ...p), "utf8");
  assert.equal(/^const version = "([\d.]+)"/m.exec(de("integrado", "instalar.go"))[1], version);
  assert.equal(/^## (\S+)$/m.exec(de("CAMBIOS.md"))[1], version, "el primer apartado es el de esta versión");
  // Las guías de los paquetes la reciben al construirlos.
  for (const guia of ["Inicio-Extension.txt", "Inicio-Linux.txt", "Inicio-Mac.txt"]) assert.match(de("integrado", guia), /^CENTINELA \{VERSION\} /);
});

test("las páginas no llevan código ni estilos en línea, y todo lo que piden existe", () => {
  const paginas = TODOS.filter((r) => r.endsWith(".html"));
  assert.deepEqual(paginas.map(rel).sort(), ["correo/analizar.html", "correo/demo.html", "opciones.html", "panel.html"]);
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

test("los scripts y las hojas que se ponen en las webs existen, y son los justos", () => {
  // Los nombres van escritos en comun.js; los de las hojas, con una plantilla.
  const comun = leer("comun.js");
  const listas = [...comun.matchAll(/"((?:[\w-]+\/)?[\w-]+\.(?:js|css))"/g)].map((m) => m[1]);
  const plantillas = [...comun.matchAll(/`(ocultar\/)\$\{archivo\}([\w-]+\.css)`/g)].flatMap((m) => ["", "cookies-"].map((p) => m[1] + p + m[2]));
  assert.equal(plantillas.length, 4);
  for (const f of [...listas, ...plantillas]) assert.ok(fs.existsSync(path.join(EXT, f)), `falta ${f}`);
  assert.deepEqual([...new Set(listas)].sort(), [
    "correo/correo.css", "correo/correo.js", "correo/datos.js", "correo/motor.js", "dibujos.js",
    "ocultar/cookies-sitios.js", "ocultar/elegir.js", "ocultar/ocultar.js", "ocultar/poner.js", "ocultar/propios.js", "ocultar/sitios.js",
    "textos.js", "youtube/youtube.css", "youtube/youtube.js",
  ]);
});

const MANIFIESTO = JSON.parse(leer("manifest.json"));
const CONJUNTOS = MANIFIESTO.declarative_net_request.rule_resources;
const reglasDe = (r) => JSON.parse(leer(r.path));

test("los conjuntos de reglas: los que piden permiso o son opcionales vienen apagados", () => {
  assert.deepEqual(CONJUNTOS.filter((r) => r.enabled).map((r) => r.id).sort(), ["anuncios", "emergentes", "peligrosos", "rastreadores", "regionales"]);
  assert.deepEqual(CONJUNTOS.filter((r) => !r.enabled).map((r) => r.id).sort(), ["cookies", "enlaces", "youtube"]);
  // Chrome garantiza 30.000 reglas; el resto depende de lo que usen las demás extensiones.
  assert.ok(CONJUNTOS.reduce((n, r) => n + reglasDe(r).length, 0) < 30000);
  // Y como mucho 1.000 con expresiones regulares.
  assert.ok(CONJUNTOS.reduce((n, r) => n + reglasDe(r).filter((x) => x.condition.regexFilter).length, 0) < 1000);
});

test("las reglas solo bloquean o permiten; «enlaces» solo quita etiquetas de rastreo", () => {
  const TIPOS = new Set(["main_frame", "sub_frame", "stylesheet", "script", "image", "font", "object", "xmlhttprequest", "ping", "csp_report", "media", "websocket", "webtransport", "webbundle", "other"]);
  for (const conjunto of CONJUNTOS) {
    const reglas = reglasDe(conjunto), donde = conjunto.id;
    assert.equal(new Set(reglas.map((r) => r.id)).size, reglas.length, `${donde}: números repetidos`);
    for (const r of reglas) {
      const que = `${donde} ${r.id}`;
      assert.deepEqual(Object.keys(r).sort(), ["action", "condition", "id", "priority"], que);
      // Los permisos se numeran desde 500000: así se cuenta solo lo bloqueado.
      if (donde !== "youtube" && donde !== "enlaces") assert.equal(r.id > 500000, r.action.type === "allow", que);
      for (const t of [...(r.condition.resourceTypes || []), ...(r.condition.excludedResourceTypes || [])]) assert.ok(TIPOS.has(t), `${que}: ${t}`);
      if (donde === "enlaces") {
        assert.deepEqual(r.condition.resourceTypes, ["main_frame"], que);
        assert.deepEqual(r.condition.requestMethods, ["get"], que);
        assert.deepEqual(Object.keys(r.action).sort(), ["redirect", "type"], que);
        assert.deepEqual(Object.keys(r.action.redirect), ["transform"], que);
        assert.deepEqual(Object.keys(r.action.redirect.transform), ["queryTransform"], que);
        assert.deepEqual(Object.keys(r.action.redirect.transform.queryTransform), ["removeParams"], que);
      } else {
        assert.ok(r.action.type === "block" || r.action.type === "allow", `${que}: ${r.action.type}`);
        assert.deepEqual(Object.keys(r.action), ["type"], que);
      }
    }
  }
});

test("lo que se oculta son selectores y estilos inofensivos, uno por renglón", () => {
  for (const nombre of ["genericos", "sensibles", "cookies-genericos", "cookies-sensibles"]) {
    const renglones = leer("ocultar", nombre + ".css").split("\n");
    assert.equal(renglones.pop(), "", nombre);
    for (const r of renglones) assert.match(r, /^[^{}<@]+\{display:none!important\}$/, `${nombre}: ${r.slice(0, 80)}`);
  }
  // La misma expresión con la que el fondo revisa cada estilo antes de ponerlo.
  const ESTILO = vm.runInNewContext(/^const ESTILO = (.+);$/m.exec(leer("fondo.js"))[1]);
  for (const archivo of ["sitios.js", "cookies-sitios.js"]) {
    const caja = {};
    vm.runInNewContext(leer("ocultar", archivo), caja);   // solo datos: no usa nada de fuera
    const [datos] = Object.values(caja.CENTINELA_OCULTAR);
    assert.deepEqual(Object.keys(datos).sort(), ["comunes", "sensibles", "sitios"], archivo);
    let programas = 0;
    for (const tabla of [datos.sitios, datos.comunes]) {
      for (const renglon of tabla.split("\n")) {
        for (const dato of renglon.split("\t").slice(1)) {
          if (dato.startsWith("$")) assert.match(dato.slice(1), ESTILO, archivo);
          else if (dato.startsWith("?")) { programas++; assert.ok(Array.isArray(JSON.parse(dato.slice(1)))); } else assert.doesNotMatch(dato, /[{}<]|\/\*/, archivo);
        }
      }
    }
    if (archivo === "sitios.js") assert.ok(programas > 100);
  }
});

test("las hojas de estilo propias no piden nada de fuera", () => {
  for (const ruta of TODOS.filter((r) => r.endsWith(".css") && !/^ocultar\//.test(rel(r)))) {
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
