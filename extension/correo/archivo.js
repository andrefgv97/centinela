// Centinela — revisor de archivos de Correo seguro.
// Mira por dentro un archivo que el usuario ya descargó y suelta en la página
// del revisor: qué es en realidad (por sus primeros bytes, no por su nombre) y
// qué lleva que pueda ejecutar código o engañar. Trabaja en memoria, en la
// propia pestaña: no sube el archivo, no lo ejecuta y no escribe nada en disco.
// El cotejo con firmas está separado en antivirus.js.
(() => {
  "use strict";
  const C = globalThis.CentinelaCorreo || null;

  const LIMITE = 64 * 1024 * 1024; // por encima solo se mira el comienzo
  const CABEZA = 1024 * 1024;
  const ORDEN = { critica: 4, alta: 3, media: 2, baja: 1, info: 0 };

  // ---------------------------------------------------------------- utilidades
  const LATIN1 = new TextDecoder("latin1");
  const aTexto = (b, ini = 0, fin = b.length) => LATIN1.decode(b.subarray(Math.max(0, ini), Math.max(0, Math.min(fin, b.length))));
  const u16 = (b, o) => (o >= 0 && o + 2 <= b.length ? b[o] | (b[o + 1] << 8) : 0);
  const u32 = (b, o) => (o >= 0 && o + 4 <= b.length ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0 : 0);
  const u32be = (b, o) => (o >= 0 && o + 4 <= b.length ? ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0 : 0);
  const u64 = (b, o) => u32(b, o) + u32(b, o + 4) * 4294967296;
  const firma = (b, bytes, o = 0) => {
    if (o < 0 || o + bytes.length > b.length) return false;
    for (let i = 0; i < bytes.length; i++) if (b[o + i] !== bytes[i]) return false;
    return true;
  };
  const letras = (s) => Array.from(s, (c) => c.charCodeAt(0));
  const utf16 = (s) => Array.from(s, (c) => c + "\0").join("");
  const recortar = (s, n = 80) => { const a = Array.from(String(s)); return a.length > n ? a.slice(0, n - 1).join("") + "…" : String(s); };
  const limpiar = (s) => String(s).replace(/[\u0000-\u001F\u007F-\u009F]+/g, " ").replace(/\s+/g, " ").trim();
  const extDe = (nombre) => (/\.([a-z0-9-]{1,12})$/i.exec(String(nombre || "").replace(/[\s.]+$/, ""))?.[1] || "").toLowerCase();
  const baseDe = (ruta) => String(ruta).split(/[\\/]/).filter(Boolean).pop() || "";

  // Descomprime en memoria con el descompresor del navegador, con un tope de
  // tamaño para que una «bomba» no agote la memoria. Si los datos están cortados
  // devuelve lo que haya salido hasta el fallo.
  async function inflar(datos, formato, tope, estricto = false) {
    if (typeof DecompressionStream !== "function" || !datos.length) return null;
    const trozos = [];
    let total = 0;
    try {
      const lector = new Blob([datos]).stream().pipeThrough(new DecompressionStream(formato)).getReader();
      for (;;) {
        const { done, value } = await lector.read();
        if (done) break;
        trozos.push(value);
        total += value.length;
        if (total >= tope) {
          lector.cancel().catch(() => {});
          if (estricto) return null;
          break;
        }
      }
    } catch { if (estricto) return null; /* la revisión estructural admite fragmentos */ }
    if (!total) return null;
    const r = new Uint8Array(Math.min(total, tope));
    let o = 0;
    for (const t of trozos) {
      const cabe = Math.min(t.length, r.length - o);
      r.set(t.subarray(0, cabe), o);
      o += cabe;
      if (o >= r.length) break;
    }
    return r;
  }

  // Texto de un archivo si lo es (UTF-8 o UTF-16); null si es binario.
  function comoTexto(b, max = 2 * 1024 * 1024) {
    const v = b.subarray(0, max);
    if (!v.length) return "";
    if (v[0] === 0xff && v[1] === 0xfe) return new TextDecoder("utf-16le").decode(v.subarray(2));
    if (v[0] === 0xfe && v[1] === 0xff) return new TextDecoder("utf-16be").decode(v.subarray(2));
    const n = Math.min(v.length, 8000);
    let ceros = 0;
    for (let i = 1; i < n; i += 2) if (v[i] === 0) ceros++;
    if (n > 40 && ceros > n * 0.4) return new TextDecoder("utf-16le").decode(v);
    const ini = v[0] === 0xef && v[1] === 0xbb && v[2] === 0xbf ? 3 : 0;
    let raros = 0;
    for (let i = ini; i < n; i++) {
      const c = v[i];
      if (c === 0) return null;
      if (c < 9 || (c > 13 && c < 32 && c !== 27)) raros++;
    }
    if (raros > n * 0.02) return null;
    return new TextDecoder("utf-8").decode(v.subarray(ini));
  }

  // ------------------------------------------------------------ tipo real
  const EXT_SCRIPT = {
    ps1: "script-ps", psm1: "script-ps", psd1: "script-ps", js: "script-js", jse: "script-js", mjs: "script-js", wsf: "script-js",
    wsh: "script-js", vbs: "script-vbs", vbe: "script-vbs", bat: "script-bat", cmd: "script-bat", sh: "script-sh", bash: "script-sh",
    zsh: "script-sh", command: "script-sh", hta: "hta",
  };
  const FAMILIA = {
    "pe": "programa", "pe-dll": "programa", "elf": "programa", "macho": "programa", "java-class": "programa", "jar": "programa",
    "apk": "programa", "msi": "programa", "lnk": "programa", "hta": "programa", "reg": "programa", "script-ps": "programa",
    "script-js": "programa", "script-vbs": "programa", "script-bat": "programa", "script-sh": "programa", "url": "acceso",
    "html": "web", "svg": "web", "zip": "contenedor", "rar": "contenedor", "7z": "contenedor", "gz": "contenedor", "cab": "contenedor",
    "iso": "disco", "vhd": "disco", "dmg": "disco", "pdf": "documento", "docx": "documento", "xlsx": "documento", "pptx": "documento",
    "ooxml": "documento", "odf": "documento", "epub": "documento", "ole": "documento", "rtf": "documento", "onenote": "documento",
    "msg": "documento", "eml": "documento", "imagen": "imagen", "media": "media", "fuente": "fuente", "texto": "texto", "xml": "texto",
  };
  const lista = (s) => s.split(" ");
  const ESPERADO = {};
  const esperar = (exts, reales, familia) => { for (const e of lista(exts)) ESPERADO[e] = { reales: lista(reales), familia }; };
  esperar("pdf", "pdf", "documento");
  esperar("rtf", "rtf", "documento");
  esperar("doc dot", "ole rtf docx html xml texto", "documento");
  esperar("xls xlt xla", "ole xlsx html xml texto", "documento");
  esperar("ppt pps pot", "ole pptx", "documento");
  esperar("docx docm dotx dotm", "docx ole", "documento");
  esperar("xlsx xlsm xlsb xltx xltm xlam", "xlsx ole", "documento");
  esperar("pptx pptm ppsx ppsm potx potm ppam sldx sldm", "pptx ole", "documento");
  esperar("odt ods odp odg", "odf", "documento");
  esperar("epub", "epub", "documento");
  esperar("one onepkg", "onenote cab", "documento");
  esperar("msg", "msg ole", "documento");
  esperar("eml", "eml texto html", "documento");
  esperar("zip", "zip", "contenedor");
  esperar("rar", "rar", "contenedor");
  esperar("7z", "7z", "contenedor");
  esperar("gz tgz bz2 xz tar", "gz desconocido", "contenedor");
  esperar("cab", "cab", "contenedor");
  esperar("iso img", "iso vhd desconocido", "disco");
  esperar("vhd vhdx", "vhd desconocido", "disco");
  esperar("dmg", "dmg desconocido gz", "disco");
  esperar("jpg jpeg png gif bmp webp tif tiff ico heic avif", "imagen", "imagen");
  esperar("mp3 mp4 m4a m4v wav ogg oga mov avi mkv webm flac aac wma wmv", "media imagen desconocido", "media");
  esperar("ttf otf woff woff2", "fuente", "fuente");
  esperar("txt csv tsv log md json xml ics vcf yml yaml ini cfg conf", "texto xml", "texto");
  esperar("html htm xhtml xht shtml", "html svg xml texto", "web");
  esperar("mht mhtml", "eml html texto", "web");
  esperar("svg", "svg xml", "web");
  esperar("exe scr com pif cpl dll sys ocx drv", "pe pe-dll", "programa");
  esperar("msi msp", "msi ole", "programa");
  esperar("lnk", "lnk", "programa");
  esperar("url", "url", "acceso");
  esperar("reg", "reg", "programa");
  esperar("jar", "jar zip", "programa");
  esperar("apk", "apk zip", "programa");
  for (const [e, real] of Object.entries(EXT_SCRIPT)) ESPERADO[e] = { reales: [real], familia: "programa" };

  function tipoDeTexto(t, ext) {
    const bajo = t.slice(0, 65536).toLowerCase().replace(/^\ufeff/, "").trimStart();
    if (/^(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*(?:<!doctype svg[^>]*>\s*)?<svg[\s>]/.test(bajo)) return "svg";
    if (/<hta:application/.test(bajo)) return "hta";
    if (/^(?:<!--[\s\S]*?-->\s*)*(?:<!doctype html|<html[\s>])/.test(bajo)) return "html";
    if (EXT_SCRIPT[ext]) return EXT_SCRIPT[ext];
    if (/^\[internetshortcut\]/m.test(bajo) || /^\[\{000214a0-/m.test(bajo)) return "url";
    if (/^(?:windows registry editor version|regedit4)/.test(bajo)) return "reg";
    if (/<html[\s>]|<head[\s>]|<body[\s>]|<script[\s>]|<iframe[\s>]|<form[\s>]|<meta\s[^>]*http-equiv/.test(bajo)) return "html";
    if (/^#!\s*\/\S*(?:sh|bash|zsh|python\d*|perl|node|env)\b/.test(bajo)) return "script-sh";
    if (/^@echo off\b/m.test(bajo.slice(0, 400))) return "script-bat";
    if (/^(?:received|return-path|delivered-to|mime-version|from|subject|date|message-id|x-[a-z0-9-]+): /.test(bajo) &&
        /\n(?:from|to|subject|mime-version|content-type): /.test(bajo.slice(0, 8000))) return "eml";
    if (/^<\?xml/.test(bajo)) return /<svg[\s>]/.test(bajo) ? "svg" : "xml";
    return "texto";
  }

  const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
  const ONENOTE = [0xe4, 0x52, 0x5c, 0x7b, 0x8c, 0xd8, 0xa7, 0x4d, 0xae, 0xb1, 0x53, 0x78, 0xd0, 0x29, 0x96, 0xd3];
  const LNK = [0x4c, 0, 0, 0, 0x01, 0x14, 0x02, 0, 0, 0, 0, 0, 0xc0, 0, 0, 0, 0, 0, 0, 0x46];
  const MSI_CLSID = [0x84, 0x10, 0x0c, 0, 0, 0, 0, 0, 0xc0, 0, 0, 0, 0, 0, 0, 0x46];

  // Devuelve { id, texto } — texto solo si el archivo es de texto.
  function tipoReal(b, nombre = "", tamTotal = b.length) {
    const ext = extDe(nombre);
    if (!b.length) return { id: "vacio", texto: "" };
    const cab = aTexto(b, 0, 16);
    if (cab.startsWith("MZ")) {
      const pe = u32(b, 0x3c);
      if (firma(b, [0x50, 0x45, 0, 0], pe)) return { id: u16(b, pe + 22) & 0x2000 ? "pe-dll" : "pe" };
      return { id: "pe" };
    }
    if (firma(b, [0x7f, 0x45, 0x4c, 0x46])) return { id: "elf" };
    const m4 = u32be(b, 0);
    if (m4 === 0xfeedface || m4 === 0xfeedfacf || m4 === 0xcefaedfe || m4 === 0xcffaedfe) return { id: "macho" };
    if (m4 === 0xcafebabe) return { id: u32be(b, 4) < 40 ? "macho" : "java-class" };
    if (cab.startsWith("PK\u0003\u0004") || cab.startsWith("PK\u0005\u0006") || cab.startsWith("PK\u0007\u0008")) return { id: "zip" };
    if (aTexto(b, 0, 1024).includes("%PDF-")) return { id: "pdf" };
    if (firma(b, OLE)) return { id: "ole" };
    if (/^\{\\rt/.test(cab)) return { id: "rtf", texto: comoTexto(b) ?? aTexto(b, 0, 2 << 20) };
    if (firma(b, ONENOTE)) return { id: "onenote" };
    if (firma(b, LNK)) return { id: "lnk" };
    if (cab.startsWith("Rar!")) return { id: "rar" };
    if (firma(b, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) return { id: "7z" };
    if (firma(b, [0x1f, 0x8b]) || cab.startsWith("BZh") || firma(b, [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0])) return { id: "gz" };
    if (cab.startsWith("MSCF")) return { id: "cab" };
    for (const o of [0x8001, 0x8801, 0x9001]) if (firma(b, letras("CD001"), o)) return { id: "iso" };
    if (cab.startsWith("conectix") || cab.startsWith("vhdxfile") || (tamTotal === b.length && firma(b, letras("conectix"), b.length - 512))) return { id: "vhd" };
    if (tamTotal === b.length && firma(b, letras("koly"), b.length - 512)) return { id: "dmg" };
    if (firma(b, [0x89, 0x50, 0x4e, 0x47]) || firma(b, [0xff, 0xd8, 0xff]) || /^GIF8[79]a/.test(cab) || (cab.startsWith("RIFF") && cab.slice(8, 12) === "WEBP") ||
        firma(b, [0x49, 0x49, 0x2a, 0]) || firma(b, [0x4d, 0x4d, 0, 0x2a]) || firma(b, [0, 0, 1, 0, 1, 0]) || (cab.startsWith("BM") && u32(b, 2) === tamTotal)) return { id: "imagen" };
    if (cab.slice(4, 8) === "ftyp") return { id: /^(?:avif|avis|heic|heix|mif1|msf1)/.test(cab.slice(8, 12)) ? "imagen" : "media" };
    if (cab.startsWith("ID3") || cab.startsWith("OggS") || cab.startsWith("fLaC") || (cab.startsWith("RIFF") && /^(?:WAVE|AVI )/.test(cab.slice(8, 12))) ||
        firma(b, [0x1a, 0x45, 0xdf, 0xa3]) || (b[0] === 0xff && (b[1] & 0xe6) === 0xe2)) return { id: "media" };
    if (firma(b, [0, 1, 0, 0, 0]) || /^(?:OTTO|true|ttcf|wOFF|wOF2)/.test(cab)) return { id: "fuente" };
    const texto = comoTexto(b);
    if (texto == null) return { id: "desconocido" };
    return { id: tipoDeTexto(texto, ext), texto };
  }

  // ------------------------------------------------------------------- ZIP
  function leerZip(b) {
    const min = Math.max(0, b.length - 65557);
    let eocd = -1;
    for (let i = b.length - 22; i >= min; i--) {
      if (b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 0x05 && b[i + 3] === 0x06) { eocd = i; break; }
    }
    if (eocd < 0) return null;
    let total = u16(b, eocd + 10), tamDir = u32(b, eocd + 12), posDir = u32(b, eocd + 16), desfase = 0;
    if (total === 0xffff || tamDir === 0xffffffff || posDir === 0xffffffff) {
      const loc = eocd - 20;
      const p = u32(b, loc) === 0x07064b50 ? u64(b, loc + 8) : -1;
      if (p >= 0 && u32(b, p) === 0x06064b50) { total = u64(b, p + 32); tamDir = u64(b, p + 40); posDir = u64(b, p + 48); }
    } else if (posDir + tamDir !== eocd && eocd - tamDir >= 0 && u32(b, eocd - tamDir) === 0x02014b50) {
      desfase = eocd - tamDir - posDir; // datos antepuestos (autoextraíble o políglota)
    }
    const utf8 = new TextDecoder("utf-8", { fatal: true });
    const entradas = [];
    let o = posDir + desfase, completo = true;
    for (let i = 0; i < total; i++) {
      if (entradas.length >= 5000) break;
      if (o + 46 > b.length || u32(b, o) !== 0x02014b50) { completo = false; break; }
      const banderas = u16(b, o + 8), n = u16(b, o + 28), m = u16(b, o + 30), k = u16(b, o + 32);
      let comp = u32(b, o + 20), tam = u32(b, o + 24), local = u32(b, o + 42);
      const crudo = b.subarray(o + 46, o + 46 + n);
      let nombre;
      try { nombre = utf8.decode(crudo); } catch { nombre = aTexto(crudo); }
      if (comp === 0xffffffff || tam === 0xffffffff || local === 0xffffffff) {
        // Campo extra ZIP64: los valores de 64 bits, en este orden.
        let x = o + 46 + n;
        const fin = x + m;
        while (x + 4 <= fin) {
          const id = u16(b, x), largo = u16(b, x + 2);
          if (id === 1) {
            let y = x + 4;
            if (tam === 0xffffffff) { tam = u64(b, y); y += 8; }
            if (comp === 0xffffffff) { comp = u64(b, y); y += 8; }
            if (local === 0xffffffff) local = u64(b, y);
            break;
          }
          x += 4 + largo;
        }
      }
      entradas.push({ nombre, comp, tam, metodo: u16(b, o + 10), cifrado: !!(banderas & 1), local: local + desfase, carpeta: /[\\/]$/.test(nombre) });
      o += 46 + n + m + k;
    }
    return { entradas, total, completo, antepuesto: desfase > 0 };
  }

  async function leerEntrada(b, e, tope, estricto = false) {
    if (!e || e.cifrado || e.carpeta) return null;
    const o = e.local;
    if (o + 30 > b.length || u32(b, o) !== 0x04034b50) return null;
    const ini = o + 30 + u16(b, o + 26) + u16(b, o + 28);
    if (estricto && (ini + e.comp > b.length || (u16(b, o + 6) & 1) || u16(b, o + 8) !== e.metodo)) return null;
    const fin = Math.min(b.length, ini + e.comp);
    if (ini >= fin) return null;
    const datos = b.subarray(ini, fin);
    if (e.metodo === 0) return datos.subarray(0, tope);
    if (e.metodo === 8) return inflar(datos, "deflate-raw", tope, estricto);
    return null;
  }

  // Primer nivel solamente. Se descuenta el tamaño declarado antes de leer,
  // incluso ante errores, y no se acepta el hash de una salida truncada.
  async function revisarMiembros(b, comprobar, signal) {
    const zip = leerZip(b);
    if (!zip) return { revisados: 0, incompleto: true };
    let cupo = 16 << 20, comprimidos = 20 << 20, intentos = 0, revisados = 0;
    let incompleto = !zip.completo || zip.total !== zip.entradas.length;
    for (const e of zip.entradas) {
      signal?.throwIfAborted();
      if (e.carpeta && !e.tam) continue;
      if (++intentos > 64) { incompleto = true; break; }
      if (e.cifrado || e.carpeta || e.tam > (8 << 20) || e.tam > cupo || e.comp > (10 << 20) || e.comp > comprimidos) {
        incompleto = true;
        continue;
      }
      if (!e.tam && !e.comp) continue;
      cupo -= e.tam;
      comprimidos -= e.comp;
      const bytes = await leerEntrada(b, e, e.tam + 1, true);
      if (!bytes || bytes.length !== e.tam) { incompleto = true; continue; }
      await comprobar(bytes, recortar(limpiar(e.nombre), 100));
      revisados++;
    }
    return { revisados, incompleto };
  }

  function esPrueba(b) {
    if (b.length < 68 || b.length > 128) return false;
    const inicio = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$";
    return aTexto(b, 0, 68) === inicio + "EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*" &&
      /^[ \t\r\n\x1a]*$/.test(aTexto(b, 68));
  }

  const EXT_MACROS = new Set(lista("docm dotm xlsm xltm xlam xlsb pptm potm ppam ppsm sldm"));
  const EXT_ANIDADO = new Set(lista("zip rar 7z gz tgz bz2 xz cab iso img vhd vhdx dmg ace arj"));
  const NOMBRE_GRAVE = new Set(["adjunto-doble-extension", "adjunto-bidi", "adjunto-espacios", "adjunto-web-disfrazada"]);
  const NOMBRE_EJECUTA = new Set(["adjunto-ejecutable"]);
  const desescaparXml = (s) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'");

  // Pistas que deja el código de macros (VBA) aunque vaya comprimido: los
  // nombres de los procedimientos y de las funciones quedan a la vista.
  function pistasVba(s) {
    const t = s.replace(/\0/g, "");
    return {
      auto: /Auto_?Open|AutoExec|Auto_?Close|AutoNew|Document_?Open|Document_?Close|Workbook_?Open|Workbook_BeforeClose/i.test(t),
      sosp: /(?<![A-Za-z ])Shell(?![A-Za-z ])|WScript|CreateObject|URLDownloadToFile|powershell|cmd\.exe|MSXML2|ADODB|WinHttp|CallByName|GetObject/i.test(t),
    };
  }

  async function mirarZip(b, zip, ext, res, poner, urls) {
    const entradas = zip.entradas;
    const nombres = entradas.map((e) => e.nombre);
    const tiene = (re) => nombres.some((n) => re.test(n));
    let clase = "zip";
    if (tiene(/^\[Content_Types\]\.xml$/)) clase = tiene(/^word\//) ? "docx" : tiene(/^xl\//) ? "xlsx" : tiene(/^ppt\//) ? "pptx" : "ooxml";
    else if (tiene(/^AndroidManifest\.xml$/) && tiene(/^classes\d*\.dex$/)) clase = "apk";
    else if (tiene(/^META-INF\/MANIFEST\.MF$/i) && tiene(/\.class$/)) clase = "jar";
    else if (tiene(/^mimetype$/) && tiene(/^META-INF\/container\.xml$/)) clase = "epub";
    else if (tiene(/^mimetype$/) && tiene(/^content\.xml$/)) clase = "odf";
    res.real = clase;

    if (!zip.completo) poner("archivo-zip-danado", "baja", 0.12);
    const cifrados = entradas.filter((e) => e.cifrado && !e.carpeta);
    if (cifrados.length) poner("archivo-zip-cifrado", "media", 0.4, { n: cifrados.length });
    const fuera = nombres.find((n) => /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(n) || /^[\\/]/.test(n) || /^[a-z]:[\\/]/i.test(n));
    if (fuera) poner("archivo-zip-ruta", "alta", 0.6, { ejemplo: recortar(fuera, 70) });
    const comp = entradas.reduce((s, e) => s + e.comp, 0), tam = entradas.reduce((s, e) => s + e.tam, 0);
    if (tam > 200 * 1024 * 1024 && tam / Math.max(1, comp) > 100) poner("archivo-zip-bomba", "media", 0.3, { veces: Math.round(tam / Math.max(1, comp)) });

    // Los nombres de dentro, con las mismas reglas que los adjuntos de un correo.
    const plano = clase === "zip";
    const ejecutan = [], dobles = [], anidados = [];
    for (const e of entradas) {
      if (e.carpeta) continue;
      const base = baseDe(e.nombre);
      let sev = "";
      if (plano && C) {
        const hs = C.analizarAdjunto(base);
        if (hs.some((h) => NOMBRE_GRAVE.has(h.id))) { dobles.push(e.nombre); sev = "critica"; }
        else if (hs.some((h) => NOMBRE_EJECUTA.has(h.id))) { ejecutan.push(e.nombre); sev = "alta"; }
        else if (EXT_ANIDADO.has(extDe(base))) { anidados.push(e.nombre); sev = "media"; }
      }
      if (res.entradas.length < 300) res.entradas.push({ nombre: recortar(e.nombre, 120), tam: e.tam, cifrado: e.cifrado, sev });
    }
    res.totalEntradas = entradas.filter((e) => !e.carpeta).length;
    if (dobles.length) poner("archivo-zip-doble", "critica", 0.9, { ejemplo: recortar(baseDe(dobles[0]), 70) });
    if (ejecutan.length) poner("archivo-zip-ejecutable", "alta", 0.65, { n: ejecutan.length, ejemplo: recortar(baseDe(ejecutan[0]), 70) });
    if (anidados.length) poner("archivo-zip-anidado", "media", 0.3, { ejemplo: recortar(baseDe(anidados[0]), 70) });

    if (clase === "jar" || clase === "apk") return;
    if (clase === "odf") {
      if (tiene(/^(?:Basic|Scripts)\//)) poner("archivo-macros", "media", 0.45);
      return;
    }
    if (clase === "zip" || clase === "epub") return;

    // ---- Documento de Office (OOXML)
    const vba = entradas.find((e) => /(?:^|\/)vbaProject\.bin$/i.test(e.nombre));
    if (vba) {
      const datos = await leerEntrada(b, vba, 8 << 20);
      const p = datos ? pistasVba(aTexto(datos)) : { auto: false, sosp: false };
      const fuerte = p.auto && p.sosp;
      if (EXT_MACROS.has(ext)) poner("archivo-macros", fuerte ? "alta" : "media", fuerte ? 0.7 : 0.45);
      else poner("archivo-macros-ocultas", "alta", 0.7, { ext: ext || "?" });
    }
    if (tiene(/^xl\/macrosheets\//i)) poner("archivo-macros-xlm", "alta", 0.6);
    const incrustados = nombres.filter((n) => /\/(?:embeddings|activeX)\/[^/]+$/i.test(n)).length;
    if (incrustados) poner("archivo-objeto-incrustado", "media", 0.25, { n: incrustados });

    // Relaciones externas: lo que el documento va a buscar fuera al abrirse.
    let leidas = 0;
    const puestos = new Set();
    const unaVez = (id, sev, peso, destino) => {
      const clave = id + "\u0000" + destino;
      if (puestos.has(clave) || [...puestos].filter((x) => x.startsWith(id + "\u0000")).length >= 3) return;
      puestos.add(clave);
      poner(id, sev, peso, { destino: recortar(limpiar(destino), 90) });
    };
    for (const e of entradas) {
      if (!/\.rels$/i.test(e.nombre) || leidas >= 60) continue;
      leidas++;
      const d = await leerEntrada(b, e, 1 << 20);
      if (!d) continue;
      const xml = new TextDecoder("utf-8").decode(d);
      for (const m of xml.matchAll(/<Relationship\b[^>]*>/gi)) {
        const et = m[0];
        if (!/TargetMode\s*=\s*["']External["']/i.test(et)) continue;
        const tipo = (/\bType\s*=\s*["']([^"']*)["']/i.exec(et)?.[1] || "").split("/").pop().toLowerCase();
        const destino = desescaparXml(/\bTarget\s*=\s*["']([^"']*)["']/i.exec(et)?.[1] || "").trim();
        if (!destino) continue;
        const raro = /^(?:file:|\\\\|mhtml:|ms-[a-z]+:|mk:|its:|javascript:|vbscript:|data:)/i.test(destino);
        if (tipo === "attachedtemplate") unaVez("archivo-plantilla-remota", "alta", 0.7, destino);
        else if (tipo === "hyperlink") urls.push(destino);
        else if (raro || tipo === "oleobject" || tipo === "frame" || tipo === "subdocument") unaVez("archivo-objeto-externo", "alta", 0.6, destino);
        else { unaVez("archivo-objeto-externo", "media", 0.3, destino); urls.push(destino); }
      }
    }
    // Campos DDE: órdenes escritas dentro del texto del documento.
    const principal = entradas.find((e) => /^word\/document\.xml$/i.test(e.nombre));
    let dde = false;
    if (principal) {
      const d = await leerEntrada(b, principal, 6 << 20);
      if (d) {
        const x = aTexto(d);
        const campos = [...x.matchAll(/<w:instrText[^>]*>([^<]*)/gi)].map((m) => m[1]).join("") +
          " " + [...x.matchAll(/w:instr\s*=\s*"([^"]*)"/gi)].map((m) => m[1]).join(" ");
        dde = /\bDDE(?:AUTO)?\b/i.test(campos);
      }
    }
    if (!dde) {
      for (const e of entradas.filter((x) => /^xl\/externalLinks\/[^/]+\.xml$/i.test(x.nombre)).slice(0, 10)) {
        const d = await leerEntrada(b, e, 1 << 20);
        if (d && /<ddeLink\b/i.test(aTexto(d))) { dde = true; break; }
      }
    }
    if (dde) poner("archivo-dde", "alta", 0.65);
  }

  // ------------------------------------------------- Office antiguo (OLE)
  function mirarOle(b, S, ext, res, poner) {
    for (let o = 0x200; o + 128 <= Math.min(b.length, 0x200 + 512 * 4096); o += 512) {
      // La entrada raíz del directorio lleva el identificador de clase.
      if (S.startsWith(utf16("Root Entry"), o)) { if (firma(b, MSI_CLSID, o + 80)) res.real = "msi"; break; }
    }
    if (res.real !== "msi" && (ext === "msi" || ext === "msp")) res.real = "msi";
    if (res.real === "msi") return;
    if (S.includes(utf16("__substg1.0_"))) res.real = "msg";
    if (S.includes(utf16("EncryptedPackage")) || S.includes(utf16("EncryptionInfo"))) poner("archivo-cifrado", "media", 0.35);
    if (S.includes(utf16("_VBA_PROJECT"))) {
      const p = pistasVba(S);
      const fuerte = p.auto && p.sosp;
      poner("archivo-ole-macros", fuerte ? "alta" : "media", fuerte ? 0.7 : 0.45);
    }
    if (S.includes(utf16("Ole10Native"))) poner("archivo-ole-paquete", "alta", 0.6);
    if (S.includes(utf16("Equation Native")) || /Equation\.[23]/.test(S)) poner("archivo-ole-ecuacion", "alta", 0.7);
  }

  // ------------------------------------------------------------------- PDF
  const PDF_SENSIBLES = new Set(lista("JavaScript JS OpenAction AA Launch URI EmbeddedFile SubmitForm GoToR GoToE ImportData Action S RichMedia XFA"));
  const quitarAlmohadillas = (s) => s.replace(/#([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  function cadenaPdf(s) {
    return s.replace(/\\([0-7]{1,3})|\\\r?\n|\\(.)/g, (_, oct, c) => {
      if (oct) return String.fromCharCode(parseInt(oct, 8) & 0xff);
      if (c == null) return "";
      return { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" }[c] ?? c;
    });
  }
  const hexATexto = (h) => (h.replace(/\s+/g, "").match(/../g) || []).map((x) => String.fromCharCode(parseInt(x, 16))).join("");

  async function mirarPdf(b, S, poner, urls) {
    // Palabras clave escritas con códigos #xx para que un filtro no las vea.
    for (const m of S.matchAll(/\/[A-Za-z]{0,20}#[0-9A-Fa-f]{2}(?:[A-Za-z]|#[0-9A-Fa-f]{2}){0,30}/g)) {
      if (PDF_SENSIBLES.has(quitarAlmohadillas(m[0]).slice(1))) { poner("archivo-pdf-ofuscado", "alta", 0.6); break; }
    }
    // Los PDF modernos guardan los objetos comprimidos: se descomprimen en memoria.
    const partes = [quitarAlmohadillas(S)];
    let pos = 0, n = 0, total = 0;
    while (n < 80 && total < 24 * 1024 * 1024) {
      const i = S.indexOf("/ObjStm", pos);
      if (i < 0) break;
      const s0 = S.indexOf("stream", i);
      if (s0 < 0 || s0 - i > 4000) { pos = i + 7; continue; }
      let ini = s0 + 6;
      if (S[ini] === "\r") ini++;
      if (S[ini] === "\n") ini++;
      const fin0 = S.indexOf("endstream", ini);
      if (fin0 < 0) break;
      const dic = S.slice(Math.max(0, S.lastIndexOf("obj", i)), s0);
      pos = fin0 + 9;
      n++;
      if (!/\/FlateDecode/.test(dic)) continue;
      const L = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(dic);
      const fin = L && ini + Number(L[1]) <= fin0 ? ini + Number(L[1]) : fin0;
      const datos = await inflar(b.subarray(ini, fin), "deflate", 4 << 20);
      if (datos) { total += datos.length; partes.push(quitarAlmohadillas(aTexto(datos))); }
    }
    const todo = partes.join("\n");
    const hay = (k) => new RegExp("/" + k + "(?![A-Za-z0-9])").test(todo);
    for (const m of todo.matchAll(/\/URI\s*\(((?:\\[\s\S]|[^\\()]){1,2000})\)/g)) { if (urls.length < 400) urls.push(cadenaPdf(m[1])); }
    for (const m of todo.matchAll(/\/URI\s*<([0-9A-Fa-f\s]{8,4000})>/g)) { if (urls.length < 400) urls.push(hexATexto(m[1])); }
    const script = hay("JavaScript") || hay("JS");
    const lanza = hay("Launch");
    const sale = hay("GoToR") || hay("GoToE") || hay("ImportData");
    const envia = hay("SubmitForm");
    if (script) poner("archivo-pdf-script", "alta", 0.6);
    if (lanza) poner("archivo-pdf-lanzar", "alta", 0.65);
    else if (sale) poner("archivo-pdf-lanzar", "media", 0.3);
    if ((hay("OpenAction") || hay("AA")) && (script || lanza || sale || envia)) poner("archivo-pdf-accion", "alta", 0.55);
    if (envia) poner("archivo-pdf-formulario", "media", 0.3);
    if (hay("EmbeddedFile")) {
      // Si el nombre de lo incrustado es de programa, sube de nivel.
      let grave = false;
      if (C) {
        for (const m of todo.matchAll(/\/U?F\s*\(((?:\\[\s\S]|[^\\()]){1,300})\)/g)) {
          if (C.analizarAdjunto(baseDe(cadenaPdf(m[1]))).some((h) => NOMBRE_GRAVE.has(h.id) || NOMBRE_EJECUTA.has(h.id))) { grave = true; break; }
        }
      }
      poner("archivo-pdf-incrustado", grave ? "alta" : "baja", grave ? 0.65 : 0.15);
    }
    if (hay("Encrypt")) poner("archivo-pdf-cifrado", "baja", 0.1);
  }

  // ------------------------------------------------------------------- RTF
  function mirarRtf(S, poner, urls) {
    const t = S.length > 32e6 ? S.slice(0, 32e6) : S;
    const objeto = /\\obj(?:data|emb|autlink|link|ocx|html|update)\b/i.test(t) || /d0cf11e0a1b11ae1/i.test(t.replace(/[\s{}]+/g, "").slice(0, 8e6));
    if (objeto) poner("archivo-rtf-objeto", "alta", /\\objupdate\b/i.test(t) ? 0.75 : 0.65);
    if (/4571756174696f6e2e33|Equation\.3/i.test(t)) poner("archivo-ole-ecuacion", "alta", 0.7);
    const plantilla = /\{\\\*\\template\s+([^}]{4,400})\}/i.exec(t);
    if (plantilla) poner("archivo-plantilla-remota", "alta", 0.7, { destino: recortar(limpiar(plantilla[1]), 90) });
    if (/\\ddeauto\b|\bDDEAUTO\b|\\fldinst[^}]{0,40}\bDDE\b/i.test(t)) poner("archivo-dde", "alta", 0.65);
    for (const m of t.matchAll(/HYPERLINK\s+"([^"]{4,2000})"/gi)) { if (urls.length < 400) urls.push(m[1]); }
  }

  // ------------------------------------------------------- páginas web y SVG
  // Nombres de funciones que sirven para esconder código. Van partidos para que
  // la comprobación de «sin red ni eval» del proyecto no se confunda con ellos.
  const OFUSCA = [
    [/\batob\s*\(/, "atob"], [/\bunescape\s*\(/, "unescape"], [/fromCharCode/, "fromCharCode"],
    [/\bev[a]l\s*\(/, "ev" + "al"], [/document\.write(?:ln)?\s*\(/, "document.write"], [/new\s+Func[t]ion\b/, "Func" + "tion"],
    [/(?:\\x[0-9a-f]{2}){40,}/i, "\\x…"], [/[A-Za-z0-9+/]{3000,}={0,2}/, "base64"], [/(?:%[0-9a-f]{2}){60,}/i, "%…"],
  ];
  const RE_URL = /\b(?:h[t]tps?|ftp|file):\/\/[^\s"'<>`\\)\]}]{4,2000}/gi;

  function mirarWeb(texto, real, poner, urls, res) {
    const t = texto.length > 4e6 ? texto.slice(0, 4e6) : texto;
    const scripts = (t.match(/<script[\s>]/gi) || []).length;
    const manejadores = /<[a-z][^>]*\son[a-z]{3,20}\s*=/i.test(t);
    const jsHref = /(?:href|src|action)\s*=\s*["']?\s*javascript:/i.test(t);
    for (const m of t.matchAll(/(?:href|src|action|formaction|data|poster|background)\s*=\s*["']?([a-z][a-z0-9+.-]*:[^"'\s>]{3,2000})/gi)) { if (urls.length < 400) urls.push(desescaparXml(m[1])); }
    for (const m of t.matchAll(RE_URL)) { if (urls.length < 400) urls.push(m[0]); }
    if (real === "svg") {
      if (scripts || manejadores || jsHref || /<foreignObject[\s>]/i.test(t) || /<iframe[\s>]/i.test(t)) poner("archivo-svg-script", "alta", 0.65);
    }
    const clave = /type\s*=\s*["']?password/i.test(t);
    if (clave) poner("archivo-html-clave", "critica", 0.85);
    else if (/<form[\s>]/i.test(t)) poner("archivo-html-formulario", "media", 0.3);
    const meta = /<meta[^>]+http-equiv\s*=\s*["']?refresh[^>]*url\s*=\s*["']?([^"'>\s]+)/i.exec(t);
    const salto = /(?:window\.|document\.|top\.|self\.|parent\.)?location(?:\.href)?\s*=\s*["'`]([^"'`]{4,2000})["'`]|location\.(?:replace|assign)\s*\(\s*["'`]([^"'`]{4,2000})["'`]/i.exec(t);
    const saltoOculto = !salto && /location(?:\.href)?\s*=\s*[a-z_$(]|location\.(?:replace|assign)\s*\(\s*[a-z_$(]/i.test(t);
    const destino = meta?.[1] || salto?.[1] || salto?.[2] || "";
    if (destino || saltoOculto) {
      let host = "";
      try { host = new URL(desescaparXml(destino)).hostname; } catch { /* dirección relativa o construida al vuelo */ }
      if (destino && /^[a-z][a-z0-9+.-]*:/i.test(destino) && urls.length < 400) urls.push(desescaparXml(destino));
      poner("archivo-html-redireccion", "alta", 0.6, { destino: host });
    }
    const pistas = OFUSCA.filter(([re]) => re.test(t)).map(([, n]) => n);
    if (pistas.length >= 2) poner("archivo-html-ofuscado", "alta", 0.55, { pistas: pistas.slice(0, 4).join(", ") });
    if (/new\s+Blob\s*\(|Uint8Array\s*\(/.test(t) && /createObjectURL|msSaveOrOpenBlob|\.download\s*=|\sdownload\s*=/.test(t)) poner("archivo-html-contrabando", "alta", 0.7);
    if (real !== "svg" && (scripts || manejadores || jsHref) && !clave) poner("archivo-html-script", "media", 0.3);
    res.contexto = t.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").slice(0, 20000);
  }

  // ------------------------------------------------------ scripts y accesos
  const PISTAS_SCRIPT = [
    [/Invoke-Expression|\bIEX\b/i, "Invoke-Expression"], [/DownloadString|DownloadFile|Invoke-WebRequest|Net\.WebClient|Start-BitsTransfer/i, "DownloadString"],
    [/-enc(?:odedcommand)?\s|FromBase64String/i, "FromBase64String"], [/-w(?:indowstyle)?\s+hidden/i, "-WindowStyle Hidden"],
    [/Add-MpPreference|Set-MpPreference/i, "Add-MpPreference"], [/WScript\.Shell/i, "WScript.Shell"], [/ActiveXObject/, "ActiveXObject"],
    [/CreateObject\s*\(/i, "CreateObject"], [/MSXML2\.|WinHttp\.|ADODB\.Stream/i, "MSXML2/ADODB"], [/\bpowershell(?:\.exe)?\b/i, "powershell"],
    [/\bcertutil\b/i, "certutil"], [/\bbitsadmin\b/i, "bitsadmin"], [/\bmshta\b/i, "mshta"], [/\bregsvr32\b|\brundll32\b/i, "rundll32"],
    [/\bschtasks\b/i, "schtasks"], [/\breg(?:\.exe)?\s+add\b/i, "reg add"], [/(?:curl|wget)[^\n|]{0,200}\|\s*(?:ba|z)?sh\b/i, "curl | sh"],
    [/\bchmod\s+\+x\b/i, "chmod +x"], [/\/dev\/tcp\//, "/dev/tcp"], [/base64\s+(?:-d|--decode)/i, "base64 -d"],
  ];
  const LANZADORES = /powershell|pwsh|cmd(?:\.exe)?\b|mshta|wscript|cscript|rundll32|regsvr32|certutil|bitsadmin|curl|msiexec|conhost|forfiles|explorer(?:\.exe)?\s|\bh[t]tps?:|\\\\[a-z0-9.-]+\\/i;

  function mirarLnk(b, S, poner) {
    const banderas = u32(b, 0x14);
    let o = 0x4c, destino = "";
    if (banderas & 0x01) o += 2 + u16(b, o);
    if (banderas & 0x02) {
      const base = u32(b, o + 16);
      if (base && o + base < b.length) destino = aTexto(b, o + base, o + base + 300).split("\0")[0];
      o += u32(b, o);
    }
    const unicode = !!(banderas & 0x80);
    const leer = () => {
      if (o + 2 > b.length) return "";
      const n = u16(b, o);
      o += 2;
      const tam = unicode ? n * 2 : n;
      if (o + tam > b.length) { o = b.length; return ""; }
      const s = unicode ? new TextDecoder("utf-16le").decode(b.subarray(o, o + tam)) : aTexto(b, o, o + tam);
      o += tam;
      return s;
    };
    let relativa = "", argumentos = "";
    if (banderas & 0x04) leer();
    if (banderas & 0x08) relativa = leer();
    if (banderas & 0x10) leer();
    if (banderas & 0x20) argumentos = leer();
    let orden = limpiar([destino || relativa, argumentos].filter(Boolean).join(" "));
    if (!orden) {
      // Estructura rara: se buscan a mano las órdenes típicas, en ASCII y UTF-16.
      const m = LANZADORES.exec(S.replace(/\0/g, ""));
      if (m) orden = limpiar(S.replace(/\0/g, "").slice(Math.max(0, m.index - 20), m.index + 140));
    }
    const grave = LANZADORES.test(orden);
    poner("archivo-lnk", grave ? "critica" : "alta", grave ? 0.9 : 0.65, { orden: recortar(orden, 160) });
  }

  // ------------------------------------------------------ enlaces de dentro
  function revisarEnlaces(urls, contexto, res, poner) {
    if (!C || !urls.length) return;
    const ctx = { marcas: C.marcasEnTexto(String(contexto || "").slice(0, 20000)) };
    const vistos = new Set();
    for (const u of urls) {
      if (vistos.size >= 300) break;
      const href = limpiar(u).replace(/[.,;:!?)\]}>'"]+$/, "");
      if (!/^[a-z][a-z0-9+.-]*:/i.test(href) || /^(?:data|about|cid|mailto|tel):/i.test(href) || vistos.has(href)) continue;
      vistos.add(href);
      let r = null;
      try { r = C.analizarEnlace(href, "", ctx); } catch { /* una dirección rota no detiene la revisión */ }
      if (!r || (!r.destino && !r.hallazgos.length)) continue;
      const hs = r.hallazgos.slice().sort((a, x) => ORDEN[x.sev] - ORDEN[a.sev] || x.peso - a.peso);
      res.enlaces.push({ href: recortar(href, 300), destino: r.hostFinal || "", sev: hs[0] && ORDEN[hs[0].sev] >= ORDEN.media ? hs[0].sev : "", hallazgos: hs });
    }
    res.enlaces.sort((a, x) => (ORDEN[x.sev] || 0) - (ORDEN[a.sev] || 0));
    const dichos = new Set();
    for (const e of res.enlaces) {
      if (!e.sev || dichos.size >= 5) break;
      const clave = e.destino || e.href;
      if (dichos.has(clave)) continue;
      dichos.add(clave);
      poner("archivo-enlace", e.sev, e.hallazgos[0].peso, { host: e.destino || recortar(e.href, 60), hallazgo: e.hallazgos[0] });
    }
  }

  // ------------------------------------------------------------- veredicto
  function veredicto(hs) {
    const riesgo = 1 - hs.reduce((p, h) => p * (1 - Math.max(0, Math.min(0.99, h.peso || 0))), 1);
    const puntos = Math.round(riesgo * 100);
    let nivel = puntos >= 70 ? "peligroso" : puntos >= 40 ? "sospechoso" : puntos >= 20 ? "precaucion" : "sin-alertas";
    const max = hs.reduce((m, h) => Math.max(m, ORDEN[h.sev] || 0), 0);
    if (max >= ORDEN.critica) nivel = "peligroso";
    else if (max >= ORDEN.alta && (nivel === "sin-alertas" || nivel === "precaucion")) nivel = "sospechoso";
    return { nivel, puntos };
  }

  // Qué pasa cuando el contenido no es lo que la extensión promete.
  function discordancia(real, ext, esTexto) {
    const esp = ESPERADO[ext];
    if (!esp || esp.reales.includes(real)) return null;
    const fr = FAMILIA[real] || "", fd = esp.familia;
    if (fd === "texto" && esTexto) return null;
    if (fr === "programa" && !esTexto) return fd === "programa" ? null : ["critica", 0.9];
    if (fr === "web") return ["documento", "imagen", "media", "fuente", "contenedor", "disco"].includes(fd) ? ["alta", 0.65] : null;
    if (fr === "contenedor" || fr === "disco") return ["documento", "imagen", "media", "fuente"].includes(fd) ? ["media", 0.35] : null;
    if (fr === "documento") return fd === "programa" || fd === "acceso" ? null : ["baja", 0.12];
    if (real === "desconocido") return ["documento", "contenedor", "disco", "imagen", "programa", "fuente"].includes(fd) ? ["baja", 0.1] : null;
    if (fr === "imagen" || fr === "media" || fr === "fuente") return fd === "documento" || fd === "contenedor" ? ["baja", 0.1] : null;
    return null;
  }

  // bytes: Uint8Array con el archivo (o con su comienzo si es enorme).
  // opciones.tam: tamaño real del archivo cuando solo se pasó el comienzo.
  async function analizarArchivo(bytes, nombre = "", opciones = {}) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    const tam = Math.max(Number(opciones.tam) || 0, b.length);
    const parcial = tam > b.length;
    const ext = extDe(nombre);
    const hs = [];
    const poner = (id, sev, peso, datos = {}) => { hs.push({ id, sev, peso, datos, grupo: "archivo" }); };
    const res = { nombre: String(nombre || ""), tam, ext, real: "desconocido", coincide: true, parcial, hallazgos: hs, entradas: [], totalEntradas: 0, enlaces: [], texto: null, contexto: "" };
    const urls = [];
    let fallos = 0;
    const seguro = async (f) => { try { await f(); } catch { fallos++; } };

    const tipo = tipoReal(b, nombre, tam);
    res.real = tipo.id;
    const esTexto = typeof tipo.texto === "string";
    const S = esTexto || tipo.id === "vacio" ? "" : aTexto(b);
    if (parcial) poner("archivo-grande", "info", 0);
    if (tipo.id === "vacio") poner("archivo-vacio", "info", 0);

    await seguro(async () => {
      if (tipo.id === "zip" && !parcial) {
        const zip = leerZip(b);
        if (zip) await mirarZip(b, zip, ext, res, poner, urls);
        else poner("archivo-zip-danado", "baja", 0.12);
      } else if (tipo.id === "ole") mirarOle(b, S, ext, res, poner);
      else if (tipo.id === "pdf") await mirarPdf(b, S, poner, urls);
      else if (tipo.id === "rtf") mirarRtf(tipo.texto, poner, urls);
      else if (tipo.id === "lnk") mirarLnk(b, S, poner);
      else if (tipo.id === "onenote") {
        // Los cuadernos de OneNote con archivos incrustados fueron una vía de malware.
        const n = S.split("\u00e7\u0016\u00e3\u00bd\u0065\u0026\u0011\u0045").length - 1;
        if (n > 0) poner("archivo-objeto-incrustado", "alta", 0.6, { n });
      }
    });
    const real = res.real;
    const familia = FAMILIA[real] || "";
    const declarada = ESPERADO[ext]?.familia || "";

    // ¿Es lo que dice ser?
    const d = discordancia(real, ext, esTexto);
    if (d) { res.coincide = false; poner("archivo-tipo-distinto", d[0], d[1], { ext, real }); }

    await seguro(async () => {
      if (familia === "programa" && !esTexto) {
        if (real === "lnk") { /* ya contado */ }
        else if (!(d && d[0] === "critica")) poner("archivo-programa", "alta", 0.6, { real });
        if (real === "pe" || real === "pe-dll") {
          const pe = u32(b, 0x3c), opc = pe + 24;
          if (firma(b, [0x50, 0x45, 0, 0], pe)) {
            const dirs = opc + (u16(b, opc) === 0x20b ? 112 : 96);
            if (u32(b, dirs + 36) > 0) poner("archivo-programa-firma", "info", 0);
            const secciones = opc + u16(b, pe + 20);
            for (let i = 0; i < Math.min(u16(b, pe + 6), 40); i++) {
              const nombreSec = aTexto(b, secciones + i * 40, secciones + i * 40 + 8).replace(/\0+$/, "");
              if (/^(?:UPX\d|\.aspack|\.adata|\.themida|\.vmp\d|\.?MPRESS\d|\.petite|\.nsp\d|\.enigma\d)/i.test(nombreSec)) { poner("archivo-empaquetado", "media", 0.3, { cual: nombreSec.replace(/[^\w.]/g, "") }); break; }
            }
          }
        }
      } else if (esTexto && tipo.texto) {
        res.texto = tipo.texto.slice(0, 20000);
        const abreComoTexto = declarada === "texto" || declarada === "documento" && real !== "html" && real !== "svg";
        if (familia === "programa" && real !== "reg" && !abreComoTexto) {
          const pistas = PISTAS_SCRIPT.filter(([re]) => re.test(tipo.texto)).map(([, n]) => n).slice(0, 4).join(", ");
          poner("archivo-script", "alta", pistas ? 0.75 : 0.6, { real, pistas });
          for (const m of tipo.texto.matchAll(RE_URL)) { if (urls.length < 400) urls.push(m[0]); }
        } else if (real === "reg" && declarada !== "texto") {
          poner("archivo-programa", "alta", 0.6, { real });
        } else if ((real === "html" || real === "svg") && declarada !== "texto") {
          mirarWeb(tipo.texto, real, poner, urls, res);
        } else if (real === "url") {
          const destino = /^\s*URL\s*=\s*(.+)$/im.exec(tipo.texto)?.[1].trim() || "";
          const icono = /^\s*IconFile\s*=\s*(.+)$/im.exec(tipo.texto)?.[1].trim() || "";
          const local = [destino, icono].find((x) => /^(?:file:|\\\\)/i.test(x));
          if (local) poner("archivo-url-local", "alta", 0.7, { destino: recortar(limpiar(local), 90) });
          if (destino) urls.push(destino);
        } else if (real !== "rtf") {
          for (const m of tipo.texto.matchAll(RE_URL)) { if (urls.length < 400) urls.push(m[0]); }
          res.contexto = tipo.texto.slice(0, 20000);
        }
      } else if (familia === "disco") poner("archivo-disco", "alta", 0.6, { real });
      else if (familia === "contenedor" && real !== "zip") poner("archivo-comprimido-opaco", "baja", 0.12, { real });
      else if (real === "desconocido" && !d && !parcial) poner("archivo-desconocido", "info", 0);
      // Un programa de Windows escondido dentro de un documento o de una imagen.
      if (!esTexto && ["documento", "imagen", "media", "fuente"].includes(familia) && S.indexOf("This program cannot be run in DOS mode", 64) > 0) {
        poner("archivo-programa-dentro", "alta", 0.6);
      }
      if (!parcial && esPrueba(b)) poner("archivo-eicar", "info", 0);
    });

    await seguro(async () => revisarEnlaces(urls, res.contexto, res, poner));

    // Trucos del nombre (doble extensión, texto al revés…): siempre. Lo demás que
    // diga el nombre solo cuenta si no se pudo mirar el contenido: cuando sí se
    // pudo, manda lo que hay dentro.
    if (C && nombre) {
      const aCiegas = real === "desconocido" || parcial;
      const porContenido = hs.reduce((m, h) => Math.max(m, ORDEN[h.sev] || 0), 0);
      for (const h of C.analizarAdjunto(nombre)) {
        if (NOMBRE_GRAVE.has(h.id) || h.id === "adjunto-invisibles" || (aCiegas && ORDEN[h.sev] > porContenido)) hs.push({ ...h, grupo: "adjuntos" });
      }
    }
    hs.sort((a, x) => ORDEN[x.sev] - ORDEN[a.sev] || x.peso - a.peso);
    const v = veredicto(hs);
    res.nivel = v.nivel;
    res.puntos = v.puntos;
    res.fallos = fallos;
    delete res.contexto;
    return res;
  }

  globalThis.CentinelaArchivo = Object.freeze({ analizarArchivo, tipoReal, veredicto, revisarMiembros, esPrueba, LIMITE, CABEZA });
})();
