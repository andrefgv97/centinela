# Centinela · avisos de distribución

Los paquetes para Mac y Linux llevan ClamAV 1.4.7 LTS y FreshClam. El paquete **Extension** no los lleva. La extensión y el conector son componentes independientes que invocan los programas mediante procesos separados. El ZIP **Fuentes** de la misma versión acompaña a las descargas y contiene el proyecto completo, el código fuente oficial de ClamAV en su archivo original, sus licencias, los scripts que preparan los motores y las pruebas. No es necesario extraer esas fuentes para usar la aplicación.

- El código propio de Centinela conserva su licencia MIT. Las fuentes tipográficas y los indicadores de ESET tienen sus avisos junto a los datos de la extensión. Las listas de filtros y las reglas que salen de ellas son de sus comunidades y se distribuyen bajo GPLv3: el detalle está en `listas/licencias/LEEME.md`, que en los paquetes es Licencias/Listas.md. La licencia de Go acompaña al ejecutable del conector.
- ClamAV y FreshClam se redistribuyen bajo GNU GPL versión 2 con las condiciones y excepciones del proyecto. Se incluyen los avisos de Cisco Systems, Inc. y sus filiales, Sourcefire, Inc., Tomasz Kojm y los demás autores en las licencias originales. El software se proporciona sin garantía.
- Procedencia del motor y de la [fuente correspondiente](https://github.com/Cisco-Talos/clamav/releases/download/clamav-1.4.7/clamav-1.4.7.tar.gz) en la [versión oficial](https://github.com/Cisco-Talos/clamav/releases/tag/clamav-1.4.7). SHA-256 de la fuente `3f93bf28b193677d09427a19602bf07af30629edbce93fd7f92b92a64e75c027`.
- La adaptación para macOS del 22 de diciembre de 2026 ajusta las rutas de bibliotecas al directorio privado y firma los cinco componentes adaptados en modo ad hoc bajo identificadores de Centinela. No representa una firma de Cisco ni una aprobación de Apple. Los scripts de adaptación y verificación de Mac se distribuyen bajo GPL-2.0-only. La edición Linux conserva los cinco archivos binarios sin cambios, con los nombres requeridos por el cargador.
- Los componentes ejecutables no incluyen UnRAR. El archivo original de fuentes de ClamAV conserva su código y licencia con las restricciones para compresores RAR. Contiene ejemplos de prueba del proyecto y no es necesario abrirlos ni ejecutarlos para instalar Centinela.
- Las bases oficiales se obtienen directamente con FreshClam y no se redistribuyen en los ZIP.

## Reconstrucción desde el paquete de fuentes

En Linux x86_64, con Go 1.26 o posterior, Python 3.11 o posterior, dpkg-deb y conexión a Internet, abre la carpeta Centinela del ZIP de fuentes. Usa una cuenta corriente: el instalador, que se prueba al construirlo, se niega a funcionar como root. El comando descarga las dependencias de construcción si faltan y contrasta sus huellas antes de usarlas.

```sh
sh herramientas/empaquetar.sh ../distribucion --descargar
```

El paquete **Extension** no necesita nada de eso. Sale solo de este repositorio, en cualquier sistema con Python:

```sh
python3 integrado/distribuir.py ../distribucion --solo-extension
```

Los archivos de los ZIP llevan todos la fecha de las listas: con la misma versión de Python se obtiene la misma huella SHA-256 que en la descarga publicada.

Para una reconstrucción sin conexión define CENTINELA_CACHE como la ruta absoluta de una carpeta con los tres archivos de ClamAV 1.4.7 (fuente, .deb x86_64 y .pkg universal) y el archivo de apple-codesign 0.29.0 para Linux x86_64 musl. Omite --descargar. Los nombres y las huellas fijados se encuentran en integrado/distribuir.py e integrado/proveedores. El archivo de fuentes del proveedor incluye sus instrucciones de compilación. Los scripts documentan las transformaciones concretas aplicadas a los binarios del proveedor. Consulta integrado/proveedores/mac/MOTOR-MAC.md y el documento de Linux del mismo directorio de proveedores.
