// Centinela — Correo seguro (opcional).
// Solo se ejecuta en Gmail y Outlook web, y solo si el usuario lo activa.
// Lee el correo que tienes abierto en pantalla (remitente, enlaces, nombres de
// adjuntos y texto), lo analiza con motor.js y pone una ficha con el veredicto
// encima del mensaje. No envía nada a ningún sitio y no guarda el contenido de
// tus correos; lo único que guarda, si tú lo pides, es la lista de remitentes
// en los que confías. Sin eval y sin innerHTML: todo se escribe con textContent,
// dentro de un árbol cerrado (Shadow DOM) que la página no puede leer.
(() => {
  "use strict";
  const raizDoc = document.documentElement;
  // La página de práctica de la propia extensión carga este mismo archivo. El
  // modo de práctica solo existe allí: un sitio web no puede encenderlo.
  const DEMO = location.protocol === "chrome-extension:" && raizDoc.dataset.centinelaDemo === "1";
  if ((!DEMO && window.top !== window) || globalThis.__centinelaCorreo) return;
  globalThis.__centinelaCorreo = true;
  const C = globalThis.CentinelaCorreo, X = globalThis.CentinelaTextos, P = globalThis.CentinelaDibujos;
  if (!C || !X || !P) return;

  const GMAIL = DEMO || location.hostname === "mail.google.com";
  const RE_ARCHIVO = /^[^\\/:*?"<>|\r\n]{1,200}\.[a-z0-9]{1,12}$/i;
  const ORDEN_NIVEL = ["sin-alertas", "precaucion", "sospechoso", "peligroso"];
  const visible = (el) => el.isConnected && el.getClientRects().length > 0;
  const textoDe = (el) => (el ? (el.innerText || el.textContent || "") : "");
  const corto = (t) => Array.from(String(t || "").replace(/\s+/g, " ").trim()).slice(0, 79).join("");
  const depurar = (err) => console.debug("Centinela (Correo seguro):", err);

  // ------------------------------------------------------------- ajustes
  const almacen = globalThis.chrome?.storage?.local || null;
  let L = X.crear(X.resolver("auto"));
  let confiables = new Set();
  let avisarLimpios = true;
  let activo = DEMO || !almacen;
  function aplicarAjustes(v) {
    if (!DEMO && "correo" in v) activar(v.correo === true);
    if ("idioma" in v) L = X.crear(X.resolver(v.idioma));
    if ("correoConfiables" in v && !DEMO) confiables = new Set((Array.isArray(v.correoConfiables) ? v.correoConfiables : []).filter((x) => typeof x === "string"));
    if ("correoLimpios" in v && !DEMO) avisarLimpios = v.correoLimpios !== false;
  }
  function confiar(correo, si) {
    const c = String(correo || "").trim().toLowerCase();
    if (!c) return;
    if (si) confiables.add(c); else confiables.delete(c);
    // En la práctica la lista vive solo en memoria: no toca la tuya.
    if (!DEMO && almacen) almacen.set({ correoConfiables: [...confiables].slice(-500) }).catch(depurar);
    programar(0);
  }

  // ----------------------------------------------------- lectura del correo
  // Gmail: cada mensaje abierto es un .adn con el cuerpo en .a3s.
  function mensajesGmail() {
    const r = [];
    for (const cont of document.querySelectorAll("div.adn")) {
      if (DEMO && cont.hasAttribute("data-centinela-espera")) continue;
      const cuerpos = [...cont.querySelectorAll("div.a3s")].filter((b) => visible(b) && !b.isContentEditable);
      if (!cuerpos.length) continue;
      const rem = cont.querySelector(".gD[email]") || cont.querySelector("span[email]");
      const adjuntos = new Set();
      for (const el of cont.querySelectorAll("[download_url]")) {
        const partes = (el.getAttribute("download_url") || "").split(":");
        if (partes.length > 2 && partes[1]) adjuntos.add(partes[1]);
      }
      for (const el of cont.querySelectorAll(".aV3, .aQA span[title]")) {
        // Gmail puede recortar el nombre visible y conservarlo completo en title.
        for (const valor of [el.textContent, el.getAttribute("title")]) {
          const n = (valor || "").trim();
          if (RE_ARCHIVO.test(n)) adjuntos.add(n);
        }
      }
      const otros = [...cont.querySelectorAll("[email]")].slice(0, 60).map((el) => el.getAttribute("email") || "");
      r.push({
        clave: cont,
        cuerpos,
        ancla: cuerpos[0].closest(".ii") || cuerpos[0],
        otros,
        remitente: { nombre: rem?.getAttribute("name") || rem?.textContent || "", correo: rem?.getAttribute("email") || "" },
        asunto: textoDe((DEMO ? cont.closest("[data-centinela-hilo]") : document)?.querySelector("h2.hP") || document.querySelector("h2.hP")).trim(),
        adjuntos: [...adjuntos],
      });
    }
    return r;
  }

  // Outlook web: el cuerpo lleva una etiqueta accesible («Cuerpo del mensaje»,
  // «Message body»…). Subimos hasta el contenedor que también tiene la cabecera.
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
      const correo = C.extraerCorreo(v);
      if (correo) return { nombre: (el.textContent || v).replace(correo, "").replace(/[<>]/g, "").trim(), correo };
    }
    const caminante = document.createTreeWalker(cont, NodeFilter.SHOW_TEXT);
    for (let n = caminante.nextNode(), i = 0; n && i < 400; n = caminante.nextNode(), i++) {
      if (!fuera(n.parentElement)) continue;
      const m = /<\s*([^<>\s]+@[^<>\s]+)\s*>/.exec(n.data);
      const correo = m?.[1] || C.extraerCorreo(n.data);
      if (correo) {
        const nombre = (n.parentElement.parentElement?.textContent || "").replace(m?.[0] || correo, "").replace(/[<>]/g, "").trim();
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
        const nombre = (v || "").trim();
        // El propio archivo puede llamarse «Pedido - enero.pdf.exe».
        const n = RE_ARCHIVO.test(nombre) ? nombre : nombre.split(/\n| \u2013 | - |,/)[0].trim();
        if (n && !n.includes("@") && !/^https?:/i.test(n) && RE_ARCHIVO.test(n) && !/^www\./i.test(n)) r.add(n);
      }
      if (r.size > 30) break;
    }
    return [...r];
  }

  function mensajesOutlook() {
    const r = [];
    for (const cuerpo of document.querySelectorAll(SEL_CUERPO_OUTLOOK)) {
      if (!visible(cuerpo) || cuerpo.isContentEditable) continue;
      let cont = cuerpo.parentElement, rem = { nombre: "", correo: "" };
      for (let i = 0; cont && i < 10; i++, cont = cont.parentElement) {
        rem = remitenteEn(cont, cuerpo);
        if (rem.correo) break;
      }
      cont ||= cuerpo;
      const titulo = cont.querySelector('[role="heading"]') || document.querySelector('[role="main"] [role="heading"]');
      // En Outlook la ficha va flotando: no se inserta nada dentro de su árbol.
      r.push({ clave: cuerpo, cuerpos: [cuerpo], ancla: null, otros: [], remitente: rem, asunto: textoDe(titulo).trim(), adjuntos: adjuntosEn(cont, cuerpo) });
    }
    return r;
  }

  // Tu propia dirección, para detectar dominios que imitan al tuyo. Gmail la
  // muestra en el título de la pestaña; si no se encuentra, no pasa nada.
  let tituloVisto = null, propio = null;
  function propioCorreo() {
    if (DEMO) return raizDoc.dataset.centinelaPropio || null;
    if (!GMAIL) return null;
    if (document.title !== tituloVisto) {
      tituloVisto = document.title;
      propio = C.extraerCorreo(tituloVisto).toLowerCase() || propio;
    }
    return propio;
  }

  // ------------------------------------------------------------- análisis
  let riesgoDe = new Map(); // solo enlaces marcados en los mensajes aún abiertos
  let revision = 0;
  const SEL_CUERPO = "div.a3s, " + SEL_CUERPO_OUTLOOK;

  function marcar(a, x) {
    if (x) {
      riesgoDe.set(a, x);
      if (a.getAttribute("data-centinela-riesgo") !== x.sev) a.setAttribute("data-centinela-riesgo", x.sev);
      // Descripción para lectores de pantalla (no se ve).
      if (!a.hasAttribute("aria-description") || a.hasAttribute("data-centinela-desc")) {
        const d = `Centinela: ${L.motivo(x.hallazgos[0]).titulo}`;
        if (a.getAttribute("aria-description") !== d) a.setAttribute("aria-description", d);
        if (!a.hasAttribute("data-centinela-desc")) a.setAttribute("data-centinela-desc", "");
      }
    } else {
      riesgoDe.delete(a);
      a.removeAttribute("data-centinela-riesgo");
      if (a.hasAttribute("data-centinela-desc")) { a.removeAttribute("aria-description"); a.removeAttribute("data-centinela-desc"); }
    }
  }

  // `previos`: direcciones de los mensajes anteriores de la misma conversación.
  function analizar(m, previos, pulsado) {
    const enlaces = [];
    const leerEnlace = (a) => ({ href: typeof a.href === "string" ? a.href : a.getAttribute("href") || "", texto: corto(a.textContent) });
    let cuerpo = "", imagenes = 0, formularios = 0, claves = 0;
    for (const b of m.cuerpos) {
      cuerpo += textoDe(b).slice(0, 60000) + "\n";
      for (const a of b.querySelectorAll("a[href]")) {
        if (enlaces.length >= 300) break;
        enlaces.push({ ...leerEnlace(a), el: a });
      }
      for (const img of b.querySelectorAll("img")) if ((img.naturalWidth || img.width) >= 80) imagenes++;
      formularios += b.querySelectorAll("form").length;
      claves += b.querySelectorAll('input[type="password" i]').length;
    }
    const correo = (m.remitente.correo || "").trim().toLowerCase();
    const confiable = !!correo && confiables.has(correo);
    const mio = propioCorreo();
    // Con quién comparar el dominio del remitente: quienes ya estaban en la
    // conversación, los destinatarios de este mensaje y tus remitentes de confianza.
    const conocidos = [...new Set([...previos, ...m.otros, ...confiables].map((x) => String(x).trim().toLowerCase()))].filter((x) => x && x !== correo);
    const datos = {
      remitente: m.remitente, asunto: m.asunto, cuerpo, adjuntos: m.adjuntos, imagenes,
      formularios: { total: formularios, clave: claves }, propio: mio, confiable, conocidos,
    };
    // Los lectores reutilizan el DOM. El tamaño del texto o los primeros enlaces
    // no bastan para determinar si sigue siendo el mismo mensaje.
    const v = vistaDe(m);
    const firma = JSON.stringify([datos, enlaces.map((e) => [e.href, e.texto])]);
    if (firma !== v.firmaCorreo) {
      v.res = C.analizarCorreo({ ...datos, enlaces });
      v.firmaCorreo = firma;
      v.revision = ++revision;
      // Una confirmación de confianza o un aviso cerrado son del mensaje anterior.
      v.estado = { abierto: 0, pregunta: false, nuevo: true, oculta: false };
    }
    const res = v.res;
    const porClave = new Map(res.enlacesRiesgo.map((x) => [x.href + "\u0000" + x.texto, x]));
    for (const e of enlaces) marcar(e.el, porClave.get(e.href + "\u0000" + e.texto));
    // Conservamos el límite de 300 por lectura. Si el usuario pulsa otro enlace,
    // lo revisamos aparte con el mismo contexto, sin desplazar los anteriores.
    if (pulsado && enlaces.length === 300 && !enlaces.some((e) => e.el === pulsado) && m.cuerpos.some((b) => b.contains(pulsado))) {
      const clic = C.analizarCorreo({ ...datos, enlaces: [leerEnlace(pulsado)] });
      marcar(pulsado, clic.enlacesRiesgo[0]);
    }
    return res;
  }

  // ---------------------------------------------------------------- estilos
  const CSS = `
    :host { all: initial; display: block; margin: 6px 0 14px;
      --papel: #f6f1e6; --sombra: #e9e0cf; --tinta: #16202b; --suave: #44505c; --rojo: #c4202e; --naranja: #a8480a;
      --ambar: #7a5600; --verde: #1f7a4d; --azul: #1f4e8c; --luz: #ffd98a; --linea: rgba(22,32,43,.26);
      --f-texto: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      --f-sello: Bahnschrift, "DIN Condensed", "Avenir Next Condensed", "Roboto Condensed", "Arial Narrow", "Helvetica Neue", Arial, sans-serif;
      --f-maquina: ui-monospace, "Cascadia Mono", "SF Mono", Menlo, Consolas, "Roboto Mono", "Liberation Mono", monospace; }
    :host([data-flota]) { position: fixed; right: 16px; bottom: 16px; z-index: 2147483646; margin: 0;
      width: min(430px, calc(100vw - 32px)); max-height: min(72vh, 660px); overflow: auto; overscroll-behavior: contain; }
    :host([data-pista]) { position: fixed; left: 0; top: 0; z-index: 2147483647; margin: 0; pointer-events: none; }
    :host([data-alto]) { display: contents; margin: 0; }
    * { box-sizing: border-box; }
    .noche { --papel: #1e2a37; --sombra: #16202b; --tinta: #f6f1e6; --suave: #c9c2b3; --azul: #9cc4ff; --linea: rgba(246,241,230,.26); }
    .n-peligroso { --nivel: var(--rojo); } .n-sospechoso { --nivel: var(--naranja); }
    .n-precaucion { --nivel: var(--ambar); } .n-sin-alertas { --nivel: var(--verde); }

    .ficha, .hoja { position: relative; color: var(--tinta); font: 13px/1.45 var(--f-texto); text-align: left; direction: ltr;
      background: repeating-linear-gradient(0deg, rgba(22,32,43,.03) 0 1px, transparent 1px 3px),
        repeating-linear-gradient(90deg, rgba(22,32,43,.022) 0 1px, transparent 1px 34px),
        linear-gradient(180deg, #fcf9f1, var(--papel) 42%, #efe8d8);
      border: 1px solid var(--linea); border-left: 5px solid var(--nivel); border-radius: 4px; overflow: hidden; max-width: 780px;
      box-shadow: 0 1px 0 rgba(255,255,255,.9) inset, 0 1px 2px rgba(22,32,43,.16), 0 12px 24px -18px rgba(22,32,43,.55); }
    .noche.ficha, .noche .hoja { background: repeating-linear-gradient(0deg, rgba(246,241,230,.035) 0 1px, transparent 1px 3px),
        linear-gradient(180deg, #24323f, var(--papel) 45%, #19232e);
      box-shadow: 0 1px 0 rgba(246,241,230,.08) inset, 0 12px 24px -14px rgba(0,0,0,.85); }
    .franja { height: 5px; background: repeating-linear-gradient(135deg, #c4202e 0 9px, transparent 9px 18px, #1f4e8c 18px 27px, transparent 27px 36px); }
    .noche .franja { background: repeating-linear-gradient(135deg, #c4202e 0 9px, transparent 9px 18px, #9cc4ff 18px 27px, transparent 27px 36px); }

    .cab { display: grid; grid-template-columns: 36px 1fr; gap: 10px; align-items: center; padding: 9px 12px 4px; }
    .farol { width: 36px; height: 45px; display: block; filter: drop-shadow(0 1px 1px rgba(22,32,43,.35)); }
    .marca { font-size: 12px; color: var(--suave); }
    .ver { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; margin-top: 3px; }
    .sello { display: inline-block; font: 700 13px/1 var(--f-sello); font-stretch: condensed; letter-spacing: .1em; text-transform: uppercase;
      color: #fff; padding: 5px 9px 4px; border-radius: 2px; transform: rotate(-2deg);
      background: radial-gradient(circle at 12% 30%, rgba(255,255,255,.17) 0 1px, transparent 1.4px) 0 0 / 9px 7px,
        radial-gradient(circle at 70% 80%, rgba(0,0,0,.16) 0 1px, transparent 1.4px) 0 0 / 11px 9px, var(--nivel);
      box-shadow: 0 0 0 1.5px var(--papel), 0 0 0 3px var(--nivel); }
    .frase { font-weight: 650; font-size: 14px; }

    .trasluz { margin: 8px 12px 2px 58px; border: 1px solid var(--linea); border-radius: 3px; overflow: hidden; max-width: 580px;
      font: 13px/1.35 var(--f-maquina); }
    .fila { display: grid; grid-template-columns: 4.4em 1fr; }
    .fila + .fila { border-top: 1px solid var(--linea); }
    .et { font: 700 12px/1 var(--f-sello); font-stretch: condensed; letter-spacing: .12em; text-transform: uppercase;
      padding: 9px 8px 0; background: #16202b; color: #f6f1e6; }
    .val { padding: 6px 10px; overflow-wrap: anywhere; min-width: 0; }
    .dice .val { background: rgba(255,255,255,.55); color: var(--suave); }
    .noche .dice .val { background: rgba(246,241,230,.07); }
    .es .et { background: #7d6226; }
    .es .val { position: relative; overflow: hidden; color: #16202b; font-weight: 700;
      background: radial-gradient(130% 190% at 16% 50%, #fff3cf 0, var(--luz) 40%, #eec160 100%); }
    mark { background: transparent; color: #a3111f; font-weight: 800; border-radius: 45%; box-shadow: 0 0 0 1.6px #c4202e; padding: 0 2px; margin: 0 1.5px; }
    .trasluz.mini { margin: 6px 0 2px; font-size: 12.5px; max-width: 520px; }
    .trasluz.mini .val { padding: 4px 8px; } .trasluz.mini .et { padding-top: 7px; }

    .pie { display: flex; flex-wrap: wrap; gap: 2px 16px; align-items: center; padding: 4px 12px 8px 58px; }
    button, summary { font: 600 13px/1.2 var(--f-texto); color: var(--azul); background: none; border: 0; margin: 0; padding: 9px 2px; min-height: 36px;
      cursor: pointer; text-decoration: underline; text-underline-offset: 3px; text-decoration-thickness: 1px; border-radius: 3px; position: relative;
      touch-action: manipulation; }
    button::after, summary::after { content: ""; position: absolute; inset: -4px 0; }
    button:hover, summary:hover { text-decoration-thickness: 2px; }
    button:focus-visible, summary:focus-visible { outline: 3px solid var(--azul); outline-offset: 2px; }
    .b { text-decoration: none; border: 1.5px solid currentColor; border-radius: 5px; padding: 9px 16px; color: var(--tinta);
      background: linear-gradient(180deg, rgba(255,255,255,.62), rgba(255,255,255,0) 70%);
      box-shadow: 0 1px 0 rgba(255,255,255,.6) inset, 0 2px 0 -1px var(--linea), 0 3px 5px -3px rgba(22,32,43,.45); }
    .b:hover { background: linear-gradient(180deg, rgba(255,255,255,.3), rgba(22,32,43,.07)); }
    .b:active { transform: translateY(1.5px) scale(.985); box-shadow: 0 1px 2px rgba(22,32,43,.3) inset; }
    .noche .b { background: linear-gradient(180deg, rgba(246,241,230,.1), rgba(246,241,230,0) 70%); box-shadow: 0 1px 0 rgba(246,241,230,.12) inset, 0 3px 5px -3px rgba(0,0,0,.8); }
    .noche .b:hover { background: rgba(246,241,230,.12); }
    /* El botón principal es una placa esmaltada; de noche, de hueso. */
    .b.prim, .b.prim:hover { color: #f6f1e6; border-color: #0c1219; background: linear-gradient(180deg, #2b3d52, #16202b 52%, #0c1219);
      box-shadow: 0 1px 0 rgba(255,255,255,.22) inset, 0 -2px 0 rgba(0,0,0,.28) inset, 0 2px 4px -1px rgba(22,32,43,.55); }
    .noche .b.prim, .noche .b.prim:hover { color: #16202b; border-color: #d9cfb9; background: linear-gradient(180deg, #fffdf6, #f6f1e6 52%, #d9cfb9); }
    .b.prim:hover { filter: brightness(1.22); }
    .noche .b.prim:hover { filter: brightness(.92); }
    .pregunta { flex-basis: 100%; margin: 4px 0 2px; }
    .pregunta p { margin: 0 0 6px; }
    .pregunta .fila-b { display: flex; gap: 8px; flex-wrap: wrap; }
    .cerrar { position: absolute; top: 8px; right: 8px; width: 36px; padding: 0; text-decoration: none; font-size: 20px; line-height: 1; color: var(--suave); }
    .cerrar::after { inset: -4px; }
    .cerrar:hover { color: var(--tinta); }

    .flota .cab { padding-right: 46px; }
    .motivos { border-top: 1px dashed var(--linea); margin: 2px 12px 0; padding: 2px 0 10px; }
    .breve { margin-top: 6px; }
    .grupo { font-weight: 700; font-size: 12.5px; margin: 12px 0 2px; color: var(--suave); }
    ul { list-style: none; margin: 0; padding: 0; }
    .m { display: grid; grid-template-columns: 16px 1fr; gap: 9px; padding: 6px 0; }
    .oct { position: relative; width: 16px; height: 16px; margin-top: 2px; background: var(--anillo, var(--c)); }
    .oct, .oct::after { clip-path: polygon(30% 0, 70% 0, 100% 30%, 100% 70%, 70% 100%, 30% 100%, 0 70%, 0 30%); }
    .oct::after { content: ""; position: absolute; inset: 2px; background: var(--c); }
    .noche .oct { --anillo: var(--tinta); }
    .s-critica { --c: var(--rojo); } .s-alta { --c: var(--naranja); } .s-media { --c: var(--ambar); } .s-baja, .s-info { --c: #44505c; }
    .m p { margin: 0; }
    .mt strong { font-weight: 700; }
    .sev { display: inline-block; font: 700 11.5px/1 var(--f-sello); font-stretch: condensed; letter-spacing: .08em; text-transform: uppercase;
      color: #fff; background: var(--c); padding: 3px 6px 2px; border-radius: 2px; margin-left: 4px; vertical-align: 1px; }
    .md, .cita, .veces { color: var(--suave); }
    .cita { font-style: italic; }
    .consejos li { position: relative; padding: 2px 0 2px 18px; }
    .consejos li::before { content: ""; position: absolute; left: 3px; top: .62em; width: 6px; height: 6px;
      border-right: 2px solid var(--suave); border-bottom: 2px solid var(--suave); transform: rotate(-45deg); }
    .adj { margin: 10px 0 0; color: var(--suave); }
    .nota { margin: 10px 0 0; font-size: 12px; color: var(--suave); }

    .linea { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 10px; padding: 3px 10px; font-size: 12.5px; }
    .linea .farol { width: 18px; height: 22px; flex: none; }
    .linea .txt { flex: 1 1 240px; }
    .linea strong { font-weight: 700; }
    .linea button { min-height: 28px; padding: 5px 2px; }
    .linea button::after { inset: -8px 0; }

    dialog { padding: 0; border: 0; background: transparent; color: inherit; overflow: visible; width: min(580px, calc(100vw - 24px)); max-width: none; max-height: calc(100vh - 24px); }
    dialog::backdrop { background: radial-gradient(60% 46% at 50% 40%, rgba(255,217,138,.2), transparent 72%), rgba(10,16,23,.74); }
    .hoja { border-radius: 6px; border-left: 1px solid var(--linea); max-width: none; max-height: calc(100vh - 24px); overflow: auto; overscroll-behavior: contain; font-size: 14px; }
    .hoja .cab { grid-template-columns: 84px 1fr; gap: 14px; align-items: end; padding: 20px 18px 2px 14px; }
    .hoja .cab > div { padding-bottom: 12px; }
    .centinela { display: block; width: 84px; height: auto; aspect-ratio: 130 / 178; filter: drop-shadow(0 3px 3px rgba(0,0,0,.32)); }
    /* La barrera del puesto: cae delante de la hoja y cierra el paso. */
    .barrera { position: absolute; z-index: 2; left: -14px; right: -14px; top: -9px; height: 18px; pointer-events: none; }
    .palo { position: absolute; inset: 2px 0 2px 10px; border-radius: 3px 7px 7px 3px; transform-origin: 3px 50%;
      background: linear-gradient(180deg, rgba(255,255,255,.55), rgba(255,255,255,0) 40%, rgba(0,0,0,.24)),
        repeating-linear-gradient(115deg, #c4202e 0 22px, #fbf8f0 22px 44px);
      box-shadow: 0 0 0 1px #6e0e18, 0 7px 10px -5px rgba(0,0,0,.7); }
    .eje { position: absolute; left: -3px; top: -4px; width: 26px; height: 26px; border-radius: 50%;
      background: radial-gradient(circle at 34% 28%, #fffbe6 0, #f0d68a 16%, #d9b95c 36%, #b08d3c 62%, #7d6226 100%);
      box-shadow: 0 0 0 1px #4a3912, 0 2px 4px rgba(0,0,0,.55); }
    .eje::after { content: ""; position: absolute; inset: 9px; border-radius: 50%; background: #4a3912; box-shadow: 0 1px 0 rgba(255,255,255,.45); }
    .lema { margin: 0; font: 700 15px/1.1 var(--f-sello); font-stretch: condensed; letter-spacing: .08em; text-transform: uppercase; color: var(--rojo); }
    .noche .lema { color: var(--tinta); }
    h2 { margin: 3px 0 2px; font: 700 21px/1.2 var(--f-texto); letter-spacing: -.01em; }
    .sub { margin: 0; color: var(--suave); }
    .hoja .trasluz { margin: 14px 18px 4px; max-width: none; font-size: 16px; }
    .hoja .trasluz .val { padding: 12px 14px; } .hoja .trasluz .et { padding-top: 15px; font-size: 13px; }
    .hoja .motivos { margin: 10px 18px 0; border-top: 0; padding: 0; }
    .hoja .grupo { margin-top: 6px; }
    details { margin: 6px 18px 0; }
    summary { display: inline-block; list-style: none; }
    summary::-webkit-details-marker { display: none; }
    code { display: block; margin: 2px 0 6px; padding: 8px 10px; font: 12.5px/1.4 var(--f-maquina); overflow-wrap: anywhere; user-select: all;
      background: rgba(22,32,43,.07); border-radius: 3px; max-height: 7.5em; overflow: auto; overscroll-behavior: contain; color: var(--tinta); }
    .noche code { background: rgba(246,241,230,.09); }
    .consejo { margin: 8px 18px 0; color: var(--suave); }
    .botones { display: flex; flex-wrap: wrap; gap: 10px 14px; align-items: center; padding: 12px 18px 18px; }
    .botones .b { min-height: 44px; padding: 11px 20px; font-size: 15px; }
    .botones details { margin: 0; }
    .botones summary, .botones .enlace { min-height: 44px; padding: 13px 2px; color: var(--suave); }

    .pista { position: fixed; max-width: 330px; padding: 8px 11px 9px; border-radius: 4px; background: #16202b; color: #f6f1e6;
      font: 12.5px/1.38 var(--f-texto); border-left: 4px solid var(--c); box-shadow: 0 8px 20px -8px rgba(0,0,0,.7), 0 0 0 1px rgba(246,241,230,.14); }
    .pista strong { display: block; font-weight: 700; }

    @media (prefers-reduced-motion: no-preference) {
      dialog[open] .es .val::after { content: ""; position: absolute; inset: 0; pointer-events: none;
        background: linear-gradient(100deg, transparent 0, rgba(255,255,255,.85) 45%, transparent 70%); transform: translateX(-110%); animation: haz .9s .15s ease-out 1 both; }
      dialog[open] .es .val::before { content: ""; position: absolute; inset: 0; pointer-events: none; opacity: 0;
        background: radial-gradient(130% 190% at 16% 50%, #fff3cf 0, var(--luz) 40%, #eec160 100%); animation: revelar .9s .15s ease-out 1 both; }
      dialog[open] .hoja { animation: llegar .24s cubic-bezier(.32,.72,0,1) 1 both; }
      dialog[open] .palo { animation: caer .66s cubic-bezier(.3,.1,.3,1) .04s 1 both; }
    }
    @keyframes caer { 0% { transform: rotate(-52deg); opacity: 0; } 14% { opacity: 1; } 62% { transform: rotate(2deg); } 82% { transform: rotate(-.8deg); } 100% { transform: rotate(0); } }
    @keyframes haz { to { transform: translateX(110%); } }
    @keyframes revelar { from { opacity: .9; } to { opacity: 0; } }
    @keyframes llegar { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
    @media (max-width: 520px) {
      .trasluz, .pie { margin-left: 12px; } .pie { padding-left: 12px; }
      .hoja .cab { grid-template-columns: 58px 1fr; gap: 10px; } .centinela { width: 58px; }
    }
    @media (forced-colors: active) { .ficha, .hoja, .trasluz, .sello, .sev, .palo { border: 1px solid CanvasText; forced-color-adjust: auto; } }
  `;
  let hojaCss = null;
  function hoja() {
    if (!hojaCss) { hojaCss = new CSSStyleSheet(); hojaCss.replaceSync(CSS); }
    return hojaCss;
  }

  // ------------------------------------------------------- piezas de la ficha
  const h = (tag, props, ...hijos) => {
    const e = document.createElement(tag);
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
  // Las teclas pulsadas dentro de la ficha no deben llegar a los atajos del correo.
  function aislarTeclas(host) {
    for (const t of ["keydown", "keypress", "keyup"]) host.addEventListener(t, (e) => e.stopPropagation());
  }
  function nuevoHost(etiqueta, atributo) {
    const host = document.createElement(etiqueta);
    // Los avisos ya van en tu idioma y enseñan direcciones letra por letra: el
    // traductor del navegador no debe tocarlos.
    host.setAttribute("translate", "no");
    if (atributo) host.setAttribute(atributo, "");
    const raiz = host.attachShadow({ mode: "closed" });
    raiz.adoptedStyleSheets = [hoja(), P.estilo()];
    aislarTeclas(host);
    return { host, raiz };
  }

  // ¿El correo se está viendo sobre fondo oscuro? (tema oscuro de Gmail u Outlook)
  function esOscuro(el) {
    for (let e = el, i = 0; e && i < 14; e = e.parentElement, i++) {
      // El navegador da el color como rgb(…) o, si viene de una mezcla, como color(srgb …).
      const fondo = getComputedStyle(e).backgroundColor;
      const m = /rgba?\(([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)(?:[,/ ]+([\d.]+))?/.exec(fondo);
      const k = m ? null : /color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?/.exec(fondo);
      const c = m || k;
      if (!c || (c[4] != null && Number(c[4]) < 0.5)) continue;
      const [r, g, b] = [c[1], c[2], c[3]].map((v) => { const x = Number(v) / (m ? 255 : 1); return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.25;
    }
    return matchMedia("(prefers-color-scheme: dark)").matches && !GMAIL;
  }

  // Texto con lo falso rodeado: «paypa(1).com», «Factura.pdf(.exe)».
  // `frente`: el texto de la otra fila, cuando esta es la de «Es».
  function valor(texto, x, frente) {
    const span = h("span", { class: "val" });
    const s = String(texto ?? "");
    const marcas = x ? C.senalar(s, x, frente) : [];
    let i = 0;
    for (const d of marcas) {
      if (d.i < i) continue;
      if (d.i > i) span.append(s.slice(i, d.i));
      const pista = d.parece ? L.t("ficha.parece", { letra: d.parece }) : d.parece === "" ? L.t("ficha.rara") : null;
      span.append(h("mark", { text: s.slice(d.i, d.i + d.n), title: pista }));
      i = d.i + d.n;
    }
    if (i < s.length || !marcas.length) span.append(s.slice(i));
    return span;
  }
  function trasluz(dice, es, x, clase = "") {
    if (!dice || !es) return null;
    return h("div", { class: ("trasluz " + clase).trim() },
      h("div", { class: "fila dice" }, h("span", { class: "et", text: L.par.dice }), valor(dice, x)),
      h("div", { class: "fila es" }, h("span", { class: "et", text: L.par.es }), valor(es, x, dice)));
  }
  const conPar = (x) => x && x.datos && x.datos.dice && x.datos.es;

  function itemMotivo(x, principal) {
    const t = L.motivo(x);
    return h("li", { class: "m s-" + x.sev },
      h("span", { class: "oct", "aria-hidden": "true" }),
      h("div", null,
        h("p", { class: "mt" }, h("strong", { text: t.titulo }), " ", h("span", { class: "sev", text: L.sev(x.sev) })),
        h("p", { class: "md", text: t.detalle }),
        x !== principal && conPar(x) ? trasluz(x.datos.dice, x.datos.es, x, "mini") : null,
        x.id.startsWith("texto-") && x.datos.ejemplo ? h("p", { class: "cita", text: L.t("ficha.cita", { ejemplo: x.datos.ejemplo }) }) : null,
        x.veces > 1 ? h("p", { class: "veces", text: L.t("ficha.enEnlaces", { n: x.veces }) }) : null));
  }

  const GRUPOS = ["combos", "remitente", "enlaces", "adjuntos", "texto"];
  const TURNO = ["remitente", "enlaces", "adjuntos", "combos", "texto"];
  const PESO_SEV = { critica: 4, alta: 3, media: 2, baja: 1, info: 0 };
  function construirFicha(m, res, v, oscuro) {
    const nivel = res.nivel, e = v.estado;
    const motivos = res.hallazgos.filter((x) => x.sev !== "info");
    const clases = `n-${nivel}${oscuro ? " noche" : ""}`;
    const cerrar = v.flota ? h("button", { class: "cerrar", type: "button", "aria-label": L.t("ficha.ocultarAviso"), title: L.t("ficha.ocultarAviso"), text: "×", onclick: () => { e.oculta = true; programar(0); } }) : null;
    const dejar = () => h("button", { type: "button", text: L.t("ficha.noConfiar"), onclick: () => confiar(res.remitente.correo, false) });

    if (nivel === "sin-alertas") {
      return h("div", { class: `ficha linea ${clases}`, role: "group", "aria-label": L.t("ficha.aria", { nivel: L.nivel(nivel) }), lang: L.idioma },
        P.farol({ nivel }),
        h("span", { class: "txt" }, h("strong", { text: L.nombre + ". " }), res.confiable ? L.t("ficha.confiable") : L.frase(nivel)),
        res.confiable ? dejar() : null, cerrar);
    }

    // El engaño que se enseña arriba, «al trasluz»: el más grave y, a igual
    // gravedad, antes quién escribe que adónde lleva o qué adjunta.
    const principal = motivos.filter(conPar).reduce((p, x) => (!p || PESO_SEV[x.sev] > PESO_SEV[p.sev] ||
      (PESO_SEV[x.sev] === PESO_SEV[p.sev] && TURNO.indexOf(x.grupo) < TURNO.indexOf(p.grupo)) ? x : p), null);
    const n = motivos.length;
    const cuenta = n === 1 ? L.t("ficha.motivos1") : L.t("ficha.motivosN", { n });
    const resumen = e.abierto === 1 ? motivos.slice(0, 3) : null;
    const pie = h("div", { class: "pie" });
    if (e.pregunta) {
      pie.append(h("div", { class: "pregunta" },
        h("p", { text: L.t("ficha.confiarPregunta", { correo: res.remitente.correo }) }),
        h("div", { class: "fila-b" },
          h("button", { class: "b prim", type: "button", text: L.t("ficha.confiarSi"), onclick: () => { e.pregunta = false; confiar(res.remitente.correo, true); } }),
          h("button", { class: "b", type: "button", text: L.t("ficha.cancelar"), onclick: () => { e.pregunta = false; programar(0); } }))));
    } else {
      const poner = (estado) => () => { e.abierto = estado; programar(0); };
      if (resumen && n > resumen.length) pie.append(h("button", { type: "button", "aria-expanded": "false", text: L.t("ficha.verTodos", { n }), onclick: poner(2) }));
      if (e.abierto) pie.append(h("button", { type: "button", "aria-expanded": "true", text: L.t("ficha.ocultar"), onclick: poner(0) }));
      else pie.append(h("button", { type: "button", "aria-expanded": "false", text: `${L.t("ficha.ver")} (${cuenta})`, onclick: poner(2) }));
      if (res.puedeConfiar) pie.append(h("button", { type: "button", text: L.t("ficha.confiar"), onclick: () => { e.pregunta = true; programar(0); } }));
      if (res.confiable) pie.append(h("span", { class: "md", text: L.t("ficha.confiable") }), dejar());
    }

    const ficha = h("div", { class: `ficha ${clases}${v.flota ? " flota" : ""}`, role: "group", "aria-label": L.t("ficha.aria", { nivel: L.nivel(nivel) }), lang: L.idioma },
      h("div", { class: "franja", "aria-hidden": "true" }),
      h("div", { class: "cab" },
        P.farol({ nivel, cara: true }),
        h("div", null,
          h("div", { class: "marca", text: `Centinela · ${L.nombre}${v.flota && (m.remitente.nombre || m.remitente.correo) ? " · " + L.t("ficha.de", { remitente: corto(m.remitente.nombre || m.remitente.correo) }) : ""}` }),
          h("div", { class: "ver" },
            h("span", { class: "sello", text: L.nivel(nivel) }),
            h("span", { class: "frase", role: e.nuevo && nivel === "peligroso" ? "alert" : null, text: L.frase(nivel) })))),
      principal ? trasluz(principal.datos.dice, principal.datos.es, principal) : null,
      pie, cerrar);

    if (e.abierto) {
      const caja = h("div", { class: "motivos" });
      if (resumen) {
        // Abierta por Centinela (correo peligroso): lo esencial, sin abrumar.
        caja.append(h("ul", { class: "breve", "aria-label": L.t("alto.motivos") }, ...resumen.map((x) => itemMotivo(x, principal))));
      } else {
        for (const g of GRUPOS) {
          const lista = motivos.filter((x) => x.grupo === g);
          if (!lista.length) continue;
          caja.append(h("p", { class: "grupo", text: L.grupo(g) }), h("ul", { "aria-label": L.grupo(g) }, ...lista.slice(0, 12).map((x) => itemMotivo(x, principal))));
        }
      }
      const consejos = L.consejos(nivel);
      if (consejos.length) caja.append(h("p", { class: "grupo", text: L.t("ficha.queHacer") }), h("ul", { class: "consejos" }, ...consejos.map((c) => h("li", { text: c }))));
      if (!resumen) {
        const frenados = res.enlacesRiesgo.filter((x) => x.sev === "critica" || x.sev === "alta").length;
        if (frenados) caja.append(h("p", { class: "adj", text: frenados === 1 ? L.t("ficha.frenados1") : L.t("ficha.frenadosN", { n: frenados }) }));
        if (res.cuenta.adjuntos > 0) {
          caja.append(h("p", { class: "adj" }, L.t("ficha.adjuntos") + " ", h("button", { type: "button", text: L.t("ficha.revisor"), onclick: abrirRevisor })));
        }
        caja.append(h("p", { class: "nota", text: L.t("ficha.nota") }));
      }
      ficha.append(caja);
    }
    return ficha;
  }

  function abrirRevisor() {
    if (DEMO) { location.href = "analizar.html"; return; }
    try { chrome.runtime.sendMessage({ centinela: "abrir-revisor" }); } catch (err) { depurar(err); }
  }

  // ------------------------------------------------- dónde va cada ficha
  const vistas = new Map(); // se retiran en cada lectura los mensajes que se cerraron
  function vistaDe(m) {
    let v = vistas.get(m.clave);
    if (!v) {
      v = { host: null, raiz: null, firma: "", flota: !m.ancla, inserciones: 0, ultima: 0 };
      vistas.set(m.clave, v);
    }
    return v;
  }
  function firmaDe(v, oscuro) {
    return JSON.stringify([v.revision, L.idioma, v.estado.abierto, v.estado.pregunta, oscuro, v.flota]);
  }
  const seMuestra = (res) => res.nivel !== "sin-alertas" || avisarLimpios || res.confiable;

  // Ficha dentro del propio mensaje (Gmail). Devuelve false si no se pudo.
  function pintarEnLinea(m, res) {
    const v = vistaDe(m);
    if (v.flota || !m.ancla || !m.ancla.parentNode) { v.flota = true; return false; }
    if (!seMuestra(res)) { v.host?.remove(); v.firma = ""; return true; }
    if (!v.host) Object.assign(v, nuevoHost("centinela-ficha"));
    if (v.host.nextSibling !== m.ancla) {
      // Si el correo web nos quita la ficha una y otra vez, pasamos a flotante.
      const ahora = Date.now();
      v.inserciones = ahora - v.ultima > 10000 ? 1 : v.inserciones + 1;
      v.ultima = ahora;
      if (v.inserciones > 5) { v.flota = true; v.host.remove(); v.host = null; v.firma = ""; return false; }
      m.ancla.parentNode.insertBefore(v.host, m.ancla);
    }
    if (res.nivel === "peligroso" && v.estado.nuevo) v.estado.abierto = 1;
    const oscuro = esOscuro(m.ancla);
    const firma = firmaDe(v, oscuro);
    if (firma !== v.firma) {
      v.firma = firma;
      v.raiz.replaceChildren(construirFicha(m, res, v, oscuro));
      v.estado.nuevo = false;
    }
    // Comprobación de bulto: si quedó aplastada o escondida, mejor flotante.
    if (v.host.getClientRects().length && v.host.offsetWidth < 200) { v.flota = true; v.host.remove(); v.host = null; v.firma = ""; return false; }
    return true;
  }

  // Ficha flotante (Outlook, o Gmail si la de dentro no cabe): la del peor mensaje.
  let flotante = null, firmaFlotante = "";
  function pintarFlotante(lista) {
    const visibles = lista.filter((x) => seMuestra(x.res) && !vistaDe(x.m).estado.oculta);
    if (!visibles.length) { flotante?.host.remove(); flotante = null; firmaFlotante = ""; return; }
    const peor = visibles.reduce((p, x) => (ORDEN_NIVEL.indexOf(x.res.nivel) > ORDEN_NIVEL.indexOf(p.res.nivel) ? x : p));
    const v = vistaDe(peor.m);
    if (!flotante) flotante = nuevoHost("centinela-ficha", "data-flota");
    if (!flotante.host.isConnected) raizDoc.append(flotante.host);
    if (peor.res.nivel === "peligroso" && v.estado.nuevo) v.estado.abierto = 1;
    const oscuro = esOscuro(peor.m.cuerpos[0]);
    const firma = firmaDe(v, oscuro);
    if (firma !== firmaFlotante) {
      firmaFlotante = firma;
      flotante.raiz.replaceChildren(construirFicha(peor.m, peor.res, v, oscuro));
      v.estado.nuevo = false;
    }
  }

  // ------------------------------------------------ el alto ante un enlace
  let altoAbierto = null;
  function cerrarAlto() {
    if (!altoAbierto) return;
    const a = altoAbierto;
    altoAbierto = null;
    try { a.dlg.close(); } catch { /* ya estaba cerrado */ }
    a.host.remove();
  }
  function abrirEnlace(href) {
    if (DEMO) { document.dispatchEvent(new CustomEvent("centinela-demo", { detail: "enlace" })); return; }
    window.open(href, "_blank", "noopener,noreferrer");
  }
  function abrirAlto(x, enlace) {
    cerrarAlto();
    const { host, raiz } = nuevoHost("centinela-alto", "data-alto");
    const grave = x.sev === "critica";
    const principal = x.hallazgos.find(conPar) || null;
    let esquema = "";
    try { esquema = new URL(x.href).protocol; } catch { /* dirección rota */ }
    const dice = principal ? principal.datos.dice : (x.texto || corto(x.href));
    const es = principal ? principal.datos.es : (x.destino || esquema || corto(x.href));
    const seAbre = /^(?:https?|ftp):$/.test(esquema);
    const oscuro = esOscuro(enlace);

    const dlg = h("dialog", { class: `n-${grave ? "peligroso" : "sospechoso"}${oscuro ? " noche" : ""}`, "aria-labelledby": "ct", "aria-describedby": "cd", lang: L.idioma });
    const noAbrir = h("button", { class: "b prim", type: "button", text: L.t("alto.noAbrir"), onclick: cerrarAlto });
    const botones = h("div", { class: "botones" }, noAbrir);
    const abrir = (texto, clase) => h("button", { class: clase, type: "button", text: texto, onclick: () => { cerrarAlto(); abrirEnlace(x.href); } });
    if (!seAbre) botones.append(h("span", { class: "md", text: L.t("alto.noSeAbre") }));
    else if (grave) botones.append(h("details", null, h("summary", { text: L.t("alto.masOpciones") }), abrir(L.t("alto.abrirNoRec"), "enlace")));
    else botones.append(abrir(L.t("alto.abrir"), "enlace"));

    // El centinela llega en guardia y levanta la señal: el gesto se ve al abrir.
    const guardia = P.centinela({ nivel: grave ? "peligroso" : "sospechoso", pose: "guardia" });
    dlg.append(h("div", { class: "barrera", "aria-hidden": "true" }, h("span", { class: "palo" }), h("span", { class: "eje" })),
      h("div", { class: "hoja" },
      h("div", { class: "cab" },
        guardia,
        h("div", null,
          h("p", { class: "lema", text: L.t("alto.lema") }),
          h("h2", { id: "ct", text: L.t("alto.titulo") }),
          h("p", { class: "sub", id: "cd", text: L.t(grave ? "alto.grave" : "alto.serio") }))),
      trasluz(dice, es, principal),
      h("div", { class: "motivos" },
        h("p", { class: "grupo", text: L.t("alto.motivos") }),
        h("ul", null, ...x.hallazgos.filter((y) => y.sev !== "baja" && y.sev !== "info").slice(0, 3).map((y) => itemMotivo(y, principal)))),
      h("details", null, h("summary", { text: L.t("alto.direccion") }), h("code", { text: x.href })),
      h("p", { class: "consejo", text: L.t("alto.pista") }),
      botones));
    raiz.append(dlg);
    raizDoc.append(host);
    altoAbierto = { host, dlg, enlace, href: enlace.getAttribute("href") };
    dlg.addEventListener("cancel", (e) => { e.preventDefault(); cerrarAlto(); });
    dlg.addEventListener("click", (e) => { if (e.target === dlg) cerrarAlto(); });
    try { dlg.showModal(); } catch { dlg.setAttribute("open", ""); }
    noAbrir.focus();
    requestAnimationFrame(() => P.posar(guardia, "alto"));
  }

  // Frena los clics en enlaces graves y pide confirmación.
  function alClic(e) {
    if (!activo) return;
    if (e.type === "auxclick" ? e.button !== 1 : e.button !== 0) return;
    const a = e.target instanceof Element ? e.target.closest("a[href]") : null;
    if (!a || !a.closest(SEL_CUERPO)) return;
    // Puede cambiar el destino de un nodo ya revisado justo antes del clic.
    // El observador aún no se habrá ejecutado. Releemos los datos actuales.
    clearTimeout(pendiente);
    escanear(a);
    const x = riesgoDe.get(a);
    if (!x || (x.sev !== "critica" && x.sev !== "alta")) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    ocultarPista();
    abrirAlto(x, a);
  }
  window.addEventListener("click", alClic, true);
  window.addEventListener("auxclick", alClic, true);

  // ---------------------------------------- pista al pasar sobre un enlace
  let pista = null, enlacePista = null;
  // Cada lectura del correo hace la lista de nuevo: la pista solo se quita si
  // ahora diría otra cosa.
  const mismoRiesgo = (x, y) => !!x && !!y && x.sev === y.sev && JSON.stringify(x.hallazgos[0]) === JSON.stringify(y.hallazgos[0]);
  function ocultarPista() {
    enlacePista = null;
    if (pista) pista.host.remove();
  }
  function mostrarPista(a) {
    const x = riesgoDe.get(a);
    if (!x || a === enlacePista || altoAbierto) return;
    enlacePista = a;
    if (!pista) pista = nuevoHost("centinela-pista", "data-pista");
    const frena = x.sev === "critica" || x.sev === "alta";
    const caja = h("div", { class: `pista s-${x.sev}`, role: "tooltip", lang: L.idioma },
      h("strong", { text: L.motivo(x.hallazgos[0]).titulo }), L.t(frena ? "pista.frena" : "pista.mira"));
    pista.raiz.replaceChildren(caja);
    raizDoc.append(pista.host);
    colocarPista();
  }
  // Junto a su enlace, también si la página se desplaza bajo el puntero.
  function colocarPista() {
    const caja = pista.raiz.firstElementChild, r = enlacePista.getBoundingClientRect(), c = caja.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight || !r.width) return ocultarPista();
    const izq = Math.max(8, Math.min(r.left, innerWidth - c.width - 8));
    const arriba = r.bottom + c.height + 12 > innerHeight ? Math.max(8, r.top - c.height - 8) : r.bottom + 8;
    caja.style.left = izq + "px";
    caja.style.top = arriba + "px";
  }
  const enlaceDe = (e) => (activo && e.target instanceof Element ? e.target.closest("a[data-centinela-riesgo]") : null);
  document.addEventListener("mouseover", (e) => { const a = enlaceDe(e); if (a) mostrarPista(a); else if (enlacePista) ocultarPista(); }, true);
  document.addEventListener("focusin", (e) => { const a = enlaceDe(e); if (a) mostrarPista(a); else if (enlacePista) ocultarPista(); }, true);
  document.addEventListener("scroll", () => { if (enlacePista) colocarPista(); }, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && enlacePista) ocultarPista(); }, true);

  // ------------------------------------------------------------ ciclo
  let pendiente = 0;
  function escanear(pulsado = null) {
    pendiente = 0;
    let mensajes = [];
    if (activo) {
      try { mensajes = GMAIL ? mensajesGmail() : mensajesOutlook(); } catch (err) { depurar(err); }
    }
    const anteriores = riesgoDe, abiertos = new Set(mensajes.map((m) => m.clave));
    riesgoDe = new Map();
    for (const [clave, v] of vistas) {
      if (!abiertos.has(clave)) { v.host?.remove(); vistas.delete(clave); }
    }
    const flotantes = [], previos = [];
    for (const m of mensajes) {
      try {
        const res = analizar(m, previos, pulsado);
        if (!pintarEnLinea(m, res)) flotantes.push({ m, res });
      } catch (err) { depurar(err); }
      if (m.remitente.correo) previos.push(m.remitente.correo);
    }
    for (const a of anteriores.keys()) if (!riesgoDe.has(a)) marcar(a, null);
    if (enlacePista && !mismoRiesgo(riesgoDe.get(enlacePista), anteriores.get(enlacePista))) ocultarPista();
    if (altoAbierto && (!activo || !visible(altoAbierto.enlace) || altoAbierto.enlace.getAttribute("href") !== altoAbierto.href)) cerrarAlto();
    try { pintarFlotante(flotantes); } catch (err) { depurar(err); }
    if (DEMO) document.dispatchEvent(new CustomEvent("centinela-listo"));
  }
  function programar(espera = 600) {
    if (!activo) return;
    if (pendiente) { if (espera) return; clearTimeout(pendiente); }
    pendiente = setTimeout(escanear, espera);
  }
  const esNuestro = (n) => n instanceof Element && /^CENTINELA-/.test(n.tagName);
  const observador = new MutationObserver((cambios) => {
    // Lo que nosotros mismos ponemos o quitamos no cuenta como cambio del correo.
    const ajeno = cambios.some((c) => !esNuestro(c.target) &&
      (c.type !== "childList" || ![...c.addedNodes, ...c.removedNodes].every(esNuestro)));
    if (ajeno) programar();
  });
  function activar(si) {
    activo = si;
    if (!si) {
      observador.disconnect();
      clearTimeout(pendiente);
      escanear(); // retirar fichas, marcas y diálogos sin leer mensajes
      tituloVisto = propio = null;
      pista = null;
      return;
    }
    observador.observe(raizDoc, {
      childList: true, subtree: true, characterData: true,
      attributeFilter: ["href", "email", "name", "download_url", "download", "title", "aria-label", "role",
        "hidden", "class", "style", "contenteditable", "type", "width"],
    });
  }
  if (activo) activar(true);
  addEventListener("hashchange", () => programar());
  if (DEMO) document.addEventListener("centinela-revisar", () => programar(0));

  if (almacen) {
    const ajustes = ["correo", "idioma", "correoConfiables", "correoLimpios"];
    almacen.get(ajustes).then((v) => { aplicarAjustes(v || {}); programar(0); }).catch((err) => { depurar(err); programar(0); });
    chrome.storage.onChanged.addListener((cambios, zona) => {
      if (zona !== "local") return;
      const v = {};
      for (const k of ajustes) if (k in cambios) v[k] = cambios[k].newValue;
      if (!Object.keys(v).length) return;
      aplicarAjustes(v);
      programar(0);
    });
  } else programar(0);
})();
