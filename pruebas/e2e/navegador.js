// Prueba de extremo a extremo en un Chromium real (opcional; no forma parte de
// `node --test`). Carga una copia de la extensión, enciende Correo seguro y
// abre correos simulados servidos en lugar de Gmail y Outlook: la prueba no
// llega a conectarse con ellos.
//
//   node pruebas/e2e/navegador.js [carpeta-de-capturas] [escala]
//
// La escala (1 por omisión) es la de las capturas: con 2 salen al doble de
// resolución, para enseñarlas.
//
// Necesita Playwright con Chromium (`npm i playwright` fuera del repositorio).
// Si Chromium ya está instalado, CENTINELA_CHROMIUM puede indicar su ejecutable.
"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright");

const RAIZ = path.resolve(__dirname, "..", "..");
const PAGINAS = path.join(__dirname, "paginas");
const SALIDA = path.resolve(process.argv[2] || path.join(os.tmpdir(), "centinela-e2e"));
const ESCALA = Number(process.argv[3]) === 2 ? 2 : 1;
const SITIOS = [
  "*://mail.google.com/*", "*://outlook.live.com/*", "*://outlook.office.com/*",
  "*://outlook.office365.com/*", "*://outlook.cloud.microsoft/*",
];

const fallos = [];
const avisos = [];
function comprobar(cond, texto) {
  console.log(`${cond ? "  ok  " : "FALLO "} ${texto}`);
  if (!cond) fallos.push(texto);
}

// Copia de la extensión con el permiso de los sitios de correo ya concedido
// (en la real es opcional y se pide con un clic, que aquí no se puede dar).
function copiaDePrueba() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "centinela-ext-"));
  fs.cpSync(path.join(RAIZ, "extension"), dir, { recursive: true });
  const ruta = path.join(dir, "manifest.json");
  const m = JSON.parse(fs.readFileSync(ruta, "utf8"));
  m.host_permissions = SITIOS;
  fs.writeFileSync(ruta, JSON.stringify(m, null, 2));
  return dir;
}

// Ejecuta código en el mundo aislado de la extensión dentro de una página, que
// es donde vive el aviso. Allí chrome.dom deja mirar su árbol cerrado.
async function mundoAislado(ctx, page) {
  const cdp = await ctx.newCDPSession(page);
  const contextos = new Map();
  cdp.on("Runtime.executionContextCreated", (e) => contextos.set(e.context.id, e.context));
  cdp.on("Runtime.executionContextDestroyed", (e) => contextos.delete(e.executionContextId));
  cdp.on("Runtime.executionContextsCleared", () => contextos.clear());
  await cdp.send("Runtime.enable");
  return async (expresion) => {
    for (let i = 0; i < 40; i++) {
      const c = [...contextos.values()].reverse().find((x) => x.auxData && x.auxData.type === "isolated" && /Centinela|chrome-extension/.test(`${x.name} ${x.origin}`));
      if (c) {
        const r = await cdp.send("Runtime.evaluate", { expression: expresion, contextId: c.id, returnByValue: true, awaitPromise: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
        return r.result.value;
      }
      await page.waitForTimeout(100);
    }
    throw new Error("No apareció el mundo aislado de la extensión");
  };
}

// Funciones que se inyectan en el mundo aislado para leer y usar el aviso.
const AYUDAS = `
  const raiz = (sel) => { const h = document.querySelector(sel); return h ? chrome.dom.openOrClosedShadowRoot(h) : null; };
  const texto = (sel) => { const r = raiz(sel); return r ? r.textContent.replace(/\\s+/g, " ").trim() : null; };
  const boton = (sel, nombre) => { const r = raiz(sel); return r ? [...r.querySelectorAll("button, summary")].find((b) => b.textContent.trim().startsWith(nombre)) : null; };
  const pulsar = (sel, nombre) => { const b = boton(sel, nombre); if (!b) return false; b.click(); return true; };
`;
const enAviso = (mundo, cuerpo) => mundo(`(() => { ${AYUDAS} ${cuerpo} })()`);

async function main() {
  fs.mkdirSync(SALIDA, { recursive: true });
  const ext = copiaDePrueba();
  const perfil = fs.mkdtempSync(path.join(os.tmpdir(), "centinela-perfil-"));
  const ctx = await chromium.launchPersistentContext(perfil, {
    headless: true, channel: "chromium", locale: "es-MX",
    executablePath: process.env.CENTINELA_CHROMIUM || undefined,
    // El proxy apunta a un puerto donde no escucha nadie: aunque algo intentara
    // conectarse a Internet, no podría. Los correos simulados no lo necesitan.
    args: ["--headless=new", `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--proxy-server=127.0.0.1:9"],
    viewport: { width: 1280, height: 860 }, deviceScaleFactor: ESCALA,
  });
  try {
    let [sw] = ctx.serviceWorkers();
    if (!sw) sw = await ctx.waitForEvent("serviceworker");
    const id = new URL(sw.url()).host;
    const base = `chrome-extension://${id}/`;

    const vigilar = (page, nombre) => {
      page.on("console", (m) => {
        const t = m.type();
        if (t === "error" || t === "warning" || t === "debug") avisos.push(`${nombre} [${t}] ${m.text()}`);
      });
      page.on("pageerror", (e) => avisos.push(`${nombre} [excepción] ${e.message}`));
    };
    const captura = async (page, nombre, opciones = {}) => {
      const destino = { path: path.join(SALIDA, nombre + ".png"), ...opciones };
      // En las páginas de la extensión el fondo va fijo a la ventana: para que
      // una captura de la página entera lo lleve completo, se estira la ventana
      // hasta el alto de la página mientras se toma.
      const antes = page.viewportSize();
      if (!opciones.fullPage || !antes || !page.url().startsWith("chrome-extension:")) return page.screenshot(destino);
      const alto = await page.evaluate(() => Math.ceil(document.documentElement.scrollHeight));
      if (alto <= antes.height) return page.screenshot(destino);
      const dondeIba = await page.evaluate(() => scrollY);
      await page.setViewportSize({ width: antes.width, height: Math.min(alto, 9000) });
      await page.waitForTimeout(150);
      await page.screenshot(destino);
      await page.setViewportSize(antes);
      await page.evaluate((y) => scrollTo(0, y), dondeIba);
    };

    // Correos simulados en lugar de Gmail y Outlook, con una política de
    // contenido estricta como la suya: el aviso no puede depender de estilos
    // ni scripts metidos en la página.
    const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'";
    const locales = /^https:\/\/(mail\.google\.com|outlook\.(?:live\.com|office\.com|office365\.com|cloud\.microsoft))\//;
    const fuera = [];
    ctx.on("request", (r) => {
      if (!/^(chrome-extension|data|blob|about):/.test(r.url()) && !locales.test(r.url())) fuera.push(r.url());
    });
    await ctx.route(locales, (ruta) => {
      const u = new URL(ruta.request().url());
      const archivo = path.join(PAGINAS, path.basename(u.pathname));
      if (!fs.existsSync(archivo)) return ruta.fulfill({ status: 404, body: "" });
      let cuerpo = fs.readFileSync(archivo, "utf8");
      if (u.searchParams.has("oscuro")) cuerpo = cuerpo.replace(/<body class="/, '<body class="oscuro ');
      const tipo = archivo.endsWith(".css") ? "text/css" : "text/html";
      ruta.fulfill({ status: 200, headers: { "content-type": `${tipo}; charset=utf-8`, "content-security-policy": CSP }, body: cuerpo });
    });

    // --- Encender Correo seguro como lo haría el panel -----------------------
    const panel = await ctx.newPage();
    vigilar(panel, "panel");
    await panel.goto(base + "panel.html");
    await panel.evaluate(async () => {
      await chrome.storage.local.set({ correo: true, idioma: "es" });
      const m = await import("./comun.js");
      await m.sincronizar();
    });
    const registrados = await sw.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).map((s) => ({ id: s.id, js: s.js })));
    const correo = registrados.find((s) => s.id === "correo");
    comprobar(!!correo && correo.js.join() === "textos.js,dibujos.js,correo/datos.js,correo/motor.js,correo/correo.js", "el script de Correo seguro queda registrado con sus cinco archivos");

    await require("./correo-dinamico.js")({ ctx, panel, comprobar, vigilar, mundoAislado, enAviso });

    // --- Gmail: correo peligroso -------------------------------------------
    {
      const page = await ctx.newPage();
      vigilar(page, "gmail");
      await page.goto("https://mail.google.com/mail/u/0/gmail.html");
      const mundo = await mundoAislado(ctx, page);
      await page.waitForSelector("centinela-ficha");
      await page.waitForTimeout(400);
      const antes = await page.evaluate(() => document.querySelector("centinela-ficha").nextElementSibling?.className);
      comprobar(/\bii\b/.test(antes || ""), "Gmail: la ficha queda justo encima del cuerpo del mensaje");
      const marcas = await page.$$eval("a[data-centinela-riesgo]", (as) => as.map((a) => `${a.id}:${a.getAttribute("data-centinela-riesgo")}`));
      comprobar(marcas.length === 1 && /^malo:(critica|alta)$/.test(marcas[0]), `Gmail: solo el enlace falso queda marcado (${marcas.join(", ")})`);
      const t = await enAviso(mundo, 'return texto("centinela-ficha");');
      comprobar(/Peligroso/.test(t) && /Dice/.test(t) && /Es/.test(t), "Gmail: la ficha dice «Peligroso» y trae el par Dice/Es");
      comprobar(/Ver los \d+ motivos/.test(t) && /Qué hacer/.test(t) && !/Revisado en tu equipo/.test(t), "Gmail: en un correo peligroso sale un resumen con lo esencial");
      const letras = await enAviso(mundo, 'return [...raiz("centinela-ficha").querySelectorAll("mark")].map((m) => m.textContent + "|" + (m.title || ""));');
      comprobar(letras.some((x) => x.startsWith("1|parece")), `Gmail: la letra falsa queda rodeada (${letras.join(", ")})`);
      const arriba = await enAviso(mundo, 'return raiz("centinela-ficha").querySelector(".trasluz").textContent;');
      comprobar(/PayPal Seguridad/.test(arriba) && /paypa1-seguridad\.com/.test(arriba), "Gmail: arriba se enseña quién dice ser y quién es");
      await captura(page, "gmail-peligroso", { fullPage: true });
      await enAviso(mundo, 'pulsar("centinela-ficha", "Ver los");');
      await page.waitForTimeout(250);
      const todo = await enAviso(mundo, 'return texto("centinela-ficha");');
      comprobar(/Comprobante\.pdf\.exe/.test(todo) && /Revisado en tu equipo/.test(todo) && /Abrir el revisor de archivos/.test(todo), "Gmail: al pedir todos los motivos salen el adjunto con doble extensión y la nota");
      const extension = await enAviso(mundo, 'return [...raiz("centinela-ficha").querySelectorAll("mark")].map((m) => m.textContent);');
      comprobar(extension.includes(".exe"), "Gmail: la extensión real del adjunto queda rodeada");
      await captura(page, "gmail-todo", { fullPage: true });

      // Clic en el enlace falso: no se abre nada y sale el alto.
      const pestanas = ctx.pages().length;
      await page.click("#malo");
      await page.waitForSelector("centinela-alto", { state: "attached" });
      await page.waitForTimeout(1300);
      comprobar(ctx.pages().length === pestanas, "Gmail: el clic en el enlace falso no abre ninguna pestaña");
      const alto = await enAviso(mundo, 'const r = raiz("centinela-alto"); return { t: r.textContent.replace(/\\s+/g, " "), abierto: r.querySelector("dialog").open, foco: r.activeElement && r.activeElement.textContent };');
      comprobar(alto.abierto && /¿Quién vive\?/.test(alto.t) && /paypa1-seguridad\.com/.test(alto.t), "Gmail: el alto muestra el lema y la dirección real");
      comprobar(alto.foco === "No abrir", `Gmail: el foco empieza en «No abrir» (${alto.foco})`);
      const puesto = await enAviso(mundo, 'const r = raiz("centinela-alto"), c = r.querySelector("svg.centinela"), p = r.querySelector(".palo"); return { pose: c && c.dataset.pose, nivel: c && c.dataset.nivel, oculto: c && c.getAttribute("aria-hidden"), giro: p ? getComputedStyle(p).transform : null, brazo: c ? getComputedStyle(c.querySelector(".p-senal")).transform : null };');
      comprobar(puesto.pose === "alto" && puesto.nivel === "peligroso" && puesto.oculto === "true" && puesto.brazo !== "none", `Gmail: en el alto, el centinela levanta la señal (${puesto.pose}, ${puesto.nivel})`);
      comprobar(puesto.giro === "none" || /^matrix\(1, 0, 0, 1, 0, 0\)$/.test(puesto.giro), `Gmail: la barrera queda bajada, cerrando el paso (${puesto.giro})`);
      await captura(page, "gmail-alto");
      await page.keyboard.press("Escape");
      await page.waitForTimeout(200);
      comprobar((await page.$("centinela-alto")) === null, "Gmail: Escape cierra el alto sin abrir el enlace");

      // Quien pide menos movimiento ve la barrera y la señal ya en su sitio.
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.click("#malo");
      await page.waitForSelector("centinela-alto", { state: "attached" });
      await page.waitForTimeout(150);
      const quieto = await enAviso(mundo, 'const r = raiz("centinela-alto"), c = r.querySelector("svg.centinela"); return { palo: getComputedStyle(r.querySelector(".palo")).animationName, hoja: getComputedStyle(r.querySelector(".hoja")).animationName, paso: getComputedStyle(c.querySelector(".p-senal")).transitionDuration, pose: c.dataset.pose };');
      comprobar(quieto.palo === "none" && quieto.hoja === "none" && quieto.paso === "0s" && quieto.pose === "alto", `Gmail: con movimiento reducido, el alto aparece sin animaciones (${JSON.stringify(quieto)})`);
      await page.keyboard.press("Escape");
      await page.emulateMedia({ reducedMotion: null });
      await page.waitForTimeout(150);

      // Clic con la rueda (abrir en pestaña nueva) también se frena.
      await page.click("#malo", { button: "middle" });
      await page.waitForTimeout(300);
      comprobar((await page.$("centinela-alto")) !== null && ctx.pages().length === pestanas, "Gmail: el clic con la rueda también se frena");
      const opciones = await enAviso(mundo, 'return { mas: !!boton("centinela-alto", "Más opciones"), directo: [...raiz("centinela-alto").querySelectorAll(".botones > button")].length };');
      comprobar(opciones.mas && opciones.directo === 1, "Gmail: en un enlace grave, abrirlo queda detrás de «Más opciones»");
      await enAviso(mundo, 'pulsar("centinela-alto", "No abrir");');
      await page.waitForTimeout(150);

      // Con el teclado (Intro sobre el enlace) pasa lo mismo.
      await page.focus("#malo");
      await page.keyboard.press("Enter");
      await page.waitForTimeout(300);
      comprobar((await page.$("centinela-alto")) !== null && ctx.pages().length === pestanas, "Gmail: abrir el enlace con el teclado también se frena");
      await page.keyboard.press("Escape");
      await page.waitForTimeout(150);

      // Un enlace que llega al correo y se pulsa antes de que dé tiempo a
      // revisarlo: el propio clic lo revisa, y también se frena.
      const llego = await page.evaluate(() => {
        const a = document.createElement("a");
        a.id = "tardio"; a.href = "https://paypa1-seguridad.com/entrar"; a.textContent = "www.paypal.com/entrar";
        let llego = false;
        a.addEventListener("click", (e) => { llego = true; e.preventDefault(); });
        document.querySelector(".a3s").append(a);
        a.click();
        return llego;
      });
      await page.waitForTimeout(200);
      comprobar(llego === false && (await page.$("centinela-alto")) !== null && ctx.pages().length === pestanas, "Gmail: un enlace recién llegado se revisa en el mismo clic y también se frena");
      await enAviso(mundo, 'pulsar("centinela-alto", "No abrir");');
      await page.evaluate(() => document.getElementById("tardio").remove());
      await page.waitForTimeout(900);

      // El enlace bueno no se toca.
      const destino = await page.evaluate(() => new Promise((ok) => {
        document.getElementById("bueno").addEventListener("click", (e) => { e.preventDefault(); ok("pasa"); }, { once: true });
        document.getElementById("bueno").click();
        setTimeout(() => ok("frenado"), 300);
      }));
      comprobar(destino === "pasa", "Gmail: el enlace legítimo funciona como siempre");

      // Pista al pasar el ratón.
      await page.hover("#malo");
      await page.waitForTimeout(250);
      const pista = await enAviso(mundo, 'return texto("centinela-pista");');
      comprobar(!!pista && /preguntará antes de abrirlo/.test(pista), "Gmail: al pasar sobre el enlace sale la pista");
      await captura(page, "gmail-pista");
      await page.mouse.move(5, 5);

      // Plegar y desplegar con el teclado no dispara atajos del correo.
      const teclas = await page.evaluate(() => { window.__teclas = 0; document.addEventListener("keydown", () => { window.__teclas++; }); return true; });
      await enAviso(mundo, 'boton("centinela-ficha", "Ocultar motivos").focus();');
      await page.keyboard.press("Enter");
      await page.waitForTimeout(250);
      const plegada = await enAviso(mundo, 'return texto("centinela-ficha");');
      comprobar(teclas && /Ver motivos/.test(plegada) && !/Qué hacer/.test(plegada), "Gmail: los motivos se pliegan con el teclado");
      comprobar((await page.evaluate(() => window.__teclas)) === 0, "Gmail: las teclas pulsadas en la ficha no llegan a la página");
      await captura(page, "gmail-plegada");

      // Cambio de idioma en caliente.
      await panel.evaluate(() => chrome.storage.local.set({ idioma: "en" }));
      await page.waitForTimeout(500);
      const ingles = await enAviso(mundo, 'return texto("centinela-ficha");');
      comprobar(/Dangerous/.test(ingles) && /Says/.test(ingles) && /Show reasons/.test(ingles), "Gmail: la ficha cambia a inglés sin recargar");
      await captura(page, "gmail-ingles");
      await panel.evaluate(() => chrome.storage.local.set({ idioma: "es" }));
      await page.close();
    }

    // --- Gmail con tema oscuro ---------------------------------------------
    {
      const page = await ctx.newPage();
      vigilar(page, "gmail-oscuro");
      await page.goto("https://mail.google.com/mail/u/0/gmail.html?oscuro");
      const mundo = await mundoAislado(ctx, page);
      await page.waitForSelector("centinela-ficha");
      await page.waitForTimeout(400);
      const noche = await enAviso(mundo, 'return raiz("centinela-ficha").querySelector(".ficha").classList.contains("noche");');
      comprobar(noche, "Gmail oscuro: la ficha usa su variante de noche");
      await captura(page, "gmail-oscuro", { fullPage: true });
      await page.click("#malo");
      await page.waitForTimeout(1300);
      await captura(page, "gmail-oscuro-alto");
      await page.close();
    }

    // --- Gmail: hilo con un mensaje normal y otro sospechoso -----------------
    {
      const page = await ctx.newPage();
      vigilar(page, "hilo");
      await page.goto("https://mail.google.com/mail/u/0/hilo.html");
      const mundo = await mundoAislado(ctx, page);
      await page.waitForSelector("#dos centinela-ficha");
      await page.waitForTimeout(400);
      const fichas = await enAviso(mundo, 'return [...document.querySelectorAll("centinela-ficha")].map((h) => chrome.dom.openOrClosedShadowRoot(h).textContent.replace(/\\s+/g, " ").trim());');
      comprobar(fichas.length === 2 && /Sin señales de engaño/.test(fichas[0]), "Hilo: el mensaje auténtico lleva una línea discreta");
      comprobar(/Peligroso/.test(fichas[1]) && /imita a alguien que conoces/.test(fichas[1]), "Hilo: el mensaje del dominio parecido queda señalado como imitación");
      const cambio = await enAviso(mundo, 'return [...raiz("#dos centinela-ficha").querySelectorAll(".es mark")].map((m) => m.textContent);');
      comprobar(cambio.includes("rn"), `Hilo: se rodea lo que cambia en el dominio (${cambio.join(", ")})`);
      comprobar(!/Confiar en este remitente/.test(fichas[1]), "Hilo: en un correo peligroso no se ofrece confiar");
      await captura(page, "hilo", { fullPage: true });
      await page.close();
    }

    // --- Gmail: confiar en un remitente ------------------------------------------
    {
      const page = await ctx.newPage();
      vigilar(page, "favor");
      await page.goto("https://mail.google.com/mail/u/0/favor.html");
      const mundo = await mundoAislado(ctx, page);
      await page.waitForSelector("centinela-ficha");
      await page.waitForTimeout(400);
      const antes = await enAviso(mundo, 'return texto("centinela-ficha");');
      comprobar(/Sospechoso/.test(antes) && /Ver motivos \(\d motivos\)/.test(antes), "Favor: un correo sospechoso llega plegado");
      await captura(page, "favor");

      await enAviso(mundo, 'pulsar("centinela-ficha", "Confiar en este remitente");');
      await page.waitForTimeout(200);
      const pregunta = await enAviso(mundo, 'return texto("centinela-ficha");');
      comprobar(/¿Confiar en carmen\.lopez55@gmail\.com\?/.test(pregunta), "Favor: antes de confiar pregunta con la dirección completa");
      await captura(page, "favor-pregunta");
      await enAviso(mundo, 'pulsar("centinela-ficha", "Confiar");');
      await page.waitForTimeout(400);
      const guardado = await panel.evaluate(async () => (await chrome.storage.local.get("correoConfiables")).correoConfiables);
      comprobar(Array.isArray(guardado) && guardado.includes("carmen.lopez55@gmail.com"), "Favor: el remitente de confianza se guarda en el navegador");
      const tras = await enAviso(mundo, 'return texto("centinela-ficha");');
      comprobar(/Remitente de confianza/.test(tras) && /Dejar de confiar/.test(tras) && !/Sospechoso/.test(tras), "Favor: la ficha pasa a una línea que dice que es de confianza");
      await captura(page, "favor-confiable");
      await enAviso(mundo, 'pulsar("centinela-ficha", "Dejar de confiar");');
      await page.waitForTimeout(400);
      const vacio = await panel.evaluate(async () => (await chrome.storage.local.get("correoConfiables")).correoConfiables);
      comprobar(Array.isArray(vacio) && vacio.length === 0, "Favor: «Dejar de confiar» lo quita de la lista");
      const vuelve = await enAviso(mundo, 'return texto("centinela-ficha");');
      comprobar(/Sospechoso/.test(vuelve), "Favor: y el aviso vuelve");
      await page.close();
    }

    // --- Gmail: correo sin alertas, con y sin la línea discreta --------------
    {
      const page = await ctx.newPage();
      vigilar(page, "limpio");
      await page.goto("https://mail.google.com/mail/u/0/limpio.html");
      const mundo = await mundoAislado(ctx, page);
      await page.waitForSelector("centinela-ficha");
      await page.waitForTimeout(300);
      const t = await enAviso(mundo, 'return texto("centinela-ficha");');
      comprobar(/Sin señales de engaño/.test(t) && !/Ver motivos/.test(t), "Limpio: una sola línea, sin motivos");
      await captura(page, "limpio");
      await panel.evaluate(() => chrome.storage.local.set({ correoLimpios: false }));
      await page.waitForTimeout(500);
      comprobar((await page.$("centinela-ficha")) === null, "Limpio: con el ajuste apagado no se muestra nada");
      await panel.evaluate(() => chrome.storage.local.set({ correoLimpios: true }));
      await page.waitForTimeout(500);
      comprobar((await page.$("centinela-ficha")) !== null, "Limpio: al encenderlo de nuevo la línea vuelve");
      await page.close();
    }

    // --- Outlook: ficha flotante ---------------------------------------------
    {
      const page = await ctx.newPage();
      vigilar(page, "outlook");
      await page.goto("https://outlook.live.com/mail/0/outlook.html");
      const mundo = await mundoAislado(ctx, page);
      await page.waitForSelector("centinela-ficha[data-flota]");
      await page.waitForTimeout(400);
      const dentro = await page.evaluate(() => !!document.querySelector('[role="main"] centinela-ficha'));
      comprobar(!dentro, "Outlook: no se inserta nada dentro del árbol de Outlook");
      const t = await enAviso(mundo, 'return texto("centinela-ficha");');
      comprobar(/Peligroso|Sospechoso/.test(t) && /Director General/.test(t), "Outlook: la ficha flotante nombra al remitente");
      await captura(page, "outlook-resumen");
      await enAviso(mundo, 'pulsar("centinela-ficha", "Ver los");');
      await page.waitForTimeout(250);
      comprobar(/Pedido_2026\.xlsm|macros/i.test(await enAviso(mundo, 'return texto("centinela-ficha");')), "Outlook: lee el adjunto con macros");
      const marca = await page.$eval("#envuelto", (a) => a.getAttribute("data-centinela-riesgo"));
      comprobar(marca === "critica" || marca === "alta", `Outlook: mira dentro del enlace envuelto por Safe Links (${marca})`);
      await captura(page, "outlook");
      await page.click("#envuelto");
      await page.waitForTimeout(1300);
      await captura(page, "outlook-alto");
      await page.keyboard.press("Escape");
      await enAviso(mundo, 'raiz("centinela-ficha").querySelector(".cerrar").click();');
      await page.waitForTimeout(300);
      comprobar((await page.$("centinela-ficha")) === null, "Outlook: la × oculta el aviso flotante");
      await page.close();
    }

    await panel.close();

    // =================== Páginas de la extensión ===============================
    const zlib = require("node:zlib");
    const crypto = require("node:crypto");
    // Nada de lo que hacen estas páginas puede salir de la extensión.
    const guardar = (valores) => sw.evaluate((v) => chrome.storage.local.set(v), valores);
    const sombra = (page, sel) => page.evaluate((s) => { const h = document.querySelector(s); return h ? chrome.dom.openOrClosedShadowRoot(h).textContent.replace(/\s+/g, " ").trim() : null; }, sel);
    const pulsarEnSombra = (page, sel, nombre) => page.evaluate(([s, n]) => {
      const r = chrome.dom.openOrClosedShadowRoot(document.querySelector(s));
      const b = [...r.querySelectorAll("button, summary")].find((x) => x.textContent.trim().startsWith(n));
      if (!b) return false; b.click(); return true;
    }, [sel, nombre]);
    await guardar({ idioma: "es", ajustes: { tema: "dia", fondo: true, opacidad: 0.94 }, correoConfiables: [], correoLimpios: true });

    // Recorre una pantalla con el tabulador, como quien no usa el ratón: cada
    // control tiene que poder alcanzarse, enseñar dónde está el foco y ofrecer
    // al dedo una zona de al menos 44 px de alto.
    const CONTROLES = "a[href], button, input, select, summary, [tabindex='0']";
    async function recorrer(page, nombre) {
      const esperados = await page.evaluate((sel) => {
        for (const e of document.querySelectorAll("[data-rec]")) e.removeAttribute("data-rec");
        const dentro = document.querySelector("dialog[open]") || document;
        return [...dentro.querySelectorAll(sel)].filter((e) => !e.disabled && !e.closest("[hidden], [inert]") && e.getClientRects().length > 0).map((e) => e.id || e.className || e.tagName);
      }, CONTROLES);
      const vistos = [];
      for (let i = 0; i < esperados.length + 30 && vistos.length < esperados.length; i++) {
        await page.keyboard.press("Tab");
        const v = await page.evaluate(() => {
          const e = document.activeElement;
          if (!e || e === document.body || e === document.documentElement || e.tagName.startsWith("CENTINELA-") || e.hasAttribute("data-rec")) return null;
          e.setAttribute("data-rec", "");
          // El foco del selector de archivos, que no se ve, se dibuja en su etiqueta.
          const pieza = e.classList.contains("solo-lector") && e.nextElementSibling ? e.nextElementSibling : e;
          const estilo = getComputedStyle(pieza);
          let alto = pieza.getBoundingClientRect().height;
          for (const falso of ["::before", "::after"]) {
            const c = getComputedStyle(pieza, falso);
            if (c.content === "none" || c.position !== "absolute") continue;
            const arriba = parseFloat(c.top), abajo = parseFloat(c.bottom);
            if (arriba < 0 && abajo < 0) alto = Math.max(alto, pieza.getBoundingClientRect().height - arriba - abajo);
          }
          const renglon = e.closest("label");
          if (renglon) alto = Math.max(alto, renglon.getBoundingClientRect().height);
          return {
            que: `${e.tagName.toLowerCase()}${e.id ? "#" + e.id : ""} «${(e.textContent || e.getAttribute("aria-label") || "").trim().slice(0, 24)}»`,
            foco: estilo.outlineStyle !== "none" && parseFloat(estilo.outlineWidth) >= 2,
            alto: Math.round(alto),
            // El texto de un correo de práctica y un bloque que solo se desplaza no son botones.
            exento: e.matches(".a3s a, pre"),
          };
        });
        if (v) vistos.push(v);
      }
      comprobar(vistos.length === esperados.length, `${nombre}: el tabulador llega a los ${esperados.length} controles (${vistos.length})`);
      const sinFoco = vistos.filter((v) => !v.foco).map((v) => v.que);
      comprobar(sinFoco.length === 0, `${nombre}: todos enseñan dónde está el foco${sinFoco.length ? " (falta en " + sinFoco.join(", ") + ")" : ""}`);
      const bajos = vistos.filter((v) => !v.exento && v.alto < 44).map((v) => `${v.que} ${v.alto}px`);
      comprobar(bajos.length === 0, `${nombre}: las zonas de toque miden 44 px o más${bajos.length ? " (cortas: " + bajos.join(", ") + ")" : ""}`);
    }

    // --- Panel del icono -------------------------------------------------------
    {
      const page = await ctx.newPage();
      vigilar(page, "panel");
      // La ventana del icono no puede pasar de 800 × 600: se prueba a su tamaño.
      await page.setViewportSize({ width: 716, height: 600 });
      await page.goto(base + "panel.html");
      await page.waitForFunction(() => document.querySelector("#estado").textContent.length > 0);
      comprobar((await page.textContent("#parte")) === "De guardia: anuncios, rastreadores y correo.", `Panel: el centinela da el parte en español («${await page.textContent("#parte")}»)`);
      const puesto = () => page.evaluate(() => { const c = document.querySelector(".marca svg.centinela"); return c ? `${c.dataset.pose}/${c.dataset.nivel}` : null; });
      comprobar((await puesto()) === "guardia/sin-alertas", `Panel: el centinela está en su puesto, despierto y con la luz verde (${await puesto()})`);
      comprobar(await page.isChecked("#correo"), "Panel: Correo seguro aparece encendido");
      const fuente = await page.evaluate(async () => { await document.fonts.ready; return [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replace(/"/g, "")).sort().join(", "); });
      comprobar(/Atkinson Hyperlegible Next/.test(fuente) && /Big Shoulders Stencil/.test(fuente), `Panel: las tipografías propias cargan desde la extensión (${fuente})`);
      // Alto de lo que hay dentro (el de la ventana lo pone aquí la pestaña de prueba).
      const cabe = () => page.evaluate(() => ({ alto: Math.ceil(document.body.getBoundingClientRect().height), ancho: document.documentElement.scrollWidth }));
      // Chrome ajusta la ventana del icono a lo que lleva dentro; la prueba hace
      // lo mismo antes de mirar o de capturar.
      const ajustar = async () => {
        const m = await cabe();
        await page.setViewportSize({ width: 716, height: Math.max(200, Math.min(600, m.alto)) });
        return m;
      };
      let medida = await ajustar();
      comprobar(medida.alto <= 600 && medida.ancho <= 716, `Panel: cabe entero en la ventana del icono, sin desplazarse (${medida.ancho} × ${medida.alto})`);
      await page.waitForTimeout(300);
      await captura(page, "panel-dia");
      await guardar({ correoConfiables: ["a@uno.example", "b@dos.example"] });
      await page.reload();
      await page.waitForFunction(() => document.querySelector("#confiables")?.textContent.length > 0);
      comprobar((await page.textContent("#confiables")) === "2 remitentes de confianza", "Panel: cuenta los remitentes de confianza");
      await ajustar();
      await recorrer(page, "Panel");
      const nombres = await page.evaluate(() => [...document.querySelectorAll("input.interruptor")].map((i) => {
        const de = (attr) => (i.getAttribute(attr) || "").split(" ").map((x) => document.getElementById(x)?.textContent.trim() ?? "").join(" ");
        return { nombre: de("aria-labelledby"), detalle: de("aria-describedby") };
      }));
      comprobar(nombres.length === 7 && nombres.every((n) => n.nombre.length > 0 && n.nombre.length <= 40 && n.detalle.length > 0), `Panel: cada interruptor tiene un nombre corto y su explicación aparte (${nombres.map((n) => n.nombre).join(" · ")})`);

      // Vaciar la lista pregunta antes, y lo que queda a mano es no hacerlo.
      const enLista = () => sw.evaluate(async () => (await chrome.storage.local.get("correoConfiables")).correoConfiables.length);
      await page.click("#vaciar");
      await page.waitForSelector("#vaciar-si");
      comprobar((await enLista()) === 2 && await page.evaluate(() => document.activeElement.id === "vaciar-no"), "Panel: «Vaciar» pregunta antes de borrar y deja el foco en «Cancelar»");
      medida = await ajustar();
      comprobar(medida.alto <= 600 && medida.ancho <= 716, `Panel: con la pregunta a la vista sigue cabiendo (${medida.ancho} × ${medida.alto})`);
      await captura(page, "panel-vaciar");
      await recorrer(page, "Panel con la pregunta");
      await page.click("#vaciar-no");
      await page.waitForSelector("#vaciar");
      comprobar((await enLista()) === 2 && await page.evaluate(() => document.activeElement.id === "vaciar"), "Panel: «Cancelar» deja la lista como estaba y devuelve el foco");
      await page.click("#vaciar");
      await page.click("#vaciar-si");
      await page.waitForFunction(() => /Sin remitentes/.test(document.querySelector("#confiables")?.textContent ?? ""));
      comprobar((await enLista()) === 0, "Panel: al confirmar, la lista se vacía");
      comprobar((await page.textContent("#fila-confiables")) === "Sin remitentes de confianza", `Panel: el renglón de la lista vacía dice solo eso («${await page.textContent("#fila-confiables")}»)`);
      comprobar(/Lista vaciada\./.test(await page.textContent(".aviso-breve")) && await page.evaluate(() => document.activeElement.id === "limpios"), "Panel: lo dice en un aviso y el foco no se pierde");
      await page.click("#limpios");
      await page.waitForTimeout(200);
      comprobar((await sw.evaluate(async () => (await chrome.storage.local.get("correoLimpios")).correoLimpios)) === false, "Panel: el ajuste de la línea discreta se guarda");
      await page.click("#limpios");
      await page.waitForSelector(".aviso-breve", { state: "hidden" });
      // El parte cambia con lo que está encendido y, al encender algo, lo celebra.
      await page.click("#global");
      await page.waitForFunction(() => document.querySelector("#parte").textContent === "De guardia: solo el correo.");
      comprobar((await puesto()) === "guardia/sin-alertas", "Panel: con el bloqueo apagado, el parte dice que solo vigila el correo");
      await page.click("#global");
      await page.waitForFunction(() => document.querySelector("#parte").textContent === "De guardia: anuncios, rastreadores y correo.");
      comprobar((await puesto()) === "celebra/sin-alertas", `Panel: al volver a encenderlo, el centinela lo celebra (${await puesto()})`);
      await page.waitForFunction(() => document.querySelector(".marca svg.centinela").dataset.pose === "guardia", null, { timeout: 6000 });
      medida = await ajustar();
      comprobar(medida.alto <= 600, `Panel: y vuelve a su guardia sin que la ventana cambie de alto (${medida.alto})`);
      await page.click("#ajustes");
      await page.waitForSelector("dialog[open]");
      const dialogo = await page.evaluate(() => { const r = document.querySelector("dialog[open]").getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
      comprobar(dialogo, "Panel: el diálogo de ajustes cabe dentro de la ventana");
      await captura(page, "panel-ajustes");
      await recorrer(page, "Ajustes");
      const porciento = await page.evaluate(() => ({ visto: document.querySelector("output[for='aj-opacidad']")?.textContent ?? "", dicho: document.querySelector("#aj-opacidad").getAttribute("aria-valuetext") ?? "" }));
      comprobar(/^94\s?%$/.test(porciento.visto) && porciento.visto === porciento.dicho, `Ajustes: la opacidad se lee como porcentaje («${porciento.visto}»)`);
      await page.focus("#aj-idioma");
      await page.selectOption("#aj-idioma", "en");
      await page.waitForFunction(() => document.documentElement.lang === "en");
      comprobar(await page.evaluate(() => document.activeElement.id === "aj-idioma"), "Ajustes: al cambiar de idioma el foco sigue en el selector");
      await page.keyboard.press("Escape");
      await page.waitForTimeout(100);
      comprobar(await page.evaluate(() => document.activeElement.id === "ajustes"), "Ajustes: al cerrar, el foco vuelve al botón que lo abrió");
      comprobar((await page.textContent("#parte")) === "On watch: ads, trackers and email." && /Blocking on/.test(await page.textContent("main")), "Panel: cambia a inglés al elegirlo en Ajustes");
      await page.waitForTimeout(250);
      medida = await ajustar();
      comprobar(medida.alto <= 600 && medida.ancho <= 716, `Panel: en inglés también cabe (${medida.ancho} × ${medida.alto})`);
      await captura(page, "panel-ingles");
      await guardar({ idioma: "es", ajustes: { tema: "noche", fondo: true, opacidad: 0.94 } });
      await page.waitForFunction(() => document.documentElement.dataset.tema === "noche" && document.documentElement.lang === "es");
      await page.waitForTimeout(250);
      await ajustar();
      await captura(page, "panel-noche");
      await guardar({ ajustes: { tema: "dia", fondo: true, opacidad: 0.94 } });
      await page.close();
    }

    // --- Revisor de archivos ---------------------------------------------------
    {
      const page = await ctx.newPage();
      vigilar(page, "revisor");
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(base + "correo/analizar.html");
      await page.waitForFunction(() => document.querySelector("h1").textContent.length > 0);
      comprobar((await page.title()) === "Revisar un archivo · Centinela", "Revisor: título de la pestaña");
      await page.evaluate(() => document.fonts.ready);
      const mesa = () => page.evaluate(() => { const c = document.querySelector("#zona svg.centinela"); return c ? `${c.dataset.pose}/${c.dataset.nivel}` : null; });
      comprobar((await page.textContent("#estado")) === "Aquí no se abre nada: solo se mira al trasluz." && (await mesa()) === "guardia/guardia", `Revisor: el centinela espera en la mesa de luz, sin veredicto (${await mesa()})`);
      await captura(page, "revisor-vacio");

      // Los archivos de mentira para probar se fabrican en la propia página.
      comprobar((await page.$$("#ejemplos .ejemplo")).length === 3, "Revisor: ofrece tres archivos de mentira para probar");
      await page.click("#ejemplos .ejemplo");
      await page.waitForSelector(".ficha-archivo");
      const t0 = (await page.textContent("#resultado")).replace(/\s+/g, " ");
      comprobar(/Peligroso/.test(t0) && /Comprobante\.pdf\.exe/.test(t0) && /Un programa de Windows/.test(t0), "Revisor: el ejemplo del programa disfrazado se revisa como un archivo de verdad");
      comprobar((await mesa()) === "alto/peligroso", `Revisor: ante un archivo peligroso, el centinela da el alto (${await mesa()})`);
      await page.click("#ejemplos .ejemplo:nth-child(3)");
      await page.waitForFunction(() => /partituras\.zip/.test(document.querySelector("#resultado").textContent));
      comprobar(/Sin alertas/.test(await page.textContent("#resultado")) && (await page.textContent("#estado")) === "Revisión terminada: Sin alertas.", "Revisor: el ejemplo del ZIP sale sin alertas y lo dice el centinela");
      comprobar((await mesa()) === "celebra/sin-alertas", `Revisor: si no hay nada que avisar, lo celebra (${await mesa()})`);

      // Un programa de Windows disfrazado de PDF.
      const pe = Buffer.alloc(1024); pe.write("MZ", 0, "latin1"); pe.writeUInt32LE(0x80, 0x3c); pe.write("PE\0\0", 0x80, "latin1"); pe.writeUInt16LE(0x14c, 0x84);
      pe.write("!This program cannot be run in DOS mode.", 0x4e, "latin1");
      await page.setInputFiles("#archivo", { name: "Comprobante.pdf.exe", mimeType: "application/octet-stream", buffer: pe });
      await page.waitForSelector(".ficha-archivo");
      const t1 = (await page.textContent("#resultado")).replace(/\s+/g, " ");
      comprobar(/Peligroso/.test(t1) && /Un programa de Windows/.test(t1), "Revisor: el programa disfrazado sale como peligroso, con lo que es de verdad");
      const huella = crypto.createHash("sha256").update(pe).digest("hex");
      comprobar(t1.includes(huella), "Revisor: la huella SHA-256 coincide con la calculada fuera");
      comprobar(await page.evaluate(() => document.activeElement.classList.contains("ficha-archivo")), "Revisor: el foco pasa al resultado");
      await page.waitForTimeout(1300);
      await captura(page, "revisor-peligroso", { fullPage: true });

      // Una página web adjunta que pide la contraseña, soltada sobre la página.
      const html = "<html><body><h1>Inicia sesión</h1><form action='http" + "://203.0.113.9/guardar' method='post'><input name='usuario'><input type='password' name='clave'><button>Entrar</button></form></body></html>";
      const enElAire = await page.evaluate((contenido) => {
        const dt = new DataTransfer();
        dt.items.add(new File([contenido], "Factura.html", { type: "text/html" }));
        document.dispatchEvent(new DragEvent("dragenter", { dataTransfer: dt, bubbles: true, cancelable: true }));
        const visto = { dicho: document.querySelector("#estado").textContent, pose: document.querySelector("#zona svg.centinela").dataset.pose, mesa: document.querySelector("#zona").classList.contains("encima") };
        document.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
        return visto;
      }, html);
      comprobar(enElAire.mesa && enElAire.pose === "atento" && enElAire.dicho === "Suéltalo sobre la mesa de luz.", `Revisor: con un archivo en el aire, el centinela se asoma y pide que lo sueltes («${enElAire.dicho}»)`);
      await page.waitForFunction(() => /Factura\.html/.test(document.querySelector("#resultado").textContent));
      const t2 = (await page.textContent("#resultado")).replace(/\s+/g, " ");
      comprobar(/Peligroso|Sospechoso/.test(t2) && /contraseña/i.test(t2), "Revisor: al soltar una página web que pide la contraseña, lo dice");
      comprobar(await page.evaluate(() => !!document.querySelector("details.texto pre")) && !(await page.evaluate(() => !!document.querySelector("#resultado a[href]"))), "Revisor: enseña el archivo como texto y sin enlaces en los que hacer clic");
      comprobar(page.url() === base + "correo/analizar.html", "Revisor: soltar un archivo no cambia de página");
      await page.waitForTimeout(1300);
      await captura(page, "revisor-html", { fullPage: true });

      // Un ZIP limpio y un archivo de texto corriente.
      const crc = (b) => zlib.crc32 ? zlib.crc32(b) : 0;
      const zip = (() => {
        const nombre = Buffer.from("notas/ensayo.txt"), datos = Buffer.from("Ensayo el jueves a las siete.\n");
        const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt32LE(crc(datos), 14); local.writeUInt32LE(datos.length, 18); local.writeUInt32LE(datos.length, 22); local.writeUInt16LE(nombre.length, 26);
        const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt32LE(crc(datos), 16); central.writeUInt32LE(datos.length, 20); central.writeUInt32LE(datos.length, 24); central.writeUInt16LE(nombre.length, 28);
        const fin = Buffer.alloc(22); fin.writeUInt32LE(0x06054b50, 0); fin.writeUInt16LE(1, 8); fin.writeUInt16LE(1, 10); fin.writeUInt32LE(46 + nombre.length, 12); fin.writeUInt32LE(30 + nombre.length + datos.length, 16);
        return Buffer.concat([local, nombre, datos, central, nombre, fin]);
      })();
      await page.setInputFiles("#archivo", { name: "partituras.zip", mimeType: "application/zip", buffer: zip });
      await page.waitForFunction(() => /partituras\.zip/.test(document.querySelector("#resultado").textContent));
      const t3 = (await page.textContent("#resultado")).replace(/\s+/g, " ");
      comprobar(/Sin alertas/.test(t3) && /notas\/ensayo\.txt/.test(t3) && /Un archivo ZIP/.test(t3), "Revisor: un ZIP corriente sale sin alertas y enseña lo que lleva dentro");
      await captura(page, "revisor-limpio", { fullPage: true });
      await recorrer(page, "Revisor");

      // Ajustes: idioma, tema, fondo y opacidad.
      await page.click("#ajustes");
      await page.waitForSelector("dialog[open]");
      await captura(page, "revisor-ajustes");
      await page.selectOption("#aj-idioma", "en");
      await page.waitForFunction(() => document.documentElement.lang === "en");
      comprobar(/Check a file/.test(await page.textContent("h1")) && /No alerts/.test(await page.textContent("#resultado")), "Revisor: el resultado se reescribe en inglés");
      comprobar(/^Check finished: No alerts\.$/.test(await page.textContent("#estado")) && /scores\.zip/.test(await page.textContent("#ejemplos")), `Revisor: la línea de estado y los ejemplos también cambian de idioma («${await page.textContent("#estado")}»)`);
      comprobar(await page.evaluate(() => document.querySelector("dialog[open] h2").textContent === "Settings"), "Revisor: el diálogo de ajustes sigue abierto y en inglés");
      await page.selectOption("#aj-tema", "noche");
      const vida = () => page.evaluate(() => getComputedStyle(document.querySelector("#zona svg.centinela .respira")).animationName);
      const antesDeApagar = await vida();
      await page.click("#aj-fondo");
      await page.fill("#aj-opacidad", "70");
      await page.waitForTimeout(250);
      const aj = await page.evaluate(() => ({ tema: document.documentElement.dataset.tema, fondo: document.documentElement.dataset.fondo, op: document.documentElement.style.getPropertyValue("--opacidad") }));
      comprobar(aj.tema === "noche" && aj.fondo === "no" && aj.op === "0.7", `Revisor: tema, fondo y opacidad se aplican al momento (${JSON.stringify(aj)})`);
      comprobar(antesDeApagar === "c-respira" && (await vida()) === "none", `Revisor: al apagar «Fondo y centinela animados», el centinela se queda quieto (${antesDeApagar} → ${await vida()})`);
      const guardado = await sw.evaluate(() => chrome.storage.local.get(["idioma", "ajustes"]));
      comprobar(guardado.idioma === "en" && guardado.ajustes.tema === "noche" && guardado.ajustes.fondo === false && guardado.ajustes.opacidad === 0.7, "Revisor: los ajustes se guardan en el navegador");
      await page.keyboard.press("Escape");
      await captura(page, "revisor-noche-ingles", { fullPage: true });
      await guardar({ idioma: "es", ajustes: { tema: "noche", fondo: true, opacidad: 0.94 } });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(300);
      const desborde = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      comprobar(desborde <= 0, `Revisor: en un celular nada se sale de la pantalla (${desborde}px)`);
      await captura(page, "revisor-celular-noche", { fullPage: true });
      await guardar({ ajustes: { tema: "dia", fondo: true, opacidad: 0.94 } });
      await page.waitForTimeout(300);
      await captura(page, "revisor-celular-dia", { fullPage: true });
      await page.close();
    }

    // --- Práctica: Ronda de guardia ---------------------------------------------
    {
      const page = await ctx.newPage();
      vigilar(page, "ronda");
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(base + "correo/demo.html");
      await page.waitForSelector(".carta");
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(900);
      comprobar((await page.$("centinela-ficha")) === null && (await page.$$("a[data-centinela-riesgo]")).length === 0, "Ronda: antes de responder, el aviso no da pistas");
      comprobar((await page.$$("#lista .sobre")).length === 9, "Ronda: nueve correos en el casillero");
      const guardia = () => page.evaluate(() => { const c = document.querySelector("#lector svg.centinela"); return c ? `${c.dataset.pose}/${c.dataset.nivel}` : null; });
      comprobar((await guardia()) === "guardia/guardia" && (await page.textContent("#pregunta")) === "¿Qué haces con este correo?", `Ronda: el centinela hace la pregunta sin enseñar el veredicto (${await guardia()})`);
      await captura(page, "ronda-pregunta");
      await recorrer(page, "Ronda");
      await page.evaluate(() => { document.activeElement?.blur(); scrollTo(0, 0); });
      const pestanas = ctx.pages().length;
      await page.click(".carta .a3s a");
      await page.waitForSelector(".aviso-breve:not([hidden])");
      comprobar(ctx.pages().length === pestanas && page.url().endsWith("demo.html"), "Ronda: un enlace de práctica no se abre");

      await page.click(".decision .boton.alto");
      await page.waitForSelector("centinela-ficha");
      await page.waitForTimeout(500);
      comprobar(/¡Bien visto!/.test(await page.textContent("#fallo")), "Ronda: acertar da «¡Bien visto!» con la clave");
      comprobar((await guardia()) === "celebra/peligroso", `Ronda: al acertar, el centinela lo celebra y enseña el veredicto (${await guardia()})`);
      comprobar(await page.evaluate(() => document.activeElement.id === "fallo"), "Ronda: el foco pasa al resultado de tu respuesta");
      const ficha = await sombra(page, "centinela-ficha");
      comprobar(/Peligroso/.test(ficha) && /paypa1-seguridad\.example/.test(ficha), "Ronda: después aparece el aviso real de Centinela con su veredicto");
      await page.waitForSelector(".aviso-breve", { state: "hidden" });
      await captura(page, "ronda-respuesta", { fullPage: true });
      await page.click(".carta .a3s a");
      await page.waitForSelector("centinela-alto", { state: "attached" });
      await page.waitForTimeout(1300);
      await captura(page, "ronda-alto");
      await pulsarEnSombra(page, "centinela-alto", "Más opciones");
      await pulsarEnSombra(page, "centinela-alto", "Abrir de todos modos");
      await page.waitForTimeout(300);
      comprobar(ctx.pages().length === pestanas && (await page.$("centinela-alto")) === null, "Ronda: ni siquiera «Abrir de todos modos» abre el enlace en la práctica");

      // El resto de la ronda, con las respuestas correctas.
      const respuestas = ["pasar", "alto", "pasar", "alto", "pasar", "alto", "pasar", "alto"];
      for (let i = 0; i < respuestas.length; i++) {
        await page.click("#fallo .boton");
        await page.waitForSelector(".decision");
        if (i === 5) await captura(page, "ronda-hilo-pregunta", { fullPage: true });
        await page.click(respuestas[i] === "alto" ? ".decision .boton.alto" : ".decision .boton:not(.alto)");
        await page.waitForSelector("#fallo");
        await page.waitForSelector("centinela-ficha");
        await page.waitForTimeout(350);
        if (i === 0) comprobar(/Sin señales de engaño/.test(await sombra(page, "centinela-ficha")), "Ronda: en el correo de fiar el aviso lo confirma con una línea");
        if (i === 5) {
          const fichas = await page.evaluate(() => [...document.querySelectorAll("centinela-ficha")].map((h) => chrome.dom.openOrClosedShadowRoot(h).textContent.replace(/\s+/g, " ")));
          comprobar(fichas.length === 2 && /Sin señales/.test(fichas[0]) && /imita a alguien que conoces/.test(fichas[1]), "Ronda: en la conversación, solo el mensaje del dominio parecido queda señalado");
          await captura(page, "ronda-hilo", { fullPage: true });
        }
      }
      comprobar((await page.textContent("#marcador")) === "Aciertos: 9 de 9", "Ronda: el marcador cuenta los aciertos");
      await page.click("#fallo .boton");
      await page.waitForSelector(".fin");
      comprobar(/Guardia impecable/.test(await page.textContent(".fin")) && /9 de 9/.test(await page.textContent(".fin")), "Ronda: al terminar sin fallos, «Guardia impecable»");
      await page.waitForTimeout(100);
      comprobar((await guardia()) === "celebra/sin-alertas" && (await page.$$("svg.centinela")).length === 1, `Ronda: el mismo centinela da el parte y celebra la guardia impecable (${await guardia()})`);
      const parte = (await page.textContent(".parte")).replace(/\s+/g, " ");
      comprobar(/alto ?5 de 5/.test(parte) && /colaron ?0 de 5/.test(parte) && /detuviste ?0 de 3/.test(parte) && (await page.$(".repaso")) === null, `Ronda: el parte de guardia desglosa la ronda (${parte})`);
      await page.waitForTimeout(500);
      await captura(page, "ronda-fin", { fullPage: true });

      // Otra ronda fallando a propósito, en inglés y de noche.
      await page.click(".fin .boton");
      await page.waitForSelector(".decision");
      await guardar({ idioma: "en", ajustes: { tema: "noche", fondo: true, opacidad: 0.94 } });
      await page.waitForFunction(() => document.documentElement.lang === "en" && document.documentElement.dataset.tema === "noche");
      comprobar(/Night watch/.test(await page.textContent("h1")) && /Your account has been limited/.test(await page.textContent(".carta")), "Ronda: la página y los correos cambian a inglés");
      await page.click(".decision .boton:not(.alto)");
      await page.waitForSelector("centinela-ficha");
      await page.waitForTimeout(500);
      comprobar(/slipped past you/.test(await page.textContent("#fallo")) && /Dangerous/.test(await sombra(page, "centinela-ficha")), "Ronda: fallar lo dice, y el aviso sale en inglés");
      comprobar((await guardia()) === "pena/peligroso", `Ronda: si un engaño se cuela, el centinela lo lamenta (${await guardia()})`);
      comprobar(await page.evaluate(() => chrome.dom.openOrClosedShadowRoot(document.querySelector("centinela-ficha")).querySelector(".ficha").classList.contains("noche")), "Ronda: de noche, el aviso usa su variante oscura");
      await captura(page, "ronda-noche-ingles", { fullPage: true });
      // Se termina la ronda con ese fallo y otro más (detener un correo bueno).
      const resto = ["alto", "alto", "pasar", "alto", "pasar", "alto", "pasar", "alto"];
      for (const r of resto) {
        await page.click("#fallo .boton");
        await page.waitForSelector(".decision");
        await page.click(r === "alto" ? ".decision .boton.alto" : ".decision .boton:not(.alto)");
        await page.waitForSelector("#fallo");
      }
      await page.click("#fallo .boton");
      await page.waitForSelector(".fin");
      const parte2 = (await page.textContent(".fin")).replace(/\s+/g, " ");
      comprobar(/Good watch/.test(parte2) && /7 of 9/.test(parte2) && /halted ?4 of 5/.test(parte2) && /slipped past ?1 of 5/.test(parte2) && /Good emails you halted ?1 of 3/.test(parte2), `Ronda: con dos fallos, el parte los separa en colados y detenidos (${parte2.slice(0, 200)})`);
      comprobar((await page.$$(".repaso li")).length === 2, "Ronda: los dos correos fallados quedan en «Para repasar»");
      await page.waitForTimeout(500);
      await captura(page, "ronda-parte-noche", { fullPage: true });
      await recorrer(page, "Parte de guardia");
      await page.click(".repaso .enlace");
      await page.waitForSelector("#fallo");
      comprobar(/Email 1 of 9/.test(await page.textContent(".carta")) && await page.evaluate(() => document.activeElement.id === "asunto"), "Ronda: desde el parte se vuelve al correo fallado");
      await page.waitForSelector("centinela-ficha");
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(400);
      const desborde = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      comprobar(desborde <= 0, `Ronda: en un celular nada se sale de la pantalla (${desborde}px)`);
      await captura(page, "ronda-celular-noche", { fullPage: true });
      await guardar({ idioma: "es", ajustes: { tema: "dia", fondo: true, opacidad: 0.94 } });
      await page.waitForFunction(() => document.documentElement.lang === "es" && document.documentElement.dataset.tema === "dia");
      await page.click("#fallo .boton");
      await page.waitForSelector(".fin");
      await page.waitForTimeout(500);
      const desborde2 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      comprobar(desborde2 <= 0 && /Buena guardia/.test(await page.textContent(".fin")), `Ronda: el parte cabe en un celular y vuelve al español (${desborde2}px)`);
      await captura(page, "ronda-celular-parte", { fullPage: true });
      await page.click(".fin .boton");
      await page.waitForSelector(".decision");
      await page.waitForTimeout(300);
      await captura(page, "ronda-celular-dia", { fullPage: true });
      await page.close();
    }

    // --- El aviso del correo abre el revisor a través del fondo ---------------------
    {
      const page = await ctx.newPage();
      vigilar(page, "gmail-revisor");
      await page.setViewportSize({ width: 1280, height: 860 });
      await page.goto("https://mail.google.com/mail/u/0/gmail.html");
      const mundo = await mundoAislado(ctx, page);
      await page.waitForSelector("centinela-ficha");
      await page.waitForTimeout(400);
      await enAviso(mundo, 'pulsar("centinela-ficha", "Ver los");');
      await page.waitForTimeout(250);
      const [nueva] = await Promise.all([ctx.waitForEvent("page"), enAviso(mundo, 'pulsar("centinela-ficha", "Abrir el revisor de archivos");')]);
      await nueva.waitForLoadState();
      comprobar(nueva.url() === base + "correo/analizar.html", "Gmail: «Abrir el revisor de archivos» abre la página del revisor");
      await nueva.close();
      await page.close();
    }

    // --- Panel con un sitio delante: la pausa y el descanso -------------------------
    {
      // El panel mira la pestaña que tienes delante. Aquí es el Gmail simulado,
      // el único sitio cuya dirección puede ver esta copia de prueba. El panel
      // queda detrás, así que se maneja sin traerlo al frente.
      await guardar({ idioma: "es", ajustes: { tema: "dia", fondo: true, opacidad: 0.94 }, correoConfiables: ["a@uno.example", "b@dos.example"] });
      const sitio = await ctx.newPage();
      await sitio.goto("https://mail.google.com/mail/u/0/gmail.html");
      const page = await ctx.newPage();
      vigilar(page, "panel-sitio");
      await page.setViewportSize({ width: 716, height: 600 });
      await page.goto(base + "panel.html");
      await sitio.bringToFront();
      await page.reload();
      const cuando = (fn, arg) => page.waitForFunction(fn, arg, { polling: 100 });
      const dice = (texto) => cuando((t) => document.querySelector("#parte").textContent === t, texto);
      const pulsar = (id) => page.evaluate((i) => document.getElementById(i).click(), id);
      const medir = () => page.evaluate(async () => {
        await document.fonts.ready;
        const c = document.querySelector(".marca svg.centinela");
        return { alto: Math.ceil(document.body.getBoundingClientRect().height), nota: Math.round(document.querySelector("#parte").getBoundingClientRect().height), puesto: `${c.dataset.pose}/${c.dataset.nivel}` };
      });
      const retratar = async (nombre, alto) => {
        await page.setViewportSize({ width: 716, height: Math.max(200, Math.min(600, alto)) });
        await captura(page, nombre);
        await page.setViewportSize({ width: 716, height: 600 });
      };
      await cuando(() => document.querySelector("#sitio").textContent === "mail.google.com");
      await dice("De guardia: anuncios, rastreadores y correo.");
      comprobar(!(await page.isDisabled("#pausa")) && !(await page.isChecked("#pausa")), "Panel con un sitio delante: lo nombra y deja pausarlo");
      await pulsar("pausa");
      await dice("En pausa en este sitio: pasan anuncios y rastreadores.");
      let m = await medir();
      comprobar(m.puesto === "atento/precaucion", `Panel en pausa: el centinela lo dice y se queda atento, con la luz ámbar (${m.puesto})`);
      // El caso más alto de todos: un sitio delante, la pausa y la pregunta de vaciar.
      await pulsar("vaciar");
      await cuando(() => !!document.querySelector("#vaciar-si"));
      m = await medir();
      comprobar(m.nota < 44 && m.alto <= 600, `Panel en pausa: el parte va en un renglón y, con la pregunta de vaciar a la vista, la ventana sigue cabiendo (${m.alto})`);
      await retratar("panel-pausa", m.alto);
      await guardar({ idioma: "en" });
      await dice("Paused on this site: ads and trackers get through.");
      m = await medir();
      comprobar(m.nota < 44 && m.alto <= 600, `Panel en pausa: en inglés también cabe (${m.alto})`);
      await guardar({ idioma: "es" });
      await dice("En pausa en este sitio: pasan anuncios y rastreadores.");
      // Cancelar y quitar la pausa seguidos, sin esperar entre un clic y otro:
      // el segundo no se puede perder aunque el panel aún esté repintando.
      await pulsar("vaciar-no");
      await pulsar("pausa");
      await dice("De guardia: anuncios, rastreadores y correo.");
      await cuando(() => !!document.querySelector("#vaciar"));
      comprobar(!(await page.isChecked("#pausa")) && (await medir()).puesto === "guardia/sin-alertas", "Panel: al quitar la pausa, el centinela vuelve a su guardia");
      // Con todo apagado, el centinela se duerme.
      await pulsar("global");
      await dice("De guardia: solo el correo.");
      await pulsar("correo");
      await dice("Guardia en descanso. Enciende algo para volver al puesto.");
      m = await medir();
      comprobar(m.puesto === "dormido/apagado" && m.nota < 44 && m.alto <= 600, `Panel con todo apagado: el centinela se duerme y la ventana no crece (${m.puesto}, ${m.alto})`);
      await retratar("panel-dormido", m.alto);
      // Todo vuelve a quedar encendido, como estaba.
      await page.evaluate(async () => {
        const comun = await import("./comun.js");
        await comun.activarBloqueo(true);
        await chrome.storage.local.set({ correo: true });
        await comun.sincronizar();
      });
      await page.close();
      await sitio.close();
    }
    comprobar(fuera.length === 0, `ninguna página de la extensión pidió nada a Internet (${fuera.slice(0, 3).join(", ")})`);

    const serios = avisos.filter((a) => !/\[debug\]/.test(a));
    comprobar(serios.length === 0, `sin errores ni avisos en la consola (${serios.length})`);
    for (const a of avisos) console.log("   consola:", a);
  } finally {
    await ctx.close();
    fs.rmSync(ext, { recursive: true, force: true });
    fs.rmSync(perfil, { recursive: true, force: true });
  }
  console.log(`\nCapturas en ${SALIDA}`);
  if (fallos.length) { console.log(`\n${fallos.length} comprobaciones fallaron.`); process.exitCode = 1; }
  else console.log("\nTodo en orden.");
}

module.exports = { enAviso };
if (require.main === module) main().catch((e) => { console.error(e); process.exitCode = 1; });
