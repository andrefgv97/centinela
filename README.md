# Centinela

Extensión para navegadores Chromium (Chrome, Edge, Brave, Vivaldi, Opera) que bloquea anuncios y rastreadores. Usa Manifest V3 y `declarativeNetRequest`: el navegador aplica las reglas por sí mismo y la extensión nunca ve el contenido de las peticiones.

- Cero telemetría y ninguna conexión de red propia.
- Las listas (EasyList y EasyPrivacy) van empaquetadas dentro de la extensión. No se descarga nada mientras se usa.
- Permisos mínimos: `declarativeNetRequest`, `activeTab`, `scripting` y `storage`. Ninguno muestra aviso al instalar.
- Ocultación de huecos de anuncios opcional: solo se activa si tú la enciendes y das permiso. Es CSS puro, sin código.

## Instalación (2 minutos)

1. Descarga `centinela-vX.Y.Z.zip` de la última [release](https://github.com/andrefgv97/centinela/releases/latest) y descomprímelo. Guarda la carpeta en un sitio fijo (si la borras o la mueves, la extensión deja de funcionar).
2. Abre `chrome://extensions` (en Edge: `edge://extensions`, en Brave: `brave://extensions`).
3. Activa **Modo de desarrollador** (interruptor arriba a la derecha; en Edge, abajo a la izquierda).
4. Pulsa **Cargar descomprimida** y elige la carpeta descomprimida (la que contiene `manifest.json`).
5. Fija el icono rojo en la barra (icono de pieza de puzle → chincheta).

Listo. El número sobre el icono indica cuántas peticiones se bloquearon en la pestaña.

## Uso

Haz clic en el icono:

- **Bloqueo activo**: enciende o apaga todo.
- **Pausar en este sitio**: desactiva el bloqueo solo en la web actual (por si algo se rompe).
- **Anuncios de YouTube**: quita los anuncios de los vídeos (antes, durante y en Shorts) y los anuncios del inicio y las búsquedas. Chrome te pedirá permiso solo para YouTube. Más abajo se explica cómo funciona.
- **Correo seguro**: avisa de correos peligrosos en Gmail y Outlook web. Chrome te pedirá permiso solo para esos sitios. Más abajo se explica qué revisa.
- **Ocultar huecos de anuncios**: oculta los recuadros vacíos que dejan los anuncios. Chrome te pedirá permiso para "leer y cambiar datos de los sitios"; es necesario para aplicar el CSS, pero la extensión no lee nada: solo inyecta una hoja de estilos.

Recarga la página tras cambiar una opción.

## Anuncios de YouTube

YouTube sirve sus anuncios desde los mismos servidores que los vídeos, así que bloquear direcciones no basta. Al activar la opción, Centinela añade un pequeño script ([`extension/youtube/youtube.js`](extension/youtube/youtube.js), unas 50 líneas) que solo se ejecuta en YouTube. Borra los datos de anuncios de la respuesta del reproductor antes de que YouTube los lea, de modo que el anuncio nunca se programa. También oculta los recuadros de anuncios con CSS y bloquea las direcciones de medición de anuncios.

Ten en cuenta que YouTube cambia su sistema a menudo para esquivar a los bloqueadores. Es posible que algún día vuelvan a aparecer anuncios o el aviso de "bloqueadores de anuncios no permitidos". Si pasa, hay que ajustar el script.

## Correo seguro

Cuando abres un correo en Gmail o en Outlook web, Centinela lo revisa en tu propio equipo y muestra un recuadro abajo a la derecha con el resultado (Sin alertas, Precaución, Sospechoso o Peligroso) y sus motivos explicados. Revisa:

- **Enlaces**: dominios que imitan a una marca (`paypa1.com`, `paypal-seguridad.com`, letras de otros alfabetos), texto que muestra una dirección pero lleva a otra, direcciones con `@` o IP, acortadores, descargas de programas y enlaces envueltos por Safe Links, Proofpoint o Google (mira el destino real). Los enlaces peligrosos quedan recuadrados en rojo y, si haces clic, Centinela te pide confirmación antes de abrirlos.
- **Remitente**: nombres que dicen ser un banco o una marca pero escriben desde una cuenta gratuita o un dominio parecido, y nombres que muestran otra dirección de correo.
- **Adjuntos, por su nombre**: programas disfrazados (`factura.pdf.exe`, extensiones escondidas con caracteres especiales o espacios), páginas web adjuntas, documentos con macros y comprimidos con la contraseña en el correo.
- **Texto**: trucos habituales de phishing y estafa en español e inglés (urgencia, cuenta bloqueada, petición de contraseñas o códigos, paquetes retenidos, premios, falsos directivos que piden transferencias, criptomonedas…), y cuentas CLABE o IBAN para transferir.

Lo que **no** hace, a propósito: no envía nada fuera de tu equipo, no guarda tus correos y no abre los adjuntos. Por eso no es un antivirus: no puede ver qué hay dentro de un archivo. Tampoco ve las cabeceras técnicas del correo (SPF, DKIM), pero Gmail y Outlook ya las comprueban y avisan ellos mismos. Ningún detector es perfecto: ante la duda, no hagas clic y entra al sitio escribiendo tú la dirección.

Los datos del detector (marcas, listas y reglas) están en [`herramientas/datos-correo.json`](herramientas/datos-correo.json). Si los cambias, ejecuta `node herramientas/datos-correo.js` para regenerar `extension/correo/datos.js`, y `node --test pruebas/*.test.js` para comprobar que todo sigue bien.

## Actualizar las listas

Las listas no se actualizan solas, a propósito. Para renovarlas:

1. Descarga los archivos nuevos de EasyList y EasyPrivacy en la carpeta `listas/`.
2. Revísalos (ver `AUDITORIA.md`, sección "Cómo repetir la auditoría").
3. Ejecuta `./construir.sh` (necesita Python 3) y pulsa **Recargar** en `chrome://extensions`.

## Estructura

```
extension/          ← esto es lo que se carga en el navegador
  manifest.json     permisos y política de seguridad
  fondo.js          configura el contador y el CSS opcional
  comun.js          lógica de activar, pausar y CSS
  panel.html/js/css ventana del icono
  reglas/*.json     reglas de bloqueo generadas
  cosmetico.css     selectores genéricos de ocultación
  youtube/          módulo opcional de YouTube (script + CSS)
  correo/           módulo opcional Correo seguro (datos, motor, lectura del correo, CSS)
listas/             listas originales auditadas + SHA256SUMS
herramientas/convertir.py   conversor de listas a reglas
herramientas/datos-correo.* datos del detector de correo y su generador
pruebas/            pruebas del motor de correo (node --test pruebas/*.test.js)
construir.sh        regenera las reglas
AUDITORIA.md        informe de auditoría
```

## Licencia

El código de Centinela (la extensión, el conversor y los scripts) es MIT: puedes usarlo, copiarlo, modificarlo y redistribuirlo, también con fines comerciales, siempre que conserves el aviso de copyright. Se ofrece sin garantía. El texto completo está en [LICENSE](LICENSE). La licencia MIT no cubre las listas ni las reglas que salen de ellas: esas tienen la suya, abajo.

## Licencias de las listas

EasyList y EasyPrivacy son obra de los autores de EasyList (https://easylist.to) y se distribuyen bajo doble licencia GPLv3 o Creative Commons BY-SA 3.0. Las copias en `listas/` y las reglas derivadas en `extension/reglas/` y `extension/cosmetico.css` mantienen esa licencia.

## Publicar una nueva versión

1. Cambia `"version"` en `extension/manifest.json` (por ejemplo `1.1.0`) y súbelo a `main`.
2. En GitHub, ve a **Actions → Release → Run workflow** (o sube la etiqueta `v1.1.0` con git).
3. GitHub Actions comprueba que la versión coincide y que no hay llamadas de red, empaqueta la carpeta `extension` y publica la release con el zip y su huella SHA-256.
