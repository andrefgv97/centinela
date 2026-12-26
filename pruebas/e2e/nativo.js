// El paquete de Linux o de Mac de principio a fin, sin sustituir nada: su
// instalador, un navegador completo y el motor de verdad hablando con la
// extensión por el canal del propio navegador.
//
//   node pruebas/e2e/nativo.js CARPETA_DEL_PAQUETE
//
// CARPETA_DEL_PAQUETE es el ZIP ya descomprimido. Todo ocurre en una cuenta de
// mentira en la carpeta temporal. En Linux contesta también a la pregunta de
// Chrome (hace falta lo mismo que para permisos.js); en Mac ese permiso va
// puesto. El conector se niega a trabajar como root.
//
// Lo normal es no descargar firmas: se comprueba que sin ellas no se da ningún
// archivo por bueno. Con CENTINELA_FIRMAS=1 se piden las oficiales de ClamAV,
// como haría cualquiera con «Actualizar firmas» (unos 113 MB), y se analiza con
// ellas. Úsalo de vez en cuando: ese servidor limita a quien descarga de más.
"use strict";
const { execFileSync, spawn } = require("node:child_process");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { espera, hasta, marcador, copiaDePrueba, servidor, abrirNavegador, cargarDescomprimida, PULSAR_ICONO } = require("./ayuda.js");
const { exigirPantalla, puesto } = require("./pantalla.js");
const zip = require("../zip.js");

const MAC = process.platform === "darwin";
const paquete = process.argv[2] && path.resolve(process.argv[2]);
const programa = paquete && path.join(paquete, ...(MAC ? ["Iniciar Centinela.app", "Contents", "MacOS", "Centinela"] : ["Iniciar Centinela"]));
if (!paquete || !fs.existsSync(programa)) {
  console.error("Uso: node pruebas/e2e/nativo.js CARPETA_DEL_PAQUETE");
  process.exit(2);
}
if (process.getuid() === 0) {
  console.log("SIN PROBAR: el conector no funciona como administrador. Usa una cuenta corriente.");
  process.exit(0);
}
if (!MAC) exigirPantalla();

const { version } = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "extension", "manifest.json"), "utf8"));
const casa = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "centinela-casa-"));
const config = path.join(casa, ...(MAC ? ["Library", "Application Support"] : [".config"]));
fs.mkdirSync(config, { recursive: true, mode: 0o700 });
Object.assign(process.env, { HOME: casa, XDG_CONFIG_HOME: config });
const perfil = path.join(config, ...(MAC ? ["Google", "ChromeForTesting"] : ["google-chrome-for-testing"]));
const instalada = path.join(config, "Centinela", "Integrado", version, "extension");

// Ejecuta el instalador y devuelve lo que dice. En Mac lo dice en una ventana,
// que aquí se lee en la lista de procesos y se cierra.
async function instalador(...args) {
  if (!MAC) return execFileSync(programa, ["chrome-for-testing", ...args], { encoding: "utf8" });
  const hijo = spawn(programa, ["chrome-for-testing", ...args], { stdio: "ignore" });
  const fin = new Promise((r) => hijo.on("close", r));
  let dicho = "";
  for (let i = 0; i < 300 && hijo.exitCode === null; i++) {
    const ventana = execFileSync("ps", ["-axww", "-o", "pid=,ppid=,args="], { encoding: "utf8" }).match(new RegExp(`^ *(\\d+) +${hijo.pid} +/usr/bin/osascript([\\s\\S]*?)(?=^ *\\d+ +\\d+ +\\S|$(?![\\s\\S]))`, "m"));
    if (ventana) { dicho = ventana[2]; process.kill(Number(ventana[1])); }
    await espera(200);
  }
  await fin;
  return dicho;
}
const { comprobar, cerrar } = marcador();

(async () => {
  const dicho = await instalador();
  comprobar(fs.existsSync(path.join(instalada, "manifest.json")), `el instalador prepara la carpeta de la extensión (${dicho.split("\n")[0].slice(0, 90) || "sin mensaje"})`);
  let page, p, web, pulsar;
  if (MAC) {
    web = await servidor(() => "");
    const { ctx } = await abrirNavegador(null, web.puerto, { perfil, args: [PULSAR_ICONO] });
    p = { ctx, ...(await cargarDescomprimida(ctx, copiaDePrueba([], { de: instalada, nativo: true }))), cerrar: async () => { await ctx.close(); await web.cerrar(); } };
    await p.fondo.evaluate(() => chrome.storage.local.set({ idioma: "es" }));
    page = await ctx.newPage();
    pulsar = (s) => page.click(s);
  } else {
    p = await puesto("nativo", { carpeta: instalada, perfil });
    page = p.page;
    pulsar = (s) => p.pulsarEn(page, s);
  }
  try {
    const dice = async (id, texto, ms = 25000) => {
      try { await page.waitForFunction(([i, t]) => document.querySelector(i)?.textContent.includes(t), [id, texto], { timeout: ms }); return true; } catch { return false; }
    };
    const permiso = () => p.fondo().evaluate(() => chrome.permissions.contains({ permissions: ["nativeMessaging"] }));
    await page.goto(p.base + "correo/analizar.html");
    await dice("#motor-estado", "Iniciar Centinela");
    if (!MAC) comprobar(!(await permiso()), "de entrada no tiene permiso para hablar con programas");
    await pulsar("#ver-motor");
    if (!MAC) {
      await p.permitir();
      comprobar(await hasta(permiso), "Chrome lo pregunta y se concede");
    }
    comprobar(await dice("#motor-estado", "Faltan las firmas"), `el motor de verdad contesta que aún no tiene firmas (${await page.textContent("#motor-estado")})`);
    comprobar((await page.textContent("#motor-datos")).startsWith("ClamAV 1.4.7"), "y dice su versión: " + await page.textContent("#motor-datos"));
    await page.setInputFiles("#archivo", { name: "nota.txt", mimeType: "text/plain", buffer: Buffer.from("Ensayo el jueves a las siete.\n") });
    await page.waitForSelector("#clam");
    await pulsar("#clam");
    comprobar(await dice("#clam-estado", "Faltan firmas recientes"), "sin firmas no da el archivo por bueno");
    comprobar(await page.isVisible(".n-precaucion"), "y la ficha se queda en precaución");
    // Desvincular el navegador corta la comunicación de verdad.
    await instalador("--quitar");
    await pulsar("#ver-motor");
    comprobar(await dice("#motor-estado", "No se pudo conectar con ClamAV"), "al desvincularlo, el navegador ya no encuentra el motor");
    await instalador();
    await pulsar("#ver-motor");
    comprobar(await dice("#motor-estado", "Faltan las firmas"), "y al volver a vincularlo, responde otra vez");
    if (process.env.CENTINELA_FIRMAS) {
      await pulsar("#actualizar-motor");
      const vigentes = await dice("#motor-estado", "Firmas vigentes", 11 * 60e3);
      comprobar(vigentes, `«Actualizar firmas» trae las oficiales y el motor las da por buenas (${await page.textContent(vigentes ? "#motor-datos" : "#motor-estado")})`);
      // La prueba EICAR es un texto inofensivo que todos los antivirus reconocen.
      const EICAR = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$" + "EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";
      const analizar = async (name, datos) => {
        await page.setInputFiles("#archivo", { name, mimeType: "application/octet-stream", buffer: Buffer.from(datos) });
        await dice("#clam-estado", "sin iniciar");
        await pulsar("#clam");
      };
      await analizar("nota.txt", "Ensayo el jueves a las ocho.\n");
      comprobar(await dice("#clam-estado", "no informó de amenazas", 90e3), "con ellas, un archivo corriente pasa sin avisos");
      await analizar("prueba.txt", EICAR);
      comprobar(await dice("#clam-estado", "reconoció la prueba EICAR", 90e3), "y ClamAV reconoce la prueba EICAR");
      // Centinela mira el primer nivel de un ZIP; ClamAV, también los de dentro.
      await analizar("fotos.zip", zip([["mas-fotos.zip", zip([["prueba.txt", EICAR]])]]));
      comprobar(await dice("#clam-estado", "reconoció la prueba EICAR", 90e3), "también dentro de un ZIP metido en otro ZIP");
    }
    if (!MAC) {
      await page.click("#ayuda-motor summary");
      await pulsar("#revocar");
      comprobar(await hasta(async () => !(await permiso())), "«Retirar permiso local» lo devuelve");
      await pulsar("#ver-motor");
      comprobar(await dice("#motor-estado", process.env.CENTINELA_FIRMAS ? "Firmas vigentes" : "Faltan las firmas"), "Chrome recuerda que ya lo habías aceptado");
    }
  } finally { await p.cerrar(); }
  cerrar();
})().catch((e) => { console.error(e); process.exit(1); });
