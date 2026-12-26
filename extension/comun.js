// Lógica compartida. Sin red, sin eval.
// Estado: reglas activas y reglas dinámicas (sitios en pausa) del propio
// navegador, más unas pocas preferencias locales (chrome.storage.local):
//   bloqueo                el interruptor general (sí/no)
//   emergentes, peligrosos partes del bloqueo que se pueden apagar (sí/no)
//   youtube, correo        módulos opcionales encendidos (sí/no)
//   ocultar, cookies       ocultar anuncios y avisos de cookies (sí/no)
//   enlaces                abrir los enlaces sin su rastreo (sí/no)
//   ocultos                lo que ocultaste a mano: { sitio: [selector…] }
//   idioma                 "auto", "es" o "en"
//   correoLimpios          avisar también de los correos sin alertas (sí/no)
//   correoConfiables       direcciones de los remitentes en los que confías
//   ajustes                tema, fondo animado y opacidad de las páginas
// Nada de esto sale del navegador.
import { EXCEPTO } from "./ocultar/excepciones.js";

const almacen = chrome.storage.local;
const reglas = chrome.declarativeNetRequest;

// Conjuntos de reglas que siempre van con el interruptor general.
export const CONJUNTOS = ["anuncios", "rastreadores", "regionales"];
// Los que además tienen su propio interruptor, encendido de fábrica.
export const PROTECCIONES = ["emergentes", "peligrosos"];
// Módulos que actúan en todas las webs y por eso piden permiso para todas.
export const EN_TODAS = ["ocultar", "cookies", "enlaces"];
const OPCIONALES = ["youtube", "cookies", "enlaces"];

const PRIORIDAD_PAUSA = 100;
// Más que las ventanas emergentes y menos que las páginas peligrosas (PRIO_PELIGROSOS
// en convertir.py): un sitio en pausa abre sus ventanas, pero no una de esas.
const PRIORIDAD_VENTANAS = 10;
const REGLAS_DE_LO_PEDIDO = 1 << 20;   // sus dos números, lejos de los de cada pausa
export const MAX_OCULTOS_POR_SITIO = 60;
const ORIGENES_TODOS = { origins: ["<all_urls>"] };
const ORIGENES_YT = {
  origins: ["*://*.youtube.com/*", "*://*.youtube-nocookie.com/*", "*://*.youtubekids.com/*"]
};
const ORIGENES_CORREO = {
  origins: [
    "*://mail.google.com/*", "*://outlook.live.com/*", "*://outlook.office.com/*",
    "*://outlook.office365.com/*", "*://outlook.cloud.microsoft/*"
  ]
};
const PERMISOS = { youtube: ORIGENES_YT, correo: ORIGENES_CORREO, ...Object.fromEntries(EN_TODAS.map((m) => [m, ORIGENES_TODOS])) };
const deSitio = (dominio) => (/^[\d.]+$/.test(dominio) ? [`*://${dominio}/*`] : [`*://${dominio}/*`, `*://*.${dominio}/*`]);
const leer = async (clave) => (await almacen.get(clave))[clave];

// Una cosa cada vez, la pidan la ventana del icono, el puesto de mando o el
// fondo: así la última lee lo último que elegiste, y eso es lo que queda.
const enTurno = (tarea) => navigator.locks.request("centinela", tarea);
const guardar = (cambios) => enTurno(() => almacen.set(cambios));

// --- Permisos ---
// Las dos funciones que piden deben llamarse directamente desde el clic: Chrome
// exige un gesto tuyo. En algunos sistemas la ventana del icono se cierra al
// salir la pregunta de Chrome y se pierde quien esperaba la respuesta; por eso
// lo que querías encender queda apuntado antes y, si dices que sí, lo termina
// el fondo (fondo.js). El apunte está solo en memoria, nunca en el disco: puede
// llevar el nombre de un sitio al que al final le dices que no.
const memoria = chrome.storage.session;
export const olvidarEncargo = () => memoria.remove("encender");
function pedir(encargo, permisos) {
  memoria.set({ encender: { ...encargo, hora: Date.now() } });
  return chrome.permissions.request(permisos).then(async (si) => { if (!si) await olvidarEncargo(); return si; });
}
export const pedirPermiso = (modulo) => pedir({ modulo }, PERMISOS[modulo]);
export const pedirSitio = (dominio, tabId) => pedir({ modulo: "elegir", dominio, tabId }, { origins: deSitio(dominio) });
// Cumple el encargo pendiente, si el permiso ya está. Devuelve la pestaña en la
// que hay que abrir el selector, cuando lo pendiente era eso.
export async function cumplirEncargo() {
  const { encender: e } = await memoria.get("encender");
  if (!e || !(Date.now() - e.hora < 10 * 60e3)) return null;
  const sitio = e.modulo === "elegir";
  if (!sitio && !PERMISOS[e.modulo]) return null;
  if (!(await chrome.permissions.contains(sitio ? { origins: deSitio(e.dominio) } : PERMISOS[e.modulo]))) return null;
  await olvidarEncargo();
  if (sitio) return e.tabId;
  await guardar({ [e.modulo]: true });
  return null;
}

// ¿Cabe un permiso en otro más ancho? Con las formas que se piden arriba.
const dominioDe = (origen) => origen.replace(/^\*:\/\/(?:\*\.)?|\/\*$/g, "");
const cubre = (ancho, origen) => ancho === origen || ancho === "<all_urls>" ||
  (ancho.startsWith("*://*.") && ("." + dominioDe(origen)).endsWith("." + dominioDe(ancho)));

// Devuelve a Chrome los permisos que ya no usa nada de lo que tienes encendido.
// Quitar uno se lleva también los más estrechos que caben en él: los que aún
// hacen falta se vuelven a pedir, y Chrome los da sin preguntar porque ya
// estaban concedidos. Para pedir hace falta un clic tuyo; donde no lo hay (en
// el fondo), ese permiso se queda hasta la próxima.
export async function devolverPermisos() {
  const v = await almacen.get([...EN_TODAS, "youtube", "correo", "ocultos"]);
  const uso = [
    ...(EN_TODAS.some((m) => v[m] === true) ? ORIGENES_TODOS.origins : []),
    ...(v.youtube === true ? ORIGENES_YT.origins : []),
    ...(v.correo === true ? ORIGENES_CORREO.origins : []),
    ...Object.keys(depurarOcultos(v.ocultos)).flatMap(deSitio)
  ];
  const { origins: tengo = [] } = await chrome.permissions.getAll();
  const siguen = uso.filter((o) => tengo.some((t) => cubre(t, o))), clic = globalThis.navigator?.userActivation?.isActive;
  const sobran = tengo.filter((o) => !uso.includes(o) && (clic || !siguen.some((s) => cubre(o, s))));
  if (!sobran.length) return;
  const perdidos = siguen.filter((o) => sobran.some((s) => cubre(s, o)));
  try {
    await chrome.permissions.remove({ origins: sobran });
    if (perdidos.length) await chrome.permissions.request({ origins: perdidos });
  } catch { /* se quedan como estaban */ }
}

// Enciende o apaga un módulo. Con esto queda cumplido lo que hubiera pendiente:
// si no, un permiso que dieras después para otra cosa lo volvería a encender.
async function ponerModulo(modulo, activo) {
  await guardar({ [modulo]: !!activo });
  await olvidarEncargo();
  if (!activo) await devolverPermisos();
  await sincronizar();
}

// --- Interruptor general ---
export const bloqueoActivo = async () => (await leer("bloqueo")) !== false;

export async function activarBloqueo(activar) {
  await guardar({ bloqueo: !!activar });
  await sincronizar();
}

export const proteccionActiva = async (nombre) => (await leer(nombre)) !== false;
export async function activarProteccion(nombre, activar) {
  if (!PROTECCIONES.includes(nombre)) return;
  await guardar({ [nombre]: !!activar });
  await sincronizar();
}

// --- Sitios en pausa ---
export async function sitiosEnPausa() {
  return (await reglas.getDynamicRules())
    .filter((r) => r.action.type === "allowAllRequests")
    .map((r) => ({ id: r.id, dominio: r.condition.requestDomains[0] }));
}

// ¿Está en pausa este sitio o alguno de los que lo contienen?
export const enPausa = (dominio, sitios) => sitios.find((s) => dominio === s.dominio || dominio.endsWith("." + s.dominio)) || null;

// La pausa vale desde que Chrome da la página por abierta, y en un equipo muy
// cargado lo primero que pide la página puede adelantarse y bloquearse. Estas dos
// reglas miran quién lo pide, así que no dependen de ese momento: una es para lo
// que carga el sitio y la otra, para las ventanas que abre.
async function acompanarPausas() {
  const initiatorDomains = (await sitiosEnPausa()).map((s) => s.dominio).sort();
  const puestas = (await reglas.getDynamicRules()).filter((r) => r.id >= REGLAS_DE_LO_PEDIDO);
  const deben = initiatorDomains.length ? [
    { id: REGLAS_DE_LO_PEDIDO, priority: PRIORIDAD_PAUSA, action: { type: "allow" }, condition: { initiatorDomains } },
    { id: REGLAS_DE_LO_PEDIDO + 1, priority: PRIORIDAD_VENTANAS, action: { type: "allow" }, condition: { initiatorDomains, resourceTypes: ["main_frame"] } }
  ] : [];
  const alDia = puestas.length === deben.length && puestas.every((r) => [...r.condition.initiatorDomains].sort().join() === initiatorDomains.join());
  if (!alDia) await reglas.updateDynamicRules({ removeRuleIds: puestas.map((r) => r.id), addRules: deben });
}

export async function pausarSitios(dominios) {
  await enTurno(async () => {
    const actuales = await sitiosEnPausa();
    let id = actuales.reduce((m, s) => Math.max(m, s.id), 0);
    const nuevos = dominios.filter((d) => !actuales.some((s) => s.dominio === d));
    if (nuevos.length) {
      await reglas.updateDynamicRules({
        addRules: nuevos.map((dominio) => ({
          id: ++id,
          priority: PRIORIDAD_PAUSA,
          action: { type: "allowAllRequests" },
          condition: { requestDomains: [dominio], resourceTypes: ["main_frame", "sub_frame"] }
        }))
      });
    }
  });
  await sincronizar();
}
export async function pausarSitio(dominio, pausar) {
  if (pausar) return pausarSitios([dominio]);
  await enTurno(async () => {
    const existentes = (await sitiosEnPausa()).filter((s) => s.dominio === dominio).map((s) => s.id);
    if (existentes.length) await reglas.updateDynamicRules({ removeRuleIds: existentes });
  });
  await sincronizar();
}

// --- La página abierta ---
// Cuántas peticiones lleva bloqueadas y si Centinela la cerró entera. Chrome
// solo lo dice de la pestaña sobre la que pulsaste el icono (activeTab).
const PRIMERA_REGLA_DE_PERMISO = 500000;   // ver ID_PERMITIR en convertir.py
export async function parteDePagina(tabId) {
  try {
    const { rulesMatchedInfo } = await reglas.getMatchedRules({ tabId });
    const bloqueos = rulesMatchedInfo.map((x) => x.rule).filter((r) => r.ruleId < PRIMERA_REGLA_DE_PERMISO && r.rulesetId !== reglas.DYNAMIC_RULESET_ID && r.rulesetId !== "enlaces");
    const culpable = bloqueos.findLast((r) => PROTECCIONES.includes(r.rulesetId));
    let cerrada = null;
    // Una página cerrada enseña el error de Chrome, donde no entra ningún script.
    if (culpable) await chrome.scripting.executeScript({ target: { tabId }, func: () => true }).catch(() => { cerrada = culpable.rulesetId; });
    return { bloqueadas: bloqueos.length, cerrada };
  } catch { return null; }
}

// --- Módulos que actúan en todas las webs ---
const permisoTotal = () => chrome.permissions.contains(ORIGENES_TODOS);
export const moduloActivo = async (nombre) => (await leer(nombre)) === true && (await permisoTotal());

export const guardarModulo = async (nombre, activo) => { if (EN_TODAS.includes(nombre)) await ponerModulo(nombre, activo); };

// --- YouTube ---
export async function youtubeActivo() {
  return (await leer("youtube")) === true && (await chrome.permissions.contains(ORIGENES_YT));
}
export const guardarYoutube = (activo) => ponerModulo("youtube", activo);

// --- Correo seguro (Gmail y Outlook web) ---
// No depende del bloqueo de anuncios: protege aunque el bloqueo esté apagado.
export async function correoActivo() {
  return (await leer("correo")) === true && (await chrome.permissions.contains(ORIGENES_CORREO));
}
export const guardarCorreo = (activo) => ponerModulo("correo", activo);

// Preferencias de Correo seguro y del idioma (las lee también correo.js).
export async function preferencias() {
  const v = await almacen.get(["idioma", "correoLimpios", "correoConfiables"]);
  return {
    idioma: v.idioma === "es" || v.idioma === "en" ? v.idioma : "auto",
    limpios: v.correoLimpios !== false,
    confiables: Array.isArray(v.correoConfiables) ? v.correoConfiables.filter((x) => typeof x === "string") : []
  };
}
export const guardarLimpios = (activo) => almacen.set({ correoLimpios: !!activo });
export const vaciarConfiables = () => almacen.set({ correoConfiables: [] });
export async function quitarConfiable(direccion) {
  await almacen.set({ correoConfiables: (await preferencias()).confiables.filter((x) => x !== direccion) });
}

// --- Lo que ocultaste a mano ---
// { sitio: [selector…] }, sin nada que no sea texto con forma de selector.
export const DOMINIO = /^(?=.{1,253}$)(?:[a-z0-9_-]{1,63}\.)*[a-z0-9-]{1,63}$/;
export const selectorSano = (s) => typeof s === "string" && s.length > 0 && s.length <= 1000 && !/^\s*@|[{}<\n\r]|\/\*/.test(s);
const MARCAS = ["@desplazar", "@colocar", "@pulsar"];   // ver SOLTAR en ocultar/poner.js
export const cuantosOcultos = (lista) => (lista || []).filter((s) => !MARCAS.includes(s)).length;
export function depurarOcultos(crudo) {
  const r = {};
  for (const [dominio, lista] of Object.entries(crudo && typeof crudo === "object" && !Array.isArray(crudo) ? crudo : {})) {
    if (!DOMINIO.test(dominio) || !Array.isArray(lista)) continue;
    const sanos = [...new Set(lista.filter((s) => selectorSano(s) || MARCAS.includes(s)))].slice(-MAX_OCULTOS_POR_SITIO);
    if (cuantosOcultos(sanos)) r[dominio] = sanos;
  }
  return r;
}
export const ocultosAMano = async () => depurarOcultos(await leer("ocultos"));
export const guardarOcultos = async (ocultos) => { await almacen.set({ ocultos: depurarOcultos(ocultos) }); await sincronizar(); };
export const permisoDeSitio = (dominio) => chrome.permissions.contains({ origins: deSitio(dominio) });
export async function volverAMostrar(dominio) {
  const ocultos = await ocultosAMano();
  delete ocultos[dominio];
  await guardarOcultos(ocultos);
  await devolverPermisos();   // el de ese sitio era solo para esto
}
// Abre en una pestaña el selector de «Ocultar algo de esta página».
export const elegirEn = (tabId) => chrome.scripting.executeScript({ target: { tabId }, files: ["textos.js", "dibujos.js", "ocultar/poner.js", "ocultar/elegir.js"] });

// Al actualizar desde la 1.5.0 o anterior: «Ocultar huecos» era solo tener el
// permiso para todas las webs, y el bloqueo, solo tener encendidas sus reglas.
export const migrar = () => enTurno(async () => {
  const v = await almacen.get(["ocultar", "bloqueo"]), nuevo = {};
  if (v.ocultar === undefined) nuevo.ocultar = await permisoTotal();
  if (v.bloqueo === undefined) nuevo.bloqueo = true;
  if (Object.keys(nuevo).length) await almacen.set(nuevo);
});

// Los scripts de contenido que tocan según el estado actual. Los sitios en
// pausa quedan excluidos de todo.
async function scriptsQueTocan(activo, encendidos) {
  const excluir = (await sitiosEnPausa()).flatMap((s) => deSitio(s.dominio));
  const comun = { excludeMatches: excluir, runAt: "document_start", persistAcrossSessions: true };
  const todas = { ...comun, matches: ["http://*/*", "https://*/*"], allFrames: true };
  const scripts = [];
  const hojas = (nombre, archivo, excepto) => scripts.push(
    { ...todas, id: `${nombre}-genericos`, excludeMatches: [...excluir, ...excepto.genericos], css: [`ocultar/${archivo}genericos.css`] },
    { ...todas, id: `${nombre}-sensibles`, excludeMatches: [...excluir, ...excepto.genericos, ...excepto.sensibles], css: [`ocultar/${archivo}sensibles.css`] });
  if (encendidos.ocultar) hojas("ocultar", "", EXCEPTO.sitios);
  if (encendidos.cookies) hojas("cookies", "cookies-", EXCEPTO.cookies);
  if (encendidos.ocultar || encendidos.cookies) {
    scripts.push({
      ...todas, id: "ocultar-sitios",
      js: [...(encendidos.ocultar ? ["ocultar/sitios.js"] : []), ...(encendidos.cookies ? ["ocultar/cookies-sitios.js"] : []), "ocultar/poner.js", "ocultar/ocultar.js"]
    });
  }
  if (activo) {
    const total = await permisoTotal(), mios = [];
    for (const dominio of Object.keys(await ocultosAMano())) if (total || await permisoDeSitio(dominio)) mios.push(...deSitio(dominio));
    if (mios.length) scripts.push({ ...comun, id: "propios", matches: mios, allFrames: true, js: ["ocultar/poner.js", "ocultar/propios.js"] });
  }
  if (encendidos.youtube) {
    scripts.push({
      ...comun, id: "youtube", matches: ORIGENES_YT.origins,
      js: ["youtube/youtube.js"],
      css: ["youtube/youtube.css"],
      world: "MAIN",
      allFrames: true
    });
  }
  if (await correoActivo()) {
    scripts.push({
      id: "correo",
      matches: ORIGENES_CORREO.origins,
      js: ["textos.js", "dibujos.js", "correo/datos.js", "correo/motor.js", "correo/correo.js"],
      css: ["correo/correo.css"],
      runAt: "document_idle",
      persistAcrossSessions: true
    });
  }
  return scripts;
}

// Pone al día las reglas y los scripts de contenido según el estado actual.
export const sincronizar = () => enTurno(async () => {
  const activo = await bloqueoActivo();
  const encendidos = { youtube: activo && (await youtubeActivo()) };
  for (const m of EN_TODAS) encendidos[m] = activo && (await moduloActivo(m));

  const quiero = new Set(activo ? CONJUNTOS : []);
  for (const p of PROTECCIONES) if (activo && (await proteccionActiva(p))) quiero.add(p);
  for (const c of OPCIONALES) if (encendidos[c]) quiero.add(c);
  const hay = await reglas.getEnabledRulesets();
  const enableRulesetIds = [...quiero].filter((c) => !hay.includes(c));
  const disableRulesetIds = [...CONJUNTOS, ...PROTECCIONES, ...OPCIONALES].filter((c) => hay.includes(c) && !quiero.has(c));
  if (enableRulesetIds.length || disableRulesetIds.length) await reglas.updateEnabledRulesets({ enableRulesetIds, disableRulesetIds });
  await acompanarPausas();

  // Los scripts que siguen se cambian sin quitarlos: por aquí se pasa también
  // al abrir el navegador, con las pestañas cargando, y quitarlos un instante
  // dejaría a alguna con sus anuncios.
  const scripts = await scriptsQueTocan(activo, encendidos), { scripting } = chrome;
  const puestos = new Set((await scripting.getRegisteredContentScripts()).map((s) => s.id));
  const sobran = [...puestos].filter((id) => !scripts.some((s) => s.id === id));
  const siguen = scripts.filter((s) => puestos.has(s.id)), nuevos = scripts.filter((s) => !puestos.has(s.id));
  if (sobran.length) await scripting.unregisterContentScripts({ ids: sobran });
  if (siguen.length) await scripting.updateContentScripts(siguen);
  if (nuevos.length) await scripting.registerContentScripts(nuevos);
});
