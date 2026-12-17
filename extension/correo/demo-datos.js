// Centinela — correos de mentira para la página de práctica («Ronda de guardia»).
// Son inventados. Los dominios terminan en .example (reservado para ejemplos:
// no existe en Internet) y la única dirección numérica es de un rango reservado
// para documentación, así que nada de esto lleva a ningún sitio real. La
// excepción es el aviso auténtico de Google, que apunta a su dominio oficial.
// Los enlaces van sin el prefijo del protocolo; la página se lo añade al
// dibujarlos y, además, impide que se abran.
//
//   respuesta: "alto" (hay que frenarlo), "pasar" (es de fiar) o "ambas"
//   nivel:     lo que dice el motor del último mensaje (lo comprueba
//              pruebas/demo.test.js para que la práctica no enseñe otra cosa)
//   parrafos:  texto, o una lista de trozos donde { t, h } es un enlace
//              (t: lo que se lee; h: adónde lleva)
(() => {
  "use strict";
  const correos = [
    {
      id: "paypal", respuesta: "alto", nivel: "peligroso",
      es: {
        asunto: "Tu cuenta ha sido limitada",
        mensajes: [{
          nombre: "PayPal Seguridad", correo: "servicio@paypa1-seguridad.example",
          parrafos: [
            "Estimado cliente:",
            "Detectamos actividad inusual y tu cuenta ha sido limitada. Verifica tu identidad en las próximas 24 horas o tu cuenta será suspendida de forma permanente.",
            [{ t: "www.paypal.com/verificar", h: "paypa1-seguridad.example/login" }],
            "Gracias por tu preferencia.",
          ],
        }],
        clave: "Lee el dominio letra por letra: «paypa1» lleva un 1 donde va la l. Y el enlace dice una dirección, pero abre otra.",
      },
      en: {
        asunto: "Your account has been limited",
        mensajes: [{
          nombre: "PayPal Security", correo: "service@paypa1-security.example",
          parrafos: [
            "Dear customer:",
            "We detected unusual activity and your account has been limited. Verify your identity within the next 24 hours or your account will be permanently suspended.",
            [{ t: "www.paypal.com/verify", h: "paypa1-security.example/login" }],
            "Thank you for being a customer.",
          ],
        }],
        clave: "Read the domain letter by letter: “paypa1” has a 1 where the l should be. And the link shows one address but opens another.",
      },
    },
    {
      id: "ensayo", respuesta: "pasar", nivel: "sin-alertas",
      es: {
        asunto: "Ensayo del jueves",
        mensajes: [{
          nombre: "Marta Ruiz", correo: "marta.ruiz@coro-sanmiguel.example",
          parrafos: [
            "¡Hola! Te confirmo el ensayo del jueves a las siete en el salón de siempre. Llevo impresas las partituras del Kyrie.",
            "¿Puedes traer el atril que sobra?",
            "Un abrazo, Marta",
          ],
        }],
        clave: "Escribe alguien conocido desde su dirección de siempre, sin enlaces, sin adjuntos y sin pedir nada raro. Puede pasar.",
      },
      en: {
        asunto: "Thursday rehearsal",
        mensajes: [{
          nombre: "Marta Ruiz", correo: "marta.ruiz@coro-sanmiguel.example",
          parrafos: [
            "Hi! Confirming Thursday’s rehearsal at seven in the usual hall. I’m bringing printed scores of the Kyrie.",
            "Could you bring the spare music stand?",
            "Hugs, Marta",
          ],
        }],
        clave: "Someone you know, writing from their usual address, with no links, no attachments and no odd requests. It may pass.",
      },
    },
    {
      id: "factura", respuesta: "alto", nivel: "peligroso",
      es: {
        asunto: "Factura pendiente 2291",
        mensajes: [{
          nombre: "Departamento de Facturación", correo: "facturas@servicios-contables.example",
          parrafos: [
            "Buenos días:",
            "Adjuntamos la factura pendiente de este mes. Le rogamos revisarla hoy mismo para evitar recargos.",
            "Atentamente, Departamento de Facturación",
          ],
          adjuntos: ["Factura_2291.pdf.exe"],
        }],
        clave: "El adjunto se llama «Factura_2291.pdf.exe». Parece un PDF, pero manda la última extensión: .exe es un programa.",
      },
      en: {
        asunto: "Outstanding invoice 2291",
        mensajes: [{
          nombre: "Billing Department", correo: "invoices@accounting-services.example",
          parrafos: [
            "Good morning:",
            "Please find attached this month’s outstanding invoice. Kindly review it today to avoid surcharges.",
            "Regards, Billing Department",
          ],
          adjuntos: ["Invoice_2291.pdf.exe"],
        }],
        clave: "The attachment is called “Invoice_2291.pdf.exe”. It looks like a PDF, but the last extension rules: .exe is a program.",
      },
    },
    {
      id: "google", respuesta: "pasar", nivel: "sin-alertas",
      es: {
        asunto: "Alerta de seguridad",
        mensajes: [{
          nombre: "Google", correo: "no-reply@accounts.google.com",
          parrafos: [
            "Se ha iniciado sesión en tu cuenta desde un dispositivo nuevo.",
            "Si fuiste tú, no tienes que hacer nada. Si no, revisa la actividad de tu cuenta.",
            [{ t: "Revisar actividad", h: "myaccount.google.com/notifications" }],
          ],
        }],
        clave: "Habla de seguridad, pero el remitente y el enlace son del dominio auténtico, google.com, y no mete prisa ni pide claves. Aun así, la costumbre sana es entrar tú escribiendo la dirección.",
      },
      en: {
        asunto: "Security alert",
        mensajes: [{
          nombre: "Google", correo: "no-reply@accounts.google.com",
          parrafos: [
            "There was a new sign-in to your account from a new device.",
            "If this was you, you don’t need to do anything. If not, check your account activity.",
            [{ t: "Check activity", h: "myaccount.google.com/notifications" }],
          ],
        }],
        clave: "It talks about security, but both the sender and the link belong to the genuine domain, google.com, and it neither rushes you nor asks for passwords. Even so, the healthy habit is to type the address yourself.",
      },
    },
    {
      id: "jefe", respuesta: "alto", nivel: "peligroso",
      es: {
        asunto: "¿Estás disponible?",
        mensajes: [{
          nombre: "Dirección General", correo: "direccion.general.oficina@gmail.com",
          parrafos: [
            "¿Estás disponible? Necesito que hagas una transferencia urgente hoy mismo a un proveedor nuevo.",
            "Estoy en una reunión y no puedo hablar por teléfono. Es confidencial: no lo comentes con nadie.",
            "Enviado desde mi móvil",
          ],
        }],
        clave: "Es el fraude del jefe: prisa, secreto y dinero, desde una cuenta gratuita que cualquiera puede abrir. Se confirma llamando a un número que ya tengas.",
      },
      en: {
        asunto: "Are you available?",
        mensajes: [{
          nombre: "Managing Director", correo: "managing.director.office@gmail.com",
          parrafos: [
            "Are you available? I need you to make an urgent wire transfer today to a new supplier.",
            "I’m in a meeting and can’t talk on the phone. This is confidential: don’t mention it to anyone.",
            "Sent from my phone",
          ],
        }],
        clave: "This is boss fraud: haste, secrecy and money, from a free account anyone can open. Confirm by calling a number you already have.",
      },
    },
    {
      id: "tienda", respuesta: "ambas", nivel: "precaucion",
      es: {
        asunto: "Último aviso: tu suscripción vence hoy",
        mensajes: [{
          nombre: "Tienda Lumen", correo: "avisos@tiendalumen.example",
          parrafos: [
            "¡Último aviso! Tu suscripción vence hoy. Renueva ahora o tu cuenta será cancelada y perderás tus descuentos.",
            [{ t: "Renovar suscripción", h: "tiendalumen.example/renovar" }],
            "Si ya renovaste, ignora este mensaje.",
          ],
        }],
        clave: "Mete prisa, pero escribe desde su propio dominio y el enlace va a ese mismo dominio. Ni alto ni confianza ciega: si te interesa, entra tú escribiendo la dirección.",
      },
      en: {
        asunto: "Final notice: your subscription expires today",
        mensajes: [{
          nombre: "Lumen Shop", correo: "notices@lumenshop.example",
          parrafos: [
            "Final notice! Your subscription expires today. Renew now or your account will be closed and you will lose your discounts.",
            [{ t: "Renew subscription", h: "lumenshop.example/renew" }],
            "If you have already renewed, ignore this message.",
          ],
        }],
        clave: "It rushes you, but it writes from its own domain and the link goes to that same domain. Neither a halt nor blind trust: if you care, go there by typing the address yourself.",
      },
    },
    {
      id: "alquiler", respuesta: "alto", nivel: "peligroso",
      es: {
        asunto: "Alquiler del salón",
        mensajes: [
          {
            nombre: "Marta Ruiz", correo: "marta.ruiz@coro-sanmiguel.example",
            parrafos: ["Les recuerdo que el sábado pagamos el alquiler del salón. Cada quien pone su parte, como siempre."],
          },
          {
            nombre: "Marta Ruiz", correo: "marta.ruiz@coro-sanrniguel.example",
            parrafos: [
              "Cambio de planes: hemos cambiado la cuenta del alquiler.",
              "Te paso la nueva cuenta de pago; haz la transferencia hoy mismo, por favor.",
            ],
          },
        ],
        clave: "Mismo nombre, otro dominio: «sanrniguel», con r y n, imita a «sanmiguel». Alguien se coló en la conversación para cambiar la cuenta del pago.",
      },
      en: {
        asunto: "Hall rental",
        mensajes: [
          {
            nombre: "Marta Ruiz", correo: "marta.ruiz@coro-sanmiguel.example",
            parrafos: ["A reminder that on Saturday we pay the hall rental. Everyone chips in their share, as usual."],
          },
          {
            nombre: "Marta Ruiz", correo: "marta.ruiz@coro-sanrniguel.example",
            parrafos: [
              "Change of plans: our bank account has changed.",
              "I’m sending you the new account details; please wire your share today.",
            ],
          },
        ],
        clave: "Same name, different domain: “sanrniguel”, with r and n, imitates “sanmiguel”. Someone slipped into the conversation to change the payment account.",
      },
    },
    {
      id: "biblioteca", respuesta: "pasar", nivel: "sin-alertas",
      es: {
        asunto: "Tu préstamo vence el viernes",
        mensajes: [{
          nombre: "Biblioteca Municipal", correo: "prestamos@biblioteca-delvalle.example",
          parrafos: [
            "Hola: el libro que tienes en préstamo vence este viernes.",
            "Puedes renovarlo en la web de la biblioteca o en el mostrador.",
            [{ t: "Renovar préstamo", h: "biblioteca-delvalle.example/renovar" }],
          ],
        }],
        clave: "Un aviso corriente: el enlace va al mismo dominio desde el que te escriben, no hay prisa exagerada y no pide claves.",
      },
      en: {
        asunto: "Your loan is due on Friday",
        mensajes: [{
          nombre: "Town Library", correo: "loans@valley-library.example",
          parrafos: [
            "Hello: the book you have on loan is due this Friday.",
            "You can renew it on the library’s website or at the desk.",
            [{ t: "Renew loan", h: "valley-library.example/renew" }],
          ],
        }],
        clave: "An ordinary notice: the link goes to the same domain that wrote to you, there is no exaggerated rush and it asks for no passwords.",
      },
    },
    {
      id: "paquete", respuesta: "alto", nivel: "peligroso",
      es: {
        asunto: "Tu paquete está retenido",
        mensajes: [{
          nombre: "Entregas Rápidas", correo: "aviso@entregas-rapidas.example",
          parrafos: [
            "Tu paquete está retenido en aduanas.",
            "Para liberarlo debes pagar 1,99 € de tasas en las próximas 12 horas. Si no, será devuelto al remitente.",
            [{ t: "Pagar tasas y liberar paquete", h: "203.0.113.7/aduana/pago" }],
          ],
        }],
        clave: "Te cobra una tasa pequeña con prisa, y el botón lleva a una dirección hecha solo de números. Si esperas un paquete, entra tú a la web de la mensajería.",
      },
      en: {
        asunto: "Your parcel is on hold",
        mensajes: [{
          nombre: "Swift Deliveries", correo: "notice@swift-deliveries.example",
          parrafos: [
            "Your parcel is being held at customs.",
            "To release it you must pay a €1.99 fee within the next 12 hours. Otherwise it will be returned to the sender.",
            [{ t: "Pay the fee and release the parcel", h: "203.0.113.7/customs/payment" }],
          ],
        }],
        clave: "It charges a small fee in a hurry, and the button leads to an address made only of numbers. If you are expecting a parcel, go to the courier’s website yourself.",
      },
    },
  ];

  globalThis.CENTINELA_DEMO = Object.freeze({ propio: "yo@mibuzon.example", correos: Object.freeze(correos) });
})();
