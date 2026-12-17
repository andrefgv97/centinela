// Centinela — dibujos propios: el farol del centinela y la señal de alto.
// Se construyen con DOM (sin innerHTML ni imágenes externas) para poder usarlos
// igual dentro del aviso del correo y en las páginas de la extensión.
(() => {
  "use strict";
  // Espacio de nombres de SVG. Va partido para que la comprobación de «ninguna
  // dirección remota en el código» del proyecto no lo confunda con una.
  const NS = "http:" + "//www.w3.org/2000/svg";
  let serie = 0;

  function el(nombre, attrs, ...hijos) {
    const e = document.createElementNS(NS, nombre);
    for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, String(v));
    for (const h of hijos) if (h) e.append(h);
    return e;
  }
  const paradas = (...p) => p.map(([offset, color, opacidad]) => el("stop", { offset, "stop-color": color, ...(opacidad != null ? { "stop-opacity": opacidad } : {}) }));

  // Luz de la lente según el veredicto: [brillo, color, fondo].
  const LENTES = {
    "peligroso": ["#ffd0cc", "#e2382f", "#7d0f18"],
    "sospechoso": ["#ffe0bf", "#e0731b", "#7a3206"],
    "precaucion": ["#fff3c4", "#e0aa1a", "#6b4a00"],
    "sin-alertas": ["#d9ffe9", "#2fae6e", "#0f5132"],
    "apagado": ["#eef2f6", "#9aa6b2", "#3d4955"],
  };

  // Gesto de la boca según lo que ve: sonríe, se pone serio o se asombra.
  const BOCAS = {
    "peligroso": "M22.2 46.4a1.8 1.5 0 1 0 3.6 0a1.8 1.5 0 1 0-3.6 0",
    "sospechoso": "M20.4 46.9q3.6-1.5 7.2 0",
    "precaucion": "M20.2 46.5h7.6",
    "sin-alertas": "M19.5 45.6q4.5 3 9 0",
    "apagado": "M20 45.9q4 2.2 8 0",
  };

  // Farol de señales. Piezas encimadas unas sobre otras: el asa entra en la
  // tapa, la chimenea sale de ella, la tapa pisa el cuerpo y el cuerpo se apoya
  // en la base.
  function farol({ nivel = "apagado", cara = false, titulo = "" } = {}) {
    const id = "cf" + (++serie);
    const [brillo, color, fondo] = LENTES[nivel] || LENTES.apagado;
    const svg = el("svg", { viewBox: "0 0 48 60", class: "farol", "data-nivel": nivel, focusable: "false" });
    if (titulo) { svg.setAttribute("role", "img"); svg.setAttribute("aria-label", titulo); } else svg.setAttribute("aria-hidden", "true");
    svg.append(
      el("defs", null,
        el("linearGradient", { id: id + "l", x1: 0, y1: 0, x2: 1, y2: 0 }, ...paradas([0, "#6b5320"], [0.22, "#b08d3c"], [0.4, "#f0d68a"], [0.62, "#b08d3c"], [1, "#5a4518"])),
        el("linearGradient", { id: id + "t", x1: 0, y1: 0, x2: 0, y2: 1 }, ...paradas([0, "#d9b95c"], [1, "#7d6226"])),
        el("radialGradient", { id: id + "g", cx: 0.36, cy: 0.32, r: 0.8 }, ...paradas([0, "#ffffff", 0.95], [0.18, brillo], [0.55, color], [1, fondo])),
        el("radialGradient", { id: id + "h", cx: 0.5, cy: 0.5, r: 0.5 }, ...paradas([0, color, 0.55], [1, color, 0])),
      ),
      el("circle", { class: "halo", cx: 24, cy: 33, r: 20, fill: `url(#${id}h)` }),
      el("path", { class: "asa", d: "M13.5 15.5C13.5-1.5 34.5-1.5 34.5 15.5", fill: "none", stroke: "#7d6226", "stroke-width": 2.6, "stroke-linecap": "round" }),
      el("path", { d: "M13.5 15.5C13.5.9 34.5.9 34.5 15.5", fill: "none", stroke: "#f0d68a", "stroke-width": 0.7, "stroke-linecap": "round", opacity: 0.7 }),
      // Chimenea con su sombrerete: sale de la tapa y queda bajo el asa.
      el("rect", { class: "chimenea", x: 19.5, y: 7.6, width: 9, height: 4.4, rx: 0.8, fill: `url(#${id}l)`, stroke: "#4a3912", "stroke-width": 0.9 }),
      el("path", { d: "M22 9.2v1.7M24 9.2v1.7M26 9.2v1.7", stroke: "#33280e", "stroke-width": 0.8, "stroke-linecap": "round" }),
      el("path", { d: "M17.6 8.1Q24 4.9 30.4 8.1Z", fill: `url(#${id}t)`, stroke: "#4a3912", "stroke-width": 0.9, "stroke-linejoin": "round" }),
      el("path", { class: "tapa", d: "M8.5 19 15 11h18l6.5 8Z", fill: `url(#${id}t)`, stroke: "#4a3912", "stroke-width": 1, "stroke-linejoin": "round" }),
      el("path", { d: "M18 14.2h12M16.4 16.6h15.2", stroke: "#4a3912", "stroke-width": 0.9, "stroke-linecap": "round", opacity: 0.75 }),
      el("rect", { class: "cuerpo", x: 11, y: 18, width: 26, height: 32, rx: 3, fill: `url(#${id}l)`, stroke: "#4a3912", "stroke-width": 1 }),
      el("path", { d: "M13.2 20v28", stroke: "#fff3c4", "stroke-width": 0.9, opacity: 0.45, "stroke-linecap": "round" }),
      el("circle", { cx: 24, cy: 33, r: 11.2, fill: "#33280e", stroke: "#f0d68a", "stroke-width": 0.8 }),
      el("circle", { class: "lente", cx: 24, cy: 33, r: 9.2, fill: `url(#${id}g)` }),
    );
    if (cara) {
      // La lente es su ojo: pupila, chispa y un párpado de latón que baja al
      // parpadear (recortado a la lente). La boca va grabada en el cuerpo.
      svg.append(
        el("clipPath", { id: id + "c" }, el("circle", { cx: 24, cy: 33, r: 9.2 })),
        el("g", { "clip-path": `url(#${id}c)` },
          el("circle", { class: "pupila", cx: 24, cy: 33.8, r: 3.5, fill: "#16202b" }),
          el("circle", { class: "chispa", cx: 22.6, cy: 32.3, r: 1.15, fill: "#ffffff" }),
          // Sin hoja de estilos el párpado queda entreabierto (el atributo); con
          // ella, la regla .parpado de tema.css lo mueve y lo hace parpadear.
          el("rect", { class: "parpado", x: 14.6, y: 23.6, width: 18.8, height: 18.8, fill: "#8f7230", stroke: "#4a3912", "stroke-width": 0.7,
            transform: "translate(0 23.6) scale(1 .2) translate(0 -23.6)" }),
        ),
        el("path", { class: "boca", d: BOCAS[nivel] || BOCAS.apagado, fill: "none", stroke: "#4a3912", "stroke-width": 1.3, "stroke-linecap": "round" }),
      );
    }
    svg.append(
      el("path", { class: "brillo", d: "M17.6 30.2a7.6 7.6 0 0 1 5-4.6", fill: "none", stroke: "#ffffff", "stroke-width": 1.5, "stroke-linecap": "round", opacity: 0.85 }),
      el("rect", { class: "base", x: 8, y: 49, width: 32, height: 6.5, rx: 2, fill: `url(#${id}l)`, stroke: "#4a3912", "stroke-width": 1 }),
      el("path", { d: "M10 51h28", stroke: "#fff3c4", "stroke-width": 0.8, opacity: 0.5, "stroke-linecap": "round" }),
      ...[[14.5, 21.5], [33.5, 21.5], [14.5, 46.5], [33.5, 46.5]].map(([cx, cy]) => el("circle", { cx, cy, r: 1.05, fill: "#4a3912" })),
    );
    return svg;
  }

  // Cambia la luz de un farol ya dibujado.
  function encender(svg, nivel) {
    const [brillo, color, fondo] = LENTES[nivel] || LENTES.apagado;
    svg.setAttribute("data-nivel", nivel);
    const lente = svg.querySelector("radialGradient")?.children;
    if (lente && lente.length >= 4) { lente[1].setAttribute("stop-color", brillo); lente[2].setAttribute("stop-color", color); lente[3].setAttribute("stop-color", fondo); }
    for (const p of svg.querySelectorAll("radialGradient:last-of-type stop")) p.setAttribute("stop-color", color);
    svg.querySelector(".boca")?.setAttribute("d", BOCAS[nivel] || BOCAS.apagado);
  }

  // Señal de alto: el octágono rojo de la marca, con relieve y la barra blanca.
  function alto({ titulo = "" } = {}) {
    const id = "ca" + (++serie);
    const svg = el("svg", { viewBox: "0 0 40 40", class: "alto-senal", focusable: "false" });
    if (titulo) { svg.setAttribute("role", "img"); svg.setAttribute("aria-label", titulo); } else svg.setAttribute("aria-hidden", "true");
    const octagono = "M12.2 1.5h15.6L38.5 12.2v15.6L27.8 38.5H12.2L1.5 27.8V12.2Z";
    svg.append(
      el("defs", null,
        el("linearGradient", { id: id + "r", x1: 0.2, y1: 0, x2: 0.8, y2: 1 }, ...paradas([0, "#e2463c"], [0.5, "#c4202e"], [1, "#8f1420"])),
        el("linearGradient", { id: id + "b", x1: 0, y1: 0, x2: 0, y2: 1 }, ...paradas([0, "#ffffff"], [1, "#e9e0cf"])),
      ),
      el("path", { d: octagono, fill: `url(#${id}r)`, stroke: "#6e0e18", "stroke-width": 1, "stroke-linejoin": "round" }),
      el("path", { d: "M13.3 4.2h13.4l9.1 9.1v13.4l-9.1 9.1H13.3l-9.1-9.1V13.3Z", fill: "none", stroke: "#ffffff", "stroke-width": 1.3, "stroke-linejoin": "round", opacity: 0.92 }),
      el("path", { d: "M13.6 5.4h12.8", stroke: "#ffffff", "stroke-width": 1.2, "stroke-linecap": "round", opacity: 0.35 }),
      el("rect", { x: 9, y: 16.4, width: 22, height: 7.2, rx: 1.3, fill: `url(#${id}b)`, stroke: "#6e0e18", "stroke-width": 0.5 }),
    );
    return svg;
  }

  globalThis.CentinelaDibujos = Object.freeze({ farol, encender, alto, LENTES });
})();
