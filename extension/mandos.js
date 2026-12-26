// Los interruptores: los mismos en la ventana del icono y en el puesto de mando.
// Cada página pone en su HTML los que quiere, con el id de cada uno.
import {
  bloqueoActivo, activarBloqueo, proteccionActiva, activarProteccion, moduloActivo, guardarModulo,
  youtubeActivo, guardarYoutube, correoActivo, guardarCorreo, preferencias, guardarLimpios, pedirPermiso
} from "./comun.js";

// `bloqueo`: solo cuenta con el bloqueo encendido. `pide`: necesita un permiso
// de Chrome y lo pide al encenderse. `festejo`: el centinela lo celebra.
const proteccion = (nombre) => ({ leer: () => proteccionActiva(nombre), poner: (si) => activarProteccion(nombre, si), bloqueo: true });
const modulo = (nombre) => ({ leer: () => moduloActivo(nombre), poner: (si) => guardarModulo(nombre, si), bloqueo: true, pide: true, festejo: true });
const MANDOS = {
  global: { leer: bloqueoActivo, poner: activarBloqueo, festejo: true },
  emergentes: proteccion("emergentes"),
  peligrosos: proteccion("peligrosos"),
  ocultar: modulo("ocultar"),
  cookies: modulo("cookies"),
  enlaces: modulo("enlaces"),
  youtube: { leer: youtubeActivo, poner: guardarYoutube, bloqueo: true, pide: true, festejo: true },
  correo: { leer: correoActivo, poner: guardarCorreo, pide: true, festejo: true },
  limpios: { leer: async () => (await preferencias()).limpios, poner: guardarLimpios, correo: true },
};
const $ = (id) => document.getElementById(id);
const presentes = () => Object.entries(MANDOS).filter(([id]) => $(id));

// Pone cada interruptor como está de verdad. Devuelve { global: sí/no, … }.
export async function pintarMandos() {
  const estado = Object.fromEntries(await Promise.all(Object.entries(MANDOS).map(async ([id, m]) => [id, await m.leer()])));
  for (const [id, m] of presentes()) {
    $(id).checked = estado[id];
    $(id).disabled = !!(m.bloqueo && !estado.global) || !!(m.correo && !estado.correo);
  }
  return estado;
}

// `alCambiar(id, encendido, denegado)` se llama cuando el cambio ya está hecho.
export function conectarMandos(alCambiar) {
  for (const [id, m] of presentes()) {
    $(id).addEventListener("change", async (e) => {
      // Lo que pediste se lee antes de esperar nada: si otro repintado llega
      // mientras tanto, devuelve el interruptor a como estaba y el clic se
      // perdería. Y el permiso hay que pedirlo en el propio clic.
      const quiere = e.target.checked;
      // Si Chrome no puede ni preguntar, da un error: cuenta como un no.
      const puede = !quiere || !m.pide || await pedirPermiso(id).catch(() => false);
      await m.poner(quiere && puede);
      await alCambiar(id, quiere && puede, !puede, !!m.festejo);
    });
  }
}
