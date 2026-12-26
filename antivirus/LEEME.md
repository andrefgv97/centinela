# Antivirus local de Centinela

## La revisión incluida

Abre **Correo seguro → Revisar un archivo** y selecciona un adjunto descargado sin abrirlo. La primera revisión funciona sin instalar nada más. La pestaña compara la huella SHA-256 del archivo con 6 162 huellas publicadas en las investigaciones de [ESET](https://github.com/eset/malware-ioc/tree/b32ec0c4fba9c45421d72749fe09ae8b703d318f). También comprueba la estructura, las extensiones y los enlaces. **Sin alertas** significa que estas comprobaciones no encontraron indicios. Una variante distinta puede tener otra huella.

- El límite por archivo es de 64 MiB. Por encima de ese límite solo se revisan el nombre y el primer MiB.
- En ZIP y formatos basados en ZIP se coteja el primer nivel, hasta 64 entradas, 8 MiB por entrada y 16 MiB descomprimidos en total. Los métodos admitidos son almacenamiento y Deflate. El informe avisa si hay entradas que no se pudieron revisar. Un ZIP dentro de otro se compara como archivo, sin abrir su segundo nivel.
- Las firmas incluidas corresponden al 15 de diciembre de 2026. Se renuevan al actualizar la extensión. El catálogo procede de los ficheros de muestras de investigaciones públicas de ESET y cubre una selección de amenazas. La licencia BSD de dos cláusulas se conserva en la extensión.
- En Gmail y Outlook se analizan los mensajes visibles y los nombres de los adjuntos. El contenido de cada archivo se analiza únicamente cuando lo eliges. Centinela no vigila el disco ni descarga, abre, ejecuta, elimina o pone archivos en cuarentena.

## ClamAV integrado

El ZIP para Mac o Linux incluye ClamAV 1.4.7 LTS, FreshClam y el componente local. Los navegadores Chromium requieren registrar el componente por usuario. Centinela prepara los tres en una sola activación. Solo instala en tu perfil y no reemplaza una instalación global existente. No requiere Python, Homebrew ni sudo. Elige Chrome, Microsoft Edge, Brave o Chromium instalado de forma nativa. Otros navegadores, perfiles empresariales y versiones aisladas como Snap o Flatpak pueden impedir el acceso.

Para Windows no hay paquete con ClamAV. Ahí el revisor funciona con la revisión incluida, la del apartado anterior.

### Primera vez

1. Descomprime el ZIP completo. En **macOS 14.8 o posterior** abre **Iniciar Centinela**, elige tu navegador y pulsa **Activar**. En **Linux x86_64** con glibc 2.34 o posterior y libgcc_s.so.1 ejecuta `"./Iniciar Centinela" chrome` desde la carpeta extraída. Puedes sustituir chrome por edge, brave o chromium.
2. Si ya tenías la 1.5.0 o una posterior, la nueva ocupa su sitio y conserva tus ajustes, permisos y firmas. Para el navegador, la 1.4.0 y las anteriores son otra extensión: quítalas de la lista para no tener dos.
3. Abre la página de extensiones del navegador, por ejemplo `chrome://extensions`, `edge://extensions` o `brave://extensions`. Activa el modo de desarrollador, pulsa **Cargar descomprimida** y selecciona la carpeta **extension** señalada por el instalador. En Mac se abre Finder. El navegador necesita que esa carpeta permanezca en su sitio.
4. En **Correo seguro → Revisar un archivo**, pulsa **Actualizar firmas** y concede el permiso de comunicación local si se solicita. FreshClam contacta con la infraestructura de ClamAV para descargar y comprobar las bases. El servidor recibe datos de conexión como la dirección IP. Nunca se le envía el archivo elegido. La primera descarga fue de unos 113 MB en las pruebas y puede variar. Mantén la pestaña abierta hasta ver **Firmas vigentes**.
5. Elige un archivo y pulsa **Analizar con ClamAV**. El primer cotejo de Centinela sigue funcionando aunque todavía no se hayan descargado las firmas de ClamAV.

### Si macOS no deja abrir la aplicación

El paquete de Mac lleva una firma de desarrollo, sin la notarización de Apple, así que macOS puede bloquearlo la primera vez. Si lo descargaste de la [página de versiones de Centinela](https://github.com/andrefgv97/centinela/releases), puedes permitir solo esta aplicación, sin tocar las protecciones del sistema:

1. Intenta abrir **Iniciar Centinela** y cierra el aviso.
2. Abre **Configuración del Sistema → Privacidad y seguridad** y baja hasta el final.
3. Junto al nombre de la aplicación, pulsa **Abrir igualmente** (en algunas versiones, **Abrir de todos modos**). Cuando vuelva a salir el aviso, pulsa **Abrir**.

Es el [camino que indica Apple](https://support.apple.com/es-lamr/102445). Si la descargaste de otro sitio, no lo hagas.

La 1.6.0 se probó en dos Mac, uno con Apple Silicon y macOS 26 y otro con Intel y macOS 15: la aplicación instala, el motor contesta desde la extensión, las firmas oficiales se descargan y ClamAV reconoce el archivo de prueba EICAR. No se probó el aviso que pone macOS a un programa recién descargado.

### Funcionamiento y límites

- **Ver estado** consulta el motor local, la versión de la base diaria y su fecha. **Actualizar firmas** es la única acción que inicia una descarga. Pulsa el botón con frecuencia, preferiblemente a diario. La actualización de firmas no sustituye a las nuevas versiones del motor.
- Las bases se conservan en la carpeta privada firmas. Al terminar la actualización se prueba el motor y se guardan las huellas de las tres bases. La revisión se bloquea si faltan, si cambia su huella o si la base diaria supera siete días o tiene más de una hora de adelanto. Un fallo de red puede dejar disponibles las bases anteriores si siguen intactas y vigentes. Ante un error de actualización, comprueba la conexión y el espacio disponible, espera y vuelve a consultar el estado.
- Cada análisis requiere una acción explícita. Se comprueba la huella del archivo completo y se envían al proceso local los bytes sin ruta ni nombre. ClamAV puede usar archivos temporales. No se abre un servicio de escucha ni se registran los contenidos. Hay un límite de 64 MiB por archivo, 128 MiB de análisis acumulado, 5 000 objetos y 16 niveles. El proceso de escaneo tiene un plazo de 75 segundos. El módulo UnRAR no está incluido. Un archivo cifrado o un formato no admitido puede impedir la inspección del contenido.
- El análisis se puede cancelar. Las detecciones de ClamAV se suman a las alertas estructurales y de firmas. Una revisión sin coincidencias no garantiza que un archivo sea inocuo. Si hay un aviso o dudas sobre el remitente, confirma el envío por otro canal antes de abrirlo.

### Desvincular o retirar

**Activación y permisos → Retirar permiso local** revoca la autorización de la extensión. Para retirar el registro vuelve a abrir Iniciar Centinela y elige tu navegador y **Desvincular**. En Linux ejecuta `"./Iniciar Centinela" chrome --quitar` con el navegador correspondiente. Repite el paso para cada navegador vinculado.

Para retirar todos los archivos, elimina también la extensión en los navegadores donde la cargaste. Cuando ya no uses esta edición en ninguno, puedes borrar la carpeta Integrado indicada abajo. Se eliminarán sus bases descargadas. No borres la carpeta de una instalación externa de ClamAV.

- Mac · `~/Library/Application Support/Centinela/Integrado`
- Linux · `${XDG_CONFIG_HOME:-$HOME/.config}/Centinela/Integrado`

El conector Python de la versión 1.4.0, si lo instalaste, queda separado. Conserva su propio método de retirada. Los archivos Python de esa versión se mantienen únicamente en las fuentes.
