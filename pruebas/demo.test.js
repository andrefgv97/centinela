// Los correos de la página de práctica frente al motor real: lo que la práctica
// enseña como respuesta correcta tiene que ser lo que Centinela diría de verdad.
// Ejecutar: node --test pruebas/*.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
require("../extension/correo/datos.js");
require("../extension/correo/motor.js");
require("../extension/textos.js");
require("../extension/correo/demo-datos.js");
const C = globalThis.CentinelaCorreo, X = globalThis.CentinelaTextos, D = globalThis.CENTINELA_DEMO;

// Lo mismo que hace la página: texto de los párrafos, enlaces con su protocolo
// y, como conocidos, quienes escribieron antes en la conversación.
function veredictos(correo, idioma) {
  const previos = [];
  return correo[idioma].mensajes.map((m) => {
    const enlaces = [], lineas = [];
    for (const p of m.parrafos) {
      if (typeof p === "string") { lineas.push(p); continue; }
      lineas.push(p.map((x) => (typeof x === "string" ? x : x.t)).join(""));
      for (const x of p) if (typeof x !== "string") enlaces.push({ href: "https://" + x.h, texto: x.t });
    }
    const r = C.analizarCorreo({
      remitente: { nombre: m.nombre, correo: m.correo }, asunto: correo[idioma].asunto, cuerpo: lineas.join("\n"),
      enlaces, adjuntos: m.adjuntos || [], propio: D.propio, conocidos: previos.slice(),
    });
    previos.push(m.correo);
    return r;
  });
}

test("la práctica tiene nueve correos, completos en español e inglés", () => {
  assert.equal(D.correos.length, 9);
  assert.equal(new Set(D.correos.map((c) => c.id)).size, 9);
  for (const c of D.correos) {
    assert.ok(["alto", "pasar", "ambas"].includes(c.respuesta), c.id);
    for (const idioma of X.IDIOMAS) {
      const d = c[idioma];
      assert.ok(d && d.asunto && d.clave && d.mensajes.length >= 1, `${c.id}/${idioma}`);
      assert.equal(d.mensajes.length, c.es.mensajes.length, `${c.id}: mismos mensajes en los dos idiomas`);
      for (const m of d.mensajes) assert.ok(m.nombre && /^[^@\s]+@[^@\s]+\.[a-z]+$/.test(m.correo) && m.parrafos.length, `${c.id}/${idioma}`);
    }
  }
  const cuenta = (r) => D.correos.filter((c) => c.respuesta === r).length;
  assert.deepEqual([cuenta("alto"), cuenta("pasar"), cuenta("ambas")], [5, 3, 1]);
});

test("cada correo de práctica recibe del motor el veredicto que la práctica enseña", () => {
  for (const c of D.correos) for (const idioma of X.IDIOMAS) {
    const vs = veredictos(c, idioma), ultimo = vs[vs.length - 1];
    const donde = `${c.id}/${idioma}: ${ultimo.nivel} (${ultimo.hallazgos.map((h) => h.id).join(", ")})`;
    assert.equal(ultimo.nivel, c.nivel, donde);
    if (c.respuesta === "alto") assert.ok(["sospechoso", "peligroso"].includes(ultimo.nivel), donde);
    if (c.respuesta === "pasar") assert.ok(vs.every((v) => v.nivel === "sin-alertas"), donde);
    if (c.respuesta === "ambas") assert.equal(ultimo.nivel, "precaucion", donde);
    // Los mensajes anteriores de una conversación son los auténticos.
    for (const v of vs.slice(0, -1)) assert.equal(v.nivel, "sin-alertas", donde);
  }
});

test("la conversación con el dominio parecido se detecta por imitar a quien ya escribía", () => {
  const c = D.correos.find((x) => x.id === "alquiler");
  for (const idioma of X.IDIOMAS) {
    const ultimo = veredictos(c, idioma).pop();
    const h = ultimo.hallazgos.find((x) => x.id === "remitente-parecido-conocido");
    assert.ok(h, idioma);
    assert.equal(h.datos.dice, "coro-sanmiguel.example");
    assert.equal(h.datos.es, "coro-sanrniguel.example");
  }
});

test("los enlaces y remitentes de la práctica no llevan a ningún sitio real", () => {
  // .example está reservado para ejemplos (RFC 2606) y 203.0.113.0/24 para
  // documentación (RFC 5737). Lo único real es el aviso auténtico de Google.
  const permitido = (host) => host.endsWith(".example") || /^203\.0\.113\.\d+$/.test(host) || host === "myaccount.google.com";
  const correoPermitido = (dir) => dir.endsWith(".example") || dir.endsWith("@gmail.com") || dir === "no-reply@accounts.google.com";
  assert.ok(D.propio.endsWith(".example"));
  for (const c of D.correos) for (const idioma of X.IDIOMAS) for (const m of c[idioma].mensajes) {
    assert.ok(correoPermitido(m.correo), `${c.id}: ${m.correo}`);
    for (const p of m.parrafos) {
      if (typeof p === "string") continue;
      for (const x of p) {
        if (typeof x === "string") continue;
        assert.ok(!/^[a-z][a-z0-9+.-]*:/i.test(x.h), `${c.id}: el enlace va sin protocolo`);
        assert.ok(permitido(new URL("https://" + x.h).hostname), `${c.id}: ${x.h}`);
      }
    }
  }
});
