import {
  bloqueoActivo, activarBloqueo, sitiosEnPausa, pausarSitio, sincronizar,
  permisoCosmetico, pedirCosmetico, quitarCosmetico,
  youtubeActivo, pedirYoutube, guardarYoutube,
  correoActivo, pedirCorreo, guardarCorreo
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

  $("youtube").checked = await youtubeActivo();
  $("youtube").disabled = !activo;
  $("cosmetico").checked = await permisoCosmetico();
  $("correo").checked = await correoActivo();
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

$("youtube").addEventListener("change", async (e) => {
  const quiere = e.target.checked;
  const concedido = quiere ? await pedirYoutube() : false;
  await guardarYoutube(quiere && concedido);
  await sincronizar();
  await pintar();
});

$("correo").addEventListener("change", async (e) => {
  const quiere = e.target.checked;
  const concedido = quiere ? await pedirCorreo() : false;
  await guardarCorreo(quiere && concedido);
  await sincronizar();
  await pintar();
});

$("cosmetico").addEventListener("change", async (e) => {
  if (e.target.checked) await pedirCosmetico();
  else await quitarCosmetico();
  await sincronizar();
  await pintar();
});

pintar();
