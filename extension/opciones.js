// Puesto de mando: todas las opciones de Centinela en una página. Es también lo
// primero que se ve al instalarla (con #bienvenida). No se conecta a nada.
import {
  sitiosEnPausa, pausarSitio, ocultosAMano, cuantosOcultos, volverAMostrar, preferencias, quitarConfiable, DOMINIO
} from "./comun.js";
import { conectarMandos, pintarMandos } from "./mandos.js";
import { hacerCopia, recuperarCopia } from "./copia.js";
import { LISTAS } from "./listas.js";

const T = globalThis.CentinelaTema, P = globalThis.CentinelaDibujos;
const h = T.h, $ = (id) => document.getElementById(id);
const BIENVENIDA = location.hash === "#bienvenida";
const DIAS_VIEJAS = 60;
// La página de versiones, por si quieres abrirla tú: Centinela no la consulta.
const VERSIONES = "https:" + "//github.com/andrefgv97/centinela/releases";

T.ponerFondo();
$("farol").replaceWith(P.farol({ nivel: "sin-alertas" }));
const guardia = P.centinela({ nivel: "apagado", pose: "dormido" });
guardia.classList.add("vivo");
$("guardia").replaceWith(guardia);
$("versiones").href = VERSIONES;

let festejo = 0;
function celebrar() {
  clearTimeout(festejo);
  P.posar(guardia, "celebra");
  festejo = setTimeout(() => { festejo = 0; pintar(); }, 2400);
}

// Un listado con un botón por renglón; al usarlo, el foco pasa al siguiente.
function listado(id, vacio, renglones) {
  const caja = $(id);
  if (!renglones.length) return caja.replaceChildren(h("p", { class: "vacio", text: vacio }));
  caja.replaceChildren(h("ul", {}, ...renglones.map(({ texto, nota, accion, rotulo, hacer }, i) => h("li", {},
    h("span", {}, h("span", { class: "maquina", text: texto }), nota && h("span", { class: "cuantos", text: " · " + nota })),
    h("button", { type: "button", class: "enlace bajo", "aria-label": rotulo, text: accion, onclick: async () => {
      await hacer();
      await pintar();
      const quedan = caja.querySelectorAll("button");
      (quedan[Math.min(i, quedan.length - 1)] || caja.closest("section").querySelector("input, button"))?.focus();
    } })))));
}

let vuelta = 0;
async function pintar() {
  const mia = ++vuelta, L = T.L;
  const [estado, pausas, ocultos, pref] = await Promise.all([pintarMandos(), sitiosEnPausa(), ocultosAMano(), preferencias()]);
  if (mia !== vuelta) return;
  $("titulo").textContent = L.t(BIENVENIDA ? "mando.hola" : "mando.titulo");
  $("lema").textContent = L.t(BIENVENIDA ? "mando.holaLema" : "mando.lema");
  $("intro").textContent = L.t(BIENVENIDA ? "mando.holaIntro" : "mando.intro");
  $("fijar").hidden = !BIENVENIDA;
  $("nueva").placeholder = L.t("mando.pausaEj");

  const deGuardia = estado.global || estado.correo;
  P.encender(guardia, deGuardia ? "sin-alertas" : "apagado");
  if (!festejo) P.posar(guardia, deGuardia ? "guardia" : "dormido");
  const parte = L.t(estado.global && estado.correo ? "panel.parteTodo" : estado.global ? "panel.parteBloqueo" : estado.correo ? "panel.parteCorreo" : "panel.parteNada");
  if ($("parte").textContent !== parte) $("parte").textContent = parte;

  listado("confiables", L.t("mando.confiables0"), pref.confiables.map((d) => (
    { texto: d, accion: L.t("mando.quitar"), rotulo: L.t("mando.quitarA", { sitio: d }), hacer: () => quitarConfiable(d) })));
  listado("pausas", L.t("mando.pausas0"), pausas.map((s) => s.dominio).sort().map((d) => (
    { texto: d, accion: L.t("mando.quitar"), rotulo: L.t("mando.quitarA", { sitio: d }), hacer: async () => { await pausarSitio(d, false); T.avisar(L.t("mando.despausado", { sitio: d })); } })));
  listado("ocultos", L.t("mando.ocultos0"), Object.entries(ocultos).sort().map(([d, lista]) => [d, cuantosOcultos(lista)]).map(([d, n]) => (
    { texto: d, nota: L.t(n === 1 ? "mando.cosas1" : "mando.cosasN", { n }), accion: L.t("panel.mostrar"), rotulo: L.t("mando.mostrarA", { sitio: d }),
      hacer: async () => { await volverAMostrar(d); T.avisar(L.t("mando.mostrado", { sitio: d })); } })));

  const fecha = new Date(LISTAS.fecha + "T12:00"), dias = Math.floor((Date.now() - fecha) / 864e5);
  $("edad").textContent = L.t(dias > DIAS_VIEJAS ? "mando.listasViejas" : "mando.listasHoy",
    { n: dias, fecha: fecha.toLocaleDateString(L.region, { day: "numeric", month: "long", year: "numeric" }) });
  $("edad").classList.toggle("ojo", dias > DIAS_VIEJAS);
  $("listas").replaceChildren(...LISTAS.listas.map((l) => h("tr", {}, h("td", { text: l.titulo }), h("td", { class: "cifra", text: l.reglas.toLocaleString(L.region, { useGrouping: "always" }) }), h("td", { class: "maquina", text: l.revision }))));
  $("version").textContent = L.t("mando.version", { v: globalThis.chrome?.runtime?.getManifest?.().version || "" });
}

conectarMandos(async (id, encendido, denegado, festejar) => {
  if (denegado) T.avisar(T.L.t("panel.sinPermiso"));
  if (encendido && festejar) celebrar();
  await pintar();
});

// Pausar un sitio escribiéndolo: vale el nombre o la dirección entera.
function sitioDe(texto) {
  const t = texto.trim().toLowerCase();
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(t) ? t : "http:" + "//" + t);
    const d = u.hostname.replace(/^www\./, "").replace(/\.$/, "");
    return DOMINIO.test(d) && (d.includes(".") || d === "localhost") ? d : null;
  } catch { return null; }
}
$("pausar").addEventListener("submit", async (e) => {
  e.preventDefault();
  const d = sitioDe($("nueva").value);
  $("nueva").setAttribute("aria-invalid", String(!d));
  $("nueva-mal").textContent = d ? "" : T.L.t("mando.pausaMal");
  if (!d) return $("nueva").focus();
  await pausarSitio(d, true);
  $("nueva").value = "";
  T.avisar(T.L.t("mando.pausado", { sitio: d }));
  await pintar();
});
$("nueva").addEventListener("input", () => { $("nueva").removeAttribute("aria-invalid"); $("nueva-mal").textContent = ""; });

$("guardar").addEventListener("click", async () => {
  const copia = await hacerCopia();
  const url = URL.createObjectURL(new Blob([JSON.stringify(copia, null, 2) + "\n"], { type: "application/json" }));
  h("a", { href: url, download: `centinela-${copia.fecha}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
});
$("recuperar").addEventListener("change", async (e) => {
  const [archivo] = e.target.files;
  e.target.value = "";
  if (!archivo) return;
  try {
    if (archivo.size > 2 << 20) throw new Error("demasiado grande");
    await recuperarCopia(await archivo.text());
    T.avisar(T.L.t("mando.recuperada"));
  } catch { T.avisar(T.L.t("mando.copiaMal")); }
  await pintar();
});

$("ajustes").addEventListener("click", () => T.abrirAjustes());
// Lo que cambies desde el icono, o en otra pestaña, se ve también aquí.
chrome.storage.onChanged.addListener((_, zona) => { if (zona === "local") pintar(); });
chrome.permissions.onAdded.addListener(() => pintar());
chrome.permissions.onRemoved.addListener(() => pintar());
addEventListener("focus", () => pintar());

T.iniciar(() => { pintar(); });
