// Centinela — motor de Correo seguro.
// Analiza un correo ya abierto (remitente, enlaces, nombres de adjuntos y texto)
// y devuelve un veredicto con sus motivos. Todo ocurre en el navegador: no hace
// peticiones de red, no guarda nada y no usa eval. Los datos (marcas, listas y
// reglas) están en datos.js.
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
  // Texto normalizado para las reglas: sin invisibles, sin acentos, minúsculas.
  const normalizar = (s) =>
    sinAcentos(quitarInvisibles(s)).toLowerCase().replace(/[\s\u00A0\u2000-\u200A\u3000]+/g, " ").trim();
  const recortar = (s, n = 80) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

  const PESO = { critica: 0.9, alta: 0.6, media: 0.3, baja: 0.12, info: 0 };
  const ORDEN = { critica: 4, alta: 3, media: 2, baja: 1, info: 0 };
  const SEV_DATOS = { critical: "critica", high: "alta", medium: "media", low: "baja" };
  const hallazgo = (id, sev, titulo, detalle, peso = PESO[sev], extra = {}) =>
    ({ id, sev, titulo, detalle, peso, ...extra });

  // Distancia de edición (con transposiciones) acotada: devuelve tope+1 si se pasa.
  function distancia(a, b, tope = 3) {
    if (Math.abs(a.length - b.length) > tope) return tope + 1;
    const m = a.length, n = b.length;
    let p2 = null, p1 = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const fila = [i];
      let minimo = i;
      for (let j = 1; j <= n; j++) {
        const c = a[i - 1] === b[j - 1] ? 0 : 1;
        let v = Math.min(p1[j] + 1, fila[j - 1] + 1, p1[j - 1] + c);
        if (p2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, p2[j - 2] + 1);
        fila.push(v);
        if (v < minimo) minimo = v;
      }
      if (minimo > tope) return tope + 1;
      p2 = p1; p1 = fila;
    }
    return p1[n];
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
  // Esqueleto: forma que "se ve igual". Los dígrafos (rn→m, vv→w, cl→d) solo se
  // aplican al comparar con marcas largas (auditoría, punto 4).
  function esqueleto(s, digrafos = false) {
    let t = "";
    for (const ch of quitarInvisibles(s).normalize("NFKC")) t += CONFUSABLES.get(ch) ?? ch;
    t = sinAcentos(t).toLowerCase();
    let u = "";
    for (const ch of t) u += CONFUSABLES.get(ch) ?? ch;
    return digrafos ? u.replace(/rn|vv|cl/g, (x) => (x === "rn" ? "m" : x === "vv" ? "w" : "d")) : u;
  }

  // ------------------------------------------------------ dominios y sufijos
  const SUF2 = new Set(D.sufijos2);
  const CC_TODOS = new Set(D.cctldTodos);
  const PRIVADOS = new Map();
  for (const [tipo, lista] of Object.entries(D.sufijosPrivados)) for (const s of lista) PRIVADOS.set(s, tipo);
  const PUBLICOS = new Set(D.contenidoPublico);
  const GRATIS = new Set(D.correoGratis);
  const DESECHABLE = new Set(D.correoDesechable);
  const ACORTADORES = new Set(D.acortadores);
  const ENVIO_MASIVO = new Set(D.envioMasivo);
  const TLD_ABUSO = new Set(D.tldAbusoAlto);
  const PALABRAS_HOST = new Set(D.palabrasHost);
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
  const terminaEn = (host, dom) => host === dom || host.endsWith("." + dom);

  // ----------------------------------------------------------------- marcas
  const MARCAS = D.marcas;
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
      TOKENS.push({ marca: m, t: limpio, estricto, parecido: t[0] !== "=" && t[0] !== "~" && limpio.length >= 5, sk: esqueleto(limpio) });
    }
  }
  TOKENS.sort((a, b) => b.t.length - a.t.length);
  const grupo = (m) => m.grupo || m.id;
  const mismaMarca = (a, b) => !!a && !!b && grupo(a) === grupo(b);
  // Palabras reales que quedan a una letra de una marca (evita falsos positivos).
  const PALABRAS_COMUNES = new Set(["email", "emails", "paypay", "goggles", "netflixx", "booking", "tiktak", "skype", "amazona"]);

  const PESO_IMITACION = { homoglifo: 6, "marca-en-subdominio": 5, parecido: 4, "marca-con-palabra": 4, "otro-dominio": 3, "contiene-marca": 2 };

  // Clasifica un host: oficial de una marca, contenido de usuarios de una marca,
  // o posible imitación (y de qué tipo).
  function clasificarDominio(hostCrudo) {
    const p = partesDominio(hostCrudo);
    const r = { ...p, unicode: p.host, idn: false, mezcla: false, oficial: null, variante: false, contenidoDe: null, imitacion: null };
    if (!p.host || p.ip) return r;
    const etiquetas = p.host.split(".");
    if (etiquetas.some((e) => e.startsWith("xn--"))) {
      r.idn = true;
      r.unicode = etiquetas.map(etiquetaUnicode).join(".");
      r.mezcla = r.unicode.split(".").some(mezclaSospechosa);
    }
    // Contenido de usuarios o infraestructura de una marca (sites.google.com, *.sharepoint.com…).
    for (let i = 0; i < etiquetas.length - 1; i++) {
      const c = CONTENIDO.get(etiquetas.slice(i).join("."));
      if (c) { r.contenidoDe = c.marca; break; }
    }
    if (!r.contenidoDe) {
      for (let i = 0; i < etiquetas.length - 1; i++) {
        const m = OFICIAL.get(etiquetas.slice(i).join("."));
        if (m) { r.oficial = m; return r; }
      }
      // Variante de país de una marca con dominios por país (amazon.de, paypal.cl).
      const candidatas = ETIQUETA_MARCA.get(p.etiqueta);
      const sufijoPais = /^(?:(?:com|co|org|net|gob|gov)\.)?[a-z]{2}$/.test(p.sufijo) && !TLD_ABUSO.has(p.sufijo.split(".").pop());
      if (candidatas && sufijoPais && !p.privado) {
        const m = candidatas.find((x) => x.ccTld);
        if (m) { r.oficial = m; r.variante = true; return r; }
      }
    }
    if (!p.etiqueta) return r;

    const etiqueta = etiquetaUnicode(p.etiqueta).toLowerCase();
    const partes = etiqueta.split(/[-_]+/).filter(Boolean);
    const sub = p.subdominio ? p.subdominio.split(".").flatMap((s) => etiquetaUnicode(s).toLowerCase().split(/[-_]+/)) : [];
    const sk = esqueleto(etiqueta), sk2 = esqueleto(etiqueta, true);
    let mejor = null;
    const proponer = (tok, tipo, extra = {}) => {
      if (r.contenidoDe && mismaMarca(r.contenidoDe, tok.marca) && tipo !== "homoglifo") return;
      const v = PESO_IMITACION[tipo];
      if (!mejor || v > PESO_IMITACION[mejor.tipo] || (v === PESO_IMITACION[mejor.tipo] && tok.t.length > mejor.token.length)) {
        mejor = { marca: tok.marca, tipo, token: tok.t, ...extra };
      }
    };
    for (const tok of TOKENS) {
      const { t, estricto } = tok;
      if (tok.marca.excluir?.some((x) => etiqueta.includes(x))) continue;
      // 1. Homoglifo: se ve igual que la marca pero no es la marca.
      if (etiqueta !== t && (sk === tok.sk || (t.length >= 5 && sk2 === tok.sk)) && (!estricto || t.length >= 3)) {
        proponer(tok, "homoglifo"); continue;
      }
      if (partes.length > 1 && t.length >= 4 && partes.some((x) => x !== t && (esqueleto(x) === tok.sk))) {
        proponer(tok, "homoglifo"); continue;
      }
      // 2. Marca en el subdominio de un dominio ajeno (paypal.com.cuenta-segura.ru).
      if (sub.length && sub.some((x) => (estricto ? x === t : x === t || (t.length >= 5 && x.includes(t))))) {
        proponer(tok, "marca-en-subdominio");
      }
      // 3. El nombre exacto de la marca con otro dominio (paypal.xyz, paypal.github.io).
      if (etiqueta === t) {
        if (estricto && !TLD_ABUSO.has(p.sufijo.split(".").pop()) && !p.privado) continue;
        proponer(tok, p.privado ? "marca-en-subdominio" : "otro-dominio");
        continue;
      }
      // 4. Marca + palabra de cebo (paypal-seguridad.com, microsoft-login.net).
      const idx = partes.findIndex((x) => (estricto ? x === t : x === t || x.startsWith(t) || x.endsWith(t)));
      if (idx >= 0 && (estricto ? partes.length > 1 : true)) {
        const resto = partes.filter((_, i) => i !== idx).concat(partes[idx] === t ? [] : [partes[idx].replace(t, "")]);
        if (resto.length && resto.every((x) => PALABRAS_HOST.has(x) || /^\d+$/.test(x))) { proponer(tok, "marca-con-palabra"); continue; }
      }
      if (!estricto && t.length >= 5 && etiqueta.includes(t)) { proponer(tok, "contiene-marca"); continue; }
      // 5. Parecido por una o dos letras (paypa1, rnicrosoft, baypal). Sin exigir la misma
      //    primera letra (auditoría, punto 14).
      if (tok.parecido && !PALABRAS_COMUNES.has(etiqueta) && !ETIQUETA_MARCA.has(etiqueta)) {
        const tope = t.length >= 9 ? 2 : 1;
        const cand = [etiqueta, ...partes].filter((x) => x.length >= 4 && Math.abs(x.length - t.length) <= tope);
        const d = cand.reduce((min, x) => Math.min(min, distancia(x, t, tope)), tope + 1);
        if (d >= 1 && d <= tope) proponer(tok, "parecido", { distancia: d });
      }
    }
    r.imitacion = mejor;
    return r;
  }

  // ------------------------------------------- menciones de marca en un texto
  const FRASES_MARCA = new Map();
  for (const m of MARCAS) for (const f of m.texto) { const k = normalizar(f); if (k && !FRASES_MARCA.has(k)) FRASES_MARCA.set(k, m); }
  const escaparRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const RE_FRASES = new RegExp(`(?<![a-z0-9])(?:${[...FRASES_MARCA.keys()].sort((a, b) => b.length - a.length).map(escaparRe).join("|")})(?![a-z0-9])`, "g");
  const MAYUS = MARCAS.flatMap((m) => (m.textoMayus || []).map((s) => [new RegExp(s), m]));
  function marcasEnTexto(texto, limite = 20000) {
    const crudo = String(texto || "").slice(0, limite);
    const t = normalizar(crudo);
    const r = new Set();
    for (const x of t.matchAll(RE_FRASES)) r.add(FRASES_MARCA.get(x[0]));
    for (const [re, m] of MAYUS) if (re.test(crudo)) r.add(m);
    return r;
  }

  // ----------------------------------------------------------------- enlaces
  const EXT_EJECUTABLE_ENLACE = new Set(["exe", "scr", "pif", "bat", "cmd", "ps1", "psm1", "vbs", "vbe", "jse", "wsf", "wsh", "hta",
    "msi", "msix", "msixbundle", "appx", "appxbundle", "appinstaller", "jar", "apk", "xapk", "lnk", "reg", "cpl", "scf", "iso",
    "vhd", "vhdx", "chm", "library-ms", "search-ms", "settingcontent-ms", "application", "gadget", "msc", "xll", "sct", "wsc", "jnlp"]);
  const EXT_COMPRIMIDO = new Set(["zip", "rar", "7z", "gz", "tgz", "tar", "bz2", "xz", "cab", "ace", "arj", "lzh", "uue", "r00", "001", "zipx"]);
  const RUTA_LOGIN = /(?:^|[^a-z])(log[-_]?in|sign[-_]?in|signon|log[-_]?on|verif(?:y|ication|icar|icacion)|secure|account|update|password|passwd|wallet|banca|acceso|validar|validacion|actualizar|confirmar|desbloque|recuperar|restablecer|webscr|auth|sso|credential|unlock|suspend|billing)(?:$|[^a-z])/;
  const TEXTO_LOGIN = /(?<![a-z])(inicia(?:r)? sesion|iniciar sesion|ingresa|accede|acceder|entra a|verifica|verificar|confirma|confirmar|actualiza|actualizar|desbloquea|reactiva|restablece|sign in|log ?in|verify|confirm|update|unlock|restore|reset)(?![a-z])/;

  function urlDesdeTexto(t) {
    const s = String(t || "").trim();
    if (s.length < 4 || s.length > 300) return null;
    const m = /^(?:https?:\/\/)?((?:[a-z0-9\u00a1-\uffff-]+\.)+[a-z\u00a1-\uffff]{2,})(?::\d+)?(?:[/?#][^\s]*)?$/i.exec(s);
    if (!m) return null;
    const host = m[1].toLowerCase();
    try { return new URL("http://" + host).hostname; } catch { return null; }
  }

  function parametros(u) {
    const r = [];
    for (const [k, v] of u.searchParams) { r.push([k.toLowerCase(), v]); if (r.length > 100) break; }
    return r;
  }
  const pareceUrl = (s) => /^(?:https?:)?\/\/[^\s/]/i.test(s) || /^www\.[a-z0-9-]+\.[a-z]/i.test(s);
  const base64url = (s) => {
    try { return new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))); }
    catch { return ""; }
  };
  const aUrl = (s) => { try { return new URL(/^\/\//.test(s) ? "https:" + s : /^www\./i.test(s) ? "https://" + s : s); } catch { return null; } };

  // Destinos que hay dentro de una URL envuelta o de redirección. Se analizan
  // todos los parámetros candidatos, no solo el primero (auditoría, punto 6).
  function desenvolver(u) {
    const host = u.hostname, ps = parametros(u);
    const valor = (nombres) => { for (const n of nombres) { const x = ps.find(([k]) => k === n); if (x && x[1]) return x[1]; } return null; };
    for (const e of ENVOLTURAS) {
      if (!e.re.test(host) || (e.path && !e.path.test(u.pathname))) continue;
      let t = null;
      if (e.proofpointV3) { const m = /\/v3\/__(.+?)__;/.exec(decodeURIComponent(u.pathname + u.search)); t = m && m[1]; }
      else if (e.cisco) { t = decodeURIComponent(u.pathname.split("/").filter(Boolean).pop() || ""); }
      else if (e.params) {
        t = valor(e.params);
        if (t && e.proofpointV2) t = decodeURIComponent(t.replace(/_/g, "/").replace(/-([0-9A-F]{2})/gi, "%$1"));
        if (t && e.base64) t = base64url(t) || t;
      }
      return { tipo: "envoltura", nombre: e.name, destinos: t && pareceUrl(t) ? [t] : [] };
    }
    for (const e of REDIRECTORES) {
      if (!e.re.test(host) || (e.path && !e.path.test(u.pathname))) continue;
      let t = null;
      if (e.amp) t = "https://" + u.pathname.replace(/^\/amp\/s\//, "");
      else if (e.yahoo) { const m = /\/RU=([^/]+)\//.exec(u.pathname); t = m ? decodeURIComponent(m[1]) : null; }
      else if (e.query) t = decodeURIComponent(u.search.slice(1));
      else if (e.params) { t = valor(e.params); if (t && e.bing && /^a1/.test(t)) t = base64url(t.slice(2)); }
      if (t && pareceUrl(t)) return { tipo: "redirector", nombre: host, destinos: [t] };
    }
    const destinos = [];
    for (const [k, v] of ps) {
      if (!PARAM_REDIR.has(k)) continue;
      let t = v;
      if (!pareceUrl(t) && /^[A-Za-z0-9_-]{16,}={0,2}$/.test(t)) { const d = base64url(t); if (pareceUrl(d)) t = d; }
      if (pareceUrl(t)) destinos.push(t);
      if (destinos.length >= 3) break;
    }
    return destinos.length ? { tipo: "parametro", nombre: host, destinos } : null;
  }

  const esEnvioMasivo = (host) => ENVIO_MASIVO.has(registrable(host)) || ENVIO_MASIVO.has(host);

  function revisarHost(u, ctx, hs) {
    const host = u.hostname.toLowerCase();
    const c = clasificarDominio(host);
    const mostrar = c.idn ? `${c.unicode} (${host})` : host;
    if (u.username || u.password) {
      hs.push(hallazgo("usuario-en-url", "critica", "Dirección disfrazada con «@»",
        `La dirección empieza con «${recortar(decodeURIComponent(u.username))}@», que solo es un adorno para engañar. El sitio real es ${mostrar}.`));
    }
    if (c.ip) {
      const local = ipPrivada(host);
      hs.push(hallazgo(local ? "ip-local" : "ip", "alta", local ? "Enlace a tu red local" : "Enlace a una dirección IP",
        local ? `Lleva a ${host}, un equipo de tu red o tu router. Un correo externo no tiene motivo para eso.`
              : `Lleva a ${host} en vez de a un nombre de sitio. Las empresas reales no enlazan así.`, local ? 0.65 : 0.6));
      return c;
    }
    if (u.port && !["80", "443"].includes(u.port)) {
      hs.push(hallazgo("puerto", "baja", "Puerto poco común", `El enlace usa el puerto ${u.port}, algo raro en sitios normales.`));
    }
    if (c.mezcla) {
      hs.push(hallazgo("alfabetos-mezclados", "critica", "Letras de alfabetos distintos en el dominio",
        `«${c.unicode}» mezcla letras de varios alfabetos para parecerse a otro sitio. En realidad es ${host}.`, 0.85));
    }
    const im = c.imitacion;
    if (im) {
      const n = im.marca.nombre;
      const t = {
        homoglifo: ["critica", "Imita el dominio de " + n, `«${mostrar}» usa letras parecidas para hacerse pasar por ${n}.`, 0.85],
        "marca-en-subdominio": ["alta", "Usa el nombre de " + n + " en otro sitio", `El sitio real es ${c.registrable}; «${im.token}» solo está puesto delante para engañar.`, 0.7],
        parecido: ["alta", "Dominio casi igual al de " + n, `«${c.registrable}» se parece a ${n} pero no es suyo.`, 0.65],
        "marca-con-palabra": ["alta", "Dominio falso de " + n, `«${c.registrable}» junta el nombre de ${n} con palabras de cebo. No es de ${n}.`, 0.6],
        "otro-dominio": ["alta", "No es un dominio de " + n, `«${c.registrable}» lleva el nombre de ${n}, pero no es uno de sus dominios.`, 0.55],
        "contiene-marca": ["media", "Contiene el nombre de " + n, `«${c.registrable}» incluye «${im.token}» pero no es de ${n}.`, 0.25],
      }[im.tipo];
      // "Contiene la marca" solo cuenta si el correo habla de esa marca (auditoría, punto 3).
      if (im.tipo !== "contiene-marca" || [...ctx.marcas].some((m) => mismaMarca(m, im.marca))) {
        hs.push(hallazgo("imitacion-" + im.tipo, t[0], t[1], t[2], t[3], { marca: im.marca.id }));
      }
    }
    if (ACORTADORES.has(host) || ACORTADORES.has(c.registrable)) {
      hs.push(hallazgo("acortador", "media", "Enlace acortado", `${host} oculta el destino real hasta que haces clic.`, 0.2));
    }
    if (!c.oficial && TLD_ABUSO.has(c.sufijo.split(".").pop())) {
      hs.push(hallazgo("tld-abuso", "baja", "Terminación muy usada en fraudes", `.${c.sufijo.split(".").pop()} es una terminación barata que abunda en sitios de phishing.`, 0.1));
    }
    if (c.privado && c.privado !== "tenant") {
      hs.push(hallazgo("hosting-gratuito", "baja", "Página en un alojamiento gratuito", `${host} está en un servicio donde cualquiera puede publicar una página.`, 0.15));
    } else if (PUBLICOS.has(host) || FORMULARIOS.some((f) => f.re.test(host) && (!f.path || f.path.test(u.pathname)))) {
      hs.push(hallazgo("formulario-publico", "baja", "Formulario o página pública", `${host} permite que cualquiera cree formularios o páginas. Nunca escribas ahí contraseñas.`, 0.15));
    } else if (ALOJAMIENTO.some((re) => re.test(host))) {
      hs.push(hallazgo("alojamiento-archivos", "baja", "Descarga desde un servicio de archivos", `${host} aloja archivos que sube cualquiera.`, 0.1));
    }
    const ultimo = decodeURIComponent(u.pathname.split("/").pop() || "").toLowerCase();
    const ext = /\.([a-z0-9-]{1,20})$/.exec(ultimo)?.[1];
    if (ext && EXT_EJECUTABLE_ENLACE.has(ext)) {
      hs.push(hallazgo("descarga-ejecutable", "alta", "Descarga un programa", `El enlace baja «${recortar(ultimo, 60)}», un tipo de archivo que puede ejecutarse.`, 0.6));
    } else if (ext && EXT_COMPRIMIDO.has(ext) && !c.oficial) {
      hs.push(hallazgo("descarga-comprimido", "baja", "Descarga un archivo comprimido", `El enlace baja «${recortar(ultimo, 60)}». Un comprimido puede esconder programas.`, 0.15));
    }
    if (!c.oficial && RUTA_LOGIN.test((u.pathname + " " + (c.subdominio || "")).toLowerCase())) {
      const sinCifrar = u.protocol === "http:";
      hs.push(hallazgo("ruta-login", sinCifrar ? "media" : "baja", sinCifrar ? "Página de acceso sin cifrar" : "Lleva a una página de acceso",
        sinCifrar ? `${host} parece pedir datos de acceso y además no usa conexión segura (https).` : `La dirección en ${host} sugiere una página para escribir tus datos.`, sinCifrar ? 0.3 : 0.1));
    }
    return c;
  }

  // Analiza un enlace. `texto` es lo que ve el usuario; `ctx.marcas` las marcas
  // que menciona el correo.
  function analizarEnlace(href, texto = "", ctx = { marcas: new Set() }) {
    const hs = [];
    const u0 = aUrl(String(href || "").trim());
    if (!u0) return { href, destino: null, hallazgos: hs };
    const esquema = u0.protocol.slice(0, -1).toLowerCase();
    if (esquema !== "http" && esquema !== "https") {
      const e = D.esquemas[esquema];
      if (e && !D.esquemasInocuos.includes(esquema)) {
        const sev = SEV_DATOS[e[1]] || "alta";
        hs.push(hallazgo("esquema-" + esquema, sev, `Enlace «${esquema}:» peligroso`, `Este enlace ${e[3]}.`, e[2]));
      }
      return { href, destino: null, hallazgos: hs };
    }
    // Sigue envolturas y redirecciones hasta 3 niveles.
    const hosts = [];
    let pendientes = [u0], destino = u0, nivel = 0, revisadas = 0;
    while (pendientes.length && nivel < 4 && revisadas < 6) {
      const sig = [];
      for (const u of pendientes) {
        revisadas++;
        const c = revisarHost(u, ctx, hs);
        hosts.push({ host: u.hostname.toLowerCase(), c });
        const d = desenvolver(u);
        if (!d) continue;
        if (d.tipo === "redirector" || (d.tipo === "parametro" && !esEnvioMasivo(u.hostname) && !c.oficial)) {
          const dentro = d.destinos.map(aUrl).filter(Boolean);
          if (dentro.some((x) => registrable(x.hostname) !== c.registrable)) {
            hs.push(hallazgo("redireccion", "baja", "Enlace que redirige a otro sitio", `Pasa por ${u.hostname} y te manda a otro sitio.`, 0.08));
          }
        }
        for (const t of d.destinos) { const x = aUrl(t); if (x && /^https?:$/.test(x.protocol)) sig.push(x); }
      }
      if (sig.length) destino = sig[0];
      pendientes = sig; nivel++;
    }
    const final = hosts[hosts.length - 1]?.c ?? clasificarDominio(destino.hostname);
    const finalDestino = clasificarDominio(destino.hostname);

    // Texto visible que muestra otra dirección.
    const hostTexto = urlDesdeTexto(texto);
    if (hostTexto) {
      const ct = clasificarDominio(hostTexto);
      const coincide = hosts.some(({ host, c }) =>
        registrable(host) === ct.registrable || (c.oficial && ct.oficial && mismaMarca(c.oficial, ct.oficial)));
      if (!coincide) {
        // El caso del rastreador de boletines se mira ANTES (auditoría, punto 1).
        const rastreador = hosts.some(({ host }) => esEnvioMasivo(host)) || ENVOLTURAS.some((e) => e.re.test(u0.hostname));
        if (!rastreador) {
          hs.push(hallazgo("texto-enganoso", "alta", "El texto del enlace no dice la verdad",
            `Muestra «${recortar(String(texto).trim(), 60)}» pero lleva a ${finalDestino.unicode || destino.hostname}.`, 0.65));
        }
      }
    } else if (texto) {
      // El texto nombra una marca y pide entrar, pero lleva fuera de la marca (auditoría, punto 15).
      const marcasTexto = marcasEnTexto(texto, 300);
      const normal = normalizar(texto);
      for (const m of marcasTexto) {
        const ok = hosts.some(({ c }) => (c.oficial && mismaMarca(c.oficial, m)));
        if (!ok && !esEnvioMasivo(destino.hostname) && (TEXTO_LOGIN.test(normal) || RUTA_LOGIN.test(destino.pathname.toLowerCase()))) {
          hs.push(hallazgo("marca-en-texto", "alta", `Dice ir a ${m.nombre} pero no lleva ahí`,
            `El enlace «${recortar(String(texto).trim(), 60)}» lleva a ${finalDestino.unicode || destino.hostname}, que no es de ${m.nombre}.`, 0.6));
          break;
        }
      }
    }
    return { href, destino: destino.href, oficial: final.oficial ? final.oficial.nombre : null, hallazgos: hs };
  }

  // --------------------------------------------------------------- remitente
  const RE_CORREO = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
  function analizarRemitente({ nombre = "", correo = "" } = {}, ctx = { marcas: new Set() }) {
    const hs = [];
    const dir = String(correo).trim().toLowerCase();
    const dominio = dir.split("@")[1] || "";
    if (!dominio) return { hallazgos: hs, marcas: new Set() };
    const enNombre = RE_CORREO.exec(nombre)?.[0]?.toLowerCase();
    if (enNombre && enNombre !== dir && enNombre.split("@")[1] !== dominio) {
      hs.push(hallazgo("nombre-con-correo", "alta", "El nombre del remitente muestra otra dirección",
        `El nombre dice «${recortar(enNombre, 60)}», pero el correo viene de ${dir}.`, 0.6));
    }
    const c = clasificarDominio(dominio);
    const gratis = GRATIS.has(dominio) || GRATIS.has(c.registrable);
    const reclamadas = marcasEnTexto(nombre, 300);
    if (c.imitacion && c.imitacion.tipo !== "contiene-marca") {
      const n = c.imitacion.marca.nombre;
      const sev = c.imitacion.tipo === "homoglifo" ? "critica" : "alta";
      hs.push(hallazgo("remitente-imitacion", sev, `El remitente imita a ${n}`,
        `Escribe desde «${c.idn ? c.unicode : dominio}», que se hace pasar por ${n}.`, sev === "critica" ? 0.85 : 0.65, { marca: c.imitacion.marca.id }));
    } else if (c.imitacion && [...reclamadas].some((m) => mismaMarca(m, c.imitacion.marca))) {
      hs.push(hallazgo("remitente-imitacion", "alta", `El remitente imita a ${c.imitacion.marca.nombre}`,
        `Dice ser ${c.imitacion.marca.nombre} y escribe desde «${dominio}», que no es suyo.`, 0.6));
    } else if (c.mezcla) {
      hs.push(hallazgo("remitente-alfabetos", "critica", "Dominio del remitente con letras disfrazadas", `«${c.unicode}» mezcla alfabetos para parecerse a otro dominio.`, 0.85));
    }
    for (const m of reclamadas) {
      // gmail.com, outlook.com… son de Google/Microsoft, pero cualquiera tiene una
      // cuenta ahí: nunca cuentan como "oficiales" para un remitente (auditoría, punto 7).
      const oficial = !gratis && c.oficial && mismaMarca(c.oficial, m);
      if (oficial || hs.some((h) => h.id === "remitente-imitacion")) continue;
      if (gratis) {
        hs.push(hallazgo("marca-desde-gratuito", "alta", `Dice ser ${m.nombre} pero usa un correo gratuito`,
          `${m.nombre} no te escribiría desde una cuenta de ${dominio}.`, 0.6));
      } else {
        hs.push(hallazgo("marca-otro-dominio", "media", `Dice ser ${m.nombre} desde otro dominio`,
          `El nombre dice ${m.nombre}, pero el correo viene de ${dominio}. A veces es un proveedor legítimo; compruébalo antes de hacer nada.`, 0.3));
      }
      break;
    }
    if (DESECHABLE.has(dominio) || DESECHABLE.has(c.registrable)) {
      hs.push(hallazgo("correo-desechable", "media", "Correo desechable", `${dominio} da direcciones temporales que se tiran tras usarlas.`, 0.3));
    }
    return { hallazgos: hs, marcas: reclamadas, gratuito: gratis, oficial: c.oficial ? c.oficial.nombre : null };
  }

  // ---------------------------------------------------------------- adjuntos
  const TIPOS = new Map(D.extTipos ?? []);
  const EXT_PELIGROSA = new Set([...D.extPeligrosas, "sct", "wsc", "appinstaller", "rdp", "diagcab", "msp", "hlp", "msixbundle",
    "appxbundle", "inf", "ocx", "iqy", "slk", "xbap", "website", "mjs", "vb", "one", "cab"]);
  for (const x of ["url", "desktop", "sh", "py", "class", "elf", "macho"]) EXT_PELIGROSA.add(x);
  const EXT_SENUELO = new Set([...D.extSenuelo, "docm", "xlsm", "pptm", "odt", "ods", "odp", "csv", "xml", "jpeg", "heic", "webp", "mov", "wav", "txt"]);
  const EXT_HTML = new Set(["htm", "html", "shtml", "xhtml", "svg", "mht", "mhtml", "xht"]);
  const EXT_MACROS = new Set(["docm", "xlsm", "pptm", "dotm", "xltm", "potm", "xlsb", "xlam", "ppam", "sldm", "ppsm"]);
  const EXT_OFFICE_VIEJO = new Set(["doc", "xls", "ppt", "rtf", "dot", "xlt", "pps"]);

  function simularBidi(s) {
    const i = s.search(/[\u202E\u202B\u2067]/);
    const limpio = (x) => x.replace(/[\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C]/g, "");
    return i < 0 ? limpio(s) : s.slice(0, i) + [...limpio(s.slice(i + 1))].reverse().join("");
  }

  function analizarAdjunto(nombre, ctx = {}) {
    const hs = [];
    const crudo = String(nombre || "");
    if (!crudo.trim()) return hs;
    // Limpieza única para todas las reglas (auditoría, puntos 8 y 9).
    const limpio = quitarInvisibles(crudo).replace(/[\s.]+$/, "").trim();
    const ver = recortar(limpio, 70);
    const ext = (/\.([a-z0-9-]{1,20})$/i.exec(limpio)?.[1] || "").toLowerCase();
    if (BIDI.test(crudo)) {
      hs.push(hallazgo("adjunto-bidi", "critica", "Nombre de archivo con la extensión escondida",
        `En pantalla parece «${recortar(simularBidi(crudo), 60)}», pero en realidad es «${ver}».`, 0.9, { archivo: limpio }));
    } else if (crudo.replace(/[\s.]+$/, "") !== quitarInvisibles(crudo).replace(/[\s.]+$/, "")) {
      hs.push(hallazgo("adjunto-invisibles", "media", "Nombre de archivo con caracteres invisibles", `«${ver}» lleva caracteres ocultos en el nombre.`, 0.3, { archivo: limpio }));
    }
    const doble = /\.([a-z0-9]{2,5})[\s._-]*\.([a-z0-9-]{1,20})$/i.exec(limpio);
    if (doble && EXT_SENUELO.has(doble[1].toLowerCase()) && EXT_PELIGROSA.has(doble[2].toLowerCase())) {
      hs.push(hallazgo("adjunto-doble-extension", "critica", "Programa disfrazado de documento",
        `«${ver}» parece un .${doble[1].toLowerCase()}, pero es un .${doble[2].toLowerCase()} que se ejecuta al abrirlo.`, 0.9, { archivo: limpio }));
    } else if (/\S {4,}\.[a-z0-9]{1,8}$/i.test(limpio)) {
      hs.push(hallazgo("adjunto-espacios", "alta", "Nombre con espacios para esconder la extensión", `«${ver}» esconde su extensión real tras una fila de espacios.`, 0.65, { archivo: limpio }));
    } else if (EXT_PELIGROSA.has(ext)) {
      hs.push(hallazgo("adjunto-ejecutable", "alta", "Adjunto que puede ejecutarse",
        `«${ver}» es ${TIPOS.get(ext) || "un archivo ." + ext} y puede instalar o ejecutar algo en tu equipo.`, 0.7, { archivo: limpio }));
    }
    if (EXT_HTML.has(ext)) {
      hs.push(hallazgo("adjunto-html", "alta", "Página web como adjunto",
        `«${ver}» se abre en el navegador. Así suelen llegar los formularios falsos de inicio de sesión.`, 0.55, { archivo: limpio }));
    } else if (EXT_MACROS.has(ext)) {
      hs.push(hallazgo("adjunto-macros", "media", "Documento con macros", `«${ver}» puede traer macros, pequeños programas que se activan si pulsas «Habilitar contenido». No lo hagas.`, 0.35, { archivo: limpio }));
    } else if (EXT_OFFICE_VIEJO.has(ext)) {
      hs.push(hallazgo("adjunto-office-antiguo", "baja", "Formato antiguo de Office", `«${ver}» usa un formato que admite macros. Ábrelo solo si lo esperabas.`, 0.12, { archivo: limpio }));
    } else if (EXT_COMPRIMIDO.has(ext)) {
      if (ctx.mencionaClave) {
        hs.push(hallazgo("adjunto-comprimido-clave", "alta", "Comprimido con contraseña",
          `«${ver}» viene con su contraseña en el correo. Es un truco para que los antivirus no puedan revisarlo.`, 0.55, { archivo: limpio }));
      } else {
        hs.push(hallazgo("adjunto-comprimido", "baja", "Archivo comprimido", `Centinela no puede ver qué hay dentro de «${ver}». Revísalo con tu antivirus antes de abrir lo que contenga.`, 0.12, { archivo: limpio }));
      }
    }
    return hs;
  }

  // ------------------------------------------------------------------- texto
  const compilar = (pats) => new RegExp(`(?<![a-z0-9])(?:${pats.join("|")})(?![a-z0-9])`, "g");
  const REGLAS = D.reglas.map((r) => ({ ...r, re: compilar(r.patrones) }));
  const RE_NEGACION = compilar(D.negaciones);
  const RE_CLAVE_COMPRIMIDO = /(?<![a-z])(contrasena|clave|password|passcode|pwd)(?: del? (?:archivo|zip|rar|adjunto|documento))?\s*[:=]?\s*\S{3,}/;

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
    const crudo = (String(asunto) + "\n" + String(cuerpo)).slice(0, 60000);
    const t = normalizar(crudo.replace(/[\n\r]+/g, " . "));
    // La negación ("nunca te pediremos tu contraseña") solo vale dentro de la
    // misma oración y antes de la coincidencia (auditoría, punto 13).
    const cortes = [0];
    for (const m of t.matchAll(/[.!?;:]\s/g)) cortes.push(m.index + 1);
    const oracion = (i) => { let lo = 0, hi = cortes.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (cortes[mid] <= i) lo = mid; else hi = mid - 1; } return lo; };
    const negadas = new Set();
    for (const m of t.matchAll(RE_NEGACION)) negadas.add(oracion(m.index));
    const visto = {};
    for (const r of REGLAS) {
      let n = 0, ejemplo = null;
      r.re.lastIndex = 0;
      for (let m, vueltas = 0; (m = r.re.exec(t)) && vueltas < 50; vueltas++) {
        if (m[0] === "") { r.re.lastIndex++; continue; }
        if (r.neg) {
          const o = oracion(m.index);
          const antes = t.slice(cortes[o], m.index);
          if (negadas.has(o) && RE_NEGACION.test(antes)) { RE_NEGACION.lastIndex = 0; continue; }
          RE_NEGACION.lastIndex = 0;
        }
        n++; ejemplo ??= m[0];
      }
      if (!n) continue;
      visto[r.id] = n;
      const peso = Math.min(r.max, r.w + r.per * (n - 1));
      hs.push(hallazgo("texto-" + r.id, SEV_DATOS[r.sev] || "baja", r.titulo, r.detalle, peso, { cat: r.cat, ejemplo: recortar(ejemplo, 60) }));
    }
    // Datos para transferir dinero.
    const digitos = crudo.match(/(?<!\d)\d{3}[ -]?\d{3}[ -]?\d{11}[ -]?\d(?!\d)|(?<!\d)\d{18}(?!\d)/g) || [];
    if (digitos.some((x) => clabeValida(x.replace(/\D/g, "")))) {
      hs.push(hallazgo("cuenta-clabe", "media", "Incluye una CLABE para transferir", "El correo trae una cuenta para que deposites. Confirma por teléfono con la persona o empresa antes de pagar.", 0.2, { cat: "scam" }));
    }
    if ((crudo.match(/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?\b/g) || []).some(ibanValido)) {
      hs.push(hallazgo("cuenta-iban", "media", "Incluye un IBAN para transferir", "El correo trae una cuenta para que deposites. Confírmala por otra vía antes de pagar.", 0.2, { cat: "scam" }));
    }
    if (/\b(?:bc1[ac-hj-np-z02-9]{25,60}|[13][a-km-zA-HJ-NP-Z1-9]{25,34}|0x[a-fA-F0-9]{40}|T[1-9A-HJ-NP-Za-km-z]{33})\b/.test(crudo) &&
        /bitcoin|btc|ethereum|eth|usdt|cripto|crypto|wallet|cartera|monedero/i.test(crudo)) {
      hs.push(hallazgo("cartera-cripto", "media", "Pide pago en criptomonedas", "Incluye una cartera de criptomonedas. Esos pagos no se pueden recuperar.", 0.3, { cat: "scam" }));
    }
    return { hallazgos: hs, visto, mencionaClave: RE_CLAVE_COMPRIMIDO.test(t) };
  }

  // ------------------------------------------------------------ veredicto
  // correo = { remitente: {nombre, correo}, asunto, cuerpo, enlaces: [{href, texto}], adjuntos: [nombre] }
  function analizarCorreo(correo) {
    const { remitente = {}, asunto = "", cuerpo = "", enlaces = [], adjuntos = [] } = correo || {};
    const ctx = { marcas: marcasEnTexto(`${remitente.nombre || ""}\n${asunto}\n${String(cuerpo).slice(0, 8000)}`) };
    const todos = [];
    const rem = analizarRemitente(remitente, ctx);
    todos.push(...rem.hallazgos.map((h) => ({ ...h, grupo: "remitente" })));

    const texto = analizarTexto(asunto, cuerpo);

    // Enlaces: un hallazgo por tipo, con el peso más alto y un poco más si se repite.
    const porId = new Map(), riesgos = [];
    const vistos = new Set();
    for (const e of enlaces.slice(0, 300)) {
      const clave = e.href + "\u0000" + (e.texto || "");
      if (vistos.has(clave)) continue;
      vistos.add(clave);
      const r = analizarEnlace(e.href, e.texto || "", ctx);
      let peor = null;
      for (const h of r.hallazgos) {
        if (!peor || ORDEN[h.sev] > ORDEN[peor]) peor = h.sev;
        const prev = porId.get(h.id);
        if (!prev) porId.set(h.id, { ...h, grupo: "enlaces", veces: 1 });
        else { prev.veces++; if (h.peso > prev.peso) Object.assign(prev, { ...h, veces: prev.veces, grupo: "enlaces" }); }
      }
      if (peor && ORDEN[peor] >= ORDEN.media) riesgos.push({ href: e.href, sev: peor, motivo: r.hallazgos.find((h) => h.sev === peor).titulo });
    }
    // Repetir una señal leve (p. ej. 300 enlaces de seguimiento de un boletín) no la
    // vuelve grave (auditoría, punto 11).
    for (const h of porId.values()) {
      if (ORDEN[h.sev] >= ORDEN.media) h.peso = Math.min(0.95, h.peso + 0.05 * Math.min(3, h.veces - 1));
      todos.push(h);
    }

    for (const nombre of adjuntos.slice(0, 50)) {
      todos.push(...analizarAdjunto(nombre, { mencionaClave: texto.mencionaClave }).map((h) => ({ ...h, grupo: "adjuntos" })));
    }

    // Texto: es la señal más débil. Por sí solo no llega a "peligroso" y el spam
    // tampoco (auditoría, punto 11).
    const textoHs = texto.hallazgos.map((h) => ({ ...h, grupo: "texto" }));
    todos.push(...textoHs);

    // Combinaciones que sí son graves.
    const enlaceMalo = todos.some((h) => h.grupo === "enlaces" && ORDEN[h.sev] >= ORDEN.alta);
    const remitenteMalo = rem.hallazgos.some((h) => ORDEN[h.sev] >= ORDEN.media);
    const pideDatos = texto.visto["credential-request"] || texto.visto["mailbox-quota"] || texto.visto["login-prompt"];
    if (pideDatos && (enlaceMalo || remitenteMalo)) {
      todos.push(hallazgo("combo-credenciales", "critica", "Pide tus datos y viene de un sitio falso",
        "El correo pide entrar o confirmar datos y, además, el remitente o los enlaces no son de quien dice ser.", 0.8, { grupo: "texto" }));
    }
    if ((texto.visto["bank-change"] || texto.visto["wire-urgent"] || texto.visto["gift-cards"]) && rem.gratuito) {
      todos.push(hallazgo("combo-pago", "alta", "Pide dinero desde una cuenta gratuita",
        "Pide un pago, una transferencia o tarjetas de regalo desde una cuenta gratuita. Confírmalo por teléfono con esa persona.", 0.55, { grupo: "texto" }));
    }

    // Puntuación: "O" ruidoso de los pesos, con topes por tipo de señal.
    const prod = (lista) => lista.reduce((p, h) => p * (1 - Math.max(0, Math.min(0.99, h.peso))), 1);
    const spam = todos.filter((h) => h.cat === "spam");
    const soloTexto = todos.filter((h) => h.grupo === "texto" && h.cat !== "spam");
    const resto = todos.filter((h) => h.grupo !== "texto");
    const pSpam = 1 - Math.min(0.3, 1 - prod(spam));
    const pTexto = 1 - Math.min(resto.length ? 0.9 : 0.6, 1 - prod(soloTexto));
    const riesgo = 1 - pSpam * pTexto * prod(resto);
    const puntos = Math.round(riesgo * 100);
    let nivel = puntos >= 70 ? "peligroso" : puntos >= 40 ? "sospechoso" : puntos >= 20 ? "precaucion" : "sin-alertas";
    const maxSev = todos.reduce((m, h) => Math.max(m, ORDEN[h.sev]), 0);
    if (maxSev >= ORDEN.critica) nivel = "peligroso";
    else if (maxSev >= ORDEN.alta && (nivel === "sin-alertas" || nivel === "precaucion")) nivel = "sospechoso";
    todos.sort((a, b) => ORDEN[b.sev] - ORDEN[a.sev] || b.peso - a.peso);
    return { nivel, puntos, hallazgos: todos, enlacesRiesgo: riesgos };
  }

  const api = { analizarCorreo, analizarEnlace, analizarRemitente, analizarAdjunto, analizarTexto, clasificarDominio, marcasEnTexto, partesDominio, esqueleto, punycodeDecodificar };
  globalThis.CentinelaCorreo = Object.freeze(api);
})();
