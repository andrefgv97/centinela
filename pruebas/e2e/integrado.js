// Prueba sin red de la página del revisor + host nativo + motor y firmas reales.
// Preparar una instalación de prueba con firmas vigentes. Ejecutar con Node y
// Playwright, HOME y XDG_CONFIG_HOME del perfil aislado, CENTINELA_HOST apuntando
// al ejecutable instalado "centinela" y CENTINELA_CHROMIUM al headless shell.
// En el shell, que no carga extensiones, solo sustituimos el permiso y el puerto
// de Chrome. Cada veredicto de ClamAV procede del proceso binario instalado.
"use strict";
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const evento = "com.centinela.integrado";
const servidor = "https://centinela.test";

// Las lecturas de stdout pueden dividir una cabecera o un cuerpo en varias partes.
async function* leer(flujo) {
  let resto = Buffer.alloc(0);
  for await (const bloque of flujo) {
    resto = Buffer.concat([resto, bloque]);
    while (resto.length >= 4) {
      const n = resto.readUInt32LE(0);
      assert.ok(n > 0 && n <= 1048576, "Longitud de respuesta no válida");
      if (resto.length < n + 4) break;
      yield JSON.parse(resto.subarray(4, 4 + n).toString("utf8"));
      resto = resto.subarray(4 + n);
    }
  }
  assert.equal(resto.length, 0, "Trama truncada");
}

function iniciar(host, origen) {
  const hijo = spawn(host, [origen], {
    env: { HOME: process.env.HOME, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME, PATH: "/usr/bin:/bin" },
    stdio: ["pipe", "pipe", "inherit"], timeout: 125000,
  });
  const salida = leer(hijo.stdout);
  const fin = new Promise(resolve => {
    hijo.on("close", (codigo, senal) => resolve({ codigo, senal }));
    hijo.on("error", e => resolve({ error: e.message }));
    hijo.stdin.on("error", e => resolve({ error: e.message }));
  });
  return {
    hijo, recibidos: [], enviados: 0,
    async paso(m) {
      const b = Buffer.from(JSON.stringify(m));
      const cabecera = Buffer.alloc(4);
      cabecera.writeUInt32LE(b.length);
      hijo.stdin.write(Buffer.concat([cabecera, b]));
      this.enviados++;
      const res = await salida.next();
      assert.ok(!res.done, "El host cerró el canal sin responder");
      this.recibidos.push(res.value);
      if (res.value.estado !== "listo") {
        hijo.stdin.end();
        assert.ok((await salida.next()).done, "Respuesta adicional tras el veredicto");
        assert.deepEqual(await fin, { codigo: 0, senal: null });
      }
      return res.value;
    },
  };
}

async function main() {
  for (const k of ["HOME", "XDG_CONFIG_HOME", "CENTINELA_HOST", "CENTINELA_CHROMIUM"]) {
    assert.ok(path.isAbsolute(process.env[k] || ""), k + " debe ser una ruta absoluta");
  }
  const host = process.env.CENTINELA_HOST;
  assert.equal(path.basename(host), "centinela", "Usa el host instalado, no el instalador");
  fs.accessSync(host, fs.constants.X_OK);
  const instalada = path.join(path.dirname(host), "extension");
  const ext = fs.existsSync(instalada) ? instalada : path.resolve(__dirname, "../../extension");
  const manifest = require(path.join(ext, "manifest.json"));
  const id = sha(Buffer.from(manifest.key, "base64")).slice(0, 32)
    .replace(/./g, n => String.fromCharCode(97 + parseInt(n, 16)));
  const origen = "chrome-extension://" + id + "/";
  const canales = new Map(), errores = [];
  const navegador = await chromium.launch({ executablePath: process.env.CENTINELA_CHROMIUM,
    args: ["--proxy-server=127.0.0.1:9"] });
  try {
    const pg = await navegador.newPage({ locale: "es-MX", reducedMotion: "reduce", serviceWorkers: "block" });
    pg.setDefaultTimeout(10000);
    pg.on("pageerror", e => errores.push(e.message));
    pg.on("console", m => { if (m.type() === "error") errores.push(m.text()); });
    await pg.route("**/*", route => {
      const u = new URL(route.request().url());
      const recurso = path.resolve(ext, "." + u.pathname);
      if (u.origin !== servidor || !recurso.startsWith(ext + path.sep)) {
        errores.push("Solicitud no local");
        return route.abort();
      }
      return route.fulfill({ path: recurso, headers: {
        "Content-Security-Policy": manifest.content_security_policy.extension_pages,
      } });
    });

    await pg.exposeFunction("pasoNativo", async (nombre, n, m) => {
      try {
        assert.equal(nombre, evento);
        assert.ok(Number.isInteger(n) && n >= 1 && n <= 3);
        // No permitir la orden de descarga, incluso si cambia el revisor.
        if (!canales.has(n)) {
          if (n === 1) assert.deepEqual(m, { version: 2, accion: "estado" });
          else {
            assert.equal(m.version, 1);
            assert.deepEqual(Object.keys(m).sort(), ["huella", "tam", "version"]);
          }
          canales.set(n, iniciar(host, origen));
        } else {
          assert.deepEqual(Object.keys(m).sort(), ["datos", "pos"]);
        }
        return await canales.get(n).paso(m);
      } catch (e) {
        errores.push(e.message);
        throw e;
      }
    });
    await pg.addInitScript(() => {
      let contador = 0, concedido = false;
      window.chrome ||= {};
      window.chrome.permissions = {
        contains: async () => concedido,
        request: async p => (concedido = p.permissions.join() === "nativeMessaging"),
      };
      window.chrome.runtime = { connectNative(nombre) {
        let recibir, cerrar, terminado = false;
        const canal = ++contador;
        return {
          onMessage: { addListener(cb) { recibir = cb; } },
          onDisconnect: { addListener(cb) { cerrar = cb; } },
          disconnect() { terminado = true; },
          postMessage(m) {
            window.pasoNativo(nombre, canal, m).then(r => {
              if (!terminado) recibir(r);
            }, () => { if (!terminado) cerrar(); });
          },
        };
      } };
    });
    await pg.goto(servidor + "/correo/analizar.html");
    await pg.waitForFunction(() => document.documentElement.lang === "es" && document.querySelector("#motor-estado").textContent);
    assert.equal(canales.size, 0);
    await pg.click("#ver-motor");
    await pg.waitForSelector("#motor-progreso", { state: "hidden", timeout: 25000 });
    assert.deepEqual(errores, []);
    const estado = canales.get(1).recibidos[0];
    assert.equal(estado.estado, "vigente", "Se requiere una base vigente. Esta prueba no descarga firmas.");
    assert.match(await pg.textContent("#motor-estado"), /Firmas vigentes/);
    assert.ok((await pg.textContent("#motor-datos")).includes(String(estado.firmas)));
    console.log("OK · Motor", estado.motor, "base", estado.firmas, "extensión", manifest.version, id);
    async function comprobar(n, datos, esperado, texto) {
      const buffer = Buffer.from(datos);
      await pg.setInputFiles("#archivo", { name: "control.txt", mimeType: "text/plain", buffer });
      await pg.waitForSelector("#clam");
      assert.equal(canales.size, n - 1);
      await pg.click("#clam");
      await pg.waitForFunction(() => !document.querySelector("#clam-estado").textContent.includes("Analizando"),
        null, { timeout: 125000 });
      assert.deepEqual(errores, []);
      const canal = canales.get(n);
      assert.equal(canal.enviados, 1 + Math.ceil(buffer.length / (192 * 1024)));
      const resultado = canal.recibidos.at(-1);
      assert.equal(resultado.estado, esperado);
      assert.equal(resultado.huella, sha(buffer));
      assert.match(await pg.textContent("#clam-estado"), texto);
      console.log("OK ·", esperado, "por ClamAV ·", canal.enviados - 1, "bloques");
    }
    await comprobar(2, "Ensayo de cuerdas, sala 3.\n".repeat(16000), "sinCoincidencia", /no informó de amenazas/);
    await comprobar(3, "X5O!P%@AP[4\\PZX54(P^)7CC)7}$" + "EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*", "prueba", /reconoció la prueba EICAR/);
    assert.equal(canales.size, 3);
    assert.deepEqual(errores, []);
  } finally {
    for (const c of canales.values()) if (c.hijo.exitCode === null) c.hijo.kill();
    await navegador.close();
  }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
