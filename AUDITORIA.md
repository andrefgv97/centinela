# Informe de auditoría

Fecha: 8 de diciembre de 2026.

## 1. Qué recursos externos se usan

| Recurso | Origen | Tipo | Uso |
|---|---|---|---|
| EasyList | github.com/easylist/easylist (rama `master`, archivos fuente unidos según `easylist.template`) | Texto con reglas, sin código | Bloqueo de anuncios |
| EasyPrivacy | mismo repositorio, según `easyprivacy.template` | Texto con reglas, sin código | Bloqueo de rastreadores |

Huellas SHA-256 de las copias auditadas (en `listas/SHA256SUMS`):

```
4450f4d51a7008cf6e4f2828d12723aa8635268aebc1779fd9340fb65b06e25d  easylist.txt     (82.049 líneas)
8f6462c22a41f4ee7cf4e0a3621da449719aca6eb0344f903e8ba3fe92452527  easyprivacy.txt  (57.738 líneas)
```

No se usa código de terceros. uBlock Origin Lite solo sirvió de referencia conceptual (mismo enfoque: listas convertidas a `declarativeNetRequest`); no se copió nada de él. No hay dependencias, bibliotecas ni paso de compilación con paquetes externos.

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

## 3. Auditoría del código propio

- Ninguna llamada de red: no hay `fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon` ni URLs remotas (comprobado con búsqueda en todo `extension/`).
- Sin `eval`, `new Function` ni código remoto. La política de seguridad del manifiesto lo prohíbe explícitamente: `default-src 'none'; script-src 'self'; connect-src 'none'`, así que aunque alguien añadiera una llamada de red, el navegador la bloquearía en las páginas de la extensión.
- No guarda datos. El estado (activado, sitios en pausa) lo guarda el propio navegador en las reglas dinámicas; no hay permiso `storage`, ni `tabs`, ni `history`, ni `cookies`, ni `webRequest`.
- `declarativeNetRequest` hace que sea el navegador quien filtra: el código de la extensión nunca ve tus URLs ni el contenido de las páginas.
- `activeTab` solo da acceso a la dirección de la pestaña actual cuando abres el panel, para el botón "Pausar en este sitio".
- El permiso de sitios es opcional y solo se pide si activas "Ocultar huecos". Lo que inyecta es un archivo CSS, no JavaScript.

### Módulo de YouTube (v1.1.0)

- Es opcional y está apagado por defecto. Al activarlo, Chrome pide permiso solo para `youtube.com`, `youtube-nocookie.com` y `youtubekids.com`.
- Es el único código de Centinela que se ejecuta dentro de una web. Lo hace en el contexto de la página de YouTube, porque necesita interceptar los datos del reproductor.
- Lo que hace: envuelve `JSON.parse` y `Response.json` y vigila `ytInitialPlayerResponse` para borrar las claves `adPlacements`, `adSlots`, `playerAds` y `adBreakHeartbeatParams`, además de los Shorts marcados como anuncio. No lee, guarda ni envía nada. Tampoco usa `eval` ni hace peticiones de red.
- Es código propio. Para saber qué claves borrar se consultaron como referencia las reglas públicas de YouTube de uBlock Origin (uAssets, `filters.txt` y `quick-fixes.txt`), que son texto. No se copió ningún código.
- Se añadió el permiso `storage`, que no muestra aviso, para guardar una única preferencia local: si el módulo de YouTube está activado.
- Reglas de red de YouTube (`reglas/youtube.json`, 6 reglas, solo `block`): `api/stats/ads`, `pagead/`, `ptracking` y `get_midroll_`.

### Módulo Correo seguro (v1.2.0)

- Es opcional y está apagado por defecto. Al activarlo, Chrome pide permiso solo para Gmail (`mail.google.com`) y Outlook web (`outlook.live.com`, `outlook.office.com`, `outlook.office365.com`, `outlook.cloud.microsoft`). Funciona aunque el bloqueo de anuncios esté apagado.
- Se ejecuta en el entorno aislado de la extensión (no en el de la página), así que la web de correo no puede ver ni cambiar su código.
- Lee solo lo que ya está en pantalla del correo abierto: remitente, asunto, texto, enlaces y **nombres** de adjuntos. No abre ni descarga adjuntos, no lee cabeceras y no envía nada. No guarda el contenido de los correos: el resultado vive en memoria mientras el mensaje está abierto. La única preferencia guardada es `correo: sí/no`.
- Sin `eval`, sin `innerHTML` (todo el texto del correo se pinta con `textContent`) y sin peticiones de red. El aviso va en un Shadow DOM cerrado con una hoja de estilos construida, que funciona aunque la web tenga una política de seguridad estricta.
- Origen del código: el motor de la demo **Safe E-mail** (25-sep-2026, propia). Se extrajeron sus datos (90 marcas con sus dominios, tabla de caracteres confundibles, acortadores, envolturas como Safe Links y Proofpoint, servicios de envío masivo, correo gratuito y desechable, 36 reglas de texto en español e inglés) con `herramientas/datos-correo.json` como copia revisable, y se reescribió la lógica en `extension/correo/motor.js`. No se ejecutó el código de la demo para extraer los datos: se evaluaron solo los literales.
- Lo que la demo hacía y aquí no se puede hacer: antivirus y análisis del contenido de adjuntos (macros, PDF, comprimidos), comprobación SPF/DKIM/DMARC y reputación por historial. Todo eso necesita los bytes del archivo o las cabeceras, que la web de correo no muestra. Gmail y Outlook ya hacen su propia comprobación de autenticación y avisan arriba del mensaje.

Errores de la demo corregidos (cada uno tiene su prueba en `pruebas/correo.test.js`):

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

Módulo Correo seguro:

- `node --test pruebas/*.test.js`: 18 pruebas del motor (imitaciones de dominio, enlaces, remitente, adjuntos, texto, veredicto final y un correo legítimo de una tienda y uno personal que deben salir sin alerta). También se ejecutan antes de cada release.
- En Chrome con la extensión cargada, sobre páginas de prueba servidas como `mail.google.com` y `outlook.live.com` con una política de seguridad estricta (la nube de pruebas no puede abrir Gmail ni Outlook reales): el script se registra al activar el módulo, el aviso aparece, el enlace falso queda marcado y su clic se frena hasta confirmar, la dirección real escondida tras Safe Links se detecta, y un correo normal sale "Sin alertas". No hubo errores de JavaScript.
- Rendimiento: un boletín de 64 000 caracteres con 300 enlaces se analiza en unos 150 ms.

## 5. Cómo repetir la auditoría

Con las listas nuevas en `listas/`:

```sh
grep -cE '#@?(\+js|\$#|%#)' listas/*.txt          # scriptlets (se descartan igual)
grep -cE '\$.*(redirect|rewrite|csp|removeparam|replace|header)' listas/*.txt
./construir.sh && cat informe-conversion.json      # qué se descartó y por qué
grep -rnE 'fetch\(|XMLHttpRequest|WebSocket|sendBeacon|eval\(|https?://[a-z0-9]' --include='*.js' --include='*.html' extension
```

Lo esencial es que el conversor solo genera `block` y `allow`, así que una lista modificada podría como mucho bloquear o permitir peticiones de más, nunca enviar tus datos.
