// Lógica compartida. Sin red, sin eval.
// Estado: reglas activas y reglas dinámicas (sitios en pausa) del propio
// navegador, más unas pocas preferencias locales (chrome.storage.local):
//   youtube, correo        módulos opcionales encendidos (sí/no)
//   idioma                 "auto", "es" o "en"
//   correoLimpios          avisar también de los correos sin alertas (sí/no)
//   correoConfiables       direcciones de los remitentes en los que confías
//   ajustes                tema, fondo animado y opacidad de las páginas
// Nada de esto sale del navegador.

export const CONJUNTOS = ["anuncios", "rastreadores"];
const PRIORIDAD_PAUSA = 100;
const ORIGENES_TODOS = { origins: ["<all_urls>"] };
const ORIGENES_YT = {
  origins: ["*://*.youtube.com/*", "*://*.youtube-nocookie.com/*", "*://*.youtubekids.com/*"]
};

export async function bloqueoActivo() {
  const activos = await chrome.declarativeNetRequest.getEnabledRulesets();
  return activos.includes("anuncios");
}

export async function activarBloqueo(activar) {
  await chrome.declarativeNetRequest.updateEnabledRulesets(
    activar ? { enableRulesetIds: CONJUNTOS } : { disableRulesetIds: CONJUNTOS }
  );
  await sincronizar();
}

export async function sitiosEnPausa() {
  const reglas = await chrome.declarativeNetRequest.getDynamicRules();
  return reglas
    .filter((r) => r.action.type === "allowAllRequests")
    .map((r) => ({ id: r.id, dominio: r.condition.requestDomains[0] }));
}

export async function pausarSitio(dominio, pausar) {
  const actuales = await sitiosEnPausa();
  const existentes = actuales.filter((s) => s.dominio === dominio).map((s) => s.id);
  if (pausar && existentes.length === 0) {
    const id = actuales.reduce((m, s) => Math.max(m, s.id), 0) + 1;
    await chrome.declarativeNetRequest.updateDynamicRules({
      addRules: [{
        id,
        priority: PRIORIDAD_PAUSA,
        action: { type: "allowAllRequests" },
        condition: { requestDomains: [dominio], resourceTypes: ["main_frame", "sub_frame"] }
      }]
    });
  } else if (!pausar && existentes.length) {
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: existentes });
  }
  await sincronizar();
}

// --- Ocultar huecos (CSS genérico en todas las webs) ---
export const permisoCosmetico = () => chrome.permissions.contains(ORIGENES_TODOS);
export const pedirCosmetico = () => chrome.permissions.request(ORIGENES_TODOS);
export const quitarCosmetico = () => chrome.permissions.remove(ORIGENES_TODOS);

// --- YouTube ---
export async function youtubeActivo() {
  const { youtube } = await chrome.storage.local.get("youtube");
  return youtube === true && (await chrome.permissions.contains(ORIGENES_YT));
}
// Debe llamarse directamente desde el clic (Chrome exige un gesto del usuario).
export const pedirYoutube = () => chrome.permissions.request(ORIGENES_YT);
export async function guardarYoutube(activo) {
  await chrome.storage.local.set({ youtube: activo });
  if (!activo) {
    try { await chrome.permissions.remove(ORIGENES_YT); } catch { /* cubierto por <all_urls> */ }
  }
}

// --- Correo seguro (Gmail y Outlook web) ---
// No depende del bloqueo de anuncios: protege aunque el bloqueo esté apagado.
const ORIGENES_CORREO = {
  origins: [
    "*://mail.google.com/*", "*://outlook.live.com/*", "*://outlook.office.com/*",
    "*://outlook.office365.com/*", "*://outlook.cloud.microsoft/*"
  ]
};
export async function correoActivo() {
  const { correo } = await chrome.storage.local.get("correo");
  return correo === true && (await chrome.permissions.contains(ORIGENES_CORREO));
}
// Debe llamarse directamente desde el clic (Chrome exige un gesto del usuario).
export const pedirCorreo = () => chrome.permissions.request(ORIGENES_CORREO);
export async function guardarCorreo(activo) {
  await chrome.storage.local.set({ correo: activo });
  if (!activo) {
    try { await chrome.permissions.remove(ORIGENES_CORREO); } catch { /* cubierto por <all_urls> */ }
  }
}

// Preferencias de Correo seguro y del idioma (las lee también correo.js).
export async function preferencias() {
  const v = await chrome.storage.local.get(["idioma", "correoLimpios", "correoConfiables"]);
  return {
    idioma: v.idioma === "es" || v.idioma === "en" ? v.idioma : "auto",
    limpios: v.correoLimpios !== false,
    confiables: Array.isArray(v.correoConfiables) ? v.correoConfiables.filter((x) => typeof x === "string") : []
  };
}
export const guardarLimpios = (activo) => chrome.storage.local.set({ correoLimpios: !!activo });
export const vaciarConfiables = () => chrome.storage.local.set({ correoConfiables: [] });

// Registra o retira los scripts de contenido según el estado actual.
// Los sitios en pausa quedan excluidos de todo.
export async function sincronizar() {
  const activo = await bloqueoActivo();
  const yt = activo && (await youtubeActivo());
  await chrome.declarativeNetRequest.updateEnabledRulesets(
    yt ? { enableRulesetIds: ["youtube"] } : { disableRulesetIds: ["youtube"] }
  );

  const excluir = (await sitiosEnPausa()).flatMap((s) => [
    `*://${s.dominio}/*`, `*://*.${s.dominio}/*`
  ]);
  const scripts = [];
  if (activo && (await permisoCosmetico())) {
    scripts.push({
      id: "cosmetico",
      matches: ["http://*/*", "https://*/*"],
      excludeMatches: excluir,
      css: ["cosmetico.css"],
      allFrames: true,
      runAt: "document_start",
      persistAcrossSessions: true
    });
  }
  if (yt) {
    scripts.push({
      id: "youtube",
      matches: ORIGENES_YT.origins,
      excludeMatches: excluir,
      js: ["youtube/youtube.js"],
      css: ["youtube/youtube.css"],
      world: "MAIN",
      allFrames: true,
      runAt: "document_start",
      persistAcrossSessions: true
    });
  }

  if (await correoActivo()) {
    scripts.push({
      id: "correo",
      matches: ORIGENES_CORREO.origins,
      js: ["textos.js", "dibujos.js", "correo/datos.js", "correo/motor.js", "correo/correo.js"],
      css: ["correo/correo.css"],
      runAt: "document_idle",
      persistAcrossSessions: true
    });
  }

  // Dos intentos por si el panel y el fondo sincronizan a la vez.
  for (let intento = 0; intento < 2; intento++) {
    try {
      const ids = (await chrome.scripting.getRegisteredContentScripts()).map((s) => s.id);
      if (ids.length) await chrome.scripting.unregisterContentScripts({ ids });
      if (scripts.length) await chrome.scripting.registerContentScripts(scripts);
      return;
    } catch (e) {
      if (intento === 1) throw e;
    }
  }
}
