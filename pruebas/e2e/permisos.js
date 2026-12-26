// Los permisos, contestando a la pregunta de Chrome de verdad.
//
// Chrome la enseña fuera de las páginas y no deja que un programa la conteste.
// Por eso aquí el navegador se abre en una pantalla virtual (Xvfb) y se maneja
// con un ratón y un teclado del sistema (raton.py). Importa probarlo así: al
// salir la pregunta, la ventana del icono puede cerrarse, y lo que habías pedido
// tiene que quedar encendido igual.
//
// Hace falta Linux con Xvfb, Python 3 y libXtst; si no están, no se prueba nada
// y se dice.
//
//   node pruebas/e2e/permisos.js [carpeta para las capturas]
"use strict";
const { execFileSync, spawn, spawnSync } = require("node:child_process");
const path = require("node:path");
const { marcador, copiaDePrueba, servidor, abrirNavegador, PULSAR_ICONO, pulsarIcono } = require("./ayuda.js");

const RATON = path.join(__dirname, "raton.py");
const CAPTURAS = process.argv[2];
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const hay = (orden, ...args) => spawnSync(orden, args, { stdio: "ignore" }).status === 0;
if (!hay("sh", "-c", "command -v Xvfb") || !hay("python3", "-c", "import ctypes; ctypes.CDLL('libXtst.so.6'); ctypes.CDLL('libX11.so.6')")) {
  console.log("SIN PROBAR: la pregunta de permiso necesita Linux con Xvfb, Python 3 y libXtst.");
  process.exit(0);
}

const YOUTUBE = ["*://*.youtube-nocookie.com/*", "*://*.youtube.com/*", "*://*.youtubekids.com/*"];
const { comprobar, cerrar } = marcador();

// Una pantalla virtual con su navegador, su extensión recién instalada y su web.
async function puesto(nombre) {
  const xvfb = spawn("Xvfb", ["-displayfd", "3", "-screen", "0", "1600x1200x24", "-nolisten", "tcp"], { stdio: ["ignore", "ignore", "ignore", "pipe"] });
  const DISPLAY = ":" + String(await new Promise((r) => xvfb.stdio[3].once("data", r))).trim();
  const web = await servidor((url) => `<!doctype html><html lang="es"><title>${url.hostname}</title><h1>${url.hostname}</h1><div class="promocion" style="width:300px;height:200px">Suscríbete</div><p>Una noticia</p>`);
  const { ctx, fondo, base } = await abrirNavegador(copiaDePrueba(), web.puerto, {
    headless: false, viewport: null, env: { ...process.env, DISPLAY }, args: [PULSAR_ICONO, "--window-size=1300,900", "--window-position=0,0"],
  });
  await espera(900);
  await fondo.evaluate(() => chrome.storage.local.set({ idioma: "es" }));
  const page = await ctx.newPage();
  await page.goto("http://blog.com/");
  let foto = 0;
  const manos = (...ordenes) => execFileSync("python3", [RATON, ...ordenes], { env: { ...process.env, DISPLAY } });
  const centro = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return [Math.round(screenX + r.left + r.width / 2), Math.round(screenY + (outerHeight - innerHeight) + r.top + r.height / 2)]; };
  const p = {
    page, base, ctx,
    // Pulsa el icono y, en su ventana, lo que se diga. Devuelve la ventana.
    async pulsar(selector) {
      const ventana = await pulsarIcono(ctx, base, page);
      await espera(700);
      manos("clic:" + (await ventana.evaluar(centro, selector)).join());
      await espera(1100);   // Chrome no atiende a la pregunta en su primer medio segundo
      if (CAPTURAS) execFileSync("import", ["-window", "root", path.join(CAPTURAS, `permiso-${nombre}-${++foto}.png`)], { env: { ...process.env, DISPLAY } });
      return ventana;
    },
    async pulsarEn(pagina, selector) {
      await pagina.bringToFront();
      manos("clic:" + (await pagina.evaluate(centro, selector)).join());
      await espera(1100);
    },
    // El foco está en «Denegar»; «Permitir» es el siguiente.
    async permitir() { manos("Tab", "Return"); await espera(1000); },
    async denegar() { manos("Return"); await espera(700); },
    async teclas(...t) { manos(...t); await espera(500); },
    estado: () => fondo.evaluate(async () => {
      const guardado = await chrome.storage.local.get();
      return {
        encendido: ["ocultar", "cookies", "enlaces", "youtube", "correo"].filter((m) => guardado[m] === true).join(),
        ocultos: guardado.ocultos || {},
        origenes: (await chrome.permissions.getAll()).origins.sort(),
        scripts: (await chrome.scripting.getRegisteredContentScripts()).map((s) => s.id).sort().join(),
        reglas: await chrome.declarativeNetRequest.getEnabledRulesets(),
      };
    }),
    async cerrar() { await ctx.close(); await web.cerrar(); xvfb.kill(); },
  };
  return p;
}
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const CASOS = {
  async "decir que sí"(p) {
    let v = await p.pulsar("#youtube");
    console.log(`       (al salir la pregunta, la ventana del icono ${await v.abierta() ? "sigue abierta" : "se cierra"})`);
    await p.permitir();
    let e = await p.estado();
    comprobar(e.encendido === "youtube" && e.scripts === "youtube" && e.reglas.includes("youtube"), "YouTube queda encendido a la primera, aunque la ventana del icono se cierre");
    comprobar(igual(e.origenes, YOUTUBE), "con permiso para YouTube y para nada más");
    v = await p.pulsar("#correo");
    await p.permitir();
    e = await p.estado();
    comprobar(e.encendido === "youtube,correo" && e.scripts === "correo,youtube", "Correo seguro también queda encendido a la primera");
    comprobar(e.origenes.length === 8 && !e.origenes.includes("<all_urls>"), "con permiso solo para Gmail y Outlook, además de YouTube");
    v = await p.pulsar("#correo");
    e = await p.estado();
    comprobar(e.encendido === "youtube" && igual(e.origenes, YOUTUBE), "al apagarlo, devuelve su permiso");
    await v.cerrar();
  },
  async "decir que no"(p) {
    await p.pulsar("#youtube");
    await p.denegar();
    let e = await p.estado();
    comprobar(e.encendido === "" && e.origenes.length === 0 && e.scripts === "", "si dices que no, todo queda como estaba");
    const v = await pulsarIcono(p.ctx, p.base, p.page);
    await espera(500);
    comprobar(await v.evaluar(() => !document.querySelector("#youtube").checked), "y el interruptor sigue apagado");
    await v.cerrar();
    await p.pulsar("#elegir");
    await p.permitir();
    e = await p.estado();
    comprobar(e.encendido === "", "lo que rechazaste no se enciende con el siguiente permiso que des");
  },
  async "todas las webs y vuelta"(p) {
    await p.pulsar("#ocultar");
    await p.permitir();
    let e = await p.estado();
    comprobar(e.encendido === "ocultar" && igual(e.origenes, ["<all_urls>"]) && e.scripts.includes("ocultar-genericos"), "ocultar anuncios queda encendido, con permiso para todas las webs");
    let v = await p.pulsar("#youtube");
    comprobar(await v.abierta() && (await p.estado()).encendido === "ocultar,youtube", "YouTube ya no pregunta: ese permiso lo incluye");
    await v.cerrar();
    v = await p.pulsar("#ocultar");
    e = await p.estado();
    comprobar(await v.abierta() && e.encendido === "youtube" && e.scripts === "youtube", "al apagar la ocultación, YouTube sigue encendido, sin preguntar otra vez");
    comprobar(igual(e.origenes, YOUTUBE), "y el permiso para todas las webs se devuelve: queda solo el de YouTube");
    await v.cerrar();
  },
  async "elegir algo de la página"(p) {
    const abierto = () => p.page.evaluate(() => !!document.querySelector("centinela-elegir"));
    const SITIO = ["*://*.blog.com/*", "*://blog.com/*"];
    await p.pulsar("#elegir");
    await p.permitir();
    comprobar(await abierto(), "«Ocultar algo de esta página» pide permiso solo para ese sitio y abre el selector");
    comprobar(igual((await p.estado()).origenes, SITIO), "el permiso es del sitio y de nada más");
    // En una pantalla sin gestor de ventanas, el teclado no vuelve solo al
    // navegador cuando se va la pregunta: se toca antes la ficha del selector.
    await p.teclas("clic:" + (await p.page.evaluate(() => [screenX + 40, screenY + outerHeight - 40])).join(), "Escape");
    comprobar(!(await abierto()) && (await p.estado()).origenes.length === 0, "si lo dejas sin ocultar nada, el permiso se devuelve");
    await p.pulsar("#elegir");
    comprobar(await abierto(), "la segunda vez Chrome ya no pregunta");
    await p.page.mouse.click(100, 200);
    await p.page.waitForTimeout(300);
    await p.teclas("Return");
    let e = await p.estado();
    comprobar(igual(e.ocultos, { "blog.com": [".promocion"] }) && igual(e.origenes, SITIO) && e.scripts === "propios", "lo ocultado se guarda y conserva el permiso de su sitio");
    await p.page.reload();
    await p.page.waitForTimeout(400);
    comprobar(await p.page.evaluate(() => !document.querySelector(".promocion").checkVisibility()), "y al volver a la página sigue oculto");
    const v = await p.pulsar("#mostrar");
    e = await p.estado();
    comprobar(igual(e.ocultos, {}) && e.origenes.length === 0 && e.scripts === "", "«Volver a mostrar» lo olvida y devuelve el permiso");
    await v.cerrar();
  },
  async "desde el puesto de mando"(p) {
    const mando = p.ctx.pages().find((x) => x.url() === p.base + "opciones.html#bienvenida");
    await mando.evaluate(() => document.querySelector("#cookies").scrollIntoView({ block: "center" }));
    await p.pulsarEn(mando, "#cookies");
    await p.permitir();
    const e = await p.estado();
    comprobar(e.encendido === "cookies" && e.reglas.includes("cookies") && e.scripts.includes("cookies-genericos"), "los avisos de cookies se encienden también desde el puesto de mando");
    comprobar(await mando.evaluate(() => document.querySelector("#cookies").checked && !document.querySelector("#ocultar").checked), "y los interruptores lo cuentan bien");
  },
};

(async () => {
  // Cada caso tiene su pantalla y su navegador: van a la vez.
  await Promise.all(Object.entries(CASOS).map(async ([nombre, caso], i) => {
    const p = await puesto(i + 1);
    try { await caso(p); } catch (e) { comprobar(false, `${nombre}: ${e.message.split("\n")[0]}`); } finally { await p.cerrar(); }
  }));
  cerrar();
})().catch((e) => { console.error(e); process.exit(1); });
