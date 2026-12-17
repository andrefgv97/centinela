// Centinela — módulo YouTube (opcional).
// Se ejecuta solo en páginas de YouTube y solo si el usuario lo activa.
// Quita los datos de anuncios de las respuestas del reproductor ANTES de que
// YouTube las lea, así el anuncio nunca se programa. No hace peticiones de red,
// no lee ni guarda nada del usuario y no usa eval.
(() => {
  "use strict";
  const CLAVES = ["adPlacements", "adSlots", "playerAds", "adBreakHeartbeatParams"];

  const esAnuncioShort = (e) => e?.command?.reelWatchEndpoint?.adClientParams?.isAd;

  function limpiar(o, nivel = 0) {
    if (!o || typeof o !== "object" || nivel > 4) return o;
    try {
      if (Array.isArray(o)) {
        for (const x of o) limpiar(x, nivel + 1);
        return o;
      }
      for (const k of CLAVES) if (k in o) delete o[k];
      if (o.playerResponse) limpiar(o.playerResponse, nivel + 1);
      const previa = o.endpoint?.watchEndpoint?.unserializedPrefetchData?.playerResponse;
      if (previa) limpiar(previa, nivel + 1);
      if (Array.isArray(o.entries) && o.entries.some(esAnuncioShort)) {
        o.entries = o.entries.filter((e) => !esAnuncioShort(e));
      }
    } catch { /* objeto congelado: se deja igual */ }
    return o;
  }

  // 1) Respuestas JSON leídas con JSON.parse (XHR y texto).
  JSON.parse = new Proxy(JSON.parse, {
    apply: (fn, self, args) => limpiar(Reflect.apply(fn, self, args))
  });

  // 2) Respuestas de red leídas con Response.json().
  Response.prototype.json = new Proxy(Response.prototype.json, {
    apply: (fn, self, args) => Reflect.apply(fn, self, args).then((d) => limpiar(d))
  });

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
})();
