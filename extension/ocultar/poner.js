// Centinela — pone en la página las reglas de estilo que le pide ocultar.js (lo
// que dicen las listas) o propios.js (lo que tú elegiste). Corre aislado de la
// página. Primero las pone él mismo, para que el anuncio no llegue a verse, y
// enseguida pide al fondo que las ponga como «hoja del usuario»: esa la web ni
// la ve ni la puede quitar, y manda sobre sus propios estilos.
(() => {
  "use strict";
  if (globalThis.CentinelaPoner) return;

  // Al sacar un aviso encima de todo, muchas webs dejan la página sujeta: no
  // baja o no responde. Si lo que ocultas a mano es ese aviso, hay que soltarla.
  // En la lista de lo oculto se apunta con estas marcas.
  const SOLTAR = Object.freeze({
    "@desplazar": "html,body{overflow-y:visible!important}",
    "@colocar": "body{position:static!important}",
    "@pulsar": "html,body{pointer-events:auto!important}",
  });

  function poner(ocultar, estilos = []) {
    const css = ocultar.map((s) => s + "{display:none!important}").concat(estilos).join("\n");
    let hoja = null;
    try {
      hoja = new CSSStyleSheet();
      hoja.replaceSync(css);
      document.adoptedStyleSheets.push(hoja);
    } catch { hoja = null; }
    chrome.runtime.sendMessage({ centinela: "ocultar", ocultar, estilos }).then((puesta) => {
      if (puesta !== true || !hoja) return;
      const i = document.adoptedStyleSheets.indexOf(hoja);
      if (i >= 0) document.adoptedStyleSheets.splice(i, 1);
    }).catch(() => { /* el fondo no respondió: vale la que ya está puesta */ });
  }

  // Una ventana modal (<dialog>) deja inservible el resto de la página aunque no
  // se vea. Si está oculta, se cierra, como si pulsaras su aspa.
  const cerrarOcultas = () => [...document.querySelectorAll("dialog:modal")].filter((d) => {
    if (d.checkVisibility()) return false;
    d.close();
    return true;
  });

  globalThis.CentinelaPoner = Object.freeze(Object.assign(poner, { SOLTAR, cerrarOcultas }));
})();
