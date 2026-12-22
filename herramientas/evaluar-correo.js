// Evaluación opcional con dos CSV públicos, fuera de la extensión. Ver PRUEBAS-CORREO.md.
"use strict";
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
require("../extension/correo/datos.js");
require("../extension/correo/motor.js");
const C = globalThis.CentinelaCorreo;
const sha256 = (contenido) => createHash("sha256").update(contenido).digest("hex");
const FUENTES = {
  "Nazario_5.csv": "afef69828165619ced6661ca14a95444a1db82c7b25ae9c2619bbbb108844a44",
  "Nigerian_5.csv": "3171eeb9bf560059e7f88458efde65c056fc939b842a5edc158f2d7bb887c8b7",
};

// Solo el formato fijo de los dos CSV verificados. Admiten comas, saltos de
// línea y comillas dobles escapadas dentro de un campo entrecomillado.
function* filas(csv) {
  let i = 0;
  while (i < csv.length) {
    const fila = [];
    for (;;) {
      if (csv[i] === '"') {
        const inicio = ++i;
        while (true) {
          i = csv.indexOf('"', i);
          if (i < 0) throw new Error("Campo sin cerrar");
          if (csv[i + 1] !== '"') break;
          i += 2;
        }
        fila.push(csv.slice(inicio, i++).replace(/""/g, '"'));
      } else {
        const inicio = i;
        while (i < csv.length && !/[,"\r\n]/.test(csv[i])) i++;
        fila.push(csv.slice(inicio, i));
      }
      if (csv[i] !== ",") break;
      i++;
    }
    if (csv[i] === "\r") i++;
    if (csv[i] === "\n") i++;
    else if (i < csv.length) throw new Error("Separador de columnas inválido");
    yield fila;
  }
}

// Extraer la misma información para ambas clases. «urls» mezcla indicadores
// 0/1 y listas según el origen, por lo que se ignora en todos los casos.
function mensaje(sender, asunto, body) {
  const partes = sender.match(/^(.*?)<([^<>]+)>\s*$/s);
  const correo = (partes?.[2] || sender).match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i)?.[0] || "";
  const nombre = (partes ? partes[1] : sender.replace(correo, "")).trim().replace(/^"|"$/g, "");
  const cuerpo = body.slice(0, 60000);
  const enlaces = [];
  for (const [url] of cuerpo.matchAll(/https?:\/\/[^\s<>"']+/gi)) {
    const href = url.replace(/[.,;:!?)\]]+$/, "");
    enlaces.push({ href, texto: Array.from(href).slice(0, 79).join("") });
    if (enlaces.length === 300) break;
  }
  return { remitente: { nombre, correo }, asunto, cuerpo, enlaces };
}

function contadores() {
  const ceros = () => Object.fromEntries(C.NIVELES.map((n) => [n, 0]));
  return { legitimos: ceros(), fraudes: ceros(), conEnlacesVisibles: { legitimos: 0, fraudes: 0 } };
}

function metricas({ legitimos: l, fraudes: f }) {
  const vp = f.sospechoso + f.peligroso, fn = f["sin-alertas"] + f.precaucion;
  const fp = l.sospechoso + l.peligroso, vn = l["sin-alertas"] + l.precaucion;
  const tasa = (n, total) => total ? Number((100 * n / total).toFixed(2)) : null;
  return { vp, fn, fp, vn, sensibilidadPct: tasa(vp, vp + fn), falsosPositivosPct: tasa(fp, fp + vn),
    precisionPct: tasa(vp, vp + fp) };
}

function evaluar(fuentes, analizar = C.analizarCorreo) {
  const vistos = new Map(), resumen = {}, total = contadores();
  let duplicados = 0;
  for (const [archivo, csv] of fuentes) {
    const conteo = contadores();
    const entrada = filas(csv);
    const cabecera = entrada.next().value;
    if (cabecera?.length !== 7 || cabecera.join(",") !== "sender,receiver,date,subject,body,label,urls") {
      throw new Error("Encabezado inesperado");
    }
    for (const fila of entrada) {
      const [sender, , , asunto, body, etiqueta] = fila;
      if (fila.length !== 7 || !["0", "1"].includes(etiqueta)) throw new Error("Fila o etiqueta inválida");
      const clase = etiqueta === "1" ? "fraudes" : "legitimos";
      const clave = sha256(JSON.stringify([sender, asunto, body]));
      let r = vistos.get(clave);
      if (r) {
        if (r.clase !== clase) throw new Error("Etiquetas contradictorias");
        duplicados++;
      } else {
        const correo = mensaje(sender, asunto, body);
        const { nivel, cuenta } = analizar(correo);
        if (!C.NIVELES.includes(nivel) || cuenta?.fallos !== 0) throw new Error("Análisis incompleto");
        total[clase][nivel]++;
        r = { clase, nivel, conEnlaces: correo.enlaces.length > 0 };
        if (r.conEnlaces) total.conEnlacesVisibles[clase]++;
        vistos.set(clave, r);
      }
      conteo[clase][r.nivel]++;
      if (r.conEnlaces) conteo.conEnlacesVisibles[clase]++;
    }
    resumen[archivo] = { ...conteo, ...metricas(conteo) };
  }
  return { ...resumen, conjunto: { unicos: vistos.size, duplicados, ...total, ...metricas(total) } };
}

function* leer(directorio) {
  for (const [archivo, hash] of Object.entries(FUENTES)) {
    const ruta = path.join(directorio, archivo);
    const estado = fs.statSync(ruta);
    if (!estado.isFile() || estado.size > 20_000_000) throw new Error("Fuente no válida");
    const bytes = fs.readFileSync(ruta);
    if (sha256(bytes) !== hash) throw new Error("SHA-256 incorrecto");
    yield [archivo, bytes.toString("utf8")];
  }
}

module.exports = { filas, mensaje, evaluar, leer };
if (require.main === module) {
  if (process.argv.length !== 3) {
    console.error("Uso: node herramientas/evaluar-correo.js DIRECTORIO_DE_CSV");
    process.exitCode = 1;
  } else {
    try {
      console.log(JSON.stringify(evaluar(leer(process.argv[2])), null, 2));
    } catch (e) {
      // No volcar excepciones del motor que puedan contener fragmentos del correo.
      console.error("Evaluación interrumpida. Comprueba los dos CSV, sus huellas y el motor.", e.code || "");
      process.exitCode = 1;
    }
  }
}
