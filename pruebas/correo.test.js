// Pruebas del motor de Correo seguro. Ejecutar: node --test pruebas/
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
require("../extension/correo/datos.js");
require("../extension/correo/motor.js");
const C = globalThis.CentinelaCorreo;

const ids = (lista) => lista.map((h) => h.id);
const host = (h) => new URL("http://" + h).hostname;
const imitacion = (h) => C.clasificarDominio(host(h)).imitacion?.tipo ?? null;

test("dominios oficiales no se marcan", () => {
  for (const h of ["paypal.com", "www.paypal.com.mx", "amazon.de", "login.microsoftonline.com", "bbva.mx",
    "mercadolibre.com.mx", "accounts.google.com", "sat.gob.mx"]) {
    const c = C.clasificarDominio(host(h));
    assert.equal(c.imitacion, null, h);
  }
});

test("imitaciones de marca", () => {
  assert.equal(imitacion("paypa1.com"), "homoglifo");
  assert.equal(imitacion("rnicrosoft.com"), "homoglifo");
  assert.equal(imitacion("xn--pypal-4ve.com"), "homoglifo"); // pаypal con "а" cirílica
  assert.equal(imitacion("paypal.com.cuenta-segura.ru"), "marca-en-subdominio");
  assert.equal(imitacion("paypal-seguridad.com"), "marca-con-palabra");
  assert.equal(imitacion("bancomer-alertas.com"), "marca-con-palabra");
  // Auditoría 14: ya no hace falta que la primera letra coincida.
  assert.equal(imitacion("baypal.com"), "parecido");
  assert.ok(imitacion("nicrosoft-login.com"));
});

test("sin falsos positivos conocidos de la demo", () => {
  // Auditoría 2: dominio cirílico legítimo que no imita ninguna marca.
  assert.equal(imitacion("орех.рф"), null);
  assert.equal(C.clasificarDominio(host("орех.рф")).mezcla, false);
  // Auditoría 4: "cl" -> "d" ya no convierte clhl en dhl.
  assert.equal(imitacion("clhl.com"), null);
  assert.equal(imitacion("email.com"), null);
});

test("enlace con texto engañoso", () => {
  const r = C.analizarEnlace("https://paypa1-verify.com/login", "www.paypal.com");
  assert.ok(ids(r.hallazgos).includes("texto-enganoso"));
});

test("boletín con rastreador no es texto engañoso (auditoría 1)", () => {
  const r = C.analizarEnlace("https://u123.ct.sendgrid.net/ls/click?upn=abc", "www.amazon.com.mx");
  assert.ok(!ids(r.hallazgos).includes("texto-enganoso"));
});

test("Safe Links y redirecciones se desenvuelven", () => {
  const destino = encodeURIComponent("https://paypal.com.cuenta-segura.ru/login");
  const r = C.analizarEnlace(`https://nam02.safelinks.protection.outlook.com/?url=${destino}&data=x`, "Inicia sesión");
  assert.ok(ids(r.hallazgos).includes("imitacion-marca-en-subdominio"));
  const g = C.analizarEnlace(`https://www.google.com/url?q=${destino}`, "aquí");
  assert.ok(ids(g.hallazgos).includes("imitacion-marca-en-subdominio"));
});

test("parámetro señuelo no esconde el destino real (auditoría 6)", () => {
  const r = C.analizarEnlace("https://redir.ejemplo.net/go?url=https://wikipedia.org&next=https://paypa1.com/login", "x");
  assert.ok(ids(r.hallazgos).includes("imitacion-homoglifo"));
});

test("trucos de dirección", () => {
  assert.ok(ids(C.analizarEnlace("https://www.paypal.com@203.0.113.9/login").hallazgos).includes("usuario-en-url"));
  const local = C.analizarEnlace("http://192.168.1.1/admin").hallazgos[0];
  assert.equal(local.id, "ip-local"); // auditoría 12: pesa más que una IP pública
  assert.ok(local.peso > 0.6);
  assert.ok(ids(C.analizarEnlace("ms-msdt:/id PCWDiagnostic").hallazgos).includes("esquema-ms-msdt"));
  assert.ok(ids(C.analizarEnlace("https://bit.ly/abc").hallazgos).includes("acortador"));
  assert.ok(ids(C.analizarEnlace("https://ejemplo.com/factura.exe").hallazgos).includes("descarga-ejecutable"));
  // auditoría 5: un .js en la consulta no es una descarga.
  assert.ok(!ids(C.analizarEnlace("https://cdn.ejemplo.com/x?file=jquery.min.js").hallazgos).includes("descarga-ejecutable"));
});

test("el texto nombra una marca pero lleva a otro sitio (auditoría 15)", () => {
  const r = C.analizarEnlace("https://cuenta-verificacion.top/acceso", "Inicia sesión en PayPal");
  assert.ok(ids(r.hallazgos).includes("marca-en-texto"));
  const ok = C.analizarEnlace("https://www.paypal.com/signin", "Inicia sesión en PayPal");
  assert.equal(ok.hallazgos.length, 0);
});

test("remitente", () => {
  const a = C.analizarRemitente({ nombre: "PayPal Seguridad", correo: "avisos.paypal2024@gmail.com" });
  assert.ok(ids(a.hallazgos).includes("marca-desde-gratuito"));
  const b = C.analizarRemitente({ nombre: "PayPal", correo: "service@paypal.com.mx" });
  assert.equal(b.hallazgos.length, 0);
  const c = C.analizarRemitente({ nombre: "soporte@bbva.mx", correo: "x@dominio-raro.ru" });
  assert.ok(ids(c.hallazgos).includes("nombre-con-correo"));
  const d = C.analizarRemitente({ nombre: "Servicio", correo: "alertas@paypa1.com" });
  assert.equal(d.hallazgos[0].sev, "critica");
  // auditoría 7: gmail.com es de Google, pero un remitente "Google" desde gmail no es oficial.
  const e = C.analizarRemitente({ nombre: "Google Security", correo: "google.alerta@gmail.com" });
  assert.ok(ids(e.hallazgos).includes("marca-desde-gratuito"));
});

test("adjuntos", () => {
  const n = (x, ctx) => ids(C.analizarAdjunto(x, ctx));
  assert.ok(n("factura.pdf.exe").includes("adjunto-doble-extension"));
  assert.ok(n("factura.pdf_.exe").includes("adjunto-doble-extension")); // auditoría 9
  assert.ok(n("informe.docm.exe").includes("adjunto-doble-extension")); // auditoría 9
  assert.ok(n("factura.pdf.exe\u200B").includes("adjunto-doble-extension")); // auditoría 8
  assert.ok(n("factura.pdf.exe.").includes("adjunto-doble-extension")); // auditoría 8
  assert.ok(n("foto\u202Egpj.exe").includes("adjunto-bidi"));
  assert.ok(n("documento.pdf          .scr").some((x) => x === "adjunto-espacios" || x === "adjunto-doble-extension"));
  assert.ok(n("documento          .scr").includes("adjunto-espacios"));
  assert.ok(n("pago.html").includes("adjunto-html"));
  assert.ok(n("pedido.xlsm").includes("adjunto-macros"));
  assert.ok(n("setup.iso").includes("adjunto-ejecutable"));
  assert.ok(n("fotos.zip").includes("adjunto-comprimido"));
  assert.ok(n("fotos.zip", { mencionaClave: true }).includes("adjunto-comprimido-clave"));
  assert.deepEqual(n("contrato.pdf"), []);
  assert.deepEqual(n("foto.jpg"), []);
});

test("negación solo dentro de la misma oración (auditoría 13)", () => {
  const t = C.analizarTexto("Aviso", "No compartas tu clave con nadie. Ingresa tu contraseña y NIP aquí para continuar.");
  assert.ok(t.visto["credential-request"]);
  const ok = C.analizarTexto("Aviso", "Nunca te pediremos que ingreses tu contraseña por correo.");
  assert.ok(!ok.visto["credential-request"]);
});

test("datos de pago", () => {
  assert.ok(ids(C.analizarTexto("", "Deposita a la CLABE 002180700949216717 hoy").hallazgos).includes("cuenta-clabe"));
  assert.ok(!ids(C.analizarTexto("", "Pedido 002180700949216715").hallazgos).includes("cuenta-clabe"));
  assert.ok(ids(C.analizarTexto("", "Envía 0.5 BTC a la wallet bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh").hallazgos).includes("cartera-cripto"));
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
});

test("boletín legítimo de una tienda = sin alertas o precaución", () => {
  const r = C.analizarCorreo({
    remitente: { nombre: "Amazon.com.mx", correo: "store-news@amazon.com.mx" },
    asunto: "Ofertas de la semana",
    cuerpo: "Descubre las ofertas de esta semana en electrónica y hogar. Para dejar de recibir estos correos, haz clic en darte de baja.",
    enlaces: [
      { href: "https://www.amazon.com.mx/deals?ref_=pe", texto: "Ver ofertas" },
      { href: "https://u5.ct.sendgrid.net/ls/click?upn=abc", texto: "www.amazon.com.mx" },
      { href: "https://www.amazon.com.mx/gp/help", texto: "Ayuda" },
    ],
    adjuntos: [],
  });
  assert.ok(["sin-alertas", "precaucion"].includes(r.nivel), r.nivel + " " + JSON.stringify(ids(r.hallazgos)));
});

test("correo personal normal = sin alertas", () => {
  const r = C.analizarCorreo({
    remitente: { nombre: "Laura Gómez", correo: "laura.gomez@gmail.com" },
    asunto: "Fotos del viaje",
    cuerpo: "¡Hola! Te paso las fotos del fin de semana. Nos vemos el jueves.",
    enlaces: [{ href: "https://photos.google.com/share/abc", texto: "Álbum" }],
    adjuntos: ["playa.jpg", "itinerario.pdf"],
  });
  assert.equal(r.nivel, "sin-alertas", JSON.stringify(ids(r.hallazgos)));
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
