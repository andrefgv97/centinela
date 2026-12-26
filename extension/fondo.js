// Trabajador de fondo: configura el contador del icono, pone al día reglas y
// scripts, abre la puesta a punto la primera vez y atiende tres recados de los
// scripts de la propia extensión. No se conecta a ninguna parte.
import { migrar, sincronizar, selectorSano, cumplirEncargo, elegirEn, devolverPermisos } from "./comun.js";

async function iniciar() {
  await chrome.declarativeNetRequest.setExtensionActionOptions({
    displayActionCountAsBadgeText: true
  });
  await chrome.action.setBadgeBackgroundColor({ color: "#c4202e" });
  await migrar();
  await devolverPermisos();
  await sincronizar();
}

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  await iniciar();
  // Solo al instalarla, nunca al actualizarla: qué se puede encender y para qué.
  if (reason === "install") chrome.tabs.create({ url: chrome.runtime.getURL("opciones.html#bienvenida") });
});
chrome.runtime.onStartup.addListener(iniciar);
chrome.permissions.onAdded.addListener(async () => {
  const pestana = await cumplirEncargo();
  await sincronizar();
  if (pestana != null) await elegirEn(pestana);
});
chrome.permissions.onRemoved.addListener(sincronizar);
// Lo que ocultas a mano se guarda desde la página: aquí se registra su sitio.
chrome.storage.onChanged.addListener((cambios, zona) => {
  if (zona === "local" && "ocultos" in cambios) sincronizar();
});

// Una regla de estilo de las listas: «selector{propiedad:valor!important;…}».
// Es la misma forma que escribe herramientas/convertir.py; nada de url().
const ESTILO = /^[^{}<]{1,1000}\{(?:[a-z-]+:[a-z0-9.%\s-]+!important;?)+\}$/;
const MAX_REGLAS = 4000;

// La hoja va con origen «USER»: manda sobre la web y la web no la ve.
async function ocultar(mensaje, remitente) {
  const { tab, documentId } = remitente;
  const selectores = Array.isArray(mensaje.ocultar) ? mensaje.ocultar.slice(0, MAX_REGLAS).filter(selectorSano) : [];
  const estilos = Array.isArray(mensaje.estilos) ? mensaje.estilos.slice(0, MAX_REGLAS).filter((e) => typeof e === "string" && ESTILO.test(e)) : [];
  if (!Number.isInteger(tab?.id) || !documentId || !(selectores.length + estilos.length)) return false;
  // Una regla por selector: si Chrome no entiende uno, no arrastra a los demás.
  const css = [...selectores.map((s) => s + "{display:none!important}"), ...estilos].join("\n");
  await chrome.scripting.insertCSS({ target: { tabId: tab.id, documentIds: [documentId] }, origin: "USER", css });
  return true;
}

chrome.runtime.onMessage.addListener((mensaje, remitente, responder) => {
  if (remitente.id !== chrome.runtime.id) return;
  if (mensaje?.centinela === "ocultar") {
    ocultar(mensaje, remitente).then(responder, () => responder(false));
    return true;   // la respuesta llega después
  }
  // Cerraste el selector: si no ocultaste nada, el permiso de ese sitio sobra.
  if (mensaje?.centinela === "elegido") devolverPermisos();
  // El aviso del correo no puede abrir páginas de la extensión por sí mismo.
  if (mensaje?.centinela === "abrir-revisor") {
    const pestana = { url: chrome.runtime.getURL("correo/analizar.html") };
    if (Number.isInteger(remitente.tab?.index)) pestana.index = remitente.tab.index + 1;
    chrome.tabs.create(pestana);
  }
});
