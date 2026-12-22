// Regresiones de Correo seguro. Los enlaces son cadenas de prueba, nunca se abren.
// Verificamos la señal concreta además del color para que otra regla no tape el fallo.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
require("../extension/correo/datos.js");
require("../extension/correo/motor.js");
const C = globalThis.CentinelaCorreo;
const tiene = (r, id) => r.hallazgos.some((h) => h.id === id);
function correo(c) {
  const r = C.analizarCorreo(c);
  assert.equal(r.cuenta.fallos, 0);
  return r;
}

test("avisos de prevención en español e inglés no piden credenciales", () => {
  for (const cuerpo of [
    "No comparta su contraseña con terceros.", "Nunca proporcione su NIP por teléfono.",
    "No envíe su código de verificación por correo.", "Nadie de soporte le pedirá que confirme su identidad.",
    "Never share your password.", "Do not share your verification code.",
    "Don’t share your one-time passcode.", "Never send your password over email.",
    "We will never ask you to enter your password.",
  ]) {
    const r = correo({ cuerpo });
    assert.equal(tiene(r, "texto-credential-request"), false, cuerpo);
    assert.equal(r.nivel, "sin-alertas", cuerpo);
  }
});

test("una advertencia no anula otra solicitud en una frase distinta o tras una salvedad", () => {
  for (const [cuerpo, verbo] of [
    ["Nunca te pediremos tu contraseña, pero envía tu código de verificación.", "envia"],
    ["No comparta su NIP. Introduzca su contraseña.", "introduzca"],
    ["Never share your password, but send your PIN.", "send"],
    ["Do not share your PIN. Enter your password.", "enter"],
    ["Verify your account. Never share your code.", "verify"],
  ]) {
    const h = correo({ cuerpo }).hallazgos.find((x) => x.id === "texto-credential-request");
    assert.ok(h?.datos.ejemplo.startsWith(verbo + " "), cuerpo);
    assert.equal(h.datos.veces, 1, cuerpo);
  }
});

test("la tipografía de ancho completo mantiene las señales del texto en ambos idiomas", () => {
  for (const cuerpo of ["Ｖｅｒｉｆｙ your account", "Ｃｏｎｆｉｒｍａ tu identidad"]) {
    const r = correo({ cuerpo, remitente: { nombre: "PayPal", correo: "pruebas@gmail.com" } });
    assert.ok(tiene(r, "texto-credential-request"), cuerpo);
    assert.ok(tiene(r, "combo-credenciales"), cuerpo);
    assert.equal(r.nivel, "peligroso");
  }
});

test("un ticker de criptomoneda no cuenta dentro de otra palabra", () => {
  for (const t of ["Together with Beth", "Whether or not", "Un método sencillo"]) {
    assert.equal(C.analizarTexto("", t).cripto, false, t);
  }
  for (const t of ["0.1 ETH", "Bitcoin", "criptomonedas", "cryptocurrency"]) {
    assert.equal(C.analizarTexto("", t).cripto, true, t);
  }
});

test("la cuenta propia internacionalizada se compara en Unicode también si llega como punycode", () => {
  const dominio = "catálogo.example", ascii = new URL("https://" + dominio).hostname;
  for (const propio of ["yo@" + dominio, "yo@" + ascii]) {
    const ajeno = correo({ propio, remitente: { correo: "ventas@catálogoo.example" } });
    assert.ok(tiene(ajeno, "remitente-parecido-propio"));
    assert.equal(ajeno.puedeConfiar, false);
    const mismo = correo({ propio, remitente: { correo: "ventas@correo." + ascii } });
    assert.equal(mismo.nivel, "sin-alertas");
  }
});

test("una dirección internacionalizada en el nombre puede ser la misma dirección real", () => {
  assert.equal(C.extraerCorreo("a".repeat(60000) + " <ana@equipo.example>"), "ana@equipo.example");
  assert.equal(C.extraerCorreo("Equipo técnico"), "");
  for (const dominio of ["música.example", "пример.рф"]) {
    const ascii = new URL("https://" + dominio).hostname;
    for (const visible of [dominio, ascii]) {
      const quien = { nombre: "Equipo <info@" + visible + ">", correo: "info@" + ascii };
      assert.equal(C.extraerCorreo(quien.nombre), "info@" + visible);
      assert.equal(correo({ remitente: quien }).nivel, "sin-alertas");
      assert.ok(tiene(correo({ remitente: { ...quien, correo: "info@distinto.example" } }), "nombre-con-correo"));
    }
  }
});

test("una ruta de descarga de instalador, script o acceso remoto se marca aun con consulta o fragmento", () => {
  for (const ext of ["dmg", "pkg", "command", "scpt", "rdp", "msi", "sh"]) {
    const href = "https://descargas.example/Adjunto%2E" + ext.toUpperCase() + "?id=7#detalle";
    const r = correo({ enlaces: [{ href }], confiable: true });
    assert.equal(r.enlacesRiesgo.length, 1, ext);
    assert.equal(r.enlacesRiesgo[0].motivo, "descarga-ejecutable", ext);
    assert.equal(r.enlacesRiesgo[0].sev, "alta");
  }
  for (const ruta of ["nota.dmg.txt", "info?archivo=ejemplo.pkg", "referencia.sh/ayuda", "audio.wav"]) {
    const r = correo({ enlaces: [{ href: "https://descargas.example/" + ruta }] });
    assert.equal(r.enlacesRiesgo.length, 0, ruta);
  }
});

test("los datos web incrustados reciben aviso sin interpretar su contenido", () => {
  for (const href of ["data:text/html,ejemplo", "DATA:Text/HTML;charset=UTF-8,ejemplo",
    "data:application/xhtml+xml,ejemplo", "data:image/svg+xml;base64,WA==", "data:text/javascript,"]) {
    const r = correo({ enlaces: [{ href, texto: "Vista previa" }] });
    assert.equal(r.enlacesRiesgo[0]?.motivo, "esquema", href);
    assert.equal(r.enlacesRiesgo[0].sev, "alta");
    assert.equal(C.analizarEnlace(href).inocuo, false);
  }
  for (const href of ["data:text/plain,text/html", "data:image/png;base64,WA==", "mailto:a@example.org", "constructor:"]) {
    assert.equal(correo({ enlaces: [{ href }] }).enlacesRiesgo.length, 0, href);
  }
});

test("redirecciones con varios candidatos conservan el destino que motivó el aviso", () => {
  const normal = encodeURIComponent("https://archivo.example/"),
    peligro = encodeURIComponent("https://paypa1.example/");
  for (const [a, b] of [[normal, peligro], [peligro, normal]]) {
    for (const href of [
      "https://www.google.com/url?q=" + a + "&url=" + b,
      "https://example.safelinks.protection.outlook.com/?url=" + a + "&url=" + b,
      "https://redir.example/?url=" + a + "&next=" + b,
    ]) {
      const r = correo({ enlaces: [{ href }] });
      assert.equal(r.enlacesRiesgo[0]?.motivo, "imitacion-homoglifo", href);
      assert.equal(r.enlacesRiesgo[0].destino, "paypa1.example", href);
      assert.equal(r.enlacesRiesgo[0].href, href);
    }
  }
});

test("un enlace envuelto dos veces conserva el aviso y un destino coherente pasa", () => {
  const enlace = (d) => "https://example.safelinks.protection.outlook.com/?url=" +
    encodeURIComponent("https://www.google.com/url?q=" + encodeURIComponent("https://" + d + "/"));
  const r = correo({ enlaces: [{ href: enlace("paypa1.example"), texto: "www.paypal.com" }] });
  assert.ok(tiene(r, "texto-enganoso"));
  assert.equal(r.enlacesRiesgo[0].destino, "paypa1.example");
  const ok = correo({ enlaces: [{ href: enlace("www.paypal.com"), texto: "www.paypal.com" }] });
  assert.equal(ok.enlacesRiesgo.length, 0);
  assert.equal(ok.nivel, "sin-alertas");
});

test("la extensión real sigue a la vista al abreviar nombres largos o con relleno", () => {
  for (const [nombre, ext] of [
    ["A".repeat(110) + ".pdf.command", ".command"],
    ["Foto📸".repeat(30) + ".jpg.SCPT", ".SCPT"],
    ["Partitura.pdf" + " ".repeat(80) + ".exe", ".exe"],
  ]) {
    const r = correo({ adjuntos: [nombre], confiable: true });
    const h = r.hallazgos.find((h) => h.id === "adjunto-doble-extension");
    assert.equal(r.nivel, "peligroso", ext);
    assert.ok(h?.datos.es.endsWith(ext), ext);
    assert.ok(h.datos.archivo.endsWith(ext), ext);
    assert.deepEqual(C.senalar(h.datos.es, h, h.datos.dice).map(({ i, n }) => h.datos.es.slice(i, i + n)), [ext]);
  }
});

test("la confianza nunca oculta un formulario de contraseña ni un adjunto con clave", () => {
  const remitente = { correo: "equipo@taller.example" };
  for (const confiable of [true, false]) {
    const a = correo({ remitente, confiable, formularios: { total: 1, clave: 1 } });
    assert.ok(tiene(a, "formulario-clave"));
    assert.equal(a.nivel, "peligroso");
    assert.equal(a.puedeConfiar, false);
    const b = correo({ remitente, confiable, adjuntos: ["plan.7z"], cuerpo: "Password: abc123" });
    assert.ok(tiene(b, "adjunto-comprimido-clave"));
    assert.equal(b.nivel, "sospechoso");
    assert.equal(b.puedeConfiar, false);
    const c = correo({ remitente, confiable, adjuntos: ["plan.7z"], cuerpo: "Aquí está el plan." });
    assert.equal(c.nivel, "sin-alertas");
  }
});

test("el último enlace y el último adjunto dentro de los límites cuentan sin duplicar avisos", () => {
  const visita = { href: "https://equipo.example/fotos", texto: "Fotos" };
  const alerta = { href: "https://paypa1.example/", texto: "Aviso" };
  const r = correo({
    enlaces: [...Array(299).fill(visita), alerta],
    adjuntos: [...Array(49).fill("ensayo.wav"), "ensayo.wav.command"],
  });
  assert.equal(r.cuenta.enlaces, 2);
  assert.equal(r.enlacesRiesgo.length, 1);
  assert.equal(r.enlacesRiesgo[0].href, alerta.href);
  assert.ok(tiene(r, "adjunto-doble-extension"));
  assert.equal(r.nivel, "peligroso");
});

test("en texto plano, una restricción de acceso y una petición bancaria bastan para sospechar", () => {
  for (const cuerpo of [
    "Su acceso a la banca ha sido restringido. Confirme su información personal.",
    "Hemos limitado temporalmente su acceso. Actualice su perfil para continuar.",
    "Su acceso a la cuenta está restringido. Verifique los datos de la tarjeta de crédito.",
    "Your online banking access is restricted. Please confirm your personal information.",
    "We have limited access to your account. Please update your profile.",
    "Your account access has been restricted. Please verify your credit card details.",
    "Verify your banking credentials. We have restricted access to your account.",
  ]) {
    const r = correo({ cuerpo });
    assert.ok(tiene(r, "texto-account-threat"), cuerpo);
    assert.ok(tiene(r, "texto-credential-request"), cuerpo);
    assert.equal(r.nivel, "sospechoso", cuerpo);
    assert.equal(r.cuenta.enlaces, 0);
  }
});

test("la actualización de perfil por sí sola y un aviso preventivo no activan la petición de datos", () => {
  for (const cuerpo of [
    "Puedes actualizar tu perfil para el concierto de mañana.",
    "Update your profile picture before the event.",
    "Tu acceso está restringido. Nunca te pediremos que confirmes tu información personal.",
    "Your account access is restricted. We will never ask you to verify your credit card details.",
  ]) {
    const r = correo({ cuerpo });
    assert.equal(tiene(r, "texto-credential-request"), false, cuerpo);
    assert.equal(r.nivel, "sin-alertas", cuerpo);
  }
});

test("la petición de anticipo junto a bienes o fondos ajenos se detecta sin enlaces ni adjuntos", () => {
  for (const cuerpo of [
    "Es la única beneficiaria de estos bienes sin reclamar. Pague una comisión por adelantado.",
    "You are the sole beneficiary of the estate. Pay a commission in advance.",
    "Necesito su ayuda para transferir activos al extranjero. Debe abonar una pequeña cuota para liberar el dinero.",
    "I need your assistance to transfer funds abroad. A remittance fee is required.",
  ]) {
    const r = correo({ cuerpo });
    assert.ok(tiene(r, "texto-inheritance"), cuerpo);
    assert.ok(tiene(r, "texto-advance-fee"), cuerpo);
    assert.ok(tiene(r, "combo-anticipo"), cuerpo);
    assert.equal(r.nivel, "peligroso", cuerpo);
  }
});

test("un tarifario o la designación ordinaria de un beneficiario no implican herencia", () => {
  for (const cuerpo of [
    "Consulte aquí las comisiones para transferir fondos al extranjero.",
    "Mañana puede añadir un beneficiario a su póliza.",
    "View the transfer fees before you transfer funds abroad.",
    "You can set a new beneficiary online. No transfer fees apply.",
  ]) {
    const r = correo({ cuerpo });
    assert.equal(tiene(r, "texto-inheritance"), false, cuerpo);
    assert.equal(tiene(r, "combo-anticipo"), false, cuerpo);
    assert.ok(["sin-alertas", "precaucion"].includes(r.nivel), cuerpo);
  }
});
