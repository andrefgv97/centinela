// Centinela — motor de Correo seguro (versión 2).
// Analiza un correo ya abierto (remitente, enlaces, nombres de adjuntos y texto)
// y devuelve un veredicto con sus motivos. Todo ocurre en el navegador: no hace
// peticiones de red, no guarda nada y no usa eval. Los datos (marcas, listas y
// reglas) están en datos.js y las frases que ve el usuario, en textos.js: aquí
// cada motivo es un código con sus datos, para poder mostrarlo en varios idiomas.
// Basado en el motor de la demo Safe E-mail, auditado y corregido: ver
// AUDITORIA.md, sección "Correo seguro".
(() => {
  "use strict";
  const D = globalThis.CENTINELA_DATOS_CORREO;
  if (!D) throw new Error("Centinela: faltan los datos de Correo seguro");

  // ---------------------------------------------------------------- utilidades
  const INVISIBLES = /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0]/g;
  const BIDI = /[\u202A-\u202E\u2066-\u2069]/;
  const quitarInvisibles = (s) => String(s ?? "").replace(INVISIBLES, "");
  const sinAcentos = (s) => s.normalize("NFD").replace(/[\u0300-\u036F]/g, "");
  // Texto normalizado para las reglas: sin invisibles, sin acentos, minúsculas
  // y con la puntuación tipográfica (’ “ ” ‑ –) pasada a la del teclado, que es
  // la que usan las reglas: «can’t» y «can't» deben pesar lo mismo.
  const normalizar = (s) =>
    sinAcentos(quitarInvisibles(s).normalize("NFKC")).toLowerCase()
      .replace(/[\u2018\u2019\u201A\u201B\u02BC\u2032\uFF07`\u00B4]/g, "'")
      .replace(/[\u201C\u201D\u201E\u201F\u2033\uFF02]/g, '"')
      .replace(/[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g, "-")
      .replace(/[\s\u00A0\u2000-\u200A\u3000]+/g, " ").trim();
  const recortar = (s, n = 80) => { const a = Array.from(String(s)); return a.length > n ? a.slice(0, n - 1).join("") + "…" : String(s); };
  // decodeURIComponent lanza con un «%» suelto o con UTF-8 roto. Un enlace mal
  // formado no puede tumbar el análisis del correo entero.
  function decodificar(s) {
    s = String(s ?? "");
    try { return decodeURIComponent(s); } catch { /* sigue */ }
    try { return decodeURIComponent(s.replace(/%(?![0-9A-Fa-f]{2})/g, "%25")); } catch { /* sigue */ }
    return s.replace(/%([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  }

  const PESO = { critica: 0.9, alta: 0.6, media: 0.3, baja: 0.12, info: 0 };
  const ORDEN = { critica: 4, alta: 3, media: 2, baja: 1, info: 0 };
  const SEV_DATOS = { critical: "critica", high: "alta", medium: "media", low: "baja" };
  const hallazgo = (id, sev, peso, datos = {}, extra = {}) => ({ id, sev, peso: peso ?? PESO[sev], datos, ...extra });

  // ¿Están a una sola errata de distancia? (una letra de más, de menos, cambiada
  // o dos letras vecinas intercambiadas).
  function aUnaLetra(a, b) {
    if (a === b) return false;
    const la = a.length, lb = b.length;
    if (Math.abs(la - lb) > 1) return false;
    let i = 0;
    while (i < la && i < lb && a[i] === b[i]) i++;
    if (la === lb) {
      if (a.slice(i + 1) === b.slice(i + 1)) return true;
      return i + 1 < la && a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
    }
    return la > lb ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
  }

  // ------------------------------------------------------- punycode (RFC 3492)
  function punycodeDecodificar(entrada) {
    const base = 36, tmin = 1, tmax = 26, skew = 38, damp = 700;
    const salida = [];
    let n = 128, i = 0, sesgo = 72;
    const fin = entrada.lastIndexOf("-");
    for (let j = 0; j < Math.max(fin, 0); j++) salida.push(entrada.charCodeAt(j));
    const adaptar = (delta, num, primera) => {
      delta = primera ? Math.floor(delta / damp) : delta >> 1;
      delta += Math.floor(delta / num);
      let k = 0;
      for (; delta > ((base - tmin) * tmax) >> 1; k += base) delta = Math.floor(delta / (base - tmin));
      return k + Math.floor(((base - tmin + 1) * delta) / (delta + skew));
    };
    for (let idx = fin > 0 ? fin + 1 : 0; idx < entrada.length;) {
      const viejo = i;
      for (let w = 1, k = base; ; k += base) {
        if (idx >= entrada.length) throw new Error("punycode");
        const c = entrada.charCodeAt(idx++);
        const d = c - 48 < 10 ? c - 22 : c - 65 < 26 ? c - 65 : c - 97 < 26 ? c - 97 : base;
        if (d >= base) throw new Error("punycode");
        i += d * w;
        const t = k <= sesgo ? tmin : k >= sesgo + tmax ? tmax : k - sesgo;
        if (d < t) break;
        w *= base - t;
        if (w > 1e9) throw new Error("punycode");
      }
      sesgo = adaptar(i - viejo, salida.length + 1, viejo === 0);
      n += Math.floor(i / (salida.length + 1));
      i %= salida.length + 1;
      if (n > 0x10ffff) throw new Error("punycode");
      salida.splice(i++, 0, n);
    }
    return String.fromCodePoint(...salida);
  }
  const etiquetaUnicode = (e) => {
    if (!e.startsWith("xn--")) return e;
    try { return punycodeDecodificar(e.slice(4)); } catch { return e; }
  };

  // ------------------------------------------------- alfabetos y confusables
  const ALFABETOS = ["Latin", "Cyrillic", "Greek", "Armenian", "Cherokee", "Georgian", "Hebrew", "Arabic",
    "Han", "Hiragana", "Katakana", "Hangul", "Thai", "Devanagari"].map((s) => [s, new RegExp(`\\p{Script=${s}}`, "u")]);
  const COMUN = /[\p{Script=Common}\p{Script=Inherited}]/u;
  function alfabetos(s) {
    const r = new Set();
    for (const ch of s) {
      if (ch.codePointAt(0) < 128) { if (/[a-z]/i.test(ch)) r.add("Latin"); continue; }
      if (COMUN.test(ch)) continue;
      const a = ALFABETOS.find(([, re]) => re.test(ch));
      r.add(a ? a[0] : "Otro");
    }
    return r;
  }
  const MEZCLAS_NORMALES = [["Latin", "Han", "Hiragana", "Katakana"], ["Latin", "Han", "Hangul"]].map((x) => new Set(x));
  const mezclaSospechosa = (s) => {
    const a = alfabetos(s);
    return a.size > 1 && !MEZCLAS_NORMALES.some((ok) => [...a].every((x) => ok.has(x)));
  };

  const CONFUSABLES = new Map();
  for (const par of D.confusables) { const [c, ...resto] = Array.from(par); CONFUSABLES.set(c, resto.join("")); }
  for (const [c, r] of [["ß", "ss"], ["æ", "ae"], ["Æ", "ae"], ["œ", "oe"], ["Œ", "oe"]]) CONFUSABLES.set(c, r);
  // Esqueleto: forma que "se ve igual". Con `digrafos` también une los pares de
  // letras que juntas parecen otra (rn→m, vv→w, cl→d).
  function esqueleto(s, digrafos = false) {
    let t = "";
    for (const ch of quitarInvisibles(s).normalize("NFKC")) t += CONFUSABLES.get(ch) ?? ch;
    t = sinAcentos(t).toLowerCase();
    let u = "";
    for (const ch of t) u += CONFUSABLES.get(ch) ?? ch;
    return digrafos ? u.replace(/rn|vv|cl/g, (x) => (x === "rn" ? "m" : x === "vv" ? "w" : "d")) : u;
  }
  // Letras de un texto que no son lo que parecen: [{ i, ch, parece }]. La interfaz
  // las resalta al mostrar una dirección «al trasluz».
  function disfraces(s) {
    const r = [];
    let i = 0;
    for (const ch of String(s ?? "")) {
      const base = ch.normalize("NFKC");
      const p = CONFUSABLES.get(ch) ?? CONFUSABLES.get(base);
      if (p && p !== ch.toLowerCase()) r.push({ i, ch, parece: p });
      else if (ch.codePointAt(0) > 127 && /\p{L}/u.test(ch) && !/\p{Script=Latin}/u.test(ch)) r.push({ i, ch, parece: "" });
      i += ch.length;
    }
    return r;
  }

  // ------------------------------------------------------ dominios y sufijos
  const SUF2 = new Set(D.sufijos2);
  const CC_TODOS = new Set(D.cctldTodos);
  const CC_GENERICOS = new Set(D.cctldGenericos);
  const PRIVADOS = new Map();
  for (const [tipo, lista] of Object.entries(D.sufijosPrivados)) for (const s of lista) PRIVADOS.set(s, tipo);
  const ALOJ_DEV = new Set(D.alojamientoDev);
  const PUBLICOS = new Set(D.contenidoPublico);
  const GRATIS = new Set(D.correoGratis);
  const DESECHABLE = new Set(D.correoDesechable);
  const ACORTADORES = new Set(D.acortadores);
  const ENVIO_MASIVO = new Set(D.envioMasivo);
  const TLD_ABUSO = new Set(D.tldAbusoAlto);
  const PALABRAS_HOST = new Set(D.palabrasHost);
  const CEBO = new Set(D.palabrasCebo);
  const PARECIDO_EXCLUIR = new Set(D.parecidoExcluir);
  const PALABRAS_NOMBRE = new Set(D.palabrasNombre);
  const aRe = (o) => new RegExp(o.source, o.flags);
  const ALOJAMIENTO = D.alojamiento.map(aRe);
  const FORMULARIOS = D.formularios.map((f) => ({ re: aRe(f.re), path: f.path && aRe(f.path) }));
  const ENVOLTURAS = D.envolturas.map((e) => ({ ...e, re: aRe(e.re), path: e.path && aRe(e.path) }));
  const REDIRECTORES = D.redirectores.map((e) => ({ ...e, re: aRe(e.re), path: e.path && aRe(e.path) }));
  const PARAM_REDIR = new Set(D.parametrosRedir);

  const esIPv4 = (h) => /^\d{1,3}(\.\d{1,3}){3}$/.test(h);
  const esIP = (h) => esIPv4(h) || h.startsWith("[");
  function ipPrivada(h) {
    if (h.startsWith("[")) return /^\[(::1|f[cd]|fe[89ab])/i.test(h);
    const [a, b] = h.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }

  // Divide un host en sufijo público, dominio registrable y subdominio.
  function partesDominio(hostCrudo) {
    const host = String(hostCrudo || "").toLowerCase().replace(/\.+$/, "");
    const r = { host, sufijo: "", registrable: "", etiqueta: "", subdominio: "", privado: null, ip: false };
    if (!host) return r;
    if (esIP(host)) { r.ip = true; r.registrable = host; return r; }
    const l = host.split(".");
    const n = l.length;
    let k = 1;
    for (let s = Math.min(n - 1, 6); s >= 1; s--) {
      const suf = l.slice(n - s).join(".");
      if (PRIVADOS.has(suf)) { k = s; r.privado = PRIVADOS.get(suf); break; }
      if (s === 2 && (SUF2.has(suf) || CC_TODOS.has(l[n - 1]))) { k = 2; break; }
    }
    r.sufijo = l.slice(n - k).join(".");
    if (n > k) {
      r.registrable = l.slice(n - k - 1).join(".");
      r.etiqueta = l[n - k - 1];
      r.subdominio = l.slice(0, n - k - 1).join(".");
    } else {
      r.registrable = host;
    }
    return r;
  }
  const registrable = (h) => partesDominio(h).registrable;

  // ----------------------------------------------------------------- marcas
  const MARCAS = D.marcas;
  const POR_ID = new Map(MARCAS.map((m) => [m.id, m]));
  const OFICIAL = new Map(), CONTENIDO = new Map(), ETIQUETA_MARCA = new Map(), TOKENS = [];
  for (const m of MARCAS) {
    for (const d of m.dominios) {
      if (!OFICIAL.has(d)) OFICIAL.set(d, m);
      const e = partesDominio(d).etiqueta;
      if (e) { if (!ETIQUETA_MARCA.has(e)) ETIQUETA_MARCA.set(e, []); ETIQUETA_MARCA.get(e).push(m); }
    }
    for (const d of m.contenidoUsuario || []) CONTENIDO.set(d, { marca: m, infra: false });
    for (const d of m.infra || []) CONTENIDO.set(d, { marca: m, infra: true });
    for (const t of m.tokens) {
      const estricto = t[0] === "=";
      const limpio = t.replace(/^[=~]/, "");
      TOKENS.push({
        marca: m, t: limpio, estricto,
        parecido: t[0] !== "=" && t[0] !== "~" && limpio.length >= 5,
        sk: esqueleto(limpio), sk2: esqueleto(limpio, true),
      });
    }
  }
  TOKENS.sort((a, b) => b.t.length - a.t.length);
  const TLD_MARCA = new Map(Object.entries(D.tldMarca || {}).map(([tld, id]) => [tld, POR_ID.get(id)]).filter(([, m]) => m));
  const grupo = (m) => m.grupo || m.id;
  const mismaMarca = (a, b) => !!a && !!b && grupo(a) === grupo(b);
  const enConjunto = (conjunto, marca) => { for (const m of conjunto || []) if (mismaMarca(m, marca)) return true; return false; };

  // Parte un trozo de dominio en palabras conocidas ("securelogin" → secure + login).
  function segmentar(s) {
    if (!s) return [];
    if (s.length > 40) return null;
    const vale = (w) => /^\d+$/.test(w) || (w.length >= 2 && PALABRAS_HOST.has(w));
    if (vale(s)) return [s];
    const n = s.length;
    const mejor = new Array(n + 1).fill(null);
    mejor[0] = [];
    for (let i = 0; i < n; i++) {
      if (!mejor[i]) continue;
      for (let j = i + 1; j <= n; j++) {
        const w = s.slice(i, j);
        if (vale(w) && (!mejor[j] || mejor[j].length > mejor[i].length + 1)) mejor[j] = [...mejor[i], w];
      }
    }
    return mejor[n];
  }
  const sufijoDePais = (p) => {
    const cc = p.sufijo.split(".").pop();
    return /^(?:(?:com|co|org|net|gob|gov|edu)\.)?[a-z]{2}$/.test(p.sufijo) && !TLD_ABUSO.has(cc) && !CC_GENERICOS.has(cc);
  };

  // Fuerza de la prueba: "fuerte" es engaño casi seguro; "debil" es un dominio que
  // lleva el nombre de la marca pero podría ser suyo (amazonmusic.com). Lo débil
  // solo se avisa si el correo habla de esa marca, y como precaución.
  const RANGO = { homoglifo: 9, incrustado: 8, cebo: 7, subdominio: 6, "otro-dominio": 6, parecido: 5, nombre: 2 };

  const cacheDominios = new Map();
  // Clasifica un host: oficial de una marca, contenido de usuarios de una marca,
  // o posible imitación (de qué tipo y con cuánta certeza).
  function clasificarDominio(hostCrudo) {
    const clave = String(hostCrudo || "").toLowerCase().replace(/\.+$/, "");
    const previo = cacheDominios.get(clave);
    if (previo) return previo;
    const r = clasificar(clave);
    if (cacheDominios.size > 3000) cacheDominios.clear();
    cacheDominios.set(clave, r);
    return r;
  }

  function clasificar(hostLimpio) {
    const p = partesDominio(hostLimpio);
    const r = { ...p, unicode: p.host, idn: false, mezcla: false, oficial: null, variante: false, contenidoDe: null, acortador: false, envio: false, imitacion: null };
    if (!p.host || p.ip) return r;
    const etiquetas = p.host.split(".");
    if (etiquetas.some((e) => e.startsWith("xn--"))) {
      r.idn = true;
      r.unicode = etiquetas.map(etiquetaUnicode).join(".");
      r.mezcla = r.unicode.split(".").some(mezclaSospechosa);
    }
    r.acortador = ACORTADORES.has(p.host) || ACORTADORES.has(p.registrable);
    r.envio = ENVIO_MASIVO.has(p.registrable) || ENVIO_MASIVO.has(p.host);
    // Contenido de usuarios o infraestructura de una marca (sites.google.com, *.sharepoint.com…).
    let infra = null;
    for (let i = 0; i < etiquetas.length - 1; i++) {
      const c = CONTENIDO.get(etiquetas.slice(i).join("."));
      if (c) { r.contenidoDe = c.marca; infra = etiquetas.slice(i).join("."); break; }
    }
    // googleapis.com o amazonaws.com son de la propia marca: su nombre no imita nada.
    const etiquetaDeInfra = !!infra && (infra === p.registrable || infra.endsWith("." + p.registrable));
    // Un acortador (t.co, goo.gl) lleva a cualquier sitio: no cuenta como oficial.
    if (!r.contenidoDe && !r.acortador) {
      for (let i = 0; i < etiquetas.length - 1; i++) {
        const m = OFICIAL.get(etiquetas.slice(i).join("."));
        if (m) { r.oficial = m; return r; }
      }
      const deMarca = TLD_MARCA.get(etiquetas[etiquetas.length - 1]);
      if (deMarca) { r.oficial = deMarca; return r; }
      // Variante de país de una marca con dominios por país (amazon.de, paypal.cl).
      const candidatas = ETIQUETA_MARCA.get(p.etiqueta);
      if (candidatas && !p.privado && sufijoDePais(p)) {
        const m = candidatas.find((x) => x.ccTld);
        if (m) { r.oficial = m; r.variante = true; return r; }
      }
    }
    if (!p.etiqueta) return r;

    const etiqueta = etiquetaUnicode(p.etiqueta).toLowerCase();
    const partes = etiqueta.split(/[-_]+/).filter(Boolean);
    const skPartes = partes.map((x) => [x, esqueleto(x), esqueleto(x, true)]);
    const subEtiquetas = p.subdominio ? p.subdominio.split(".").map((s) => etiquetaUnicode(s).toLowerCase()) : [];
    const subPartes = subEtiquetas.flatMap((s) => s.split(/[-_]+/).filter(Boolean));
    const sk = esqueleto(etiqueta), sk2 = esqueleto(etiqueta, true);
    const tld = p.sufijo.split(".").pop();
    const abuso = TLD_ABUSO.has(tld);
    const alojDev = ALOJ_DEV.has(p.sufijo);
    const sitioGratis = !!p.privado && p.privado !== "tenant" && !alojDev;
    // ¿El dominio registrable en sí parece hecho para engañar? (cuenta-segura.ru)
    const segEtiqueta = partes.every((x) => segmentar(x)) ? partes.flatMap((x) => segmentar(x)) : null;
    const registrableCebo = abuso || sitioGratis || (!!segEtiqueta && segEtiqueta.some((w) => CEBO.has(w)));

    let mejor = null;
    const proponer = (tok, tipo, fuerza, extra = {}) => {
      const v = RANGO[fuerza === "debil" ? "nombre" : tipo];
      const actual = mejor ? RANGO[mejor.fuerza === "debil" ? "nombre" : mejor.tipo] : -1;
      if (v > actual || (v === actual && tok.t.length > mejor.token.length)) {
        mejor = { marca: tok.marca, tipo, fuerza, token: tok.t, estricto: tok.estricto, ...extra };
      }
    };

    // Un dominio oficial metido delante del dominio real (paypal.com.cuenta.ru).
    if (subEtiquetas.length >= 2) {
      for (let i = 0; i < subEtiquetas.length - 1 && !mejor; i++) {
        for (const largo of [3, 2]) {
          const cand = subEtiquetas.slice(i, i + largo).join(".");
          const m = i + largo <= subEtiquetas.length ? OFICIAL.get(cand) : null;
          if (m) { mejor = { marca: m, tipo: "incrustado", fuerza: "fuerte", token: cand, estricto: false, oficial: cand }; break; }
        }
      }
    }

    for (const tok of TOKENS) {
      const { t, estricto } = tok;
      if (tok.marca.excluir?.some((x) => etiqueta.includes(x))) continue;
      const mismaInfra = r.contenidoDe && mismaMarca(r.contenidoDe, tok.marca);
      if (mismaInfra && etiquetaDeInfra) continue;

      // 1. Homoglifo: se ve igual que la marca pero no es la marca.
      if (etiqueta !== t && t.length >= 3 && (sk === tok.sk || (!estricto && t.length >= 5 && sk2 === tok.sk2))) {
        proponer(tok, "homoglifo", "fuerte"); continue;
      }
      if (partes.length > 1 && t.length >= 4 &&
          skPartes.some(([x, a, b]) => x !== t && (a === tok.sk || (!estricto && t.length >= 5 && b === tok.sk2)))) {
        proponer(tok, "homoglifo", "fuerte"); continue;
      }

      // 2. La marca como subdominio de un dominio ajeno (paypal.cuenta-segura.ru).
      if (subPartes.includes(t) && !r.envio && !mismaInfra) {
        proponer(tok, "subdominio", registrableCebo ? "fuerte" : "debil");
      }

      // 3. El nombre exacto de la marca con otra terminación (paypal.xyz, paypal.web.app).
      if (etiqueta === t) {
        if (mismaInfra) continue;
        if (p.privado) proponer(tok, "otro-dominio", sitioGratis ? "fuerte" : "debil");
        else if (abuso) proponer(tok, "otro-dominio", "fuerte");
        else if (!sufijoDePais(p)) proponer(tok, "otro-dominio", "debil");
        continue;
      }

      // 4. La marca junto a otras palabras (paypal-seguridad.com, amazonmusic.com).
      let resto = null, delimitada = false;
      const iParte = partes.indexOf(t);
      if (iParte >= 0 && partes.length > 1) {
        resto = partes.filter((_, i) => i !== iParte);
        delimitada = true;
      } else if (!estricto) {
        for (const x of partes) {
          const k = x.indexOf(t);
          if (k < 0 || x === t) continue;
          const otros = partes.filter((y) => y !== x);
          resto = [x.slice(0, k), x.slice(k + t.length), ...otros].filter(Boolean);
          delimitada = k === 0 || k + t.length === x.length;
          break;
        }
      }
      if (resto) {
        const palabras = resto.map((x) => segmentar(x));
        if (palabras.every(Boolean)) {
          const cebo = palabras.flat().some((w) => CEBO.has(w));
          proponer(tok, cebo ? "cebo" : "nombre", cebo ? "fuerte" : "debil");
          continue;
        }
        const largoResto = resto.reduce((n, x) => n + x.length, 0);
        if (!estricto && t.length >= 5 && delimitada && largoResto >= 3) { proponer(tok, "nombre", "debil"); continue; }
        if (estricto && delimitada) { proponer(tok, "nombre", "debil"); continue; }
      }

      // 5. A una errata de la marca (paypall, netfilx). Solo cuenta si el correo
      //    habla de esa marca: hay muchas palabras reales a una letra de una marca.
      if (tok.parecido && !PARECIDO_EXCLUIR.has(etiqueta) && !ETIQUETA_MARCA.has(etiqueta)) {
        const cand = partes.length > 1 ? [etiqueta, ...partes] : [etiqueta];
        if (cand.some((x) => x.length >= 5 && !PARECIDO_EXCLUIR.has(x) && aUnaLetra(x, t))) proponer(tok, "parecido", "fuerte");
      }
    }
    r.imitacion = mejor;
    return r;
  }

  // ------------------------------------------- menciones de marca en un texto
  const FRASES_MARCA = new Map();
  for (const m of MARCAS) for (const f of m.texto) { const k = normalizar(f); if (k && !FRASES_MARCA.has(k)) FRASES_MARCA.set(k, m); }
  const escaparRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const FUENTE_FRASES = `(?<![a-z0-9])(?:${[...FRASES_MARCA.keys()].sort((a, b) => b.length - a.length).map(escaparRe).join("|")})(?![a-z0-9])`;
  const RE_FRASES = new RegExp(FUENTE_FRASES, "g");
  const MAYUS = MARCAS.flatMap((m) => (m.textoMayus || []).map((s) => [new RegExp(s, "g"), m]));
  function marcasEnTexto(texto, limite = 20000) {
    const crudo = String(texto || "").slice(0, limite);
    const t = normalizar(crudo);
    const r = new Set();
    for (const x of t.matchAll(RE_FRASES)) r.add(FRASES_MARCA.get(x[0]));
    for (const [re, m] of MAYUS) { re.lastIndex = 0; if (re.test(crudo)) r.add(m); }
    return r;
  }
  // Marcas escritas con letras cambiadas ("PayPaI", "Micr0soft", "Аmazon").
  const SK_TOKEN = new Map();
  for (const tok of TOKENS) if (!tok.estricto && tok.t.length >= 5 && !SK_TOKEN.has(tok.sk2)) SK_TOKEN.set(tok.sk2, tok);
  function marcasDisfrazadas(texto, limite = 8000) {
    const r = [], vistas = new Set();
    for (const w of String(texto || "").slice(0, limite).match(/[\p{L}\p{N}|]{5,30}/gu) || []) {
      if (vistas.has(w)) continue;
      vistas.add(w);
      // En minúsculas normales el único disfraz posible son los pares rn, vv y cl.
      if (/^[a-z]+$/.test(w) && !/rn|vv|cl/.test(w)) continue;
      const tok = SK_TOKEN.get(esqueleto(w, true));
      if (!tok) continue;
      // "PayPal", "PAYPAL" o "Páypal" no son disfraz; "PayPaI", "paypa1" o "pаypal" sí.
      if (sinAcentos(w.normalize("NFKC")).toLowerCase() === tok.t) continue;
      r.push({ marca: tok.marca, visto: w });
      if (r.length >= 5) break;
    }
    return r;
  }

  // ----------------------------------------------------------------- enlaces
  const EXT_EJECUTABLE_ENLACE = new Set(["exe", "scr", "pif", "bat", "cmd", "ps1", "psm1", "vbs", "vbe", "jse", "wsf", "wsh", "hta",
    "msi", "msix", "msixbundle", "appx", "appxbundle", "appinstaller", "jar", "apk", "xapk", "lnk", "reg", "cpl", "scf", "iso",
    "vhd", "vhdx", "chm", "library-ms", "search-ms", "settingcontent-ms", "application", "gadget", "msc", "xll", "sct", "wsc", "jnlp",
    "dmg", "pkg", "command", "scpt", "applescript", "rdp", "sh", "desktop"]);
  const EXT_COMPRIMIDO = new Set(["zip", "rar", "7z", "gz", "tgz", "tar", "bz2", "xz", "cab", "ace", "arj", "lzh", "uue", "r00", "001", "zipx"]);
  const RUTA_LOGIN = /(?:^|[^a-z])(log[-_]?in|sign[-_]?in|signon|log[-_]?on|verif(?:y|ication|icar|icacion)|secure|account|update|password|passwd|wallet|banca|acceso|validar|validacion|actualizar|confirmar|desbloque|recuperar|restablecer|webscr|auth|sso|credential|unlock|suspend|billing)(?:$|[^a-z])/;
  const TEXTO_ACCION = /(?<![a-z])(inicia(?:r)? sesion|ingres(?:a|ar|e)|acced(?:e|er|a)|verific(?:a|ar|que)|confirm(?:a|ar|e)|actualiz(?:a|ar|e)|desbloque(?:a|ar|e)|reactiv(?:a|ar|e)|restablec(?:e|er|a)|recuper(?:a|ar|e)|valid(?:a|ar|e)|pag(?:a|ar|ue)|sign in|log ?in|verify|confirm|update|unlock|restore|reset|pay now)(?![a-z])/;

  const RE_METODO = /(?<![a-z])(?:con|with|via|mediante|usando|using|through)(?: (?:tu|su|your|la|el|una?|cuenta|de|account))* [a-z]/;
  // Enlaces de seguimiento de boletines que no están en la lista de servicios de
  // envío: subdominio típico (click., links., email.) y un código largo.
  const ETIQUETA_RASTREO = new Set("click clicks link links email emails e t trk track tracking go r url mailer news newsletter mkt marketing em ablink lnk redirect rd elink comms".split(" "));
  function pareceRastreador(u, c) {
    if (!c.subdominio || c.oficial) return false;
    return c.subdominio.split(".").some((l) => ETIQUETA_RASTREO.has(l.replace(/\d+$/, ""))) && /[A-Za-z0-9_%-]{20,}/.test(u.pathname + u.search);
  }

  function urlDesdeTexto(t) {
    const s = quitarInvisibles(String(t || "")).trim();
    if (s.length < 4 || s.length > 300) return null;
    const m = /^(?:https?:\/\/)?((?:[a-z0-9\u00a1-\uffff-]+\.)+[a-z\u00a1-\uffff]{2,})(?::\d+)?(?:[/?#][^\s]*)?$/i.exec(s);
    if (!m) return null;
    const host = m[1].toLowerCase();
    try { return new URL("http://" + host).hostname; } catch { return null; }
  }

  function parametros(u) {
    const r = [];
    try { for (const [k, v] of u.searchParams) { r.push([k.toLowerCase(), v]); if (r.length > 100) break; } } catch { /* consulta rota */ }
    return r;
  }
  const pareceUrl = (s) => /^(?:https?:)?\/\/[^\s/]/i.test(s) || /^www\.[a-z0-9-]+\.[a-z]/i.test(s);
  const base64url = (s) => {
    try { return new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))); }
    catch { return ""; }
  };
  const aUrl = (s) => { try { return new URL(/^\/\//.test(s) ? "https:" + s : /^www\./i.test(s) ? "https://" + s : s); } catch { return null; } };

  // En una envoltura puede haber varios parámetros candidatos, incluso
  // repetidos. Se consideran hasta tres destinos distintos por salto.
  function desenvolver(u) {
    const host = u.hostname.replace(/\.+$/, ""), ps = parametros(u);
    const candidatos = (e) => {
      const destinos = new Set();
      for (const [k, v] of ps) {
        if (!e.params.includes(k) || !v) continue;
        let t = v;
        if (e.proofpointV2) t = decodificar(t.replace(/_/g, "/").replace(/-([0-9A-F]{2})/gi, "%$1"));
        if (e.base64) t = base64url(t) || t;
        if (e.bing && /^a1/.test(t)) t = base64url(t.slice(2));
        if (pareceUrl(t)) destinos.add(t);
        if (destinos.size === 3) break;
      }
      return [...destinos];
    };
    for (const e of ENVOLTURAS) {
      if (!e.re.test(host) || (e.path && !e.path.test(u.pathname))) continue;
      let t = null;
      if (e.proofpointV3) { const m = /\/v3\/__(.+?)__;/.exec(decodificar(u.pathname + u.search)); t = m && m[1]; }
      else if (e.cisco) { t = decodificar(u.pathname.split("/").filter(Boolean).pop() || ""); }
      const destinos = e.params ? candidatos(e) : t && pareceUrl(t) ? [t] : [];
      return { tipo: "envoltura", nombre: e.name, destinos };
    }
    for (const e of REDIRECTORES) {
      if (!e.re.test(host) || (e.path && !e.path.test(u.pathname))) continue;
      let t = null;
      if (e.amp) t = "https://" + u.pathname.replace(/^\/amp\/s\//, "");
      else if (e.yahoo) { const m = /\/RU=([^/]+)\//.exec(u.pathname); t = m ? decodificar(m[1]) : null; }
      else if (e.query) t = decodificar(u.search.slice(1));
      const destinos = e.params ? candidatos(e) : t && pareceUrl(t) ? [t] : [];
      if (destinos.length) return { tipo: "redirector", nombre: host, destinos };
    }
    const destinos = [];
    for (const [k, v] of ps) {
      if (!PARAM_REDIR.has(k)) continue;
      let t = v;
      if (!pareceUrl(t) && /^[A-Za-z0-9_-]{16,}={0,2}$/.test(t)) { const d = base64url(t); if (pareceUrl(d)) t = d; }
      if (pareceUrl(t) && !destinos.includes(t)) destinos.push(t);
      if (destinos.length >= 3) break;
    }
    return destinos.length ? { tipo: "parametro", nombre: host, destinos } : null;
  }

  const mencionada = (marca, ctx) => enConjunto(ctx?.marcas, marca) || enConjunto(ctx?.marcasEnlace, marca);

  // Motivo por imitación de marca, según la certeza y lo que dice el correo.
  function motivoImitacion(c, ctx, prefijo = "imitacion-") {
    const im = c.imitacion;
    if (!im) return null;
    // Lo dudoso solo cuenta si el correo habla de esa marca: los nombres cortos o
    // que son palabras corrientes (apple, chase, visa) aparecen en dominios ajenos.
    const exigeMencion = im.fuerza === "debil" || im.tipo === "parecido" ||
      (im.estricto && im.tipo !== "incrustado" && !(im.tipo === "homoglifo" && im.token.length >= 5));
    if (exigeMencion && !mencionada(im.marca, ctx)) return null;
    const mostrar = c.idn ? c.unicode : c.host;
    const datos = { marca: im.marca.nombre, host: mostrar, registrable: c.idn ? registrableUnicode(c) : c.registrable, token: im.token, dice: im.marca.nombre, es: c.idn ? `${c.unicode} (${c.host})` : c.registrable };
    if (im.fuerza === "debil") return hallazgo(prefijo + "nombre", "media", 0.25, datos, { marca: im.marca.id });
    const tabla = { homoglifo: ["critica", 0.85], incrustado: ["alta", 0.7], subdominio: ["alta", 0.65], cebo: ["alta", 0.6], parecido: ["alta", 0.6], "otro-dominio": ["alta", 0.55] };
    const [sev, peso] = tabla[im.tipo];
    if (im.tipo === "incrustado") datos.oficial = im.oficial;
    return hallazgo(prefijo + im.tipo, sev, peso, datos, { marca: im.marca.id });
  }
  const registrableUnicode = (c) => c.registrable.split(".").map(etiquetaUnicode).join(".");

  function revisarHost(u, ctx, hs) {
    const host = u.hostname.toLowerCase();
    const c = clasificarDominio(host);
    const mostrar = c.idn ? `${c.unicode} (${host})` : host;
    if (u.username || u.password) {
      const usuario = recortar(decodificar(u.username), 60);
      hs.push(hallazgo("usuario-en-url", "critica", 0.9, { usuario, host: mostrar, dice: usuario + "@", es: mostrar }));
    }
    if (c.ip) {
      const local = ipPrivada(host);
      hs.push(hallazgo(local ? "ip-local" : "ip", "alta", local ? 0.65 : 0.6, { host }));
      return c;
    }
    if (u.port && !["80", "443"].includes(u.port)) hs.push(hallazgo("puerto", "baja", 0.1, { puerto: u.port, host }));
    if (c.mezcla) hs.push(hallazgo("alfabetos-mezclados", "critica", 0.85, { unicode: c.unicode, host, dice: c.unicode, es: host }));
    const im = motivoImitacion(c, ctx);
    if (im) hs.push(im);
    const tld = c.sufijo.split(".").pop();
    if (c.acortador) hs.push(hallazgo("acortador", "media", 0.2, { host }));
    if (tld === "zip" || tld === "mov") hs.push(hallazgo("tld-archivo", "media", 0.3, { tld, host }));
    else if (!c.oficial && TLD_ABUSO.has(tld)) hs.push(hallazgo("tld-abuso", "baja", 0.1, { tld, host }));
    if (c.privado && c.privado !== "tenant") {
      hs.push(hallazgo("hosting-gratuito", "baja", 0.15, { host }));
    } else if (PUBLICOS.has(host) || FORMULARIOS.some((f) => f.re.test(host) && (!f.path || f.path.test(u.pathname)))) {
      hs.push(hallazgo("formulario-publico", "baja", 0.1, { host }));
    } else if (ALOJAMIENTO.some((re) => re.test(host))) {
      hs.push(hallazgo("alojamiento-archivos", "baja", 0.06, { host }));
    }
    const ultimo = decodificar(u.pathname.split("/").pop() || "").toLowerCase();
    const ext = /\.([a-z0-9-]{1,20})$/.exec(ultimo)?.[1];
    if (ext && EXT_EJECUTABLE_ENLACE.has(ext)) {
      hs.push(hallazgo("descarga-ejecutable", "alta", 0.6, { archivo: recortar(ultimo, 60), ext, host }));
    } else if (ext && EXT_COMPRIMIDO.has(ext) && !c.oficial) {
      hs.push(hallazgo("descarga-comprimido", "baja", 0.15, { archivo: recortar(ultimo, 60), host }));
    }
    const propio = ctx?.registrableRemitente && c.registrable === ctx.registrableRemitente;
    if (!c.oficial && !c.envio && !propio && RUTA_LOGIN.test((u.pathname + " " + (c.subdominio || "")).toLowerCase())) {
      if (u.protocol === "http:") hs.push(hallazgo("ruta-login-sin-cifrar", "media", 0.3, { host }));
      else hs.push(hallazgo("ruta-login", "baja", 0.06, { host }));
    }
    return c;
  }

  // Analiza un enlace. `texto` es lo que ve el usuario; `ctx.marcas`, las marcas
  // de las que habla el correo.
  function analizarEnlace(href, texto = "", ctx = {}) {
    const hs = [];
    const res = { href, destino: null, hostFinal: null, oficial: null, opaco: false, accion: false, hallazgos: hs };
    const u0 = aUrl(quitarInvisibles(String(href || "")).trim());
    if (!u0) return res;
    const esquema = u0.protocol.slice(0, -1).toLowerCase();
    if (esquema !== "http" && esquema !== "https") {
      const e = Object.hasOwn(D.esquemas, esquema) && D.esquemas[esquema];
      // En data: basta con mirar el tipo declarado. No se decodifica el contenido.
      const revisar = esquema !== "data" || /^\s*(?:text\/html|application\/xhtml\+xml|image\/svg\+xml|(?:text|application)\/(?:java|ecma)script)\s*[;,]/i.test(u0.pathname);
      if (e && revisar && !D.esquemasInocuos.includes(esquema)) hs.push(hallazgo("esquema", SEV_DATOS[e[1]] || "alta", e[2], { esquema }));
      res.inocuo = !hs.length;
      return res;
    }
    const textoLimpio = quitarInvisibles(String(texto || "")).replace(/\s+/g, " ").trim();
    const normal = normalizar(textoLimpio);
    const marcasTexto = textoLimpio ? marcasEnTexto(textoLimpio, 300) : new Set();
    const ctxEnlace = { ...ctx, marcasEnlace: marcasTexto };

    // Sigue envolturas y redirecciones hasta 3 niveles. Las "hojas" son los
    // destinos finales: con ellos se compara lo que promete el texto.
    const hojas = [];
    const revisar = (u) => {
      const desde = hs.length;
      const c = revisarHost(u, ctxEnlace, hs);
      let gravedad = 0;
      for (let i = desde; i < hs.length; i++) gravedad = Math.max(gravedad, ORDEN[hs[i].sev]);
      return { u, c, gravedad, opaco: c.envio };
    };
    let pendientes = [u0], nivel = 0, revisadas = 0;
    while (pendientes.length && nivel < 4 && revisadas < 6) {
      const sig = [];
      for (const u of pendientes) {
        revisadas++;
        const actual = revisar(u), c = actual.c;
        const d = desenvolver(u);
        const dentro = d ? d.destinos.map(aUrl).filter((x) => x && /^https?:$/.test(x.protocol)) : [];
        // Los rastreadores de boletines y las marcas no reenvían por un parámetro suelto.
        const seguir = d && (d.tipo !== "parametro" || (!c.envio && !c.oficial));
        if (seguir && dentro.length) {
          if (d.tipo !== "envoltura" && dentro.some((x) => registrable(x.hostname) !== c.registrable)) {
            hs.push(hallazgo("redireccion", "baja", 0.08, { host: u.hostname }));
          }
          sig.push(...dentro);
        } else {
          hojas.push({ ...actual, opaco: c.envio || d?.tipo === "envoltura" });
        }
      }
      pendientes = sig; nivel++;
    }
    for (const u of pendientes.slice(0, 3)) hojas.push(revisar(u));
    // En el aviso interesa el candidato de mayor riesgo, independientemente del orden.
    const hoja = hojas.reduce((a, b) => a.gravedad > b.gravedad ? a : b);
    const mostrarHoja = hoja.c.idn ? hoja.c.unicode : hoja.u.hostname.toLowerCase();
    res.destino = hoja.u.href;
    res.hostFinal = mostrarHoja;
    res.registrableFinal = hoja.c.registrable;
    res.oficial = hoja.c.oficial ? hoja.c.oficial.id : null;
    res.opaco = hojas.some((h) => h.opaco);
    res.envio = hojas.some((h) => h.c.envio);
    res.accion = TEXTO_ACCION.test(normal) || hojas.some((h) => !h.c.oficial && RUTA_LOGIN.test(h.u.pathname.toLowerCase()));
    res.hojas = hojas.map((h) => ({ host: h.u.hostname.toLowerCase(), registrable: h.c.registrable, oficial: h.c.oficial ? h.c.oficial.id : null, envio: h.c.envio, acortador: h.c.acortador }));

    // Texto visible que muestra otra dirección.
    const propio = (c) => !!ctx.registrableRemitente && c.registrable === ctx.registrableRemitente;
    const hostTexto = urlDesdeTexto(textoLimpio);
    if (hostTexto) {
      const ct = clasificarDominio(hostTexto);
      const coincide = hojas.some(({ c }) => c.registrable === ct.registrable || (c.oficial && ct.oficial && mismaMarca(c.oficial, ct.oficial)));
      // No cuenta si el destino no se puede saber (rastreador de boletines), ni si una
      // empresa muestra su propio dominio y enlaza con su sistema de seguimiento.
      // Con dominios de marcas conocidas no hay excepción que valga.
      const disculpa = res.opaco || (!ct.oficial && (propio(ct) || hojas.some((h) => pareceRastreador(h.u, h.c))));
      if (!coincide && !disculpa) {
        hs.push(hallazgo("texto-enganoso", "alta", 0.65, { texto: recortar(textoLimpio, 60), destino: mostrarHoja, dice: recortar(textoLimpio, 60), es: mostrarHoja }));
      }
    } else if (textoLimpio && !res.opaco && !hojas.some(({ c }) => propio(c))) {
      // El texto nombra una marca y pide entrar, pero lleva fuera de la marca.
      // "Inicia sesión con Google" o "Paga con PayPal" nombran un método, no un destino.
      for (const m of marcasTexto) {
        const ok = hojas.some(({ c }) => c.oficial && mismaMarca(c.oficial, m));
        if (!ok && res.accion && !RE_METODO.test(normal)) {
          hs.push(hallazgo("marca-en-texto", "alta", 0.6, { marca: m.nombre, texto: recortar(textoLimpio, 60), destino: mostrarHoja, dice: recortar(textoLimpio, 60), es: mostrarHoja }, { marca: m.id }));
          break;
        }
      }
    }
    return res;
  }

  // --------------------------------------------------------------- remitente
  // No volver a intentar cada sufijo de un bloque largo sin dirección.
  const RE_CORREO = /(?<![a-z0-9._%+-])[a-z0-9._%+-]+@[\p{L}\p{M}\p{N}.-]+\.(?:xn--[a-z0-9-]+|\p{L}{2,})/iu;
  const extraerCorreo = (texto) => RE_CORREO.exec(texto)?.[0] || "";
  // ¿El nombre se presenta como la marca? "Soporte PayPal" sí; "Laura Santander" no.
  function reclamaIdentidad(nombre, menciones) {
    if (!menciones.size) return false;
    let t = " " + normalizar(nombre) + " ";
    t = t.replace(new RegExp(FUENTE_FRASES, "g"), " ");
    for (const [re] of MAYUS) t = t.replace(new RegExp(re.source, "gi"), " ");
    const resto = t.split(/[^a-z0-9]+/).filter(Boolean);
    return resto.every((w) => w.length <= 1 || /^\d+$/.test(w) || PALABRAS_NOMBRE.has(w));
  }

  function hostAscii(dominio) {
    if (/^[a-z0-9.-]+$/.test(dominio)) return dominio;
    try { return new URL("http://" + dominio).hostname; } catch { return dominio; }
  }

  function analizarRemitente({ nombre = "", correo = "" } = {}, ctx = {}) {
    const hs = [];
    const dir = quitarInvisibles(String(correo)).trim().replace(/^<|>$/g, "").toLowerCase();
    const arroba = dir.lastIndexOf("@");
    const usuario = arroba > 0 ? dir.slice(0, arroba) : "";
    const dominio = arroba > 0 ? hostAscii(dir.slice(arroba + 1)) : "";
    const r = { hallazgos: hs, marcas: new Set(), gratuito: false, oficial: null, marcaOficial: null, dominio, registrable: "", correo: dir };
    if (!dominio) return r;
    const nombreLimpio = quitarInvisibles(String(nombre)).replace(/\s+/g, " ").trim();
    const c = clasificarDominio(dominio);
    const gratis = GRATIS.has(dominio) || GRATIS.has(c.registrable);
    r.gratuito = gratis;
    r.registrable = c.registrable;
    r.oficial = c.oficial && !gratis ? c.oficial.nombre : null;
    r.marcaOficial = c.oficial && !gratis ? c.oficial : null;
    const mostrado = nombreLimpio || dir;

    if (BIDI.test(nombre) || (String(nombre).match(INVISIBLES) || []).length >= 2) {
      hs.push(hallazgo("nombre-invisibles", "media", 0.35, { nombre: recortar(nombreLimpio, 60) }));
    }
    const enNombre = extraerCorreo(nombreLimpio).toLowerCase();
    if (enNombre && enNombre !== dir && hostAscii(enNombre.split("@")[1]) !== dominio) {
      hs.push(hallazgo("nombre-con-correo", "alta", 0.6, { mostrado: recortar(enNombre, 60), real: dir, dice: recortar(enNombre, 60), es: dir }));
    }

    const menciones = marcasEnTexto(nombreLimpio, 300);
    const disfrazadas = marcasDisfrazadas(nombreLimpio, 300);
    const reclama = reclamaIdentidad(nombreLimpio, menciones);
    const reclamadas = reclama ? menciones : new Set();
    for (const x of disfrazadas) reclamadas.add(x.marca);
    r.marcas = reclamadas;
    const ctxRem = { marcas: new Set([...(ctx.marcas || []), ...menciones, ...reclamadas]) };

    if (c.mezcla) {
      hs.push(hallazgo("remitente-alfabetos", "critica", 0.85, { unicode: c.unicode, dominio, dice: c.unicode, es: dominio }));
    }
    // El dominio del remitente imita a una marca.
    const im = motivoImitacion(c, ctxRem, "remitente-");
    let imita = false;
    if (im && im.id !== "remitente-nombre") {
      im.datos.dice = mostrado; im.datos.es = dir; im.datos.dominio = c.idn ? c.unicode : dominio;
      hs.push(im); imita = true;
    } else if (im && enConjunto(reclamadas, c.imitacion.marca)) {
      // Dominio que solo "lleva el nombre" y, además, el remitente dice ser la marca.
      hs.push(hallazgo("marca-otro-dominio", "media", 0.3, { marca: c.imitacion.marca.nombre, dominio, dice: mostrado, es: dir }, { marca: c.imitacion.marca.id }));
      imita = true;
    }
    // El nombre escribe la marca con letras cambiadas.
    if (disfrazadas.length && !(c.oficial && !gratis && mismaMarca(c.oficial, disfrazadas[0].marca))) {
      const d = disfrazadas[0];
      hs.push(hallazgo("nombre-disfrazado", "alta", 0.6, { marca: d.marca.nombre, visto: d.visto, dice: d.visto, es: d.marca.nombre }, { marca: d.marca.id }));
    }
    // El nombre dice ser una marca y el dominio no es suyo. No cuenta si el dominio
    // es de esa marca o de otra marca conocida (un banco que habla de Visa).
    if (!imita && reclamadas.size && !disfrazadas.length) {
      const suya = !gratis && c.oficial && enConjunto(reclamadas, c.oficial);
      const deOtraMarca = !gratis && !!c.oficial;
      if (!suya && !deOtraMarca) {
        const m = [...reclamadas][0];
        if (gratis) hs.push(hallazgo("marca-desde-gratuito", "alta", 0.6, { marca: m.nombre, dominio, dice: mostrado, es: dir }, { marca: m.id }));
        else hs.push(hallazgo("marca-otro-dominio", "media", 0.3, { marca: m.nombre, dominio, dice: mostrado, es: dir }, { marca: m.id }));
        imita = true;
      }
    }
    // La marca va en la parte de antes de la arroba de una cuenta gratuita
    // (soporte.paypal@gmail.com).
    if (!imita && gratis && usuario) {
      const trozos = usuario.split(/[._+-]+/).filter(Boolean);
      // "soporte.paypal" o "paypal.alertas2024" sí; "laura.santander" es un apellido.
      const generico = (x) => !x || /^\d+$/.test(x) || PALABRAS_NOMBRE.has(x) || !!segmentar(x);
      const tok = TOKENS.find((k) => k.t.length >= 5 && !k.estricto && !(c.oficial && mismaMarca(c.oficial, k.marca)) &&
        trozos.some((x) => x.includes(k.t) && generico(x.replace(k.t, "").replace(/\d+$/, ""))) &&
        trozos.every((x) => x.includes(k.t) || generico(x.replace(/\d+$/, ""))));
      if (tok && !(enConjunto(menciones, tok.marca) && !reclama)) {
        hs.push(hallazgo("marca-en-usuario", "media", 0.3, { marca: tok.marca.nombre, correo: dir, dice: tok.marca.nombre, es: dir }, { marca: tok.marca.id }));
      }
    }
    // El dominio del remitente se parece al tuyo (fraude del jefe o del proveedor).
    const propio = ctx.propio ? partesDominio(hostAscii(String(ctx.propio).toLowerCase().split("@").pop())) : null;
    if (propio && propio.etiqueta && propio.etiqueta.length >= 4 && !GRATIS.has(propio.registrable) && c.registrable !== propio.registrable && c.etiqueta) {
      const mia = etiquetaUnicode(propio.etiqueta).toLowerCase(), suya = etiquetaUnicode(c.etiqueta).toLowerCase();
      const igual = suya !== mia ? esqueleto(suya, true) === esqueleto(mia, true) : c.sufijo !== propio.sufijo;
      const errata = mia.length >= 5 && aUnaLetra(suya, mia);
      // Tu dominio con una palabra pegada: empresa-pagos.com, empresamx.com.
      const sobra = mia.length < 5 || suya === mia ? null : suya.startsWith(mia) ? suya.slice(mia.length) : suya.endsWith(mia) ? suya.slice(0, -mia.length) : null;
      const conPalabra = sobra != null && sobra.replace(/[-_]/g, "").length >= 2 && sobra.split(/[-_]+/).filter(Boolean).every((x) => segmentar(x));
      const soloTerminacion = suya === mia;
      if (igual || errata || conPalabra) {
        hs.push(hallazgo("remitente-parecido-propio", soloTerminacion ? "media" : "alta", soloTerminacion ? 0.3 : 0.65,
          { dominio: c.idn ? c.unicode : dominio, propio: propio.registrable, dice: propio.registrable, es: c.idn ? c.unicode : c.registrable }));
      }
    }
    // El dominio se parece al de alguien que ya conoces (otra persona de la misma
    // conversación o un remitente en el que confías) sin ser el mismo: así se
    // cuelan en un hilo los fraudes de facturas. No se mira si tú ya confías en
    // esta dirección exacta, ni entre correos gratuitos o dominios de marcas.
    if (Array.isArray(ctx.conocidos) && !ctx.confiable && c.etiqueta && !gratis && !c.oficial && !hs.some((h) => h.id === "remitente-parecido-propio")) {
      const suya = etiquetaUnicode(c.etiqueta).toLowerCase(), vistos = new Set();
      for (const x of ctx.conocidos.slice(0, 600)) {
        const d = typeof x === "string" ? hostAscii(x.toLowerCase().split("@").pop()) : "";
        if (!d || vistos.has(d)) continue;
        vistos.add(d);
        const k = partesDominio(d);
        if (!k.etiqueta || k.registrable === c.registrable || GRATIS.has(k.registrable)) continue;
        const otra = etiquetaUnicode(k.etiqueta).toLowerCase();
        // Misma etiqueta con otra terminación suele ser la misma organización.
        if (otra.length < 5 || otra === suya) continue;
        // Si se ven iguales, el impostor es el que lleva las letras cambiadas («rn»
        // por «m», un 1 por una l): si ese es el conocido, este remitente no paga por él.
        const forma = esqueleto(suya, true), mismaForma = forma === esqueleto(otra, true);
        if (mismaForma ? forma !== suya : otra.length >= 6 && aUnaLetra(suya, otra)) {
          hs.push(hallazgo("remitente-parecido-conocido", "alta", 0.65,
            { dominio: c.idn ? c.unicode : c.registrable, conocido: k.registrable, dice: k.registrable, es: c.idn ? c.unicode : c.registrable }));
          break;
        }
      }
    }
    if (DESECHABLE.has(dominio) || DESECHABLE.has(c.registrable)) {
      hs.push(hallazgo("correo-desechable", "media", 0.3, { dominio }));
    }
    return r;
  }

  // Qué trozos de un texto hay que rodear al enseñarlo «al trasluz», según el
  // motivo: [{ i, n, parece }]. `parece` es la letra a la que imita, "" si es de
  // otro alfabeto y null si solo se señala. `frente` es el texto de la otra fila
  // (hace falta para marcar en qué se diferencian dos dominios casi iguales).
  const DIGRAFOS = [["rn", "m"], ["vv", "w"], ["cl", "d"]];
  function senalar(texto, h, frente) {
    const s = String(texto ?? ""), id = String((h && h.id) || "");
    if (!s || !id) return [];
    const bajo = s.toLowerCase();
    let marcas = [];
    if (/homoglifo$|alfabetos|disfrazad/.test(id)) {
      marcas = disfraces(s).map((d) => ({ i: d.i, n: d.ch.length, parece: d.parece }));
      const token = String(h.datos?.token || "").toLowerCase();
      if (!marcas.length && token && /homoglifo$/.test(id)) {
        // Dos letras que juntas parecen otra: «rn» por «m».
        for (const [par, letra] of DIGRAFOS) {
          if (!bajo.replaceAll(par, letra).includes(token)) continue;
          for (let i = bajo.indexOf(par); i >= 0; i = bajo.indexOf(par, i + 2)) marcas.push({ i, n: 2, parece: letra });
        }
      }
    } else if (frente != null && /parecido/.test(id)) {
      const otro = String(frente).toLowerCase();
      let i = 0, j = 0;
      while (i < bajo.length && i < otro.length && bajo[i] === otro[i]) i++;
      while (j < bajo.length - i && j < otro.length - i && bajo[bajo.length - 1 - j] === otro[otro.length - 1 - j]) j++;
      const n = bajo.length - i - j;
      if (n > 0 && n <= 6) marcas = [{ i, n, parece: null }];
    } else if (frente != null && /^adjunto-(?:doble-extension|web-disfrazada|espacios|bidi)$/.test(id)) {
      const m = /\.[a-z0-9-]{1,20}$/i.exec(s);
      if (m) marcas = [{ i: m.index, n: m[0].length, parece: null }];
    }
    return marcas.sort((a, b) => a.i - b.i);
  }

  // ---------------------------------------------------------------- adjuntos
  const TIPOS = new Map(D.extTipos ?? []);
  const EXT_PELIGROSA = new Set([...D.extPeligrosas, "sct", "wsc", "appinstaller", "rdp", "diagcab", "msp", "hlp", "msixbundle",
    "appxbundle", "inf", "ocx", "iqy", "slk", "xbap", "website", "mjs", "vb", "one", "cab", "url", "desktop", "sh", "py", "class", "elf", "macho", "xapk"]);
  const EXT_SENUELO = new Set([...D.extSenuelo, "docm", "xlsm", "pptm", "odt", "ods", "odp", "csv", "xml", "jpeg", "heic", "webp", "mov", "wav", "txt"]);
  const EXT_HTML = new Set(["htm", "html", "shtml", "xhtml", "mht", "mhtml", "xht"]);
  const EXT_MACROS = new Set(["docm", "xlsm", "pptm", "dotm", "xltm", "potm", "xlsb", "xlam", "ppam", "sldm", "ppsm"]);
  const EXT_OFFICE_VIEJO = new Set(["doc", "xls", "ppt", "rtf", "dot", "xlt", "pps"]);
  const EXT_DISCO = new Set(["iso", "img", "vhd", "vhdx", "dmg"]);
  const EXT_CORREO = new Set(["eml", "msg"]);

  function simularBidi(s) {
    const i = s.search(/[\u202E\u202B\u2067]/);
    const limpio = (x) => x.replace(/[\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C]/g, "");
    return i < 0 ? limpio(s) : s.slice(0, i) + [...limpio(s.slice(i + 1))].reverse().join("");
  }

  // Analiza el NOMBRE de un adjunto (el contenido lo revisa archivo.js si el
  // usuario lo descarga y lo suelta en el analizador).
  function analizarAdjunto(nombre, ctx = {}) {
    const hs = [];
    const crudo = String(nombre || "");
    if (!crudo.trim()) return hs;
    const limpio = quitarInvisibles(crudo).replace(/[\s.]+$/, "").trim();
    // El sufijo real debe quedar visible en la ficha aunque el nombre sea largo.
    const abreviar = (s) => {
      const letras = Array.from(s);
      return letras.length > 70 ? letras.slice(0, 45).join("") + "…" + letras.slice(-24).join("") : s;
    };
    const ver = abreviar(limpio);
    const ext = (/\.([a-z0-9-]{1,20})$/i.exec(limpio)?.[1] || "").toLowerCase();
    const con = (id, sev, peso, datos = {}) => hs.push(hallazgo(id, sev, peso, { archivo: ver, ext, ...datos }, { archivo: limpio }));
    if (BIDI.test(crudo)) {
      const aparenta = recortar(simularBidi(crudo), 60);
      con("adjunto-bidi", "critica", 0.9, { aparenta, dice: aparenta, es: ver });
    } else if (crudo.replace(/[\s.]+$/, "") !== quitarInvisibles(crudo).replace(/[\s.]+$/, "")) {
      con("adjunto-invisibles", "media", 0.3);
    }
    const doble = /\.([a-z0-9]{2,5})[\s._-]*\.([a-z0-9-]{1,20})$/i.exec(limpio);
    const d1 = doble?.[1].toLowerCase(), d2 = doble?.[2].toLowerCase();
    const relleno = /\S( {4,}|_{6,})\.[a-z0-9]{1,8}$/i.exec(limpio);
    // Para enseñarlo: el nombre que se ve a primera vista y el nombre entero,
    // con el relleno de espacios resumido en unos puntos suspensivos.
    const entero = abreviar(limpio.replace(/ {4,}|_{6,}/g, " \u2026 "));
    const aPrimeraVista = (n) => abreviar(limpio.slice(0, n).replace(/[\s._-]+$/, ""));
    if (doble && EXT_SENUELO.has(d1) && EXT_PELIGROSA.has(d2)) {
      con("adjunto-doble-extension", "critica", 0.9, { aparenta: d1, tipo: TIPOS.get(d2) || "", dice: aPrimeraVista(limpio.length - d2.length - 1), es: entero });
    } else if (doble && EXT_SENUELO.has(d1) && d1 !== d2 && (EXT_HTML.has(d2) || d2 === "svg")) {
      con("adjunto-web-disfrazada", "alta", 0.65, { aparenta: d1, dice: aPrimeraVista(limpio.length - d2.length - 1), es: entero });
    } else if (relleno) {
      con("adjunto-espacios", "alta", 0.65, { dice: aPrimeraVista(relleno.index + 1), es: entero });
    } else if (EXT_PELIGROSA.has(ext)) {
      con(EXT_DISCO.has(ext) ? "adjunto-disco" : "adjunto-ejecutable", "alta", EXT_DISCO.has(ext) ? 0.6 : 0.7, { tipo: TIPOS.get(ext) || "" });
    } else if (EXT_HTML.has(ext)) {
      con("adjunto-html", "alta", 0.55);
    } else if (ext === "svg") {
      con("adjunto-svg", "alta", 0.55);
    }
    if (EXT_MACROS.has(ext)) con("adjunto-macros", "media", 0.35);
    else if (EXT_OFFICE_VIEJO.has(ext)) con("adjunto-office-antiguo", "baja", 0.12);
    else if (EXT_CORREO.has(ext)) con("adjunto-correo", "baja", 0.1);
    else if (EXT_COMPRIMIDO.has(ext) && ext !== "cab") {
      if (ctx.mencionaClave) con("adjunto-comprimido-clave", "alta", 0.55);
      else con("adjunto-comprimido", "baja", 0.12);
    }
    if (ctx.facturas && (EXT_COMPRIMIDO.has(ext) || EXT_DISCO.has(ext)) && !ctx.mencionaClave) con("adjunto-senuelo", "media", 0.3);
    return hs;
  }

  // ------------------------------------------------------------------- texto
  const compilar = (pats, banderas = "g") => new RegExp(`(?<![a-z0-9])(?:${pats.join("|")})(?![a-z0-9])`, banderas);
  const REGLAS = D.reglas.map((r) => ({
    ...r, re: compilar(r.patrones),
    conAmenaza: r.conAmenazaDeCuenta && compilar([...r.patrones, ...r.conAmenazaDeCuenta]),
  }));
  const RE_NEGACION = compilar(D.negaciones);
  const RE_CLAVE_COMPRIMIDO = /(?<![a-z])(?:contrasena|clave|password|pass|pwd|passcode|codigo)(?: (?:del|de la|de los|para (?:abrir|descomprimir)(?: el| la)?) (?:archivo|zip|documento|adjunto|pdf|rar|comprimido|factura))?\s*(?:es|is|:|=)\s*["'«“]?[a-z0-9!@#$%^&*._-]{3,32}|protegid[oa] con contrasena|password[- ]protected|encrypted (?:file|archive|zip|attachment)/;
  const RE_TELEFONO = /(?<![\d])(?:\+?\d{1,3}[ .-]?)?(?:\(\d{2,4}\)|\d{2,4})[ .-]?\d{3,4}[ .-]?\d{4}(?![\d])/;
  const RE_LLAMAR = /(?<![a-z])(?:llam[ae]|llamar|comunic[ae]|comunicarse|marca|marque|call|dial|contact us at|tel(?:efono)?\.?:?|phone:?) .{0,40}\d{3}/;
  const RE_MFA = /(?<![a-z])(?:mfa|2fa|doble factor|dos factores|autenticacion|autenticador|authenticator|two[- ]factor|multi[- ]factor|reautentic[a-z]*|re-?authenticate)(?![a-z])/;
  const RE_FACTURA = /(?<![a-z])(?:factura|invoice|comprobante|pago|payment|remittance|orden de compra|purchase order|cotizacion|quotation|estado de cuenta|recibo|receipt)(?![a-z])/;
  const RE_MENSAJERIA = /(?<![a-z])(?:whatsapp|telegram|wa\.me|t\.me)(?![a-z])/;
  const RE_CRIPTO = /\b(?:bitcoins?|btc|ethereum|eth|usdt|cripto(?:monedas?)?|crypto(?:currenc(?:y|ies))?|wallets?|carteras?|monederos?)\b/i;
  const LETRA = "\\p{Script=Latin}\\p{Script=Cyrillic}\\p{Script=Greek}";
  const RE_INVISIBLE_ENTRE = new RegExp(`[${LETRA}][\\u034F\\u115F\\u1160\\u17B4\\u17B5\\u180B-\\u180F\\u200B-\\u200D\\u2060-\\u2064\\u3164\\uFEFF\\uFFA0]+(?=[${LETRA}])`, "gu");

  function clabeValida(d) {
    const p = [3, 7, 1];
    let s = 0;
    for (let i = 0; i < 17; i++) s += (Number(d[i]) * p[i % 3]) % 10;
    return (10 - (s % 10)) % 10 === Number(d[17]);
  }
  function ibanValido(s) {
    const t = s.replace(/\s/g, "").toUpperCase();
    if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(t)) return false;
    const r = (t.slice(4) + t.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
    let m = 0;
    for (const ch of r) m = (m * 10 + Number(ch)) % 97;
    return m === 1;
  }

  function analizarTexto(asunto = "", cuerpo = "") {
    const hs = [];
    const asuntoCrudo = String(asunto);
    const crudo = (asuntoCrudo + "\n" + String(cuerpo)).slice(0, 60000);
    const t = normalizar(crudo.replace(/[\n\r]+/g, " . "));
    // La negación incluye su verbo («never share»), pero su alcance termina
    // al cambiar de oración o introducir una salvedad («pero», «but»).
    const cortes = [0];
    for (const m of t.matchAll(/[.!?;:]\s|\b(?:pero|sin embargo|but|however)\b/g)) cortes.push(m.index + m[0].length);
    const oracion = (i) => { let lo = 0, hi = cortes.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (cortes[mid] <= i) lo = mid; else hi = mid - 1; } return lo; };
    const negadas = new Map();
    for (const m of t.matchAll(RE_NEGACION)) {
      const o = oracion(m.index);
      if (!negadas.has(o)) negadas.set(o, m.index);
    }
    const visto = {};
    for (const r of REGLAS) {
      let n = 0, ejemplo = null;
      // Actualizar un perfil es rutinario salvo que se alegue un bloqueo.
      const re = r.conAmenaza && visto["account-threat"] ? r.conAmenaza : r.re;
      re.lastIndex = 0;
      for (let m, vueltas = 0; (m = re.exec(t)) && vueltas < 50; vueltas++) {
        if (m[0] === "") { re.lastIndex++; continue; }
        if (r.neg) {
          const o = oracion(m.index);
          if (negadas.has(o) && negadas.get(o) <= m.index) {
            // Una regla de varias palabras puede alcanzar la siguiente frase.
            // Reanudar allí evita perder una petición independiente.
            re.lastIndex = cortes[o + 1] ?? t.length;
            continue;
          }
        }
        n++; ejemplo ??= m[0];
      }
      if (!n) continue;
      visto[r.id] = n;
      const peso = Math.min(r.max, r.w + r.per * (n - 1));
      hs.push(hallazgo("texto-" + r.id, SEV_DATOS[r.sev] || "baja", peso, { regla: r.id, ejemplo: recortar(ejemplo, 60), veces: n }, { cat: r.cat }));
    }
    // Datos para transferir dinero.
    const senales = { clabe: false, iban: false, cartera: false };
    const digitos = crudo.match(/(?<!\d)\d{3}[ -]?\d{3}[ -]?\d{11}[ -]?\d(?!\d)|(?<!\d)\d{18}(?!\d)/g) || [];
    if (digitos.some((x) => clabeValida(x.replace(/\D/g, "")))) {
      senales.clabe = true;
      hs.push(hallazgo("cuenta-clabe", "media", 0.2, {}, { cat: "scam" }));
    }
    if ((crudo.match(/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?\b/g) || []).some(ibanValido)) {
      senales.iban = true;
      hs.push(hallazgo("cuenta-iban", "media", 0.2, {}, { cat: "scam" }));
    }
    if (/\b(?:bc1[ac-hj-np-z02-9]{25,60}|[13][a-km-zA-HJ-NP-Z1-9]{25,34}|0x[a-fA-F0-9]{40}|T[1-9A-HJ-NP-Za-km-z]{33})\b/.test(crudo) && RE_CRIPTO.test(crudo)) {
      senales.cartera = true;
      hs.push(hallazgo("cartera-cripto", "media", 0.3, {}, { cat: "scam" }));
    }
    // Texto disfrazado para burlar filtros (y a las personas).
    const invisibles = (crudo.match(RE_INVISIBLE_ENTRE) || []).length;
    if (invisibles >= 4) hs.push(hallazgo("texto-invisibles", "media", 0.3, { veces: invisibles }, { cat: "phishing" }));
    let mezcladas = 0, ejemploMezcla = null, enAsunto = false;
    for (const w of crudo.slice(0, 20000).match(/[\p{L}\p{M}\p{N}]{4,40}/gu) || []) {
      if (/^[\x00-\x7F]+$/.test(w) || !mezclaSospechosa(w)) continue;
      mezcladas++; ejemploMezcla ??= w;
      if (asuntoCrudo.includes(w)) enAsunto = true;
      if (mezcladas >= 20) break;
    }
    if (mezcladas) {
      const [sev, peso] = enAsunto ? ["alta", 0.5] : mezcladas >= 2 ? ["media", 0.3] : ["baja", 0.15];
      hs.push(hallazgo("texto-alfabetos", sev, peso, { ejemplo: recortar(ejemploMezcla, 40), veces: mezcladas }, { cat: "phishing" }));
    }
    const disfrazadas = marcasDisfrazadas(crudo);
    if (disfrazadas.length) {
      const d = disfrazadas[0];
      hs.push(hallazgo("marca-disfrazada", "alta", 0.55, { marca: d.marca.nombre, visto: d.visto, dice: d.visto, es: d.marca.nombre }, { cat: "phishing", marca: d.marca.id }));
    }
    if (BIDI.test(asuntoCrudo)) hs.push(hallazgo("asunto-bidi", "media", 0.35, {}, { cat: "phishing" }));
    const letras = asuntoCrudo.match(/\p{L}/gu) || [];
    if (letras.length >= 12 && letras.filter((ch) => ch === ch.toUpperCase() && ch !== ch.toLowerCase()).length / letras.length >= 0.8) {
      hs.push(hallazgo("asunto-mayusculas", "baja", 0.1, {}, { cat: "spam" }));
    }
    if (/[!¡]{3,}|[?¿]{3,}|\${3,}/.test(asuntoCrudo)) hs.push(hallazgo("asunto-signos", "baja", 0.08, {}, { cat: "spam" }));
    return {
      hallazgos: hs, visto, disfrazadas,
      mencionaClave: RE_CLAVE_COMPRIMIDO.test(t),
      telefono: RE_TELEFONO.test(crudo) && RE_LLAMAR.test(t), mfa: RE_MFA.test(t), facturas: RE_FACTURA.test(t), mensajeria: RE_MENSAJERIA.test(t),
      cripto: RE_CRIPTO.test(crudo), letras: (t.match(/[a-z]/g) || []).length, ...senales,
    };
  }

  // ------------------------------------------------------------ veredicto
  const NIVELES = ["sin-alertas", "precaucion", "sospechoso", "peligroso"];
  const RECLAMOS = new Set(["marca-desde-gratuito", "marca-otro-dominio", "marca-en-usuario", "correo-desechable"]);

  // correo = { remitente: {nombre, correo}, asunto, cuerpo, enlaces: [{href, texto}],
  //            adjuntos: [nombre], imagenes?, formularios?: {total, clave},
  //            propio?: "tu@dominio", confiable?: bool,
  //            conocidos?: ["otra@direccion", ...] (la conversación y tus remitentes de confianza) }
  function analizarCorreo(correo) {
    // Lo que llega viene de una página web: nada de fiarse de los tipos.
    const e0 = correo && typeof correo === "object" ? correo : {};
    const texto0 = (x) => (typeof x === "string" ? x : x == null ? "" : String(x));
    const remitente = e0.remitente && typeof e0.remitente === "object" ? { nombre: texto0(e0.remitente.nombre), correo: texto0(e0.remitente.correo) } : { nombre: "", correo: "" };
    const asunto = texto0(e0.asunto), cuerpo = texto0(e0.cuerpo);
    const enlaces = (Array.isArray(e0.enlaces) ? e0.enlaces : []).filter((x) => x && typeof x === "object" && x.href != null).map((x) => ({ href: texto0(x.href), texto: texto0(x.texto) }));
    const adjuntos = (Array.isArray(e0.adjuntos) ? e0.adjuntos : []).filter((x) => typeof x === "string" && x.trim());
    const imagenes = Number(e0.imagenes) || 0;
    const formularios = e0.formularios && typeof e0.formularios === "object" ? e0.formularios : null;
    const propio = typeof e0.propio === "string" && e0.propio.includes(".") ? e0.propio : null;
    const confiable = e0.confiable === true;
    const conocidos = (Array.isArray(e0.conocidos) ? e0.conocidos : []).filter((x) => typeof x === "string" && x.includes("."));
    const ctx = { marcas: marcasEnTexto(`${remitente.nombre || ""}\n${asunto}\n${String(cuerpo).slice(0, 8000)}`), propio, conocidos, confiable };
    const todos = [];
    let fallos = 0;
    const seguro = (f, alt) => { try { return f(); } catch { fallos++; return alt; } };

    const rem = seguro(() => analizarRemitente(remitente, ctx), { hallazgos: [], marcas: new Set(), gratuito: false, oficial: null, marcaOficial: null, dominio: "", registrable: "", correo: "" });
    todos.push(...rem.hallazgos.map((h) => ({ ...h, grupo: "remitente" })));
    ctx.registrableRemitente = rem.gratuito ? null : rem.registrable;
    // La marca con la que se presenta el remitente: por su dominio o por su nombre.
    const identidad = rem.marcaOficial || [...rem.marcas][0] || null;

    const texto = seguro(() => analizarTexto(asunto, cuerpo), { hallazgos: [], visto: {}, disfrazadas: [] });
    const v = texto.visto;
    const pideDatos = !!(v["credential-request"] || v["mailbox-quota"]);
    const presiona = !!(v["urgency"] || v["account-threat"]);

    // Enlaces: un motivo por tipo, con el peso más alto y algo más si se repite.
    const porId = new Map(), riesgos = [], vistos = new Set(), dominios = new Set();
    let ajenos = 0, analizados = 0;
    for (const e of enlaces.slice(0, 300)) {
      const clave = e.href + "\u0000" + (e.texto || "");
      if (vistos.has(clave)) continue;
      vistos.add(clave);
      const r = seguro(() => analizarEnlace(e.href, e.texto || "", ctx), null);
      if (!r || (!r.destino && !r.hallazgos.length)) continue;
      analizados++;
      const hs = r.hallazgos;
      if (r.destino) {
        const coherente = r.hojas.every((h) => h.oficial || h.envio || (ctx.registrableRemitente && h.registrable === ctx.registrableRemitente));
        if (!coherente) { ajenos++; for (const h of r.hojas) if (!h.oficial && !h.envio) dominios.add(h.registrable); }
        // El remitente se presenta como una marca y el botón de acción lleva a un
        // sitio que no es de esa marca ni del propio remitente.
        if (identidad && r.accion && !r.opaco && !coherente && !r.hojas.some((h) => h.oficial && mismaMarca(POR_ID.get(h.oficial), identidad)) &&
            !hs.some((h) => h.id === "marca-en-texto" || h.id === "texto-enganoso")) {
          const fuerte = !rem.marcaOficial;
          const t = recortar(quitarInvisibles(String(e.texto || "")).replace(/\s+/g, " ").trim(), 60);
          hs.push(hallazgo("enlace-fuera-de-marca", fuerte ? "alta" : "media", fuerte ? 0.55 : 0.3, { marca: identidad.nombre, texto: t, destino: r.hostFinal, dice: t || identidad.nombre, es: r.hostFinal }, { marca: identidad.id }));
        }
      }
      let peor = null;
      for (const h of hs) {
        if (!peor || ORDEN[h.sev] > ORDEN[peor.sev] || (ORDEN[h.sev] === ORDEN[peor.sev] && h.peso > peor.peso)) peor = h;
        const prev = porId.get(h.id);
        if (!prev) porId.set(h.id, { ...h, grupo: "enlaces", veces: 1 });
        else { prev.veces++; if (h.peso > prev.peso) Object.assign(prev, { ...h, veces: prev.veces, grupo: "enlaces" }); }
      }
      if (peor && ORDEN[peor.sev] >= ORDEN.media) {
        riesgos.push({ href: e.href, texto: recortar(String(e.texto || "").trim(), 80), sev: peor.sev, motivo: peor.id, destino: r.hostFinal, hallazgos: hs.slice().sort((a, b) => ORDEN[b.sev] - ORDEN[a.sev] || b.peso - a.peso) });
      }
    }
    // Repetir una señal leve (300 enlaces de seguimiento de un boletín) no la vuelve grave.
    for (const h of porId.values()) {
      if (ORDEN[h.sev] >= ORDEN.media) h.peso = Math.min(0.95, h.peso + 0.05 * Math.min(3, h.veces - 1));
      todos.push(h);
    }
    if (dominios.size > 15) todos.push(hallazgo("muchos-dominios", "baja", 0.15, { n: dominios.size }, { grupo: "enlaces" }));

    for (const nombre of adjuntos.slice(0, 50)) {
      todos.push(...seguro(() => analizarAdjunto(nombre, { mencionaClave: texto.mencionaClave, facturas: texto.facturas }), []).map((h) => ({ ...h, grupo: "adjuntos" })));
    }
    if (formularios && formularios.clave) todos.push(hallazgo("formulario-clave", "critica", 0.85, {}, { grupo: "enlaces" }));
    else if (formularios && formularios.total) todos.push(hallazgo("formulario", "media", 0.4, {}, { grupo: "enlaces" }));
    if (imagenes > 0 && (texto.letras || 0) < 60 && ajenos > 0 && !rem.marcaOficial && (ctx.marcas.size > 0 || rem.gratuito)) {
      todos.push(hallazgo("solo-imagen", "media", 0.3, {}, { grupo: "texto", cat: "phishing" }));
    }

    todos.push(...texto.hallazgos.map((h) => ({ ...h, grupo: "texto" })));

    // -------- Combinaciones: señales que juntas dicen mucho más que sueltas.
    const hay = (grupo, minimo) => todos.some((h) => h.grupo === grupo && ORDEN[h.sev] >= ORDEN[minimo]);
    const enlaceMalo = hay("enlaces", "alta");
    const enlaceDudoso = hay("enlaces", "media");
    const remitenteMalo = hay("remitente", "media");
    const adjuntoMalo = hay("adjuntos", "alta");
    const combo = (id, sev, peso, datos = {}) => todos.push(hallazgo(id, sev, peso, datos, { grupo: "combos" }));
    const cuenta = texto.clabe || texto.iban;
    const dinero = !!(v["gift-cards"] || v["wire-urgent"] || v["bank-change"]);
    const marcaAjena = [...ctx.marcas].find((m) => !(rem.marcaOficial && mismaMarca(rem.marcaOficial, m)));

    if (pideDatos && (enlaceMalo || hay("remitente", "alta"))) combo("combo-credenciales", "critica", 0.8);
    else if (pideDatos && remitenteMalo) combo("combo-credenciales", "alta", 0.6);
    else if ((pideDatos || v["login-prompt"]) && presiona && ajenos > 0 && !rem.marcaOficial) combo("combo-urgencia", "media", 0.4);
    if (!rem.marcaOficial && marcaAjena && ajenos > 0 && enlaceDudoso && (pideDatos || presiona || v["payment-pending"] || v["package-problem"]) &&
        !todos.some((h) => h.id === "combo-credenciales")) {
      combo("combo-marca", "alta", 0.5, { marca: marcaAjena.nombre });
    }
    if (v["sextortion"] && (texto.cartera || v["sextortion"] >= 3)) combo("combo-sextorsion", "critica", 0.85);
    if ((v["bec-availability"] || v["bec-secrecy"]) && dinero) combo("combo-jefe", "alta", 0.6);
    else if (dinero && rem.gratuito) combo("combo-pago", v["gift-cards"] ? "alta" : "media", v["gift-cards"] ? 0.55 : 0.3);
    if (v["bank-change"] && cuenta) combo("combo-cuenta-nueva", "critica", 0.8);
    else if (v["wire-urgent"] && cuenta) combo("combo-transferencia", "alta", 0.55);
    if ((v["lottery"] || v["inheritance"] || v["gov-benefit"]) && v["advance-fee"]) combo("combo-anticipo", "alta", 0.6);
    if (!rem.marcaOficial && ((v["tech-support"] && (v["call-to-cancel"] || texto.telefono)) ||
        (v["call-to-cancel"] && texto.telefono && (v["payment-pending"] || marcaAjena)))) combo("combo-soporte", "alta", 0.6);
    if (v["qr-code"] && (pideDatos || texto.mfa || presiona) && !rem.marcaOficial) combo("combo-qr", "alta", 0.55);
    if (v["tax-scam"] && !rem.marcaOficial && (enlaceDudoso || hay("adjuntos", "media") ||
        (ajenos > 0 && (pideDatos || presiona || v["payment-pending"])))) combo("combo-fiscal", "media", 0.45);
    if ((v["package-problem"] || v["package-fee"]) && !rem.marcaOficial && ajenos > 0) combo("combo-paquete", v["package-fee"] ? "alta" : "media", v["package-fee"] ? 0.55 : 0.4);
    if (v["investment"] && (texto.cripto || texto.mensajeria)) combo("combo-inversion", "alta", 0.5);
    if (v["job-scam"] && (v["advance-fee"] || texto.mensajeria)) combo("combo-empleo", "alta", 0.5);
    if (v["fast-loan"] && v["advance-fee"]) combo("combo-prestamo", "alta", 0.5);
    if (v["romance"] && (dinero || v["advance-fee"])) combo("combo-romance", "alta", 0.5);
    if (v["charity"] && (texto.cartera || dinero)) combo("combo-caridad", "media", 0.45);
    if (v["utility-cut"] && !rem.marcaOficial && ajenos > 0) combo("combo-servicio", "media", 0.45);

    // -------- Remitente de confianza: se callan el texto y los reclamos de nombre,
    // pero nunca los enlaces ni los adjuntos.
    let lista = todos;
    if (confiable) lista = todos.filter((h) => h.grupo === "enlaces" || h.grupo === "adjuntos" || (h.grupo === "remitente" && !RECLAMOS.has(h.id)));

    // -------- Puntuación: "O" ruidoso de los pesos, con topes por tipo de señal.
    // Un remitente con dominio oficial y enlaces coherentes rebaja lo que diga el
    // texto: los avisos reales de un banco también hablan de contraseñas.
    const miDominio = propio ? partesDominio(hostAscii(String(propio).toLowerCase().split("@").pop())).registrable : "";
    const interno = !!miDominio && !rem.gratuito && rem.registrable === miDominio && !GRATIS.has(miDominio);
    const atenuar = (!!rem.marcaOficial || interno) && !enlaceDudoso && !hay("adjuntos", "media") && !hay("remitente", "media") && (ajenos === 0 || !pideDatos);
    const prod = (hs, factor = 1) => hs.reduce((p, h) => p * (1 - Math.max(0, Math.min(0.99, h.peso * factor))), 1);
    const spam = lista.filter((h) => h.cat === "spam");
    const soloTexto = lista.filter((h) => h.grupo === "texto" && h.cat !== "spam");
    const resto = lista.filter((h) => h.grupo !== "texto");
    const f = atenuar ? 0.4 : 1;
    const pSpam = 1 - Math.min(0.3, 1 - prod(spam, f));
    const pTexto = 1 - Math.min(resto.length ? 0.9 : 0.6, 1 - prod(soloTexto, f));
    const riesgo = 1 - pSpam * pTexto * prod(resto);
    const puntos = Math.round(riesgo * 100);
    let nivel = puntos >= 70 ? "peligroso" : puntos >= 40 ? "sospechoso" : puntos >= 20 ? "precaucion" : "sin-alertas";
    // Un motivo grave manda sobre la suma, salvo que venga solo del texto de un
    // remitente oficial sin nada raro alrededor.
    const cuentan = atenuar ? lista.filter((h) => h.grupo !== "texto") : lista;
    const maxSev = cuentan.reduce((m, h) => Math.max(m, ORDEN[h.sev]), 0);
    if (maxSev >= ORDEN.critica) nivel = "peligroso";
    else if (maxSev >= ORDEN.alta && NIVELES.indexOf(nivel) < 2) nivel = "sospechoso";
    lista.sort((a, b) => ORDEN[b.sev] - ORDEN[a.sev] || b.peso - a.peso);

    const grave = lista.some((h) => (h.grupo === "enlaces" || h.grupo === "adjuntos") && ORDEN[h.sev] >= ORDEN.alta) ||
      lista.some((h) => h.grupo === "remitente" && !RECLAMOS.has(h.id) && ORDEN[h.sev] >= ORDEN.alta);
    return {
      version: 2, nivel, puntos, hallazgos: lista, enlacesRiesgo: riesgos,
      remitente: { correo: rem.correo, dominio: rem.dominio, registrable: rem.registrable, oficial: rem.oficial, gratuito: rem.gratuito },
      cuenta: { enlaces: analizados, ajenos, adjuntos: adjuntos.length, fallos },
      confiable: !!confiable, // Confiar calla los avisos por el texto; no se ofrece si hay algo grave.
      puedeConfiar: !confiable && !!rem.correo && !grave && nivel !== "sin-alertas" && nivel !== "peligroso",
    };
  }

  const api = {
    VERSION: 2, NIVELES, ORDEN,
    analizarCorreo, analizarEnlace, analizarRemitente, analizarAdjunto, analizarTexto, extraerCorreo,
    clasificarDominio, marcasEnTexto, marcasDisfrazadas, partesDominio, esqueleto, disfraces, senalar, punycodeDecodificar,
  };
  globalThis.CentinelaCorreo = Object.freeze(api);
})();
