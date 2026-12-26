// Centinela — oculta en cada web los anuncios que las listas señalan para ella.
// Es opcional y corre aislado de la página: la web no puede ver ni cambiar este
// código. Mira el nombre del sitio, para saber qué reglas le tocan, y si en la
// página están los textos que buscan algunas. No guarda nada, no usa eval y no se
// conecta a ninguna parte.
//
// Los datos (sitios.js y, si lo activas, cookies-sitios.js) salen de las listas
// auditadas y son texto: selectores CSS y, para lo que solo se reconoce por lo
// que dice («Publicidad», «Patrocinado»), pequeños programas de búsqueda que se
// interpretan aquí. Los escribe herramientas/convertir.py.
(() => {
  "use strict";

  // ------------------------------------------------ qué reglas le tocan
  const SEGUNDO_NIVEL = new Set(["ac", "co", "com", "edu", "go", "gob", "gov", "ne", "net", "or", "org"]);

  // El sitio, sus dominios de encima y sus formas «nombre.*».
  function claves(host) {
    const partes = String(host || "").toLowerCase().replace(/\.$/, "").split("."), n = partes.length;
    const r = partes.map((_, i) => partes.slice(i).join("."));
    const colas = [1];
    if (n > 2 && partes[n - 1].length === 2 && SEGUNDO_NIVEL.has(partes[n - 2])) colas.push(2);
    for (const cola of colas) {
      for (let i = 0; i < n - cola; i++) r.push(partes.slice(i, n - cola).join(".") + ".*");
    }
    return r;
  }

  // Las tablas son una sola cadena, «\nclave\tdato\tdato…\n»: buscar en ella es
  // mucho más barato que convertirla en objeto en cada página que abres.
  function renglon(tabla, clave) {
    const i = tabla.indexOf("\n" + clave + "\t");
    if (i < 0) return [];
    const desde = i + clave.length + 2;
    return tabla.slice(desde, tabla.indexOf("\n", desde)).split("\t");
  }

  // Junta lo que dicen los datos para un sitio.
  function reunir(modulos, host) {
    const nombres = claves(host);
    const r = { ocultar: new Set(), textos: new Map(), estilos: new Set() };
    for (const m of modulos) {
      const si = new Set(), no = new Set();
      let sinGenericos = false, nada = false;
      for (const nombre of nombres) {
        for (let dato of renglon(m.sitios, nombre)) {
          if (dato[0] === "=") dato = renglon(m.comunes, dato).join("\t");
          if (dato === "!!") nada = true;
          else if (dato === "!*") sinGenericos = true;
          else if (dato[0] === "!") no.add(dato.slice(1));
          else if (dato) si.add(dato);
        }
      }
      if (nada) continue;
      // En estos sitios no entra la hoja de lo genérico con excepciones
      // (ocultar/sensibles.css): aquí se pone todo menos lo exceptuado.
      const sensibles = m.sensibles ? m.sensibles.split("\t") : [];
      if (!sinGenericos && sensibles.some((s) => no.has(s))) for (const s of sensibles) si.add(s);
      for (const dato of si) {
        if (no.has(dato)) continue;
        if (dato[0] === "?") { try { r.textos.set(dato, JSON.parse(dato.slice(1))); } catch { /* dato roto: se salta */ } }
        else if (dato[0] === "$") r.estilos.add(dato.slice(1));
        else r.ocultar.add(dato);
      }
    }
    return { ocultar: [...r.ocultar], textos: [...r.textos.values()], estilos: [...r.estilos] };
  }

  // ------------------------------------------------- búsquedas por texto
  // Cada programa es [selector, [paso, dato]…]; ver compilar() en convertir.py.
  const memoria = new Map();
  function buscador(dato) {
    if (!memoria.has(dato)) {
      const re = /^\/(.+)\/([a-z]*)$/s.exec(dato);
      let f = (t) => t.includes(dato);
      if (re) { try { const x = new RegExp(re[1], re[2].replace("g", "")); f = (t) => x.test(t); } catch { f = () => false; } }
      memoria.set(dato, f);
    }
    return memoria.get(dato);
  }
  function subir(nodo, dato) {
    if (typeof dato === "string") return nodo.parentElement?.closest(dato) || null;
    let e = nodo;
    for (let i = 0; e && i < dato; i++) e = e.parentElement;
    return e;
  }
  const PASOS = {
    t: (e, dato) => (buscador(dato)(e.textContent || "") ? [e] : []),
    h: (e, dato) => (ejecutar(dato, e).length ? [e] : []),
    n: (e, dato) => (ejecutar(dato, e).length ? [] : [e]),
    u: (e, dato) => { const s = subir(e, dato); return s ? [s] : []; },
    q: (e, dato) => [...e.querySelectorAll(/^[>+~]/.test(dato) ? ":scope " + dato : dato)],
    m: (e, dato) => (e.matches(dato) ? [e] : []),
  };
  function ejecutar(programa, raiz) {
    const [css, ...pasos] = programa;
    let nodos;
    if (!css) nodos = raiz.nodeType === 1 ? [raiz] : [];
    else if (/^[>+~]/.test(css)) nodos = [...raiz.querySelectorAll(":scope " + css)];
    else nodos = [...raiz.querySelectorAll(css)];
    for (const [paso, dato] of pasos) {
      if (!nodos.length) break;
      nodos = [...new Set(nodos.flatMap((e) => PASOS[paso](e, dato)))];
    }
    return nodos;
  }

  const api = { claves, renglon, reunir, ejecutar };
  globalThis.CentinelaOcultar = Object.freeze(api);
  if (typeof document === "undefined" || typeof location === "undefined") return;   // en las pruebas

  // ------------------------------------------------------- en la página
  const datos = globalThis.CENTINELA_OCULTAR, poner = globalThis.CentinelaPoner;
  if (!datos || !poner) return;
  const { ocultar, textos, estilos } = reunir(Object.values(datos), location.hostname);
  delete globalThis.CENTINELA_OCULTAR;   // las tablas ya no hacen falta: que se liberen
  if (ocultar.length || estilos.length) poner(ocultar, estilos);
  if (!textos.length) return;

  // Lo que se busca por texto se vuelve a mirar cuando la página cambia, como
  // mucho dos veces por segundo y cuando el navegador está desocupado.
  let ocultos = new Map(), cita = 0;
  function revisar() {
    cita = 0;
    const ahora = new Set();
    for (const programa of textos) {
      try { for (const e of ejecutar(programa, document)) if (e !== document.body && e !== document.documentElement) ahora.add(e); } catch { /* selector que este Chrome no entiende */ }
    }
    for (const e of ahora) {
      if (!ocultos.has(e)) ocultos.set(e, [e.style.getPropertyValue("display"), e.style.getPropertyPriority("display")]);
      if (e.style.getPropertyValue("display") !== "none") e.style.setProperty("display", "none", "important");
    }
    // Algunas webs reaprovechan los huecos: lo que ya no es un anuncio vuelve.
    for (const [e, [valor, prioridad]] of ocultos) {
      if (ahora.has(e)) continue;
      if (valor) e.style.setProperty("display", valor, prioridad); else e.style.removeProperty("display");
      ocultos.delete(e);
    }
  }
  const programar = () => { cita ||= setTimeout(() => requestIdleCallback(revisar, { timeout: 500 }), 400); };
  function empezar() {
    revisar();
    new MutationObserver(programar).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", empezar, { once: true });
  else empezar();
})();
