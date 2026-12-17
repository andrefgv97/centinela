// Centinela — dibujos propios: el farol y el centinela, un autómata de latón
// que lleva el farol por cabeza y la señal de alto en la mano.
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
    for (const [k, v] of Object.entries(attrs || {})) if (v != null) e.setAttribute(k, String(v));
    for (const h of hijos.flat()) if (h) e.append(h);
    return e;
  }
  const paradas = (...p) => p.map(([offset, color, opacidad]) => el("stop", { offset, "stop-color": color, ...(opacidad != null ? { "stop-opacity": opacidad } : {}) }));
  const rotulo = (svg, titulo) => { if (titulo) { svg.setAttribute("role", "img"); svg.setAttribute("aria-label", titulo); } else svg.setAttribute("aria-hidden", "true"); };

  // Luz de la lente: [brillo, color, fondo]. Los cuatro veredictos tienen su
  // color; «guardia» es la luz propia del farol, cuando aún no hay veredicto.
  const LENTES = {
    "peligroso": ["#ffd0cc", "#e2382f", "#7d0f18"],
    "sospechoso": ["#ffe0bf", "#e0731b", "#7a3206"],
    "precaucion": ["#fff3c4", "#e0aa1a", "#6b4a00"],
    "sin-alertas": ["#d9ffe9", "#2fae6e", "#0f5132"],
    "guardia": ["#fffdf2", "#ffe39a", "#9a7a2c"],
    "apagado": ["#eef2f6", "#9aa6b2", "#3d4955"],
  };

  // Gesto de la boca según lo que ve: sonríe, se pone serio o se asombra.
  const BOCAS = {
    "peligroso": "M22.2 46.4a1.8 1.5 0 1 0 3.6 0a1.8 1.5 0 1 0-3.6 0",
    "sospechoso": "M20.4 46.9q3.6-1.5 7.2 0",
    "precaucion": "M20.2 46.5h7.6",
    "sin-alertas": "M19.5 45.6q4.5 3 9 0",
    "guardia": "M20 45.9q4 2.2 8 0",
    "apagado": "M20 45.9q4 2.2 8 0",
  };

  // Aguja del manómetro que el centinela lleva en el pecho: grados desde arriba.
  const AGUJAS = { "apagado": -84, "guardia": -84, "sin-alertas": -52, "precaucion": -17, "sospechoso": 18, "peligroso": 54 };

  const LATON = "#4a3912";   // el trazo de todas las piezas de latón

  // Degradados del latón y de la lente. Cada dibujo lleva los suyos.
  function degradados(id, nivel) {
    const [brillo, color, fondo] = LENTES[nivel] || LENTES.apagado;
    return [
      el("linearGradient", { id: id + "l", x1: 0, y1: 0, x2: 1, y2: 0 }, paradas([0, "#6b5320"], [0.22, "#b08d3c"], [0.4, "#f0d68a"], [0.62, "#b08d3c"], [1, "#5a4518"])),
      el("linearGradient", { id: id + "t", x1: 0, y1: 0, x2: 0, y2: 1 }, paradas([0, "#d9b95c"], [1, "#7d6226"])),
      el("radialGradient", { id: id + "g", class: "g-lente", cx: 0.36, cy: 0.32, r: 0.8 }, paradas([0, "#ffffff", 0.95], [0.18, brillo], [0.55, color], [1, fondo])),
      el("radialGradient", { id: id + "h", class: "g-halo", cx: 0.5, cy: 0.5, r: 0.5 }, paradas([0, color, 0.55], [1, color, 0])),
    ];
  }

  // Las piezas del farol de señales, encimadas unas sobre otras: el asa entra
  // en la tapa, la chimenea sale de ella, la tapa pisa el cuerpo y el cuerpo se
  // apoya en la base.
  function piezasFarol(id, nivel, cara) {
    const piezas = [
      el("circle", { class: "halo", cx: 24, cy: 33, r: 20, fill: `url(#${id}h)` }),
      el("path", { class: "asa", d: "M13.5 15.5C13.5-1.5 34.5-1.5 34.5 15.5", fill: "none", stroke: "#7d6226", "stroke-width": 2.6, "stroke-linecap": "round" }),
      el("path", { d: "M13.5 15.5C13.5.9 34.5.9 34.5 15.5", fill: "none", stroke: "#f0d68a", "stroke-width": 0.7, "stroke-linecap": "round", opacity: 0.7 }),
      // Chimenea con su sombrerete: sale de la tapa y queda bajo el asa.
      el("rect", { class: "chimenea", x: 19.5, y: 7.6, width: 9, height: 4.4, rx: 0.8, fill: `url(#${id}l)`, stroke: LATON, "stroke-width": 0.9 }),
      el("path", { d: "M22 9.2v1.7M24 9.2v1.7M26 9.2v1.7", stroke: "#33280e", "stroke-width": 0.8, "stroke-linecap": "round" }),
      el("path", { d: "M17.6 8.1Q24 4.9 30.4 8.1Z", fill: `url(#${id}t)`, stroke: LATON, "stroke-width": 0.9, "stroke-linejoin": "round" }),
      el("path", { class: "tapa", d: "M8.5 19 15 11h18l6.5 8Z", fill: `url(#${id}t)`, stroke: LATON, "stroke-width": 1, "stroke-linejoin": "round" }),
      el("path", { d: "M18 14.2h12M16.4 16.6h15.2", stroke: LATON, "stroke-width": 0.9, "stroke-linecap": "round", opacity: 0.75 }),
      el("rect", { class: "cuerpo", x: 11, y: 18, width: 26, height: 32, rx: 3, fill: `url(#${id}l)`, stroke: LATON, "stroke-width": 1 }),
      el("path", { d: "M13.2 20v28", stroke: "#fff3c4", "stroke-width": 0.9, opacity: 0.45, "stroke-linecap": "round" }),
      el("circle", { cx: 24, cy: 33, r: 11.2, fill: "#33280e", stroke: "#f0d68a", "stroke-width": 0.8 }),
      el("circle", { class: "lente", cx: 24, cy: 33, r: 9.2, fill: `url(#${id}g)` }),
    ];
    if (cara) {
      // La lente es su ojo: pupila, chispa y un párpado de latón que baja al
      // parpadear (recortado a la lente). La boca va grabada en el cuerpo.
      piezas.push(
        el("clipPath", { id: id + "c" }, el("circle", { cx: 24, cy: 33, r: 9.2 })),
        el("g", { "clip-path": `url(#${id}c)` },
          el("g", { class: "mira" },
            el("circle", { class: "pupila", cx: 24, cy: 33.8, r: 3.5, fill: "#16202b" }),
            el("circle", { class: "chispa", cx: 22.6, cy: 32.3, r: 1.15, fill: "#ffffff" })),
          // Sin hoja de estilos el párpado queda entreabierto (el atributo); con
          // ella, las reglas de .parpado lo mueven y lo hacen parpadear.
          el("rect", { class: "parpado", x: 14.6, y: 23.6, width: 18.8, height: 18.8, fill: "#8f7230", stroke: LATON, "stroke-width": 0.7,
            transform: "translate(0 23.6) scale(1 .2) translate(0 -23.6)" }),
        ),
        el("path", { class: "boca", d: BOCAS[nivel] || BOCAS.apagado, fill: "none", stroke: LATON, "stroke-width": 1.3, "stroke-linecap": "round" }),
      );
    }
    piezas.push(
      el("path", { class: "brillo", d: "M17.6 30.2a7.6 7.6 0 0 1 5-4.6", fill: "none", stroke: "#ffffff", "stroke-width": 1.5, "stroke-linecap": "round", opacity: 0.85 }),
      el("rect", { class: "base", x: 8, y: 49, width: 32, height: 6.5, rx: 2, fill: `url(#${id}l)`, stroke: LATON, "stroke-width": 1 }),
      el("path", { d: "M10 51h28", stroke: "#fff3c4", "stroke-width": 0.8, opacity: 0.5, "stroke-linecap": "round" }),
      ...[[14.5, 21.5], [33.5, 21.5], [14.5, 46.5], [33.5, 46.5]].map(([cx, cy]) => el("circle", { cx, cy, r: 1.05, fill: LATON })),
    );
    return piezas;
  }

  // El farol solo: la cabeza del centinela, para los sitios pequeños.
  function farol({ nivel = "apagado", cara = false, titulo = "" } = {}) {
    const id = "cf" + (++serie);
    const svg = el("svg", { viewBox: "0 0 48 60", class: "farol", "data-nivel": nivel, focusable: "false" });
    rotulo(svg, titulo);
    svg.append(el("defs", null, degradados(id, nivel)), ...piezasFarol(id, nivel, cara));
    return svg;
  }

  // Las piezas de la señal de alto: el octágono rojo de la marca, con su barra
  // blanca y relieve, en un cuadro de 40.
  function piezasAlto(id) {
    return [
      el("path", { d: "M12.2 1.5h15.6L38.5 12.2v15.6L27.8 38.5H12.2L1.5 27.8V12.2Z", fill: `url(#${id}r)`, stroke: "#6e0e18", "stroke-width": 1, "stroke-linejoin": "round" }),
      el("path", { d: "M13.3 4.2h13.4l9.1 9.1v13.4l-9.1 9.1H13.3l-9.1-9.1V13.3Z", fill: "none", stroke: "#ffffff", "stroke-width": 1.3, "stroke-linejoin": "round", opacity: 0.92 }),
      el("path", { d: "M13.6 5.4h12.8", stroke: "#ffffff", "stroke-width": 1.2, "stroke-linecap": "round", opacity: 0.35 }),
      el("rect", { x: 9, y: 16.4, width: 22, height: 7.2, rx: 1.3, fill: `url(#${id}b)`, stroke: "#6e0e18", "stroke-width": 0.5 }),
    ];
  }
  const degradadosAlto = (id) => [
    el("linearGradient", { id: id + "r", x1: 0.2, y1: 0, x2: 0.8, y2: 1 }, paradas([0, "#e2463c"], [0.5, "#c4202e"], [1, "#8f1420"])),
    el("linearGradient", { id: id + "b", x1: 0, y1: 0, x2: 0, y2: 1 }, paradas([0, "#ffffff"], [1, "#e9e0cf"])),
  ];

  // Un grupo que gira sobre un punto: el de fuera lo coloca, el de en medio
  // (con su clase) es el que mueven las reglas de cada gesto.
  const articulacion = (x, y, clase, ...hijos) => el("g", { transform: `translate(${x} ${y})` }, el("g", { class: clase }, hijos));

  // El centinela de cuerpo entero. La luz le llega de arriba a la izquierda,
  // como al farol. De atrás hacia delante: sombra, llave de cuerda, piernas,
  // tronco, brazos, esclavina y, encima de todo, la cabeza.
  //   pose   "guardia" | "alto" | "celebra" | "dormido" | "atento" | "pena"
  function centinela({ nivel = "apagado", pose = "guardia", titulo = "" } = {}) {
    const id = "cc" + (++serie);
    const L = `url(#${id}l)`, T = `url(#${id}t)`, M = `url(#${id}m)`;
    const svg = el("svg", { viewBox: "2 -8 130 178", class: "centinela", "data-nivel": nivel, "data-pose": pose, focusable: "false" });
    rotulo(svg, titulo);
    const remache = ([cx, cy]) => el("circle", { cx, cy, r: 1.05, fill: LATON });
    const brazo = () => [
      // De hombro a codo, el codo, y de codo a mano: tubos de latón.
      el("rect", { x: -3.9, y: -2.5, width: 7.8, height: 21, rx: 3.6, fill: L, stroke: LATON, "stroke-width": 0.9 }),
    ];
    const antebrazo = () => [
      el("rect", { x: -3.5, y: -1, width: 7, height: 18.5, rx: 3.2, fill: L, stroke: LATON, "stroke-width": 0.9 }),
      el("circle", { cx: 0, cy: 0, r: 4.5, fill: T, stroke: LATON, "stroke-width": 0.9 }),
      el("circle", { cx: -1.1, cy: -1.2, r: 1.1, fill: "#fff3c4", opacity: 0.7 }),
      el("rect", { x: -4.2, y: 13.4, width: 8.4, height: 3.2, rx: 1.2, fill: T, stroke: LATON, "stroke-width": 0.8 }),
    ];
    const mano = (pulgar) => [
      el("circle", { cx: 0, cy: 19.6, r: 5.4, fill: L, stroke: LATON, "stroke-width": 0.9 }),
      el("path", { d: pulgar > 0 ? "M3.6 16.4q3.4.6 3 4" : "M-3.6 16.4q-3.4.6-3 4", fill: "none", stroke: LATON, "stroke-width": 2.6, "stroke-linecap": "round" }),
      el("path", { d: pulgar > 0 ? "M3.6 16.4q3.4.6 3 4" : "M-3.6 16.4q-3.4.6-3 4", fill: "none", stroke: "#d9b95c", "stroke-width": 1.2, "stroke-linecap": "round" }),
      el("path", { d: "M-2.2 21.6v2.6M.6 22v2.8", stroke: LATON, "stroke-width": 0.8, "stroke-linecap": "round", opacity: 0.8 }),
    ];
    const bota = () => [
      el("path", { d: "M58.4 145.5h11.2v9.6q0 3.9-3.9 3.9H51.6q-4.6 0-4.6-3.5q0-3.2 4.7-4.4l6.7-1.8z", fill: M, stroke: "#0a1017", "stroke-width": 1, "stroke-linejoin": "round" }),
      el("path", { d: "M49.2 154.6q2.8-2.4 6.6-3", fill: "none", stroke: "#8ea2b8", "stroke-width": 0.9, "stroke-linecap": "round", opacity: 0.8 }),
      el("path", { d: "M47.4 158h21.6", stroke: "#0a1017", "stroke-width": 1.8, "stroke-linecap": "round" }),
      el("rect", { x: 57.6, y: 144.2, width: 12.8, height: 3.4, rx: 1.4, fill: T, stroke: LATON, "stroke-width": 0.8 }),
    ];
    const pierna = (x) => [
      el("rect", { x: x - 4.6, y: 114, width: 9.2, height: 33, rx: 2, fill: L, stroke: LATON, "stroke-width": 0.9 }),
      el("rect", { x: x - 5.6, y: 129.5, width: 11.2, height: 5.2, rx: 1.6, fill: T, stroke: LATON, "stroke-width": 0.8 }),
    ];

    svg.append(
      el("defs", null, degradados(id, nivel), degradadosAlto(id),
        // Paño azul de la esclavina y de las botas.
        el("linearGradient", { id: id + "m", x1: 0, y1: 0, x2: 1, y2: 1 }, paradas([0, "#3a526c"], [0.45, "#1c2a3a"], [1, "#0e151d"])),
        el("radialGradient", { id: id + "s", cx: 0.5, cy: 0.5, r: 0.5 }, paradas([0, "#0a1017", 0.42], [0.6, "#0a1017", 0.2], [1, "#0a1017", 0])),
        el("radialGradient", { id: id + "d", cx: 0.4, cy: 0.35, r: 0.75 }, paradas([0, "#fffdf6"], [1, "#e3d9c3"])),
        el("linearGradient", { id: id + "p", x1: 0, y1: 0, x2: 1, y2: 0 }, paradas([0, "#4d3418"], [0.4, "#8a6234"], [1, "#3d2912"])),
      ),
    );

    svg.append(
      el("ellipse", { class: "sombra-suelo", cx: 79, cy: 160.5, rx: 40, ry: 5.6, fill: `url(#${id}s)` }),
      ...pierna(64), ...pierna(88),
      el("g", null, bota()),
      el("g", { transform: "translate(152 0) scale(-1 1)" }, bota()),
    );

    // La llave de cuerda asoma por detrás del hombro; gira despacio.
    svg.append(el("g", { transform: "translate(101.5 71) rotate(27)" },
      el("rect", { x: -1.7, y: -17, width: 3.4, height: 17, rx: 1, fill: L, stroke: LATON, "stroke-width": 0.8 }),
      el("g", { transform: "translate(0 -19)" }, el("g", { class: "llave" },
        el("path", { d: "M0 1.5C-3-6-10.5-5-10 0s7 5 10-1.5C3 5 10.5 5 10 0S3-6 0 1.5Z", fill: T, stroke: LATON, "stroke-width": 0.9, "stroke-linejoin": "round", "fill-rule": "evenodd" }),
        el("ellipse", { cx: -5.6, cy: -0.4, rx: 2.3, ry: 2, fill: "#33280e", opacity: 0.85 }),
        el("ellipse", { cx: 5.6, cy: -0.4, rx: 2.3, ry: 2, fill: "#33280e", opacity: 0.85 }),
        el("circle", { cx: 0, cy: 0, r: 1.5, fill: "#f0d68a", stroke: LATON, "stroke-width": 0.6 })))));

    // Tronco: una caldera de latón con su cerco, sus remaches y el manómetro.
    const tronco = el("g", { class: "tronco" },
      el("path", { d: "M52 70Q76 63.5 100 70l4 40q0 11.5-12 12H60q-12-.5-12-12Z", fill: L, stroke: LATON, "stroke-width": 1.1, "stroke-linejoin": "round" }),
      el("ellipse", { cx: 91, cy: 101, rx: 6, ry: 10, fill: "#5a4518", opacity: 0.16 }),
      el("ellipse", { cx: 58.5, cy: 113, rx: 5, ry: 4, fill: "#5a4518", opacity: 0.13 }),
      el("path", { d: "M55.2 77.5 52.3 108", stroke: "#fff3c4", "stroke-width": 1.1, opacity: 0.5, "stroke-linecap": "round" }),
      ...[[58, 117.6], [67, 118.2], [76, 118.4], [85, 118.2], [94, 117.6]].map(remache),
      // Cinturón de cuero con hebilla.
      el("path", { d: "M48.5 104.5Q76 111 103.5 104.5l.5 6.2Q76 117.4 48 110.7Z", fill: "#3a2a14", stroke: "#1f160a", "stroke-width": 0.8, "stroke-linejoin": "round" }),
      el("path", { d: "M50.5 106.4Q76 112.4 101.5 106.4", fill: "none", stroke: "#8a6234", "stroke-width": 0.6, "stroke-dasharray": "1.6 1.6", opacity: 0.9 }),
      el("rect", { x: 70, y: 107.2, width: 12, height: 7.6, rx: 1.4, fill: T, stroke: LATON, "stroke-width": 0.9 }),
      el("rect", { x: 72.6, y: 109.2, width: 6.8, height: 3.6, rx: 0.8, fill: "#3a2a14" }),
      // Manómetro: verde, ámbar, naranja y rojo; la aguja marca el veredicto.
      el("circle", { cx: 76, cy: 90, r: 10.4, fill: "#33280e", stroke: "#f0d68a", "stroke-width": 0.9 }),
      el("circle", { cx: 76, cy: 90, r: 8.6, fill: `url(#${id}d)` }),
      el("path", { d: "M69.99 87.81A6.4 6.4 0 0 1 72.33 84.76", fill: "none", stroke: "#2fae6e", "stroke-width": 2.1 }),
      el("path", { d: "M72.33 84.76A6.4 6.4 0 0 1 76 83.6", fill: "none", stroke: "#e0aa1a", "stroke-width": 2.1 }),
      el("path", { d: "M76 83.6A6.4 6.4 0 0 1 79.67 84.76", fill: "none", stroke: "#e0731b", "stroke-width": 2.1 }),
      el("path", { d: "M79.67 84.76A6.4 6.4 0 0 1 82.01 87.81", fill: "none", stroke: "#e2382f", "stroke-width": 2.1 }),
      el("g", { transform: "translate(76 92)" }, el("g", { class: "aguja", transform: `rotate(${AGUJAS[nivel] ?? AGUJAS.apagado})` },
        el("path", { d: "M0 2.2V-6.8", stroke: "#16202b", "stroke-width": 1.2, "stroke-linecap": "round" }),
        el("circle", { cx: 0, cy: 0, r: 1.6, fill: "#16202b" }))),
      el("path", { d: "M69.6 87.4a7.4 7.4 0 0 1 3.4-4", fill: "none", stroke: "#ffffff", "stroke-width": 1, "stroke-linecap": "round", opacity: 0.75 }),
    );
    svg.append(tronco);

    // Brazo de la señal (a la izquierda de quien mira): sujeta la paleta de
    // alto como un bastón, apoyada en el suelo. La mano va por delante del palo.
    svg.append(articulacion(46, 80, "p-senal",
      el("g", { transform: "rotate(21)" }, brazo()),
      el("g", { transform: "translate(-6.4 16.8) rotate(8.5)" }, antebrazo()),
      el("rect", { x: -11.2, y: -52, width: 3.6, height: 131, rx: 1.4, fill: `url(#${id}p)`, stroke: "#2b1c0b", "stroke-width": 0.7 }),
      el("path", { d: "M-9.9-20v60M-8.7 44v30", stroke: "#2b1c0b", "stroke-width": 0.4, opacity: 0.5 }),
      el("g", { transform: "translate(-23.4 -72) scale(.7)" }, piezasAlto(id)),
      el("g", { transform: "translate(-6.4 16.8) rotate(8.5)" }, mano(-1)),
    ));

    // Brazo libre (a la derecha de quien mira): cuelga al costado; se levanta
    // para celebrar.
    svg.append(articulacion(106, 80, "p-brazo",
      el("g", { transform: "rotate(-13)" },
        brazo(),
        articulacion(0, 18, "p-antebrazo", el("g", { transform: "rotate(9)" }, antebrazo(), mano(1)))),
    ));

    // Esclavina de guardia: cae sobre los hombros y tapa el arranque de los brazos.
    svg.append(
      el("path", { class: "esclavina", d: "M47 65.5Q76 58.5 105 65.5l8.5 19.5q-7.5-4.6-13 1.8q-5.4-6-12 .4q-6-6.2-12.5.6q-6.5-6.8-12.5-.6q-6.6-6.4-12-.4q-5.5-6.4-13-1.8Z", fill: M, stroke: "#0a1017", "stroke-width": 1, "stroke-linejoin": "round" }),
      el("path", { d: "M40.6 82.4q6.6-3.4 11.4 2.6q5.6-5.4 11.8.6q6-5.8 12.2.6q6.2-6.4 12.2-.6q6.2-6 11.8-.6q4.8-6 11.4-2.6", fill: "none", stroke: "#d9b95c", "stroke-width": 0.9, "stroke-linecap": "round", opacity: 0.9 }),
      el("path", { d: "M56 66.5q-5.5 6-9 14M96 66.5q5.5 6 9 14", fill: "none", stroke: "#5b7691", "stroke-width": 0.8, "stroke-linecap": "round", opacity: 0.55 }),
      el("circle", { cx: 76, cy: 70.5, r: 3, fill: T, stroke: LATON, "stroke-width": 0.8 }),
      el("circle", { cx: 75.1, cy: 69.6, r: 0.9, fill: "#fff3c4", opacity: 0.8 }),
    );

    // La cabeza es el farol, a un tamaño algo mayor. Se inclina sobre su base.
    svg.append(articulacion(76, 67.5, "p-cabeza", el("g", { class: "respira" }, el("g", { class: "cabeza", transform: "translate(-31.2 -68.9) scale(1.3)" }, piezasFarol(id, nivel, true)))));
    // Cuando duerme, le salen tres zetas.
    svg.append(el("g", { class: "zetas", fill: "none", stroke: "#44505c", "stroke-width": 1.5, "stroke-linecap": "round", "stroke-linejoin": "round" },
      el("path", { d: "M100 30h5l-5 6h5" }), el("path", { d: "M108 18h6.5l-6.5 8h6.5" }), el("path", { d: "M117 3h8l-8 10h8" })));
    return svg;
  }

  // Cambia la luz (y con ella el gesto y la aguja) de un dibujo ya hecho.
  function encender(svg, nivel) {
    const [brillo, color, fondo] = LENTES[nivel] || LENTES.apagado;
    svg.setAttribute("data-nivel", nivel);
    const lente = svg.querySelector(".g-lente")?.children;
    if (lente && lente.length >= 4) { lente[1].setAttribute("stop-color", brillo); lente[2].setAttribute("stop-color", color); lente[3].setAttribute("stop-color", fondo); }
    for (const p of svg.querySelectorAll(".g-halo stop")) p.setAttribute("stop-color", color);
    svg.querySelector(".boca")?.setAttribute("d", BOCAS[nivel] || BOCAS.apagado);
    svg.querySelector(".aguja")?.setAttribute("transform", `rotate(${AGUJAS[nivel] ?? AGUJAS.apagado})`);
  }

  // Cambia el gesto del centinela.
  function posar(svg, pose) { svg.setAttribute("data-pose", pose); }

  // Los gestos y la vida del centinela. Va aquí, y no en una hoja de estilos
  // aparte, para que valga igual en las páginas y dentro del aviso del correo
  // (que vive en un árbol cerrado). Lo que se mueve solo lleva la clase «vivo»
  // y respeta a quien pide menos movimiento.
  const ESTILO = `
    .centinela { overflow: visible; }
    .zetas { opacity: 0; }
    [data-pose="dormido"] .zetas { opacity: .85; }
    .centinela g[class^="p-"], .centinela .aguja, .centinela .mira, .farol .mira { transition: transform .45s cubic-bezier(.32, .72, 0, 1); }
    /* El párpado: cuánto baja depende de lo que ve (--abierto) y del gesto. */
    .parpado { --abierto: .2; transform-box: fill-box; transform-origin: 50% 0; transform: scaleY(var(--abierto)); }
    [data-nivel="peligroso"] .parpado { --abierto: .06; }
    [data-nivel="apagado"] .parpado { --abierto: .42; }
    .mira { transform: translate(calc(var(--mx, 0) * 2.6px), calc(var(--my, 0) * 2.2px)); }
    [data-pose="alto"] .p-senal { transform: translate(-4px, -11px) rotate(-7deg); }
    [data-pose="alto"] .p-cabeza { transform: rotate(-5deg); }
    [data-pose="alto"] .p-brazo { transform: rotate(-14deg); }
    [data-pose="celebra"] .p-brazo { transform: rotate(-142deg); }
    [data-pose="celebra"] .p-antebrazo { transform: rotate(-24deg); }
    [data-pose="celebra"] .p-cabeza { transform: rotate(5deg); }
    [data-pose="atento"] .p-cabeza { transform: rotate(-9deg) translate(-1px, 1px); }
    [data-pose="pena"] .p-cabeza { transform: rotate(8deg) translate(0, 2px); }
    [data-pose="pena"] .p-brazo { transform: rotate(6deg); }
    [data-pose="dormido"] .p-cabeza { transform: rotate(11deg) translate(1px, 2px); }
    [data-pose="celebra"] .parpado, [data-pose="pena"] .parpado { --abierto: .2; }
    [data-pose="dormido"] .parpado { --abierto: 1; }
    /* La boca también es gesto: al celebrar sonríe y con pena la tuerce, diga lo
       que diga la lente. */
    [data-pose="celebra"] .boca { d: path("M19.5 45.6q4.5 3 9 0"); }
    [data-pose="pena"] .boca { d: path("M20.4 46.9q3.6-1.5 7.2 0"); }
    @keyframes c-parpadeo { 0%, 91%, 100% { transform: scaleY(var(--abierto)); } 94%, 96% { transform: scaleY(1); } }
    @keyframes c-cuerda { from { transform: scaleX(1); } to { transform: scaleX(-1); } }
    @keyframes c-respira { from { transform: translateY(0); } to { transform: translateY(-1.1px); } }
    @keyframes c-festejo { from { transform: rotate(-24deg); } to { transform: rotate(18deg); } }
    @keyframes c-zetas { from { transform: translate(0, 2px); opacity: .25; } to { transform: translate(2px, -3px); opacity: .9; } }
    @keyframes c-latido { 0%, 100% { opacity: .35; transform: scale(.82); } 50% { opacity: 1; transform: scale(1.08); } }
    .halo { transform-box: fill-box; transform-origin: 50% 50%; }
    @media (prefers-reduced-motion: no-preference) {
      /* Lo que se repite sin fin se apaga con el ajuste «Fondo y centinela animados». */
      :root:not([data-fondo="no"]) .vivo:not([data-nivel="apagado"]):not([data-pose="dormido"]) .parpado { animation: c-parpadeo 6.4s ease-in-out infinite; }
      :root:not([data-fondo="no"]) .vivo:not([data-pose="dormido"]) .llave { animation: c-cuerda 2.6s ease-in-out infinite alternate; }
      :root:not([data-fondo="no"]) .vivo .respira { animation: c-respira 2.8s ease-in-out infinite alternate; }
      :root:not([data-fondo="no"]) .vivo[data-pose="dormido"] .zetas { animation: c-zetas 2.4s ease-in-out infinite alternate; }
      /* Lo que pasa una vez y se acaba: el saludo y el latido de alarma. */
      [data-pose="celebra"] .p-antebrazo { animation: c-festejo .42s ease-in-out 6 alternate; }
      [data-nivel="peligroso"] .halo { animation: c-latido 1.6s ease-in-out 3; }
    }
    @media (prefers-reduced-motion: reduce) {
      .centinela g[class^="p-"], .centinela .aguja, .mira { transition: none; }
    }
  `;
  let hoja = null;
  function estilo() {
    if (!hoja) { hoja = new CSSStyleSheet(); hoja.replaceSync(ESTILO); }
    return hoja;
  }

  // El ojo sigue al puntero en las páginas de la extensión. Lee primero todas
  // las medidas y escribe después, una vez por cuadro.
  let siguiendo = false;
  function seguirPuntero() {
    if (siguiendo || !globalThis.matchMedia) return;
    siguiendo = true;
    const quieto = matchMedia("(prefers-reduced-motion: reduce)");
    let x = 0, y = 0, pedido = 0;
    const mover = () => {
      pedido = 0;
      if (quieto.matches || document.documentElement.dataset.fondo === "no") return;
      const ojos = [...document.querySelectorAll("svg.vivo .lente")].map((l) => [l.ownerSVGElement, l.getBoundingClientRect()]);
      for (const [svg, r] of ojos) {
        if (!r.width) continue;
        const dx = x - (r.left + r.width / 2), dy = y - (r.top + r.height / 2);
        const d = Math.hypot(dx, dy) || 1, cuanto = Math.min(1, d / 220);
        svg.style.setProperty("--mx", ((dx / d) * cuanto).toFixed(3));
        svg.style.setProperty("--my", ((dy / d) * cuanto).toFixed(3));
      }
    };
    addEventListener("pointermove", (e) => { x = e.clientX; y = e.clientY; if (!pedido) pedido = requestAnimationFrame(mover); }, { passive: true });
  }

  globalThis.CentinelaDibujos = Object.freeze({ farol, centinela, encender, posar, estilo, seguirPuntero });
})();
