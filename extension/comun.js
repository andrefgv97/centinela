// Lógica compartida. Sin red, sin almacenamiento externo, sin eval.
// El estado vive en el propio navegador: reglas activas, reglas dinámicas
// (sitios en pausa) y el registro del CSS cosmético.

export const CONJUNTOS = ["anuncios", "rastreadores"];
const ID_COSMETICO = "cosmetico";
const PRIORIDAD_PAUSA = 100;

export async function bloqueoActivo() {
  const activos = await chrome.declarativeNetRequest.getEnabledRulesets();
  return activos.length > 0;
}

export async function activarBloqueo(activar) {
  await chrome.declarativeNetRequest.updateEnabledRulesets(
    activar ? { enableRulesetIds: CONJUNTOS } : { disableRulesetIds: CONJUNTOS }
  );
  await sincronizarCosmetico();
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
  await sincronizarCosmetico();
}

export async function permisoCosmetico() {
  return chrome.permissions.contains({ origins: ["<all_urls>"] });
}

async function cosmeticoRegistrado() {
  const r = await chrome.scripting.getRegisteredContentScripts({ ids: [ID_COSMETICO] });
  return r.length > 0;
}

// El CSS cosmético solo se aplica si: hay permiso de sitios, el bloqueo está
// activo, y se excluyen los sitios en pausa. Es CSS puro: no ejecuta código.
export async function sincronizarCosmetico() {
  if (await cosmeticoRegistrado()) {
    await chrome.scripting.unregisterContentScripts({ ids: [ID_COSMETICO] });
  }
  if (!(await permisoCosmetico()) || !(await bloqueoActivo())) return;
  const excluir = (await sitiosEnPausa()).flatMap((s) => [
    `*://${s.dominio}/*`, `*://*.${s.dominio}/*`
  ]);
  await chrome.scripting.registerContentScripts([{
    id: ID_COSMETICO,
    matches: ["http://*/*", "https://*/*"],
    excludeMatches: excluir,
    css: ["cosmetico.css"],
    allFrames: true,
    runAt: "document_start",
    persistAcrossSessions: true
  }]);
}
