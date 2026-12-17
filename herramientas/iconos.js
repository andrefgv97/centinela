// Dibuja los iconos de la extensión: la señal de alto de Centinela, con relieve.
//
//   node herramientas/iconos.js
//
// Escribe extension/iconos/icono16.png, icono32.png, icono48.png e icono128.png.
// Necesita Playwright con Chromium, igual que la prueba de extremo a extremo.
// No descarga nada: el dibujo está entero en este archivo.
"use strict";
const path = require("node:path");
const { chromium } = require("playwright");

const DESTINO = path.resolve(__dirname, "..", "extension", "iconos");
const LADOS = [16, 32, 48, 128];

// Octágono regular dentro de un cuadro de 128, con un margen dado.
function octagono(margen) {
  const corte = (128 - 2 * margen) * (1 - Math.SQRT1_2);
  const a = margen, b = margen + corte, c = 128 - margen - corte, d = 128 - margen;
  return `${b},${a} ${c},${a} ${d},${b} ${d},${c} ${c},${d} ${b},${d} ${a},${c} ${a},${b}`;
}

// En los tamaños pequeños se quitan el cerco y el filete, y la barra engorda
// y cae justo sobre los píxeles: así se lee de un vistazo en la barra del navegador.
function dibujo(lado) {
  const fino = lado >= 48;
  const barra = fino ? { x: 32, y: 51, w: 64, h: 26 } : { x: 24, y: 52, w: 80, h: 24 };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${lado}" height="${lado}" viewBox="0 0 128 128">
  <defs>
    <linearGradient id="rojo" x1=".15" y1="0" x2=".85" y2="1">
      <stop offset="0" stop-color="#ec5547"/><stop offset=".5" stop-color="#c4202e"/><stop offset="1" stop-color="#8f1420"/>
    </linearGradient>
    <linearGradient id="blanco" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#e9e0cf"/>
    </linearGradient>
  </defs>
  <polygon points="${octagono(fino ? 5 : 2)}" fill="url(#rojo)"${fino ? ' stroke="#6e0e18" stroke-width="3" stroke-linejoin="round"' : ""}/>
  ${fino ? `<polygon points="${octagono(15)}" fill="none" stroke="#ffffff" stroke-width="4" stroke-linejoin="round" opacity=".92"/>` : ""}
  <rect x="${barra.x}" y="${barra.y}" width="${barra.w}" height="${barra.h}" rx="${fino ? 5 : 4}" fill="url(#blanco)"${fino ? ' stroke="#6e0e18" stroke-width="1.5"' : ""}/>
</svg>`;
}

(async () => {
  const navegador = await chromium.launch();
  try {
    const pagina = await navegador.newPage({ viewport: { width: 128, height: 128 }, deviceScaleFactor: 1 });
    for (const lado of LADOS) {
      await pagina.setContent(`<!doctype html><style>html, body { margin: 0; background: transparent; } svg { display: block; }</style>${dibujo(lado)}`);
      await pagina.screenshot({ path: path.join(DESTINO, `icono${lado}.png`), omitBackground: true, clip: { x: 0, y: 0, width: lado, height: lado } });
      console.log(`icono${lado}.png`);
    }
  } finally {
    await navegador.close();
  }
})();
