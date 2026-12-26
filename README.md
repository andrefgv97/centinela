# Centinela

Extensión para navegadores Chromium (Chrome, Edge, Brave, Vivaldi, Opera) que bloquea anuncios, rastreadores y páginas peligrosas y, si tú lo enciendes, te avisa de correos sospechosos en Gmail y Outlook web.

- **No tiene telemetría ni se conecta a ninguna parte.** Las listas de bloqueo van dentro de la extensión y solo cambian cuando instalas otra versión. La única descarga posible es la de las firmas de ClamAV, en los paquetes con antivirus y cuando pulsas **Actualizar firmas**.
- **El navegador hace el trabajo.** Usa Manifest V3 y `declarativeNetRequest`: Chrome aplica las reglas por su cuenta, Centinela no ve las peticiones y nadie apunta qué visitas.
- **Pide lo mínimo.** De entrada solo puede «bloquear contenido en cualquier página», que es como Chrome lo llama. Lo que necesita entrar en una web viene apagado: el permiso se da al encenderlo y se devuelve al apagarlo.
- **Se puede revisar.** Todo el código está aquí, en español y sin comprimir, con su [informe de auditoría](AUDITORIA.md).
- En español y en inglés, de día y de noche. Funciona con la versión 120 del navegador o posterior.

![Un periódico inventado, sin Centinela y con él: con él no hay anuncios, ni el hueco que dejan, ni aviso de cookies](capturas/antes-despues.jpg)

## Instalar

Descarga el ZIP que te toque de [la última versión](https://github.com/andrefgv97/centinela/releases/latest):

| Archivo | Para quién |
|---|---|
| `Centinela-…-Extension.zip` | Cualquier sistema: Windows, Mac, Linux o ChromeOS. Trae todo menos el antivirus ClamAV |
| `Centinela-…-Mac-Universal.zip` | macOS 14.8 o posterior, con ClamAV |
| `Centinela-…-Linux-x64.zip` | Linux x86_64 con glibc 2.34 o posterior, con ClamAV |

**La extensión sola**

1. Descomprime el ZIP en una carpeta que vayas a conservar: el navegador la lee de ahí.
2. Abre `chrome://extensions` (o `edge://extensions`, `brave://extensions`…) y activa el **Modo de desarrollador**.
3. Pulsa **Cargar descomprimida** y elige la carpeta `extension`. Se abre el puesto de mando, donde decides qué más encender.

**Con antivirus, en Mac o Linux.** Abre **Iniciar Centinela** y elige tu navegador; en Linux, `"./Iniciar Centinela" chrome` en una terminal, sin sudo. Prepara el motor para tu usuario y te dice qué carpeta cargar en el paso 3. Los detalles, y cómo quitarlo, están en [su guía](antivirus/LEEME.md). El paquete de Mac no está notarizado por Apple: si el sistema no lo deja abrir, la guía dice qué hacer.

**Si ya tenías Centinela**, repite los pasos con la versión nueva en otra carpeta. Desde la 1.5.0 ocupa el sitio de la anterior y conserva tus ajustes, permisos, sitios en pausa y remitentes de confianza. Las anteriores son otra extensión para el navegador: quítalas para no tener dos.

## Usar

Pulsa el icono. Arriba está el centinela, un autómata de latón con un farol por cabeza: su nota dice qué vigila y, si no hay nada encendido, se queda dormido.

<img src="capturas/ventana.jpg" width="600" alt="La ventana del icono: a la izquierda, los interruptores de anuncios y rastreadores; a la derecha, los de Correo seguro">

**Anuncios y rastreadores**

- **Bloqueo activo** enciende o apaga todo el bloqueo y cuenta las peticiones que bloqueó en la página que estás viendo.
- **Pausar en este sitio** lo apaga solo en esa web, por si algo se rompe.
- **Ocultar anuncios** quita de la vista los anuncios que sirve la propia web y los huecos que dejan los demás. Conoce más de 11 000 webs una por una.
- **Ocultar avisos de cookies** quita los avisos que tapan la página. No acepta ni rechaza nada en tu nombre: si una web no te deja seguir sin responder, ponla en pausa.
- **Anuncios de YouTube** quita los de los videos, los Shorts y la portada.
- **Ocultar algo de esta página**: señalas lo que sobra y no vuelve a salir. Si es un aviso que dejaba la página sin poder bajar, también la suelta. Se deshace desde el mismo icono.

Ocultar anuncios, ocultar avisos de cookies y los enlaces sin rastreo necesitan permiso para todas las webs; YouTube y Correo seguro, solo para las suyas; ocultar algo de una página, solo para esa. Chrome lo anuncia como «leer y cambiar tus datos» porque no distingue para qué se usa. Centinela no guarda ni envía nada de lo que hay en las páginas.

**Correo seguro**

- **Avisar de correos peligrosos** enciende el aviso en Gmail y Outlook web. Funciona aunque el bloqueo esté apagado.
- **Avisar también si no hay alertas** deja una línea discreta en los correos en los que no se encontró nada.
- **Practicar con ejemplos** y **Revisar un archivo** abren sus dos páginas, que se explican más abajo.

**Más opciones** abre el puesto de mando, con lo anterior y además:

- **Ventanas emergentes y páginas trampa**: no deja que otras webs te abran publicidad ni que cargue una página que solo sirve para eso. Viene encendido.
- **Páginas peligrosas conocidas**: cierra el paso a webs que reparten programas maliciosos, soportes falsos o descargas trampa. Viene encendido. Si Centinela cierra una página, el icono lo dice y te deja entrar si insistes.
- **Enlaces sin rastreo**: al abrir un enlace le quita las etiquetas que cuentan de dónde vienes (`utm_source`, `fbclid`, `gclid`…).
- Los **sitios en pausa**, **lo que ocultaste a mano** y los **remitentes de confianza**, para verlos y cambiarlos.
- **Las listas**: de qué fecha y revisión son, y un aviso cuando pasa el tiempo sin que instales otra versión.
- **Guardar y recuperar**: una copia de tus decisiones, en un archivo que solo tienes tú, para llevarlas a otro equipo.

**Ajustes** cambia el idioma y el tema, apaga las animaciones y regula la opacidad de los paneles.

Los cambios del bloqueo se ven al recargar la página, y el icono te ofrece hacerlo. Los del correo se aplican al momento.

## Anuncios de YouTube

YouTube sirve sus anuncios desde los mismos servidores que los videos, así que bloquear direcciones no basta. Al encender esta opción, Centinela añade un pequeño script ([`extension/youtube/youtube.js`](extension/youtube/youtube.js)) que solo se ejecuta en YouTube:

1. Borra los datos de anuncios de lo que recibe el reproductor antes de que YouTube los lea, también en los Shorts. El anuncio nunca se programa.
2. Se salta la espera de 17 segundos con la que YouTube castiga a quien bloquea anuncios.
3. Si aun así se cuela alguno, lo silencia, pulsa «Omitir» y lo lleva al final.

También oculta los recuadros de anuncios y bloquea las direcciones que los miden.

YouTube cambia su sistema a menudo para esquivar a los bloqueadores. Es posible que algún día vuelvan los anuncios o el aviso de «bloqueadores de anuncios no permitidos»: entonces hay que ajustar el script.

## Correo seguro

Cuando abres un correo en Gmail o en Outlook web, Centinela lo revisa en tu propio equipo y pone una ficha con el veredicto: **Sin alertas**, **Precaución**, **Sospechoso** o **Peligroso**. En Gmail la ficha va justo encima del mensaje; en Outlook flota abajo a la derecha, sin tocar la página.

La idea es mirar el correo al trasluz. Cuando algo no coincide, la ficha lo enseña en dos renglones, **Dice** y **Es**, con las letras que cambian rodeadas en rojo:

```
DICE  PayPal Seguridad
ES    servicio@paypa1-seguridad.com      ← el 1 va rodeado: parece una «l»
```

Qué revisa:

- **Enlaces**: dominios que imitan a una marca (`paypa1.com`, `paypal-seguridad.com`, letras de otros alfabetos), texto que muestra una dirección pero lleva a otra, direcciones con `@` o IP, acortadores, descargas de programas y enlaces envueltos por Safe Links, Proofpoint o Google (mira el destino real).
- **Remitente**: nombres que dicen ser un banco o una marca pero escriben desde una cuenta gratuita o un dominio parecido, nombres que muestran otra dirección, y **dominios que imitan a alguien que conoces**: quien ya escribió en esa conversación, los demás destinatarios, tu propia dirección o tus remitentes de confianza (`marta@estudiorn.example` haciéndose pasar por `marta@estudiom.example`).
- **Adjuntos, por su nombre**: programas disfrazados (`factura.pdf.exe`, extensiones escondidas con caracteres especiales o espacios), páginas web adjuntas, documentos con macros y comprimidos con la contraseña en el correo.
- **Texto**: trucos habituales de phishing y estafa en español e inglés (urgencia, cuenta bloqueada, petición de contraseñas o códigos, paquetes retenidos, premios, falsos directivos que piden transferencias o tarjetas regalo, criptomonedas…), y cuentas CLABE o IBAN para transferir.

Qué hace con lo que encuentra:

- Los enlaces peligrosos quedan marcados. Si haces clic en uno (también con la rueda o con el teclado), no se abre: cae la barrera del puesto y sale un **alto**, con el centinela levantando la señal, que enseña la dirección real y pregunta. En los casos graves, abrirlo de todos modos queda detrás de «Más opciones».
- En un correo peligroso la ficha llega abierta con lo esencial; en uno sospechoso, plegada con un botón para ver los motivos. Cada motivo dice qué se vio y qué hacer.
- **Confiar en este remitente** (solo se ofrece cuando no hay nada grave): Centinela deja de avisarte por lo que diga el texto de sus correos y sigue revisando sus enlaces y adjuntos. La lista se guarda en tu navegador y admite 500 direcciones.

Sobre 8 157 mensajes históricos marcó 3 153 de 4 897 fraudes y 46 de 3 260 correos legítimos: [cómo se midió](PRUEBAS-CORREO.md).

### Revisar un archivo

Dentro del correo, Centinela solo ve el **nombre** de los adjuntos. Para mirar uno por dentro, descárgalo **sin abrirlo** y suéltalo en la página **Revisar un archivo**. Se comprueba en memoria, dentro de la pestaña: no se sube ni se ejecuta. La página dice qué es el archivo en realidad (por sus primeros bytes, no por su nombre) y qué lleva dentro:

- **Programas disfrazados** de documento, accesos directos (`.lnk`, `.url`), scripts e imágenes de disco.
- **Comprimidos ZIP**: lista lo que hay dentro y avisa de programas, extensiones dobles, rutas que se salen de la carpeta, contraseñas y «bombas» de descompresión.
- **Word, Excel y PowerPoint**: macros (también las ocultas y las antiguas de Excel 4), plantillas remotas, enlaces DDE y objetos incrustados.
- **PDF**: scripts, acciones que lanzan programas, archivos incrustados y formularios que envían datos.
- **Páginas web adjuntas (HTML, SVG)**: formularios que piden la contraseña, redirecciones, código ofuscado y descargas fabricadas dentro de la página.

Además compara el archivo, de hasta 64 MiB, con **6 162 huellas SHA-256 de amenazas identificadas por ESET**, y mira también el primer nivel de los ZIP. Si una parte queda sin revisar, la ficha lo dice. Una huella desconocida no garantiza que un archivo sea seguro.

En Mac y Linux, el paquete con antivirus añade **Analizar con ClamAV**: una segunda opinión, con el motor en tu equipo y solo cuando la pides. No vigila tus descargas ni borra archivos. [Guía del antivirus](antivirus/LEEME.md).

Si no tienes un archivo a mano, la página trae tres de mentira para probar; se fabrican en la pestaña y son inofensivos.

### Práctica: Ronda de guardia

Nueve correos inventados, unos buenos y otros no. Decides a cuáles les das el alto y, después de cada respuesta, Centinela te enseña el aviso real que habría puesto y en qué se fijó. Al terminar sale un parte de guardia con lo que frenaste, lo que se coló y los correos que conviene repasar. Ningún enlace de la práctica se abre.

### Lo que no hace, a propósito

- No transmite tus mensajes ni tus archivos y no guarda tus correos.
- No abre ni descarga los adjuntos del correo: para eso está **Revisar un archivo**, con el archivo que tú elijas.
- No ve las cabeceras técnicas del correo (SPF, DKIM, DMARC). Gmail y Outlook ya las comprueban y avisan ellos mismos.
- No frena lo que abras desde el menú del botón derecho («Abrir enlace en una pestaña nueva»), solo los clics.

Ningún detector es perfecto: ante la duda, no hagas clic y entra al sitio escribiendo tú la dirección.

## Las listas de bloqueo

| Lista | Para qué |
|---|---|
| [EasyList](https://github.com/easylist/easylist) | Anuncios |
| [EasyPrivacy](https://github.com/easylist/easylist) | Rastreadores |
| [EasyList Spanish](https://github.com/easylist/easylistspanish) y [AdGuard Spanish/Portuguese](https://github.com/AdguardTeam/AdguardFilters) | Webs en español y portugués |
| [uBlock filters – Badware risks](https://github.com/uBlockOrigin/uAssets) | Páginas peligrosas |
| [EasyList Cookie List](https://github.com/easylist/easylist) | Avisos de cookies (viene apagada) |

No se actualizan solas, a propósito: así la extensión no necesita ninguna conexión y cada cambio se puede revisar antes. Para renovarlas:

- **Desde GitHub:** en **Actions → Renovar las listas → Run workflow**. Trae las nuevas, pasa las pruebas y abre una propuesta con lo que cambió. Cuando la revises y la fusiones, **Release** publica la versión.
- **En tu equipo:**

  ```sh
  python3 -I herramientas/listas.py     # las trae en una revisión exacta y resume qué cambió
  node herramientas/regex-chrome.js     # pregunta a Chrome qué expresiones regulares admite
  ./construir.sh                        # las convierte en reglas de la extensión
  ```

Qué mirar antes de usarlas está en [AUDITORIA.md](AUDITORIA.md), sección 5.

## Para quien quiera tocar el código

La extensión no se compila: lo que está en `extension/` es lo que se carga. Si vas a probar cambios, carga una copia de esa carpeta, porque Chrome deja sus índices dentro.

```
extension/            lo que se carga en el navegador
  manifest.json       permisos y política de seguridad
  fondo.js            arranque, módulos y permisos concedidos
  comun.js            encender, pausar, ocultar y pedir permisos
  mandos.js           los interruptores, iguales en el icono y en el puesto de mando
  panel.*             la ventana del icono
  opciones.*          el puesto de mando
  copia.js            guardar y recuperar tus decisiones
  listas.js           fecha y revisión de las listas (generado)
  tema.*, textos.js   apariencia, y todos los textos en los dos idiomas
  dibujos.js          el centinela y su farol, dibujados con código
  reglas/             reglas de bloqueo (generadas, salvo enlaces.json y youtube.json)
  ocultar/            qué se oculta en cada web (generado) y quién lo oculta:
                      ocultar.js las listas, propios.js y elegir.js lo que tú señalas
  youtube/            el módulo de YouTube
  correo/             Correo seguro: motor.js decide, correo.js pone el aviso,
                      archivo.js y antivirus.js miran los archivos
  fuentes/, imagenes/, iconos/, _locales/
listas/               las listas originales, con su revisión, huella y licencia
herramientas/         traer y convertir las listas, los datos del correo, la versión
integrado/            instalador, motor ClamAV y empaquetado
antivirus/            guía del antivirus y conector antiguo (1.4.0)
pruebas/              pruebas de código; en e2e/, las que abren un navegador
capturas/             las imágenes de esta página
```

Los datos del detector de correo (marcas con sus dominios, listas y reglas de texto) están en [`herramientas/datos-correo.json`](herramientas/datos-correo.json). Si los cambias, ejecuta `node herramientas/datos-correo.js`.

### Pruebas

Con Node.js 22, Go 1.26 y Python 3.11 o posteriores:

```sh
node --test pruebas/*.test.js
python3 -m unittest discover -s pruebas -p 'test_*.py'
(cd integrado && go vet ./... && go test -race ./...)
```

Las de `pruebas/e2e/` cargan la extensión en un Chromium de verdad, con [Playwright](https://playwright.dev) instalado fuera del repositorio. Usan webs de mentira servidas en tu equipo: no salen a Internet. `CENTINELA_CHROMIUM` permite indicar otro ejecutable.

| Prueba | Qué recorre |
|---|---|
| `bloqueo.js` | Las listas: red, emergentes, páginas peligrosas, enlaces y ocultación por sitio |
| `panel.js` | La ventana del icono, «Ocultar algo de esta página» y el puesto de mando |
| `permisos.js` | Los permisos, contestando a la pregunta de Chrome (Linux con Xvfb) |
| `actualizar.js` | Pasar de la 1.5.0 a esta sin perder nada (Linux con Xvfb) |
| `youtube.js` | El módulo de YouTube, sobre un YouTube simulado |
| `navegador.js` | Correo seguro, el revisor y la práctica. `correo-local.js` repasa el aviso sin cargar la extensión |
| `antivirus.js`, `nativo.js` | El antivirus: la página, y el paquete completo con su motor |

En cada propuesta de cambios, [GitHub las pasa](.github/workflows/pruebas.yml) en Linux, Windows y Mac, también con el Chrome más antiguo que se admite, y construye y prueba los paquetes. Si la propuesta lleva la etiqueta **firmas**, prueba además el antivirus con las firmas oficiales de ClamAV. La evaluación con correos históricos necesita datos que no se incluyen: está en [PRUEBAS-CORREO.md](PRUEBAS-CORREO.md).

Qué cambió en cada versión: [CAMBIOS.md](CAMBIOS.md). Cómo reconstruir los paquetes: [integrado/AVISOS.md](integrado/AVISOS.md). El de la extensión sola sale idéntico, byte a byte, así que cualquiera puede comprobar que la descarga es este código:

```sh
python3 integrado/distribuir.py salida --solo-extension   # su huella es la que se publica al lado del ZIP
```

## Licencias

El código propio de Centinela es [MIT](LICENSE): puedes usarlo, copiarlo, modificarlo y redistribuirlo, también con fines comerciales, si conservas el aviso de copyright. Se ofrece sin garantía. Lo demás conserva la suya:

- **Las listas de filtros y lo que sale de ellas**: GPLv3. [Quién hace cada una y qué archivos son](listas/licencias/LEEME.md).
- **Las tipografías** de `extension/fuentes/` (Atkinson Hyperlegible Next y Mono, y Big Shoulders Stencil): SIL Open Font License 1.1, sin modificar y con su texto al lado.
- **Los indicadores de [ESET](https://github.com/eset/malware-ioc)**: [BSD de dos cláusulas](extension/correo/ESET-LICENSE.txt).
- **ClamAV 1.4.7 y sus componentes**, en los paquetes de Mac y Linux, y los scripts que los adaptan a Mac: [GPLv2 y avisos](integrado/AVISOS.md).
