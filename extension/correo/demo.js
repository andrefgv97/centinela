// Centinela — «Ronda de guardia»: práctica con correos de mentira.
// Dibuja cada correo con la misma forma que tiene en Gmail y deja que el aviso
// real de Correo seguro (correo.js, cargado después) lo revise cuando ya has
// respondido. Nada sale de esta página y ningún enlace se abre.
(() => {
  "use strict";
  const T = globalThis.CentinelaTema, P = globalThis.CentinelaDibujos, D = globalThis.CENTINELA_DEMO;
  const h = T.h, $ = (id) => document.getElementById(id);
  const N = D.correos.length;
  const respuestas = new Map();   // id del correo -> { eligio, bien }
  let L = T.L, actual = 0, terminado = false;

  // Tu dirección de mentira, para que el aviso sepa cuál es «tu» dominio.
  document.documentElement.dataset.centinelaPropio = D.propio;

  $("farol").replaceWith(P.farol({ nivel: "guardia" }));
  // El centinela del puesto es uno solo: pregunta, reacciona a tu respuesta y
  // al final da el parte. Su lente y su manómetro enseñan el veredicto del
  // correo solo cuando ya has respondido; el gesto dice cómo te fue.
  const guardia = P.centinela({ nivel: "guardia" });
  guardia.classList.add("vivo");
  let cita = 0;
  function gesto(nivel, pose) {
    cancelAnimationFrame(cita);
    P.encender(guardia, nivel);
    // El gesto cambia un cuadro después de colocarlo, para que se vea moverse.
    cita = requestAnimationFrame(() => P.posar(guardia, pose));
  }

  const dato = (c) => c[L.idioma] || c.es;
  const aciertos = () => [...respuestas.values()].filter((r) => r.bien).length;
  const quedan = () => D.correos.some((c) => !respuestas.has(c.id));

  function pintarLista() {
    $("modulo").textContent = L.nombre;
    $("marcador").textContent = L.t("ronda.marcador", { n: aciertos(), m: N });
    $("lista").replaceChildren(...D.correos.map((c, i) => {
      const r = respuestas.get(c.id), d = dato(c), quien = d.mensajes[d.mensajes.length - 1].nombre;
      const estado = !r ? "pendiente" : r.bien ? "bien" : "mal";
      return h("li", null, h("button", {
        type: "button", class: r ? "sobre visto" : "sobre", "aria-current": !terminado && i === actual ? "true" : null,
        "aria-label": `${L.t("ronda.correoN", { n: i + 1, m: N })}. ${quien}: ${d.asunto}. ${L.t("ronda." + estado)}`,
        onclick: () => abrir(i, true),
      },
      h("span", { class: "num", text: String(i + 1) }),
      h("span", { class: "quien", text: quien }),
      h("span", { class: "asunto", text: d.asunto }),
      h("span", { class: "marca-estado " + estado, text: L.t("ronda." + estado) })));
    }));
  }

  // Un párrafo: texto, o trozos donde { t, h } es un enlace.
  function parrafo(p) {
    if (typeof p === "string") return h("p", { text: p });
    return h("p", null, ...p.map((x) => (typeof x === "string" ? x : h("a", { href: "https://" + x.h, rel: "noopener noreferrer", text: x.t }))));
  }
  // Mismas clases que usa Gmail (adn, gD, ii, a3s, aV3): son las que lee el aviso.
  // Mientras lleva «data-centinela-espera», el aviso no lo mira.
  function mensaje(m, espera) {
    return h("div", { class: "adn", "data-centinela-espera": espera ? "" : null },
      h("p", { class: "de", translate: "no" },
        h("span", { class: "rotulo", text: L.t("ronda.de") }),
        h("span", { class: "gD", email: m.correo, name: m.nombre, text: m.nombre }),
        h("span", { class: "dir maquina", text: `<${m.correo}>` }),
        h("span", { class: "rotulo", text: `${L.t("ronda.para")} ${L.t("ronda.mi")}` })),
      h("div", { class: "ii" }, h("div", { class: "a3s" }, ...m.parrafos.map(parrafo))),
      m.adjuntos && m.adjuntos.length
        ? h("ul", { class: "adjuntos", translate: "no" }, ...m.adjuntos.map((a) => h("li", null, h("span", { class: "rotulo", text: L.t("ronda.adjunto") }), h("span", { class: "aV3 maquina", text: a }))))
        : null);
  }

  function decision(c) {
    return h("div", { class: "decision" },
      h("div", { class: "habla" }, guardia, h("p", { class: "pregunta dicho", id: "pregunta", text: L.t("ronda.pregunta") })),
      h("div", { class: "botones", role: "group", "aria-labelledby": "pregunta" },
        h("button", { type: "button", class: "boton", text: L.t("ronda.pasar"), onclick: () => responder(c, "pasar") }),
        h("button", { type: "button", class: "boton alto", text: L.t("ronda.alto"), onclick: () => responder(c, "alto") })));
  }

  function fallo(c, r) {
    const ambas = c.respuesta === "ambas";
    const titulo = ambas ? "dudoso" : r.bien ? "acierto" : c.respuesta === "alto" ? "colado" : "legitimo";
    return h("div", { class: `fallo ${ambas ? "ambas" : r.bien ? "bien" : "mal"}`, id: "fallo", tabindex: "-1" },
      guardia,
      h("div", null, h("strong", { class: "sello revela", text: L.t("ronda." + titulo) }), h("p", { text: dato(c).clave })),
      h("button", { type: "button", class: "boton lleno", text: L.t(quedan() ? "ronda.siguiente" : "ronda.verFin"), onclick: siguiente }));
  }

  function abrir(i, enfocar, recien) {
    terminado = false;
    actual = i;
    const c = D.correos[i], d = dato(c), r = respuestas.get(c.id);
    $("lector").replaceChildren(h("article", { class: "carta hoja", "data-centinela-hilo": "", "aria-labelledby": "asunto" },
      h("div", { class: "franja", "aria-hidden": "true" }),
      h("div", { class: "asunto-cab" },
        h("p", { class: "numero", text: L.t("ronda.correoN", { n: i + 1, m: N }) }),
        h("h2", { class: "hP", id: "asunto", tabindex: "-1", text: d.asunto })),
      ...d.mensajes.map((m) => mensaje(m, !r)),
      r ? fallo(c, r) : decision(c)));
    pintarLista();
    // Antes de responder el centinela no da pistas; después enseña el veredicto
    // y, si acabas de responder, lo celebra o lo lamenta.
    gesto(r ? c.nivel : "guardia", !r ? "guardia" : c.respuesta === "ambas" ? "atento" : !r.bien ? "pena" : recien ? "celebra" : "guardia");
    if (r) document.dispatchEvent(new CustomEvent("centinela-revisar"));
    if (enfocar) $("asunto").focus();
  }

  function responder(c, eligio) {
    respuestas.set(c.id, { eligio, bien: c.respuesta === "ambas" || c.respuesta === eligio });
    abrir(actual, false, true);
    $("fallo").focus();
  }

  function siguiente() {
    for (let k = 1; k <= N; k++) {
      const j = (actual + k) % N;
      if (!respuestas.has(D.correos[j].id)) { abrir(j, true); return; }
    }
    fin(true);
  }

  // El parte de guardia: cuántos engaños frenaste, cuántos se colaron (el fallo
  // que sale caro) y cuántos correos buenos detuviste (el que solo cuesta un
  // minuto), con los fallados a mano para repasarlos.
  function fin(enfocar) {
    terminado = true;
    const a = aciertos();
    const eligio = (c) => respuestas.get(c.id)?.eligio;
    const malos = D.correos.filter((c) => c.respuesta === "alto"), buenos = D.correos.filter((c) => c.respuesta === "pasar");
    const frenados = malos.filter((c) => eligio(c) === "alto").length, colados = malos.length - frenados;
    const detenidos = buenos.filter((c) => eligio(c) === "alto").length;
    const fallados = D.correos.map((c, i) => ({ c, i })).filter(({ c }) => respuestas.has(c.id) && !respuestas.get(c.id).bien);
    const [titulo, nivel] = a === N ? ["fin3", "sin-alertas"] : a >= N - 2 ? ["fin2", "precaucion"] : ["fin1", "sospechoso"];
    gesto(colados ? "sospechoso" : a === N ? "sin-alertas" : "precaucion", colados ? "pena" : a === N && enfocar ? "celebra" : "guardia");
    $("lector").replaceChildren(h("section", { class: `hoja fin n-${nivel}`, "aria-labelledby": "fin-t" },
      h("div", { class: "franja", "aria-hidden": "true" }),
      h("div", { class: "fin-cuerpo" },
        h("div", { class: "fin-cab" },
          h("div", null,
            h("h2", { class: "sello revela", id: "fin-t", tabindex: "-1", text: L.t("ronda." + titulo) }),
            h("p", { class: "lema", text: L.t("ronda.finD", { n: a, m: N }) }),
            h("p", { text: L.t(colados ? "ronda.moralColados" : detenidos ? "ronda.moralDetenidos" : "ronda.moral3") })),
          guardia),
        h("section", { "aria-labelledby": "parte-t" },
          h("h3", { id: "parte-t", text: L.t("ronda.parte") }),
          h("dl", { class: "parte" },
            h("dt", { text: L.t("ronda.frenados") }), h("dd", { text: L.t("ronda.deN", { n: frenados, m: malos.length }) }),
            h("dt", { text: L.t("ronda.colados") }), h("dd", { class: colados ? "mal" : null, text: L.t("ronda.deN", { n: colados, m: malos.length }) }),
            h("dt", { text: L.t("ronda.detenidos") }), h("dd", { text: L.t("ronda.deN", { n: detenidos, m: buenos.length }) }))),
        fallados.length ? h("section", { "aria-labelledby": "repaso-t" },
          h("h3", { id: "repaso-t", text: L.t("ronda.repasar") }),
          h("ul", { class: "repaso" }, ...fallados.map(({ c, i }) => h("li", null,
            h("span", { class: "num", "aria-hidden": "true", text: String(i + 1) }),
            h("div", null,
              h("button", { type: "button", class: "enlace bajo", text: dato(c).asunto, "aria-label": `${L.t("ronda.ver")}: ${dato(c).asunto}`, onclick: () => abrir(i, true) }),
              h("p", { class: "suave", text: dato(c).clave })))))) : null,
        h("div", { class: "botones" },
          h("button", { type: "button", class: "boton lleno", text: L.t("ronda.reiniciar"), onclick: () => { respuestas.clear(); abrir(0, true); } }),
          h("a", { class: "boton", href: "analizar.html", text: L.t("ronda.revisor") })))));
    pintarLista();
    if (enfocar) $("fin-t").focus();
  }

  // Los enlaces de los correos de práctica no se abren nunca. (Los peligrosos
  // los frena antes el aviso real, que aquí tampoco los abre.)
  const frenar = (e) => {
    const a = e.target instanceof Element ? e.target.closest("#lector .carta a[href]") : null;
    if (!a) return;
    e.preventDefault();
    T.avisar(L.t("alto.demo"));
  };
  document.addEventListener("click", frenar);
  document.addEventListener("auxclick", frenar);
  document.addEventListener("centinela-demo", () => T.avisar(L.t("alto.demo")));

  $("ajustes").addEventListener("click", () => T.abrirAjustes());
  T.ponerFondo();
  abrir(0, false);
  T.iniciar((l) => { L = l; if (terminado) fin(false); else abrir(actual, false); });
})();
