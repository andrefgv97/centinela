"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const vm = require("node:vm");
const zip = require("./zip.js");
require("../extension/correo/datos.js");
require("../extension/correo/motor.js");
require("../extension/correo/archivo.js");
require("../extension/correo/firmas.js");
require("../extension/textos.js");
const A = globalThis.CentinelaArchivo, F = globalThis.CentinelaFirmas;
const marca = "Texto inerte de control de Centinela.";
const eicar = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$" + "EICAR-STANDARD-ANTIVIRUS-TEST-FILE" + "!$H+H*";
const hash = b => crypto.createHash("sha256").update(b).digest("hex");
const huella = hash(marca);
const prueba = { total: 1, lista: huella, sha256: hash(huella) };
const fuente = fs.readFileSync(require.resolve("../extension/correo/antivirus.js"), "utf8");
function motor(firmas = F, chrome) {
  const ctx = { CentinelaFirmas: firmas, CentinelaArchivo: A, crypto: crypto.webcrypto,
    TextEncoder, chrome, setTimeout, clearTimeout, btoa };
  vm.runInNewContext(fuente, ctx);
  return ctx.CentinelaAntivirus;
}
const AV = motor();
async function analizar(b, av = AV, nombre = "ensayo.txt", opciones) {
  const bytes = Buffer.from(b);
  const r = await A.analizarArchivo(bytes, nombre, opciones);
  const firmas = await av.revisar(bytes, r);
  return { firmas, base: r, resultado: av.combinar(r, firmas, { estado: "pendiente" }) };
}

test("catálogo local íntegro, sin entradas duplicadas, vacías o ambiguas", () => {
  assert.equal(F.total, 6162);
  assert.equal(hash(F.lista), "2f8ecb78822bb652cd998da234b7b2544df478f8ed6113da6b895ee27da68063");
  assert.equal(F.sha256, hash(F.lista));
  const lineas = F.lista.split("\n");
  assert.ok(lineas.every(x => /^[0-9a-f]{64}$/.test(x)));
  assert.equal(new Set(lineas).size, F.total);
  assert.ok(!lineas.includes(hash("")));
  assert.ok(fs.existsSync(require.resolve("../extension/correo/ESET-LICENSE.txt")));
});

test("un positivo exacto pesa más que una estructura normal, incluso renombrado", async () => {
  const av = motor(prueba);
  for (const nombre of ["a.txt", "b.txt", "c"]) {
    const r = await analizar(marca, av, nombre);
    assert.equal(r.firmas.huella, huella);
    assert.equal(r.firmas.estado, "detectado");
    assert.equal(r.resultado.nivel, "peligroso");
  }
  assert.equal((await analizar(marca + ".", av)).firmas.estado, "sinCoincidencia");
  assert.equal((await analizar(marca)).resultado.nivel, "sin-alertas");
});

test("prueba EICAR exacta, con terminadores permitidos y controles negativos", async () => {
  for (const s of [eicar, eicar + "\r\n", eicar + " ".repeat(60)]) {
    const r = await analizar(s);
    assert.equal(r.firmas.estado, "prueba");
    assert.equal(r.resultado.nivel, "precaucion");
  }
  for (const s of ["EICAR-STANDARD-ANTIVIRUS-TEST-FILE", eicar.slice(1), eicar + "!", eicar + " ".repeat(61)]) {
    assert.equal((await analizar(s)).firmas.estado, "sinCoincidencia");
  }
});

test("ZIP con entradas almacenadas, comprimidas, con varios avisos y con marcador EICAR", async () => {
  for (const guardar of [true, false]) {
    const b = zip([["a.txt", eicar], ["b.txt", marca, { guardar }]]);
    const positivo = await analizar(b, motor(prueba), "archivo.zip");
    assert.equal(positivo.firmas.miembro, "b.txt");
    assert.equal(positivo.resultado.nivel, "peligroso");
    const control = await analizar(b);
    assert.equal(control.firmas.revisados, 2);
    assert.equal(control.firmas.estado, "prueba");
    assert.equal(control.firmas.miembro, "a.txt");
  }
});

test("ZIP cifrados, dañados, de tamaño discordante o fuera del presupuesto quedan incompletos", async () => {
  for (const z of [zip([["a", marca, { cifrado: true }]]), zip([["a", marca, { tam: 8 }]]),
    zip([["a", marca, { tam: 9 << 20 }]]), Buffer.from("PK\u0003\u0004"),
    zip(Array.from({ length: 65 }, (_, i) => [String(i), "x", { guardar: true }]))]) {
    const r = await analizar(z, motor(prueba), "adjunto.zip");
    assert.equal(r.firmas.incompleto, true);
    assert.ok(r.firmas.revisados <= 64);
    assert.notEqual(r.resultado.nivel, "sin-alertas");
  }
});

test("un PDF sin comprimir en la primera entrada no oculta el ZIP ni sus otras firmas", async () => {
  const b = zip([["uno.pdf", "%PDF-1.7", { guardar: true }], ["dos", marca], ["tres", eicar]]);
  const r = await analizar(b, motor(prueba), "adjunto.zip");
  assert.equal(r.base.real, "zip");
  assert.equal(r.firmas.estado, "detectado");
  assert.equal(r.firmas.revisados, 3);
  assert.equal(r.firmas.miembro, "dos");
});

test("datos parciales y fallo de firmas no generan una falsa tranquilidad", async () => {
  const p = await analizar("x", AV, "foto.png", { tam: A.LIMITE + 1 });
  assert.equal(p.firmas.estado, "grande");
  assert.ok(!p.firmas.huella);
  for (const f of [null, { ...F, lista: "x" }, { ...prueba, total: 2 }]) {
    const r = await analizar(marca, motor(f));
    assert.equal(r.firmas.estado, "error");
    assert.notEqual(r.resultado.nivel, "sin-alertas");
  }
});

test("las dos capas se combinan sin borrar un veredicto grave y con motivos ES/EN", async () => {
  const r = await analizar(marca);
  const malo = await analizar(marca, motor(prueba));
  for (const estado of ["detectado", "prueba", "error", "agotado", "noDisponible", "incompleto", "actualizar", "cambio"]) {
    const salida = AV.combinar(r.base, r.firmas, { estado, firma: "Test" });
    assert.notEqual(salida.nivel, "sin-alertas");
    if (estado === "detectado") assert.equal(salida.nivel, "peligroso");
    for (const lang of ["es", "en"]) {
      const L = globalThis.CentinelaTextos.crear(lang);
      for (const h of salida.hallazgos) {
        const t = L.motivo(h);
        assert.ok(t.detalle && !t.detalle.includes("{"));
      }
    }
  }
  assert.equal(AV.combinar(malo.base, malo.firmas, { estado: "sinCoincidencia" }).nivel, "peligroso");
  const peligro = await analizar("<html><form><input type=password></form></html>", AV, "factura.html");
  assert.equal(AV.combinar(peligro.base, peligro.firmas, { estado: "sinCoincidencia" }).nivel, "peligroso");
});

function canal(responder, permitido = true) {
  const mensajes = [];
  let recibir, cerrar, desconectado = false;
  const permisos = { request: async ({ permissions }) => permissions.join() === "nativeMessaging" && permitido };
  const av = motor(F, { permissions: permisos, runtime: { connectNative(host) {
    assert.equal(host, "com.centinela.integrado");
    return { onMessage: { addListener: f => { recibir = f; } }, onDisconnect: { addListener: f => { cerrar = f; } },
      disconnect: () => { desconectado = true; },
      postMessage: m => { mensajes.push(m); queueMicrotask(() => responder(m, recibir, cerrar)); } };
  } } });
  return { av, mensajes, desconectado: () => desconectado };
}

test("ClamAV recibe solo bloques acotados, ordenados y sin nombres ni rutas", async () => {
  const bytes = crypto.randomBytes(430000), partes = [], huella = hash(bytes);
  let pos = 0;
  const c = canal((m, responder) => {
    if (m.datos) {
      assert.equal(m.pos, pos);
      const b = Buffer.from(m.datos, "base64");
      assert.ok(b.length <= 192 * 1024);
      pos += b.length;
      partes.push(b);
    }
    responder(pos === bytes.length ? { estado: "detectado", firma: "Win.Test-123", huella } : { estado: "listo", pos });
  });
  const salida = await c.av.escanear(new File([bytes], "secreto.txt"), huella);
  assert.equal(salida.estado, "detectado");
  assert.ok(c.desconectado());
  assert.deepEqual(Buffer.concat(partes), bytes);
  assert.equal(c.mensajes.length, 4);
  assert.ok(!JSON.stringify(c.mensajes).includes("secreto.txt"));
});

test("permiso rechazado, cierre, respuesta prematura, huella inválida y cancelación", async () => {
  const f = new File([marca], "secreto.txt");
  const no = canal(() => {}, false);
  assert.equal((await no.av.escanear(f, huella)).estado, "denegado");
  assert.equal(no.mensajes.length, 0);
  for (const [emitir, esperado] of [
    [(_, r) => r({ estado: "sinCoincidencia", huella }), "error"],
    [(_, r) => r({ estado: "listo", pos: 2 }), "error"],
    [(_, r, cerrar) => cerrar(), "noDisponible"],
    [(m, r) => r(m.datos ? { estado: "sinCoincidencia", huella: hash("otra") } : { estado: "listo", pos: 0 }), "error"],
  ]) {
    const c = canal(emitir);
    assert.equal((await c.av.escanear(f, huella)).estado, esperado);
    assert.ok(c.desconectado());
  }
  const a = new AbortController();
  const c = canal(() => a.abort());
  assert.equal((await c.av.escanear(f, huella, a.signal)).estado, "cancelado");
  assert.ok(c.desconectado());
});

test("solo el revisor carga el antivirus y el permiso nativo es opcional", () => {
  const m = require("../extension/manifest.json");
  assert.deepEqual(m.optional_permissions, ["nativeMessaging"]);
  assert.ok(!m.permissions.includes("nativeMessaging"));
  for (const ruta of ["comun.js", "fondo.js", "panel.html", "opciones.html", "opciones.js", "correo/demo.html", "correo/correo.js"]) {
    assert.doesNotMatch(fs.readFileSync(require.resolve("../extension/" + ruta), "utf8"), /antivirus\.js|firmas\.js|connectNative/);
  }
});

test("gestión v2 en puerto separado sin nombre, archivo ni huella, incluso durante una actualización", async () => {
  const fecha = Math.floor(Date.now() / 1000);
  for (const accion of ["estado", "actualizar"]) {
    const c = canal((m, responder) => {
      responder({ version: 2, estado: "vigente", motor: "1.4.7", fecha, firmas: 28941 });
      responder({ version: 2, estado: "error" });
    });
    const r = await c.av.gestionar(accion);
    assert.deepEqual(JSON.parse(JSON.stringify(r)), { estado: "vigente", motor: "1.4.7", fecha, firmas: 28941 });
    assert.deepEqual(JSON.parse(JSON.stringify(c.mensajes)), [{ version: 2, accion }]);
    assert.ok(c.desconectado());
  }
});

test("el estado de firmas valida el protocolo, la fecha, las versiones y las respuestas incompletas", async () => {
  const v = { estado: "vigente", version: 2, motor: "1.4.7", firmas: 28941, fecha: Math.floor(Date.now() / 1000) };
  for (const dato of [null, [], 1, {}, { estado: "vigente" }, { version: 2, estado: "vigente" },
    { ...v, motor: undefined }, { ...v, fecha: undefined }, { ...v, firmas: undefined }, { ...v, version: 1 }, { ...v, estado: "sinCoincidencia" },
    { ...v, firma: "Control" }, { ...v, motor: "1.5.0 extra" }, { ...v, motor: 123 },
    { ...v, fecha: 1.5 }, { ...v, fecha: 2 ** 51 }, { ...v, fecha: "ayer" },
    { ...v, firmas: 0 }, { ...v, firmas: -1 }, { ...v, firmas: "28941" }]) {
    const c = canal((_, responder) => responder(dato));
    assert.equal((await c.av.gestionar("estado")).estado, "error");
    assert.ok(c.desconectado());
  }
  for (const fecha of [v.fecha - 604900, v.fecha + 7200]) {
    const c = canal((_, responder) => responder({ ...v, fecha }));
    assert.equal((await c.av.gestionar("estado")).estado, "actualizar");
  }
  for (const estado of ["actualizar", "ausente", "ocupado", "error", "agotado", "falloActualizacion"]) {
    const c = canal((_, responder) => responder({ version: 2, estado }));
    assert.equal((await c.av.gestionar("actualizar")).estado, estado);
    for (const idioma of ["es", "en"]) {
      const clave = "av.gestion." + estado;
      assert.notEqual(globalThis.CentinelaTextos.crear(idioma).t(clave), clave);
    }
  }
});

test("gestión v2 sin permisos, sin host o interrumpida nunca se presenta como actualización completada", async () => {
  const no = canal(() => {}, false);
  assert.equal((await no.av.gestionar("actualizar")).estado, "denegado");
  assert.equal(no.mensajes.length, 0);
  const invalido = canal(() => {});
  for (const accion of ["", "estado ", "reiniciar", { accion: "actualizar" }, null]) {
    assert.equal((await invalido.av.gestionar(accion)).estado, "error");
  }
  assert.equal(invalido.mensajes.length, 0);
  const falta = canal((_, responder, cerrar) => cerrar());
  assert.equal((await falta.av.gestionar("estado")).estado, "noDisponible");
  assert.ok(falta.desconectado());
  const control = new AbortController();
  const c = canal((_, responder) => {
    control.abort();
    responder({ version: 2, estado: "vigente" });
  });
  assert.equal((await c.av.gestionar("actualizar", control.signal)).estado, "cancelado");
  assert.ok(c.desconectado());
  assert.equal((await c.av.gestionar("estado", control.signal)).estado, "cancelado");
  assert.equal(c.mensajes.length, 1);
});

test("una cancelación mientras se concede permiso no abre un canal ni inicia una descarga", async () => {
  const c = canal(() => {}), controlador = new AbortController();
  const solicitud = c.av.gestionar("actualizar", controlador.signal);
  controlador.abort();
  assert.equal((await solicitud).estado, "cancelado");
  assert.deepEqual(c.mensajes, []);
});
