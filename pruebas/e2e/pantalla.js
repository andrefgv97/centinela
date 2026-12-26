// Un navegador en una pantalla virtual (Xvfb), con un ratón y un teclado del
// sistema (raton.py) para contestar a las preguntas de Chrome, que salen fuera
// de las páginas. Lo usan permisos.js, actualizar.js y nativo.js.
"use strict";
const { execFileSync, spawn, spawnSync } = require("node:child_process");
const path = require("node:path");
const { copiaDePrueba, servidor, abrirNavegador, cargarDescomprimida, PULSAR_ICONO, pulsarIcono } = require("./ayuda.js");

const RATON = path.join(__dirname, "raton.py");
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const hay = (orden, ...args) => spawnSync(orden, args, { stdio: "ignore" }).status === 0;

// Sin lo necesario no se prueba nada, y se dice.
function exigirPantalla() {
  if (hay("sh", "-c", "command -v Xvfb") && hay("python3", "-c", "import ctypes; ctypes.CDLL('libXtst.so.6'); ctypes.CDLL('libX11.so.6')")) return;
  console.log("SIN PROBAR: la pregunta de permiso necesita Linux con Xvfb, Python 3 y libXtst.");
  process.exit(0);
}

// Una pantalla virtual con su navegador, su extensión recién instalada y su web.
// Con `carpeta`, la extensión no viene puesta: se carga desde ahí como lo haría
// una persona, y `cargar` permite poner otra versión encima.
async function puesto(nombre, { capturas, carpeta, perfil } = {}) {
  const xvfb = spawn("Xvfb", ["-displayfd", "3", "-screen", "0", "1600x1200x24", "-nolisten", "tcp"], { stdio: ["ignore", "ignore", "ignore", "pipe"] });
  const DISPLAY = ":" + String(await new Promise((r) => xvfb.stdio[3].once("data", r))).trim();
  const web = await servidor((url) => `<!doctype html><html lang="es"><title>${url.hostname}</title><h1>${url.hostname}</h1><div class="promocion" style="width:300px;height:200px">Suscríbete</div><p>Una noticia</p>`);
  let { ctx, fondo, base } = await abrirNavegador(carpeta ? null : copiaDePrueba(), web.puerto, {
    perfil, headless: false, viewport: null, env: { ...process.env, DISPLAY }, args: [PULSAR_ICONO, "--window-size=1300,900", "--window-position=0,0"],
  });
  if (carpeta) ({ fondo, base } = await cargarDescomprimida(ctx, carpeta));
  await espera(900);
  await fondo.evaluate(() => chrome.storage.local.set({ idioma: "es" }));
  const page = await ctx.newPage();
  await page.goto("http://blog.com/");
  let foto = 0;
  const manos = (...ordenes) => execFileSync("python3", [RATON, ...ordenes], { env: { ...process.env, DISPLAY } });
  const centro = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return [Math.round(screenX + r.left + r.width / 2), Math.round(screenY + (outerHeight - innerHeight) + r.top + r.height / 2)]; };
  const p = {
    page, base, ctx, web,
    // Pulsa el icono y, en su ventana, lo que se diga. Devuelve la ventana.
    async pulsar(selector) {
      const ventana = await pulsarIcono(ctx, base, page);
      await espera(700);
      manos("clic:" + (await ventana.evaluar(centro, selector)).join());
      await espera(1100);   // Chrome no atiende a la pregunta en su primer medio segundo
      if (capturas) execFileSync("import", ["-window", "root", path.join(capturas, `permiso-${nombre}-${++foto}.png`)], { env: { ...process.env, DISPLAY } });
      return ventana;
    },
    async pulsarEn(pagina, selector) {
      await pagina.bringToFront();
      await pagina.evaluate((s) => document.querySelector(s).scrollIntoView({ block: "center", behavior: "instant" }), selector);
      await espera(200);
      manos("clic:" + (await pagina.evaluate(centro, selector)).join());
      await espera(1100);
    },
    // El foco está en «Denegar»; «Permitir» es el siguiente.
    async permitir() { manos("Tab", "Return"); await espera(1000); },
    async denegar() { manos("Return"); await espera(700); },
    async cargar(otra) {
      ({ fondo, base: p.base } = await cargarDescomprimida(ctx, otra));
      await espera(900);
    },
    fondo: () => fondo,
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

module.exports = { exigirPantalla, puesto, espera };
