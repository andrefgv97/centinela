// Los textos de la interfaz: mismas claves en español e inglés, y una frase
// para cada motivo que el motor o el revisor de archivos puedan emitir.
// Ejecutar: node --test pruebas/*.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
require("../extension/correo/datos.js");
require("../extension/correo/motor.js");
require("../extension/textos.js");
const C = globalThis.CentinelaCorreo;
const D = globalThis.CENTINELA_DATOS_CORREO;
const X = globalThis.CentinelaTextos;
const { LEGITIMOS, MALICIOSOS } = require("./corpus.js");
const leer = (f) => fs.readFileSync(path.join(__dirname, "..", "extension", f), "utf8");

// Recorre dos árboles de textos y devuelve las diferencias de forma.
function comparar(a, b, ruta, fallos) {
  const ta = typeof a, tb = typeof b;
  if (ta !== tb || Array.isArray(a) !== Array.isArray(b)) { fallos.push(`${ruta}: ${ta} / ${tb}`); return; }
  if (ta === "string") { if (!a.trim() || !b.trim()) fallos.push(`${ruta}: vacío`); return; }
  if (ta === "function") return;
  if (Array.isArray(a)) { if (a.length !== b.length) fallos.push(`${ruta}: ${a.length} / ${b.length} elementos`); a.forEach((x, i) => comparar(x, b[i], `${ruta}[${i}]`, fallos)); return; }
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (!(k in a) || !(k in b)) fallos.push(`${ruta}.${k}: falta en ${k in a ? "en" : "es"}`);
    else comparar(a[k], b[k], `${ruta}.${k}`, fallos);
  }
}

// Ids de motivo escritos en un archivo fuente: primer argumento de hallazgo(),
// con(), combo() y poner(), con sus variantes (ternarios, prefijos, reglas).
function idsDelCodigo(codigo) {
  const ids = new Set();
  const tipos = ["homoglifo", "incrustado", "subdominio", "cebo", "parecido", "otro-dominio", "nombre"];
  const re = /(?<![A-Za-z0-9_.])(?:hallazgo|con|combo|poner)\(\s*([^,]*?),\s*(?:"|[a-zA-Z(])/g;
  for (const m of codigo.matchAll(re)) {
    const expr = m[1];
    const literales = [...expr.matchAll(/"([^"]+)"/g)].map((x) => x[1]);
    if (expr.includes("prefijo")) {
      for (const p of ["imitacion-", "remitente-"]) for (const t of literales.length ? literales : tipos) ids.add(p + t);
    } else if (expr.includes('"texto-" +')) {
      for (const r of D.reglas) ids.add("texto-" + r.id);
    } else {
      for (const l of literales) ids.add(l);
    }
  }
  return ids;
}

test("español e inglés tienen las mismas claves y ningún texto vacío", () => {
  const fallos = [];
  comparar(X._tablas.es, X._tablas.en, "textos", fallos);
  assert.deepEqual(fallos, []);
  assert.deepEqual([...X.IDIOMAS], ["es", "en"]);
});

test("las cifras y las fechas van como en el país del navegador", () => {
  const antes = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const region = (idioma, ...languages) => { Object.defineProperty(globalThis, "navigator", { value: { languages }, configurable: true }); return X.crear(idioma).region; };
  try {
    assert.equal(region("es", "es-MX", "es", "en"), "es-MX");
    assert.equal(region("es", "en-US", "es-419"), "es-419", "aunque el español no sea el primero");
    assert.equal(region("en", "es-MX", "es"), "en", "si lo pones en inglés, no mezcla");
    assert.equal(region("es"), "es");
  } finally { Object.defineProperty(globalThis, "navigator", antes); }
});

test("el idioma automático es español solo si el navegador está en español", () => {
  assert.equal(X.resolver("auto", "es-MX"), "es");
  assert.equal(X.resolver("auto", "es"), "es");
  assert.equal(X.resolver("auto", "en-US"), "en");
  assert.equal(X.resolver("auto", "fr-FR"), "en");
  assert.equal(X.resolver(undefined, "de"), "en");
  assert.equal(X.resolver("es", "en-US"), "es");
  assert.equal(X.resolver("en", "es-ES"), "en");
  assert.equal(X.resolver("xx", "es-ES"), "es");
});

test("cada motivo del motor y del revisor tiene texto en los dos idiomas", () => {
  const ids = new Set([...idsDelCodigo(leer("correo/motor.js")), ...idsDelCodigo(leer("correo/archivo.js"))]);
  assert.ok(ids.size > 120, `solo se encontraron ${ids.size} ids`);
  for (const idioma of X.IDIOMAS) {
    const T = X._tablas[idioma];
    for (const id of ids) {
      const e = id.startsWith("texto-") && !T.motivos[id] ? T.reglas[id.slice(6)] : T.motivos[id];
      assert.ok(e && e.t && e.d, `${idioma}: falta el texto de «${id}»`);
    }
  }
});

test("cada regla, esquema y tipo de archivo de los datos tiene texto", () => {
  for (const idioma of X.IDIOMAS) {
    const T = X._tablas[idioma];
    for (const r of D.reglas) assert.ok(T.reglas[r.id], `${idioma}: regla ${r.id}`);
    for (const e of Object.keys(D.esquemas)) assert.ok(T.esquemas[e], `${idioma}: esquema ${e}`);
    for (const [, cat] of D.extTipos) assert.ok(T.tipos[cat], `${idioma}: tipo ${cat}`);
    assert.deepEqual(Object.keys(T.reglas).filter((k) => !D.reglas.some((r) => r.id === k)), [], `${idioma}: reglas sobrantes`);
  }
});

test("las frases de los motivos reales salen completas, sin huecos ni llaves", () => {
  for (const idioma of X.IDIOMAS) {
    const L = X.crear(idioma);
    let n = 0;
    for (const c of [...LEGITIMOS, ...MALICIOSOS]) {
      const r = C.analizarCorreo(c);
      for (const h of [...r.hallazgos, ...r.enlacesRiesgo.flatMap((e) => e.hallazgos)]) {
        const m = L.motivo(h);
        n++;
        assert.ok(m.titulo && m.titulo !== h.id, `${idioma} ${h.id}: sin título`);
        assert.ok(m.detalle, `${idioma} ${h.id}: sin detalle`);
        for (const s of [m.titulo, m.detalle]) {
          assert.ok(!/[{}]|undefined|null|\[object/.test(s), `${idioma} ${h.id}: «${s}»`);
          assert.ok(!/«»|“”|  |\(\)/.test(s), `${idioma} ${h.id}: hueco en «${s}»`);
        }
      }
    }
    assert.ok(n > 150, `pocos motivos revisados: ${n}`);
  }
});

test("los textos de la interfaz se rellenan y avisan si falta una clave", () => {
  const es = X.crear("es"), en = X.crear("en");
  assert.equal(es.t("ficha.motivosN", { n: 3 }), "3 motivos");
  assert.equal(en.t("ficha.motivosN", { n: 3 }), "3 reasons");
  assert.equal(es.nivel("peligroso"), "Peligroso");
  assert.equal(en.nivel("sin-alertas"), "No alerts");
  assert.equal(es.t("no.existe"), "no.existe");
  assert.equal(X.crear("fr").idioma, "en");
  assert.equal(es.motivo({ id: "esquema", datos: { esquema: "inventado" } }).detalle, "Usa «inventado:», que no es una dirección web normal.");
});
