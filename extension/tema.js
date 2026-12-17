// Centinela — idioma, tema y ajustes de las páginas de la extensión (el panel,
// el revisor de archivos y la práctica). Todo se guarda en el navegador
// (chrome.storage.local) y no sale de él.
//   idioma   "auto" | "es" | "en"            (lo lee también el aviso del correo)
//   ajustes  { tema: "auto" | "dia" | "noche", fondo: sí/no, opacidad: 0.7 a 1 }
(() => {
  "use strict";
  const X = globalThis.CentinelaTextos, P = globalThis.CentinelaDibujos;
  const raiz = document.documentElement;
  // Los gestos del centinela van con su dibujo; aquí solo se suman a la página.
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, P.estilo()];
  const almacen = globalThis.chrome?.storage?.local || null;
  const sistemaOscuro = matchMedia("(prefers-color-scheme: dark)");
  const DE_FABRICA = Object.freeze({ idioma: "auto", tema: "auto", fondo: true, opacidad: 0.94 });
  const estado = { ...DE_FABRICA };
  const oyentes = new Set();
  let L = X.crear(X.resolver("auto"));

  function tomar(v) {
    if (!v || typeof v !== "object") return;
    if ("idioma" in v) estado.idioma = v.idioma === "es" || v.idioma === "en" ? v.idioma : "auto";
    const a = v.ajustes;
    if (a && typeof a === "object") {
      if (a.tema === "auto" || a.tema === "dia" || a.tema === "noche") estado.tema = a.tema;
      if (typeof a.fondo === "boolean") estado.fondo = a.fondo;
      if (Number.isFinite(a.opacidad)) estado.opacidad = Math.min(1, Math.max(0.7, a.opacidad));
    }
  }
  // Copia en la propia página de la extensión, para pintar a la primera con el
  // tema y el idioma elegidos, sin parpadeo mientras responde el almacén.
  try { const v = JSON.parse(localStorage.getItem("centinela") || "null"); if (v) tomar({ idioma: v.idioma, ajustes: v }); } catch { /* sin copia */ }

  const h = (etiqueta, props, ...hijos) => {
    const e = document.createElement(etiqueta);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === "class") e.className = v;
      else if (k === "text") e.textContent = v;
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? "" : v);
    }
    for (const x of hijos) if (x != null && x !== false) e.append(x);
    return e;
  };

  // Escribe los textos de los elementos marcados en el HTML:
  //   data-t="clave"            contenido
  //   data-t-aria="clave"       aria-label
  //   data-t-titulo="clave"     title
  function traducir(nodo = document) {
    for (const e of nodo.querySelectorAll("[data-t]")) e.textContent = L.t(e.dataset.t);
    for (const e of nodo.querySelectorAll("[data-t-aria]")) e.setAttribute("aria-label", L.t(e.dataset.tAria));
    for (const e of nodo.querySelectorAll("[data-t-titulo]")) e.setAttribute("title", L.t(e.dataset.tTitulo));
  }

  function aplicar() {
    L = X.crear(X.resolver(estado.idioma));
    raiz.lang = L.idioma;
    raiz.dataset.tema = estado.tema === "noche" || (estado.tema === "auto" && sistemaOscuro.matches) ? "noche" : "dia";
    raiz.dataset.fondo = estado.fondo ? "si" : "no";
    raiz.style.setProperty("--opacidad", String(estado.opacidad));
    colorDeBarra();
    if (raiz.dataset.titulo) document.title = `${L.t(raiz.dataset.titulo)} · Centinela`;
    traducir();
    try { localStorage.setItem("centinela", JSON.stringify(estado)); } catch { /* sin copia */ }
    for (const f of oyentes) { try { f(L); } catch (e) { console.error(e); } }
  }

  // El color que el navegador da a su propia barra, igual al de la mesa.
  function colorDeBarra() {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", raiz.dataset.tema === "noche" ? "#101922" : "#e9e0cf");
  }

  // Lee lo guardado, lo aplica y sigue atento a los cambios (también a los que
  // se hagan desde otra página de la extensión). `alCambiar(L)` se llama cada
  // vez que hay que volver a escribir la pantalla.
  let escuchando = false;
  async function iniciar(alCambiar) {
    if (alCambiar) oyentes.add(alCambiar);
    prepararVoz();
    P.seguirPuntero();
    if (almacen) {
      try { tomar(await almacen.get(["idioma", "ajustes"])); } catch { /* se queda con la copia */ }
    }
    if (!escuchando) {
      escuchando = true;
      if (almacen) {
        chrome.storage.onChanged.addListener((cambios, zona) => {
          if (zona !== "local" || !("idioma" in cambios || "ajustes" in cambios)) return;
          const v = {};
          if ("idioma" in cambios) v.idioma = cambios.idioma.newValue;
          if ("ajustes" in cambios) v.ajustes = cambios.ajustes.newValue || DE_FABRICA;
          tomar(v);
          aplicar();
        });
      }
      sistemaOscuro.addEventListener("change", aplicar);
    }
    aplicar();
    return L;
  }

  function guardar(cambios) {
    tomar({ ...("idioma" in cambios ? { idioma: cambios.idioma } : {}), ajustes: cambios });
    aplicar();
    if (almacen) {
      almacen.set({ idioma: estado.idioma, ajustes: { tema: estado.tema, fondo: estado.fondo, opacidad: estado.opacidad } })
        .catch((e) => console.error(e));
    }
  }

  // Capas del fondo: la luz del farol, la filigrana y el verjurado del papel.
  function ponerFondo() {
    if (document.querySelector(".fondo")) return;
    document.body.prepend(h("div", { class: "fondo", "aria-hidden": "true" },
      h("div", { class: "luz" }), h("div", { class: "filigrana" }), h("div", { class: "verjurado" })));
  }

  // Diálogo de ajustes. Se construye al abrirlo, en el idioma del momento.
  let dialogo = null, origen = null;
  function abrirAjustes() {
    // Si se reconstruye por un cambio de idioma, se recuerda quién lo abrió para
    // devolverle el foco al cerrar.
    if (!dialogo) origen = document.activeElement;
    dialogo?.remove();
    const opcion = (valor, texto, actual) => h("option", { value: valor, selected: valor === actual, text: texto });
    const porciento = (v) => new Intl.NumberFormat(L.idioma, { style: "percent" }).format(v);
    const idioma = h("select", { id: "aj-idioma", name: "idioma", onchange: (e) => { guardar({ idioma: e.target.value }); abrirAjustes(); document.getElementById("aj-idioma")?.focus(); } },
      opcion("auto", L.t("ajustes.idiomaAuto"), estado.idioma), opcion("es", "Español", estado.idioma), opcion("en", "English", estado.idioma));
    const tema = h("select", { id: "aj-tema", name: "tema", onchange: (e) => guardar({ tema: e.target.value }) },
      opcion("auto", L.t("ajustes.temaAuto"), estado.tema), opcion("dia", L.t("ajustes.temaDia"), estado.tema), opcion("noche", L.t("ajustes.temaNoche"), estado.tema));
    const fondo = h("input", { id: "aj-fondo", name: "fondo", type: "checkbox", role: "switch", class: "interruptor", onchange: (e) => guardar({ fondo: e.target.checked }) });
    fondo.checked = estado.fondo;
    const cuanto = h("output", { for: "aj-opacidad", text: porciento(estado.opacidad) });
    const opacidad = h("input", { id: "aj-opacidad", name: "opacidad", type: "range", min: "70", max: "100", step: "1", value: String(Math.round(estado.opacidad * 100)),
      "aria-valuetext": porciento(estado.opacidad),
      oninput: (e) => {
        const v = Number(e.target.value) / 100;
        cuanto.textContent = porciento(v);
        e.target.setAttribute("aria-valuetext", porciento(v));
        guardar({ opacidad: v });
      } });
    const cerrar = h("button", { class: "boton lleno", type: "button", text: L.t("ajustes.cerrar"), onclick: () => dialogo.close() });
    dialogo = h("dialog", { class: "hoja", "aria-labelledby": "aj-titulo", lang: L.idioma },
      h("div", { class: "franja", "aria-hidden": "true" }),
      h("div", { class: "ajustes" },
        h("h2", { id: "aj-titulo", text: L.t("ajustes.titulo") }),
        h("div", { class: "ajuste" }, h("label", { for: "aj-idioma", text: L.t("ajustes.idioma") }), idioma),
        h("div", { class: "ajuste" }, h("label", { for: "aj-tema", text: L.t("ajustes.tema") }), tema),
        h("div", { class: "ajuste" }, h("label", { for: "aj-fondo", text: L.t("ajustes.fondo") }), fondo),
        h("div", { class: "ajuste apilado" }, h("div", { class: "rotulo" }, h("label", { for: "aj-opacidad", text: L.t("ajustes.opacidad") }), cuanto), opacidad),
        cerrar));
    dialogo.addEventListener("click", (e) => { if (e.target === dialogo) dialogo.close(); });
    dialogo.addEventListener("close", () => {
      dialogo?.remove();
      dialogo = null;
      if (origen instanceof HTMLElement && origen.isConnected) origen.focus();
      origen = null;
    });
    document.body.append(dialogo);
    dialogo.showModal();
  }

  // Aviso breve que se retira solo. Lo que se ve es una pastilla; lo que oyen
  // los lectores de pantalla sale por una región aparte que existe desde el
  // principio, porque una región que nace con el texto ya puesto no se anuncia.
  let aviso = null, voz = null, retiro = 0, turno = 0;
  function prepararVoz() {
    if (voz || !document.body) return;
    voz = h("div", { class: "solo-lector voz", role: "status" });
    document.body.append(voz);
  }
  function avisar(texto) {
    prepararVoz();
    if (!aviso) { aviso = h("div", { class: "aviso-breve", "aria-hidden": "true" }); document.body.append(aviso); }
    aviso.textContent = texto;
    aviso.hidden = false;
    // Vaciar y volver a escribir hace que el mismo aviso se anuncie dos veces
    // seguidas si hace falta.
    voz.textContent = "";
    clearTimeout(turno);
    turno = setTimeout(() => { voz.textContent = texto; }, 40);
    clearTimeout(retiro);
    retiro = setTimeout(() => { aviso.hidden = true; voz.textContent = ""; }, 3600);
  }

  // Primera pasada, antes de que la página se pinte.
  raiz.dataset.tema = estado.tema === "noche" || (estado.tema === "auto" && sistemaOscuro.matches) ? "noche" : "dia";
  raiz.dataset.fondo = estado.fondo ? "si" : "no";
  L = X.crear(X.resolver(estado.idioma));
  raiz.lang = L.idioma;
  colorDeBarra();

  globalThis.CentinelaTema = Object.freeze({
    get L() { return L; },
    get estado() { return { ...estado }; },
    iniciar, guardar, traducir, ponerFondo, abrirAjustes, avisar, h,
  });
})();
