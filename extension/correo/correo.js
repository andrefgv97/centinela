// Centinela — Correo seguro (opcional).
// Solo se ejecuta en Gmail y Outlook web, y solo si el usuario lo activa.
// Lee el correo que tienes abierto en pantalla (remitente, enlaces, nombres de
// adjuntos y texto), lo analiza con motor.js y muestra un aviso. No envía nada a
// ningún sitio, no guarda el contenido de tus correos y no usa eval ni innerHTML.
(() => {
  "use strict";
  if (window.top !== window || globalThis.__centinelaCorreo) return;
  globalThis.__centinelaCorreo = true;
  const C = globalThis.CentinelaCorreo;
  if (!C) return;

  const GMAIL = location.hostname === "mail.google.com";
  const RE_CORREO = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
  const RE_ARCHIVO = /^[^\\/:*?"<>|\r\n]{1,200}\.[a-z0-9]{1,12}$/i;
  const visible = (el) => el.isConnected && el.getClientRects().length > 0;
  const textoDe = (el) => (el ? (el.innerText || el.textContent || "") : "");

  // ----------------------------------------------------- lectura del correo
  // Gmail: cada mensaje abierto es un .adn con el cuerpo en .a3s.
  function mensajesGmail() {
    const r = [];
    for (const cont of document.querySelectorAll("div.adn")) {
      const cuerpos = [...cont.querySelectorAll("div.a3s")].filter(visible);
      if (!cuerpos.length) continue;
      const rem = cont.querySelector(".gD[email]") || cont.querySelector("span[email]");
      const adjuntos = new Set();
      for (const el of cont.querySelectorAll("[download_url]")) {
        const partes = (el.getAttribute("download_url") || "").split(":");
        if (partes.length > 2 && partes[1]) adjuntos.add(partes[1]);
      }
      for (const el of cont.querySelectorAll(".aV3, .aQA span[title]")) {
        const n = (el.textContent || el.getAttribute("title") || "").trim();
        if (RE_ARCHIVO.test(n)) adjuntos.add(n);
      }
      r.push({
        clave: cont,
        cuerpos,
        remitente: { nombre: rem?.getAttribute("name") || rem?.textContent || "", correo: rem?.getAttribute("email") || "" },
        asunto: textoDe(document.querySelector("h2.hP")).trim(),
        adjuntos: [...adjuntos],
      });
    }
    return r;
  }

  // Outlook web: el cuerpo lleva una etiqueta accesible ("Cuerpo del mensaje",
  // "Message body"...). Subimos hasta el contenedor que también tiene la cabecera.
  const SEL_CUERPO_OUTLOOK = [
    '[aria-label="Cuerpo del mensaje"]', '[aria-label="Message body"]', '[aria-label="Corps du message"]',
    '[aria-label="Nachrichtentext"]', '[aria-label="Corpo da mensagem"]', '[aria-label="Corpo del messaggio"]',
    'div[role="document"]',
  ].join(",");

  function remitenteEn(cont, cuerpo) {
    const fuera = (el) => !cuerpo.contains(el);
    for (const el of cont.querySelectorAll("[title], [aria-label]")) {
      if (!fuera(el)) continue;
      const v = `${el.getAttribute("title") || ""} ${el.getAttribute("aria-label") || ""}`;
      const m = RE_CORREO.exec(v);
      if (m) return { nombre: (el.textContent || v).replace(m[0], "").replace(/[<>]/g, "").trim(), correo: m[0] };
    }
    const caminante = document.createTreeWalker(cont, NodeFilter.SHOW_TEXT);
    for (let n = caminante.nextNode(), i = 0; n && i < 400; n = caminante.nextNode(), i++) {
      if (!fuera(n.parentElement)) continue;
      const m = /<\s*([^<>\s]+@[^<>\s]+)\s*>/.exec(n.data) || RE_CORREO.exec(n.data);
      if (m) {
        const correo = m[1] || m[0];
        const nombre = (n.parentElement.parentElement?.textContent || "").replace(m[0], "").replace(/[<>]/g, "").trim();
        return { nombre: nombre.slice(0, 120), correo };
      }
    }
    return { nombre: "", correo: "" };
  }

  function adjuntosEn(cont, cuerpo) {
    const r = new Set();
    for (const el of cont.querySelectorAll('[role="option"], [role="listitem"], [role="button"], [download], [title]')) {
      if (cuerpo.contains(el)) continue;
      for (const v of [el.getAttribute("title"), el.getAttribute("aria-label"), el.getAttribute("download")]) {
        const n = (v || "").split(/\n| \u2013 | - |,/)[0].trim();
        if (n && !n.includes("@") && !/^https?:/i.test(n) && RE_ARCHIVO.test(n) && !/^www\./i.test(n)) r.add(n);
      }
      if (r.size > 30) break;
    }
    return [...r];
  }

  function mensajesOutlook() {
    const r = [];
    for (const cuerpo of document.querySelectorAll(SEL_CUERPO_OUTLOOK)) {
      if (!visible(cuerpo) || cuerpo.closest("[contenteditable='true']")) continue;
      let cont = cuerpo.parentElement, rem = { nombre: "", correo: "" };
      for (let i = 0; cont && i < 10; i++, cont = cont.parentElement) {
        rem = remitenteEn(cont, cuerpo);
        if (rem.correo) break;
      }
      cont ||= cuerpo;
      const titulo = cont.querySelector('[role="heading"]') || document.querySelector('[role="main"] [role="heading"]');
      r.push({ clave: cuerpo, cuerpos: [cuerpo], remitente: rem, asunto: textoDe(titulo).trim(), adjuntos: adjuntosEn(cont, cuerpo) });
    }
    return r;
  }

  // ------------------------------------------------------------- análisis
  const resultados = new WeakMap(); // clave del mensaje -> { firma, res }
  const yaAbierto = new WeakSet();

  function analizar(m) {
    const enlaces = [];
    let cuerpo = "";
    for (const b of m.cuerpos) {
      cuerpo += textoDe(b).slice(0, 60000) + "\n";
      for (const a of b.querySelectorAll("a[href]")) {
        enlaces.push({ href: a.href, texto: (a.textContent || "").trim().slice(0, 300), el: a });
        if (enlaces.length >= 300) break;
      }
    }
    const firma = `${m.remitente.correo}|${cuerpo.length}|${enlaces.length}|${m.adjuntos.join("/")}`;
    const previo = resultados.get(m.clave);
    if (previo && previo.firma === firma) return previo.res;
    const res = C.analizarCorreo({ remitente: m.remitente, asunto: m.asunto, cuerpo, enlaces, adjuntos: m.adjuntos });
    const porHref = new Map(res.enlacesRiesgo.map((x) => [x.href, x]));
    for (const e of enlaces) {
      const x = porHref.get(e.href);
      if (x) { e.el.setAttribute("data-centinela-riesgo", x.sev); e.el.setAttribute("data-centinela-motivo", x.motivo); }
    }
    resultados.set(m.clave, { firma, res });
    return res;
  }

  // ----------------------------------------------------------------- panel
  const COLORES = { peligroso: "#c4202e", sospechoso: "#b25e00", precaucion: "#8a6d00", "sin-alertas": "#13875a" };
  const NOMBRES = { peligroso: "Peligroso", sospechoso: "Sospechoso", precaucion: "Precaución", "sin-alertas": "Sin alertas" };
  const SEV = { critica: "Grave", alta: "Alta", media: "Media", baja: "Leve" };
  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; font: 13px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; }
    .caja { position: fixed; right: 16px; bottom: 16px; z-index: 2147483646; max-width: min(380px, calc(100vw - 32px));
      color: #15181e; background: #fff; border: 1px solid #d6dae2; border-radius: 12px; box-shadow: 0 12px 32px -12px rgba(0,0,0,.35); }
    @media (prefers-color-scheme: dark) { .caja { color: #e6ebf3; background: #1b2130; border-color: #2d3850; } .det { color: #b7c3d6 !important; } }
    .pastilla { display: flex; align-items: center; gap: 8px; width: 100%; padding: 8px 12px; border: 0; background: none; color: inherit; cursor: pointer; text-align: left; }
    .punto { width: 10px; height: 10px; border-radius: 50%; flex: none; }
    .nivel { font-weight: 700; }
    .cuerpo { max-height: min(60vh, 520px); overflow: auto; padding: 0 12px 12px; }
    ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
    li { padding: 8px 10px; border-radius: 8px; background: rgba(127,127,127,.08); border-left: 4px solid var(--c); }
    .tit { font-weight: 700; }
    .sev { font-size: 11px; font-weight: 700; color: var(--c); text-transform: uppercase; letter-spacing: .04em; margin-left: 6px; }
    .det { margin-top: 2px; color: #3a4150; overflow-wrap: anywhere; }
    .msj { font-weight: 700; margin: 10px 0 6px; overflow-wrap: anywhere; }
    .nota { margin-top: 10px; font-size: 11.5px; opacity: .75; }
    .aviso { padding: 12px; display: grid; gap: 8px; }
    .aviso .url { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 12px; overflow-wrap: anywhere; opacity: .85; }
    .botones { display: flex; gap: 8px; justify-content: flex-end; flex-wrap: wrap; }
    button.b { padding: 6px 12px; border-radius: 8px; border: 1px solid #c9ced8; background: transparent; color: inherit; cursor: pointer; font-weight: 600; }
    button.b.prim { background: #c4202e; border-color: #c4202e; color: #fff; }
    button:focus-visible { outline: 2px solid #2250c8; outline-offset: 2px; }
  `;

  let anfitrion, raiz, caja, abierto = false, aviso = null, ultimo = [];
  function crearPanel() {
    anfitrion = document.createElement("centinela-correo");
    raiz = anfitrion.attachShadow({ mode: "closed" });
    const hoja = new CSSStyleSheet();
    hoja.replaceSync(CSS);
    raiz.adoptedStyleSheets = [hoja];
    caja = document.createElement("section");
    caja.className = "caja";
    caja.setAttribute("aria-label", "Centinela: Correo seguro");
    raiz.append(caja);
    document.documentElement.append(anfitrion);
  }
  const el = (tag, clase, texto) => { const e = document.createElement(tag); if (clase) e.className = clase; if (texto != null) e.textContent = texto; return e; };

  function pintar(lista) {
    ultimo = lista;
    if (!lista.length) { if (anfitrion) anfitrion.hidden = true; return; }
    if (!anfitrion) crearPanel();
    if (!anfitrion.isConnected) document.documentElement.append(anfitrion);
    anfitrion.hidden = false;
    caja.replaceChildren();
    if (aviso) return pintarAviso();
    const rangos = ["sin-alertas", "precaucion", "sospechoso", "peligroso"];
    const peor = lista.reduce((p, x) => (rangos.indexOf(x.res.nivel) > rangos.indexOf(p) ? x.res.nivel : p), "sin-alertas");
    const total = lista.reduce((n, x) => n + x.res.hallazgos.filter((h) => h.sev !== "info").length, 0);
    const boton = el("button", "pastilla");
    boton.setAttribute("aria-expanded", String(abierto));
    const punto = el("span", "punto"); punto.style.background = COLORES[peor];
    boton.append(punto, el("span", "nivel", `Correo seguro: ${NOMBRES[peor]}`), el("span", "", total ? `(${total} ${total === 1 ? "motivo" : "motivos"})` : ""));
    boton.addEventListener("click", () => { abierto = !abierto; pintar(ultimo); });
    caja.append(boton);
    if (!abierto) return;
    const cuerpo = el("div", "cuerpo");
    for (const { m, res } of lista) {
      if (lista.length > 1) cuerpo.append(el("div", "msj", `${m.remitente.nombre || m.remitente.correo || "Mensaje"}: ${NOMBRES[res.nivel]}`));
      if (!res.hallazgos.length) { cuerpo.append(el("div", "det", "No se encontraron señales de riesgo en este correo.")); continue; }
      const ul = el("ul");
      for (const h of res.hallazgos.slice(0, 12)) {
        const li = el("li");
        li.style.setProperty("--c", { critica: "#c4202e", alta: "#d04a1c", media: "#b25e00", baja: "#6b7280" }[h.sev] || "#6b7280");
        const t = el("div", "tit", h.titulo);
        t.append(el("span", "sev", SEV[h.sev] || ""));
        li.append(t, el("div", "det", h.detalle));
        ul.append(li);
      }
      cuerpo.append(ul);
    }
    cuerpo.append(el("div", "nota", "Revisión hecha en tu equipo, sin enviar nada. No es una garantía: ante la duda, no hagas clic y entra al sitio escribiendo tú la dirección."));
    caja.append(cuerpo);
  }

  function pintarAviso() {
    const { href, motivo } = aviso;
    const d = el("div", "aviso");
    d.setAttribute("role", "alertdialog");
    d.append(el("div", "tit", "Centinela frenó este enlace"), el("div", "det", motivo || "El enlace parece peligroso."), el("div", "url", href));
    const botones = el("div", "botones");
    const no = el("button", "b prim", "No abrir");
    const si = el("button", "b", "Abrir de todos modos");
    no.addEventListener("click", () => { aviso = null; pintar(ultimo); });
    si.addEventListener("click", () => { aviso = null; pintar(ultimo); window.open(href, "_blank", "noopener,noreferrer"); });
    botones.append(no, si);
    d.append(botones);
    caja.append(d);
    no.focus();
  }

  // Frena los clics en enlaces graves y pide confirmación.
  function alClic(e) {
    if (e.type === "auxclick" && e.button !== 1) return;
    const a = e.target instanceof Element ? e.target.closest("a[data-centinela-riesgo]") : null;
    if (!a) return;
    const sev = a.getAttribute("data-centinela-riesgo");
    if (sev !== "critica" && sev !== "alta") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    aviso = { href: a.href, motivo: a.getAttribute("data-centinela-motivo") };
    pintar(ultimo.length ? ultimo : [{ m: { remitente: {} }, res: { nivel: "peligroso", hallazgos: [] } }]);
  }
  window.addEventListener("click", alClic, true);
  window.addEventListener("auxclick", alClic, true);

  // ------------------------------------------------------------ ciclo
  let pendiente = 0;
  function escanear() {
    pendiente = 0;
    try {
      const mensajes = GMAIL ? mensajesGmail() : mensajesOutlook();
      const lista = mensajes.map((m) => ({ m, res: analizar(m) }));
      for (const { m, res } of lista) {
        if (res.nivel === "peligroso" && !yaAbierto.has(m.clave)) { yaAbierto.add(m.clave); abierto = true; }
      }
      if (aviso) { ultimo = lista; return; }
      pintar(lista);
    } catch (err) {
      console.debug("Centinela (Correo seguro):", err);
    }
  }
  const programar = () => { if (!pendiente) pendiente = setTimeout(escanear, 600); };
  new MutationObserver((cambios) => {
    if (cambios.every((c) => anfitrion && (c.target === anfitrion || anfitrion.contains(c.target)))) return;
    programar();
  }).observe(document.documentElement, { childList: true, subtree: true });
  addEventListener("hashchange", programar);
  programar();
})();
