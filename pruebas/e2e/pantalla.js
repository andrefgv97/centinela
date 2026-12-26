// Un navegador en una pantalla virtual (Xvfb), con un ratón y un teclado del
// sistema (raton.py) para contestar a las preguntas de Chrome, que salen fuera
// de las páginas. Lo usan permisos.js, actualizar.js y nativo.js.
"use strict";
const { execFile, spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { promisify } = require("node:util");
const { espera, hasta, copiaDePrueba, servidor, abrirNavegador, cargarDescomprimida, PULSAR_ICONO, pulsarIcono } = require("./ayuda.js");

const RATON = path.join(__dirname, "raton.py");
const ejecutar = promisify(execFile);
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
  const enPantalla = { env: { ...process.env, DISPLAY } };
  perfil ||= fs.mkdtempSync(path.join(os.tmpdir(), "centinela-perfil-"));
  const abrir = (ext) => abrirNavegador(ext, web.puerto, { perfil, headless: false, viewport: null, ...enPantalla, args: [PULSAR_ICONO, "--window-size=1300,900", "--window-position=0,0"] });
  let { ctx, fondo, base } = await abrir(carpeta ? null : copiaDePrueba());
  if (carpeta) ({ fondo, base } = await cargarDescomprimida(ctx, carpeta));
  await espera(900);
  await fondo.evaluate(() => chrome.storage.local.set({ idioma: "es" }));
  const page = await ctx.newPage();
  await page.goto("http://blog.com/");
  let foto = 0;
  const manos = (...ordenes) => ejecutar("python3", [RATON, ...ordenes], enPantalla);
  const centro = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return [Math.round(screenX + r.left + r.width / 2), Math.round(screenY + (outerHeight - innerHeight) + r.top + r.height / 2)]; };
  // Hace clic en un punto de la pantalla cuando ya no se mueve de sitio.
  async function apuntar(donde) {
    let punto = "";
    await hasta(async () => { await espera(200); const antes = punto; return antes === (punto = (await donde()).join()); });
    await manos("clic:" + punto);
    await espera(400);
  }
  // Espera a la pregunta y la contesta: Chrome no hace caso de lo que se pulse
  // en su primer medio segundo. El foco está en «Denegar» y le sigue «Permitir».
  async function contestar(...teclas) {
    await manos("oscuro", "espera:0.7");
    if (capturas) await manos("foto:" + path.join(capturas, `permiso-${nombre}-${++foto}.png`));
    await manos(...teclas, "claro");
    await espera(300);
  }
  const p = {
    page, base, ctx, web,
    // Pulsa el icono y, en su ventana, lo que se diga. Devuelve la ventana.
    async pulsar(selector) {
      const ventana = await pulsarIcono(ctx, base, p.page);
      await apuntar(() => ventana.evaluar(centro, selector));
      return ventana;
    },
    async pulsarEn(pagina, selector) {
      await pagina.bringToFront();
      await pagina.waitForLoadState();   // a medio cargar, un interruptor no responde
      await pagina.evaluate((s) => document.querySelector(s).scrollIntoView({ block: "center", behavior: "instant" }), selector);
      // Una pestaña que se cargó detrás de otra aún no se ha pintado, y hasta
      // entonces Chrome no hace caso de los clics.
      await pagina.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      await apuntar(() => pagina.evaluate(centro, selector));
    },
    permitir: () => contestar("Tab", "Return"),
    denegar: () => contestar("Return"),
    async cargar(otra) {
      ({ fondo, base: p.base } = await cargarDescomprimida(ctx, otra));
      await espera(900);
    },
    // Cierra el navegador y lo vuelve a abrir. Chrome olvida al cerrar las
    // extensiones que carga un programa y recuerda las que cargas tú: de su
    // apunte se borra esa marca, que es la única diferencia.
    async reabrir() {
      await ctx.close();
      const ruta = path.join(perfil, "Default", "Preferences"), apunte = JSON.parse(fs.readFileSync(ruta, "utf8"));
      apunte.extensions.settings[new URL(p.base).host].creation_flags &= ~(1 << 15);
      apunte.extensions.ui = { ...apunte.extensions.ui, developer_mode: true };
      fs.writeFileSync(ruta, JSON.stringify(apunte));
      p.ctx = ({ ctx } = await abrir()).ctx;
      fondo = await hasta(() => ctx.serviceWorkers().find((w) => w.url().startsWith(p.base)));
      if (!fondo) throw new Error("al volver a abrir el navegador, la extensión no está");
      p.page = await ctx.newPage();
      await p.page.goto("http://blog.com/");
    },
    fondo: () => fondo,
    async teclas(...t) { await manos(...t); await espera(300); },
    // Lo que hay encendido y concedido. Con `listo`, espera a que se cumpla.
    async estado(listo = () => true) {
      let e;
      await hasta(async () => listo(e = await fondo.evaluate(async () => {
        const guardado = await chrome.storage.local.get();
        return {
          encendido: ["ocultar", "cookies", "enlaces", "youtube", "correo"].filter((m) => guardado[m] === true).join(),
          ocultos: guardado.ocultos || {},
          origenes: (await chrome.permissions.getAll()).origins.sort(),
          scripts: (await chrome.scripting.getRegisteredContentScripts()).map((s) => s.id).sort().join(),
          reglas: await chrome.declarativeNetRequest.getEnabledRulesets(),
        };
      })));
      return e;
    },
    // Lo que se veía cuando algo falló, si CENTINELA_FALLOS dice dónde guardarlo.
    async fallo() {
      const carpeta = process.env.CENTINELA_FALLOS;
      if (!carpeta) return;
      fs.mkdirSync(carpeta, { recursive: true });
      const ruta = path.join(carpeta, `${path.basename(process.argv[1], ".js")}-${nombre}`);
      await manos(`foto:${ruta}.png`);
      const paginas = await Promise.all(ctx.pages().map((x) => x.evaluate(() => [location.href, document.visibilityState, document.hasFocus(), document.activeElement?.id]).catch((e) => e.message)));
      fs.writeFileSync(`${ruta}.json`, JSON.stringify({ paginas, guardado: await fondo.evaluate(async () => [await chrome.storage.local.get(), await chrome.storage.session.get()]), estado: await p.estado() }, null, 1));
    },
    async cerrar() { await ctx.close(); await web.cerrar(); xvfb.kill(); },
  };
  return p;
}

module.exports = { exigirPantalla, puesto };
