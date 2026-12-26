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
// la real son opcionales y se piden con un clic, que aquí no se puede dar.
function copiaDePrueba(permisos = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "centinela-ext-"));
  fs.cpSync(path.join(RAIZ, "extension"), dir, { recursive: true });
  if (permisos.length) {
    const ruta = path.join(dir, "manifest.json");
    const m = JSON.parse(fs.readFileSync(ruta, "utf8"));
    m.host_permissions = permisos;
    fs.writeFileSync(ruta, JSON.stringify(m, null, 2));
  }
  return dir;
}

// Cambia en esa copia las listas de verdad por las de pruebas/listas, inventadas:
// así se sabe qué tiene que pasar en cada web aunque las de verdad cambien.
function conListasDePrueba(ext) {
  execFileSync("python3", ["-I", path.join(RAIZ, "herramientas", "convertir.py"), ext, "--listas", path.join(RAIZ, "pruebas", "listas")], { stdio: ["ignore", "ignore", "inherit"] });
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

async function abrirNavegador(ext, puerto, { args = [], ...opciones } = {}) {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "centinela-perfil-")), {
    headless: true,
    channel: process.env.CENTINELA_CHROMIUM ? undefined : "chromium",
    executablePath: process.env.CENTINELA_CHROMIUM || undefined,
    locale: "es-MX",
    viewport: { width: 1280, height: 860 },
    ignoreHTTPSErrors: true,
    ...opciones,
    args: [
      `--disable-extensions-except=${ext}`, `--load-extension=${ext}`,
      `--host-resolver-rules=MAP * 127.0.0.1:${puerto}`, "--no-proxy-server",
      "--disable-features=HttpsUpgrades,HttpsFirstBalancedModeAutoEnable",
      "--screen-info={1600x1200}",   // para que la ventana del icono salga entera
      ...args,
    ],
  });
  const fondo = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
  return { ctx, fondo, base: `chrome-extension://${new URL(fondo.url()).host}/` };
}

// Pulsa de verdad el icono de Centinela sobre una pestaña y devuelve su ventana.
// Es la única forma de probar «activeTab», el permiso que Chrome da a la
// extensión solo sobre esa pestaña y solo porque la pulsaste. Playwright no
// enseña esa ventana como página, así que se le habla por el protocolo del
// navegador. Pide abrir el navegador con args: [PULSAR_ICONO].
const PULSAR_ICONO = "--enable-unsafe-extension-debugging";
async function pulsarIcono(ctx, base, page, url = page.url()) {
  const nav = await ctx.browser().newBrowserCDPSession();
  await page.bringToFront();
  const { targetInfos } = await nav.send("Target.getTargets", { filter: [{ type: "tab" }] });
  // Si la página está bloqueada, Playwright ve la de error; la pestaña conserva
  // la dirección que se quiso abrir, y es la que hay que pasar en `url`.
  const pestana = targetInfos.find((t) => t.url === url);
  if (!pestana) throw new Error(`no hay ninguna pestaña en ${url}`);
  await nav.send("Extensions.triggerAction", { id: new URL(base).host, targetId: pestana.targetId });
  let ventana;
  for (let i = 0; i < 60 && !ventana; i++) {
    await new Promise((r) => setTimeout(r, 50));
    ventana = (await nav.send("Target.getTargets")).targetInfos.find((t) => t.type === "page" && t.url === base + "panel.html" && !t.attached);
  }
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
  return {
    evaluar,
    errores,
    // Un clic de ratón en el centro de un elemento, como lo daría una persona.
    async pulsar(selector) {
      const [x, y] = await evaluar((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, selector);
      for (const type of ["mousePressed", "mouseReleased"]) await pedir("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
      await new Promise((r) => setTimeout(r, 250));
    },
    async capturar(ruta) { fs.writeFileSync(ruta, Buffer.from((await pedir("Page.captureScreenshot", { format: "png" })).data, "base64")); },
    abierta: async () => (await nav.send("Target.getTargets")).targetInfos.some((t) => t.targetId === ventana.targetId),
    cerrar: () => nav.send("Target.closeTarget", { targetId: ventana.targetId }).catch(() => {}),
  };
}

module.exports = { RAIZ, marcador, copiaDePrueba, conListasDePrueba, servidor, abrirNavegador, PULSAR_ICONO, pulsarIcono };
