// Pruebas del motor de Correo seguro. Ejecutar: node --test pruebas/*.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
require("../extension/correo/datos.js");
require("../extension/correo/motor.js");
const C = globalThis.CentinelaCorreo;

const ids = (lista) => lista.map((h) => h.id);
const host = (h) => new URL("http://" + h).hostname;
const clas = (h) => C.clasificarDominio(host(h));
const imitacion = (h) => { const i = clas(h).imitacion; return i ? `${i.tipo}/${i.fuerza}` : null; };
const enlace = (href, texto, marcas = "") => C.analizarEnlace(href, texto, { marcas: C.marcasEnTexto(marcas) });

test("dominios oficiales no se marcan", () => {
  for (const h of ["paypal.com", "www.paypal.com.mx", "amazon.de", "login.microsoftonline.com", "bbva.mx",
    "mercadolibre.com.mx", "accounts.google.com", "sat.gob.mx", "blog.google", "mydhl.express.dhl", "wal-mart.com",
    "payments-amazon.com", "cc.yahoo-inc.com", "googleapis.com", "s3.amazonaws.com"]) {
    assert.equal(clas(h).imitacion, null, h);
  }
  assert.ok(clas("paypal.cl").oficial && clas("paypal.cl").variante, "variante de país");
});

test("imitaciones seguras (avisan siempre)", () => {
  assert.equal(imitacion("paypa1.com"), "homoglifo/fuerte");
  assert.equal(imitacion("rnicrosoft.com"), "homoglifo/fuerte");
  assert.equal(imitacion("xn--pypal-4ve.com"), "homoglifo/fuerte"); // pаypal con "а" cirílica
  assert.equal(imitacion("paypal.com.cuenta-segura.ru"), "incrustado/fuerte");
  assert.equal(imitacion("login.microsoftonline.com.evil.net"), "incrustado/fuerte");
  assert.equal(imitacion("paypal.cuenta-segura.ru"), "subdominio/fuerte");
  assert.equal(imitacion("paypal-seguridad.com"), "cebo/fuerte");
  assert.equal(imitacion("bancomer-alertas.com"), "cebo/fuerte");
  assert.equal(imitacion("microsoftlogin.net"), "cebo/fuerte");
  assert.equal(imitacion("paypal.web.app"), "otro-dominio/fuerte");
  assert.equal(imitacion("netflix.top"), "otro-dominio/fuerte");
  assert.equal(imitacion("google-login.web.app"), "cebo/fuerte");
});

test("imitaciones dudosas (solo cuentan si el correo habla de la marca)", () => {
  assert.equal(imitacion("baypal.com"), "parecido/fuerte");
  assert.equal(imitacion("netfilx.com"), "parecido/fuerte");
  assert.equal(imitacion("santander-online.com"), "nombre/debil");
  assert.equal(imitacion("paypal.github.io"), "otro-dominio/debil");
  assert.equal(imitacion("adobe.autoscout24.de"), "subdominio/debil");
  // Sin mención no hay aviso; con mención, sí.
  assert.deepEqual(ids(enlace("https://netfilx.com/", "ver").hallazgos), []);
  assert.ok(ids(enlace("https://netfilx.com/", "ver", "Tu cuenta de Netflix").hallazgos).includes("imitacion-parecido"));
  assert.deepEqual(ids(enlace("https://santander-online.com/", "ver").hallazgos), []);
  const debil = enlace("https://santander-online.com/", "ver", "Banco Santander").hallazgos;
  assert.deepEqual(ids(debil), ["imitacion-nombre"]);
  assert.equal(debil[0].sev, "media");
  // Marcas que son palabras corrientes: "apple-support" solo cuenta si se habla de Apple.
  assert.deepEqual(ids(enlace("https://chase-security.com/", "ver").hallazgos), []);
  assert.ok(ids(enlace("https://chase-security.com/", "ver", "Chase Online").hallazgos).includes("imitacion-cebo"));
});

test("sin falsos positivos conocidos", () => {
  // Dominio cirílico legítimo que no imita ninguna marca.
  assert.equal(imitacion("орех.рф"), null);
  assert.equal(clas("орех.рф").mezcla, false);
  // "cl" -> "d" no convierte clhl en dhl; palabras reales a una letra de una marca.
  for (const h of ["clhl.com", "email.com", "mail.com", "cloud.com", "finance.com", "stearn.com", "hicloud.com", "telecel.com.py",
    "stream.com", "imgmail.com", "disney.be", "docusign.ca", "amazonas.com.br"]) {
    assert.equal(imitacion(h), null, h);
  }
});

test("enlace con texto engañoso", () => {
  const r = C.analizarEnlace("https://paypa1-verify.com/login", "www.paypal.com");
  assert.ok(ids(r.hallazgos).includes("texto-enganoso"));
  const h = r.hallazgos.find((x) => x.id === "texto-enganoso");
  assert.equal(h.datos.dice, "www.paypal.com");
  assert.equal(h.datos.es, "paypa1-verify.com");
});

test("boletín con rastreador no es texto engañoso", () => {
  const r = C.analizarEnlace("https://u123.ct.sendgrid.net/ls/click?upn=abc", "www.amazon.com.mx");
  assert.ok(!ids(r.hallazgos).includes("texto-enganoso"));
  // Una empresa que muestra su dominio y enlaza con su propio seguimiento.
  const propio = C.analizarEnlace("https://click.boletines-tienda.net/c/AbCdEfGhIjKlMnOpQrStUvWxYz012345", "www.mitienda.com.mx", { registrableRemitente: "mitienda.com.mx" });
  assert.ok(!ids(propio.hallazgos).includes("texto-enganoso"));
  // Pero con el dominio de una marca conocida no hay excusa.
  const marca = C.analizarEnlace("https://click.boletines-tienda.net/c/AbCdEfGhIjKlMnOpQrStUvWxYz012345", "www.paypal.com");
  assert.ok(ids(marca.hallazgos).includes("texto-enganoso"));
});

test("el texto se compara con el destino final, no con el redirector", () => {
  const r = C.analizarEnlace("https://www.google.com/url?q=https://sitio-raro.net/x", "www.google.com");
  assert.ok(ids(r.hallazgos).includes("texto-enganoso"));
});

test("Safe Links y redirecciones se desenvuelven", () => {
  const destino = encodeURIComponent("https://paypal.com.cuenta-segura.ru/login");
  const r = C.analizarEnlace(`https://nam02.safelinks.protection.outlook.com/?url=${destino}&data=x`, "Inicia sesión");
  assert.ok(ids(r.hallazgos).includes("imitacion-incrustado"));
  assert.equal(r.hostFinal, "paypal.com.cuenta-segura.ru");
  const g = C.analizarEnlace(`https://www.google.com/url?q=${destino}`, "aquí");
  assert.ok(ids(g.hallazgos).includes("imitacion-incrustado"));
  // Envuelto con Safe Links y con el texto de la dirección real: no es engaño.
  const ok = C.analizarEnlace("https://nam02.safelinks.protection.outlook.com/?url=https%3A%2F%2Fwww.gob.mx%2Fstps&data=x", "https://www.gob.mx/stps");
  assert.deepEqual(ids(ok.hallazgos), []);
});

test("parámetro señuelo no esconde el destino real", () => {
  const r = C.analizarEnlace("https://redir.ejemplo.net/go?url=https://wikipedia.org&next=https://paypa1.com/login", "x");
  assert.ok(ids(r.hallazgos).includes("imitacion-homoglifo"));
});

test("trucos de dirección", () => {
  assert.ok(ids(C.analizarEnlace("https://www.paypal.com@203.0.113.9/login").hallazgos).includes("usuario-en-url"));
  const local = C.analizarEnlace("http://192.168.1.1/admin").hallazgos[0];
  assert.equal(local.id, "ip-local");
  assert.ok(local.peso > 0.6);
  const esquema = C.analizarEnlace("ms-msdt:/id PCWDiagnostic").hallazgos[0];
  assert.equal(esquema.id, "esquema");
  assert.equal(esquema.datos.esquema, "ms-msdt");
  assert.equal(esquema.sev, "critica");
  assert.deepEqual(C.analizarEnlace("mailto:ana@ejemplo.com").hallazgos, []);
  assert.ok(ids(C.analizarEnlace("https://bit.ly/abc").hallazgos).includes("acortador"));
  assert.ok(!ids(C.analizarEnlace("https://youtu.be/abc").hallazgos).includes("acortador"));
  assert.ok(ids(C.analizarEnlace("https://ejemplo.com/factura.exe").hallazgos).includes("descarga-ejecutable"));
  assert.ok(!ids(C.analizarEnlace("https://cdn.ejemplo.com/x?file=jquery.min.js").hallazgos).includes("descarga-ejecutable"));
  assert.ok(ids(C.analizarEnlace("https://factura-2026.zip/ver").hallazgos).includes("tld-archivo"));
});

test("un enlace mal formado no tumba el análisis", () => {
  for (const href of ["https://ejemplo.com/%E0%A4%A", "https://x.safelinks.protection.outlook.com/?url=%E0%A4%A", "https://urldefense.com/v3/__%zz__;!!",
    "https://secure-web.cisco.com/%", "http://[::1", "https://", "javascript:%", "", null, undefined, 42, "https://ejemplo.com/?url=%%%"]) {
    assert.doesNotThrow(() => C.analizarEnlace(href, "texto"), String(href));
  }
  const r = C.analizarCorreo({ remitente: { nombre: "x", correo: "a@b.co" }, asunto: "s", cuerpo: "c", enlaces: [{ href: "https://ejemplo.com/%E0%A4%A", texto: "a" }, { href: "https://paypa1.com/", texto: "b" }] });
  assert.equal(r.nivel, "peligroso");
  assert.doesNotThrow(() => C.analizarCorreo(null));
  assert.doesNotThrow(() => C.analizarCorreo({ remitente: null, asunto: null, cuerpo: undefined, enlaces: [{}], adjuntos: [null, 5] }));
});

test("el texto nombra una marca pero lleva a otro sitio", () => {
  const r = C.analizarEnlace("https://cuenta-verificacion.top/acceso", "Inicia sesión en PayPal");
  assert.ok(ids(r.hallazgos).includes("marca-en-texto"));
  const ok = C.analizarEnlace("https://www.paypal.com/signin", "Inicia sesión en PayPal");
  assert.equal(ok.hallazgos.length, 0);
  // "Inicia sesión con Google" en el sitio del propio remitente es un método de acceso.
  const metodo = C.analizarEnlace("https://app.notasrapidas.io/auth/google", "Inicia sesión con Google");
  assert.ok(!ids(metodo.hallazgos).includes("marca-en-texto"));
});

test("remitente", () => {
  const rem = (nombre, correo, ctx) => C.analizarRemitente({ nombre, correo }, ctx);
  assert.ok(ids(rem("PayPal Seguridad", "avisos.paypal2024@gmail.com").hallazgos).includes("marca-desde-gratuito"));
  assert.equal(rem("PayPal", "service@paypal.com.mx").hallazgos.length, 0);
  assert.ok(ids(rem("soporte@bbva.mx", "x@dominio-raro.ru").hallazgos).includes("nombre-con-correo"));
  assert.equal(rem("Servicio", "alertas@paypa1.com").hallazgos[0].sev, "critica");
  // gmail.com es de Google, pero un remitente "Google" desde gmail no es oficial.
  assert.ok(ids(rem("Google Security", "google.alerta@gmail.com").hallazgos).includes("marca-desde-gratuito"));
  // Personas cuyo nombre contiene una marca.
  assert.deepEqual(ids(rem("Laura Santander", "laura.santander@gmail.com").hallazgos), []);
  assert.deepEqual(ids(rem("Chase Williams", "chase.williams@outlook.com").hallazgos), []);
  // Un banco que habla de Visa desde su dominio.
  assert.deepEqual(ids(rem("BBVA | Promociones Visa", "promociones@bbva.mx").hallazgos), []);
  // mail.com es un proveedor de correo, no una imitación de Gmail.
  assert.deepEqual(ids(rem("Peter Hale", "peter.hale@mail.com").hallazgos), []);
  assert.deepEqual(ids(rem("PayPal", "service@intl-limited.com").hallazgos), ["marca-otro-dominio"]);
  assert.ok(ids(rem("Soporte", "soporte.paypal@gmail.com").hallazgos).includes("marca-en-usuario"));
  assert.ok(ids(rem("PayPaI", "x@pagos-clientes.net").hallazgos).includes("nombre-disfrazado"));
  assert.deepEqual(ids(rem("PAYPAL", "service@paypal.com").hallazgos), []);
  // Dominio parecido al tuyo.
  const propio = { propio: "ana@constructora-ruiz.mx" };
  assert.ok(ids(rem("Soporte TI", "soporte@constructora-ruiiz.mx", propio).hallazgos).includes("remitente-parecido-propio"));
  assert.ok(ids(rem("Soporte TI", "soporte@constructora-ruiz-mx.com", propio).hallazgos).includes("remitente-parecido-propio"));
  assert.deepEqual(ids(rem("Jorge", "jorge@constructora-ruiz.mx", propio).hallazgos), []);
  assert.deepEqual(ids(rem("Otra empresa", "ventas@ferreteria-lopez.mx", propio).hallazgos), []);
});

test("remitente que imita a alguien de la conversación o de confianza", () => {
  const rem = (correo, ctx) => ids(C.analizarRemitente({ nombre: "Marta Ruiz", correo }, ctx).hallazgos);
  const conocidos = ["marta.ruiz@coro-sanmiguel.example", "pagos@proveedora-delnorte.mx", "amigo@gmail.com", "ventas@acme.com"];
  // «rn» por «m», una errata y letras de otro alfabeto.
  assert.deepEqual(rem("marta.ruiz@coro-sanrniguel.example", { conocidos }), ["remitente-parecido-conocido"]);
  assert.deepEqual(rem("pagos@proveedora-delnorte.com.mx", { conocidos }), []);
  assert.deepEqual(rem("pagos@proveedora-deInorte.mx", { conocidos }), ["remitente-parecido-conocido"]);
  assert.deepEqual(rem("pagos@proveedora-delnotre.mx", { conocidos }), ["remitente-parecido-conocido"]);
  // El mismo dominio, otro distinto, uno corto y los correos gratuitos no cuentan.
  assert.deepEqual(rem("otra@coro-sanmiguel.example", { conocidos }), []);
  assert.deepEqual(rem("hola@orquesta-delsur.example", { conocidos }), []);
  assert.deepEqual(rem("ventas@acne.com", { conocidos }), []);
  assert.deepEqual(rem("amigo@gmai.com", { conocidos }).filter((x) => x === "remitente-parecido-conocido"), []);
  // Al revés no: si el conocido es el de las letras cambiadas, el auténtico no se marca.
  assert.deepEqual(rem("marta.ruiz@coro-sanmiguel.example", { conocidos: ["x@coro-sanrniguel.example", "y@c0ro-sanmiguel.example"] }), []);
  // Si ya confías en esa dirección exacta, no se compara.
  assert.deepEqual(rem("marta.ruiz@coro-sanrniguel.example", { conocidos, confiable: true }), []);
  const dato = C.analizarRemitente({ nombre: "Marta", correo: "marta.ruiz@coro-sanrniguel.example" }, { conocidos }).hallazgos[0].datos;
  assert.equal(dato.dice, "coro-sanmiguel.example");
  assert.equal(dato.es, "coro-sanrniguel.example");
  // En el correo completo: sube a sospechoso y no se ofrece confiar.
  const r = C.analizarCorreo({ remitente: { nombre: "Marta Ruiz", correo: "marta.ruiz@coro-sanrniguel.example" }, asunto: "Ensayo", cuerpo: "Te mando la nueva cuenta para el pago del local.", enlaces: [], adjuntos: [], conocidos });
  assert.ok(["sospechoso", "peligroso"].includes(r.nivel), r.nivel);
  assert.equal(r.puedeConfiar, false);
});

test("marcas disfrazadas en el texto", () => {
  const v = (t) => C.marcasDisfrazadas(t).map((x) => x.visto);
  assert.deepEqual(v("Tu cuenta PayPaI está limitada"), ["PayPaI"]);
  assert.deepEqual(v("Aviso de Micr0soft y de Аmazon"), ["Micr0soft", "Аmazon"]);
  assert.deepEqual(v("arnazon te regala"), ["arnazon"]);
  assert.deepEqual(v("PayPal, PAYPAL, paypal, Microsoft, modern, cloud, Office365, iCloud"), []);
});

test("adjuntos", () => {
  const n = (x, ctx) => ids(C.analizarAdjunto(x, ctx));
  assert.ok(n("factura.pdf.exe").includes("adjunto-doble-extension"));
  assert.ok(n("factura.pdf_.exe").includes("adjunto-doble-extension"));
  assert.ok(n("informe.docm.exe").includes("adjunto-doble-extension"));
  assert.ok(n("factura.pdf.exe\u200B").includes("adjunto-doble-extension"));
  assert.ok(n("factura.pdf.exe.").includes("adjunto-doble-extension"));
  assert.ok(n("foto\u202Egpj.exe").includes("adjunto-bidi"));
  assert.ok(n("documento.pdf          .scr").some((x) => x === "adjunto-espacios" || x === "adjunto-doble-extension"));
  assert.ok(n("documento          .scr").includes("adjunto-espacios"));
  assert.ok(n("pago.html").includes("adjunto-html"));
  assert.ok(n("factura.pdf.html").includes("adjunto-web-disfrazada"));
  assert.ok(n("recibo.svg").includes("adjunto-svg"));
  assert.ok(n("pedido.xlsm").includes("adjunto-macros"));
  assert.ok(n("setup.iso").includes("adjunto-disco"));
  assert.ok(n("instalar.msi").includes("adjunto-ejecutable"));
  assert.ok(n("fotos.zip").includes("adjunto-comprimido"));
  assert.ok(n("fotos.zip", { mencionaClave: true }).includes("adjunto-comprimido-clave"));
  assert.deepEqual(n("contrato.pdf"), []);
  assert.deepEqual(n("foto.jpg"), []);
  assert.deepEqual(n("Reunión.ics"), []);
  const doble = C.analizarAdjunto("Factura_8842.pdf.exe")[0];
  assert.equal(doble.datos.dice, "Factura_8842.pdf");
  assert.equal(doble.datos.es, "Factura_8842.pdf.exe");
  const relleno = C.analizarAdjunto("Factura.pdf                         .scr")[0];
  assert.equal(relleno.id, "adjunto-doble-extension");
  assert.equal(relleno.datos.dice, "Factura.pdf");
  assert.equal(relleno.datos.es, "Factura.pdf \u2026 .scr");
  const espacios = C.analizarAdjunto("Informe anual                         .scr")[0];
  assert.equal(espacios.id, "adjunto-espacios");
  assert.equal(espacios.datos.dice, "Informe anual");
  assert.equal(espacios.datos.es, "Informe anual \u2026 .scr");
  assert.equal(doble.datos.tipo, "prog-win");
});

test("negación solo dentro de la misma oración", () => {
  const t = C.analizarTexto("Aviso", "No compartas tu clave con nadie. Ingresa tu contraseña y NIP aquí para continuar.");
  assert.ok(t.visto["credential-request"]);
  const ok = C.analizarTexto("Aviso", "Nunca te pediremos que ingreses tu contraseña por correo.");
  assert.ok(!ok.visto["credential-request"]);
  // Repetir la prueba da el mismo resultado (sin estado entre llamadas).
  assert.ok(!C.analizarTexto("Aviso", "Nunca te pediremos que ingreses tu contraseña por correo.").visto["credential-request"]);
});

test("datos de pago y contraseñas de archivos", () => {
  assert.ok(ids(C.analizarTexto("", "Deposita a la CLABE 002180700949216717 hoy").hallazgos).includes("cuenta-clabe"));
  assert.ok(!ids(C.analizarTexto("", "Pedido 002180700949216715").hallazgos).includes("cuenta-clabe"));
  assert.ok(ids(C.analizarTexto("", "Envía 0.5 BTC a la wallet bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh").hallazgos).includes("cartera-cripto"));
  assert.equal(C.analizarTexto("", "Contraseña del archivo: 4821").mencionaClave, true);
  assert.equal(C.analizarTexto("", "The password is Inv2026!").mencionaClave, true);
  assert.equal(C.analizarTexto("", "Cambia tu contraseña cada cierto tiempo para estar seguro.").mencionaClave, false);
});

test("texto disfrazado", () => {
  const zw = "\u200B";
  const t = C.analizarTexto("Aviso", `Tu c${zw}uenta ha sido sus${zw}pendida. Veri${zw}fica tu contra${zw}seña ahora.`);
  assert.ok(ids(t.hallazgos).includes("texto-invisibles"));
  // Los rellenos de los boletines (espacios de ancho cero entre espacios) no cuentan.
  const relleno = C.analizarTexto("Ofertas", "Novedades de la semana \u200C \u200C \u200C \u200C \u200C \u200C para ti");
  assert.ok(!ids(relleno.hallazgos).includes("texto-invisibles"));
  assert.ok(ids(C.analizarTexto("Aviso de РayPal", "Hola").hallazgos).includes("texto-alfabetos"));
  assert.ok(!ids(C.analizarTexto("Привет", "Это обычное письмо на русском языке про iPhone").hallazgos).includes("texto-alfabetos"));
});

test("correo de phishing completo = peligroso", () => {
  const r = C.analizarCorreo({
    remitente: { nombre: "PayPal", correo: "servicio@paypal-seguridad.com" },
    asunto: "Tu cuenta ha sido suspendida",
    cuerpo: "Detectamos actividad sospechosa. Tu cuenta ha sido suspendida. Verifica tu cuenta en las próximas 24 horas o será cancelada.",
    enlaces: [{ href: "https://paypal-seguridad.com/login", texto: "Verificar ahora" }],
    adjuntos: [],
  });
  assert.equal(r.nivel, "peligroso");
  assert.equal(r.enlacesRiesgo.length, 1);
  assert.equal(r.enlacesRiesgo[0].sev, "alta");
  assert.equal(r.puedeConfiar, false);
});

test("boletín legítimo con 300 enlaces de seguimiento", () => {
  const enlaces = [];
  for (let i = 0; i < 300; i++) enlaces.push({ href: `https://u5.ct.sendgrid.net/ls/click?upn=abc${i}`, texto: i % 7 ? "Ver producto" : "www.amazon.com.mx" });
  const r = C.analizarCorreo({
    remitente: { nombre: "Amazon.com.mx", correo: "store-news@amazon.com.mx" },
    asunto: "Ofertas de la semana",
    cuerpo: "Descubre las ofertas de esta semana en electrónica y hogar. ".repeat(40) + "Para dejar de recibir estos correos, haz clic en darte de baja.",
    enlaces, adjuntos: [],
  });
  assert.equal(r.nivel, "sin-alertas", JSON.stringify(ids(r.hallazgos)));
});

test("remitente de confianza: calla el texto, nunca los enlaces", () => {
  const base = {
    remitente: { nombre: "Tía Carmen", correo: "carmen.lopez55@gmail.com" },
    asunto: "Urgente", cuerpo: "Necesito que hagas una transferencia urgente hoy. Te paso la nueva cuenta bancaria para el depósito.",
    enlaces: [], adjuntos: [],
  };
  const sin = C.analizarCorreo(base);
  assert.ok(["sospechoso", "peligroso"].includes(sin.nivel), sin.nivel);
  // Confiar se ofrece hasta «sospechoso»; ante un «peligroso», no.
  assert.equal(sin.puedeConfiar, sin.nivel === "sospechoso");
  const leve = C.analizarCorreo({ ...base, asunto: "Hola", cuerpo: "¡Últimas horas! Oferta por tiempo limitado: 50% de descuento. Date de baja cuando quieras." });
  assert.equal(leve.puedeConfiar, leve.nivel !== "sin-alertas", leve.nivel);
  assert.equal(C.analizarCorreo({ ...base, confiable: true }).nivel, "sin-alertas");
  const conEnlace = C.analizarCorreo({ ...base, confiable: true, enlaces: [{ href: "https://paypa1.com/login", texto: "mira" }] });
  assert.equal(conEnlace.nivel, "peligroso");
});

test("fraude del CEO desde cuenta gratuita", () => {
  const r = C.analizarCorreo({
    remitente: { nombre: "Director General", correo: "director.general.mx@gmail.com" },
    asunto: "Urgente y confidencial",
    cuerpo: "Necesito que hagas una transferencia urgente hoy mismo a un proveedor nuevo. Es confidencial, no lo comentes con nadie. Te paso la nueva cuenta bancaria.",
    enlaces: [], adjuntos: [],
  });
  assert.ok(["sospechoso", "peligroso"].includes(r.nivel), r.nivel + " " + JSON.stringify(ids(r.hallazgos)));
});

test("solo texto alarmante no llega a peligroso", () => {
  const r = C.analizarCorreo({
    remitente: { nombre: "Banco", correo: "avisos@banco-ejemplo.com" },
    asunto: "Último aviso urgente",
    cuerpo: "Urgente: actividad sospechosa en tu cuenta. Acción inmediata requerida. Tu cuenta será bloqueada.",
    enlaces: [], adjuntos: [],
  });
  assert.notEqual(r.nivel, "peligroso");
});

test("señalar: qué se rodea al enseñar un engaño", () => {
  const trozos = (texto, h, frente) => C.senalar(texto, h, frente).map((m) => texto.slice(m.i, m.i + m.n) + (m.parece ? ">" + m.parece : ""));
  assert.deepEqual(trozos("paypa1-seguridad.com", { id: "imitacion-homoglifo", datos: { token: "paypal" } }), ["1>l"]);
  assert.deepEqual(trozos("rnicrosoft-soporte.com", { id: "remitente-homoglifo", datos: { token: "microsoft" } }), ["rn>m"]);
  assert.deepEqual(trozos("coro-sanrniguel.example", { id: "remitente-parecido-conocido", datos: {} }, "coro-sanmiguel.example"), ["rn"]);
  assert.deepEqual(trozos("coro-sanmiguel.example", { id: "remitente-parecido-conocido", datos: {} }), []);
  assert.deepEqual(trozos("Factura_8842.pdf.exe", { id: "adjunto-doble-extension", datos: {} }, "Factura_8842.pdf"), [".exe"]);
  assert.deepEqual(trozos("Factura_8842.pdf", { id: "adjunto-doble-extension", datos: {} }), []);
  assert.deepEqual(trozos("paypal.com", { id: "texto-enganoso", datos: {} }, "x"), []);
  assert.deepEqual(C.senalar("", { id: "imitacion-homoglifo" }), []);
  assert.deepEqual(C.senalar("abc", null), []);
});

test("disfraces: letras que no son lo que parecen", () => {
  assert.deepEqual(C.disfraces("paypa1.com").map((x) => x.ch + ">" + x.parece), ["1>l"]);
  assert.deepEqual(C.disfraces("pаypal.com").map((x) => x.parece), ["a"]);
  assert.deepEqual(C.disfraces("paypal.com"), []);
});

test("la puntuación tipográfica no esconde las frases", () => {
  // Los teléfonos y Word escriben «can’t» con apóstrofo curvo y «sign‑in» con
  // guion de no separación: tienen que pesar lo mismo que los del teclado.
  const recto = "I'm in a meeting and can't talk on the phone. Don't tell anyone. We noticed an unusual sign-in.";
  const curvo = "I\u2019m in a meeting and can\u2019t talk on the phone. Don\u2019t tell anyone. We noticed an unusual sign\u2011in.";
  const visto = (texto) => C.analizarTexto("", texto).visto;
  const pesos = (texto) => C.analizarTexto("", texto).hallazgos.map((h) => `${h.id}:${h.peso}`).sort();
  assert.ok(Object.keys(visto(recto)).length >= 2, `se esperaban varias reglas: ${JSON.stringify(visto(recto))}`);
  assert.deepEqual(visto(curvo), visto(recto));
  assert.deepEqual(pesos(curvo), pesos(recto));
  // Antes de normalizar, el texto curvo perdía las reglas con apóstrofo.
  assert.ok(visto(curvo)["bec-availability"] >= 2, JSON.stringify(visto(curvo)));
});
