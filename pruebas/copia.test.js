// «Guardar y recuperar» (extension/copia.js), lo que ocultas a mano y los
// permisos, con un Chrome de mentira. Con uno de verdad: pruebas/e2e/panel.js y
// pruebas/e2e/permisos.js.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { readFileSync } = require("node:fs");

// Lo justo de Chrome: almacén, reglas dinámicas, permisos y scripts registrados.
const almacen = {}, memoria = {}, dinamicas = [], pedidos = [], registrados = new Map();
const tiene = (id, si) => { if (registrados.has(id) !== si) throw new Error(`${id}: ${si ? "no está" : "ya está"} registrado`); };
let concedidos = [], clic = true, dices = true;
const cubre = (ancho, o) => ancho === o || ancho === "<all_urls>" || (ancho.startsWith("*://*.") && ("." + o.replace(/^\*:\/\/(\*\.)?/, "")).endsWith(ancho.slice(5)));
const zona = (datos) => ({
  get: async (k) => { const claves = k == null ? Object.keys(datos) : [k].flat(); return structuredClone(Object.fromEntries(claves.filter((x) => x in datos).map((x) => [x, datos[x]]))); },
  set: async (v) => { Object.assign(datos, structuredClone(v)); },
  remove: async (k) => { delete datos[k]; },
});
globalThis.chrome = {
  storage: { local: zona(almacen), session: zona(memoria) },
  declarativeNetRequest: {
    getDynamicRules: async () => dinamicas,
    updateDynamicRules: async ({ addRules = [], removeRuleIds = [] }) => { for (const id of removeRuleIds) dinamicas.splice(dinamicas.findIndex((r) => r.id === id), 1); dinamicas.push(...addRules); },
    getEnabledRulesets: async () => [], updateEnabledRulesets: async () => {},
  },
  scripting: {
    getRegisteredContentScripts: async () => [...registrados.values()],
    unregisterContentScripts: async ({ ids }) => { for (const id of ids) { tiene(id, true); registrados.delete(id); } },
    updateContentScripts: async (lista) => { for (const s of lista) { tiene(s.id, true); registrados.set(s.id, { ...registrados.get(s.id), ...s }); } },
    registerContentScripts: async (lista) => { for (const s of lista) { tiene(s.id, false); registrados.set(s.id, s); } },
  },
  permissions: {
    contains: async ({ origins }) => origins.every((o) => concedidos.some((c) => cubre(c, o))),
    getAll: async () => ({ origins: [...concedidos] }),
    // Como Chrome: quitar uno se lleva los más estrechos que caben en él.
    remove: async ({ origins }) => { concedidos = concedidos.filter((c) => !origins.some((o) => cubre(o, c))); return true; },
    request: async ({ origins }) => { if (!clic) throw new Error("hace falta un gesto"); if (!dices) return false; pedidos.push(origins); concedidos = [...new Set([...concedidos, ...origins])]; return true; },
  },
  runtime: { getManifest: () => ({ version: "1.6.0" }) },
};
let turno = Promise.resolve();
const locks = { request: (_, tarea) => (turno = turno.then(() => tarea(), () => tarea())) };   // Node 22 no los trae
Object.defineProperty(globalThis, "navigator", { value: { locks, get userActivation() { return { isActive: clic }; } }, configurable: true });
const comun = import("../extension/comun.js"), copia = import("../extension/copia.js");
const YT = ["*://*.youtube.com/*", "*://*.youtube-nocookie.com/*", "*://*.youtubekids.com/*"];
const limpiar = (v = {}, permisos = [], encender) => {
  for (const datos of [almacen, memoria]) for (const k of Object.keys(datos)) delete datos[k];
  Object.assign(almacen, v);
  if (encender) memoria.encender = encender;
  registrados.clear(); dinamicas.length = 0; pedidos.length = 0; concedidos = permisos; clic = dices = true;
};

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
  const { pedirPermiso, pedirSitio, cumplirEncargo, guardarModulo } = await comun;
  limpiar();
  await pedirPermiso("youtube");
  assert.equal(await cumplirEncargo(), null);
  assert.equal(almacen.youtube, true);
  await pedirSitio("a.com", 42);
  assert.equal(await cumplirEncargo(), 42, "la pestaña donde abrir el selector");
  assert.equal(await cumplirEncargo(), null);
  // Rechazado, viejo o raro: no se enciende nada.
  limpiar({}, [], { modulo: "correo", hora: Date.now() });
  assert.equal(await cumplirEncargo(), null);
  limpiar({}, YT, { modulo: "youtube", hora: Date.now() - 11 * 60e3 });
  await cumplirEncargo();
  limpiar({}, ["<all_urls>"], { modulo: "bloqueo", hora: Date.now() });
  await cumplirEncargo();
  assert.deepEqual(almacen, {});
  // El sitio al que dices que no se olvida, y nunca se escribe en el disco.
  limpiar();
  dices = false;
  assert.equal(await pedirSitio("a.com", 42), false);
  assert.deepEqual([almacen, memoria], [{}, {}]);
  // Lo que apagas no lo vuelve a encender un permiso que des para otra cosa.
  limpiar({ ocultar: true }, ["<all_urls>"]);
  assert.equal(await pedirPermiso("cookies"), true, "ya lo tenía: Chrome no pregunta");
  await guardarModulo("cookies", true);
  await guardarModulo("cookies", false);
  await cumplirEncargo();
  assert.equal(almacen.cookies, false);
});

test("cambios a la vez: queda lo último que elegiste y no se pierde ninguno", async () => {
  const { migrar, sincronizar, guardarModulo, guardarYoutube, pausarSitio, sitiosEnPausa } = await comun;
  // Mientras el fondo arranca, tú ya estás tocando los interruptores.
  limpiar({ cookies: true }, ["<all_urls>"]);
  await Promise.all([migrar(), sincronizar(), guardarModulo("ocultar", false), guardarYoutube(true)]);
  assert.equal(almacen.ocultar, false, "la mudanza desde la 1.5.0 no pisa lo que acabas de elegir");
  const COOKIES = ["cookies-genericos", "cookies-sensibles", "ocultar-sitios", "youtube"];
  assert.deepEqual([...registrados.keys()].sort(), COOKIES);

  await Promise.all([guardarModulo("ocultar", true), guardarModulo("ocultar", false), guardarModulo("ocultar", true), sincronizar(), guardarModulo("ocultar", false)]);
  assert.deepEqual([...registrados.keys()].sort(), COOKIES);
  assert.ok(!registrados.get("ocultar-sitios").js.includes("ocultar/sitios.js"));

  await Promise.all(["a.com", "b.com", "a.com", "c.com"].map((d) => pausarSitio(d, true)));
  assert.deepEqual((await sitiosEnPausa()).map((s) => [s.id, s.dominio]), [[1, "a.com"], [2, "b.com"], [3, "c.com"]]);
  assert.ok(registrados.get("youtube").excludeMatches.includes("*://c.com/*"));
});

test("a las pausas las acompañan dos reglas que miran quién pide cada cosa", async () => {
  const { sincronizar, pausarSitio, pausarSitios } = await comun;
  const acompanantes = () => dinamicas.filter((r) => r.action.type === "allow");
  const pausa = (id, dominio) => ({ id, priority: 100, action: { type: "allowAllRequests" }, condition: { requestDomains: [dominio], resourceTypes: ["main_frame", "sub_frame"] } });
  // Un sitio que venía en pausa de la 1.5.0, que no las tenía: basta con abrir el navegador.
  limpiar();
  dinamicas.push(pausa(1, "b.com"));
  await sincronizar();
  const [carga, ventanas] = acompanantes();
  assert.deepEqual([carga.condition, ventanas.condition], [{ initiatorDomains: ["b.com"] }, { initiatorDomains: ["b.com"], resourceTypes: ["main_frame"] }]);

  await pausarSitios(["c.com", "a.com"]);
  assert.equal(acompanantes().length, 2);
  for (const r of acompanantes()) assert.deepEqual(r.condition.initiatorDomains, ["a.com", "b.com", "c.com"]);
  // Si no cambia nada, no se vuelven a escribir.
  const antes = [...dinamicas];
  await sincronizar();
  await pausarSitio("a.com", true);
  assert.ok(antes.length === dinamicas.length && antes.every((r, i) => r === dinamicas[i]));
  for (const d of ["a.com", "b.com", "c.com"]) await pausarSitio(d, false);
  assert.deepEqual(dinamicas, []);

  // Las ventanas que abre un sitio en pausa: las de publicidad, sí; las peligrosas, no.
  const prioridades = (nombre) => JSON.parse(readFileSync(path.join(__dirname, "..", "extension", "reglas", nombre + ".json"), "utf8")).map((r) => r.priority);
  for (const n of ["anuncios", "rastreadores", "regionales", "emergentes", "cookies"]) assert.ok(Math.max(...prioridades(n)) < ventanas.priority, n);
  assert.ok(ventanas.priority < Math.min(...prioridades("peligrosos")));
  assert.ok(Math.max(...prioridades("peligrosos")) < Math.min(...prioridades("enlaces")), "y sus enlaces se siguen limpiando");
  assert.ok(Math.max(...prioridades("peligrosos"), ...prioridades("enlaces")) < carga.priority);
});

test("un script que sigue haciendo falta no se quita ni un momento", async () => {
  const { sincronizar, guardarModulo } = await comun;
  limpiar({ ocultar: true, youtube: true }, ["<all_urls>"]);
  await sincronizar();
  const quitados = [], quitar = chrome.scripting.unregisterContentScripts;
  chrome.scripting.unregisterContentScripts = async (que) => { quitados.push(...que.ids); return quitar(que); };
  try {
    await sincronizar();   // lo que hace Centinela cada vez que abres el navegador
    await guardarModulo("cookies", true);
    assert.deepEqual(quitados, []);
    await guardarModulo("cookies", false);
    assert.deepEqual(quitados.sort(), ["cookies-genericos", "cookies-sensibles"]);
  } finally { chrome.scripting.unregisterContentScripts = quitar; }
});
