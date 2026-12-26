# Informe de auditoría

Última revisión: 26 de diciembre de 2026, para la versión 1.6.0. La primera es del 8 de diciembre de 2026 (1.0.0).

**En pocas palabras.** Ni las listas ni el código envían nada a ninguna parte, ni descargan código. Las seis listas son texto, y de ellas solo salen reglas para bloquear, permitir u ocultar: lo que pide algo más se descarta al convertirlas y se cuenta en la sección 2. Las páginas y el fondo de la extensión no pueden conectarse a Internet, porque su propia política se lo prohíbe.

Las secciones 1, 2, 3, 5 y 7 describen la versión actual. La 4 y la 6 guardan también las pruebas de las versiones anteriores, con las cifras de su momento.

## 1. Qué recursos externos se usan

### Dentro de la extensión

| Recurso | Origen y revisión exacta | Qué es | Licencia |
|---|---|---|---|
| EasyList | `easylist/easylist` · `a1cb67354c58` | Reglas contra anuncios | GPLv3 o CC BY-SA 3.0 |
| EasyPrivacy | mismo repositorio y revisión | Reglas contra rastreadores | GPLv3 o CC BY-SA 3.0 |
| EasyList Cookie List | mismo repositorio y revisión | Reglas para avisos de cookies | GPLv3 o CC BY-SA 3.0 |
| EasyList Spanish | `easylist/easylistspanish` · `d8473abb445f` | Anuncios de webs en español | GPLv3 o CC BY-SA 3.0 |
| AdGuard Spanish/Portuguese | `AdguardTeam/FiltersRegistry` · `8b5838e9d5d7` | Anuncios de webs en español y portugués | GPLv3 |
| uBlock filters – Badware risks | `uBlockOrigin/uAssets` · `c8abbc6b4c1e` | Páginas peligrosas | GPLv3 |
| Huellas de muestras | [ESET](https://github.com/eset/malware-ioc/tree/b32ec0c4fba9c45421d72749fe09ae8b703d318f), 15 de diciembre de 2026 | 6.162 huellas SHA-256 de programas maliciosos | BSD de dos cláusulas |
| Atkinson Hyperlegible Next y Mono, Big Shoulders Stencil | `google/fonts` · `214da10a99e5` | Tipografías | SIL OFL 1.1 |

Todo eso son datos. **El código de la extensión es propio**: no lleva ninguna biblioteca ni ningún trozo de otro bloqueador. uBlock Origin y AdGuard sirvieron de referencia para entender la sintaxis de sus listas y qué datos de YouTube son anuncios. La mascota, la señal de los iconos, las texturas y los sellos son dibujos propios hechos con código (`extension/dibujos.js`, tres SVG en `extension/imagenes/` y `herramientas/iconos.js`).

La revisión completa y la huella SHA-256 de cada lista están en `listas/FUENTES.json`. Se traen con `herramientas/listas.py` en esa revisión, nunca «la última que haya», y cualquier cambio posterior en un archivo hace fallar las pruebas. Las huellas de las tipografías, que tampoco se tocaron:

```
5a455d1cfa099b601ab70751bb9673e8fe1854dc4500c80e1a220d0d75e31745  AtkinsonHyperlegibleNext.ttf
5ce8b1698d1ded7dff2178c1a3ad159470085a58ea239e8b2cb88f4fb4a6f646  AtkinsonHyperlegibleMono.ttf
758ec880296a8bdaf736a31fc57e90fa16673d8c357efc3c36bdb6582d625f0a  BigShouldersStencil.ttf
```

### Solo en los paquetes con antivirus

[ClamAV 1.4.7](https://github.com/Cisco-Talos/clamav/releases/tag/clamav-1.4.7), los programas oficiales para Linux y Mac, comprobados por su huella. El conector que los une al navegador es propio, en Go y sin más biblioteca que la del lenguaje. El detalle, la procedencia y las licencias están en `integrado/AVISOS.md`.

### Solo para construir y probar

No van en ningún paquete: Playwright 1.63.0 y dos Chrome for Testing de Google (159.0.8154.112 y 120.0.6099.109), en las pruebas; `apple-codesign` 0.29.0, para la firma de desarrollo del paquete de Mac; y `actions/upload-artifact`, de GitHub. Los navegadores y la herramienta de firma se comprueban por su huella, Playwright va en su versión exacta y sin sus scripts de instalación, y la acción, fijada a una revisión.

## 2. Auditoría de las listas

Una lista de filtros es texto y no puede ejecutar nada por sí sola. El riesgo está en ciertas reglas que otros bloqueadores sí obedecen: las que meten código en las webs, cambian lo que contestan o abren la mano en todas partes. `herramientas/auditar.py` las busca en las listas tal como vienen, sin pasar por el conversor:

| Qué se buscó | EasyList | EasyPrivacy | EasyList Spanish | AdGuard ES/PT | uBlock | Cookies | Qué se hace |
|---|---:|---:|---:|---:|---:|---:|---|
| Reglas en total | 85.589 | 57.225 | 2.658 | 6.135 | 4.750 | 25.491 | |
| Scriptlets: ejecutan JavaScript en las webs | 0 | 46 | 0 | 626 | 23 | 1 | **Fuera todas** |
| Filtros de HTML: reescriben la página | 0 | 1 | 0 | 5 | 1 | 0 | **Fuera todas** |
| Cambian un recurso por otro (`$redirect`, `$rewrite`) | 8 | 31 | 0 | 76 | 1 | 0 | **Fuera todas** |
| Cambian cabeceras (`$csp`, `$permissions`, `$referrerpolicy`) | 3 | 2 | 0 | 1 | 0 | 0 | **Fuera todas** |
| Cambian peticiones o respuestas (`$replace`, `$jsonprune`, `$header`…) | 0 | 0 | 0 | 9 | 2 | 0 | **Fuera todas** |
| Excepciones de página entera (`@@…$document`, `$elemhide`) | 4 | 0 | 0 | 3 | 2 | 0 | Solo dejan abrir la página o no ocultar en ella; el bloqueo sigue |
| Excepciones de lo genérico (`$generichide`) | 167 | 0 | 2 | 73 | 0 | 2 | En esas webs solo se oculta lo suyo propio |
| Ventanas emergentes (`$popup`) | 2.767 | 0 | 69 | 3 | 9 | 0 | Se bloquean si las abre otra web; no si escribes la dirección o llegas desde un buscador |
| Cierran una página entera (`$document`) | 562 | 1 | 0 | 3 | 4.305 | 0 | Páginas trampa y peligrosas; se puede entrar pausando el sitio |
| Llevan `javascript:` o `<script` | 7 | 0 | 0 | 1 | 0 | 0 | Es texto que se busca en la página; aquí nada lo ejecuta |
| Direcciones en los comentarios | 40 | 67 | 1 | 780 | 1.400 | 18 | No generan reglas |

**Resultado: no hay puertas traseras ni telemetría.** Ninguna lista lleva nada que envíe datos o descargue código. Dos hallazgos que conviene conocer; no son maliciosos, pero van contra tu privacidad y aquí no se aplican:

- **Dos scriptlets de EasyPrivacy apagan la señal de privacidad GPC** (`navigator.globalPrivacyControl = false`) en 58 webs, entre ellas Spotify, X, Uber y Vimeo. Evitan fallos en esas webs a cambio de tu privacidad.
- **56 excepciones dejarían cargar en todas partes algo que las propias listas bloquean**, como `cdn.segment.com/analytics-next/`, `adobedtm.com/launch-` o `pubads.g.doubleclick.net/ssai/`. Se descartan todas y la lista completa está en `informe-conversion.json`. Si por eso falla alguna web, para eso está **Pausar en este sitio**. Solo se respeta una, revisada a mano: `||c.paypal.com/da/r/fb.js`, la comprobación contra fraude sin la que PayPal no deja pagar.

### Qué sale de las listas

El conversor (`herramientas/convertir.py`) solo sabe escribir `block` y `allow`: no puede producir una redirección ni un cambio de cabeceras. Una opción que no conoce descarta la regla entera.

| Conjunto | Reglas | Bloquean | Permiten | Viene |
|---|---:|---:|---:|---|
| Anuncios | 3.768 | 3.263 | 505 | Encendido |
| Rastreadores | 9.373 | 8.559 | 814 | Encendido |
| Webs en español y portugués | 1.702 | 1.208 | 494 | Encendido |
| Ventanas emergentes y páginas trampa | 260 | 240 | 20 | Encendido |
| Páginas peligrosas | 1.342 | 1.340 | 2 | Encendido |
| Avisos de cookies | 1.790 | 1.369 | 421 | Apagado |

Las que solo nombran un dominio se agrupan: esas reglas cubren más de 100.000. Las que permiten solo valen en una web concreta, para recursos de la propia web o para algo que las listas no bloquean, y nunca envían nada.

De las reglas de aspecto solo sale CSS: 13.979 selectores que valen en todas las webs, 354 con alguna web exceptuada y reglas propias para 11.567 webs (15.275, 226 y 18.305 en los avisos de cookies). Casi todas son `display: none`; unas pocas recolocan la página con propiedades inofensivas, siempre `nombre: valor` y nunca con `url()`. Las que solo se reconocen por lo que dicen («Publicidad», «Patrocinado») se guardan como datos: una serie de pasos de búsqueda que interpreta `ocultar.js`, sin ejecutar nada de la lista.

Hay dos conjuntos más, propios y escritos a mano: `youtube.json` (6 reglas `block`) y `enlaces.json` (7 reglas). Este es el único con `redirect`, y solo para abrir la misma dirección sin etiquetas de rastreo como `utm_source` o `fbclid`. Las pruebas comprueban que esas reglas no puedan hacer otra cosa que quitar parámetros.

### Tipografías

Una tipografía es un archivo de datos, pero la interpreta el navegador, así que se revisó igual que las listas:

- Las tres son TrueType variables con las tablas habituales de contornos, métricas y sustituciones (`glyf`, `gvar`, `cmap`, `GSUB`, `GPOS`, `name`…). No llevan tablas con otros formatos dentro (ni `SVG `, ni imágenes, ni `CFF`), ni programas de ajuste propios: solo el `prep` estándar de 7 bytes.
- Solo las cargan las páginas de la propia extensión (`font-src 'self'`). **No se ponen en Gmail ni en Outlook**: el aviso dentro del correo usa las letras del sistema, así que la web de correo no puede saber por ellas que Centinela está instalado.

## 3. Auditoría del código propio

### La red

- **No hay ninguna llamada de red**: ni `fetch`, ni `XMLHttpRequest`, ni `WebSocket`, ni `sendBeacon`. Tampoco código remoto, `eval` ni `new Function`. Se busca en todo `extension/` en las pruebas y otra vez antes de publicar.
- La política del manifiesto lo impide además en el fondo y en todas las páginas de la extensión (`default-src 'none'; connect-src 'none'; script-src 'self'…`): aunque alguien añadiera una llamada, el navegador la cortaría. Los scripts que corren dentro de una web no están bajo esa política; ahí la garantía es el propio código, que es corto y se puede leer.
- Solo hay un enlace a Internet, el de la página de versiones en el puesto de mando, y se abre si lo pulsas tú. Está escrito en dos trozos para que la búsqueda anterior no lo tome por una llamada.
- **Bloquea el navegador, no la extensión.** Con `declarativeNetRequest`, Centinela entrega sus reglas a Chrome y no ve las peticiones. Solo le pregunta cuántas bloqueó en la pestaña donde pulsas el icono.

### Los permisos

Al instalarla, Chrome avisa de una sola cosa: que puede bloquear contenido en cualquier página. Lo demás se pide cuando hace falta.

| Permiso | Para qué | Cuándo |
|---|---|---|
| `declarativeNetRequest` | Que Chrome aplique las reglas de bloqueo | Siempre |
| `storage` | Guardar tus preferencias en el navegador | Siempre |
| `scripting` | Poner estilos y scripts en las webs que hayas permitido; sin ese otro permiso no hace nada | Siempre |
| `activeTab` | Saber qué web tienes delante y cuánto se bloqueó en ella | Solo en la pestaña donde pulsas el icono |
| Todas las webs | Ocultar anuncios, ocultar avisos de cookies y enlaces sin rastreo | Al encender el primero de los tres |
| YouTube (3 dominios) | Su módulo | Al encenderlo |
| Gmail y Outlook web (5 dominios) | Correo seguro | Al encenderlo |
| Un solo sitio | Recordar lo que ocultaste en él | Al pulsar «Ocultar algo de esta página» |
| `nativeMessaging` | Hablar con ClamAV en tu equipo | Al pulsar su botón en el revisor |

Al apagar un módulo, Centinela devuelve a Chrome los permisos que ya no usa nada. No pide `tabs`, `history`, `cookies`, `webRequest` ni `clipboardRead`.

### Lo que corre dentro de las webs

El permiso para todas las webs es el más amplio: Chrome avisa de que permite leer y cambiar lo que hay en ellas. Esto es todo lo que Centinela pone en una web, y lo que mira:

| Qué | Dónde | Qué mira |
|---|---|---|
| Hojas de estilo (`ocultar/*.css`) | Todas las webs, con «Ocultar anuncios» u «Ocultar avisos de cookies» | Nada: es CSS |
| `ocultar.js`, `poner.js` y sus tablas de datos | Las mismas | El nombre del sitio y, si una regla busca un texto («Publicidad»), si está en la página |
| `propios.js` y `poner.js` | Solo los sitios donde ocultaste algo | Tu lista de ese sitio |
| `elegir.js` | Solo la pestaña donde lo pides | Lo que señalas. Guarda un selector CSS, nunca lo que pone |
| `youtube.js` | YouTube | Los datos que recibe el reproductor |
| `correo/*.js` | Gmail y Outlook web | El correo que tienes abierto |

Menos `youtube.js`, todos corren aislados: la web no puede leer ni cambiar ese código. Ninguno guarda ni envía lo que hay en la página.

Esos scripts solo pueden pedirle tres cosas al fondo, y este solo atiende a los de la propia extensión; una web no puede escribirle.

- **Poner unas reglas de estilo** en la página que lo pide y en ninguna otra. Cada una tiene que ser un selector con propiedades sencillas, sin `url()` ni otras reglas dentro, y caben 4.000 como mucho. Van como «hoja del usuario», que la web no puede ver ni quitar; solo un instante, mientras la página se abre, están en una hoja corriente.
- **Avisar de que se cerró el selector.** Si no ocultaste nada, el permiso de ese sitio se devuelve.
- **Abrir el revisor de archivos**, que es una página de la extensión.

### Lo que se guarda

| Dato | Contenido |
|---|---|
| `bloqueo`, `emergentes`, `peligrosos`, `ocultar`, `cookies`, `enlaces`, `youtube`, `correo` | Sí o no: lo que tienes encendido |
| Reglas dinámicas del navegador | Los sitios en pausa |
| `ocultos` | Cómo encontrar lo que ocultaste en cada sitio: selectores CSS, 60 por sitio como mucho |
| `correoConfiables` | Las direcciones de correo en las que dijiste confiar, 500 como mucho |
| `correoLimpios` | Sí o no: si se muestra la línea de «sin alertas» |
| `idioma`, `ajustes` | Idioma, tema, animaciones y opacidad de los paneles |
| `localStorage` de las páginas de la extensión | Una copia de esos dos, para pintar a la primera sin parpadeo |

Los sitios en pausa, los que tienen algo oculto y los remitentes de confianza dicen algo de ti. Están solo en tu navegador, se ven en el puesto de mando y ahí mismo se borran uno por uno. No hay historial, ni cuentas, ni ningún identificador. Lo que pides mientras Chrome pregunta por un permiso se apunta solo en memoria, nunca en el disco.

«Guardar una copia» crea un archivo con esas decisiones y lo deja en tu equipo. Al recuperarla, lo que no tiene la forma esperada se ignora, y nada que pida un permiso se enciende solo.

La extensión no guarda el contenido de los correos ni de los archivos que revisas. Si pides la segunda opinión de ClamAV, el motor puede usar archivos temporales en tu equipo mientras dura. El botón «Copiar la huella» escribe en el portapapeles cuando lo pulsas; Centinela no lo lee nunca.

El paquete solo lleva archivos que se pueden leer. Las versiones 1.0.0 y 1.1.0 llevaban además `_metadata/`, dos índices de las reglas que Chrome genera al cargar la extensión y que se colaron en el repositorio. Se quitaron en la 1.3.0.

### Módulo de YouTube

- Es opcional y está apagado de fábrica. Al encenderlo, Chrome pide permiso solo para `youtube.com`, `youtube-nocookie.com` y `youtubekids.com`.
- Es el único código de Centinela que corre en el entorno de la propia web, porque necesita estar delante de los datos del reproductor. Por eso YouTube podría notar que está ahí.
- Envuelve `JSON.parse` y `Response.json`, también en los marcos vacíos que YouTube crea, y vigila `ytInitialPlayerResponse` para borrar cuatro claves (`adPlacements`, `adSlots`, `playerAds` y `adBreakHeartbeatParams`) y los Shorts marcados como anuncio. Lo hace también en los datos del video siguiente, que YouTube manda ya preparados para que abra antes.
- Desde la 1.6.0 acorta la espera de 17 segundos que YouTube pone a quien bloquea anuncios. Y si un anuncio se cuela, lo silencia, pulsa «Omitir» y lo lleva al final. Si dura más de tres minutos no lo toca, porque podría ser parte del video.
- No lee, guarda ni envía nada tuyo, y no hace peticiones. Es código propio: para saber qué claves borrar se consultaron las reglas públicas de YouTube de uBlock Origin, que son texto.

### Módulo Correo seguro

- Es opcional y está apagado de fábrica. Al encenderlo, Chrome pide permiso solo para Gmail (`mail.google.com`) y Outlook web (`outlook.live.com`, `outlook.office.com`, `outlook.office365.com`, `outlook.cloud.microsoft`). Funciona aunque el bloqueo de anuncios esté apagado.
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
- En un mensaje con más de 300 enlaces solo se marcan de antemano los 300 primeros. Los demás se revisan al pulsarlos.

## 4. Pruebas realizadas

### Versión 1.6.0

Se pasan en GitHub con cada cambio (`.github/workflows/pruebas.yml`) y se pueden repetir en cualquier equipo. El navegador es siempre uno completo, con la extensión cargada y sin salida a Internet; las webs son simuladas.

| Qué se prueba | Dónde | Comprobaciones |
|---|---|---:|
| Bloqueo, ocultación, avisos de cookies, enlaces y selector | Chrome 159 en Linux, Windows y Mac; Chrome 120 en Linux | 69 |
| YouTube | Las mismas | 17 |
| Correo seguro, revisor, práctica y accesibilidad | Las mismas | 167 |
| Ventana del icono y puesto de mando | Chrome 159 en Linux, Windows y Mac | 64 |
| Permisos, contestando a la pregunta de Chrome con un ratón y un teclado del sistema | Linux | 24 |
| Pasar de la 1.5.0 a la 1.6.0, y cerrar y volver a abrir el navegador | Linux | 16 |
| Paquetes con antivirus: instalar, vincular, hablar con el motor y desvincular | Linux, macOS 26 (Apple Silicon) y macOS 15 (Intel) | 11 y 7 |
| Eso mismo, con las firmas oficiales de ClamAV de ese día (base 28222) | Los mismos | 15 y 11 |

Además, 115 pruebas de código en Node (también en Windows y Mac), 27 en Python y 15 en Go. Chrome aceptó las 16.445 reglas de fábrica sin saltarse ninguna. Con las firmas oficiales, un archivo corriente pasó sin avisos y ClamAV reconoció la prueba EICAR, suelta y dentro de un ZIP metido en otro.

**En webs de verdad**, el 26 de diciembre de 2026, con un perfil nuevo y sin iniciar sesión. Se compararon las mismas páginas con Centinela y sin él:

- *El Universal*, la portada y dos notas. Centinela bloqueó entre 9 y 15 peticiones por página (DoubleClick, Taboola, Google Tag Manager, Amazon, Facebook…) y quitó los huecos de «[Publicidad]» y el aviso de cookies. No ocultó nada de las noticias.
- *YouTube*: la portada, la búsqueda, 6 videos y 6 Shorts abrieron sin errores. En todos, YouTube mandó datos de anuncios (`adBreakHeartbeatParams`) y ninguno llegó al reproductor. Esta prueba descubrió que se colaban los del Short siguiente, y ya no se cuelan.
- *Hasta dónde llega*: esa red solo dejaba entrar en las dos webs, no en los servidores de anuncios ni en los de video. Así que no se ha visto quitar un anuncio en marcha, ni pasar de un video a otro sin recargar la página. A veces, YouTube pedía confirmar que no era un robot, con Centinela y sin él.

**Lo que no se ha probado:**

- Gmail y Outlook de verdad: el entorno de pruebas no puede abrirlos. Tampoco YouTube con la sesión iniciada o con un anuncio en marcha.
- En Mac, el aviso que pone el sistema a un programa descargado sin notarizar. Y la pregunta de permiso de Chrome solo se contestó en Linux.
- Programas maliciosos: con ClamAV solo se usó EICAR, un archivo de prueba inofensivo.

### Versiones anteriores

**1.0.0 y 1.1.0**, en Chrome 158 (headless) con la extensión cargada:

- Las 13.146 reglas se aceptaron sin errores.
- Bloqueados: `pagead2.googlesyndication.com`, `ad.doubleclick.net`, `sb.scorecardresearch.com`. Permitido: un dominio normal.
- "Pausar en este sitio" y "Bloqueo activo" desbloquean y vuelven a bloquear correctamente.
- Las 13.634 reglas CSS son válidas y ocultan los elementos marcados; se desactivan al apagar el bloqueo.
- Sin errores de JavaScript en el panel ni en el trabajador de fondo.

El módulo de YouTube, sobre una página de prueba servida como `www.youtube.com`:

- Con el módulo activo se borran los datos de anuncios de los datos incrustados, de `Response.json`, de `JSON.parse` y de las respuestas anidadas, y se quitan los Shorts publicitarios. Los datos del vídeo quedan intactos.
- Los recuadros de anuncio se ocultan con CSS y el resto de la página no cambia.
- Al pausar el sitio o apagar el bloqueo, el módulo deja de actuar. No hubo errores de JavaScript.

**1.3.0**, Correo seguro:

- `node --test pruebas/*.test.js`: 58 pruebas. Cubren el motor (27), el corpus de correos (4), el revisor de archivos (11), los textos en los dos idiomas (6), los correos de la práctica (4) y el empaquetado (6: ni red ni `eval`, permisos mínimos, páginas sin código en línea, recursos que existen, tipografías intactas). Se ejecutan también antes de cada release.
- `node pruebas/e2e/navegador.js`: 140 comprobaciones en un Chromium real con la extensión cargada, sobre páginas servidas como `mail.google.com` y `outlook.live.com` con una política de seguridad estricta. El navegador de la prueba tiene la salida a Internet cortada, y la prueba comprueba además que ninguna página de la extensión pide nada de fuera. Cubre el aviso (veredicto, par Dice/Es, letras rodeadas, clic frenado con botón izquierdo, rueda y teclado, enlace recién llegado, enlace legítimo intacto, tema oscuro, conversación con un dominio parecido, confiar y dejar de confiar, línea discreta, Outlook con Safe Links), el alto con su barrera (también con movimiento reducido), el panel (cabe en la ventana del icono, que no puede pasar de 800 × 600, también en su caso más alto: con un sitio en pausa y la pregunta de vaciar a la vista), los ajustes, el revisor de archivos, una ronda completa de práctica en los dos idiomas, en escritorio y en celular, y los gestos del centinela en cada pantalla (incluido que se queda quieto al apagar las animaciones). Terminó sin errores ni avisos en la consola.
- Rendimiento: un boletín de 64.000 caracteres con 300 enlaces se analiza en unos 25 ms en la máquina de pruebas; un correo corriente, en menos de 1 ms.

**1.4.0**, correo y antivirus

*Correo.* Se añadió la [comparación reproducible de dos colecciones históricas](PRUEBAS-CORREO.md). Sobre 8 157 mensajes distintos, el umbral «Sospechoso o Peligroso» detectó 3 153 de 4 897 fraudes y marcó 46 de 3 260 legítimos. Se revisaron las negaciones en español e inglés, el contexto de peticiones bancarias, las redirecciones, los dominios internacionales y las extensiones de archivos. Los mensajes y enlaces visibles se vuelven a comprobar cuando cambian. El enlace se revisa de nuevo al pulsar, aunque esté más allá de los primeros 300. Se retiran marcas y avisos al desactivar el módulo.

*Catálogo local.* El generador solo lee las listas llamadas samples.sha256 de la revisión fijada en herramientas/firmas.py. Se validaron 154 listas y se eliminaron duplicados. El resultado ordenado, con un salto de línea entre huellas y sin salto final, tiene SHA-256 2f8ecb78822bb652cd998da234b7b2544df478f8ed6113da6b895ee27da68063. Se comprueba la integridad antes de usarlo y en las pruebas. La licencia se conserva en extension/correo/ESET-LICENSE.txt. Para reproducir el catálogo se puede ejecutar python3 herramientas/firmas.py RUTA_DEL_CLON_LOCAL desde el repositorio. Para renovar la lista, revisa el origen, la licencia, el identificador de la nueva revisión y el resultado antes de actualizar las referencias de pruebas.

*Frontera con el equipo.* La revisión por firmas no necesita permisos nuevos. El permiso opcional nativeMessaging se pide solo desde el revisor, al pulsar el botón de ClamAV. La [mensajería nativa de Chrome](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging) no queda limitada por la política de red de las páginas. Este código abre únicamente com.centinela.clamav. El instalador restringe el registro a un origen de extensión por navegador y lo comprueba también en el proceso. La confianza en la instalación local de Python y de ClamAV es necesaria.

Se transmite un archivo elegido, en bloques de 192 KiB con acuse de recibo, sin ruta, nombre, mensaje de correo ni credenciales. El proceso comprueba los tamaños, el orden y la huella antes de invocar clamscan por entrada estándar con opciones fijas y sin intérprete de órdenes. ClamAV puede crear temporales en un directorio privado. El análisis tiene límites de tiempo, tamaño y recursión. Errores, cancelaciones, límites notificados y bases ausentes o antiguas generan una revisión incompleta. La página muestra los resultados como texto. Para actualizar firmas de ClamAV se usa [FreshClam](https://docs.clamav.net/manual/Usage/SignatureManagement.html) por separado.

*Pruebas efectivamente realizadas en Linux.*

- Pasaron 93 pruebas de Node.js, incluida la comprobación histórica opcional, y 7 de Python. La prueba de motor utilizó ClamAV 1.4.6 con una base temporal de una firma EICAR, un control de texto y el marcador suelto y comprimido. Se verificó también la comunicación por tuberías desde JavaScript con el conector instalado para una cuenta temporal, una firma de control y un archivo en varios bloques. En esa prueba se simuló el dato de fecha de la base.
- Pasaron 25 comprobaciones dinámicas en Chrome Headless Shell 151 con DOM de prueba de Gmail y Outlook. También se ejercitó el revisor real en los dos idiomas, con permisos y puerto nativo simulados, comprobando selección, sustitución, cancelación, alertas y ausencia del motor.
- No se tuvieron que abrir cuentas de correo, descargar malware ni subir documentos. El entorno impidió crear el socket local del perfil completo de Chrome y el servidor de firmas oficiales rechazó la descarga. No se validaron aquí la extensión completa instalada, el diálogo real de permiso y el registro del navegador con ClamAV, una base oficial actualizada ni macOS. Las cifras de las secciones anteriores se refieren a sus versiones respectivas.

## 5. Cómo repetir la auditoría

```sh
python3 -I herramientas/listas.py --comprobar    # las listas son las de FUENTES.json, byte a byte
python3 -I herramientas/auditar.py               # la tabla de la sección 2
python3 -I herramientas/auditar.py scriptlets    # las líneas de una de sus filas
node herramientas/regex-chrome.js                # pregunta a Chrome qué expresiones regulares admite
./construir.sh && git status --short             # las reglas salen de esas listas: no debe cambiar nada
grep -rnE 'fetch\(|XMLHttpRequest|WebSocket|sendBeacon|eval\(|new Function|importScripts|https?://[a-z0-9]' --include='*.js' --include='*.html' extension
sha256sum extension/fuentes/*.ttf                # las huellas de la sección 1
node --test pruebas/*.test.js
```

La búsqueda con `grep` no debe encontrar nada.

**Si las listas son nuevas** (`herramientas/listas.py` sin `--comprobar`, o la propuesta que abre **Renovar las listas**), conviene mirar esto antes de aceptarlas:

1. Que en `extension/` solo cambien `reglas/`, `ocultar/` y `listas.js`. Si cambia otra cosa, no viene de las listas.
2. El cambio en `informe-conversion.json`: qué se descartó, qué excepciones globales aparecieron y que las revisadas a mano sigan siendo las mismas.
3. La tabla de `auditar.py`. Que crezca no es un problema, porque todo lo que pide de más se descarta, pero dice hacia dónde va la lista.

Lo esencial: el conversor solo escribe `block`, `allow` y estilos con propiedades de una lista corta. Una lista manipulada podría, como mucho, bloquear, permitir u ocultar de más. No puede enviar tus datos ni ejecutar código.

## 6. Integración de ClamAV en la edición 1.5.0 · 22 de diciembre de 2026

Se mantiene la evaluación histórica de correo de 1.4.0. Los cambios de 1.5.0 afectan al revisor, la activación y el análisis nativo. No se han usado mensajes privados ni programas maliciosos para medir la protección de ClamAV.

- La nueva clave pública fija el ID de desarrollo de la extensión. El registro nativo com.centinela.integrado admite solo ese origen. El control restringe el acceso a un ID, sin certificar la procedencia de una extensión cargada manualmente. Los ajustes de la 1.4.0 pueden quedar en otro perfil de extensión.
- El componente nativo procesa una solicitud por puerto. El protocolo 1 transmite los bytes en bloques de 192 KiB y coteja la huella completa. El protocolo 2 consulta el estado o solicita una actualización. Rechaza rutas, opciones del motor, direcciones de red y campos inesperados. La extensión conserva su política de contenido sin conexiones externas.
- El motor se instala en la cuenta del usuario con comprobación de huellas. FreshClam utiliza una configuración privada. La conexión de actualización puede usar el proxy HTTPS del entorno. La base diaria debe tener como máximo siete días. Tras actualizar, el conector exige una prueba de lectura con el motor y guarda huellas locales de main, daily y bytecode. Una actualización de las bases no sustituye al motor.
- Se probaron las bases oficiales main 63, daily 28219 y bytecode 339 en Linux x86_64 con ClamAV 1.4.7. Se verificaron la descarga inicial con FreshClam y la actualización del conjunto desde el conector. Pasaron el control inocuo y EICAR, directos y dentro de ZIP. También se verificaron la ausencia de bases, la detección de truncamiento, la exclusión mutua, la conservación de registros ajenos, la revocación, la reinstalación y el rechazo de orígenes distintos.
- Las pruebas de Node con los CSV externos pasaron 97 casos, Go pasó 12 funciones de prueba con el detector de carreras y Python pasó 7 casos del conector legado. En Chrome Headless Shell 151 se probó el revisor ES/EN y se conectó a un host real mediante un adaptador de prueba para los permisos y el puerto. El entorno bloqueó el arranque del perfil completo de Chrome por la restricción de sockets. Quedó pendiente probar la comunicación nativa propia del navegador y ejecutar la aplicación en macOS: se hizo para la 1.6.0 (sección 7).
- En la app universal se verifican las dos arquitecturas, las rutas de las bibliotecas, las huellas de los recursos y las páginas de código. La firma ad hoc no acredita al editor ni equivale a notarización. No se cambian las protecciones de macOS.

### Repetir el ensayo de instalación en Linux

Desde la raíz del proyecto, indica la carpeta extraída que contiene Iniciar Centinela. El ejemplo crea un perfil temporal y no toca el del navegador personal.

~~~sh
python3 pruebas/instalacion_integrada.py /ruta/al/paquete
~~~

Añade `--actualizar` para solicitar las bases oficiales a través de FreshClam y ensayar los ZIP. Puedes añadir `--base-inicial /ruta/a/las/bases` para partir de una copia de las bases que ya descargaste. Con `--perfil-temporal /ruta/nueva` se conserva el perfil para la prueba de interfaz. Con Node, Playwright y Chrome Headless Shell, usa los siguientes comandos. Elimina únicamente el perfil de pruebas cuando termines.

~~~sh
export HOME="/ruta/nueva/Perfil con espacios"
export XDG_CONFIG_HOME="$HOME/.config" VERSION=$(python3 -I herramientas/version.py)
export CENTINELA_HOST="$XDG_CONFIG_HOME/Centinela/Integrado/$VERSION/centinela"
export CENTINELA_CHROMIUM="/ruta/a/chrome-headless-shell"
node pruebas/e2e/integrado.js
~~~

## 7. Paquetes, instalador y publicación en la 1.6.0

- **La extensión se puede reconstruir y comparar.** `python3 integrado/distribuir.py salida --solo-extension` hace el ZIP **Extension** a partir de este repositorio, sin descargar nada, y su huella SHA-256 tiene que ser la publicada. Se comprobó construyéndolo en dos máquinas distintas. Si tu Python comprime de otra manera, la huella cambia: entonces hay que comparar el contenido.
- **Motor y herramientas de construcción**: cada archivo se descarga de su página oficial y se compara con una huella fijada en el código antes de usarlo.
- **Instalador.** El de la 1.5.0 se negaba a pasar a una versión nueva: tomaba por ajeno el registro que él mismo había dejado en el navegador. El de ahora solo tiene por suyo el que es, letra por letra, el que escribiría alguna de sus versiones. Ese lo sustituye y cualquier otro lo respeta. Se probó con el paquete publicado de la 1.5.0. Sigue negándose a funcionar como administrador, a propósito.
- **Comunicación con el motor**, lo que quedó pendiente en la 1.5.0: probada en un navegador completo en Linux y en dos Mac, desde la extensión hasta ClamAV, con el registro que deja el instalador. También la descarga de las firmas oficiales.
- **Flujos de GitHub.** `pruebas.yml` solo puede leer el repositorio. `listas.yml` se lanza a mano, abre una propuesta y no toca `main` ni publica. `release.yml` es el único que publica, y se lanza a mano o al subir una etiqueta. El código se descarga con `git`, sin acciones de terceros: la única que se usa es `actions/upload-artifact`, de GitHub, fijada a una revisión exacta.
- **Límites.** El paquete de Mac lleva una firma de desarrollo, sin identidad ni notarización de Apple. En Windows no hay paquete con ClamAV: el revisor funciona con sus propias comprobaciones y las huellas de ESET.
