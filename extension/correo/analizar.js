// Centinela — revisor de archivos. Lee en esta pestaña el archivo que sueltes,
// lo pasa por archivo.js y enseña qué es por dentro. El archivo no sale de tu
// equipo. La política impide conexiones web y solo un clic explícito puede
// iniciar la comunicación con el conector local. Nunca se ejecuta lo leído.
(() => {
  "use strict";
  const T = globalThis.CentinelaTema, P = globalThis.CentinelaDibujos, A = globalThis.CentinelaArchivo, C = globalThis.CentinelaCorreo;
  const h = T.h, $ = (id) => document.getElementById(id);
  const zona = $("zona"), entrada = $("archivo"), estado = $("estado"), resultado = $("resultado");
  let L = T.L;
  const AV = globalThis.CentinelaAntivirus, F = globalThis.CentinelaFirmas;
  let ultimo = null;
  let operacion;
  // ClamAV solo viene en los paquetes para Mac y Linux. En otro sistema no se
  // ofrece: la revisión y las firmas de Centinela funcionan igual.
  const CON_MOTOR = /^(mac|linux)/i.test(navigator.userAgentData?.platform || navigator.platform);
  const REPOSO = CON_MOTOR ? "inicio" : "sinMotor";
  let gestion = null, motor = { estado: REPOSO };
  let turno = 0;
  let aviso = null;    // qué dice el centinela: null (espera), "leyendo", "listo" o "error"
  let encima = false;  // hay un archivo en el aire, a punto de soltarse
  let festejo = 0;

  // En la cabecera, el farol de la marca. En la mesa de luz, el centinela: su
  // lente y su manómetro dan el veredicto, y su gesto acompaña lo que dice.
  const guardia = P.centinela({ nivel: "guardia" });
  guardia.classList.add("vivo");
  $("farol").replaceWith(P.farol({ nivel: "guardia" }));
  $("guardia").replaceWith(guardia);
  const GESTOS = { "peligroso": "alto", "sospechoso": "alto", "precaucion": "atento" };
  function gesto() {
    const hay = aviso === "listo" && ultimo;
    P.encender(guardia, hay ? ultimo.r.nivel : "guardia");
    P.posar(guardia, encima || aviso === "leyendo" ? "atento" : aviso === "error" ? "pena" : hay ? GESTOS[ultimo.r.nivel] || (festejo ? "celebra" : "guardia") : "guardia");
  }

  // ------------------------------------------------------------- piezas
  const mayuscula = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  function tamano(n) {
    const num = (v) => new Intl.NumberFormat(L.region, { maximumFractionDigits: 1 }).format(v);
    const bytes = L.t("archivo.bytes", { n: new Intl.NumberFormat(L.region).format(n) });
    if (n < 1024) return bytes;
    return n < 1048576 ? `${num(n / 1024)}\u00a0KB (${bytes})` : `${num(n / 1048576)}\u00a0MB (${bytes})`;
  }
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
  const trasluz = (dice, es, x) => h("div", { class: "trasluz", translate: "no" },
    h("div", { class: "renglon dice" }, h("span", { class: "et", text: L.par.dice }), valor(dice, x)),
    h("div", { class: "renglon es" }, h("span", { class: "et", text: L.par.es }), valor(es, x, dice)));
  // La huella en grupos de ocho, que se comparan mejor a ojo. Entre grupo y
  // grupo no hay espacios: al copiarla a mano sale entera.
  const grupos = (hex) => (hex.match(/.{1,8}/g) || []).flatMap((g, i) => (i ? [h("wbr"), h("span", { text: g })] : [h("span", { text: g })]));
  const octagono = (sev) => h("span", { class: `oct s-${sev || "info"}${sev ? "" : " limpio"}`, "aria-hidden": "true" });

  function motivo(x) {
    const t = L.motivo(x);
    // El motivo de un enlace peligroso trae dentro el del propio enlace.
    const par = x.datos && x.datos.dice && x.datos.es ? x : x.datos && x.datos.hallazgo && x.datos.hallazgo.datos && x.datos.hallazgo.datos.dice ? x.datos.hallazgo : null;
    return h("li", { class: "s-" + x.sev },
      octagono(x.sev),
      h("div", null,
        h("p", null, h("strong", { text: t.titulo }), " ", h("span", { class: "sev", text: L.sev(x.sev) })),
        h("p", { class: "detalle", text: t.detalle }),
        par ? trasluz(par.datos.dice, par.datos.es, par) : null));
  }

  // Lo que dice el centinela se escribe desde su clave, para que cambie de
  // idioma con el resto de la página.
  function decir(clave) {
    aviso = clave;
    const texto = encima ? L.t("archivo.suelta") : !clave ? L.t("archivo.espera")
      : clave === "listo" && ultimo ? L.t("archivo.listo", { nivel: L.nivel(ultimo.r.nivel) }) : L.t("archivo." + clave);
    if (estado.textContent !== texto) estado.textContent = texto;
    gesto();
  }

  function pintar(nuevo) {
    $("modulo").textContent = L.nombre;
    $("base-av").textContent = F ? L.t("av.base", { n: F.total.toLocaleString(L.region),
      fecha: new Date(F.fecha).toLocaleDateString(L.region, { dateStyle: "medium", timeZone: "UTC" }) }) : L.t("av.error");
    pintarMotor();
    $("elegir").textContent = L.t(ultimo ? "archivo.otro" : "archivo.elegir");
    zona.classList.toggle("compacta", !!ultimo);
    pintarEjemplos();
    decir(aviso);
    if (!ultimo) { resultado.replaceChildren(); return; }
    const { r, av, clam } = ultimo, huella = av.huella;

    const esperando = clam.estado === "leyendo" && r.nivel === "sin-alertas";
    const cuerpo = h("div", { class: "cuerpo" },
      h("div", { class: "veredicto" },
        h("h2", { class: "sello", text: esperando ? "ClamAV" : L.nivel(r.nivel) }),
        h("p", { class: "frase", text: esperando ? L.t("av.clam.leyendo") : L.fraseArchivo(r.nivel) })),
      trasluz(r.nombre || "?", mayuscula(L.real(r.real))),
      h("section", { class: "av-informe" },
        h("h3", { text: L.t("av.titulo") }),
        h("p", { class: av.estado === "detectado" ? "alerta" : "", id: "firmas-estado", text: L.t("av." + av.estado) }),
        av.miembro ? h("bdi", { class: "maquina", translate: "no", text: av.miembro }) : null,
        av.revisados ? h("p", { class: "menor", text: L.t(av.revisados === 1 ? "av.uno" : "av.dentro", { n: av.revisados }) }) : null,
        av.incompleto && av.estado !== "error" ? h("p", { text: L.t("av.incompleto") }) : null,
        CON_MOTOR && h("div", { class: "clam" },
          h("p", { id: "clam-estado", class: clam.estado === "detectado" ? "alerta" : "", text: textoAnalisis(clam) }),
          !["omitido", "detectado", "prueba", "sinCoincidencia"].includes(clam.estado)
            ? h("button", { id: "clam", type: "button", class: "boton", disabled: !!gestion,
              text: L.t(clam.estado === "leyendo" ? "av.cancelar" : "av.boton"), onclick: conClam }) : null),
        ["actualizar", "noDisponible", "error"].includes(clam.estado)
          ? h("button", { type: "button", class: "enlace", text: L.t("av.gestion.ir"), onclick: irAlMotor }) : null),
      h("dl", { class: "datos" },
        h("dt", { text: L.t("archivo.tam") }), h("dd", { text: tamano(r.tam) }),
        h("dt", { text: L.t("archivo.huella") }),
        h("dd", null, huella
          ? h("div", { class: "huella" }, h("code", { translate: "no" }, ...grupos(huella)),
              h("button", { type: "button", class: "enlace bajo", text: L.t("archivo.copiar"), onclick: (e) => copiar(huella, e.currentTarget) }))
          : h("span", { class: "suave", text: L.t("archivo.huellaNo") }),
          huella ? h("p", { class: "menor suave", text: L.t("archivo.huellaD") }) : null)));

    if (r.hallazgos.length) {
      cuerpo.append(h("section", null, h("h3", { text: L.t("archivo.motivos") }), h("ul", { class: "motivos" }, ...r.hallazgos.map(motivo))));
    }
    if (r.entradas.length) {
      const visibles = r.entradas.slice(0, 40);
      const resto = Math.max(r.totalEntradas, r.entradas.length) - visibles.length;
      cuerpo.append(h("section", null, h("h3", { text: L.t("archivo.dentro") }),
        // La gravedad de lo que va dentro se dice también con palabras, no solo con el color.
        h("ul", { class: "lista-llana" }, ...visibles.map((e) => h("li", { class: e.sev ? "s-" + e.sev : null },
          octagono(e.sev),
          h("span", null, h("span", { class: "maquina", translate: "no", text: e.nombre }), e.sev ? h("span", { class: "sev", text: L.sev(e.sev) }) : null),
          h("span", { class: "tam", text: (e.cifrado ? L.t("archivo.cifrado") + " · " : "") + tamano(e.tam).split(" (")[0] })))),
        resto > 0 ? h("p", { class: "menor suave", text: L.t("archivo.masEntradas", { n: resto }) }) : null));
    }
    if (r.enlaces.length) {
      // Las direcciones se enseñan como texto: aquí no hay nada en lo que hacer clic.
      cuerpo.append(h("section", null, h("h3", { text: L.t("archivo.enlaces") }),
        h("ul", { class: "lista-llana" }, ...r.enlaces.slice(0, 30).map((e) => h("li", null,
          octagono(e.sev), h("span", { class: "maquina", translate: "no", text: Array.from(e.href).slice(0, 160).join("") }), h("span"),
          e.hallazgos && e.hallazgos[0] ? h("span", { class: "nota", text: L.motivo(e.hallazgos[0]).titulo }) : null)))));
    }
    if (r.texto) {
      cuerpo.append(h("details", { class: "texto" },
        h("summary", { text: L.t("archivo.verTexto") }),
        h("p", { class: "menor suave", text: L.t("archivo.textoNota") }),
        h("pre", { tabindex: "0", translate: "no", text: r.texto })));
    }
    const hoja = h("article", { class: `hoja ficha-archivo n-${r.nivel}${nuevo ? " revela" : ""}`, tabindex: "-1", "aria-label": `${L.nivel(r.nivel)}. ${L.fraseArchivo(r.nivel)}` },
      h("div", { class: "franja", "aria-hidden": "true" }), cuerpo);
    if (esperando) {
      hoja.classList.replace("n-sin-alertas", "n-precaucion");
      hoja.setAttribute("aria-label", L.t("av.clam.leyendo"));
    }
    resultado.replaceChildren(hoja);
    if (nuevo) {
      // Si no hay nada que avisar, lo celebra un momento y vuelve a su guardia.
      clearTimeout(festejo);
      festejo = r.nivel === "sin-alertas" ? setTimeout(() => { festejo = 0; gesto(); }, 2400) : 0;
      decir("listo");
      hoja.focus({ preventScroll: true });
      hoja.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    }
  }

  async function copiar(texto, boton) {
    try {
      await navigator.clipboard.writeText(texto);
      boton.textContent = L.t("archivo.copiada");
      T.avisar(L.t("archivo.copiada"));
      setTimeout(() => { if (boton.isConnected) boton.textContent = L.t("archivo.copiar"); }, 2400);
    } catch {
      // Sin permiso para el portapapeles: se deja seleccionada para copiarla a mano.
      const rango = document.createRange();
      rango.selectNodeContents(boton.previousElementSibling);
      getSelection().removeAllRanges();
      getSelection().addRange(rango);
    }
  }

  // Consultar la base local y actualizarla son acciones distintas. Ninguna
  // usa el archivo seleccionado ni vuelve a analizarlo en segundo plano.
  const verMotor = $("ver-motor"), actualizarMotor = $("actualizar-motor"), cancelarMotor = $("cancelar-motor");
  function textoAnalisis(clam) {
    const reintentar = motor.estado === "vigente" && ["noDisponible", "actualizar", "denegado"].includes(clam.estado);
    return L.t("av.clam." + (reintentar ? "reintentar" : clam.estado));
  }
  function irAlMotor() {
    const destino = gestion ? cancelarMotor : verMotor;
    destino.focus({ preventScroll: true });
    destino.closest(".motor").scrollIntoView({ block: "center" });
  }
  function pintarMotor() {
    const { estado, motor: version, firmas, fecha } = motor;
    const tono = estado === "vigente" ? "ok" : estado === REPOSO ? "inactivo"
      : gestion || ["actualizar", "ausente", "ocupado", "cancelado"].includes(estado) ? "aviso" : "fallo";
    verMotor.closest(".motor").dataset.tono = tono;
    const texto = L.t("av.gestion." + estado);
    if ($("motor-estado").textContent !== texto) $("motor-estado").textContent = texto;
    const datos = [];
    if (version) datos.push("ClamAV " + version);
    if (firmas) datos.push(L.t("av.gestion.base", { n: firmas }));
    if (fecha) datos.push(new Intl.DateTimeFormat(L.region, { dateStyle: "medium", timeStyle: "short" }).format(fecha * 1000));
    const meta = $("motor-datos");
    if (meta.textContent !== datos.join(" · ")) meta.textContent = datos.join(" · ");
    meta.hidden = !datos.length;
    $("motor-progreso").hidden = cancelarMotor.hidden = !gestion;
    verMotor.disabled = actualizarMotor.disabled = !!gestion || ultimo?.clam.estado === "leyendo";
    if ($("clam")) $("clam").disabled = !!gestion;
    if (ultimo && $("clam-estado")) $("clam-estado").textContent = textoAnalisis(ultimo.clam);
  }
  async function gestionar(accion, boton) {
    if (gestion || ultimo?.clam.estado === "leyendo") return;
    const devolverFoco = boton === document.activeElement;
    const solicitud = gestion = new AbortController();
    const respuesta = AV.gestionar(accion, solicitud.signal);
    motor = { estado: accion === "estado" ? "consultando" : "descargando" };
    pintarMotor();
    if (devolverFoco) cancelarMotor.focus({ preventScroll: true });
    const r = await respuesta;
    if (gestion !== solicitud) return;
    const alFinal = cancelarMotor === document.activeElement;
    gestion = null;
    motor = r;
    pintarMotor();
    if (alFinal) boton.focus({ preventScroll: true });
    verPermiso();
  }
  verMotor.addEventListener("click", () => gestionar("estado", verMotor));
  actualizarMotor.addEventListener("click", () => gestionar("actualizar", actualizarMotor));
  cancelarMotor.addEventListener("click", () => gestion?.abort());

  for (const x of [$("motor-red"), $("ayuda-motor"), verMotor.parentElement]) x.hidden = !CON_MOTOR;

  const permiso = { permissions: ["nativeMessaging"] };
  async function verPermiso() {
    try { $("revocar").hidden = !(await chrome.permissions.contains(permiso)); }
    catch { $("revocar").hidden = true; }
  }
  function cerrarMotor() {
    if (ultimo?.clam.estado === "leyendo") operacion.abort();
    gestion?.abort();
    gestion = null;
    motor = { estado: REPOSO };
    pintarMotor();
  }
  $("revocar").addEventListener("click", async () => {
    cerrarMotor();
    try {
      const ok = await chrome.permissions.remove(permiso);
      T.avisar(L.t(ok ? "av.retirado" : "av.falloPermiso"));
    } catch { T.avisar(L.t("av.falloPermiso")); }
    verPermiso();
  });
  globalThis.chrome?.permissions?.onRemoved?.addListener(cambio => {
    if (cambio.permissions?.includes("nativeMessaging")) cerrarMotor();
    verPermiso();
  });
  verPermiso();

  async function conClam() {
    const actual = ultimo;
    if (!actual || gestion) return;
    if (actual.clam.estado === "leyendo") { operacion.abort(); return; }
    operacion = new AbortController();
    const promesa = AV.escanear(actual.archivo, actual.av.huella, operacion.signal);
    actual.clam = { estado: "leyendo" };
    clearTimeout(festejo);
    festejo = 0;
    pintar(false);
    $("clam").focus({ preventScroll: true });
    decir("leyendo");
    const respuesta = await promesa;
    verPermiso();
    if (ultimo !== actual) return;
    actual.clam = respuesta;
    if (["actualizar", "noDisponible", "denegado"].includes(respuesta.estado)) {
      motor = { estado: respuesta.estado };
    }
    actual.r = AV.combinar(actual.base, actual.av, respuesta);
    pintar(true);
    T.avisar(L.t("av.clam." + respuesta.estado));
  }

  // ------------------------------------------------------------- lectura
  async function revisar(archivo) {
    const mio = ++turno;
    operacion?.abort();
    operacion = new AbortController();
    const signal = operacion.signal;
    ultimo = null;
    resultado.replaceChildren();
    pintarMotor();
    decir("leyendo");
    try {
      // Hasta 64 MB se lee entero; de los más grandes, solo el principio.
      const entero = archivo.size <= A.LIMITE;
      const bufer = await (entero ? archivo : archivo.slice(0, A.CABEZA)).arrayBuffer();
      if (mio !== turno) return;
      const b = new Uint8Array(bufer);
      const base = await A.analizarArchivo(b, archivo.name, { tam: archivo.size });
      if (mio !== turno) return;
      const av = await AV.revisar(b, base, signal);
      if (mio !== turno) return;
      const clam = { estado: av.huella && archivo.size ? "pendiente" : "omitido" };
      ultimo = { base, archivo, av, clam, r: AV.combinar(base, av, clam) };
      pintar(true);
    } catch (err) {
      if (mio !== turno) return;
      ultimo = null;
      aviso = "error";
      pintar(false);
    }
  }

  // ------------------------------------------------------------ ejemplos
  // Tres archivos de mentira para probar el revisor sin tener uno a mano. Se
  // fabrican aquí, en memoria: no son programas de verdad, no se guardan y
  // pasan por la misma lectura que un archivo soltado.
  const letras = (t) => Uint8Array.from(t, (c) => c.charCodeAt(0) & 0xff);
  const TABLA_CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = TABLA_CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  // Un ZIP con un solo archivo guardado sin comprimir.
  function zipSencillo(nombre, contenido) {
    const n = letras(nombre), d = new TextEncoder().encode(contenido), suma = crc32(d);
    const total = 30 + n.length + d.length + 46 + n.length + 22;
    const b = new Uint8Array(total), v = new DataView(b.buffer);
    v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint32(14, suma, true); v.setUint32(18, d.length, true); v.setUint32(22, d.length, true); v.setUint16(26, n.length, true);
    b.set(n, 30); b.set(d, 30 + n.length);
    const c = 30 + n.length + d.length;
    v.setUint32(c, 0x02014b50, true); v.setUint16(c + 4, 20, true); v.setUint16(c + 6, 20, true); v.setUint32(c + 16, suma, true); v.setUint32(c + 20, d.length, true); v.setUint32(c + 24, d.length, true); v.setUint16(c + 28, n.length, true);
    b.set(n, c + 46);
    const f = c + 46 + n.length;
    v.setUint32(f, 0x06054b50, true); v.setUint16(f + 8, 1, true); v.setUint16(f + 10, 1, true); v.setUint32(f + 12, 46 + n.length, true); v.setUint32(f + 16, c, true);
    return b;
  }
  const EJEMPLOS = [
    { clave: "ej1", nombre: { es: "Comprobante.pdf.exe", en: "Receipt.pdf.exe" }, hacer() {
      // Solo la cabecera que identifica a un programa de Windows; lo demás son ceros.
      const b = new Uint8Array(1024);
      b.set(letras("MZ"), 0); b[0x3c] = 0x80; b.set(letras("PE\0\0"), 0x80); b[0x84] = 0x4c; b[0x85] = 0x01;
      return b;
    } },
    { clave: "ej2", nombre: { es: "Factura.html", en: "Invoice.html" }, hacer(idioma) {
      // El formulario apunta a una dirección reservada para ejemplos: no existe en Internet.
      const destino = "http:" + "//203.0.113.9/guardar";
      const [titulo, entrar] = idioma === "es" ? ["Inicia sesión para ver tu factura", "Entrar"] : ["Sign in to view your invoice", "Sign in"];
      return new TextEncoder().encode(`<!doctype html>\n<html>\n<body>\n<h1>${titulo}</h1>\n<form action="${destino}" method="post">\n  <input name="usuario">\n  <input type="password" name="clave">\n  <button>${entrar}</button>\n</form>\n</body>\n</html>\n`);
    } },
    { clave: "ej3", nombre: { es: "partituras.zip", en: "scores.zip" }, hacer(idioma) {
      return idioma === "es" ? zipSencillo("notas/ensayo.txt", "Ensayo el jueves a las siete.\n") : zipSencillo("notes/rehearsal.txt", "Rehearsal on Thursday at seven.\n");
    } },
  ];
  function pintarEjemplos() {
    $("ejemplos").replaceChildren(...EJEMPLOS.map((e) => h("button", { type: "button", class: "ejemplo hoja", onclick: () => revisar(new File([e.hacer(L.idioma)], e.nombre[L.idioma] || e.nombre.es)) },
      h("span", { class: "maquina", translate: "no", text: e.nombre[L.idioma] || e.nombre.es }),
      h("span", { class: "menor suave", text: L.t("archivo." + e.clave) }))));
  }

  entrada.addEventListener("change", () => {
    const f = entrada.files && entrada.files[0];
    if (f) revisar(f);
    entrada.value = "";
  });
  // Soltar en cualquier punto de la página vale. Y, sobre todo, se impide que
  // el navegador abra el archivo en la pestaña al soltarlo.
  const traeArchivos = (e) => !!e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files");
  // Con un archivo en el aire, la mesa se enciende y el centinela se asoma.
  function asomar(si) {
    if (encima === si) return;
    encima = si;
    zona.classList.toggle("encima", si);
    decir(aviso);
  }
  for (const tipo of ["dragenter", "dragover"]) {
    document.addEventListener(tipo, (e) => {
      e.preventDefault();
      if (traeArchivos(e)) { e.dataTransfer.dropEffect = "copy"; asomar(true); }
    });
  }
  document.addEventListener("dragleave", (e) => { if (!e.relatedTarget) asomar(false); });
  document.addEventListener("drop", (e) => {
    e.preventDefault();
    asomar(false);
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) revisar(f);
  });

  $("ajustes").addEventListener("click", () => T.abrirAjustes());
  T.ponerFondo();
  T.iniciar((l) => { L = l; pintar(false); });
})();
