// Centinela — vuelve a ocultar lo que tú elegiste ocultar en este sitio.
// Solo se registra en los sitios donde ocultaste algo. Lee esa lista, que está
// guardada en tu navegador, y nada más.
(() => {
  "use strict";
  const poner = globalThis.CentinelaPoner;
  chrome.storage.local.get("ocultos").then(({ ocultos }) => {
    const partes = location.hostname.toLowerCase().split("."), mios = [];
    for (let i = 0; i < partes.length; i++) {
      const lista = ocultos?.[partes.slice(i).join(".")];
      if (Array.isArray(lista)) mios.push(...lista.filter((s) => typeof s === "string"));
    }
    if (!mios.length) return;
    poner(mios.filter((s) => s[0] !== "@"), mios.map((s) => poner.SOLTAR[s]).filter(Boolean));
    poner.cerrarOcultas();
    // Si la web insiste en abrir la misma ventana, se deja de cerrar.
    let veces = 0;
    const vigia = new MutationObserver(() => { if (poner.cerrarOcultas().length && ++veces >= 20) vigia.disconnect(); });
    vigia.observe(document, { subtree: true, attributes: true, attributeFilter: ["open"] });
  }).catch(() => { /* sin lista no hay nada que ocultar */ });
})();
