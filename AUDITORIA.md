# Informe de auditoría

Primera auditoría: 8 de diciembre de 2026 (v1.0.0). Revisión de correo y antivirus del 22 de diciembre de 2026 (v1.4.0).

## 1. Qué recursos externos se usan

| Recurso | Origen | Tipo | Uso |
|---|---|---|---|
| EasyList | github.com/easylist/easylist (rama `master`, archivos fuente unidos según `easylist.template`) | Texto con reglas, sin código | Bloqueo de anuncios |
| EasyPrivacy | mismo repositorio, según `easyprivacy.template` | Texto con reglas, sin código | Bloqueo de rastreadores |
| Atkinson Hyperlegible Next | github.com/google/fonts, `ofl/atkinsonhyperlegiblenext/AtkinsonHyperlegibleNext[wght].ttf` | Tipografía (datos, sin código) | Texto de las páginas de la extensión |
| Atkinson Hyperlegible Mono | mismo repositorio, `ofl/atkinsonhyperlegiblemono/AtkinsonHyperlegibleMono[wght].ttf` | Tipografía | Direcciones, nombres de archivo y huellas |
| Big Shoulders Stencil | mismo repositorio, `ofl/bigshouldersstencil/BigShouldersStencil[opsz,wght].ttf` | Tipografía | Títulos y sellos |
| Huellas de muestras | [ESET, revisión del 15 de diciembre de 2026](https://github.com/eset/malware-ioc/tree/b32ec0c4fba9c45421d72749fe09ae8b703d318f) | 6 162 SHA-256 distintos, BSD de dos cláusulas | Antivirus incluido |
| ClamAV | [Motor externo opcional](https://docs.clamav.net/manual/Usage/Scanning.html) instalado por el usuario | Programa local con sus propias firmas | Segunda opinión bajo demanda |

Huellas SHA-256 de las copias auditadas de las listas (en `listas/SHA256SUMS`):

```
4450f4d51a7008cf6e4f2828d12723aa8635268aebc1779fd9340fb65b06e25d  easylist.txt     (82.049 líneas)
8f6462c22a41f4ee7cf4e0a3621da449719aca6eb0344f903e8ba3fe92452527  easyprivacy.txt  (57.738 líneas)
```

Tipografías: descargadas de la revisión `214da10a99e5a6d390cb7465c4bd217f4d3f41ce` de google/fonts y guardadas sin modificar en `extension/fuentes/` (solo se les cambió el nombre de archivo), cada una con el texto de su licencia, la SIL Open Font License 1.1:

```
5a455d1cfa099b601ab70751bb9673e8fe1854dc4500c80e1a220d0d75e31745  AtkinsonHyperlegibleNext.ttf
5ce8b1698d1ded7dff2178c1a3ad159470085a58ea239e8b2cb88f4fb4a6f646  AtkinsonHyperlegibleMono.ttf
758ec880296a8bdaf736a31fc57e90fa16673d8c357efc3c36bdb6582d625f0a  BigShouldersStencil.ttf
```

Una prueba (`pruebas/empaquetado.test.js`) comprueba estas huellas antes de cada release: si alguien cambia un archivo de tipografía, la publicación se detiene.

La extensión empaquetada no incluye código de terceros. El conector opcional invoca una instalación externa de ClamAV. uBlock Origin Lite solo sirvió de referencia conceptual (mismo enfoque: listas convertidas a `declarativeNetRequest`); no se copió nada de él. La revisión incluida no requiere bibliotecas externas. El conector usa la biblioteca estándar de Python. La mascota (el centinela, un autómata de latón con un farol por cabeza), la señal de alto de los iconos, la filigrana del fondo, la fibra del papel y la tinta de los sellos son dibujos propios, hechos con código: `extension/dibujos.js`, tres archivos SVG en `extension/imagenes/` que no cargan nada de fuera y `herramientas/iconos.js`, que dibuja los cuatro iconos.

## 2. Auditoría de las listas

Las listas son datos, no programas. En el navegador no pueden ejecutar nada por sí solas: el riesgo está en ciertas *opciones* de regla que, en otros bloqueadores, sí tienen efectos activos. Se buscaron todas:

| Qué se buscó | EasyList | EasyPrivacy | Riesgo | Decisión |
|---|---|---|---|---|
| Scriptlets (`##+js`, `#$#`, `#%#`): inyectan JavaScript en páginas | 0 | 39 | Ejecución de código en webs | **Descartados todos** |
| Redirecciones (`$redirect`, `$rewrite`) | 7 | 31 | Sustituyen recursos | **Descartadas** |
| Cabeceras CSP (`$csp`) | 3 | 2 | Modifican la página | **Descartadas** |
| `$removeparam`, `$replace`, `$header` | 0 | 0 | Modifican peticiones | No presentes; el conversor las rechaza igualmente |
| Ventanas emergentes (`$popup`) | 2.701 | 0 | No representables en MV3 | Descartadas |
| Excepciones de página completa (`@@…$document`, `$generichide`) | 727 | 0 | Desactivan todo el bloqueo en una web | **Descartadas** |
| Excepciones globales (sin dominio) a dominios que la propia lista bloquea | 14 | 38 | Dejan pasar un rastreador en todas las webs | **Descartadas** (lista completa en `informe-conversion.json`) |
| Direcciones URL de contacto/descarga en comentarios | 40 | 67 | Solo texto informativo | Ignoradas, no generan reglas |

**Resultado: no hay puertas traseras ni telemetría.** Las listas no contienen ningún mecanismo para enviar datos ni para descargar código.

Hallazgos que conviene conocer (no son maliciosos, pero se eliminaron por ir contra el objetivo de privacidad):

- EasyPrivacy incluye 2 scriptlets que **desactivan la señal de privacidad GPC** (`navigator.globalPrivacyControl = false`) en 57 webs (Spotify, X/Twitter, Uber, Vimeo…). Sirven para evitar fallos en esas webs, pero reducen tu privacidad. Esta extensión no ejecuta scriptlets, así que no se aplican.
- Hay excepciones globales que dejan cargar bibliotecas de analítica en todas partes (por ejemplo `cdn.segment.com/analytics-next/`, `adobedtm.com/launch-`, `ensighten.com`, `pubads.g.doubleclick.net/ssai/`). Se añadieron para evitar roturas. Aquí se descartaron: más privacidad a cambio de que alguna web concreta pueda fallar (para eso está "Pausar en este sitio").
- Las excepciones que se mantienen (1.309) están limitadas a un sitio concreto, a recursos propios de la web o a dominios que la lista no bloquea (p. ej. captchas). Solo pueden *permitir* una petición, nunca enviar nada.

Conversión resultante: 3.824 reglas de anuncios + 9.322 de rastreadores (las reglas de solo-dominio se agrupan, así que cubren unos 97.000 dominios), más 13.634 selectores CSS genéricos. Solo se generan acciones `block` y `allow`; el conversor no sabe producir redirecciones ni cambios de cabeceras.

### Tipografías (v1.3.0)

Una tipografía es un archivo de datos, pero la interpreta el navegador, así que se revisó igual que las listas:

- Origen fijado: una revisión concreta del repositorio de Google Fonts, no la «última versión». Las huellas de arriba permiten comprobar que son esos archivos.
- Contenido: las tres son TrueType variables con las tablas habituales de contornos, métricas y sustituciones (`glyf`, `gvar`, `cmap`, `GSUB`, `GPOS`, `name`…). No llevan tablas con otros formatos dentro (ni `SVG `, ni imágenes, ni `CFF`), ni firma, ni programas de ajuste propios: solo el `prep` estándar de 7 bytes.
- Uso: solo las cargan las páginas de la propia extensión (`font-src 'self'`). **No se inyectan en Gmail ni en Outlook**: el aviso dentro del correo usa las letras del sistema, así que la web de correo no puede saber por ellas que Centinela está instalado.
- Licencia: SIL Open Font License 1.1, que permite redistribuirlas dentro de un programa. El texto va junto a cada archivo.

## 3. Auditoría del código propio

- Ninguna llamada de red: no hay `fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon` ni URLs remotas. Se comprueba con una búsqueda en todo `extension/` antes de cada release, y la misma búsqueda forma parte de las pruebas.
- Sin `eval`, `new Function` ni código remoto. La política de seguridad del manifiesto lo prohíbe explícitamente (`default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`), así que aunque alguien añadiera una llamada de red, el navegador la bloquearía en las páginas de la extensión. Esas páginas no llevan código ni estilos en línea.
- `declarativeNetRequest` hace que sea el navegador quien filtra: el módulo de bloqueo de red no inspecciona el contenido de las peticiones.
- `activeTab` solo da acceso a la dirección de la pestaña actual cuando abres el panel, para el botón "Pausar en este sitio".
- No hay permiso `tabs`, ni `history`, ni `cookies`, ni `webRequest`, ni `clipboardRead`.
- Los permisos de sitios son todos opcionales y se piden al encender cada módulo: todos los sitios para "Ocultar huecos" (inyecta un archivo CSS, no JavaScript), YouTube para su módulo, y Gmail y Outlook web para Correo seguro.
- El paquete lleva solo archivos que se pueden leer y revisar. Las versiones 1.0.0 y 1.1.0 llevaban además `_metadata/`: dos índices binarios de las reglas que Chrome genera él solo al cargar la extensión y que se colaron en el repositorio al probar la 1.0.0. Se quitaron en la 1.3.0. Al cargar la extensión, Chrome los crea de nuevo a partir de `reglas/*.json`, que es lo que se audita; se comprobó cargándola desde una carpeta limpia (los índices que generó eran idénticos, byte a byte, a los que había).

La extensión guarda preferencias y reglas en el navegador. La instalación opcional del conector guarda su configuración aparte.

| Dato | Contenido |
|---|---|
| Reglas dinámicas del navegador | Si el bloqueo está activo y los sitios en pausa |
| `youtube`, `correo` | Sí o no: si cada módulo está encendido |
| `idioma` | `auto`, `es` o `en` |
| `ajustes` | Tema, animaciones (fondo y centinela) sí o no y opacidad de los paneles |
| `correoLimpios` | Sí o no: si se muestra la línea de «sin alertas» |
| `correoConfiables` | Las direcciones de correo en las que dijiste confiar (500 como mucho) |
| `localStorage` de las páginas de la extensión | Una copia del idioma y de los ajustes, para pintar a la primera sin parpadeo |

La lista de remitentes de confianza es el único dato personal que Centinela guarda. Se vacía desde el panel. La extensión no guarda el contenido de los correos ni de los adjuntos. Al pedir una revisión adicional, ClamAV puede usar archivos temporales locales. El botón «Copiar la huella» del revisor escribe en el portapapeles cuando lo pulsas; Centinela no lo lee en ningún caso.

### Módulo de YouTube (v1.1.0)

- Es opcional y está apagado por defecto. Al activarlo, Chrome pide permiso solo para `youtube.com`, `youtube-nocookie.com` y `youtubekids.com`.
- Es el único código de Centinela que se ejecuta en el contexto de una web: lo hace en el de la página de YouTube, porque necesita interceptar los datos del reproductor.
- Lo que hace: envuelve `JSON.parse` y `Response.json` y vigila `ytInitialPlayerResponse` para borrar las claves `adPlacements`, `adSlots`, `playerAds` y `adBreakHeartbeatParams`, además de los Shorts marcados como anuncio. No lee, guarda ni envía nada. Tampoco usa `eval` ni hace peticiones de red.
- Es código propio. Para saber qué claves borrar se consultaron como referencia las reglas públicas de YouTube de uBlock Origin (uAssets, `filters.txt` y `quick-fixes.txt`), que son texto. No se copió ningún código.
- Se añadió el permiso `storage`, que no muestra aviso, para guardar las preferencias locales.
- Reglas de red de YouTube (`reglas/youtube.json`, 6 reglas, solo `block`): `api/stats/ads`, `pagead/`, `ptracking` y `get_midroll_`.

### Módulo Correo seguro (v1.2.0, rehecho en la v1.3.0)

- Es opcional y está apagado por defecto. Al activarlo, Chrome pide permiso solo para Gmail (`mail.google.com`) y Outlook web (`outlook.live.com`, `outlook.office.com`, `outlook.office365.com`, `outlook.cloud.microsoft`). Funciona aunque el bloqueo de anuncios esté apagado.
- Se ejecuta en el entorno aislado de la extensión (no en el de la página), así que la web de correo no puede ver ni cambiar su código.
- Lee solo lo que ya está en pantalla del correo abierto: remitente, destinatarios, asunto, texto, enlaces y **nombres** de adjuntos. No abre ni descarga adjuntos, no lee cabeceras y no envía nada. No guarda el contenido de los correos: el resultado vive en memoria mientras el mensaje está abierto.
- Sin `eval`, sin `innerHTML` (todo el texto del correo se escribe con `textContent`) y sin peticiones de red. El aviso va en un Shadow DOM cerrado con una hoja de estilos construida, que funciona aunque la web tenga una política de seguridad estricta.
- Origen del código: el motor de la demo **Safe E-mail** (25-sep-2026, propia). Se extrajeron sus datos (90 marcas con sus dominios, tabla de caracteres confundibles, acortadores, envolturas como Safe Links y Proofpoint, servicios de envío masivo, correo gratuito y desechable, 36 reglas de texto en español e inglés) con `herramientas/datos-correo.json` como copia revisable, y se reescribió la lógica en `extension/correo/motor.js`. No se ejecutó el código de la demo para extraer los datos: se evaluaron solo los literales.

Errores de la demo corregidos en la v1.2.0 (cada uno tiene su prueba en `pruebas/correo.test.js`):

| # | Problema en la demo | Corrección |
|---|---|---|
| 1 | Un boletín legítimo cuyo enlace pasa por un rastreador (SendGrid, Mailchimp…) salía como "texto engañoso" grave | El caso del rastreador se mira antes |
| 2 | Dominios cirílicos o griegos legítimos (`орех.рф`) salían como imitación grave | Solo cuenta si imita una marca concreta |
| 3 | Cualquier dominio que contuviera `outlook`, `google`… se marcaba como suplantación | Solo cuenta si el correo habla de esa marca, y como señal media |
| 4 | Las sustituciones `rn→m`, `cl→d` fabricaban coincidencias (`clhl` → `dhl`) | Solo se usan con marcas de 5 letras o más |
| 5 | Un `.js` en la consulta (`?file=jquery.min.js`) se tomaba como descarga de programa | Solo se mira el nombre del archivo de la ruta |
| 6 | Un parámetro señuelo antes del destino real escondía la redirección | Se analizan todos los destinos candidatos |
| 7 | Un remitente "Google" desde `@gmail.com` podía verse como oficial | Los correos gratuitos nunca son oficiales para el remitente |
| 8, 9 | `factura.pdf.exe` seguido de un carácter invisible o un punto, `x.pdf_.exe` y `x.docm.exe` se escapaban; había tres listas de extensiones distintas | Limpieza única del nombre y una sola lista |
| 11 | Muchas señales débiles repetidas (300 enlaces de seguimiento) sumaban hasta "sospechoso" | Repetir una señal leve no la agrava; el spam y el texto solos tienen tope |
| 12 | Un enlace a `192.168.x.x` pesaba menos que una IP pública | Ahora pesa más: apunta a tu router o tu red |
| 13 | Escribir "no compartas tu clave" desactivaba la detección de robo de contraseñas en los 160 caracteres siguientes | La negación solo vale en la misma oración |
| 14 | `baypal.com` o `nicrosoft-login.com` no se detectaban (se exigía la misma primera letra) | Distancia de edición sin esa condición, con lista de palabras reales para no molestar |
| 15 | "Inicia sesión en PayPal" con un enlace a otro sitio no se detectaba | Se compara la marca del texto con el destino |

### Correo seguro en la v1.3.0

**El detector, medido.** Antes de tocar el motor se midió cuánto se equivocaba, con dos pruebas que se pueden repetir:

- *Dominios.* 98.547 nombres de servidor reales, sacados de las propias listas EasyList y EasyPrivacy. Son servidores de anuncios y de medición, no phishing, así que cualquier «imitación de marca» que el motor vea en ellos es una falsa alarma. El motor de la v1.2.0 señalaba 388. El de la v1.3.0 señala por sí solo 104, todos de un mismo sitio y con la forma `g.whatsapp.net.iberostar.com`: llevan dentro el dominio completo de una marca, que es justo el truco que se quiere avisar (`paypal.com.otro-sitio.com`), y se dejó así. Otros 175 se parecen a una marca, pero solo cuentan si el propio correo habla de esa marca.
- *Correos.* 85 correos de prueba (`pruebas/corpus.js`). De 45 legítimos (boletines, facturas, avisos de envío, restablecimientos de contraseña, mensajes personales), 41 salen sin alertas y 4 en precaución; ninguno recibe un motivo grave ni ve frenado un enlace. De 40 maliciosos, 35 salen como peligrosos y 5 como sospechosos. Son correos escritos para la prueba a partir de engaños conocidos, no una muestra de correo real: sirven para que un cambio no empeore el motor, no para presumir de porcentajes.

**Qué cambió en el motor.**

- Los motivos ya no son frases, sino códigos con sus datos. Las frases están aparte, en `extension/textos.js`, en español y en inglés; una prueba comprueba que no falta ninguna en ningún idioma.
- Detecta al remitente cuyo dominio **imita al de alguien conocido**: quien ya escribió en la conversación abierta, los demás destinatarios, tu propia dirección o tus remitentes de confianza.
- Las frases escritas con comillas, apóstrofos o guiones tipográficos (como los ponen los teléfonos: «can’t», «don’t») se reconocen igual que con los del teclado. Antes se escapaban.
- Dominios oficiales de las marcas: al ampliarlos solo se añadieron dominios de los que hay certeza de que son de la marca. Si falta alguno, el efecto es un aviso de más en un correo auténtico; añadir uno equivocado callaría un aviso, que es el error que no se puede permitir.
- «Confiar en un remitente» calla solo los avisos por lo que dice el texto. Los enlaces y los adjuntos de ese remitente se siguen revisando, y la opción no se ofrece en un correo peligroso.

**El aviso dentro del correo.**

- En Gmail va encima del mensaje. En Outlook flota en una esquina: no se inserta nada dentro del árbol de Outlook, cuyos nombres internos cambian a menudo.
- Los clics en enlaces peligrosos se interceptan antes de que la página los vea (también con la rueda y con el teclado). Si un enlace aparece y se pulsa antes de que dé tiempo a revisarlo, el propio clic dispara la revisión.
- El aviso no deja pasar al correo las teclas que pulsas dentro de él, para que no se disparen los atajos de Gmail.
- La página de práctica usa este mismo código en un modo en el que ningún enlace se abre. Ese modo solo existe en las páginas de la propia extensión: un sitio web no puede encenderlo.
- Para abrir el revisor de archivos, el aviso manda un mensaje al trabajador de fondo. Este solo atiende ese mensaje exacto, solo si viene de la propia extensión, y lo único que hace es abrir la página `correo/analizar.html`. La extensión no acepta mensajes de sitios web.

**El revisor de archivos** (`extension/correo/archivo.js`).

- Lee el archivo que tú eliges o sueltas en su página, en memoria y dentro de esa pestaña. No lo sube, no lo ejecuta, no lo guarda y no escribe nada en disco. La política de la página bloquea las conexiones web. La mensajería nativa opcional de la v1.4.0 es un canal local distinto.
- Identifica el tipo por los primeros bytes y mira la estructura: programas de Windows, macOS y Linux, ZIP (por dentro), documentos de Office modernos y antiguos, PDF, RTF, páginas HTML y SVG, accesos directos, scripts e imágenes de disco.
- Al descomprimir para mirar por dentro hay topes de tamaño, para que un archivo preparado para agotar la memoria (una «bomba») no lo consiga. De los archivos de más de 64 MB solo se lee el primer megabyte, y no se calcula su huella.
- El contenido del archivo se enseña como texto. Los enlaces que lleva dentro no se pueden pulsar.
- Calcula la huella SHA-256 con la función del navegador. Buscarla en un antivirus en línea es decisión tuya y lo haces tú: Centinela no la envía.
- Los tres archivos de mentira para probar se fabrican en la pestaña y son inofensivos: una cabecera de programa de 1 KB sin programa detrás, una página con un formulario que apunta a una dirección reservada para ejemplos (`203.0.113.9`) y un ZIP con un archivo de texto. La página no los abre ni los descarga.
- En la 1.3.0 se analizaba la estructura del archivo y se reconocía un marcador de pruebas. La 1.4.0 añade el cotejo de firmas y ClamAV opcional.

**Las páginas de la extensión** (panel, revisor y práctica).

- Idioma: español o inglés, según el navegador (`navigator.languages`), con cambio manual en Ajustes. La descripción de la extensión usa `_locales`.
- Accesibilidad: se revisaron contra una lista de unas cien reglas (teclado, foco, lectores de pantalla, zonas de toque, movimiento, contraste, idiomas). La prueba de navegador recorre cada pantalla con el tabulador y comprueba que se llega a todos los controles, que todos enseñan el foco y que sus zonas de toque miden al menos 44 px. Las parejas de color de texto y fondo, de día y de noche, pasan el nivel AA (la menor da 4,58 a 1). Lo que se mueve sin parar (el fondo y los gestos de reposo del centinela) se apaga con un ajuste y se detiene solo si el sistema pide menos movimiento; en ese caso tampoco se animan la barrera ni los cambios de gesto. Dentro de Gmail y Outlook el aviso no lleva ninguna animación que se repita.
- Vaciar la lista de remitentes de confianza pide confirmación.

**Límites conocidos.**

- No se ha probado en Gmail ni en Outlook reales: el entorno de pruebas no puede abrirlos. Se probó con páginas simuladas que imitan su estructura. Los selectores de Outlook son lo más incierto; si Outlook cambia, lo normal es que el aviso deje de aparecer, no que avise mal.
- No comprueba SPF, DKIM ni DMARC: la web de correo no enseña las cabeceras.
- No frena un enlace abierto desde el menú del botón derecho ni arrastrado a otra pestaña.
- La imitación de un conocido necesita con quién comparar. Si el impostor escribe el primer mensaje de una conversación y no está en tu lista de confianza, esa regla no puede saltar (las demás siguen).
- Las estafas que usan la infraestructura real de una marca (una factura enviada desde su propio servicio, con un teléfono al que llamar) pasan las comprobaciones de dominio. Las atrapan, cuando lo hacen, las reglas de texto.
- En un mensaje con más de 300 enlaces solo se revisan los 300 primeros.

## 4. Pruebas realizadas

En Chrome 158 (headless) con la extensión cargada:

- Las 13.146 reglas se aceptaron sin errores.
- Bloqueados: `pagead2.googlesyndication.com`, `ad.doubleclick.net`, `sb.scorecardresearch.com`. Permitido: un dominio normal.
- "Pausar en este sitio" y "Bloqueo activo" desbloquean y vuelven a bloquear correctamente.
- Las 13.634 reglas CSS son válidas y ocultan los elementos marcados; se desactivan al apagar el bloqueo.
- Sin errores de JavaScript en el panel ni en el trabajador de fondo.

Módulo de YouTube, sobre una página de prueba servida como `www.youtube.com` (la nube de pruebas no puede abrir YouTube real):

- Con el módulo activo se borran los datos de anuncios de los datos incrustados, de `Response.json`, de `JSON.parse` y de las respuestas anidadas, y se quitan los Shorts publicitarios. Los datos del vídeo quedan intactos.
- Los recuadros de anuncio se ocultan con CSS y el resto de la página no cambia.
- Al pausar el sitio o apagar el bloqueo, el módulo deja de actuar. No hubo errores de JavaScript.

Módulo Correo seguro (v1.3.0):

- `node --test pruebas/*.test.js`: 58 pruebas. Cubren el motor (27), el corpus de correos (4), el revisor de archivos (11), los textos en los dos idiomas (6), los correos de la práctica (4) y el empaquetado (6: ni red ni `eval`, permisos mínimos, páginas sin código en línea, recursos que existen, tipografías intactas). Se ejecutan también antes de cada release.
- `node pruebas/e2e/navegador.js`: 140 comprobaciones en un Chromium real con la extensión cargada, sobre páginas servidas como `mail.google.com` y `outlook.live.com` con una política de seguridad estricta. El navegador de la prueba tiene la salida a Internet cortada, y la prueba comprueba además que ninguna página de la extensión pide nada de fuera. Cubre el aviso (veredicto, par Dice/Es, letras rodeadas, clic frenado con botón izquierdo, rueda y teclado, enlace recién llegado, enlace legítimo intacto, tema oscuro, conversación con un dominio parecido, confiar y dejar de confiar, línea discreta, Outlook con Safe Links), el alto con su barrera (también con movimiento reducido), el panel (cabe en la ventana del icono, que no puede pasar de 800 × 600, también en su caso más alto: con un sitio en pausa y la pregunta de vaciar a la vista), los ajustes, el revisor de archivos, una ronda completa de práctica en los dos idiomas, en escritorio y en celular, y los gestos del centinela en cada pantalla (incluido que se queda quieto al apagar las animaciones). Terminó sin errores ni avisos en la consola.
- Rendimiento: un boletín de 64.000 caracteres con 300 enlaces se analiza en unos 25 ms en la máquina de pruebas; un correo corriente, en menos de 1 ms.

### Correo seguro y antivirus en la v1.4.0

**Correo.** Se añadió la [comparación reproducible de dos colecciones históricas](PRUEBAS-CORREO.md). Sobre 8 157 mensajes distintos, el umbral «Sospechoso o Peligroso» detectó 3 153 de 4 897 fraudes y marcó 46 de 3 260 legítimos. Se revisaron las negaciones en español e inglés, el contexto de peticiones bancarias, las redirecciones, los dominios internacionales y las extensiones de archivos. Los mensajes y enlaces visibles se vuelven a comprobar cuando cambian. El enlace se revisa de nuevo al pulsar, aunque esté más allá de los primeros 300. Se retiran marcas y avisos al desactivar el módulo.

**Catálogo local.** El generador solo lee las listas llamadas samples.sha256 de la revisión fijada en herramientas/firmas.py. Se validaron 154 listas y se eliminaron duplicados. El resultado ordenado, con un salto de línea entre huellas y sin salto final, tiene SHA-256 2f8ecb78822bb652cd998da234b7b2544df478f8ed6113da6b895ee27da68063. Se comprueba la integridad antes de usarlo y en las pruebas. La licencia se conserva en extension/correo/ESET-LICENSE.txt. Para reproducir el catálogo se puede ejecutar python3 herramientas/firmas.py RUTA_DEL_CLON_LOCAL desde el repositorio. Para renovar la lista, revisa el origen, la licencia, el identificador de la nueva revisión y el resultado antes de actualizar las referencias de pruebas.

**Frontera con el equipo.** La revisión por firmas no necesita permisos nuevos. El permiso opcional nativeMessaging se pide solo desde el revisor, al pulsar el botón de ClamAV. La [mensajería nativa de Chrome](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging) no queda limitada por la política de red de las páginas. Este código abre únicamente com.centinela.clamav. El instalador restringe el registro a un origen de extensión por navegador y lo comprueba también en el proceso. La confianza en la instalación local de Python y de ClamAV es necesaria.

Se transmite un archivo elegido, en bloques de 192 KiB con acuse de recibo, sin ruta, nombre, mensaje de correo ni credenciales. El proceso comprueba los tamaños, el orden y la huella antes de invocar clamscan por entrada estándar con opciones fijas y sin intérprete de órdenes. ClamAV puede crear temporales en un directorio privado. El análisis tiene límites de tiempo, tamaño y recursión. Errores, cancelaciones, límites notificados y bases ausentes o antiguas generan una revisión incompleta. La página muestra los resultados como texto. Para actualizar firmas de ClamAV se usa [FreshClam](https://docs.clamav.net/manual/Usage/SignatureManagement.html) por separado.

**Pruebas efectivamente realizadas en Linux.**

- Pasaron 93 pruebas de Node.js, incluida la comprobación histórica opcional, y 7 de Python. La prueba de motor utilizó ClamAV 1.4.6 con una base temporal de una firma EICAR, un control de texto y el marcador suelto y comprimido. Se verificó también la comunicación por tuberías desde JavaScript con el conector instalado para una cuenta temporal, una firma de control y un archivo en varios bloques. En esa prueba se simuló el dato de fecha de la base.
- Pasaron 25 comprobaciones dinámicas en Chrome Headless Shell 151 con DOM de prueba de Gmail y Outlook. También se ejercitó el revisor real en los dos idiomas, con permisos y puerto nativo simulados, comprobando selección, sustitución, cancelación, alertas y ausencia del motor.
- No se tuvieron que abrir cuentas de correo, descargar malware ni subir documentos. El entorno impidió crear el socket local del perfil completo de Chrome y el servidor de firmas oficiales rechazó la descarga. No se validaron aquí la extensión completa instalada, el diálogo real de permiso y el registro del navegador con ClamAV, una base oficial actualizada ni macOS. Las cifras de las secciones anteriores se refieren a sus versiones respectivas.

## 5. Cómo repetir la auditoría

Con las listas nuevas en `listas/`:

```sh
grep -cE '#@?(\+js|\$#|%#)' listas/*.txt          # scriptlets (se descartan igual)
grep -cE '\$.*(redirect|rewrite|csp|removeparam|replace|header)' listas/*.txt
./construir.sh && cat informe-conversion.json      # qué se descartó y por qué
grep -rnE 'fetch\(|XMLHttpRequest|WebSocket|sendBeacon|eval\(|new Function|importScripts|https?://[a-z0-9]' --include='*.js' --include='*.html' extension
sha256sum extension/fuentes/*.ttf                  # deben coincidir con las de la sección 1
node --test pruebas/*.test.js
```

Lo esencial es que el conversor solo genera `block` y `allow`, así que una lista modificada podría como mucho bloquear o permitir peticiones de más, nunca enviar tus datos.

## 6. Integración de ClamAV en la edición 1.5.0 · 22 de diciembre de 2026

Se mantiene la evaluación histórica de correo de 1.4.0. Los cambios de 1.5.0 afectan al revisor, la activación y el análisis nativo. No se han usado mensajes privados ni programas maliciosos para medir la protección de ClamAV.

- La nueva clave pública fija el ID de desarrollo de la extensión. El registro nativo com.centinela.integrado admite solo ese origen. El control restringe el acceso a un ID, sin certificar la procedencia de una extensión cargada manualmente. Los ajustes de la 1.4.0 pueden quedar en otro perfil de extensión.
- El componente nativo procesa una solicitud por puerto. El protocolo 1 transmite los bytes en bloques de 192 KiB y coteja la huella completa. El protocolo 2 consulta el estado o solicita una actualización. Rechaza rutas, opciones del motor, direcciones de red y campos inesperados. La extensión conserva su política de contenido sin conexiones externas.
- El motor se instala en la cuenta del usuario con comprobación de huellas. FreshClam utiliza una configuración privada. La conexión de actualización puede usar el proxy HTTPS del entorno. La base diaria debe tener como máximo siete días. Tras actualizar, el conector exige una prueba de lectura con el motor y guarda huellas locales de main, daily y bytecode. Una actualización de las bases no sustituye al motor.
- Se probaron las bases oficiales main 63, daily 28219 y bytecode 339 en Linux x86_64 con ClamAV 1.4.7. Se verificaron la descarga inicial con FreshClam y la actualización del conjunto desde el conector. Pasaron el control inocuo y EICAR, directos y dentro de ZIP. También se verificaron la ausencia de bases, la detección de truncamiento, la exclusión mutua, la conservación de registros ajenos, la revocación, la reinstalación y el rechazo de orígenes distintos.
- Las pruebas de Node con los CSV externos pasaron 97 casos, Go pasó 12 funciones de prueba con el detector de carreras y Python pasó 7 casos del conector legado. En Chrome Headless Shell 151 se probó el revisor ES/EN y se conectó a un host real mediante un adaptador de prueba para los permisos y el puerto. El entorno bloqueó el arranque del perfil completo de Chrome por la restricción de sockets. Falta probar la comunicación nativa propia del navegador y ejecutar la aplicación en macOS.
- En la app universal se verifican las dos arquitecturas, las rutas de las bibliotecas, las huellas de los recursos y las páginas de código. La firma ad hoc no acredita al editor ni equivale a notarización. No se cambian las protecciones de macOS.

### Repetir el ensayo de instalación en Linux

Desde la raíz del proyecto, indica la carpeta extraída que contiene Iniciar Centinela. El ejemplo crea un perfil temporal y no toca el del navegador personal.

~~~sh
python3 pruebas/instalacion_integrada.py /ruta/al/paquete
~~~

Añade `--actualizar` para solicitar las bases oficiales a través de FreshClam y ensayar los ZIP. Puedes añadir `--base-inicial /ruta/a/las/bases` para partir de una copia de las bases que ya descargaste. Con `--perfil-temporal /ruta/nueva` se conserva el perfil para la prueba de interfaz. Con Node, Playwright y Chrome Headless Shell, usa los siguientes comandos. Elimina únicamente el perfil de pruebas cuando termines.

~~~sh
export HOME="/ruta/nueva/Perfil con espacios"
export XDG_CONFIG_HOME="$HOME/.config"
export CENTINELA_HOST="$XDG_CONFIG_HOME/Centinela/Integrado/1.5.0/centinela"
export CENTINELA_CHROMIUM="/ruta/a/chrome-headless-shell"
node pruebas/e2e/integrado.js
~~~
