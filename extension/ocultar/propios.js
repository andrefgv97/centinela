// Centinela — vuelve a ocultar lo que tú elegiste ocultar en este sitio.
// Solo se registra en los sitios donde ocultaste algo. Lee esa lista, que está
// guardada en tu navegador, y nada más.
(() => {
  "use strict";
  chrome.storage.local.get("ocultos").then(({ ocultos }) => {
    const partes = location.hostname.toLowerCase().split("."), mios = [];
    for (let i = 0; i < partes.length; i++) {
      const lista = ocultos?.[partes.slice(i).join(".")];
      if (Array.isArray(lista)) mios.push(...lista.filter((s) => typeof s === "string"));
    }
    if (mios.length) globalThis.CentinelaPoner(mios);
  }).catch(() => { /* sin lista no hay nada que ocultar */ });
})();
