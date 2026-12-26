// Pasar de una versión publicada a esta, como lo hace una persona: tiene la
// anterior cargada y en uso, descomprime la nueva en otra carpeta y pulsa
// «Cargar descomprimida». Nada de lo que había encendido, puesto en pausa o
// guardado se puede perder, y Chrome no debe volver a preguntar.
//
//   node pruebas/e2e/actualizar.js [versión, 1.5.0 si no se dice]
//
// La versión anterior se saca de la historia de git. Hace falta, además, lo
// mismo que para permisos.js.
"use strict";
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { RAIZ, espera, hasta, marcador, copiaDePrueba, pulsarIcono } = require("./ayuda.js");
const { exigirPantalla, puesto } = require("./pantalla.js");

exigirPantalla();
const PUBLICADAS = { "1.5.0": "21cdbf7" };
const version = process.argv[2] || "1.5.0", revision = PUBLICADAS[version];
if (!revision || spawnSync("git", ["cat-file", "-e", revision + "^{commit}"], { cwd: RAIZ, stdio: "ignore" }).status) {
  console.log(`SIN PROBAR: la versión ${version} no está en esta copia del repositorio.`);
  process.exit(0);
}
const vieja = fs.mkdtempSync(path.join(os.tmpdir(), "centinela-vieja-"));
execFileSync("tar", ["-x", "-C", vieja], { input: execFileSync("git", ["archive", revision, "extension"], { cwd: RAIZ, maxBuffer: 1 << 28 }), stdio: ["pipe", "ignore", "inherit"] });

const { comprobar, cerrar } = marcador();
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const nueva = JSON.parse(fs.readFileSync(path.join(RAIZ, "extension", "manifest.json"), "utf8")).version;

// Enciende un módulo en la versión anterior, contestando que sí. La 1.5.0 podía
// dejarlo apagado la primera vez: entonces se pulsa otra, como haría cualquiera.
async function encender(p, selector, clave) {
  const encendido = () => p.fondo().evaluate(async (k) => (await chrome.storage.local.get(k))[k] === true, clave);
  let v = await p.pulsar(selector);
  await p.permitir();
  await v.cerrar();
  if (await hasta(encendido, 1500)) return;
  v = await p.pulsar(selector);
  await hasta(encendido);
  await v.cerrar();
}
const pausados = () => chrome.declarativeNetRequest.getDynamicRules().then((r) => r.filter((x) => x.action.type === "allowAllRequests").map((x) => x.condition.requestDomains[0]));
const acompanados = () => chrome.declarativeNetRequest.getDynamicRules().then((r) => r.filter((x) => x.action.type === "allow").map((x) => x.condition.initiatorDomains.join()));

const CASOS = {
  async "con todo encendido"(p) {
    await encender(p, "#youtube", "youtube");
    await encender(p, "#correo", "correo");
    // «Ocultar huecos de anuncios» no se guardaba: era tener el permiso.
    await p.pulsar("#cosmetico");
    await p.permitir();
    const v = await p.pulsar("#pausa");
    await hasta(async () => (await p.fondo().evaluate(pausados)).length);
    await v.cerrar();
    await p.fondo().evaluate(() => chrome.storage.local.set({ correoConfiables: ["ana@ejemplo.mx"], correoLimpios: false, ajustes: { tema: "noche", fondo: false, opacidad: 90 } }));
    const enUso = (e) => e.encendido === "youtube,correo" && e.origenes.includes("<all_urls>") && e.scripts === "correo,cosmetico,youtube";
    const antes = await p.estado(enUso), base = p.base, paginas = p.ctx.pages().length;
    comprobar(enUso(antes), `la ${version} está en uso, con todo encendido`);
    comprobar(igual(await p.fondo().evaluate(pausados), ["blog.com"]), "y con un sitio en pausa");

    await p.cargar(copiaDePrueba());
    const v2 = await p.fondo().evaluate(() => chrome.runtime.getManifest().version), e = await p.estado((x) => x.scripts.includes("ocultar-genericos") && x.reglas.includes("youtube"));
    comprobar(p.base === base && v2 === nueva, `la ${nueva} ocupa el sitio de la anterior, con la misma identidad`);
    comprobar(e.encendido === "ocultar,youtube,correo", "siguen encendidos YouTube, Correo seguro y la ocultación de anuncios");
    comprobar(igual(e.origenes, antes.origenes), "con los mismos permisos, sin que Chrome vuelva a preguntar");
    comprobar(["correo", "ocultar-genericos", "youtube"].every((s) => e.scripts.includes(s)) && !e.scripts.includes("cosmetico"), "y con sus scripts nuevos registrados");
    comprobar(["anuncios", "rastreadores", "regionales", "emergentes", "peligrosos", "youtube"].every((r) => e.reglas.includes(r)), "las listas nuevas quedan activas");
    comprobar(igual(await p.fondo().evaluate(pausados), ["blog.com"]) && igual(await p.fondo().evaluate(acompanados), ["blog.com", "blog.com"]), "el sitio en pausa sigue en pausa, con las reglas que la acompañan");
    comprobar(igual(await p.fondo().evaluate(() => chrome.storage.local.get(["correoConfiables", "correoLimpios", "ajustes"])), { ajustes: { fondo: false, opacidad: 90, tema: "noche" }, correoConfiables: ["ana@ejemplo.mx"], correoLimpios: false }), "los remitentes de confianza y los ajustes también");
    await espera(500);
    comprobar(p.ctx.pages().length === paginas, "y no se abre ninguna página: la bienvenida es solo para quien empieza");

    await p.page.goto("http://otraweb.com/");
    const ventana = await pulsarIcono(p.ctx, p.base, p.page);
    comprobar(await ventana.evaluar(() => ["global", "youtube", "ocultar", "correo"].every((id) => document.getElementById(id)?.checked)), "la ventana del icono enseña todo encendido");
    comprobar(ventana.errores.length === 0, "sin errores: " + (ventana.errores[0] || "ninguno"));
    await ventana.cerrar();

    await p.reabrir();
    const tras = await p.estado((x) => x.scripts === e.scripts && x.reglas.length === e.reglas.length);
    comprobar(igual(tras, e) && igual(await p.fondo().evaluate(pausados), ["blog.com"]), "al cerrar el navegador y volver a abrirlo, todo sigue como estaba");
    await espera(500);
    comprobar(!p.ctx.pages().some((x) => x.url().startsWith(p.base)), "y tampoco entonces se abre ninguna página");
  },
  async "recién instalada"(p) {
    await p.cargar(copiaDePrueba());
    await espera(500);
    const e = await p.estado((x) => x.reglas.length === 5);
    comprobar(e.encendido === "" && e.origenes.length === 0 && e.scripts === "", "si no habías encendido nada, tampoco se enciende al actualizar");
    comprobar(e.reglas.length === 5, "y el bloqueo queda activo con sus cinco listas de fábrica");
  },
};

(async () => {
  await Promise.all(Object.entries(CASOS).map(async ([nombre, caso], i) => {
    const p = await puesto(i + 1, { carpeta: path.join(vieja, "extension") });
    try { await caso(p); } catch (e) { comprobar(false, `${nombre}: ${(e.stderr || e.message).trim().split("\n")[0]}`); await p.fallo(); } finally { await p.cerrar(); }
  }));
  cerrar();
})().catch((e) => { console.error(e); process.exit(1); });
