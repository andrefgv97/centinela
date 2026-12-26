// La ventana del icono: qué vigila Centinela, qué ha hecho en la página que
// tienes delante y lo que se puede cambiar en ella.
import {
  sitiosEnPausa, enPausa, pausarSitio, parteDePagina, preferencias, vaciarConfiables,
  ocultosAMano, cuantosOcultos, volverAMostrar, pedirSitio, olvidarEncargo, elegirEn, DOMINIO
} from "./comun.js";
import { conectarMandos, pintarMandos } from "./mandos.js";
import { LISTAS } from "./listas.js";

const T = globalThis.CentinelaTema, P = globalThis.CentinelaDibujos;
const h = T.h, $ = (id) => document.getElementById(id);

// El centinela: de guardia, con la luz verde, si hay algo encendido; dormido
// si no. Cuando enciendes algo, lo celebra un momento.
const guardia = P.centinela({ nivel: "apagado", pose: "dormido" });
guardia.classList.add("vivo");
$("guardia").replaceWith(guardia);
let festejo = 0;
function celebrar() {
  clearTimeout(festejo);
  P.posar(guardia, "celebra");
  festejo = setTimeout(() => { festejo = 0; pintar(); }, 2400);
}

// La pestaña que tienes delante. activeTab da acceso a su dirección solo al
// abrir esta ventana.
async function pestana() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let dominio = null;
  try {
    const u = new URL(tab?.url ?? "");
    if (u.protocol === "http:" || u.protocol === "https:") dominio = u.hostname.replace(/^www\./, "").replace(/\.$/, "");
  } catch { /* URL no válida */ }
  return { id: tab?.id, dominio: dominio && DOMINIO.test(dominio) ? dominio : null };
}
// Lo que hizo en ella hasta ahora: se pregunta una vez, al abrir.
const loHecho = pestana().then(({ id, dominio }) => (dominio ? parteDePagina(id) : null)).catch(() => null);

let vuelta = 0;
async function pintar() {
  const mia = ++vuelta, L = T.L;
  const [estado, { dominio }, sitios, hecho, pref, ocultos] = await Promise.all([pintarMandos(), pestana(), sitiosEnPausa(), loHecho, preferencias(), ocultosAMano()]);
  if (mia !== vuelta) return;   // otro repintado empezó después: vale el suyo
  const activo = estado.global, pausa = dominio ? enPausa(dominio, sitios) : null, cerrada = activo && !pausa ? hecho?.cerrada : null;

  $("estado").textContent = !activo ? L.t("panel.bloqueoNo")
    : !hecho || pausa ? L.t("panel.bloqueoSi")
      : L.t(hecho.bloqueadas === 0 ? "panel.bloqueo0" : hecho.bloqueadas === 1 ? "panel.bloqueo1" : "panel.bloqueoN", { n: hecho.bloqueadas.toLocaleString(L.region) });
  $("sitio").textContent = !dominio ? L.t("panel.pausaNo") : cerrada ? L.t("panel.pausaEntrar", { sitio: dominio }) : dominio;
  $("sitio").classList.toggle("maquina", !!dominio && !cerrada);
  $("pausa").disabled = !dominio || !activo;
  $("pausa").checked = !!pausa;
  $("elegir").disabled = !dominio || !activo || !!pausa || !!cerrada;
  pintarOcultos(activo && dominio ? cuantosOcultos(ocultos[dominio]) : 0, dominio);
  pintarConfiables(pref.confiables.length);
  $("nota").textContent = L.t("panel.nota", { fecha: new Date(LISTAS.fecha + "T12:00").toLocaleDateString(L.region, { day: "numeric", month: "short", year: "numeric" }) });

  // La pausa es del bloqueo en este sitio: con el bloqueo apagado no cuenta.
  const deGuardia = activo || estado.correo, enPausaAqui = activo && !!pausa;
  P.encender(guardia, !deGuardia ? "apagado" : cerrada ? "peligroso" : enPausaAqui ? "precaucion" : "sin-alertas");
  if (!festejo) P.posar(guardia, !deGuardia ? "dormido" : cerrada ? "alto" : enPausaAqui ? "atento" : "guardia");
  // Su parte: qué vigila ahora mismo, en un solo renglón (la ventana del icono
  // no puede crecer). Solo se reescribe si cambia, para que los lectores de
  // pantalla no lo repitan.
  const parte = L.t(cerrada ? (cerrada === "peligrosos" ? "panel.partePeligro" : "panel.parteTrampa")
    : enPausaAqui ? "panel.partePausa" : activo && estado.correo ? "panel.parteTodo" : activo ? "panel.parteBloqueo" : estado.correo ? "panel.parteCorreo" : "panel.parteNada");
  if ($("parte").textContent !== parte) $("parte").textContent = parte;
}

// Los cambios se ven al recargar: se ofrece hacerlo desde aquí, en el lugar de
// la nota, para que la ventana no crezca.
async function ofrecerRecarga() {
  const { dominio } = await pestana();
  $("recargar").hidden = !dominio;
  $("nota").hidden = !!dominio;
}
async function recargar() {
  await chrome.tabs.reload((await pestana()).id);
  window.close();
}
$("recargar").addEventListener("click", recargar);

conectarMandos(async (id, encendido, denegado, festejar) => {
  if (denegado) T.avisar(T.L.t("panel.sinPermiso"));
  else if (id !== "limpios") await ofrecerRecarga();
  if (encendido && festejar) celebrar();
  await pintar();
});

$("pausa").addEventListener("change", async (e) => {
  // Se lee antes de esperar nada, por lo mismo que en mandos.js.
  const pausar = e.target.checked;
  const { dominio } = await pestana();
  if (dominio) {
    const cerrada = (await loHecho)?.cerrada;
    const donde = enPausa(dominio, await sitiosEnPausa());
    await pausarSitio(pausar ? dominio : donde?.dominio ?? dominio, pausar);
    if (pausar && cerrada) return recargar();   // era para entrar
    await ofrecerRecarga();
  }
  await pintar();
});

// «Ocultar algo de esta página»: para recordarlo hace falta el permiso de este
// sitio. Con él, se abre el selector en la página y esta ventana se cierra.
let abierta = null;
pestana().then((p) => { abierta = p; });
$("elegir").addEventListener("click", async () => {
  if (!abierta?.dominio) return;
  try {
    if (!(await pedirSitio(abierta.dominio, abierta.id))) return T.avisar(T.L.t("panel.sinPermiso"));
    await elegirEn(abierta.id);
    await olvidarEncargo();
    window.close();
  } catch { await olvidarEncargo(); T.avisar(T.L.t("panel.elegirNo")); }
});
function pintarOcultos(n, dominio) {
  const L = T.L;
  $("a-mano").hidden = n === 0;
  $("a-mano").replaceChildren(...(n === 0 ? [] : [
    h("span", { text: L.t(n === 1 ? "panel.ocultos1" : "panel.ocultosN", { n }) }),
    h("button", { type: "button", class: "enlace bajo", id: "mostrar", text: L.t("panel.mostrar"), onclick: async () => {
      await volverAMostrar(dominio);
      await ofrecerRecarga();
      await pintar();
      $("elegir").focus();
    } })]));
}

// La lista de remitentes de confianza. «Vaciar» la borra entera y no se puede
// deshacer: antes pregunta, en el mismo renglón.
let preguntando = false;
function pintarConfiables(n) {
  const L = T.L;
  if (n === 0) preguntando = false;
  if (preguntando) {
    $("fila-confiables").replaceChildren(h("span", { class: "pregunta", role: "group", "aria-labelledby": "vaciar-p" },
      h("span", { id: "vaciar-p", text: L.t("panel.vaciarPregunta") }),
      h("button", { type: "button", class: "boton alto", id: "vaciar-si", text: L.t("panel.vaciarSi"), onclick: async () => {
        preguntando = false;
        await vaciarConfiables();
        await pintar();
        T.avisar(L.t("panel.vaciada"));
        $("limpios").focus();
      } }),
      h("button", { type: "button", class: "boton", id: "vaciar-no", text: L.t("panel.cancelar"), onclick: async () => {
        preguntando = false;
        await pintar();
        $("vaciar")?.focus();
      } })));
    return;
  }
  const piezas = [h("span", { id: "confiables", text: n === 0 ? L.t("panel.confiables0") : n === 1 ? L.t("panel.confiables1") : L.t("panel.confiablesN", { n }) })];
  if (n > 0) {
    piezas.push(h("button", { type: "button", class: "enlace bajo", id: "vaciar", text: L.t("panel.vaciar"), onclick: async () => {
      preguntando = true;
      await pintar();
      $("vaciar-no")?.focus();
    } }));
  }
  $("fila-confiables").replaceChildren(...piezas);
}

// Idioma, tema y fondo: el mismo diálogo de ajustes que en las páginas.
$("ajustes").addEventListener("click", () => T.abrirAjustes());

// Escribe los textos en el idioma elegido y vuelve a pintar si cambia.
T.iniciar(() => { pintar(); });
