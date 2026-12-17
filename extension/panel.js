import {
  bloqueoActivo, activarBloqueo, sitiosEnPausa, pausarSitio, sincronizar,
  permisoCosmetico, pedirCosmetico, quitarCosmetico,
  youtubeActivo, pedirYoutube, guardarYoutube,
  correoActivo, pedirCorreo, guardarCorreo,
  preferencias, guardarLimpios, vaciarConfiables
} from "./comun.js";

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
  const L = T.L;
  const activo = await bloqueoActivo();
  $("global").checked = activo;
  $("estado").textContent = L.t(activo ? "panel.bloqueoSi" : "panel.bloqueoNo");

  const dominio = await dominioActual();
  $("sitio").textContent = dominio ?? L.t("panel.pausaNo");
  $("sitio").classList.toggle("maquina", !!dominio);
  $("pausa").disabled = !dominio || !activo;
  $("pausa").checked = !!dominio && (await sitiosEnPausa()).some((s) => s.dominio === dominio);

  $("youtube").checked = await youtubeActivo();
  $("youtube").disabled = !activo;
  $("cosmetico").checked = await permisoCosmetico();

  const correo = await correoActivo();
  const pref = await preferencias();
  $("correo").checked = correo;
  $("limpios").checked = pref.limpios;
  $("limpios").disabled = !correo;
  pintarConfiables(pref.confiables.length);

  // La pausa es del bloqueo en este sitio: con el bloqueo apagado no cuenta.
  const deGuardia = activo || correo, enPausa = activo && $("pausa").checked;
  P.encender(guardia, !deGuardia ? "apagado" : enPausa ? "precaucion" : "sin-alertas");
  if (!festejo) P.posar(guardia, !deGuardia ? "dormido" : enPausa ? "atento" : "guardia");
  // Su parte: qué vigila ahora mismo, en un solo renglón (la ventana del icono
  // no puede crecer). Solo se reescribe si cambia, para que los lectores de
  // pantalla no lo repitan.
  const parte = L.t(enPausa ? "panel.partePausa" : activo && correo ? "panel.parteTodo" : activo ? "panel.parteBloqueo" : correo ? "panel.parteCorreo" : "panel.parteNada");
  if ($("parte").textContent !== parte) $("parte").textContent = parte;
}

$("global").addEventListener("change", async (e) => {
  await activarBloqueo(e.target.checked);
  if (e.target.checked) celebrar();
  await pintar();
});

$("pausa").addEventListener("change", async (e) => {
  // Lo que pediste se lee antes de esperar nada: si otro repintado llega
  // mientras tanto, devuelve el interruptor a como estaba y el clic se perdería.
  const pausar = e.target.checked;
  const dominio = await dominioActual();
  if (dominio) await pausarSitio(dominio, pausar);
  await pintar();
});

$("youtube").addEventListener("change", async (e) => {
  const quiere = e.target.checked;
  const concedido = quiere ? await pedirYoutube() : false;
  await guardarYoutube(quiere && concedido);
  await sincronizar();
  if (quiere && concedido) celebrar();
  await pintar();
});

$("correo").addEventListener("change", async (e) => {
  const quiere = e.target.checked;
  const concedido = quiere ? await pedirCorreo() : false;
  await guardarCorreo(quiere && concedido);
  await sincronizar();
  if (quiere && concedido) celebrar();
  await pintar();
});

$("limpios").addEventListener("change", async (e) => {
  await guardarLimpios(e.target.checked);
  await pintar();
});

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

$("cosmetico").addEventListener("change", async (e) => {
  if (e.target.checked) await pedirCosmetico();
  else await quitarCosmetico();
  await sincronizar();
  await pintar();
});

// Idioma, tema y fondo: el mismo diálogo de ajustes que en las páginas.
$("ajustes").addEventListener("click", () => T.abrirAjustes());

// Escribe los textos en el idioma elegido y vuelve a pintar si cambia.
T.iniciar(() => { pintar(); });
