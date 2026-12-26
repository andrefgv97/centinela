// Prueba del módulo de YouTube en un Chromium real, con un YouTube de mentira
// que sirve sus datos por los mismos caminos que el de verdad. No demuestra que
// el YouTube de hoy no haya cambiado: eso solo se ve abriéndolo.
//
//   node pruebas/e2e/youtube.js
"use strict";
const fs = require("node:fs");
const { marcador, copiaDePrueba, servidor, abrirNavegador } = require("./ayuda.js");
const { comprobar, cerrar } = marcador();

const RESPUESTA = { videoDetails: { title: "Un video" }, adPlacements: [{ a: 1 }], adSlots: [{}], playerAds: [{}], adBreakHeartbeatParams: "x" };
const PREPARADO = { unserializedPrefetchData: { playerResponse: RESPUESTA } };
const SHORTS = { entries: [{ videoId: "uno", ...PREPARADO }, { videoId: "anuncio", adClientParams: { isAd: true } }, { videoId: "dos" }].map((reelWatchEndpoint) => ({ command: { reelWatchEndpoint } })) };

// Un sonido de verdad (silencio) para que el reproductor tenga qué reproducir.
function silencio(segundos) {
  const n = 8000 * segundos, b = Buffer.alloc(44 + n, 128);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write("data", 36); b.writeUInt32LE(n, 40);
  return b;
}
const PAGINA = `<!doctype html><html lang="es"><title>YouTube de prueba</title>
  <script>var ytInitialPlayerResponse = ${JSON.stringify(RESPUESTA)};</script>
  <script>var ytInitialReelWatchSequenceResponse = '${JSON.stringify(SHORTS)}'; ytInitialReelWatchSequenceResponse = JSON.parse(ytInitialReelWatchSequenceResponse);</script>
  <div id="masthead-ad">Anuncio de portada</div>
  <ytd-rich-item-renderer id="promo"><ytd-ad-slot-renderer>Anuncio</ytd-ad-slot-renderer></ytd-rich-item-renderer>
  <ytd-rich-item-renderer id="video">Un video</ytd-rich-item-renderer>
  <div class="html5-video-player" id="movie_player"><video id="v" src="/sonido.wav?s=20"></video><button class="ytp-skip-ad-button" hidden>Omitir</button></div>`;

(async () => {
  const web = await servidor((url) => {
    if (url.pathname === "/sonido.wav") return { tipo: "audio/wav", cuerpo: silencio(Number(url.searchParams.get("s"))) };
    if (url.pathname.startsWith("/youtubei/v1/player")) return { tipo: "application/json", cuerpo: JSON.stringify([{ playerResponse: RESPUESTA }]) };
    if (url.pathname.startsWith("/youtubei/v1/reel")) return { tipo: "application/json", cuerpo: JSON.stringify(SHORTS) };
    return PAGINA;
  }, { cifrado: true });
  const ext = copiaDePrueba(["*://*.youtube.com/*", "*://*.youtube-nocookie.com/*", "*://*.youtubekids.com/*"]);
  const { ctx, base } = await abrirNavegador(ext, web.puerto, { args: ["--autoplay-policy=no-user-gesture-required"] });
  try {
    const panel = await ctx.newPage();
    await panel.goto(base + "panel.html");
    const encender = (si) => panel.evaluate(async (x) => { const m = await import("./comun.js"); await m.guardarYoutube(x); }, si);
    const abrir = async () => { const p = await ctx.newPage(); await p.goto("https://www.youtube.com/watch?v=1"); await p.waitForTimeout(200); return p; };
    const sinAnuncios = (o) => !!o && !["adPlacements", "adSlots", "playerAds", "adBreakHeartbeatParams"].some((k) => k in o) && o.videoDetails?.title === "Un video";

    // La página de mentira trae anuncios: si no, esta prueba no probaría nada.
    let p = await abrir();
    comprobar(await p.evaluate(() => "adPlacements" in ytInitialPlayerResponse && document.querySelector("#promo").checkVisibility()), "sin el módulo, el YouTube de prueba trae sus anuncios");
    await p.close();

    await encender(true);
    p = await abrir();
    const errores = [];
    p.on("pageerror", (e) => errores.push(e.message));
    comprobar(sinAnuncios(await p.evaluate(() => ytInitialPlayerResponse)), "los datos que vienen con la página llegan sin anuncios, y con el video");
    comprobar(sinAnuncios(await p.evaluate((t) => JSON.parse(t).playerResponse, JSON.stringify({ playerResponse: RESPUESTA }))), "también los que se leen de un texto");
    comprobar(sinAnuncios(await p.evaluate((t) => JSON.parse(t).endpoint.watchEndpoint.unserializedPrefetchData.playerResponse, JSON.stringify({ endpoint: { watchEndpoint: PREPARADO } }))), "y los que un enlace trae ya preparados");
    comprobar(sinAnuncios(await p.evaluate(async () => (await (await fetch("/youtubei/v1/player")).json())[0].playerResponse)), "y los que llegan por la red");
    comprobar(sinAnuncios(await p.evaluate(async () => {
      const marco = document.createElement("iframe");
      document.body.append(document.createElement("span"));
      document.body.appendChild(marco);
      const limpias = marco.contentWindow;
      return (await (await limpias.fetch("https://www.youtube.com/youtubei/v1/player")).json())[0].playerResponse;
    })), "y si los pide con las funciones de un marco vacío, también");
    // Los Shorts que siguen: vienen con la página, por la red o envueltos en otra respuesta.
    const shorts = await p.evaluate(async (envueltos) => [
      ytInitialReelWatchSequenceResponse,
      await (await fetch("/youtubei/v1/reel/reel_watch_sequence")).json(),
      JSON.parse(envueltos).reelWatchSequenceResponse
    ].map((r) => r.entries.map((e) => e.command.reelWatchEndpoint)), JSON.stringify({ reelWatchSequenceResponse: SHORTS }));
    const orden = shorts.map((s) => s.map((x) => x.videoId).join("-"));
    comprobar(orden.length === 3 && orden.every((o) => o === "uno-dos"), `en Shorts se quitan los anuncios y quedan los videos (${orden})`);
    comprobar(shorts.every(([uno]) => sinAnuncios(uno.unserializedPrefetchData.playerResponse)), "y el que sigue, que llega ya preparado, viene también sin ellos");
    comprobar(await p.evaluate(() => !document.querySelector("#masthead-ad").checkVisibility() && !document.querySelector("#promo").checkVisibility() && document.querySelector("#video").checkVisibility()), "la portada queda sin anuncios");

    // Temporizadores: solo se salta la espera de castigo.
    comprobar(await p.evaluate(async () => {
      const t = performance.now();
      await new Promise((r) => setTimeout(r, 17000));
      return performance.now() - t;
    }) < 1500, "la espera de castigo de 17 segundos se salta");
    comprobar(await p.evaluate(async () => {
      const t = performance.now();
      const corriente = setTimeout(() => { window.__mal = true; }, 17000);
      await new Promise((r) => setTimeout(r, 400));
      clearTimeout(corriente);
      return performance.now() - t >= 390 && !window.__mal;
    }), "los demás temporizadores siguen igual");

    // Un anuncio que se cuela en el reproductor.
    const colado = async (segundos) => {
      await p.evaluate(async (s) => {
        const v = document.querySelector("#v");
        window.__omitir = 0;
        document.querySelector(".ytp-skip-ad-button").onclick = () => { window.__omitir++; };
        document.querySelector("#movie_player").classList.add("ad-showing");
        v.muted = false;
        v.src = URL.createObjectURL(await (await fetch("/sonido.wav?s=" + s)).blob());   // entero, para poder moverse por él
        await new Promise((r) => { v.onloadeddata = r; });
        await v.play();
      }, segundos);
      await p.waitForTimeout(900);
      return p.evaluate(() => { const v = document.querySelector("#v"); return { mudo: v.muted, fin: v.ended, hora: v.currentTime, omitir: window.__omitir }; });
    };
    let r = await colado(30);
    comprobar(r.mudo && r.fin && r.omitir > 0, `un anuncio que se cuela se silencia y termina enseguida (${JSON.stringify(r)})`);
    await p.evaluate(() => { document.querySelector("#movie_player").classList.remove("ad-showing"); document.querySelector("#v").play(); });
    await p.waitForTimeout(400);
    r = await colado(600);
    comprobar(r.mudo && !r.fin && r.hora < 5, "si dura demasiado para ser un anuncio, no se salta nada");
    await p.evaluate(() => { document.querySelector("#movie_player").classList.remove("ad-showing"); });
    await p.waitForTimeout(700);
    comprobar(await p.evaluate(() => !document.querySelector("#v").muted), "al volver el video, vuelve el sonido");
    await p.evaluate(() => { document.querySelector("#v").muted = true; });
    await p.waitForTimeout(500);
    comprobar(await p.evaluate(() => document.querySelector("#v").muted), "y si lo silencias tú, se queda en silencio");
    comprobar(errores.length === 0, `sin errores en la página (${errores.join("; ")})`);
    await p.close();

    await encender(false);
    p = await abrir();
    comprobar(await p.evaluate(() => "adPlacements" in ytInitialPlayerResponse), "al apagarlo, YouTube vuelve a ser el de siempre");
    await p.close();
  } finally {
    await ctx.close();
    await web.cerrar();
    fs.rmSync(ext, { recursive: true, force: true });
  }
  cerrar();
})().catch((e) => { console.error(e); process.exit(1); });
