// Calibración del motor con un corpus de correos: los legítimos no pasan de
// "precaución" (y la mayoría quedan sin alertas) y los maliciosos llegan al
// menos a "sospechoso". Ejecutar: node --test pruebas/*.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
require("../extension/correo/datos.js");
require("../extension/correo/motor.js");
const C = globalThis.CentinelaCorreo;
const { LEGITIMOS, MALICIOSOS } = require("./corpus.js");
const N = C.NIVELES;
const ver = (r) => `${r.nivel} (${r.puntos}): ${r.hallazgos.map((h) => h.id).join(", ")}`;

test("correos legítimos: ninguno pasa de su nivel máximo", () => {
  for (const c of LEGITIMOS) {
    const r = C.analizarCorreo(c);
    assert.ok(N.indexOf(r.nivel) <= N.indexOf(c.max), `${c.id}: ${ver(r)}`);
    assert.ok(!r.hallazgos.some((h) => h.sev === "critica"), `${c.id}: motivo grave en un correo legítimo`);
    assert.equal(r.enlacesRiesgo.filter((e) => e.sev === "alta" || e.sev === "critica").length, 0, `${c.id}: frenaría un enlace legítimo`);
  }
});

test("correos legítimos: al menos el 80 % quedan sin alertas", () => {
  const limpios = LEGITIMOS.filter((c) => C.analizarCorreo(c).nivel === "sin-alertas").length;
  assert.ok(limpios / LEGITIMOS.length >= 0.8, `${limpios} de ${LEGITIMOS.length}`);
});

test("correos maliciosos: todos llegan a su nivel mínimo", () => {
  for (const c of MALICIOSOS) {
    const r = C.analizarCorreo(c);
    assert.ok(N.indexOf(r.nivel) >= N.indexOf(c.min), `${c.id}: ${ver(r)}`);
  }
});

test("el análisis es estable y no depende del orden", () => {
  const una = MALICIOSOS.map((c) => C.analizarCorreo(c).puntos);
  const otra = MALICIOSOS.slice().reverse().map((c) => C.analizarCorreo(c).puntos).reverse();
  assert.deepEqual(una, otra);
});
