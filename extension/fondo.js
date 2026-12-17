// Trabajador de fondo: configura el contador del icono y los scripts opcionales,
// y abre el revisor de archivos cuando lo pide el aviso de Correo seguro.
import { sincronizar } from "./comun.js";

async function iniciar() {
  await chrome.declarativeNetRequest.setExtensionActionOptions({
    displayActionCountAsBadgeText: true
  });
  await chrome.action.setBadgeBackgroundColor({ color: "#c4202e" });
  await sincronizar();
}

chrome.runtime.onInstalled.addListener(iniciar);
chrome.runtime.onStartup.addListener(iniciar);
chrome.permissions.onAdded.addListener(sincronizar);
chrome.permissions.onRemoved.addListener(sincronizar);

// El aviso del correo no puede abrir páginas de la extensión por sí mismo.
// Solo se atiende este mensaje exacto y solo si viene de la propia extensión.
chrome.runtime.onMessage.addListener((mensaje, remitente) => {
  if (remitente.id !== chrome.runtime.id || mensaje?.centinela !== "abrir-revisor") return;
  const pestana = { url: chrome.runtime.getURL("correo/analizar.html") };
  if (Number.isInteger(remitente.tab?.index)) pestana.index = remitente.tab.index + 1;
  chrome.tabs.create(pestana);
});
