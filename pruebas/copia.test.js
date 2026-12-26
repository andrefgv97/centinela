// «Guardar y recuperar» (extension/copia.js), lo que ocultas a mano y los
// permisos, con un Chrome de mentira. Con uno de verdad: pruebas/e2e/panel.js y
// pruebas/e2e/permisos.js.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

// Lo justo de Chrome: almacén, reglas dinámicas, permisos y scripts registrados.
const almacen = {}, dinamicas = [], pedidos = [];
let concedidos = [], clic = true;
const cubre = (ancho, o) => ancho === o || ancho === "<all_urls>" || (ancho.startsWith("*://*.") && ("." + o.replace(/^\*:\/\/(\*\.)?/, "")).endsWith(ancho.slice(5)));
globalThis.chrome = {
  storage: { local: {
    get: async (k) => { const claves = k == null ? Object.keys(almacen) : [k].flat(); return structuredClone(Object.fromEntries(claves.filter((x) => x in almacen).map((x) => [x, almacen[x]]))); },
    set: async (v) => { Object.assign(almacen, structuredClone(v)); },
    remove: async (k) => { delete almacen[k]; },
  } },
  declarativeNetRequest: {
    getDynamicRules: async () => dinamicas,
    updateDynamicRules: async ({ addRules = [], removeRuleIds = [] }) => { for (const id of removeRuleIds) dinamicas.splice(dinamicas.findIndex((r) => r.id === id), 1); dinamicas.push(...addRules); },
    getEnabledRulesets: async () => [], updateEnabledRulesets: async () => {},
  },
  scripting: { getRegisteredContentScripts: async () => [], unregisterContentScripts: async () => {}, registerContentScripts: async () => {} },
  permissions: {
    contains: async ({ origins }) => origins.every((o) => concedidos.some((c) => cubre(c, o))),
    getAll: async () => ({ origins: [...concedidos] }),
    // Como Chrome: quitar uno se lleva los más estrechos que caben en él.
    remove: async ({ origins }) => { concedidos = concedidos.filter((c) => !origins.some((o) => cubre(o, c))); return true; },
    request: async ({ origins }) => { if (!clic) throw new Error("hace falta un gesto"); pedidos.push(origins); concedidos = [...new Set([...concedidos, ...origins])]; return true; },
  },
  runtime: { getManifest: () => ({ version: "1.6.0" }) },
};
Object.defineProperty(globalThis, "navigator", { value: { get userActivation() { return { isActive: clic }; } }, configurable: true });
const comun = import("../extension/comun.js"), copia = import("../extension/copia.js");
const YT = ["*://*.youtube.com/*", "*://*.youtube-nocookie.com/*", "*://*.youtubekids.com/*"];
const limpiar = (v = {}, permisos = []) => { for (const k of Object.keys(almacen)) delete almacen[k]; Object.assign(almacen, v); dinamicas.length = 0; pedidos.length = 0; concedidos = permisos; clic = true; };

test("de lo oculto a mano solo se guarda lo que tiene forma de selector", async () => {
  const { depurarOcultos, cuantosOcultos, selectorSano } = await comun;
  assert.deepEqual(depurarOcultos({
    "a.com": [".x", ".x", "", 7, "a{}", "@import url(x)", " @media", "a/*", "a\nb", "<b>", "x".repeat(1001), "@desplazar", "@otra"],
    "b.com": ["@desplazar"], "no vale": [".x"], "../c": [".x"], "d.com": "texto", localhost: ["#y"],
  }), { "a.com": [".x", "@desplazar"], localhost: ["#y"] });
  for (const raro of [null, 1, "x", [1], undefined]) assert.deepEqual(depurarOcultos(raro), {});
  assert.equal(cuantosOcultos([".x", "@desplazar", "@pulsar"]), 1);
  assert.equal(cuantosOcultos(undefined), 0);
  assert.equal(selectorSano("@desplazar"), false, "una marca no es un selector: el fondo no la pone tal cual");
  assert.equal(depurarOcultos({ "a.com": Array.from({ length: 80 }, (_, i) => ".n" + i) })["a.com"].length, 60);
});

test("una copia se recupera pieza por pieza y no enciende nada que pida permiso", async () => {
  const { revisarCopia } = await copia;
  const r = revisarCopia(JSON.stringify({
    centinela: "1.6.0", pausas: ["a.com", "a.com", "no vale", 3], ocultos: { "b.com": [".x"] }, confiables: ["Ana@Uno.com", "nadie", "<b>@x.com"], limpios: false,
    idioma: "en", emergentes: false, peligrosos: "sí", ocultar: true, cookies: true, youtube: true, correo: true, bloqueo: false, otra: 1,
    ajustes: { tema: "noche", fondo: false, opacidad: 0.9, extra: 1 },
  }));
  assert.deepEqual(r, {
    pausas: ["a.com"], ocultos: { "b.com": [".x"] }, confiables: ["ana@uno.com"],
    guardar: { correoLimpios: false, idioma: "en", emergentes: false, ajustes: { tema: "noche", fondo: false, opacidad: 0.9 } },
  });
  for (const malo of ["", "[]", "null", "{}", "7", '{"centinela":1}', "<html>"]) assert.throws(() => revisarCopia(malo), malo);
  assert.deepEqual(revisarCopia('{"centinela":"9","ajustes":{"tema":"rosa","fondo":true,"opacidad":1},"idioma":"xx"}').guardar, {});
});

test("ida y vuelta: lo que se guarda es lo que se recupera, sumado a lo que había", async () => {
  const { hacerCopia, recuperarCopia } = await copia, { pausarSitios, sitiosEnPausa } = await comun;
  limpiar({ ocultos: { "b.com": [".x"] }, correoConfiables: ["ana@uno.com"], idioma: "es", peligrosos: false });
  await pausarSitios(["a.com", "c.com"]);
  const texto = JSON.stringify(await hacerCopia());
  limpiar({ ocultos: { "b.com": [".y"] }, correoConfiables: ["eva@dos.com"] });
  await pausarSitios(["c.com"]);
  await recuperarCopia(texto);
  assert.deepEqual((await sitiosEnPausa()).map((s) => s.dominio).sort(), ["a.com", "c.com"]);
  assert.deepEqual(almacen.ocultos, { "b.com": [".y", ".x"] });
  assert.deepEqual(almacen.correoConfiables, ["eva@dos.com", "ana@uno.com"]);
  assert.equal(almacen.peligrosos, false);
});

test("los permisos que ya no usa nada se devuelven, y solo esos", async () => {
  const { guardarModulo, guardarYoutube, guardarOcultos, volverAMostrar, devolverPermisos } = await comun;
  // YouTube y un sitio con algo oculto se apoyaban en «todas las webs».
  limpiar({ ocultar: true, cookies: true, youtube: true, ocultos: { "a.com": [".x"] } }, ["<all_urls>"]);
  await guardarModulo("cookies", false);
  assert.deepEqual(concedidos, ["<all_urls>"], "«ocultar» lo sigue usando");
  await guardarModulo("ocultar", false);
  assert.deepEqual([...concedidos].sort(), ["*://*.a.com/*", "*://a.com/*", ...YT].sort());
  await guardarYoutube(false);
  assert.deepEqual([...concedidos].sort(), ["*://*.a.com/*", "*://a.com/*"]);
  await volverAMostrar("a.com");
  assert.deepEqual(concedidos, []);

  // Algo oculto en el propio YouTube no se lleva por delante su módulo.
  limpiar({ youtube: true }, [...YT, "*://youtube.com/*"]);
  await guardarOcultos({ "youtube.com": [".x"] });
  await volverAMostrar("youtube.com");
  assert.deepEqual([...concedidos].sort(), [...YT].sort());

  // Sin un clic no se puede pedir: lo que otros usan se queda como está.
  limpiar({ youtube: true }, ["<all_urls>", "*://b.com/*"]);
  clic = false;
  await devolverPermisos();
  assert.deepEqual(concedidos, ["<all_urls>"]);
  assert.equal(pedidos.length, 0);
});

test("lo que pediste se cumple cuando llega el permiso, una vez y si es reciente", async () => {
  const { pedirPermiso, pedirSitio, cumplirEncargo } = await comun;
  limpiar();
  await pedirPermiso("youtube");
  assert.equal(await cumplirEncargo(), null);
  assert.equal(almacen.youtube, true);
  assert.equal(almacen.encender, undefined);
  await pedirSitio("a.com", 42);
  assert.equal(await cumplirEncargo(), 42, "la pestaña donde abrir el selector");
  assert.equal(await cumplirEncargo(), null);
  // Rechazado, viejo o raro: no se enciende nada.
  limpiar({ encender: { modulo: "correo", hora: Date.now() } });
  assert.equal(await cumplirEncargo(), null);
  assert.equal(almacen.correo, undefined);
  limpiar({ encender: { modulo: "youtube", hora: Date.now() - 11 * 60e3 } }, YT);
  await cumplirEncargo();
  assert.equal(almacen.youtube, undefined);
  limpiar({ encender: { modulo: "bloqueo", hora: Date.now() } }, ["<all_urls>"]);
  await cumplirEncargo();
  assert.equal(almacen.bloqueo, undefined);
});
