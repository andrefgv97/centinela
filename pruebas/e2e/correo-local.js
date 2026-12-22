// Ejecución rápida con Chromium Headless Shell en entornos que no cargan
// extensiones: node pruebas/e2e/correo-local.js. El detector y el DOM son
// reales. Simulamos los ajustes y el acceso a la raíz cerrada, no los mensajes
// del panel ni el registro de la extensión (eso lo prueba navegador.js).
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { enAviso } = require("./navegador.js");
const dinamico = require("./correo-dinamico.js");

async function mundoAislado(ctx, page) {
  const cdp = await ctx.newCDPSession(page);
  const { frameTree } = await cdp.send("Page.getFrameTree");
  const { executionContextId } = await cdp.send("Page.createIsolatedWorld", {
    frameId: frameTree.frame.id, worldName: "Correo de prueba",
  });
  const mundo = async (expression) => {
    const r = await cdp.send("Runtime.evaluate", { expression, contextId: executionContextId, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  await mundo(`
    const raices = new WeakMap(), adjuntar = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (opts) {
      const r = adjuntar.call(this, opts);
      raices.set(this, r);
      return r;
    };
    let cambio;
    globalThis.chrome = {
      dom: { openOrClosedShadowRoot: (host) => raices.get(host) },
      storage: {
        local: { get: async () => ({ idioma: "es", correo: true }) },
        onChanged: { addListener: (fn) => { cambio = fn; } }
      }
    };
    function activarCorreo(newValue) { cambio({ correo: { newValue } }, "local"); }
  `);
  for (const archivo of ["textos.js", "dibujos.js", "correo/datos.js", "correo/motor.js", "correo/correo.js"]) {
    await mundo(fs.readFileSync(path.join(__dirname, "../../extension", archivo), "utf8"));
  }
  return mundo;
}

async function main() {
  const navegador = await chromium.launch({
    headless: true, executablePath: process.env.CENTINELA_CHROMIUM || undefined,
    args: ["--proxy-server=127.0.0.1:9"],
  });
  try {
    const ctx = await navegador.newContext({ locale: "es-MX" });
    const comprobar = (ok, caso) => {
      console.log((ok ? "  ok  " : "FALLO ") + caso);
      if (!ok) process.exitCode = 1;
    };
    await ctx.route("**/*", (ruta) => {
      const url = new URL(ruta.request().url());
      const nombre = path.basename(url.pathname);
      if (!["mail.google.com", "outlook.office.com"].includes(url.hostname) ||
          !["limpio.html", "outlook.html", "simulado.css"].includes(nombre)) {
        comprobar(false, "Petición inesperada");
        return ruta.abort();
      }
      return ruta.fulfill({
        path: path.join(__dirname, "paginas", nombre),
        headers: { "content-security-policy": "default-src 'none'; style-src 'self'" },
      });
    });
    const vigilar = (page, nombre) => {
      page.on("pageerror", (e) => comprobar(false, nombre + ": " + e.message));
      page.on("console", (m) => { if (["debug", "warning", "error"].includes(m.type())) comprobar(false, nombre + ": " + m.text()); });
    };
    await dinamico({ ctx, vigilar, comprobar, mundoAislado, enAviso });
  } finally {
    await navegador.close();
  }
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
