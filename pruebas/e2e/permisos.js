// Los permisos, contestando a la pregunta de Chrome de verdad.
//
// Chrome la enseña fuera de las páginas y no deja que un programa la conteste.
// Por eso aquí el navegador se abre en una pantalla virtual (Xvfb) y se maneja
// con un ratón y un teclado del sistema (raton.py). Importa probarlo así: al
// salir la pregunta, la ventana del icono puede cerrarse, y lo que habías pedido
// tiene que quedar encendido igual.
//
// Hace falta Linux con Xvfb, Python 3 y libXtst; si no están, no se prueba nada
// y se dice.
//
//   node pruebas/e2e/permisos.js [carpeta para las capturas]
"use strict";
const { espera, hasta, marcador, pulsarIcono } = require("./ayuda.js");
const { exigirPantalla, puesto } = require("./pantalla.js");

exigirPantalla();
const CAPTURAS = process.argv[2];
const YOUTUBE = ["*://*.youtube-nocookie.com/*", "*://*.youtube.com/*", "*://*.youtubekids.com/*"];
const { comprobar, cerrar } = marcador();
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// Comprueba cómo queda la extensión, dándole tiempo a que quede así.
const queda = async (p, como, texto) => comprobar(como(await p.estado(como)), texto);

const CASOS = {
  async "decir que sí"(p) {
    let v = await p.pulsar("#youtube");
    await p.permitir();
    console.log(`       (al salir la pregunta, la ventana del icono ${await v.abierta() ? "sigue abierta" : "se cierra"})`);
    await queda(p, (e) => e.encendido === "youtube" && e.scripts === "youtube" && e.reglas.includes("youtube"), "YouTube queda encendido a la primera, aunque la ventana del icono se cierre");
    await queda(p, (e) => igual(e.origenes, YOUTUBE), "con permiso para YouTube y para nada más");
    v = await p.pulsar("#correo");
    await p.permitir();
    await queda(p, (e) => e.encendido === "youtube,correo" && e.scripts === "correo,youtube", "Correo seguro también queda encendido a la primera");
    await queda(p, (e) => e.origenes.length === 8 && !e.origenes.includes("<all_urls>"), "con permiso solo para Gmail y Outlook, además de YouTube");
    v = await p.pulsar("#correo");
    await queda(p, (e) => e.encendido === "youtube" && igual(e.origenes, YOUTUBE), "al apagarlo, devuelve su permiso");
    await v.cerrar();
  },
  async "decir que no"(p) {
    await p.pulsar("#youtube");
    await p.denegar();
    await espera(400);   // que nada se encienda a destiempo
    await queda(p, (e) => e.encendido === "" && e.origenes.length === 0 && e.scripts === "", "si dices que no, todo queda como estaba");
    const v = await pulsarIcono(p.ctx, p.base, p.page);
    comprobar(await v.evaluar(() => !document.querySelector("#youtube").checked), "y el interruptor sigue apagado");
    await v.cerrar();
    await p.pulsar("#elegir");
    await p.permitir();
    await espera(400);
    await queda(p, (e) => e.encendido === "", "lo que rechazaste no se enciende con el siguiente permiso que des");
  },
  async "todas las webs y vuelta"(p) {
    await p.pulsar("#ocultar");
    await p.permitir();
    await queda(p, (e) => e.encendido === "ocultar" && igual(e.origenes, ["<all_urls>"]) && e.scripts.includes("ocultar-genericos"), "ocultar anuncios queda encendido, con permiso para todas las webs");
    let v = await p.pulsar("#youtube");
    await queda(p, (e) => e.encendido === "ocultar,youtube", "YouTube ya no pregunta: ese permiso lo incluye");
    comprobar(await v.abierta(), "y la ventana del icono sigue ahí");
    await v.cerrar();
    v = await p.pulsar("#ocultar");
    await queda(p, (e) => e.encendido === "youtube" && e.scripts === "youtube", "al apagar la ocultación, YouTube sigue encendido, sin preguntar otra vez");
    comprobar(await v.abierta(), "y sin cerrar la ventana");
    await queda(p, (e) => igual(e.origenes, YOUTUBE), "y el permiso para todas las webs se devuelve: queda solo el de YouTube");
    await v.cerrar();
  },
  async "elegir algo de la página"(p) {
    const abierto = () => p.page.evaluate(() => !!document.querySelector("centinela-elegir"));
    const SITIO = ["*://*.blog.com/*", "*://blog.com/*"];
    await p.pulsar("#elegir");
    await p.permitir();
    comprobar(await hasta(abierto), "«Ocultar algo de esta página» pide permiso solo para ese sitio y abre el selector");
    await queda(p, (e) => igual(e.origenes, SITIO), "el permiso es del sitio y de nada más");
    // En una pantalla sin gestor de ventanas, el teclado no vuelve solo al
    // navegador cuando se va la pregunta: se toca antes la ficha del selector.
    await p.teclas("clic:" + (await p.page.evaluate(() => [screenX + 40, screenY + outerHeight - 40])).join(), "Escape");
    await queda(p, (e) => e.origenes.length === 0, "si lo dejas sin ocultar nada, el permiso se devuelve");
    comprobar(!(await abierto()), "y el selector se cierra");
    await p.pulsar("#elegir");
    comprobar(await hasta(abierto), "la segunda vez Chrome ya no pregunta");
    await espera(300);
    await p.page.mouse.click(100, 200);
    await espera(300);
    await p.teclas("Return");
    await queda(p, (e) => igual(e.ocultos, { "blog.com": [".promocion"] }) && igual(e.origenes, SITIO) && e.scripts === "propios", "lo ocultado se guarda y conserva el permiso de su sitio");
    await p.page.reload();
    comprobar(await hasta(() => p.page.evaluate(() => !document.querySelector(".promocion").checkVisibility())), "y al volver a la página sigue oculto");
    const v = await p.pulsar("#mostrar");
    await queda(p, (e) => igual(e.ocultos, {}) && e.origenes.length === 0 && e.scripts === "", "«Volver a mostrar» lo olvida y devuelve el permiso");
    await v.cerrar();
  },
  async "desde el puesto de mando"(p) {
    const mando = p.ctx.pages().find((x) => x.url() === p.base + "opciones.html#bienvenida");
    await p.pulsarEn(mando, "#cookies");
    await p.permitir();
    await queda(p, (e) => e.encendido === "cookies" && e.reglas.includes("cookies") && e.scripts.includes("cookies-genericos"), "los avisos de cookies se encienden también desde el puesto de mando");
    comprobar(await hasta(() => mando.evaluate(() => document.querySelector("#cookies").checked && !document.querySelector("#ocultar").checked)), "y los interruptores lo cuentan bien");
  },
};

(async () => {
  // Cada caso tiene su pantalla y su navegador: van a la vez.
  await Promise.all(Object.entries(CASOS).map(async ([nombre, caso], i) => {
    const p = await puesto(i + 1, { capturas: CAPTURAS });
    try { await caso(p); } catch (e) { comprobar(false, `${nombre}: ${(e.stderr || e.message).trim().split("\n")[0]}`); await p.fallo(); } finally { await p.cerrar(); }
  }));
  cerrar();
})().catch((e) => { console.error(e); process.exit(1); });
