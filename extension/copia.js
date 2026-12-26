// «Guardar y recuperar»: tus decisiones en un archivo que solo tienes tú. Lo
// que se recupera se revisa pieza por pieza; lo que no tiene la forma esperada
// se ignora. Los permisos no viajan: lo que los pide se enciende a mano.
import {
  sitiosEnPausa, pausarSitios, ocultosAMano, guardarOcultos, depurarOcultos, preferencias, proteccionActiva,
  sincronizar, DOMINIO, PROTECCIONES
} from "./comun.js";

const MAX_CONFIABLES = 500;   // como en correo/correo.js
const DIRECCION = /^[^\s@<>"]{1,64}@[^\s@<>"]{1,253}$/;

export async function hacerCopia() {
  const [pausas, ocultos, pref, guardado] = await Promise.all([sitiosEnPausa(), ocultosAMano(), preferencias(), chrome.storage.local.get("ajustes")]);
  const copia = {
    centinela: chrome.runtime.getManifest().version,
    fecha: new Date().toISOString().slice(0, 10),
    pausas: pausas.map((s) => s.dominio).sort(),
    ocultos,
    confiables: pref.confiables,
    limpios: pref.limpios,
    idioma: pref.idioma,
  };
  for (const p of PROTECCIONES) copia[p] = await proteccionActiva(p);
  if (guardado.ajustes) copia.ajustes = guardado.ajustes;
  return copia;
}

// Solo lo que tiene la forma esperada. Lanza un error si no es una copia.
export function revisarCopia(texto) {
  const c = JSON.parse(texto);
  if (!c || typeof c !== "object" || typeof c.centinela !== "string") throw new Error("no es una copia de Centinela");
  const lista = (x) => (Array.isArray(x) ? x.filter((v) => typeof v === "string") : []);
  const r = {
    pausas: [...new Set(lista(c.pausas).filter((d) => DOMINIO.test(d)))].slice(0, 2000),
    ocultos: depurarOcultos(c.ocultos),
    guardar: {},
  };
  const confiables = lista(c.confiables).map((d) => d.toLowerCase()).filter((d) => DIRECCION.test(d));
  if (confiables.length) r.confiables = [...new Set(confiables)];
  if (typeof c.limpios === "boolean") r.guardar.correoLimpios = c.limpios;
  if (["auto", "es", "en"].includes(c.idioma)) r.guardar.idioma = c.idioma;
  for (const p of PROTECCIONES) if (typeof c[p] === "boolean") r.guardar[p] = c[p];
  const a = c.ajustes;
  if (a && ["auto", "dia", "noche"].includes(a.tema) && typeof a.fondo === "boolean" && a.opacidad >= 0.7 && a.opacidad <= 1) {
    r.guardar.ajustes = { tema: a.tema, fondo: a.fondo, opacidad: a.opacidad };
  }
  return r;
}

// Suma lo de la copia a lo que ya hay: no borra nada tuyo.
export async function recuperarCopia(texto) {
  const c = revisarCopia(texto);
  if (c.confiables) c.guardar.correoConfiables = [...new Set([...(await preferencias()).confiables, ...c.confiables])].slice(-MAX_CONFIABLES);
  await chrome.storage.local.set(c.guardar);
  const ocultos = await ocultosAMano();
  for (const [d, lista] of Object.entries(c.ocultos)) ocultos[d] = [...(ocultos[d] || []), ...lista];
  await guardarOcultos(ocultos);
  await pausarSitios(c.pausas);
  await sincronizar();
}
