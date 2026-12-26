# Licencias de las listas de filtros

Centinela no escribe las listas: las hacen y mantienen estas comunidades. En `listas/` están tal como las publican; su revisión exacta y su huella SHA-256 están en `listas/FUENTES.json`.

| Lista | Quién la hace | Licencia |
| --- | --- | --- |
| EasyList, EasyPrivacy y EasyList Cookie List | Los autores de EasyList, [easylist.to](https://easylist.to) · [código](https://github.com/easylist/easylist) | GPLv3 o CC BY-SA 3.0, a elegir |
| EasyList Spanish | Los autores de EasyList Spanish · [código](https://github.com/easylist/easylistspanish) | GPLv3 o CC BY-SA 3.0, a elegir |
| AdGuard Spanish/Portuguese | Adguard Software Ltd y colaboradores · [código](https://github.com/AdguardTeam/AdguardFilters) | GPLv3 |
| uBlock filters – Badware risks | Raymond Hill y los colaboradores de uBlock Origin · [código](https://github.com/uBlockOrigin/uAssets) | GPLv3 |

Lo que sale de ellas también es GPLv3. Son datos, no programas, y los fabrica `herramientas/convertir.py` a partir de esas listas:

- `extension/reglas/`: `anuncios.json`, `rastreadores.json`, `regionales.json`, `emergentes.json`, `peligrosos.json` y `cookies.json`.
- `extension/ocultar/`: `genericos.css`, `sensibles.css`, `sitios.js`, `cookies-genericos.css`, `cookies-sensibles.css`, `cookies-sitios.js` y `excepciones.js`.

El texto completo de la licencia está al lado, en `GPL-3.0.txt`. Las listas originales y el convertidor van en el ZIP de fuentes que acompaña a cada versión y en el repositorio, [github.com/andrefgv97/centinela](https://github.com/andrefgv97/centinela).

El resto del código de Centinela es MIT. `reglas/youtube.json` y `reglas/enlaces.json` están escritas a mano para Centinela y también son MIT.
