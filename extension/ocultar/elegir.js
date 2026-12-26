// Centinela — «Ocultar algo de esta página».
// Corre solo cuando lo pides desde la ventana del icono, solo en esa pestaña y
// aislado de la página. El farol del centinela alumbra lo que señalas; si dices
// que sí, se guarda en tu navegador cómo encontrarlo la próxima vez: un
// selector CSS, nunca lo que pone. No se conecta a ninguna parte.
(() => {
  "use strict";
  if (globalThis.CentinelaElegir || !document.body) return;   // ya está abierto
  globalThis.CentinelaElegir = true;
  const X = globalThis.CentinelaTextos, P = globalThis.CentinelaDibujos, poner = globalThis.CentinelaPoner;
  const SITIO = location.hostname.replace(/^www\./, "").replace(/\.$/, "");   // como en panel.js
  const POR_SITIO = 60;   // como MAX_OCULTOS_POR_SITIO en comun.js
  let L = X.crear(X.resolver("auto"));

  // ------------------------------------------------- cómo volver a encontrarlo
  // Un nombre con números largos o con pinta de generado cambia en la próxima
  // visita; uno de estado (abierto, activo…), en cualquier momento.
  const DE_MAQUINA = /\d{3}|^(?:css|sc|jsx|jss|svelte|emotion|styled)-|^[a-z]{1,2}-?\d+[a-z]|_(?=[A-Za-z0-9-]*\d)[A-Za-z0-9-]{5,}$/;
  const DE_ESTADO = /^(?:is|has|js)-|^(?:active|open|opened|show|shown|visible|hidden|selected|current|focus|focused|hover|loaded|loading|lazy|lazyload|lazyloaded|in|on|fade|animate|animated|first|last|odd|even)$/i;
  const estable = (n) => n.length > 1 && n.length < 60 && !DE_MAQUINA.test(n) && !DE_ESTADO.test(n);
  const cuantos = (s) => { try { return document.querySelectorAll(s).length; } catch { return 0; } };
  const nombre = (e) => CSS.escape(e.localName);
  const clases = (e) => [...e.classList].filter(estable).slice(0, 4).map((c) => "." + CSS.escape(c));

  // Lo más corto que lo distingue de todo lo demás, si lo hay.
  function propio(e) {
    if (e.id && estable(e.id) && cuantos("#" + CSS.escape(e.id)) === 1) return "#" + CSS.escape(e.id);
    const suyas = clases(e), juntas = nombre(e) + suyas.join("");
    return suyas.find((c) => cuantos(c) === 1) || (suyas.length && cuantos(juntas) === 1 ? juntas : null);
  }
  // Un paso del camino: lo que lo distingue de sus hermanos.
  function paso(e) {
    const hermanos = [...e.parentElement.children], juntas = nombre(e) + clases(e).join("");
    if (hermanos.filter((x) => x.matches(juntas)).length === 1) return juntas;
    const iguales = hermanos.filter((x) => x.localName === e.localName && x.namespaceURI === e.namespaceURI);
    return `${nombre(e)}:nth-of-type(${iguales.indexOf(e) + 1})`;
  }
  function camino(e) {
    const tramos = [];
    for (let n = e; n; n = n.parentElement) {
      const corto = n === document.body ? "body" : n === document.documentElement ? "html" : propio(n);
      tramos.unshift(corto || paso(n));
      if (corto) break;
    }
    return tramos.join(" > ");
  }
  // Los que son como él: la misma etiqueta y las mismas clases.
  function parecidos(e) {
    const suyas = clases(e);
    if (!suyas.length) return null;
    const selector = nombre(e) + suyas.join(""), n = cuantos(selector);
    return n > 1 && n <= 300 && !e.parentElement?.closest(selector) && !e.querySelector(selector) ? { selector, n } : null;
  }

  // --------------------------------------------------------------- lo elegido
  const elegible = (e) => e && e.nodeType === 1 && e !== document.body && e !== document.documentElement;
  const recuadro = (e) => e.getBoundingClientRect();
  // Un anuncio suele venir en varias cajas del mismo tamaño, una dentro de otra:
  // se toma la de fuera, para que no quede el hueco.
  function agrandar(e) {
    for (let p = e.parentElement; elegible(p); p = p.parentElement) {
      const a = recuadro(e), b = recuadro(p);
      if (Math.abs(a.width - b.width) > 2 || Math.abs(a.height - b.height) > 2) break;
      e = p;
    }
    return e;
  }
  // ¿Dejó la web sujeta la página al sacar un aviso por encima? Ver poner.js.
  function ataduras() {
    const html = getComputedStyle(document.documentElement), body = getComputedStyle(document.body);
    const larga = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight) > innerHeight + 40;
    return [
      larga && /hidden|clip/.test(html.overflowY + body.overflowY) && "@desplazar",
      larga && body.position === "fixed" && "@colocar",
      (html.pointerEvents === "none" || body.pointerEvents === "none") && "@pulsar"
    ].filter(Boolean);
  }
  const fijo = (e) => getComputedStyle(e).position === "fixed";
  const flota = (e) => !e.checkVisibility() || fijo(e) || e.matches("dialog:modal") || (sinCuerpo(e) && [...e.children].every(flota));
  const sinCuerpo = (e) => { const r = recuadro(e); return r.width < 1 || r.height < 1; };
  const encima = (e) => { for (let n = e; elegible(n); n = n.parentElement) if (fijo(n) || n.matches("dialog:modal")) return true; return sinCuerpo(e) && flota(e); };
  const tapa = (e) => { const r = recuadro(e); return fijo(e) && r.width > innerWidth * 0.9 && r.height > innerHeight * 0.9; };
  // Cuánto se lee en la página fuera de él: si no queda casi nada, él es la página.
  const leido = new WeakMap(), leer = (e) => { if (!leido.has(e)) leido.set(e, e.innerText?.length || 0); return leido.get(e); };
  const quedaPagina = (e) => leer(document.body) - leer(e) > 200;
  // Si está en un aviso de los que tapan la página, se toma el aviso entero, con
  // el velo que lo acompaña.
  function aviso(e) {
    let todo = e.closest("dialog:modal");
    if (!todo) {
      for (let n = e; elegible(n); n = n.parentElement) if (fijo(n)) todo = n;
      if (!todo || !(ataduras().length || [...todo.parentElement.children].some(tapa))) return null;
    }
    while (elegible(todo.parentElement) && sinCuerpo(todo.parentElement) && flota(todo.parentElement)) todo = todo.parentElement;
    return quedaPagina(todo) ? todo : null;
  }
  let fase = "apuntar", elegido = null, menores = [], conParecidos = false;
  let puestos = [], ultimos = [], cerradas = [];   // reglas en vigor, las del último cambio y las ventanas que cerró

  // ------------------------------------------------------------- el mostrador
  const h = (etiqueta, props, ...hijos) => {
    const e = document.createElement(etiqueta);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === "class") e.className = v;
      else if (k === "text") e.textContent = v;
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? "" : v);
    }
    e.append(...hijos.filter(Boolean));
    return e;
  };
  const CSS_PROPIO = `
    :host { all: initial !important; display: block !important; position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important;
      margin: 0 !important; padding: 0 !important; border: 0 !important; overflow: visible !important; background: none !important; pointer-events: none !important; z-index: 2147483647 !important;
      --papel: #f6f1e6; --tinta: #16202b; --suave: #44505c; --azul: #1f4e8c; --rojo: #a81a27; --luz: #ffd98a; --linea: rgba(22,32,43,.26);
      --f-texto: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      --f-sello: Bahnschrift, "DIN Condensed", "Avenir Next Condensed", "Roboto Condensed", "Arial Narrow", "Helvetica Neue", Arial, sans-serif; }
    * { box-sizing: border-box; }
    .capa { position: fixed; inset: 0; pointer-events: auto; cursor: crosshair; }
    /* La luz del farol: lo señalado queda claro y el resto, en penumbra. */
    .luz { position: fixed; border-radius: 4px; box-shadow: 0 0 0 3px var(--luz), 0 0 0 4.5px #16202b, 0 0 26px 10px rgba(255,217,138,.6); transition: left .14s, top .14s, width .14s, height .14s; }
    .luz.una { box-shadow: 0 0 0 3px var(--luz), 0 0 0 4.5px #16202b, 0 0 26px 10px rgba(255,217,138,.6), 0 0 0 300vmax rgba(10,16,23,.46); }
    .hoja { position: fixed; left: 16px; bottom: 16px; width: min(440px, calc(100vw - 32px)); max-height: calc(100vh - 32px); overflow: auto; pointer-events: auto; cursor: default;
      color: var(--tinta); font: 14px/1.45 var(--f-texto); text-align: left; direction: ltr; border: 1px solid var(--linea); border-radius: 6px;
      background: repeating-linear-gradient(0deg, rgba(22,32,43,.03) 0 1px, transparent 1px 3px), linear-gradient(180deg, #fcf9f1, var(--papel) 42%, #efe8d8);
      box-shadow: 0 1px 0 rgba(255,255,255,.9) inset, 0 0 0 1px rgba(255,255,255,.35), 0 18px 44px -12px rgba(0,0,0,.6); }
    .franja { height: 7px; background: repeating-linear-gradient(135deg, #c4202e 0 10px, transparent 10px 20px, var(--azul) 20px 30px, transparent 30px 40px); }
    .cuerpo { display: grid; grid-template-columns: 60px minmax(0, 1fr); gap: 4px 14px; padding: 12px 16px 12px 12px; }
    .centinela { grid-row: 1 / 4; align-self: end; width: 60px; filter: drop-shadow(0 3px 3px rgba(22,32,43,.28)); }
    h2 { margin: 0; font: 700 21px/1.15 var(--f-sello); font-stretch: condensed; letter-spacing: .02em; }
    p { margin: 0; color: var(--suave); overflow-wrap: anywhere; }
    .ojo { color: var(--rojo); font-weight: 600; }
    label { display: flex; align-items: center; gap: 8px; min-height: 36px; font-weight: 600; cursor: pointer; }
    input { width: 18px; height: 18px; margin: 0; accent-color: var(--azul); cursor: pointer; }
    .botones { display: flex; flex-wrap: wrap; gap: 8px; padding-top: 8px; }
    button { font: 600 14px/1.2 var(--f-texto); color: var(--tinta); min-height: 40px; margin: 0; padding: 8px 12px; border: 1.5px solid currentColor; border-radius: 5px; cursor: pointer; touch-action: manipulation;
      background: linear-gradient(180deg, rgba(255,255,255,.62), rgba(255,255,255,0) 70%); box-shadow: 0 1px 0 rgba(255,255,255,.6) inset, 0 3px 5px -3px rgba(22,32,43,.45); }
    button:hover { background: linear-gradient(180deg, rgba(255,255,255,.3), rgba(22,32,43,.07)); }
    button:active { transform: translateY(1.5px); }
    button:disabled { opacity: .45; cursor: not-allowed; }
    button.prim { color: #f6f1e6; border-color: #0c1219; background: linear-gradient(180deg, #2b3d52, #16202b 52%, #0c1219); }
    button.prim:hover { filter: brightness(1.22); }
    button.enlace { border-color: transparent; background: none; box-shadow: none; color: var(--azul); padding-inline: 4px; text-decoration: underline; text-underline-offset: 3px; }
    :focus-visible { outline: 3px solid var(--azul); outline-offset: 2px; }
    :host([data-noche]) { --papel: #1e2a37; --tinta: #f6f1e6; --suave: #c9c2b3; --azul: #9cc4ff; --rojo: #ffa39c; --linea: rgba(246,241,230,.26); }
    :host([data-noche]) .hoja { background: linear-gradient(180deg, #24323f, var(--papel) 45%, #19232e); box-shadow: 0 0 0 1px rgba(0,0,0,.5), 0 18px 44px -12px rgba(0,0,0,.9); }
    :host([data-noche]) button { background: linear-gradient(180deg, rgba(246,241,230,.1), rgba(246,241,230,0) 70%); box-shadow: none; }
    :host([data-noche]) button:hover { background: rgba(246,241,230,.12); }
    :host([data-noche]) button.prim { color: #16202b; border-color: #d9cfb9; background: linear-gradient(180deg, #fffdf6, #f6f1e6 52%, #d9cfb9); }
    :host([data-noche]) button.enlace { background: none; }
    @media (prefers-reduced-motion: reduce) { .luz { transition: none; } button:active { transform: none; } }
    @media (forced-colors: active) { .luz { outline: 4px solid Highlight; } }`;
  const host = document.createElement("centinela-elegir");
  const raiz = host.attachShadow({ mode: "closed" });
  const hoja = new CSSStyleSheet();
  hoja.replaceSync(CSS_PROPIO);
  raiz.adoptedStyleSheets = [hoja, P.estilo()];
  const capa = h("div", { class: "capa" }), luces = h("div", { "aria-hidden": "true" }), ficha = h("section", { class: "hoja", role: "dialog" });
  const guardia = P.centinela({ nivel: "precaucion", pose: "atento" });
  guardia.classList.add("vivo");
  raiz.append(capa, luces, ficha);
  // Lo que ya está oculto en esta página, para poder deshacerlo aquí mismo.
  const oculta = new CSSStyleSheet();

  const boton = (clave, hacer, clase, mas) => h("button", { type: "button", class: clase, onclick: hacer, ...mas, text: L.t("elegir." + clave) });
  function pintar() {
    const t = (clave, datos) => L.t("elegir." + clave, datos);
    const piezas = [];
    if (fase === "apuntar") {
      piezas.push(h("p", { text: t("senalaD") }), h("div", { class: "botones" }, boton("cancelar", cerrar)));
    } else if (fase === "confirmar") {
      const r = recuadro(elegido), grande = encima(elegido) ? !quedaPagina(elegido) : r.width * r.height > innerWidth * innerHeight * 0.6;
      const otros = parecidos(elegido);
      piezas.push(
        h("p", { class: grande ? "ojo" : "", text: grande ? t("grande") : t("confirmaD", { sitio: SITIO }) }),
        h("div", {},
          otros && h("label", {}, h("input", { type: "checkbox", checked: conParecidos, onchange: (e) => { conParecidos = e.target.checked; alumbrar(); } }), t("parecidos", { n: otros.n })),
          h("div", { class: "botones" },
            boton("ocultar", ocultar, "prim"),
            boton("mas", mayor, "", { disabled: !elegible(elegido.parentElement) }),
            boton("menos", menor, "", { disabled: !menores.length })),
          h("div", { class: "botones" }, boton("otro", apuntar, "enlace"), boton("cancelar", cerrar, "enlace"))));
    } else {
      const suelta = ultimos.length > 1 || cerradas.length > 0;
      piezas.push(h("p", { text: fase === "fallo" ? t("fallo") : suelta ? t("suelta") + " " + t("hechoD") : t("hechoD") }),
        h("div", { class: "botones" }, boton("listo", cerrar, "prim"), boton("seguir", apuntar), fase === "hecho" && boton("deshacer", deshacer, "enlace")));
    }
    const titulo = { apuntar: "senala", confirmar: "confirma", hecho: "hecho", fallo: "titulo" }[fase];
    ficha.replaceChildren(h("div", { class: "franja", "aria-hidden": "true" }),
      h("div", { class: "cuerpo" }, guardia, h("h2", { id: "t", role: "status", text: t(titulo) }), ...piezas));
    ficha.setAttribute("aria-labelledby", "t");
    ficha.setAttribute("lang", L.idioma);
    P.posar(guardia, { apuntar: "atento", confirmar: "alto", hecho: "celebra", fallo: "pena" }[fase]);
    P.encender(guardia, fase === "hecho" ? "sin-alertas" : "precaucion");
    capa.style.cursor = fase === "hecho" ? "default" : "";
    ficha.querySelector("button")?.focus({ preventScroll: true });
    alumbrar();
  }

  // Pone una luz sobre cada cosa que se ocultaría.
  let cuadro = 0;
  function alumbrar() {
    cuadro = 0;
    if (!elegido?.isConnected || fase === "hecho" || fase === "fallo") return luces.replaceChildren();
    const otros = conParecidos && fase === "confirmar" ? parecidos(elegido) : null;
    const todos = [elegido, ...(otros ? [...document.querySelectorAll(otros.selector)].filter((e) => e !== elegido) : [])].slice(0, 80);
    while (luces.children.length > todos.length) luces.lastChild.remove();
    while (luces.children.length < todos.length) luces.append(h("div", { class: "luz" }));
    todos.forEach((e, i) => {
      const luz = luces.children[i];
      let { left, top, right, bottom } = recuadro(aLaVista(e));
      // Si se sale de la ventana, el borde de luz se ve por dentro.
      if (right > 0 && bottom > 0 && left < innerWidth && top < innerHeight) {
        left = Math.max(left, 5);
        top = Math.max(top, 5);
        right = Math.min(right, document.documentElement.clientWidth - 5);
        bottom = Math.min(bottom, innerHeight - 5);
      }
      luz.classList.toggle("una", i === 0);
      luz.style.cssText = `left:${left}px;top:${top}px;width:${Math.max(0, right - left)}px;height:${Math.max(0, bottom - top)}px`;
    });
  }
  // De un envoltorio vacío, lo que flota dentro y no es el velo.
  function aLaVista(e) {
    if (!sinCuerpo(e)) return e;
    const dentro = [...e.querySelectorAll("*")].filter((n) => !sinCuerpo(n) && fijo(n));
    return dentro.find((n) => !tapa(n)) || dentro[0] || e;
  }
  const realumbrar = () => { cuadro ||= requestAnimationFrame(alumbrar); };

  // Lo que hay bajo el puntero y, dentro de ello, lo más pequeño que se podría
  // elegir en su lugar.
  function debajo(x, y) {
    let e = document.elementsFromPoint(x, y).find((n) => n !== host);
    if (!elegible(e)) return { e: null, dentro: [] };
    e = agrandar(e);
    const todo = aviso(e), dentro = [];
    for (; todo && e !== todo; e = agrandar(e.parentElement)) {
      if (!todo.contains(e)) return { e: todo, dentro };
      dentro.push(e);
    }
    return { e, dentro };
  }
  function elegir(e, antes = []) {
    if (!elegible(e)) return;
    elegido = e;
    menores = antes;
    conParecidos = false;
    fase = "confirmar";
    pintar();
  }
  const mayor = () => { if (elegible(elegido.parentElement)) elegir(agrandar(elegido.parentElement), [...menores, elegido]); };
  const menor = () => { if (menores.length) elegir(menores.at(-1), menores.slice(0, -1)); };
  function apuntar() {
    fase = "apuntar";
    elegido = null;
    menores = [];
    conParecidos = false;
    pintar();
  }

  // ------------------------------------------------------ guardar y deshacer
  const aplicar = () => oculta.replaceSync(puestos.map((s) => poner.SOLTAR[s] || s + "{display:none!important}").join("\n"));
  async function anotar(cambiar) {
    const { ocultos } = await chrome.storage.local.get("ocultos");
    const todos = { ...(ocultos && typeof ocultos === "object" ? ocultos : {}) };
    todos[SITIO] = cambiar(Array.isArray(todos[SITIO]) ? todos[SITIO] : []).slice(-POR_SITIO);
    if (!todos[SITIO].length) delete todos[SITIO];
    await chrome.storage.local.set({ ocultos: todos });
  }
  async function ocultar() {
    const selector = (conParecidos && parecidos(elegido)?.selector) || camino(elegido);
    ultimos = [selector, ...(encima(elegido) ? ataduras() : [])];
    puestos.push(...ultimos);
    aplicar();
    cerradas = poner.cerrarOcultas();
    colocar();
    try {
      await anotar((lista) => [...lista.filter((s) => !ultimos.includes(s)), ...ultimos]);
      fase = "hecho";
    } catch {
      quitar();
      fase = "fallo";
    }
    pintar();
  }
  function quitar() {
    puestos = puestos.filter((s) => !ultimos.includes(s));
    aplicar();
    for (const d of cerradas) if (d.isConnected && !d.open) d.showModal();
    colocar();
  }
  async function deshacer() {
    quitar();
    try { await anotar((lista) => lista.filter((s) => !ultimos.includes(s))); } catch { /* al recargar se verá como estaba */ }
    apuntar();
  }

  // ------------------------------------------------------------------- manos
  capa.addEventListener("pointermove", (e) => {
    if (fase !== "apuntar") return;
    const nuevo = debajo(e.clientX, e.clientY).e;
    if (nuevo !== elegido) { elegido = nuevo; realumbrar(); }
  });
  capa.addEventListener("click", (e) => {
    if (!e.isTrusted || fase === "hecho" || fase === "fallo") return;
    const { e: nuevo, dentro } = debajo(e.clientX, e.clientY);
    elegir(nuevo, dentro);
  });
  function tecla(e) {
    if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); cerrar(); return; }
    if (fase !== "confirmar" || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.key === "ArrowUp") mayor(); else menor();
  }
  addEventListener("keydown", tecla, true);
  addEventListener("scroll", realumbrar, { capture: true, passive: true });
  addEventListener("resize", realumbrar, { passive: true });
  // La web no se entera de lo que haces en la ficha: ni cierra sus menús por
  // tus clics ni se lleva el foco de vuelta a su ventana.
  for (const que of ["click", "contextmenu", "pointerdown", "pointerup", "pointermove", "mousedown", "mouseup", "mousemove", "keydown", "keyup"]) host.addEventListener(que, (e) => e.stopPropagation());
  const callar = (e) => { if (e.target === host) e.stopImmediatePropagation(); };
  for (const que of ["focus", "focusin"]) addEventListener(que, callar, true);
  const vigia = new MutationObserver(() => colocar());
  vigia.observe(document, { subtree: true, attributes: true, attributeFilter: ["open"] });
  function cerrar() {
    vigia.disconnect();
    for (const que of ["focus", "focusin"]) removeEventListener(que, callar, true);
    removeEventListener("keydown", tecla, true);
    removeEventListener("scroll", realumbrar, true);
    removeEventListener("resize", realumbrar);
    host.remove();
    // Lo ocultado sigue oculto hasta que se recargue; luego lo hace propios.js.
    if (!puestos.length) document.adoptedStyleSheets = document.adoptedStyleSheets.filter((x) => x !== oculta);
    delete globalThis.CentinelaElegir;
    chrome.runtime.sendMessage({ centinela: "elegido" }).catch(() => { /* la extensión se acaba de actualizar */ });
  }

  // ------------------------------------------------------------------- abrir
  // En la capa más alta del navegador, por encima de avisos y ventanas de la
  // web. Con una ventana modal abierta solo responde lo que está dentro de ella:
  // entonces se pone dentro.
  function colocar() {
    const modales = [...document.querySelectorAll("dialog:modal")];
    const donde = modales.find((d) => d.contains(document.activeElement)) || modales.at(-1) || document.documentElement;
    if (host.parentNode === donde) return;
    donde.append(host);
    try { host.showPopover(); } catch { /* queda por z-index */ }
  }
  host.setAttribute("popover", "manual");
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, oculta];
  colocar();
  chrome.storage.local.get(["idioma", "ajustes"]).then((v) => {
    L = X.crear(X.resolver(v.idioma));
    const tema = v.ajustes?.tema;
    host.toggleAttribute("data-noche", tema === "noche" || (tema !== "dia" && matchMedia("(prefers-color-scheme: dark)").matches));
  }).catch(() => { /* como venga el navegador */ }).finally(pintar);
})();
