# Centinela

Extensión para navegadores Chromium (Chrome, Edge, Brave, Vivaldi, Opera) que bloquea anuncios y rastreadores y, si tú lo enciendes, te avisa de correos peligrosos en Gmail y Outlook web. Usa Manifest V3 y `declarativeNetRequest`: el navegador aplica las reglas de bloqueo por sí mismo y la extensión nunca ve el contenido de las peticiones.

- Cero telemetría y ninguna conexión de red propia.
- Las listas (EasyList y EasyPrivacy) van empaquetadas dentro de la extensión. No se descarga nada mientras se usa.
- Permisos mínimos: `declarativeNetRequest`, `activeTab`, `scripting` y `storage`. Ninguno muestra aviso al instalar.
- Todo lo demás es opcional y viene apagado: los permisos de sitios se solicitan al activar cada módulo. El permiso de mensajería nativa se pide solo cuando pulsas **Analizar con ClamAV**.
- En español y en inglés. Toma el idioma del navegador y se puede cambiar en **Ajustes**.

## Instalación (2 minutos)

1. Descarga `centinela-vX.Y.Z.zip` de la última [release](https://github.com/andrefgv97/centinela/releases/latest) y descomprímelo. Guarda la carpeta en un sitio fijo (si la borras o la mueves, la extensión deja de funcionar).
2. Abre `chrome://extensions` (en Edge: `edge://extensions`, en Brave: `brave://extensions`).
3. Activa **Modo de desarrollador** (interruptor arriba a la derecha; en Edge, abajo a la izquierda).
4. Pulsa **Cargar descomprimida** y elige la subcarpeta **extension** (la que contiene `manifest.json`).
5. Fija el icono rojo en la barra (icono de pieza de puzle → chincheta).

Listo. El número sobre el icono indica cuántas peticiones se bloquearon en la pestaña.

## Uso

Haz clic en el icono. Arriba está el centinela, un autómata de latón que lleva un farol por cabeza: su nota dice qué vigila en ese momento y, si no hay nada encendido, se queda dormido. Debajo, el panel tiene dos hojas.

**Anuncios y rastreadores**

- **Bloqueo activo**: enciende o apaga todo el bloqueo.
- **Pausar en este sitio**: desactiva el bloqueo solo en la web actual (por si algo se rompe).
- **Anuncios de YouTube**: quita los anuncios de los vídeos (antes, durante y en Shorts) y los anuncios del inicio y las búsquedas. Chrome te pedirá permiso solo para YouTube. Más abajo se explica cómo funciona.
- **Ocultar huecos de anuncios**: oculta los recuadros vacíos que dejan los anuncios. Chrome te pedirá permiso para "leer y cambiar datos de los sitios"; es necesario para aplicar el CSS, pero la extensión no lee nada: solo inyecta una hoja de estilos.

**Correo seguro**

- **Avisar de correos peligrosos**: enciende el aviso en Gmail y Outlook web. Chrome te pedirá permiso solo para esos sitios. Funciona aunque el bloqueo de anuncios esté apagado.
- **Avisar también si no hay alertas**: deja una línea discreta en los correos en los que no se encontró nada. Si la apagas, Centinela solo aparece cuando hay algo que decir.
- **Remitentes de confianza**: cuántos tienes y un botón para vaciar la lista (pregunta antes).
- **Practicar con ejemplos** y **Revisar un archivo** abren las dos páginas de Correo seguro, que se explican más abajo.

El botón **Ajustes** (en el panel y en las dos páginas) cambia el idioma, el tema (día, noche o el del sistema), apaga las animaciones del fondo y del centinela, y regula la opacidad de los paneles.

Recarga la página tras encender o apagar algo. Los ajustes del aviso del correo (idioma, línea discreta y remitentes de confianza) se aplican al momento.

## Anuncios de YouTube

YouTube sirve sus anuncios desde los mismos servidores que los vídeos, así que bloquear direcciones no basta. Al activar la opción, Centinela añade un pequeño script ([`extension/youtube/youtube.js`](extension/youtube/youtube.js), unas 50 líneas) que solo se ejecuta en YouTube. Borra los datos de anuncios de la respuesta del reproductor antes de que YouTube los lea, de modo que el anuncio nunca se programa. También oculta los recuadros de anuncios con CSS y bloquea las direcciones de medición de anuncios.

Ten en cuenta que YouTube cambia su sistema a menudo para esquivar a los bloqueadores. Es posible que algún día vuelvan a aparecer anuncios o el aviso de "bloqueadores de anuncios no permitidos". Si pasa, hay que ajustar el script.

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
- **Confiar en este remitente** (solo se ofrece cuando no hay nada grave): Centinela deja de avisarte por lo que diga el texto de sus correos y sigue revisando sus enlaces y adjuntos. La lista se guarda en tu navegador, admite 500 direcciones y se vacía desde el panel.

### Revisar un archivo

Dentro del correo, Centinela solo ve el **nombre** de los adjuntos. Para mirar uno por dentro, descárgalo **sin abrirlo** y suéltalo en la página **Revisar un archivo**. La comprobación inicial funciona en memoria, dentro de la pestaña. No sube ni ejecuta el archivo.

El centinela espera sobre la mesa de luz y va diciendo lo que pasa. La página dice qué es el archivo en realidad (por sus primeros bytes, no por su nombre) y qué lleva dentro:

- **Programas disfrazados** de documento, accesos directos (`.lnk`, `.url`), scripts e imágenes de disco.
- **Comprimidos ZIP**: lista lo que hay dentro y avisa de programas, extensiones dobles, rutas que se salen de la carpeta, contraseñas y «bombas» de descompresión.
- **Word, Excel y PowerPoint**: macros (también las ocultas y las antiguas de Excel 4), plantillas remotas, enlaces DDE y objetos incrustados.
- **PDF**: scripts, acciones que lanzan programas, archivos incrustados y formularios que envían datos.
- **Páginas web adjuntas (HTML, SVG)**: formularios que piden la contraseña, redirecciones, código ofuscado y descargas fabricadas dentro de la página.

También calcula la huella SHA-256 del archivo, por si tú decides buscarla en un antivirus en línea sin subir el archivo. Si no tienes un archivo a mano, la página trae tres de mentira para probar; se fabrican en la pestaña y son inofensivos.

### Antivirus local

Centinela compara cada archivo completo de hasta 64 MiB con **6 162 firmas SHA-256 de muestras identificadas por ESET**. También revisa el primer nivel de los ZIP compatibles, con límites de tamaño y cantidad. Si una parte queda pendiente, la ficha lo indica. Una coincidencia se marca como peligrosa. La prueba inofensiva EICAR se distingue de una detección de malware. Una huella desconocida no garantiza que un archivo sea seguro.

Para una segunda revisión en macOS o Linux, puedes [configurar el conector de ClamAV](antivirus/LEEME.md). El botón **Analizar con ClamAV** es opcional. Solo al pulsarlo se pasan los bytes de ese archivo al motor local. ClamAV puede crear archivos temporales. El antivirus no vigila todas las descargas ni borra archivos. La actualización de la base de ClamAV se realiza por separado con FreshClam.

### Práctica: Ronda de guardia

Nueve correos inventados, unos buenos y otros no. Decides a cuáles les das el alto y, después de cada respuesta, el centinela lo celebra o lo lamenta y Centinela te enseña el aviso real que habría puesto y en qué se fijó. Al terminar sale un parte de guardia con lo que frenaste, lo que se coló y los correos que conviene repasar. Ningún enlace de la práctica se abre.

### Lo que no hace, a propósito

- No envía nada fuera de tu equipo y no guarda tus correos. Lo único que guarda son tus preferencias y la lista de remitentes de confianza.
- No abre ni descarga los adjuntos del correo: para eso está **Revisar un archivo**, con el archivo que tú elijas.
- No ve las cabeceras técnicas del correo (SPF, DKIM, DMARC). Gmail y Outlook ya las comprueban y avisan ellos mismos.
- No frena lo que abras desde el menú del botón derecho («Abrir enlace en una pestaña nueva»), solo los clics.

Ningún detector es perfecto: ante la duda, no hagas clic y entra al sitio escribiendo tú la dirección.

### Para quien quiera tocar el detector

Los datos (marcas con sus dominios, listas y reglas de texto) están en [`herramientas/datos-correo.json`](herramientas/datos-correo.json). Si los cambias, ejecuta `node herramientas/datos-correo.js` para regenerar `extension/correo/datos.js`. Los textos de los avisos, en los dos idiomas, están en [`extension/textos.js`](extension/textos.js).

## Pruebas

Desde el repositorio de código, con Node.js 24 y Python 3.9 o posterior, ejecuta los siguientes comandos.

~~~sh
node --test pruebas/*.test.js
python3 -m unittest discover -s pruebas -p 'test_*.py' -v
CENTINELA_CORPUS=../datos-correo node --test pruebas/evaluar-correo.test.js
~~~

Las dos primeras suites comprueban los detectores, la interfaz bilingüe, los filtros de privacidad y el conector. Una prueba de integración usa clamscan si está disponible y una base de prueba temporal. La tercera requiere los CSV verificados que se describen en [la evaluación histórica](PRUEBAS-CORREO.md). No se incluyen mensajes ni archivos de malware en la distribución.

Con Playwright y Chromium instalados fuera del repositorio también se pueden ejecutar las pruebas de interfaz. La variable CENTINELA_CHROMIUM permite indicar la ruta del ejecutable.

~~~sh
node pruebas/e2e/navegador.js
node pruebas/e2e/correo-local.js
node pruebas/e2e/antivirus.js
~~~

La primera prueba carga la extensión en un perfil temporal. Las dos siguientes admiten Chrome Headless Shell y simulan las API específicas de extensiones. Usan páginas locales sin conexiones a buzones. El informe de auditoría distingue las verificaciones ejecutadas en cada versión.

## Actualizar las listas

Las listas no se actualizan solas, a propósito. Para renovarlas:

1. Descarga los archivos nuevos de EasyList y EasyPrivacy en la carpeta `listas/`.
2. Revísalos (ver `AUDITORIA.md`, sección "Cómo repetir la auditoría").
3. Ejecuta `./construir.sh` (necesita Python 3) y pulsa **Recargar** en `chrome://extensions`.

## Estructura

```
extension/            ← esto es lo que se carga en el navegador
  manifest.json       permisos y política de seguridad
  fondo.js            configura el contador y los módulos opcionales
  comun.js            lógica de activar, pausar y pedir permisos
  panel.html/js/css   ventana del icono
  tema.css, tema.js   colores, idioma y ajustes de las páginas de la extensión
  textos.js           todos los textos, en español y en inglés
  dibujos.js          el farol y el centinela (la mascota), dibujados con código
  fuentes/            tipografías de las páginas, con su licencia
  imagenes/           la filigrana del fondo, la fibra del papel y la tinta de los sellos
  _locales/           descripción de la extensión en los dos idiomas
  reglas/*.json       reglas de bloqueo generadas
  cosmetico.css       selectores genéricos de ocultación
  youtube/            módulo opcional de YouTube (script + CSS)
  correo/             módulo opcional Correo seguro
    datos.js          datos del detector (generado)
    motor.js          el detector: enlaces, remitente, adjuntos y texto
    correo.js         lee el correo abierto y pone el aviso
    archivo.js        mira un archivo por dentro
    antivirus.js      cotejo local y comunicación opcional con ClamAV
    firmas.js         huellas generadas a partir de los indicadores de ESET
    analizar.html/js  página «Revisar un archivo»
    demo.html/js      página de práctica «Ronda de guardia»
    demo-datos.js     los nueve correos de la práctica
antivirus/            conector opcional de ClamAV e instrucciones
listas/               listas originales auditadas + SHA256SUMS
herramientas/convertir.py     conversor de listas a reglas
herramientas/datos-correo.*   datos del detector de correo y su generador
herramientas/iconos.js        dibuja los iconos de la extensión
pruebas/              pruebas (ver «Pruebas»)
construir.sh          regenera las reglas
AUDITORIA.md          informe de auditoría
```

## Licencia

El código de Centinela (la extensión, el conversor y los scripts) es MIT: puedes usarlo, copiarlo, modificarlo y redistribuirlo, también con fines comerciales, siempre que conserves el aviso de copyright. Se ofrece sin garantía. El texto completo está en [LICENSE](LICENSE). La licencia MIT no cubre las listas, las reglas que salen de ellas ni las tipografías. Las firmas de ESET también tienen su propia licencia.

## Licencias de las listas y las tipografías

EasyList y EasyPrivacy son obra de los autores de EasyList (https://easylist.to) y se distribuyen bajo doble licencia GPLv3 o Creative Commons BY-SA 3.0. Las copias en `listas/` y las reglas derivadas en `extension/reglas/` y `extension/cosmetico.css` mantienen esa licencia.

Las tipografías de `extension/fuentes/` (Atkinson Hyperlegible Next y Atkinson Hyperlegible Mono, de sus respectivos autores, y Big Shoulders Stencil, de The Big Shoulders Project Authors) se distribuyen bajo la SIL Open Font License 1.1. Van sin modificar y con el texto de su licencia al lado.

Los indicadores de [ESET](https://github.com/eset/malware-ioc) se incluyen bajo la [licencia BSD de dos cláusulas](extension/correo/ESET-LICENSE.txt). ClamAV se instala aparte.

## Publicar una nueva versión

1. Cambia `"version"` en `extension/manifest.json` (por ejemplo `1.1.0`) y súbelo a `main`.
2. En GitHub, ve a **Actions → Release → Run workflow** (o sube la etiqueta `v1.1.0` con git).
3. GitHub Actions comprueba que la versión coincide y que no hay llamadas de red, pasa las pruebas, empaqueta la extensión, su documentación y el conector opcional y publica la release con el zip y su huella SHA-256.
