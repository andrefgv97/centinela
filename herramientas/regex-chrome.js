// Pregunta a Chrome qué expresiones regulares de las listas admite y anota las
// que no en listas/regex-fuera.json, para que el conversor no las empaquete
// (Chrome las ignoraría sin avisar). Hay que repetirlo al traer listas nuevas.
// Uso: node herramientas/regex-chrome.js     (necesita Playwright con Chromium;
// CENTINELA_CHROMIUM permite indicar otro ejecutable)
"use strict";
const { chromium } = require("playwright");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");

const RAIZ = path.join(__dirname, ".."), FUERA = path.join(RAIZ, "listas", "regex-fuera.json");

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "centinela-regex-"));
  try {
    // Con la lista vacía, el conversor deja pasar todas: son las candidatas.
    fs.writeFileSync(FUERA, "[]\n");
    const lista = path.join(tmp, "regex.json");
    execFileSync("python3", ["-I", path.join(__dirname, "convertir.py"), path.join(tmp, "salida"), "--regex", lista]);
    const candidatas = JSON.parse(fs.readFileSync(lista, "utf8"));
    const ext = path.join(tmp, "ext");
    fs.mkdirSync(ext);
    fs.writeFileSync(path.join(ext, "manifest.json"), JSON.stringify({ manifest_version: 3, name: "regex", version: "1", permissions: ["declarativeNetRequest"], background: { service_worker: "f.js" } }));
    fs.writeFileSync(path.join(ext, "f.js"), "");
    const ctx = await chromium.launchPersistentContext(path.join(tmp, "perfil"), {
      headless: true, channel: "chromium", executablePath: process.env.CENTINELA_CHROMIUM || undefined,
      args: ["--headless=new", `--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
    });
    const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
    const resultados = await sw.evaluate(async (xs) => {
      const r = [];
      for (const [regex, isCaseSensitive] of xs) r.push(await chrome.declarativeNetRequest.isRegexSupported({ regex, isCaseSensitive }));
      return r;
    }, candidatas);
    await ctx.close();
    const fuera = [...new Set(candidatas.filter((_, i) => !resultados[i].isSupported).map(([r]) => r))].sort();
    fs.writeFileSync(FUERA, JSON.stringify(fuera, null, 1) + "\n");
    console.log(`${candidatas.length} expresiones regulares; Chrome no admite ${fuera.length}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
})().catch((e) => { console.error(e); process.exit(1); });
