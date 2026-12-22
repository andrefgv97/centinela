// Se ejecuta desde navegador.js con la extensión cargada, en el perfil temporal
// y con los mismos documentos locales. Ningún clic puede navegar a su destino.
"use strict";
module.exports = async function dinamico({ ctx, panel, comprobar, vigilar, mundoAislado, enAviso }) {
  const real = "https://photos.google.com/share/abc";
  const dudoso = "https://paypa1-seguridad.com/login";
  // El observador agrupa las mutaciones. Esperamos a la condición, no a que
  // transcurra un número fijo de cuadros o a que se cumpla el mínimo de 600 ms.
  async function esperar(condicion, caso) {
    const fin = Date.now() + 3500;
    do {
      if (await condicion()) return comprobar(true, caso);
      await new Promise((resolve) => setTimeout(resolve, 65));
    } while (Date.now() < fin);
    comprobar(false, caso);
  }
  const configurar = (correo) => panel.evaluate(async (correo) => {
    const m = await import("./comun.js");
    await chrome.storage.local.set({ correo });
    await m.sincronizar();
    return (await chrome.scripting.getRegisteredContentScripts()).some((s) => s.id === "correo");
  }, correo);
  const tocar = (page, selector, href) => page.evaluate(([selector, href]) => {
    const a = document.querySelector(selector);
    if (href) a.href = href;
    let llego = false;
    function recibir(e) { e.preventDefault(); llego = true; }
    a.addEventListener("click", recibir);
    a.click();
    a.removeEventListener("click", recibir);
    return { llego, alto: !!document.querySelector("centinela-alto") };
  }, [selector, href]);

  {
    const page = await ctx.newPage();
    vigilar(page, "gmail-dinamico");
    await page.goto("https://mail.google.com/mail/u/0/limpio.html");
    const mundo = await mundoAislado(ctx, page);
    const ficha = () => enAviso(mundo, 'return texto("centinela-ficha") || "";');
    const cerrar = () => enAviso(mundo, 'pulsar("centinela-alto", "No abrir");');
    await page.waitForSelector("centinela-ficha");
    const nuevo = await tocar(page, "#album", dudoso);
    comprobar(!nuevo.llego && nuevo.alto, "Gmail: se comprueba el destino actual incluso si cambia durante el mismo turno que el clic");
    await cerrar();
    await page.evaluate((url) => { document.querySelector("#album").href = url; }, dudoso);
    await esperar(async () => /paypa1-seguridad\.com/.test(await ficha()) && !!(await page.$("#album[data-centinela-riesgo]")),
      "Gmail: un enlace peligroso sustituye a uno legítimo en el mismo nodo");
    const bueno = await tocar(page, "#album", real);
    comprobar(bueno.llego && !bueno.alto, "Gmail: el enlace corregido se puede abrir de inmediato");
    await cerrar();

    // Reutilizar DOM y cambiar solo el nodo de texto, sin variar su longitud.
    const prisa = "Hola, ¿me puedes hacer una transferencia urgente hoy? Luego te explico.";
    await page.evaluate((n) => {
      document.querySelector("centinela-ficha")?.remove(); // Esperar a que termine la ronda de lectura.
      document.querySelector(".a3s p").textContent = "Fotos de hoy. ".padEnd(n, "b");
      document.querySelector("#album").setAttribute("aria-description", "Ir al álbum");
    }, prisa.length);
    await esperar(async () => /Sin señales/.test(await ficha()), "Gmail: sin advertencias al volver al mensaje legítimo");
    await page.evaluate((texto) => { document.querySelector(".a3s p").firstChild.data = texto; }, prisa);
    await esperar(async () => /Sospechoso/.test(await ficha()), "Gmail: detecta el cambio de texto aunque conserve longitud y nodo");
    await enAviso(mundo, 'pulsar("centinela-ficha", "Confiar en este remitente");');
    await esperar(async () => /¿Confiar en laura/.test(await ficha()), "Gmail: la confirmación corresponde al remitente actual");
    await page.evaluate(() => { document.querySelector(".gD").setAttribute("email", "segunda@example.org"); });
    await esperar(async () => /Confiar en este remitente/.test(await ficha()) && !/¿Confiar/.test(await ficha()),
      "Gmail: si cambia el remitente, se cancela la confirmación anterior");
    await page.evaluate((url) => {
      const a = document.querySelector("#album");
      document.querySelector(".a3s p").textContent = "Fotos del fin de semana";
      for (let i = 0; i < 45; i++) a.before(Object.assign(document.createElement("a"), { href: url, textContent: "Foto " }));
    }, real);
    await esperar(async () => /Sin señales/.test(await ficha()), "Gmail: una galería de fotos legítima no eleva el nivel por duplicación");
    await page.evaluate((url) => { document.querySelector("#album").href = url; }, dudoso);
    await esperar(async () => /paypa1-seguridad\.com/.test(await ficha()) && /Qué hacer/.test(await ficha()),
      "Gmail: la ficha pasa a peligrosa y se despliega cuando cambia el enlace 46");
    await page.evaluate(() => { document.querySelector("#album").href = "https://paypa1-cuenta.com/login"; });
    await esperar(async () => /paypa1-cuenta\.com/.test(await ficha()) && !/paypa1-seguridad/.test(await ficha()),
      "Gmail: el dominio visible en la ficha se renueva aunque el nivel y el motivo sean idénticos");
    await page.evaluate(() => { document.querySelector("#album").removeAttribute("href"); });
    await esperar(() => page.evaluate(() => {
      const a = document.querySelector("#album");
      return !a.hasAttribute("data-centinela-riesgo") && a.getAttribute("aria-description") === "Ir al álbum";
    }), "Gmail: al desaparecer el destino se borra la marca y se respeta la descripción accesible original");
    await page.evaluate(() => {
      const contenedor = document.createElement("div");
      contenedor.className = "aQA";
      const titulo = Object.assign(document.createElement("span"), { title: "febrero.pdf.exe", textContent: "febrero…" });
      contenedor.append(titulo);
      document.querySelector(".adn").append(contenedor);
    });
    await esperar(async () => /febrero\.pdf\.exe/.test(await ficha()), "Gmail: lee la extensión completa aunque el nombre visible esté recortado");
    await page.evaluate(() => { document.querySelector(".aQA span").title = "febrero.pdf"; });
    await esperar(async () => /Sin señales/.test(await ficha()), "Gmail: al corregir solo el nombre del adjunto se quita la advertencia");
    await page.evaluate((url) => {
      const a = document.querySelector("#album");
      for (let i = 0; i < 260; i++) a.before(Object.assign(document.createElement("a"), { href: url, textContent: "Foto " }));
    }, real);
    const fuera = await tocar(page, "#album", dudoso);
    comprobar(!fuera.llego && fuera.alto, "Gmail: un clic más allá de los 300 enlaces del análisis inicial también se comprueba");
    await cerrar();
    await page.evaluate(() => { document.querySelector(".ii").hidden = true; });
    await esperar(() => page.evaluate(() => !document.querySelector("centinela-ficha,[data-centinela-riesgo]")),
      "Gmail: al plegar el cuerpo se retiran la ficha y las marcas");
    await page.close();
  }

  {
    const page = await ctx.newPage();
    vigilar(page, "outlook-dinamico");
    await page.goto("https://outlook.office.com/mail/0/outlook.html");
    const mundo = await mundoAislado(ctx, page);
    await page.waitForSelector("centinela-ficha[data-flota]");
    await enAviso(mundo, 'raiz("centinela-ficha").querySelector(".cerrar").click();');
    await page.waitForSelector("centinela-ficha", { state: "detached" });
    await page.evaluate(() => {
      document.querySelector(".cabecera span").title = "otra@example.org";
      document.querySelector(".cabecera span").textContent = "Nuevo remitente";
      document.querySelector("[role=listitem]").title = "Pedido - recibo.pdf.exe";
    });
    await esperar(async () => /Nuevo remitente/.test(await enAviso(mundo, 'return texto("centinela-ficha");')),
      "Outlook: cerrar el aviso no oculta el mensaje siguiente cuando se recicla el panel");
    await enAviso(mundo, 'pulsar("centinela-ficha", "Ver los");');
    await esperar(async () => /recibo\.pdf\.exe/.test(await enAviso(mundo, 'return texto("centinela-ficha");')),
      "Outlook: el adjunto actualizado aparece en los motivos");
    await page.evaluate(() => { document.querySelector('[aria-label="Cuerpo del mensaje"]').contentEditable = "true"; });
    await esperar(() => page.evaluate(() => !document.querySelector("centinela-ficha,[data-centinela-riesgo]")),
      "Outlook: no se inspeccionan enlaces dentro de un borrador editable");
    await page.evaluate(() => { document.querySelector('[aria-label="Cuerpo del mensaje"]').contentEditable = "false"; });
    await esperar(() => page.evaluate(() => !!document.querySelector("#envuelto[data-centinela-riesgo]")),
      "Outlook: vuelve a analizar al regresar al modo lectura");

    const enlace = await tocar(page, "#envuelto");
    comprobar(enlace.alto && !enlace.llego, "Outlook: se frena el destino peligroso antes de apagar el módulo");
    if (panel) comprobar(!(await configurar(false)), "Correo: se cancela el registro de la extensión en los sitios de correo");
    else await mundo("activarCorreo(false)");
    await esperar(() => page.evaluate(() => !document.querySelector("centinela-ficha,centinela-alto,centinela-pista,[data-centinela-riesgo],[data-centinela-desc],#envuelto[aria-description]")),
      "Correo: apagar el módulo limpia el mensaje abierto, incluidas las marcas accesibles y la ventana modal");
    const apagado = await tocar(page, "#envuelto");
    comprobar(apagado.llego && !apagado.alto, "Correo: desactivado, deja de interceptar los clics sin recargar");
    if (panel) comprobar(await configurar(true), "Correo: el módulo vuelve a quedar registrado");
    else await mundo("activarCorreo(true)");
    await esperar(() => page.evaluate(() => document.querySelectorAll("centinela-ficha").length === 1 && !!document.querySelector("#envuelto[data-centinela-riesgo]")),
      "Correo: reactivado, vuelve a proteger el mensaje sin duplicar la ficha");
    await page.evaluate(() => {
      document.querySelector("[role=heading]").textContent = "Reunión";
      document.querySelector(".cabecera span + span").remove();
      document.querySelector(".cabecera span").title = "ventas@p\u0430ypal.example";
      document.querySelector("[role=list]").remove();
      document.querySelector('[aria-label="Cuerpo del mensaje"]').textContent = "Reunión del equipo";
    });
    await esperar(async () => /remitente mezcla alfabetos/.test(await enAviso(mundo, 'return texto("centinela-ficha");')),
      "Outlook: conserva el dominio Unicode completo al extraer el remitente del título");
    await page.evaluate(() => { document.querySelector(".cabecera span").title = "ventas@españa.example"; });
    await esperar(async () => /Sin señales/.test(await enAviso(mundo, 'return texto("centinela-ficha");')),
      "Outlook: un dominio legítimo con eñe no se confunde con una imitación");
    await page.close();
  }
};
