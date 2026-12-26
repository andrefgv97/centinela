# Cambios de cada versión

El apartado de cada versión es también la nota que acompaña a su descarga.

## 1.6.0

Bloquea más, molesta menos y se deja ajustar. Sigue sin telemetría y sin conectarse a ninguna parte.

### Nuevo

- **Seis listas en lugar de dos**, del 26 de diciembre de 2026: a EasyList y EasyPrivacy se suman EasyList Spanish, AdGuard español y portugués, las páginas peligrosas de uBlock Origin y los avisos de cookies de EasyList. Van dentro de la extensión y pasaron por la misma [auditoría](https://github.com/andrefgv97/centinela/blob/main/AUDITORIA.md).
- **Ventanas emergentes y páginas trampa.** Centinela ya no deja que se abran las que solo traen publicidad, ni las páginas conocidas por estafas o programas dañinos.
- **Ocultar anuncios** conoce ahora más de 11 000 webs una por una, además de los huecos de siempre.
- **Ocultar avisos de cookies** quita de la vista los que tapan la página. Nunca acepta nada en tu nombre.
- **Enlaces sin rastreo** quita `utm_source`, `fbclid`, `gclid` y parecidos de las direcciones que abres.
- **Ocultar algo de esta página**: señalas lo que sobra, el centinela lo alumbra y no vuelve a salir. También quita los avisos que tapan la página y no te dejan bajar.
- **Puesto de mando**, una página para ver y cambiar todo: qué se bloquea, sitios en pausa, lo que ocultaste, la edad de las listas y una copia de tus ajustes para otro equipo.
- La ventana del icono dice **cuántas cosas bloqueó en la página** que estás viendo.
- **YouTube reforzado**: Shorts, la espera antes del video y los anuncios que se cuelan.
- Un paquete **para cualquier sistema, también Windows**, además de los de Mac y Linux con antivirus. El de Mac se probó en dos equipos de verdad, con Apple Silicon y con Intel.
- **Puedes comprobar la descarga**: el ZIP de la extensión sale idéntico, con la misma huella, si lo construyes tú a partir del código.

### Corregido

- Al aceptar el permiso de Chrome, YouTube y Correo seguro podían quedarse apagados y había que encenderlos dos veces.
- El instalador con antivirus se negaba a pasar de una versión a otra.
- Al apagar un módulo, Centinela devuelve los permisos que ya no usa nada, sin tocar los que siguen haciendo falta.
- Si cambiabas varias opciones deprisa, o mientras el navegador arrancaba, alguna podía quedarse como estaba antes. Ahora queda siempre lo último que elegiste.
- En un sitio en pausa, con el equipo muy cargado, a veces se seguía bloqueando algo de la página.
- La pista que enseña adónde lleva un enlace dudoso desaparecía a veces al volver a leer el correo.

## 1.5.0

- ClamAV y FreshClam integrados en las ediciones para Mac y Linux, con un instalador que no pide permisos de administrador.

## 1.4.0

- Pruebas de detección con 8 157 mensajes históricos.
- El revisor compara los archivos con 6 162 huellas de amenazas conocidas y mira el primer nivel de los ZIP.
- Conector opcional para un ClamAV instalado aparte.

## 1.3.0

- Correo seguro: aviso en Gmail y Outlook web, revisor de archivos y práctica.
- Apariencia nueva, con el centinela de latón.

## 1.1.0

- Bloqueo de los anuncios de YouTube.

## 1.0.0

- Bloqueo de anuncios y rastreadores con EasyList y EasyPrivacy.
