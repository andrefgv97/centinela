// Centinela — módulo YouTube (opcional).
// Se ejecuta solo en páginas de YouTube y solo si el usuario lo activa.
// Quita los datos de anuncios de las respuestas del reproductor ANTES de que
// YouTube las lea, así el anuncio nunca se programa. Si alguno se cuela, lo
// silencia y lo lleva al final. No hace peticiones de red, no lee ni guarda
// nada del usuario y no usa eval.
(() => {
  "use strict";
  const CLAVES = ["adPlacements", "adSlots", "playerAds", "adBreakHeartbeatParams"];

  const esAnuncioShort = (e) => e?.command?.reelWatchEndpoint?.adClientParams?.isAd;

  // Con algunos enlaces, YouTube manda ya preparados los datos del video al que
  // llevan, para que abra antes. También traen sus anuncios.
  const preparado = (destino) => destino?.unserializedPrefetchData?.playerResponse;

  function limpiar(o, nivel = 0) {
    if (!o || typeof o !== "object" || nivel > 4) return o;
    try {
      if (Array.isArray(o)) {
        for (const x of o) limpiar(x, nivel + 1);
        return o;
      }
      for (const k of CLAVES) if (k in o) delete o[k];
      limpiar(o.playerResponse, nivel + 1);
      limpiar(preparado(o.endpoint?.watchEndpoint), nivel + 1);
      limpiar(o.reelWatchSequenceResponse, nivel + 1);
      // Los Shorts que siguen: se quitan los que son anuncios y se limpian los demás.
      if (Array.isArray(o.entries)) {
        if (o.entries.some(esAnuncioShort)) o.entries = o.entries.filter((e) => !esAnuncioShort(e));
        for (const e of o.entries) limpiar(preparado(e?.command?.reelWatchEndpoint), nivel + 1);
      }
    } catch { /* objeto congelado: se deja igual */ }
    return o;
  }

  // 1) Respuestas JSON leídas con JSON.parse (texto) y con Response.json() (red).
  const vigiladas = new WeakSet();
  function vigilar(ventana) {
    try {
      const { JSON: json, Response: respuesta } = ventana;
      if (vigiladas.has(json)) return;
      vigiladas.add(json);
      json.parse = new Proxy(json.parse, {
        apply: (fn, self, args) => limpiar(Reflect.apply(fn, self, args))
      });
      respuesta.prototype.json = new Proxy(respuesta.prototype.json, {
        apply: (fn, self, args) => Reflect.apply(fn, self, args).then((d) => limpiar(d))
      });
    } catch { /* una ventana de otro origen no se puede ni mirar */ }
  }
  vigilar(window);

  // 2) A veces YouTube crea un marco vacío solo para sacar de él unas funciones
  // sin vigilar: se vigilan también, en cuanto el marco entra en la página.
  for (const metodo of ["appendChild", "insertBefore"]) {
    try {
      Node.prototype[metodo] = new Proxy(Node.prototype[metodo], {
        apply(fn, self, args) {
          const puesto = Reflect.apply(fn, self, args);
          if (puesto instanceof HTMLIFrameElement && puesto.contentWindow) vigilar(puesto.contentWindow);
          return puesto;
        }
      });
    } catch { /* se queda sin esa vigilancia */ }
  }

  // 3) Datos que vienen incrustados en la página al cargarla.
  for (const nombre of ["ytInitialPlayerResponse", "playerResponse"]) {
    let valor;
    try {
      Object.defineProperty(window, nombre, {
        configurable: true,
        get: () => valor,
        set: (v) => { valor = limpiar(v); }
      });
    } catch { /* ya definida */ }
  }

  // 4) La espera de castigo: a quien bloquea anuncios, YouTube le retiene el
  // video 17 segundos con un temporizador que no hace nada más. No se espera.
  try {
    window.setTimeout = new Proxy(window.setTimeout, {
      apply(fn, self, args) {
        if (args[1] === 17000 && typeof args[0] === "function" && /\[native code\]/.test(Function.prototype.toString.call(args[0]))) args[1] = 17;
        return Reflect.apply(fn, self, args);
      }
    });
  } catch { /* se espera */ }

  // 5) Y si aun así se cuela un anuncio en el reproductor: sin sonido, se pulsa
  // «Omitir» si está y se lleva al final. Un anuncio no dura más de tres
  // minutos: si dura más, puede venir cosido al propio video y no se toca.
  const OMITIR = ".ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern";
  let mudoAntes = null;
  function atender(e) {
    const video = e.target;
    if (!(video instanceof HTMLVideoElement)) return;
    const reproductor = video.closest(".html5-video-player");
    if (!reproductor?.classList.contains("ad-showing")) {
      if (mudoAntes !== null) { video.muted = mudoAntes; mudoAntes = null; }
      return;
    }
    if (mudoAntes === null) { mudoAntes = video.muted; video.muted = true; }
    reproductor.querySelector(OMITIR)?.click();
    if (video.duration > 0 && video.duration <= 180 && video.currentTime < video.duration - 0.3) video.currentTime = video.duration - 0.1;
  }
  for (const momento of ["loadeddata", "playing", "timeupdate"]) document.addEventListener(momento, atender, true);
})();
