// Centinela — antivirus a petición. Este módulo se carga solo en analizar.html.
// Las firmas incluidas se consultan siempre. ClamAV requiere otro clic.
(() => {
  "use strict";
  const A = globalThis.CentinelaArchivo, F = globalThis.CentinelaFirmas;
  const HOST = "com.centinela.integrado";
  const PERMISO = { permissions: ["nativeMessaging"] };
  const BLOQUE = 192 * 1024;
  const ZIP = new Set(["zip", "docx", "xlsx", "pptx", "ooxml", "odf", "epub", "apk", "jar"]);
  let indice;

  async function sha256(b) {
    const d = new Uint8Array(await crypto.subtle.digest("SHA-256", b));
    return Array.from(d, x => x.toString(16).padStart(2, "0")).join("");
  }

  async function cargar() {
    if (!F?.total || await sha256(new TextEncoder().encode(F.lista)) !== F.sha256) throw Error("firmas");
    const set = new Set(F.lista.split("\n"));
    if (set.size !== F.total || [...set].some(s => !/^[a-f0-9]{64}$/.test(s))) throw Error("firmas");
    return set;
  }

  async function revisar(b, r, signal) {
    if (r.parcial || b.length !== r.tam || b.length > A.LIMITE) return { estado: "grande" };
    const av = { estado: "error", huella: null, revisados: 0, incompleto: false };
    try {
      av.huella = await sha256(b);
      const base = await (indice ||= cargar());
      av.estado = base.has(av.huella) ? "detectado" : A.esPrueba(b) ? "prueba" : "sinCoincidencia";
      if (ZIP.has(r.real) && av.estado !== "detectado") {
        const cobertura = await A.revisarMiembros(b, async (bytes, nombre) => {
          if (base.has(await sha256(bytes))) {
            av.estado = "detectado";
            av.miembro = nombre;
          } else if (av.estado !== "detectado" && A.esPrueba(bytes)) {
            av.estado = "prueba";
            av.miembro = nombre;
          }
        }, signal);
        Object.assign(av, cobertura);
      }
    } catch {
      if (signal?.aborted) throw signal.reason;
      av.incompleto = true;
      if (av.estado !== "detectado" && av.estado !== "prueba") av.estado = "error";
    }
    return av;
  }

  // Un fallo del antivirus no borra el informe estructural. Una segunda
  // opinión sin hallazgos tampoco rebaja los avisos del primer análisis.
  function combinar(base, av, clam) {
    const hallazgos = [];
    const poner = (id, sev, peso, datos = {}) => hallazgos.push({ id, sev, peso, datos, grupo: "archivo" });
    if (av.estado === "detectado") poner("av-firma", "critica", 0.99);
    if (clam.estado === "detectado") poner("av-clam", "critica", 0.99, { firma: clam.firma });
    if (av.estado === "prueba" || clam.estado === "prueba") poner("av-prueba", "media", 0.25);
    if (av.incompleto || base.fallos > 0 || base.parcial || ["error", "grande"].includes(av.estado)
        || ["error", "agotado", "noDisponible", "incompleto", "actualizar", "cambio", "cancelado", "denegado"].includes(clam.estado)) {
      poner("av-incompleto", "media", 0.22);
    }
    hallazgos.push(...base.hallazgos.filter(x => x.id !== "archivo-eicar" || av.estado !== "prueba"));
    return { ...base, hallazgos, ...A.veredicto(hallazgos) };
  }

  // Un puerto por archivo. Se envían los bytes por bloques con acuse de recibo,
  // sin rutas ni nombres. Nunca se aceptan órdenes del proceso externo.
  function consultar(archivo, huella, signal) {
    return new Promise(resolve => {
      let puerto, enviado = 0, ocupado = false, fin = false;
      const reloj = setTimeout(() => cerrar("agotado"), 120000);
      const cancelar = () => cerrar("cancelado");
      function cerrar(estado, firma) {
        if (fin) return;
        fin = true;
        clearTimeout(reloj);
        signal?.removeEventListener("abort", cancelar);
        try { puerto?.disconnect(); } catch { /* ya cerrado */ }
        resolve({ estado, firma });
      }
      if (signal?.aborted) return cancelar();
      signal?.addEventListener("abort", cancelar, { once: true });
      async function recibir(m) {
        if (fin) return;
        if (ocupado || !m || typeof m !== "object") return cerrar("error");
        if (["error", "actualizar", "agotado", "cambio"].includes(m.estado)) return cerrar(m.estado);
        if (m.estado === "listo" && m.pos === enviado && enviado < archivo.size) {
          ocupado = true;
          try {
            const hasta = Math.min(archivo.size, enviado + BLOQUE);
            const bytes = new Uint8Array(await archivo.slice(enviado, hasta).arrayBuffer());
            if (fin) return;
            if (bytes.length !== hasta - enviado) return cerrar("cambio");
            let s = "";
            for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
            const pos = enviado;
            enviado = hasta;
            ocupado = false;
            puerto.postMessage({ pos, datos: btoa(s) });
          } catch { cerrar("error"); }
          return;
        }
        if (enviado !== archivo.size || m.huella !== huella) return cerrar("error");
        if (m.estado === "detectado" && typeof m.firma === "string" && /^[0-9A-Za-z_:.@+/-]{1,160}$/.test(m.firma)) return cerrar(m.estado, m.firma);
        if (["sinCoincidencia", "prueba", "incompleto"].includes(m.estado)) return cerrar(m.estado);
        cerrar("error");
      }
      try {
        puerto = chrome.runtime.connectNative(HOST);
        puerto.onDisconnect.addListener(() => {
          void chrome.runtime.lastError;
          cerrar(enviado ? "error" : "noDisponible");
        });
        puerto.onMessage.addListener(recibir);
        puerto.postMessage({ version: 1, tam: archivo.size, huella });
      } catch { cerrar("noDisponible"); }
    });
  }

  // La petición se ejecuta en el gesto del usuario. Si el permiso ya existe,
  // el navegador lo conserva sin volver a mostrar el aviso.
  async function autorizar(signal) {
    if (signal?.aborted) return "cancelado";
    try {
      const ok = await chrome.permissions.request(PERMISO);
      return signal?.aborted ? "cancelado" : ok ? null : "denegado";
    } catch { return "noDisponible"; }
  }

  async function escanear(archivo, huella, signal) {
    if (!archivo.size || archivo.size > A.LIMITE || !/^[a-f0-9]{64}$/.test(huella || "")) return { estado: "incompleto" };
    const estado = await autorizar(signal);
    if (estado) return { estado };
    return consultar(archivo, huella, signal);
  }

  function leerEstado(m) {
    if (!m || typeof m !== "object" || Array.isArray(m) || m.version !== 2
      || !["vigente", "actualizar", "ausente", "ocupado", "error", "agotado", "falloActualizacion"].includes(m.estado)
      || Object.keys(m).some(k => !["version", "estado", "motor", "firmas", "fecha"].includes(k))
      || (m.motor !== undefined && (typeof m.motor !== "string" || !/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(m.motor)))
      || (m.firmas !== undefined && (!Number.isSafeInteger(m.firmas) || m.firmas < 1 || m.firmas > 0xffffffff))
      || (m.fecha !== undefined && (!Number.isSafeInteger(m.fecha) || m.fecha < 1 || m.fecha > 253402300799))) {
      return { estado: "error" };
    }
    const r = { estado: m.estado, motor: m.motor, firmas: m.firmas, fecha: m.fecha };
    if (r.estado === "vigente") {
      if (!r.fecha || !r.motor || !r.firmas) return { estado: "error" };
      const edad = Date.now() / 1000 - r.fecha;
      if (edad > 7 * 86400 || edad < -3600) r.estado = "actualizar";
    }
    return r;
  }

  // Puerto independiente del análisis. Estas acciones no aceptan archivos,
  // rutas, direcciones de descarga ni parámetros adicionales.
  async function gestionar(accion, signal) {
    if (accion !== "estado" && accion !== "actualizar") return { estado: "error" };
    const estado = await autorizar(signal);
    if (estado) return { estado };
    return new Promise(resolve => {
      let puerto, fin = false;
      const cancelar = () => cerrar({ estado: "cancelado" });
      const reloj = setTimeout(() => cerrar({ estado: "agotado" }), accion === "actualizar" ? 610000 : 20000);
      function cerrar(resultado) {
        if (fin) return;
        fin = true;
        clearTimeout(reloj);
        signal?.removeEventListener("abort", cancelar);
        try { puerto?.disconnect(); } catch { /* ya cerrado */ }
        resolve(resultado);
      }
      if (signal?.aborted) return cancelar();
      signal?.addEventListener("abort", cancelar, { once: true });
      try {
        puerto = chrome.runtime.connectNative(HOST);
        puerto.onDisconnect.addListener(() => {
          void chrome.runtime.lastError;
          cerrar({ estado: "noDisponible" });
        });
        puerto.onMessage.addListener(m => cerrar(leerEstado(m)));
        puerto.postMessage({ version: 2, accion });
      } catch { cerrar({ estado: "noDisponible" }); }
    });
  }
  globalThis.CentinelaAntivirus = Object.freeze({ revisar, combinar, escanear, gestionar });
})();
