// Lo común de las pruebas en un Chromium real: una copia de la extensión, un
// navegador que la carga y un servidor en este equipo que se hace pasar por
// todas las webs. Ningún nombre se busca en Internet: el navegador recibe la
// orden de llevarlos todos aquí, y el servidor apunta lo que de verdad le llega
// (lo que la extensión bloquea no llega).
"use strict";
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright");

const RAIZ = path.resolve(__dirname, "..", "..");
const PYTHON = process.platform === "win32" ? "python" : "python3";

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

// Repite la pregunta hasta que se cumpla o pasen unos segundos, y devuelve la
// última respuesta: que el equipo vaya lento no es un fallo de la extensión.
async function hasta(pregunta, ms = 8000) {
  for (const fin = Date.now() + ms; ;) {
    const r = await pregunta();
    if (r || Date.now() > fin) return r;
    await espera(60);
  }
}

// Cuenta aciertos y fallos y los dice al final.
function marcador() {
  const fallos = [];
  let bien = 0;
  return {
    comprobar(cond, texto) {
      console.log(`${cond ? "  ok  " : "FALLO "} ${texto}`);
      if (cond) bien++; else fallos.push(texto);
    },
    cerrar() {
      console.log(`\n${bien} bien, ${fallos.length} fallos${fallos.length ? ":\n  " + fallos.join("\n  ") : ""}`);
      process.exitCode = fallos.length ? 1 : 0;
    },
  };
}

// Copia de la extensión. `permisos` son los sitios que ya tiene concedidos: en
// la real son opcionales y se piden con un clic, que aquí no se puede dar. Con
// `nativo` tiene también el de hablar con el motor del antivirus.
function copiaDePrueba(permisos = [], { de = path.join(RAIZ, "extension"), nativo = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "centinela-ext-"));
  fs.cpSync(de, dir, { recursive: true });
  if (permisos.length || nativo) {
    const ruta = path.join(dir, "manifest.json");
    const m = JSON.parse(fs.readFileSync(ruta, "utf8"));
    if (permisos.length) m.host_permissions = permisos;
    if (nativo) m.permissions.push(...m.optional_permissions.splice(0));
    fs.writeFileSync(ruta, JSON.stringify(m, null, 2));
  }
  return dir;
}

// Cambia en esa copia las listas de verdad por las de pruebas/listas, inventadas:
// así se sabe qué tiene que pasar en cada web aunque las de verdad cambien.
function conListasDePrueba(ext) {
  execFileSync(PYTHON, ["-I", path.join(RAIZ, "herramientas", "convertir.py"), ext, "--listas", path.join(RAIZ, "pruebas", "listas")], { stdio: ["ignore", "ignore", "inherit"] });
  return ext;
}

// Un servidor para todas las webs. `responder(url, petición)` devuelve el HTML
// de una página, un objeto { tipo, cuerpo, estado, cabeceras } o nada (404).
// Con `{ cifrado: true }` atiende también por https, con un certificado hecho
// al momento: hay webs a las que Chrome no quiere ir de otra manera.
async function servidor(responder, { cifrado = false } = {}) {
  const pedidos = [];
  const atender = (esquema) => (peticion, respuesta) => {
    const url = new URL(peticion.url, `${esquema}://${peticion.headers.host}`);
    pedidos.push({ url: url.href, host: url.hostname, cabeceras: peticion.headers });
    let r = responder(url, peticion);
    if (typeof r === "string") r = { tipo: "text/html; charset=utf-8", cuerpo: r };
    if (!r) r = { estado: 404, tipo: "text/plain", cuerpo: "" };
    respuesta.writeHead(r.estado || 200, { "content-type": r.tipo || "text/plain", "cache-control": "no-store", ...r.cabeceras });
    respuesta.end(r.cuerpo || "");
  };
  const claro = http.createServer(atender("http"));
  let seguro = null;
  if (cifrado) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "centinela-cert-"));
    const [clave, certificado] = ["clave.pem", "certificado.pem"].map((f) => path.join(dir, f));
    execFileSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-days", "2", "-subj", "/CN=centinela.test", "-keyout", clave, "-out", certificado], { stdio: "ignore" });
    seguro = https.createServer({ key: fs.readFileSync(clave), cert: fs.readFileSync(certificado) }, atender("https"));
    fs.rmSync(dir, { recursive: true, force: true });
  }
  // Una sola puerta para los dos: lo cifrado se reconoce por su primer byte.
  const conexiones = new Set();
  const puerta = net.createServer((c) => {
    conexiones.add(c);
    c.on("close", () => conexiones.delete(c)).on("error", () => {});
    c.once("data", (d) => {
      c.pause();
      c.unshift(d);
      (d[0] === 22 && seguro ? seguro : claro).emit("connection", c);
      process.nextTick(() => c.resume());
    });
  });
  await new Promise((r) => puerta.listen(0, "127.0.0.1", r));
  return { puerto: puerta.address().port, pedidos, cerrar: () => new Promise((r) => { for (const c of conexiones) c.destroy(); puerta.close(r); }) };
}

// Abre el navegador con la extensión ya puesta. Sin `ext`, sale sin ninguna y
// se carga después con cargarDescomprimida. CENTINELA_CHROMIUM permite probar
// con otro ejecutable, como el Chrome más antiguo que admite el manifiesto.
async function abrirNavegador(ext, puerto, { args = [], perfil, ...opciones } = {}) {
  const ctx = await chromium.launchPersistentContext(perfil || fs.mkdtempSync(path.join(os.tmpdir(), "centinela-perfil-")), {
    headless: true,
    channel: process.env.CENTINELA_CHROMIUM ? undefined : "chromium",
    executablePath: process.env.CENTINELA_CHROMIUM || undefined,
    locale: "es-MX",
    viewport: { width: 1280, height: 860 },
    ignoreHTTPSErrors: true,
    ignoreDefaultArgs: ext ? undefined : ["--disable-extensions"],
    ...opciones,
    args: [
      // Los Chrome antiguos solo cargan extensiones con este modo sin ventana.
      ...(opciones.headless === false ? [] : ["--headless=new"]),
      ...(ext ? [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] : []),
      `--host-resolver-rules=MAP * 127.0.0.1:${puerto}`, "--no-proxy-server",
      "--disable-features=HttpsUpgrades,HttpsFirstBalancedModeAutoEnable",
      "--screen-info={1600x1200}",   // para que la ventana del icono salga entera
      ...args,
    ],
  });
  if (!ext) return { ctx };
  const fondo = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
  return { ctx, fondo, base: `chrome-extension://${new URL(fondo.url()).host}/` };
}

// Lo mismo que el botón «Cargar descomprimida» de chrome://extensions. Pide
// abrir el navegador con args: [PULSAR_ICONO].
async function cargarDescomprimida(ctx, carpeta) {
  const nav = await ctx.browser().newBrowserCDPSession();
  const nuevo = ctx.waitForEvent("serviceworker");
  const { id } = await nav.send("Extensions.loadUnpacked", { path: carpeta });
  await nav.detach();
  return { fondo: await nuevo, base: `chrome-extension://${id}/` };
}

// Pulsa de verdad el icono de Centinela sobre una pestaña y devuelve su ventana.
// Es la única forma de probar «activeTab», el permiso que Chrome da a la
// extensión solo sobre esa pestaña y solo porque la pulsaste. Playwright no
// enseña esa ventana como página, así que se le habla por el protocolo del
// navegador. Pide abrir el navegador con args: [PULSAR_ICONO].
const PULSAR_ICONO = "--enable-unsafe-extension-debugging";
async function pulsarIcono(ctx, base, page, url = page.url()) {
  const nav = await ctx.browser().newBrowserCDPSession(), suya = await ctx.newCDPSession(page);
  await page.bringToFront();
  // Playwright puede ver la página antes de que Chrome la dé por abierta, y al
  // darla por abierta Chrome retira el permiso que da pulsar el icono: se espera.
  await hasta(async () => { const { currentIndex, entries } = await suya.send("Page.getNavigationHistory"); return entries[currentIndex]?.url === url; });
  await suya.detach();
  // Si la página está bloqueada, Playwright ve la de error; la pestaña conserva
  // la dirección que se quiso abrir, y es la que hay que pasar en `url`.
  const pestana = await hasta(async () => (await nav.send("Target.getTargets", { filter: [{ type: "tab" }] })).targetInfos.find((t) => t.url === url));
  if (!pestana) throw new Error(`no hay ninguna pestaña en ${url}`);
  await nav.send("Extensions.triggerAction", { id: new URL(base).host, targetId: pestana.targetId });
  const ventana = await hasta(async () => (await nav.send("Target.getTargets")).targetInfos.find((t) => t.type === "page" && t.url === base + "panel.html" && !t.attached));
  if (!ventana) throw new Error("la ventana del icono no se abrió");
  const { sessionId } = await nav.send("Target.attachToTarget", { targetId: ventana.targetId, flatten: false });
  let n = 0;
  const esperando = new Map(), errores = [];
  nav.on("Target.receivedMessageFromTarget", (e) => {
    if (e.sessionId !== sessionId) return;
    const m = JSON.parse(e.message), p = esperando.get(m.id);
    if (m.method === "Runtime.exceptionThrown") errores.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === "Log.entryAdded" && m.params.entry.level === "error") errores.push(m.params.entry.text);
    if (!p) return;
    esperando.delete(m.id);
    if (m.error) p.no(new Error(m.error.message)); else p.si(m.result);
  });
  const pedir = (method, params = {}) => new Promise((si, no) => {
    const id = ++n;
    esperando.set(id, { si, no });
    nav.send("Target.sendMessageToTarget", { sessionId, message: JSON.stringify({ id, method, params }) }).catch(no);
  });
  const evaluar = async (f, ...args) => {
    const r = await pedir("Runtime.evaluate", { expression: `(${f})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  await pedir("Runtime.enable");
  await pedir("Log.enable");
  // Está lista cuando lo que dice lleva un rato sin cambiar.
  let dicho, igual = 0;
  await hasta(async () => {
    const ahora = await evaluar(() => document.readyState === "complete" && document.body.innerText);
    igual = ahora && ahora === dicho ? igual + 1 : 0;
    dicho = ahora;
    return igual >= 4;
  });
  const abierta = async () => (await nav.send("Target.getTargets")).targetInfos.some((t) => t.targetId === ventana.targetId);
  return {
    evaluar,
    errores,
    abierta,
    // Un clic de ratón en el centro de un elemento, como lo daría una persona:
    // cuando ya no se mueve de sitio, está encendido y no tiene nada encima.
    async pulsar(selector) {
      const punto = await hasta(() => evaluar(async (s) => {
        const e = document.querySelector(s), centro = () => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
        const antes = centro();
        await new Promise((r) => setTimeout(r, 60));
        const [x, y] = centro(), encima = document.elementFromPoint(x, y);
        return !e.disabled && antes.join() === [x, y].join() && encima && (e.contains(encima) || encima.contains(e)) && [x, y];
      }, selector));
      if (!punto) throw new Error(`en la ventana del icono no se puede pulsar ${selector}`);
      const [x, y] = punto;
      for (const type of ["mousePressed", "mouseReleased"]) await pedir("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
      await espera(250);
    },
    async capturar(ruta) { fs.writeFileSync(ruta, Buffer.from((await pedir("Page.captureScreenshot", { format: "png" })).data, "base64")); },
    // Hasta que no se va del todo, la siguiente se confundiría con ella.
    async cerrar() { await nav.send("Target.closeTarget", { targetId: ventana.targetId }).catch(() => {}); await hasta(async () => !(await abierta())); },
  };
}

module.exports = { RAIZ, espera, hasta, marcador, copiaDePrueba, conListasDePrueba, servidor, abrirNavegador, cargarDescomprimida, PULSAR_ICONO, pulsarIcono };
