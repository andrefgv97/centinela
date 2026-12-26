// La ventana del icono, «Ocultar algo de esta página» y el puesto de mando, en
// un Chromium real. El icono se pulsa de verdad: solo así Chrome deja a la
// extensión mirar la pestaña que tienes delante. Las webs son de mentira y las
// listas, inventadas (pruebas/listas).
//
//   node pruebas/e2e/panel.js [carpeta para las capturas]
"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { marcador, copiaDePrueba, conListasDePrueba, servidor, abrirNavegador, PULSAR_ICONO, pulsarIcono } = require("./ayuda.js");

const CAPTURAS = process.argv[2];
const { comprobar, cerrar } = marcador();
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const ordenado = (x) => JSON.stringify(x, (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v));
const igual = (a, b) => ordenado(a) === ordenado(b);
const guion = (host) => `<script src="http://${host}"></script>`;

const RELLENO = "<p>La lluvia volvió a la ciudad después de tres semanas de sol y nadie llevaba paraguas.</p>".repeat(40);
const PAGINAS = {
  // --- para la ventana del icono
  "blog.test/": guion("anuncios.test/a.js") + guion("rastreador.test/r.js") + guion("blog.test/propio.js"),
  "uno.test/": guion("anuncios.test/a.js"),
  "limpia.test/": guion("limpia.test/propio.js"),
  "con-permiso.test/": guion("anuncios.test/permitido.js"),
  // --- para el selector
  "diario.test/": `<style>aside{width:300px}.promo{width:300px;height:180px;background:#fde}</style>
    <a href="http://otra.test/" id="ancla"><aside class="lateral"><div class="caja"><div class="promo css-1x2y9z">Suscríbete ya</div></div></aside></a>
    <article>${["uno", "dos", "tres"].map((x) => `<div class="tarjeta recomendado">Recomendado ${x}</div><p>Texto ${x}</p>`).join("")}</article>
    <section><div class="css-9f8e7d" id="r4nd0m123">Primero</div><div class="css-1a2b3c active">Segundo</div></section>${RELLENO}`,
  "diario.test/modal": `${RELLENO}<button id="detras">Detrás</button><dialog class="boletin"><h2>Suscríbete</h2><p>Recibe nuestras noticias</p></dialog>`,
  "diario.test/capa": `<style>.velo{position:fixed;inset:0;background:#0008}.aviso{position:fixed;left:400px;top:300px;width:480px;height:240px;background:#fff;pointer-events:auto}</style>
    ${RELLENO}<button id="detras">Detrás</button><div class="aviso-registro"><div class="velo"></div><div class="aviso"><p>Regístrate para seguir</p></div></div>`,
};
const AL_ABRIR = {
  "diario.test/": `for (const t of ["click","mousedown","pointerdown","keydown","focusin"]) document.addEventListener(t, (e) => { if (e.target.localName === "centinela-elegir") window.visto = (window.visto || "") + t + " "; });`,
  "diario.test/modal": `document.querySelector("dialog").showModal(); document.body.style.overflow = "hidden";`,
  // Como hacen algunas webs: no baja, no se puede pulsar y el foco vuelve al aviso.
  "diario.test/capa": `document.documentElement.style.overflow = "hidden"; document.body.style.pointerEvents = "none";
    document.addEventListener("focusin", (e) => { if (!document.querySelector(".aviso").contains(e.target)) e.target.blur(); });`,
};
const pagina = (url) => {
  if (/\.js$/.test(url.pathname)) return { tipo: "text/javascript", cuerpo: "/* nada */" };
  const clave = url.hostname.replace(/^www\./, "") + url.pathname;
  return `<!doctype html><html lang="es"><title>${clave}</title><style>body{margin:0;font:16px/1.5 serif}</style>${PAGINAS[clave] || `<p>${clave}</p>`}
    <script>window.pulsado = 0; document.querySelector("#detras")?.addEventListener("click", () => window.pulsado++); ${AL_ABRIR[clave] || ""}</script>`;
};

async function puesto(permisos, opciones = {}) {
  const web = await servidor(pagina);
  const ext = conListasDePrueba(copiaDePrueba(permisos));
  const { ctx, fondo, base } = await abrirNavegador(ext, web.puerto, { ...opciones, args: [PULSAR_ICONO] });
  await espera(500);
  await fondo.evaluate(() => chrome.storage.local.set({ idioma: "es" }));
  const ir = async (url) => { const p = await ctx.newPage(); await p.goto(url).catch(() => {}); await p.waitForTimeout(150); return p; };
  const icono = async (p, url) => { const v = await pulsarIcono(ctx, base, p, url); await espera(450); return v; };
  return {
    ctx, fondo, base, ir, icono,
    guardado: () => fondo.evaluate(() => chrome.storage.local.get()),
    llego: (texto) => web.pedidos.some((p) => p.url.includes(texto)),
    olvidar: () => { web.pedidos.length = 0; },
    fin: async () => { await ctx.close(); await web.cerrar(); fs.rmSync(ext, { recursive: true, force: true }); },
  };
}

// =================================================== la ventana del icono
async function ventana() {
  const n = await puesto([]);
  const errores = [];
  const ver = (v) => v.evaluar(() => ({
    parte: document.querySelector("#parte").textContent,
    estado: document.querySelector("#estado").textContent,
    sitio: document.querySelector("#sitio").textContent,
    pausa: document.querySelector("#pausa").checked,
    apagados: [...document.querySelectorAll("main input:disabled, main button:disabled")].map((e) => e.id).join(),
    recargar: !document.querySelector("#recargar").hidden,
  }));
  const abrir = async (p, url) => { const v = await n.icono(p, url); errores.push(v.errores); return v; };
  try {
    for (const [url, dicho] of [["blog.test", "2 peticiones bloqueadas en esta página"], ["uno.test", "1 petición bloqueada en esta página"], ["limpia.test", "Nada que bloquear en esta página"]]) {
      const p = await n.ir(`http://${url}/`), v = await abrir(p), r = await ver(v);
      comprobar(r.estado === dicho && r.sitio === url, `icono: en ${url} dice «${dicho}» (${r.estado})`);
      await v.cerrar();
      await p.close();
    }

    const p = await n.ir("http://www.blog.test/");
    let v = await abrir(p);
    if (CAPTURAS) await v.capturar(path.join(CAPTURAS, "panel.png"));
    await v.pulsar("#pausa");
    let r = await ver(v);
    comprobar(r.pausa && r.sitio === "blog.test" && /^En pausa/.test(r.parte) && r.apagados === "elegir,limpios", `icono: se puede pausar el sitio (${r.parte})`);
    n.olvidar();
    comprobar(r.recargar, "icono: y ofrece recargar para ver el cambio");
    await v.pulsar("#recargar");
    await espera(500);
    comprobar(n.llego("anuncios.test/a.js") && !(await v.abierta()), "icono: al recargar en pausa pasan los anuncios y la ventana se cierra");
    await p.goto("http://noticias.blog.test/");
    v = await abrir(p);
    comprobar((await ver(v)).pausa, "icono: la pausa cuenta también en sus subdominios");
    await v.pulsar("#pausa");
    comprobar(!(await ver(v)).pausa && await n.fondo.evaluate(async () => (await chrome.declarativeNetRequest.getDynamicRules()).length) === 0, "icono: y se quita desde cualquiera de ellos");

    await v.pulsar("#global");
    r = await ver(v);
    comprobar(r.estado === "Desactivado" && r.apagados === "pausa,ocultar,cookies,youtube,elegir,limpios" && /^Guardia en descanso/.test(r.parte), `icono: con el bloqueo apagado no se ofrece lo que no haría nada (${r.apagados})`);
    comprobar(await n.fondo.evaluate(async () => (await chrome.declarativeNetRequest.getEnabledRulesets()).length) === 0, "icono: y se apagan todas las reglas");
    await v.pulsar("#global");
    comprobar(await n.fondo.evaluate(async () => (await chrome.declarativeNetRequest.getEnabledRulesets()).length) === 5, "icono: al encenderlo vuelven");
    await v.cerrar();

    for (const [url, frase] of [["http://peligrosa.test/", "Cerré esta página: está en la lista de peligrosas."], ["http://trampa.test/", "Cerré esta página: solo sirve para la publicidad."]]) {
      const q = await n.ir(url), w = await abrir(q, url);
      r = await ver(w);
      comprobar(r.parte === frase, `icono: ${frase}`);
      if (CAPTURAS) await w.capturar(path.join(CAPTURAS, `panel-${new URL(url).hostname}.png`));
      n.olvidar();
      await w.pulsar("#pausa");
      await espera(700);
      comprobar(n.llego(url) && !(await w.abierta()), "icono: si la pausas, entra");
      await q.close();
    }
    const interna = await n.ir(n.base + "correo/demo.html");
    v = await abrir(interna);
    r = await ver(v);
    comprobar(r.sitio === "No disponible en esta página" && /pausa/.test(r.apagados) && /elegir/.test(r.apagados), "icono: en las páginas del navegador no ofrece tocar nada");
    await v.cerrar();

    // Chrome no enseña más de 800 × 600: todo tiene que caber, en los dos idiomas.
    await n.fondo.evaluate(() => chrome.storage.local.set({ ocultos: { "blog.test": [".a", ".b", "@desplazar"] }, correoConfiables: ["ana@uno.example", "luis@dos.example"] }));
    await p.goto("http://blog.test/");
    for (const idioma of ["es", "en"]) {
      await n.fondo.evaluate((x) => chrome.storage.local.set({ idioma: x }), idioma);
      v = await abrir(p);
      const cabe = () => v.evaluar(() => ({ ancho: innerWidth, alto: innerHeight, sobra: Math.max(document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollWidth - innerWidth), parte: document.querySelector("#parte").getBoundingClientRect().height }));
      const uno = await cabe();
      comprobar(uno.alto <= 600 && uno.sobra <= 0 && uno.parte < 40, `icono: cabe entera, también con cosas ocultas a mano (${idioma}: ${uno.ancho} × ${uno.alto})`);
      if (idioma === "es") comprobar(await v.evaluar(() => document.querySelector("#a-mano").textContent) === "2 cosas ocultas a mano aquíVolver a mostrar", "icono: cuenta lo oculto a mano en este sitio");
      await v.pulsar("#pausa");
      await v.pulsar("#vaciar");
      await espera(200);
      const dos = await cabe();
      comprobar(dos.alto <= 600 && dos.sobra <= 0, `icono: y en pausa, con la pregunta de vaciar la lista (${idioma}: ${dos.ancho} × ${dos.alto})`);
      if (CAPTURAS) await v.capturar(path.join(CAPTURAS, `panel-lleno-${idioma}.png`));
      await v.pulsar("#pausa");
      await v.cerrar();
    }
    comprobar(errores.flat().length === 0, `icono: sin errores (${errores.flat().join(" | ").slice(0, 300)})`);
  } finally { await n.fin(); }
}

// ============================================ «Ocultar algo de esta página»
async function selector() {
  const n = await puesto(["*://diario.test/*", "*://*.diario.test/*"]);
  const errores = [];
  try {
    const p = await n.ctx.newPage();
    p.on("pageerror", (e) => errores.push(e.message));
    const abrir = async (url) => {
      if (url) { await p.goto(url); await p.waitForTimeout(150); }
      const v = await n.icono(p);
      await v.pulsar("#elegir");
      await espera(450);
      const sigue = await v.abierta();
      await p.bringToFront();
      return sigue;
    };
    const abierto = () => p.evaluate(() => !!document.querySelector("centinela-elegir"));
    const seVe = (s) => p.evaluate((x) => document.querySelector(x).checkVisibility(), s);
    const ocultos = async () => (await n.guardado()).ocultos?.["diario.test"] || [];
    const teclas = async (...t) => { for (const x of t) { await p.keyboard.press(x); await p.waitForTimeout(120); } };
    const senalar = async (s) => { const c = await p.locator(s).first().boundingBox(); await p.mouse.move(c.x + c.width / 2, c.y + c.height / 2); await p.waitForTimeout(80); await p.mouse.click(c.x + c.width / 2, c.y + c.height / 2); await p.waitForTimeout(200); };
    const olvidar = () => n.fondo.evaluate(() => chrome.storage.local.remove("ocultos"));

    comprobar(!(await abrir("http://diario.test/")) && await abierto(), "selector: se abre en la página y la ventana del icono se cierra");
    comprobar(await p.evaluate(() => document.querySelector("centinela-elegir").shadowRoot) === null, "selector: la web no puede mirar dentro");
    await senalar(".promo");
    if (CAPTURAS) await p.screenshot({ path: path.join(CAPTURAS, "elegir.png") });
    comprobar(p.url() === "http://diario.test/" && await seVe(".promo"), "selector: señalar no sigue el enlace ni oculta nada todavía");
    await teclas("Enter");
    comprobar(igual(await ocultos(), [".lateral"]) && !(await seVe(".lateral")), `selector: oculta la caja entera, no solo lo de dentro (${await ocultos()})`);
    await teclas("Tab", "Tab", "Enter");
    comprobar(await seVe(".lateral") && (await ocultos()).length === 0, "selector: «Deshacer» lo devuelve y lo olvida");

    await senalar("article .tarjeta");
    await teclas("Shift+Tab", "Space", "Tab", "Enter");
    comprobar(igual(await ocultos(), ["div.tarjeta.recomendado"]) && await p.evaluate(() => [...document.querySelectorAll(".tarjeta")].every((e) => !e.checkVisibility())), "selector: también oculta los que se le parecen, si lo pides");
    await teclas("Tab", "Enter");
    await senalar("section div:nth-child(2)");
    await teclas("Enter");
    const camino = (await ocultos())[1];
    comprobar(camino && !/css-|r4nd|active/.test(camino), `selector: no se fía de los nombres que cambian solos (${camino})`);
    await teclas("Tab", "Enter");
    await senalar("article p");
    await teclas("ArrowUp", "ArrowDown", "ArrowUp");
    await teclas("Escape");
    comprobar(!(await abierto()) && (await ocultos()).length === 2 && await seVe("article"), "selector: Esc lo cierra sin ocultar lo que estabas mirando");
    comprobar(!(await p.evaluate(() => window.visto)), `selector: la web no se entera de lo que haces en él (${await p.evaluate(() => window.visto || "")})`);
    await p.goto("http://www.diario.test/");
    await p.waitForTimeout(300);
    comprobar(!(await seVe(".tarjeta")) && !(await p.evaluate(() => document.querySelectorAll("section div")[1].checkVisibility())) && await p.evaluate(() => document.querySelectorAll("section div")[0].checkVisibility()) && await seVe(".promo"), "selector: al volver sigue oculto eso y solo eso");
    comprobar(await p.evaluate(() => document.adoptedStyleSheets.length) === 0, "selector: y la web no encuentra ninguna hoja que no sea suya");
    const v = await n.icono(p);
    await v.pulsar("#mostrar");
    await v.pulsar("#recargar");
    await espera(500);
    comprobar(await seVe(".tarjeta") && (await ocultos()).length === 0, "selector: «Volver a mostrar» lo trae todo de vuelta");

    // Los avisos que tapan la página la dejan sujeta: hay que soltarla.
    const libre = async () => {
      await p.evaluate(() => { scrollTo(0, 0); document.querySelector("#detras").style.cssText = "position:absolute;left:0;top:0"; });
      await p.mouse.click(20, 12);
      await p.mouse.wheel(0, 100);
      await p.waitForTimeout(300);
      return p.evaluate(() => window.pulsado === 1 && scrollY > 0);
    };
    for (const [cual, dentro, esperado] of [["modal", "dialog p", [".boletin", "@desplazar"]], ["capa", ".aviso p", [".aviso-registro", "@desplazar", "@pulsar"]]]) {
      await olvidar();
      await abrir(`http://diario.test/${cual}`);
      await senalar(dentro);
      if (CAPTURAS) await p.screenshot({ path: path.join(CAPTURAS, `elegir-${cual}.png`) });
      await teclas("Enter");
      const hay = await ocultos();
      comprobar(igual(hay, esperado), `selector: de un aviso que tapa la página se toma el aviso entero (${cual}: ${hay})`);
      await teclas("Enter");
      comprobar(!(await abierto()) && await libre(), `selector: y la página vuelve a bajar y a responder (${cual})`);
      await p.goto(`http://diario.test/${cual}`);
      await p.waitForTimeout(300);
      comprobar(!(await seVe(dentro)) && await libre(), `selector: también al volver otro día (${cual})`);
    }
    await olvidar();
    await abrir("http://diario.test/modal");
    await senalar("dialog p");
    await teclas("Enter", "Tab", "Tab", "Enter");
    comprobar(await seVe("dialog") && await p.evaluate(() => document.querySelector("dialog").open) && await abierto(), "selector: «Deshacer» devuelve también esa ventana");
    await teclas("Escape");
    comprobar(await p.evaluate(() => !document.querySelector("centinela-elegir") && document.adoptedStyleSheets.length === 0), "selector: al cerrarlo no deja nada en la página");
    comprobar(errores.length === 0, `selector: sin errores en la página (${errores.join(" | ")})`);
  } finally { await n.fin(); }
}

// ======================================================= el puesto de mando
async function mando() {
  const n = await puesto(["<all_urls>"], { viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const m = await puesto(["<all_urls>"]);
  const errores = [];
  const vigilar = (p) => { p.on("pageerror", (e) => errores.push(e.message)); p.on("console", (x) => { if (x.type() === "error") errores.push(x.text()); }); return p; };
  try {
    const p = vigilar(n.ctx.pages().find((x) => x.url() === n.base + "opciones.html#bienvenida"));
    const texto = (s) => p.locator(s).evaluate((e) => e.textContent);
    await p.waitForTimeout(200);
    comprobar(await texto("#titulo") === "Ya está de guardia" && await p.locator("#fijar").isVisible(), "mando: recién instalada da la bienvenida y dice cómo fijar el icono");
    const estados = () => p.evaluate(() => Object.fromEntries([...document.querySelectorAll("input[role=switch]")].map((e) => [e.id, e.checked])));
    await n.fondo.evaluate(() => chrome.storage.local.set({ ocultar: false }));
    await p.waitForTimeout(250);
    comprobar(igual(await estados(), { global: true, emergentes: true, peligrosos: true, ocultar: false, youtube: false, cookies: false, enlaces: false, correo: false, limpios: true }), "mando: lo que pide permiso viene apagado");
    for (const id of ["enlaces", "cookies", "peligrosos"]) await p.locator("#" + id).click();
    await p.waitForTimeout(400);
    const reglas = () => n.fondo.evaluate(async () => (await chrome.declarativeNetRequest.getEnabledRulesets()).sort().join());
    comprobar(await reglas() === "anuncios,cookies,emergentes,enlaces,rastreadores,regionales", `mando: los interruptores encienden y apagan lo suyo (${await reglas()})`);

    await p.fill("#nueva", "esto no es un sitio");
    await p.press("#nueva", "Enter");
    comprobar(await p.locator("#nueva-mal").innerText() !== "" && await p.getAttribute("#nueva", "aria-invalid") === "true", "mando: si lo que escribes no es un sitio, lo dice");
    for (const t of ["https://www.Banco.example/clientes?x=1", "tienda.example", "ñandú.example"]) { await p.fill("#nueva", t); await p.press("#nueva", "Enter"); await p.waitForTimeout(200); }
    const enPausa = () => n.fondo.evaluate(async () => (await chrome.declarativeNetRequest.getDynamicRules()).map((r) => r.condition.requestDomains[0]).sort().join());
    comprobar(await enPausa() === "banco.example,tienda.example,xn--and-6ma2c.example", `mando: pausa un sitio por su nombre o por su dirección entera (${await enPausa()})`);
    await p.locator("#pausas li", { hasText: "tienda.example" }).locator("button").click();
    await p.waitForTimeout(250);
    comprobar(!/tienda/.test(await enPausa()) && !/tienda/.test(await texto("#pausas")), "mando: y lo quita de la lista");

    await n.fondo.evaluate(() => chrome.storage.local.set({ ocultos: { "diario.example": [".a", ".b", "@desplazar"], "foro.example": ["#c"] }, correoConfiables: ["ana@uno.example", "luis@dos.example"], ajustes: { tema: "noche", fondo: true, opacidad: 0.94 } }));
    await p.waitForTimeout(400);
    comprobar(/diario\.example · 2 cosas/.test(await texto("#ocultos")) && /foro\.example · 1 cosa/.test(await texto("#ocultos")), "mando: enseña lo oculto a mano, sitio por sitio, en cuanto cambia");
    await p.locator("#confiables li", { hasText: "luis@" }).locator("button").click();
    await p.waitForTimeout(250);
    comprobar(igual((await n.guardado()).correoConfiables, ["ana@uno.example"]), "mando: se puede quitar un remitente de confianza");
    comprobar(await p.locator("#listas tr").count() === 6 && /días|2026/.test(await texto("#edad")), `mando: cada lista con su fecha y su revisión (${await texto("#edad")})`);

    // La copia: se guarda en un navegador y se recupera en otro recién puesto.
    const [bajada] = await Promise.all([p.waitForEvent("download"), p.locator("#guardar").click()]);
    const copia = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "centinela-copia-")), "copia.json");
    await bajada.saveAs(copia);
    const c = JSON.parse(fs.readFileSync(copia, "utf8"));
    comprobar(/^centinela-\d{4}-\d\d-\d\d\.json$/.test(bajada.suggestedFilename()) && igual(c.pausas, ["banco.example", "xn--and-6ma2c.example"]) && c.peligrosos === false && c.emergentes === true && igual(c.confiables, ["ana@uno.example"]), "mando: guarda tus decisiones en un archivo");
    const q = vigilar(m.ctx.pages().find((x) => x.url().startsWith(m.base)));
    await m.fondo.evaluate(() => chrome.storage.local.set({ ocultos: { "foro.example": [".mio"] }, correoConfiables: ["eva@tres.example"] }));
    await q.setInputFiles("#recuperar", copia);
    await q.waitForTimeout(500);
    const g = await m.guardado();
    comprobar(igual(g.ocultos, { "foro.example": [".mio", "#c"], "diario.example": [".a", ".b", "@desplazar"] }) && igual(g.correoConfiables, ["eva@tres.example", "ana@uno.example"]) && g.peligrosos === false && g.ajustes?.tema === "noche", "mando: en otro equipo se suma a lo que ya había, sin borrar nada");
    comprobar(await m.fondo.evaluate(async () => (await chrome.declarativeNetRequest.getDynamicRules()).length) === 2 && !g.cookies && !g.enlaces, "mando: con los sitios en pausa, y sin encender lo que pide permiso");
    const mala = path.join(path.dirname(copia), "mala.json");
    fs.writeFileSync(mala, '{"centinela":"1.6.0","pausas":["a b","ok.example"],"ocultos":{"x.example":["a{}","@import url(x)",7],"../y":[".z"]},"confiables":["no"],"idioma":"fr"}');
    await q.setInputFiles("#recuperar", mala);
    await q.waitForTimeout(400);
    const h = await m.guardado();
    comprobar(igual(h.ocultos, g.ocultos) && h.idioma === "es" && await m.fondo.evaluate(async () => (await chrome.declarativeNetRequest.getDynamicRules()).length) === 3, "mando: de una copia estropeada solo toma lo que tiene buena forma");
    fs.writeFileSync(mala, "hola");
    await q.setInputFiles("#recuperar", mala);
    await q.waitForTimeout(300);
    comprobar(/no es una copia|no parece|No pude/i.test(await q.locator("body").innerText()), "mando: y si no es una copia, lo dice");

    await p.goto("about:blank");
    await p.goto(n.base + "opciones.html");
    await p.waitForTimeout(250);
    comprobar(await texto("#titulo") === "Puesto de mando" && !(await p.locator("#fijar").isVisible()), "mando: abierto desde el icono, sin bienvenida");
    for (const [ancho, idioma, tema] of [[1280, "es", "dia"], [1280, "en", "noche"], [390, "es", "noche"], [390, "en", "dia"]]) {
      await n.fondo.evaluate(([x, t]) => chrome.storage.local.set({ idioma: x, ajustes: { tema: t, fondo: true, opacidad: 0.94 } }), [idioma, tema]);
      await p.setViewportSize({ width: ancho, height: 900 });
      await p.waitForTimeout(350);
      const r = await p.evaluate(() => ({ sobra: document.documentElement.scrollWidth - innerWidth, vacios: [...document.querySelectorAll("[data-t]")].filter((e) => !e.textContent.trim()).length, lengua: document.documentElement.lang }));
      comprobar(r.sobra <= 0 && r.vacios === 0 && r.lengua === idioma, `mando: a ${ancho} px, en «${idioma}» y de ${tema === "dia" ? "día" : "noche"}, nada se sale ni falta`);
      if (CAPTURAS) await p.screenshot({ path: path.join(CAPTURAS, `mando-${ancho}-${idioma}.png`), fullPage: true });
    }
    comprobar(errores.length === 0, `mando: sin errores (${errores.join(" | ").slice(0, 300)})`);
  } finally { await n.fin(); await m.fin(); }
}

(async () => {
  if (CAPTURAS) fs.mkdirSync(CAPTURAS, { recursive: true });
  // Cada parte tiene su navegador: van a la vez.
  await Promise.all([ventana, selector, mando].map((f) => f().catch((e) => comprobar(false, `${f.name}: ${e.stack.split("\n").slice(0, 3).join(" ")}`))));
  cerrar();
})().catch((e) => { console.error(e); process.exit(1); });
