// Página real en Chromium con CSP y sin red. Solo se simulan las API del navegador
// (permisos y mensajería nativa). El proceso real tiene pruebas independientes.
"use strict";
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");
const ext = path.resolve(__dirname, "../../extension");
const csp = require(path.join(ext, "manifest.json")).content_security_policy.extension_pages;
async function main() {
  const navegador = await chromium.launch({ executablePath: process.env.CENTINELA_CHROMIUM || undefined,
    args: ["--proxy-server=127.0.0.1:9"] });
  try {
    const pagina = await navegador.newPage({ locale: "es-MX", viewport: { width: 1360, height: 875 } });
    const errores = [];
    pagina.setDefaultTimeout(5000);
    pagina.on("pageerror", e => errores.push(e.message));
    pagina.on("console", m => { if (m.type() === "error") errores.push(m.text()); });
    await pagina.route("**/*", route => {
      const u = new URL(route.request().url());
      const archivo = path.resolve(ext, "." + u.pathname);
      if (u.origin !== "https://centinela.test" || !archivo.startsWith(ext + path.sep)) {
        errores.push("Recurso ajeno");
        return route.abort();
      }
      return route.fulfill({ path: archivo, headers: { "Content-Security-Policy": csp } });
    });
    await pagina.addInitScript(() => {
      let permitido = false;
      window.modo = "rechazar";
      window.conexiones = 0;
      window.gestiones = [];
      window.cierres = 0;
      window.chrome ||= {};
      window.chrome.permissions = {
        request: async () => (permitido = window.modo !== "rechazar"),
        contains: async () => permitido,
        remove: async () => { permitido = false; return true; },
      };
      window.chrome.runtime = { id: "abcdefabcdefabcdefabcdefabcdefab", connectNative(host) {
        if (host !== "com.centinela.integrado") throw new Error("Host erróneo");
        window.conexiones++;
        let enviar, cerrar, huella;
        return { onDisconnect: { addListener(cb) { cerrar = cb; } }, disconnect() { window.cierres++; },
          onMessage: { addListener(cb) { enviar = cb; } },
          postMessage(m) {
            if (m.version === 2) window.gestiones.push(m);
            if (window.modo === "ausente") return queueMicrotask(cerrar);
            if (window.modo === "esperar") return;
            if (m.version === 2) return queueMicrotask(() => enviar({
              version: 2, estado: window.modo, motor: "1.4.7", firmas: 28941, fecha: Math.floor(Date.now() / 1000)
            }));
            if (window.modo === "actualizar") return queueMicrotask(() => enviar({ estado: "actualizar" }));
            if (m.huella) {
              huella = m.huella;
              queueMicrotask(() => enviar({ estado: "listo", pos: 0 }));
            } else {
              queueMicrotask(() => enviar({ estado: window.modo, firma: "Control.Inerte", huella }));
            }
          } };
      } };
    });
    // La página mira en qué sistema está: aquí se le dice cuál, sea cual sea el de la prueba.
    const sistema = (platform) => pagina.addInitScript((p) => Object.defineProperty(Navigator.prototype, "userAgentData", { configurable: true, get: () => ({ platform: p }) }), platform);
    await sistema("Linux");
    await pagina.goto("https://centinela.test/correo/analizar.html");
    const texto = sel => pagina.textContent(sel);
    const modo = tipo => pagina.evaluate(v => { window.modo = v; }, tipo);
    const elegir = async (name, datos) => {
      await pagina.setInputFiles("#archivo", { name, mimeType: "text/plain", buffer: Buffer.from(datos) });
      await pagina.waitForSelector("#firmas-estado");
    };
    await pagina.waitForFunction(() => document.documentElement.lang === "es");
    assert.match(await texto("#base-av"), /ESET/);
    assert.match(await texto("#motor-estado"), /Iniciar Centinela/);
    assert.match(await texto("#motor-red"), /MB.*10 minutos/);
    assert.equal(await pagina.evaluate(() => window.conexiones), 0);
    await pagina.click("#ver-motor");
    assert.match(await texto("#motor-estado"), /denegado/);
    await pagina.locator(".ejemplo").last().click();
    await pagina.waitForSelector(".n-sin-alertas");
    assert.match(await texto(".av-informe"), /un archivo interno/);
    assert.equal(await pagina.evaluate(() => window.conexiones), 0);
    await pagina.click("#clam");
    await pagina.waitForFunction(() => document.querySelector("#clam-estado").textContent.includes("denegado"));
    assert.equal(await pagina.evaluate(() => window.conexiones), 0);
    await modo("ausente");
    await pagina.click("#clam");
    await pagina.waitForSelector(".n-precaucion");
    assert.match(await texto("#clam-estado"), /conectar/);
    assert.match(await texto("#motor-estado"), /Iniciar Centinela/);
    await modo("actualizar");
    await pagina.click("#clam");
    await pagina.waitForFunction(() => document.querySelector("#clam-estado").textContent.includes("firmas recientes"));
    assert.match(await texto("#clam-estado"), /firmas recientes/);
    await pagina.click("#ver-motor");
    assert.match(await texto("#motor-estado"), /actualización/);
    assert.match(await texto("#motor-datos"), /ClamAV 1\.4\.7 · Base 28941/);
    assert.deepEqual(await pagina.evaluate(() => window.gestiones), [{ version: 2, accion: "estado" }]);
    await modo("esperar");
    await pagina.click("#actualizar-motor");
    assert.ok(await pagina.isVisible("#motor-progreso"));
    assert.ok(await pagina.isDisabled("#clam"));
    assert.ok(await pagina.isDisabled("#ver-motor"));
    assert.match(await texto("#motor-estado"), /Descargando/);
    const cierres = await pagina.evaluate(() => window.cierres);
    await pagina.click("#cancelar-motor");
    assert.equal(await pagina.evaluate(() => window.cierres), cierres + 1);
    assert.match(await texto("#motor-estado"), /interrumpida/);
    assert.ok(await pagina.isHidden("#motor-progreso"));
    assert.ok(await pagina.isEnabled("#clam"));
    await modo("falloActualizacion");
    await pagina.click("#actualizar-motor");
    assert.match(await texto("#motor-estado"), /No se pudo completar/);
    await modo("vigente");
    const conexiones = await pagina.evaluate(() => window.conexiones);
    await pagina.click("#actualizar-motor");
    assert.equal(await pagina.evaluate(() => window.conexiones), conexiones + 1);
    assert.match(await texto("#motor-estado"), /Firmas vigentes/);
    assert.match(await texto("#clam-estado"), /de nuevo/);
    assert.ok(await pagina.isVisible(".n-precaucion"));
    assert.deepEqual(await pagina.evaluate(() => window.gestiones),
      ["estado", "actualizar", "actualizar", "actualizar"].map(accion => ({ version: 2, accion })));
    await modo("detectado");
    await pagina.click("#clam");
    await pagina.waitForSelector(".n-peligroso");
    assert.match(await texto("#resultado"), /Control.Inerte/);
    await pagina.click(".honesto summary");
    await modo("esperar");
    await pagina.click("#actualizar-motor");
    assert.ok(await pagina.isVisible("#motor-progreso"));
    await pagina.click("#revocar");
    await pagina.waitForSelector("#revocar", { state: "hidden" });
    assert.ok(await pagina.isHidden("#motor-progreso"));
    assert.match(await texto("#motor-estado"), /Iniciar Centinela/);
    assert.match(await texto("#resultado"), /Control.Inerte/);
    await pagina.click(".honesto summary");
    await elegir("prueba.txt", "X5O!P%@AP[4\\PZX54(P^)7CC)7}$" + "EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*");
    assert.match(await texto("#firmas-estado"), /EICAR/);
    assert.match(await texto("#resultado"), /Precaución/);
    await modo("esperar");
    await pagina.click("#clam");
    assert.ok(await pagina.isDisabled("#actualizar-motor"));
    await pagina.click("#clam");
    await pagina.waitForFunction(() => document.querySelector("#clam-estado").textContent.includes("cancelado"));
    await pagina.click("#clam");
    await elegir("ensayo.txt", "Ensayo el jueves");
    await pagina.waitForSelector(".n-sin-alertas");
    assert.match(await texto("#clam-estado"), /sin iniciar/);
    await modo("sinCoincidencia");
    await pagina.click("#clam");
    await pagina.waitForFunction(() => document.querySelector("#clam-estado").textContent.includes("no informó"));
    await modo("vigente");
    await pagina.click("#ver-motor");
    assert.match(await texto("#motor-estado"), /Firmas vigentes/);
    if (process.env.CENTINELA_CAPTURA) await pagina.screenshot({ path: process.env.CENTINELA_CAPTURA, fullPage: true });
    await pagina.click("#ajustes");
    await pagina.selectOption("#aj-idioma", "en");
    await pagina.waitForFunction(() => document.documentElement.lang === "en");
    await pagina.keyboard.press("Escape");
    assert.match(await texto("#clam-estado"), /did not report/);
    assert.match(await texto("#motor-estado"), /Signatures are current/);
    assert.match(await texto("#motor-datos"), /Database 28941/);
    assert.match(await texto("#estado"), /Check finished: No alerts/);
    await pagina.setViewportSize({ width: 390, height: 844 });
    assert.equal(await pagina.evaluate(() => document.documentElement.scrollWidth), 390);
    assert.deepEqual(errores, []);

    // En Windows no hay paquete con ClamAV: no se ofrece lo que no se puede usar.
    await sistema("Windows");
    await pagina.setViewportSize({ width: 1360, height: 875 });
    await pagina.reload();
    await pagina.waitForFunction(() => document.querySelector("#motor-estado").textContent);
    assert.match(await texto("#motor-estado"), /(solo viene|only comes)/);
    for (const id of ["#ver-motor", "#actualizar-motor", "#motor-red", "#ayuda-motor"]) assert.ok(await pagina.isHidden(id), id);
    await elegir("prueba.txt", "X5O!P%@AP[4\\PZX54(P^)7CC)7}$" + "EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*");
    assert.match(await texto("#firmas-estado"), /EICAR/);
    assert.equal(await pagina.locator("#clam").count(), 0);
    assert.deepEqual(errores, []);
    if (process.env.CENTINELA_CAPTURA) await pagina.screenshot({ path: process.env.CENTINELA_CAPTURA.replace(/\.png$/, "-windows.png"), fullPage: true });
    console.log("OK · Revisor sin ClamAV en Windows.");
    console.log("OK · Revisor, ZIP, EICAR, ClamAV, estado y descarga simulada, revocación, ausencia, alerta, cancelación, sustitución, ES/EN, ancho móvil y CSP.");
  } finally { await navegador.close(); }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
