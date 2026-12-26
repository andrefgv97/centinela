// El motor que oculta anuncios sitio por sitio (extension/ocultar/ocultar.js),
// en lo que no necesita una página. Lo demás se prueba en un Chromium real:
// pruebas/e2e/bloqueo.js.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
require("../extension/ocultar/ocultar.js");
const O = globalThis.CentinelaOcultar;

test("las claves de un sitio: él, los de encima y sus formas «nombre.*»", () => {
  assert.deepEqual(O.claves("www.tienda.com"), ["www.tienda.com", "tienda.com", "com", "www.tienda.*", "tienda.*"]);
  assert.deepEqual(O.claves("www.tienda.com.mx"), ["www.tienda.com.mx", "tienda.com.mx", "com.mx", "mx", "www.tienda.com.*", "tienda.com.*", "com.*", "www.tienda.*", "tienda.*"]);
  assert.deepEqual(O.claves("Tienda.Com."), ["tienda.com", "com", "tienda.*"]);
  assert.deepEqual(O.claves(""), [""]);
});

test("busca un renglón de la tabla sin confundirse con otro que lo contiene", () => {
  const tabla = "\na.com\t.x\t.y\nmala.com\t.z\nultima.com\t.w\n";
  assert.deepEqual(O.renglon(tabla, "a.com"), [".x", ".y"]);
  assert.deepEqual(O.renglon(tabla, "ultima.com"), [".w"]);
  assert.deepEqual(O.renglon(tabla, "la.com"), []);
  assert.deepEqual(O.renglon(tabla, ""), []);
});

const modulo = (sitios, sensibles = "", comunes = "\n") => ({ sitios: "\n" + sitios.join("\n") + "\n", comunes, sensibles });

test("junta lo del sitio y lo de los de encima, y quita lo exceptuado", () => {
  const m = modulo(["tienda.com\t.a\t.b\t$.c{height:0!important}", "blog.tienda.com\t.d\t!.b\t!$.c{height:0!important}", "tienda.*\t.e"]);
  assert.deepEqual(O.reunir([m], "www.tienda.com"), { ocultar: [".a", ".b", ".e"], textos: [], estilos: [".c{height:0!important}"] });
  assert.deepEqual(O.reunir([m], "blog.tienda.com"), { ocultar: [".d", ".a", ".e"], textos: [], estilos: [] });
  assert.deepEqual(O.reunir([m], "otra.com"), { ocultar: [], textos: [], estilos: [] });
});

test("donde una lista exceptúa algo genérico, se pone todo lo demás", () => {
  const m = modulo(["tienda.com\t!.g1\t.a", "nada.com\t!!\t.a", "sin.com\t!*\t!.g1\t.a"], ".g1\t.g2\t.g3");
  assert.deepEqual(O.reunir([m], "tienda.com").ocultar, [".a", ".g2", ".g3"]);
  assert.deepEqual(O.reunir([m], "nada.com").ocultar, [], "«!!»: la lista pide no tocar esa web");
  assert.deepEqual(O.reunir([m], "sin.com").ocultar, [".a"], "«!*»: ahí no entra nada genérico");
  // Cada módulo (anuncios, cookies) lleva sus propias excepciones.
  assert.deepEqual(O.reunir([m, modulo(["nada.com\t.cookies"])], "nada.com").ocultar, [".cookies"]);
});

test("lo repetido va una vez y se recupera, también si es una excepción o una búsqueda por texto", () => {
  const programa = '?[".x",["t","Publicidad"]]';
  const m = modulo(["a.com\t=0\t=1\t=2", "b.com\t=1"], "", `\n=0\t.largo\n=1\t${programa}\n=2\t!.otro\n`);
  const r = O.reunir([m], "a.com");
  assert.deepEqual(r.ocultar, [".largo"]);
  assert.deepEqual(r.textos, [[".x", ["t", "Publicidad"]]]);
  assert.deepEqual(O.reunir([modulo(["a.com\t?[roto\t.a"])], "a.com"), { ocultar: [".a"], textos: [], estilos: [] }, "un dato roto se salta");
});

test("las tablas de verdad se leen y dan lo suyo en webs conocidas", () => {
  const vm = require("node:vm"), fs = require("node:fs"), path = require("node:path"), caja = {};
  for (const f of ["sitios.js", "cookies-sitios.js"]) vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "extension", "ocultar", f), "utf8"), caja) ?? 0;
  const { sitios, cookies } = caja.CENTINELA_OCULTAR;
  assert.ok(sitios.sitios.split("\n").length > 11000);
  assert.ok(O.reunir([sitios], "www.eluniversal.com.mx").ocultar.length > 0);
  assert.ok(O.reunir([sitios], "www.youtube.com").ocultar.length > 0);
  assert.ok(cookies.sitios.split("\n").length > 5000);
});
