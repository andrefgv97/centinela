// Trabajador de fondo: solo configura el contador del icono y el CSS opcional.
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
