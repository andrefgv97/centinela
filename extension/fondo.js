// Trabajador de fondo: solo configura el contador del icono y el CSS opcional.
import { sincronizarCosmetico } from "./comun.js";

async function iniciar() {
  await chrome.declarativeNetRequest.setExtensionActionOptions({
    displayActionCountAsBadgeText: true
  });
  await chrome.action.setBadgeBackgroundColor({ color: "#c4202e" });
  await sincronizarCosmetico();
}

chrome.runtime.onInstalled.addListener(iniciar);
chrome.runtime.onStartup.addListener(iniciar);
chrome.permissions.onAdded.addListener(sincronizarCosmetico);
chrome.permissions.onRemoved.addListener(sincronizarCosmetico);
