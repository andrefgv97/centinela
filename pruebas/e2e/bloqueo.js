// Prueba del bloqueo, la ocultación, las pausas y los enlaces sin rastreo en un
// Chromium real. Todas las webs son de mentira y viven en este equipo.
//
// Primero carga la extensión tal cual, para ver que Chrome acepta todas sus
// reglas. Después sustituye las listas por las de pruebas/listas, inventadas y
// convertidas con el mismo conversor, donde se sabe qué tiene que pasar en cada
// web aunque las listas de verdad cambien.
//
//   node pruebas/e2e/bloqueo.js
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { espera, hasta, marcador, copiaDePrueba, conListasDePrueba, servidor, abrirNavegador } = require("./ayuda.js");

const { comprobar, cerrar } = marcador();
const DE_FABRICA = ["anuncios", "emergentes", "peligrosos", "rastreadores", "regionales"];

// Las webs simuladas, por dominio (y ruta, cuando importa).
const caja = (id, clase, texto = "contenido") => `<div id="${id}" class="${clase}">${texto}</div>`;
const COMUN = caja("generico", "anuncio-generico") + caja("sensible", "anuncio-sensible") + caja("noticia", "noticia", "una noticia") + caja("cookies", "aviso-de-cookies");
const WEBS = {
  "blog.test": `${COMUN}
    <img src="http://anuncios.test/a.png"><img src="/banner-publicitario/1.png"><img src="/foto.png">
    <script src="http://anuncios.test/permitido.js"></script><script src="http://anuncios.test/abierto.js"></script>
    <script src="http://rastreador.test/r.js"></script><script src="http://anulada.test/x.js"></script>
    <script src="http://regla-regex.test/abcd.js"></script><script src="http://regla-regex.test/abc.js"></script>
    <script src="http://ads.entrega.test/x.js"></script><script src="http://entrega.test/x.js"></script>
    <script src="http://anuncios-es.test/x.js"></script><script src="/propio.js"></script>`,
  "con-permiso.test": `${COMUN}<script src="http://anuncios.test/permitido.js"></script>`,
  "propio.test": `<style>.anuncio-propio{display:block!important}</style>${COMUN}${caja("propio", "anuncio-propio")}${caja("compartido", "anuncio-compartido")}${caja("salvo", "anuncio-salvo")}${caja("es", "anuncio-es")}<a id="enlace" href="http://anunciante.test/x">marca</a>${caja("cookies-propio", "cookies-propio")}`,
  "texto.test": `<h1>Portada</h1>
    ${caja("patro", "tarjeta", "<span>Patrocinado</span> una marca")}${caja("normal", "tarjeta", "una noticia")}
    <div id="bloque" class="bloque"><p class="titulo">PUBLICIDAD</p>algo</div><div id="bloque-normal" class="bloque"><p class="titulo">Publicidad engañosa: qué hacer</p></div>
    <div id="columna" class="columna"><p class="aviso">Anuncio</p></div><div id="columna-normal" class="columna"><section><p class="aviso">Anuncio</p></section></div>
    ${caja("nota", "nota", "compra ya")}${caja("nota-normal", "nota", "una noticia")}`,
  "estilo.test": `<style>.contenido{padding-top:90px}</style><div id="contenido" class="contenido">texto</div>${caja("guardia", "anuncio-guardia")}`,
};
WEBS["salvo.propio.test"] = WEBS["www.propio.test"] = WEBS["propio.test"];
for (const d of ["con-excepcion.test", "sin-genericos.test", "sin-nada.test", "sin-genericos-en-ruta.test"]) WEBS[d] = COMUN + caja("propio", "anuncio-propio");
for (const d of ["entidad.com", "entidad.com.mx", "www.entidad.es", "entidad.otra.com"]) WEBS[d] = caja("entidad", "anuncio-entidad");
WEBS["marco.test"] = `<iframe src="http://propio.test/"></iframe>`;

(async () => {
  const web = await servidor((url) => {
    if (/\.js$/.test(url.pathname)) return { tipo: "text/javascript", cuerpo: "/* nada */" };
    if (/\.(?:png|gif)$/.test(url.pathname)) return { tipo: "image/gif", cuerpo: "" };
    return `<!doctype html><html lang="es"><title>${url.hostname}</title>${WEBS[url.hostname] || `<p>${url.hostname}</p>`}`;
  });
  const llego = (texto, desde = 0) => web.pedidos.slice(desde).some((p) => p.url.includes(texto));

  // ================================================== la extensión tal cual
  {
    const ext = copiaDePrueba();
    const { ctx, base } = await abrirNavegador(ext, web.puerto);
    try {
      const bienvenidas = () => ctx.pages().filter((p) => p.url() === base + "opciones.html#bienvenida").length;
      await hasta(bienvenidas);
      await espera(300);
      comprobar(bienvenidas() === 1, "al instalarla se abre la puesta a punto, una vez");
      const panel = await ctx.newPage();
      await panel.goto(base + "panel.html");
      const r = await panel.evaluate(async () => ({
        activas: (await chrome.declarativeNetRequest.getEnabledRulesets()).sort(),
        quedan: await chrome.declarativeNetRequest.getAvailableStaticRuleCount(),
        scripts: (await chrome.scripting.getRegisteredContentScripts()).length,
        permisos: await chrome.permissions.getAll(),
        guardado: await chrome.storage.local.get(),
      }));
      const total = DE_FABRICA.reduce((n, c) => n + JSON.parse(fs.readFileSync(path.join(ext, "reglas", c + ".json"), "utf8")).length, 0);
      comprobar(r.activas.join() === DE_FABRICA.join(), `de fábrica: ${r.activas.join(", ")}`);
      comprobar(330000 - r.quedan === total, `Chrome acepta las ${total.toLocaleString("es")} reglas de fábrica, sin saltarse ninguna`);
      comprobar(r.scripts === 0 && r.permisos.origins.length === 0, "sin pedir permiso para ninguna web y sin tocar ninguna página");
      comprobar(r.guardado.bloqueo === true && r.guardado.ocultar === false, "la ocultación viene apagada: hace falta un permiso que solo das tú");
      for (const c of ["cookies", "enlaces", "youtube"]) {
        const n = JSON.parse(fs.readFileSync(path.join(ext, "reglas", c + ".json"), "utf8")).length;
        const antes = await panel.evaluate(() => chrome.declarativeNetRequest.getAvailableStaticRuleCount());
        const despues = await panel.evaluate(async (x) => { await chrome.declarativeNetRequest.updateEnabledRulesets({ enableRulesetIds: [x] }); return chrome.declarativeNetRequest.getAvailableStaticRuleCount(); }, c);
        comprobar(antes - despues === n, `y las ${n.toLocaleString("es")} de «${c}» si se enciende`);
      }
    } finally { await ctx.close(); fs.rmSync(ext, { recursive: true, force: true }); }
  }

  // ===================================================== con listas de prueba
  const ext = conListasDePrueba(copiaDePrueba(["<all_urls>"]));
  const { ctx, base } = await abrirNavegador(ext, web.puerto);
  try {
    const panel = await ctx.newPage();
    await panel.goto(base + "panel.html");
    const comun = (f, ...args) => panel.evaluate(async ([f, args]) => { const m = await import("./comun.js"); return m[f](...args); }, [f, args]);
    const registrados = () => panel.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).map((s) => s.id).sort().join());
    const abrir = async (url) => {
      const p = await ctx.newPage();
      const r = await p.goto(url).then(() => "abre", (e) => (/net::(\w+)/.exec(e.message) || [0, e.message])[1]);
      await p.waitForTimeout(150);
      return [p, r];
    };
    // Los elementos de la página que no se ven, por su id.
    const ocultos = (marco) => marco.evaluate(() => [...document.querySelectorAll("[id]")].filter((e) => !e.checkVisibility()).map((e) => e.id).sort().join());
    const revisar = async (url, esperado, texto) => {
      const [p] = await abrir(url);
      const hay = await ocultos(p);
      comprobar(hay === esperado, `${texto}${hay === esperado ? "" : ` (oculto: ${hay || "nada"}; tocaba: ${esperado || "nada"})`}`);
      return p;
    };
    await comun("guardarModulo", "ocultar", false);

    // --------------------------------------------------------- lo de la red
    {
      const [p] = await abrir("http://blog.test/");
      comprobar(llego("blog.test/foto.png") && llego("blog.test/propio.js") && llego("anulada.test/x.js") && llego("regla-regex.test/abc.js"), "lo que no es publicidad carga, también lo que una lista bloqueaba y otra corrigió");
      comprobar(!llego("anuncios.test/a.png") && !llego("banner-publicitario") && !llego("rastreador.test") && !llego("anuncios-es.test") && !llego("abcd.js") && !llego("ads.entrega.test"), "anuncios y rastreadores no llegan a pedirse");
      comprobar(llego("//entrega.test/x.js"), "una regla con $to solo toca su dominio");
      comprobar(!llego("permitido.js") && !llego("abierto.js"), "las excepciones de una web no valen en otra, ni las que abrirían un dominio bloqueado en todas partes");
      await p.close();
      const [q] = await abrir("http://con-permiso.test/");
      comprobar(llego("permitido.js"), "y en su web, sí");
      await q.close();
    }

    // ------------------------------------------------------ lo que se oculta
    await (await revisar("http://propio.test/", "", "con «Ocultar anuncios» apagado no se toca ninguna página")).close();
    await comun("guardarModulo", "ocultar", true);
    comprobar(await registrados() === "ocultar-genericos,ocultar-sensibles,ocultar-sitios", "al encenderlo se registran sus tres scripts");
    await (await revisar("http://blog.test/", "generico,sensible", "lo genérico se oculta en cualquier web y la noticia sigue")).close();
    {
      const p = await revisar("http://propio.test/", "compartido,enlace,es,generico,propio,salvo,sensible", "lo propio de una web se oculta aunque la web insista con !important");
      comprobar(await p.evaluate(() => document.adoptedStyleSheets.length + document.querySelectorAll("style").length) === 1, "la web no encuentra ninguna hoja que no sea suya");
      await p.close();
    }
    await (await revisar("http://www.propio.test/", "compartido,enlace,es,generico,propio,salvo,sensible", "también en sus subdominios")).close();
    await (await revisar("http://salvo.propio.test/", "compartido,enlace,es,generico,propio,sensible", "menos en el que la lista exceptúa")).close();
    await (await revisar("http://con-excepcion.test/", "generico", "una excepción quita solo lo suyo")).close();
    await (await revisar("http://sin-genericos.test/", "", "donde la lista dice que lo genérico estorba, no se aplica")).close();
    await (await revisar("http://sin-genericos-en-ruta.test/visor/1", "", "tampoco en la ruta concreta que diga")).close();
    await (await revisar("http://sin-genericos-en-ruta.test/otra", "generico,sensible", "y sí en las demás de esa web")).close();
    await (await revisar("http://sin-nada.test/", "", "y donde dice que no se oculte nada, no se oculta nada")).close();
    for (const d of ["entidad.com", "entidad.com.mx", "www.entidad.es"]) await (await revisar(`http://${d}/`, "entidad", `«entidad.*» vale para ${d}`)).close();
    await (await revisar("http://entidad.otra.com/", "", "pero no para un sitio que solo se le parece")).close();
    {
      const [p] = await abrir("http://marco.test/");
      comprobar(await ocultos(p.frames()[1]) === "compartido,enlace,es,generico,propio,salvo,sensible", "y dentro de los marcos de otra web, lo suyo");
      await p.close();
    }
    {
      const p = await revisar("http://estilo.test/", "guardia", "las reglas de estilo de AdGuard también");
      comprobar(await p.evaluate(() => getComputedStyle(document.querySelector("#contenido")).paddingTop) === "0px", "y las que recolocan la página sin ocultar nada");
      await p.close();
    }
    {
      const p = await revisar("http://texto.test/", "bloque,columna,nota,patro", "lo que solo se reconoce por su texto se oculta, y lo que se le parece no");
      await p.evaluate(() => {
        document.body.insertAdjacentHTML("beforeend", "<div id='tarde' class='tarjeta'>Patrocinado: otra marca</div>");
        document.querySelector("#patro").textContent = "una noticia";
      });
      await p.waitForTimeout(1200);
      comprobar(await ocultos(p) === "bloque,columna,nota,tarde", "también si llega después; y un hueco reaprovechado para una noticia vuelve a verse");
      await p.close();
    }

    // --------------------------------------------------- avisos de cookies
    await comun("guardarModulo", "cookies", true);
    await (await revisar("http://propio.test/", "compartido,cookies,cookies-propio,enlace,es,generico,propio,salvo,sensible", "los avisos de cookies se ocultan si lo pides")).close();
    await comun("guardarModulo", "ocultar", false);
    await (await revisar("http://propio.test/", "cookies,cookies-propio", "y sin ocultar anuncios, solo ellos")).close();
    await comun("guardarModulo", "ocultar", true);
    await comun("guardarModulo", "cookies", false);

    // ------------------------------------- emergentes, trampas y peligrosas
    {
      const [p] = await abrir("http://mi-blog.com/");   // «.test» no es una terminación de verdad
      const abrirDesde = async (codigo) => {
        const n = web.pedidos.length;
        const [nueva] = await Promise.all([ctx.waitForEvent("page"), p.evaluate(codigo)]);
        await espera(500);
        await nueva.close();
        return web.pedidos.slice(n).map((x) => x.host).join();
      };
      comprobar(await abrirDesde(`window.open("http://emergente.test/oferta"), 0`) === "", "una ventana emergente de publicidad no llega a cargar");
      comprobar((await abrirDesde(`window.open("http://otro-blog.test/"), 0`)).includes("otro-blog.test"), "las demás ventanas que abre una web, sí");
      await comun("pausarSitio", "mi-blog.com", true);
      comprobar((await abrirDesde(`window.open("http://emergente.test/oferta"), 0`)).includes("emergente.test"), "a un sitio en pausa no se le corta ninguna ventana");
      comprobar(await abrirDesde(`window.open("http://peligrosa.test/"), 0`) === "", "salvo que sea una página peligrosa");
      await comun("pausarSitio", "mi-blog.com", false);
      comprobar(await abrirDesde(`window.open("http://emergente.test/oferta"), 0`) === "", "y al quitarle la pausa, se le vuelven a cortar");
      await p.close();
      for (const [url, esperado, texto] of [
        ["http://emergente.test/", "abre", "escribiendo tú esa dirección, se abre"],
        ["http://trampa.test/", "ERR_BLOCKED_BY_CLIENT", "una página trampa no se abre"],
        ["http://peligrosa.test/", "ERR_BLOCKED_BY_CLIENT", "ni una página peligrosa conocida"],
        ["http://descarga.test/virus/1", "ERR_BLOCKED_BY_CLIENT", "ni la parte peligrosa de una web"],
        ["http://descarga.test/", "abre", "el resto de esa web, sí"],
      ]) {
        const [q, r] = await abrir(url);
        comprobar(r === esperado, `${texto}${r === esperado ? "" : ` (${r})`}`);
        await q.close();
      }
      await comun("pausarSitio", "peligrosa.test", true);
      let [q, r] = await abrir("http://peligrosa.test/");
      comprobar(r === "abre", "si decides entrar, basta con pausar ese sitio");
      await q.close();
      await comun("pausarSitio", "peligrosa.test", false);
      await comun("activarProteccion", "peligrosos", false);
      [q, r] = await abrir("http://peligrosa.test/");
      comprobar(r === "abre", "y se puede apagar esa protección entera");
      await q.close();
      await comun("activarProteccion", "peligrosos", true);
      [q, r] = await abrir("http://peligrosa.test/");
      comprobar(r === "ERR_BLOCKED_BY_CLIENT", "y volver a encenderla");
      await q.close();
    }

    // --------------------------------------------- pausas y el interruptor
    {
      const n = web.pedidos.length;
      await comun("pausarSitio", "propio.test", true);
      await (await revisar("http://www.propio.test/", "", "en un sitio en pausa no se oculta nada")).close();
      await comun("pausarSitio", "blog.test", true);
      await (await revisar("http://blog.test/", "", "ni en otro que pauses después")).close();
      comprobar(llego("anuncios.test/a.png", n) && llego("rastreador.test", n), "ni se bloquea nada");
      // Sin pestaña, Chrome no sabe de la pausa: es lo que pasa cuando una página se adelanta.
      const decide = (initiator) => panel.evaluate(async (initiator) => (await chrome.declarativeNetRequest.testMatchOutcome({ url: "http://anuncios.test/a.png", type: "image", initiator })).matchedRules.map((r) => r.rulesetId).join(), initiator);
      comprobar(await decide("http://blog.test") === "_dynamic" && await decide("http://otro-blog.test") === "anuncios", "tampoco si la página pide algo antes de que Chrome sepa que está en pausa");
      comprobar((await comun("sitiosEnPausa")).map((s) => s.dominio).sort().join() === "blog.test,propio.test", "los sitios en pausa se pueden listar");
      await comun("pausarSitio", "propio.test", false);
      await comun("pausarSitio", "blog.test", false);
      await (await revisar("http://propio.test/", "compartido,enlace,es,generico,propio,salvo,sensible", "al quitar la pausa, vuelve")).close();
      const m = web.pedidos.length;
      await comun("activarBloqueo", false);
      await (await revisar("http://blog.test/", "", "con el bloqueo apagado no se oculta nada")).close();
      comprobar(llego("anuncios.test/a.png", m) && await registrados() === "", "ni se bloquea, ni queda ningún script");
      await comun("activarBloqueo", true);
      comprobar(await registrados() === "ocultar-genericos,ocultar-sensibles,ocultar-sitios", "al encenderlo vuelve todo como estaba");
    }

    // -------------------------------------------- cambiar de idea deprisa
    {
      const deprisa = (f, ...veces) => panel.evaluate(async ([f, veces]) => { const m = await import("./comun.js"); await Promise.all(veces.map((args) => m[f](...args))); }, [f, veces]);
      await deprisa("guardarModulo", ["ocultar", false], ["ocultar", true], ["cookies", true], ["ocultar", false]);
      comprobar(await registrados() === "cookies-genericos,cookies-sensibles,ocultar-sitios", "si cambias varias cosas sin esperar, queda lo último que elegiste");
      await deprisa("guardarModulo", ["cookies", false], ["ocultar", true]);
      await deprisa("pausarSitio", ["uno.test", true], ["dos.test", true], ["uno.test", true], ["tres.test", true]);
      comprobar((await comun("sitiosEnPausa")).map((s) => s.dominio).sort().join() === "dos.test,tres.test,uno.test", "y ningún sitio que pauses se pierde");
      await deprisa("pausarSitio", ["uno.test", false], ["dos.test", false], ["tres.test", false]);
      comprobar((await comun("sitiosEnPausa")).length === 0 && await registrados() === "ocultar-genericos,ocultar-sensibles,ocultar-sitios", "ni sigue en pausa el que quites");
    }

    // ------------------------------------------------- enlaces sin rastreo
    {
      const limpio = async (de, a, texto) => {
        const n = web.pedidos.length;
        const [p] = await abrir(de);
        // Chrome 120 deja un «?» al final si quita todos los parámetros.
        const [url, pedida] = [p.url(), web.pedidos[n].url].map((x) => x.replace(/\?$/, ""));
        comprobar(url === a && pedida === a.split("#")[0], `${texto}${url === a ? "" : ` (${url})`}`);
        await p.close();
      };
      await comun("guardarModulo", "enlaces", true);
      await limpio("http://otro-blog.test/nota?id=7&utm_source=correo&fbclid=abc&b=2&gclid=1#parte", "http://otro-blog.test/nota?id=7&b=2#parte", "los enlaces se abren sin rastreo, y lo demás queda igual");
      await limpio("http://youtu.be/abc?t=30&si=rastro", "http://youtu.be/abc?t=30", "el rastro propio de cada sitio también se quita");
      await limpio("http://otro-blog.test/buscar?si=1&s=zapatos&t=2", "http://otro-blog.test/buscar?si=1&s=zapatos&t=2", "sin tocar en otros sitios lo que allí significa algo");
      await limpio("http://x.com/ana/status/123?s=20&t=abc", "http://x.com/ana/status/123", "en X, solo en las publicaciones");
      await limpio("http://x.com/search?s=20&q=hola", "http://x.com/search?s=20&q=hola", "y no en sus búsquedas");
      await limpio("http://amazon.com.mx/dp/B0?tag=ana-20&pf_rd_r=1&th=1", "http://amazon.com.mx/dp/B0?tag=ana-20&th=1", "en Amazon se respetan el afiliado y la variante del producto");
      comprobar(await registrados() === "ocultar-genericos,ocultar-sensibles,ocultar-sitios", "limpiar enlaces no añade ningún script a las páginas");
      await comun("pausarSitio", "otro-blog.test", true);
      await limpio("http://otro-blog.test/?utm_source=a", "http://otro-blog.test/?utm_source=a", "ni toca los de un sitio en pausa");
      await comun("pausarSitio", "otro-blog.test", false);
    }
  } finally {
    await ctx.close();
    await web.cerrar();
    fs.rmSync(ext, { recursive: true, force: true });
  }
  cerrar();
})().catch((e) => { console.error(e); process.exit(1); });
