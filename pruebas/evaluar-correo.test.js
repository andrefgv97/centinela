// Estas pruebas usan datos inventados salvo la última, que requiere los
// dos CSV originales y se activa con CENTINELA_CORPUS. Ver PRUEBAS-CORREO.md.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { filas, mensaje, evaluar, leer } = require("../herramientas/evaluar-correo.js");
const cabecera = "sender,receiver,date,subject,body,label,urls\r\n";
const fila = (asunto, etiqueta) => `A <a@example.org>,b@example.net,hoy,${asunto},texto,${etiqueta},[]\n`;
const veredicto = (nivel) => ({ nivel, cuenta: { fallos: 0 } });

test("CSV: conserva saltos, comillas, comas y campos vacíos al final", () => {
  assert.deepEqual([...filas('a,b,"c,d",\r\n,"a\n""b""",c,d')], [
    ["a", "b", "c,d", ""], ["", 'a\n"b"', "c", "d"],
  ]);
  for (const csv of ['"c', 'a"b', '"a"b']) assert.throws(() => [...filas(csv)]);
});

test("CSV: no muestra mensajes ni revela etiquetas al motor", () => {
  const original = "texto con https://example.org/libro. Final";
  const extraido = mensaje('"Prueba, A" <a@example.org>', "Asunto", original);
  assert.deepEqual(extraido.remitente, { nombre: "Prueba, A", correo: "a@example.org" });
  assert.deepEqual(extraido.enlaces, [{ href: "https://example.org/libro", texto: "https://example.org/libro" }]);
  const resumen = evaluar([["uno", cabecera + fila("privado", 0).replace("texto", original)]], (m) => {
    assert.deepEqual(m, mensaje("A <a@example.org>", "privado", original));
    return veredicto("sin-alertas");
  });
  assert.doesNotMatch(JSON.stringify(resumen), /privado|example|texto/);
  assert.deepEqual(resumen.conjunto.conEnlacesVisibles, { legitimos: 1, fraudes: 0 });
  assert.equal(resumen.conjunto.precisionPct, null);
  assert.equal(resumen.conjunto.sensibilidadPct, null);
});

test("CSV: respeta los límites de texto y enlaces", () => {
  const m = mensaje("", "", "https://example.org ".repeat(4000));
  assert.equal(m.cuerpo.length, 60000);
  assert.equal(m.enlaces.length, 300);
});

test("CSV: deduplica entre fuentes, conserva los recuentos individuales y usa el umbral sospechoso", () => {
  const datos = [
    ["a", cabecera + fila("a", 1) + fila("b", 1) + fila("c", 0)],
    ["b", cabecera + fila("c", 0) + fila("d", 0)],
  ];
  const niveles = { a: "sospechoso", b: "precaucion", c: "sin-alertas", d: "peligroso" };
  const r = evaluar(datos, (m) => veredicto(niveles[m.asunto]));
  assert.equal(r.a.vn, 1);
  assert.equal(r.b.vn, 1);
  const { unicos, duplicados, vp, fn, fp, vn, sensibilidadPct, falsosPositivosPct, precisionPct } = r.conjunto;
  assert.deepEqual([unicos, duplicados, vp, fn, fp, vn], [4, 1, 1, 1, 1, 1]);
  assert.deepEqual([sensibilidadPct, falsosPositivosPct, precisionPct], [50, 50, 50]);
});

test("CSV: interrumpe el cálculo ante entradas ambiguas o fallos internos", () => {
  for (const csv of ["cabecera", cabecera + "a,b\n", cabecera + fila("a", 2), cabecera + fila("a", 0) + fila("a", 1)]) {
    assert.throws(() => evaluar([["x", csv]]));
  }
  for (const resultado of [veredicto(""), { nivel: "sin-alertas", cuenta: { fallos: 1 } }]) {
    assert.throws(() => evaluar([["x", cabecera + fila("a", 1)]], () => resultado));
  }
});

test("CSV: rechaza un corpus modificado antes de procesarlo", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "centinela-prueba-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "Nazario_5.csv"), cabecera + fila("a", 1));
  assert.throws(() => [...leer(dir)], /SHA-256/);
});

if (process.env.CENTINELA_CORPUS) {
  test("corpus históricos: mantener detecciones y limitar falsas alarmas frente a v1.4.0", () => {
    const r = evaluar(leer(process.env.CENTINELA_CORPUS));
    assert.equal(r.conjunto.duplicados, 1239);
    for (const [nombre, fraudes, legitimos, minVP, maxFP] of [
      ["Nazario_5.csv", 1565, 1500, 645, 26],
      ["Nigerian_5.csv", 3332, 2999, 2508, 40],
      ["conjunto", 4897, 3260, 3153, 46],
    ]) {
      const { vp, fn, fp, vn } = r[nombre];
      assert.equal(vp + fn, fraudes);
      assert.equal(vn + fp, legitimos);
      assert.ok(vp >= minVP, `${nombre}: ${vp} detecciones, antes ${minVP}`);
      assert.ok(fp <= maxFP, `${nombre}: ${fp} falsos positivos, antes ${maxFP}`);
    }
  });
}
