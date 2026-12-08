import {
  bloqueoActivo, activarBloqueo, sitiosEnPausa, pausarSitio,
  permisoCosmetico, sincronizarCosmetico
} from "./comun.js";

const $ = (id) => document.getElementById(id);

async function dominioActual() {
  // activeTab da acceso a la URL de la pestaña solo al abrir este panel.
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  try {
    const u = new URL(tab?.url ?? "");
    if (u.protocol === "http:" || u.protocol === "https:") {
      return u.hostname.replace(/^www\./, "");
    }
  } catch { /* URL no válida */ }
  return null;
}

async function pintar() {
  const activo = await bloqueoActivo();
  $("global").checked = activo;
  $("estado").textContent = activo ? "Anuncios y rastreadores" : "Desactivado";

  const dominio = await dominioActual();
  $("sitio").textContent = dominio ?? "No disponible en esta página";
  $("pausa").disabled = !dominio || !activo;
  $("pausa").checked = !!dominio && (await sitiosEnPausa()).some((s) => s.dominio === dominio);

  $("cosmetico").checked = await permisoCosmetico();
}

$("global").addEventListener("change", async (e) => {
  await activarBloqueo(e.target.checked);
  await pintar();
});

$("pausa").addEventListener("change", async (e) => {
  const dominio = await dominioActual();
  if (dominio) await pausarSitio(dominio, e.target.checked);
  await pintar();
});

$("cosmetico").addEventListener("change", async (e) => {
  const origen = { origins: ["<all_urls>"] };
  if (e.target.checked) await chrome.permissions.request(origen);
  else await chrome.permissions.remove(origen);
  await sincronizarCosmetico();
  await pintar();
});

pintar();
