# Antivirus local de Centinela 1.4.0

## La revisión incluida

Abre **Correo seguro → Revisar un archivo** y selecciona un adjunto descargado sin abrirlo. La primera revisión funciona sin instalar nada más. La pestaña compara la huella SHA-256 del archivo con 6 162 huellas publicadas en las investigaciones de [ESET](https://github.com/eset/malware-ioc/tree/b32ec0c4fba9c45421d72749fe09ae8b703d318f). También comprueba la estructura, las extensiones y los enlaces. **Sin alertas** significa que estas comprobaciones no encontraron indicios. Una variante distinta puede tener otra huella.

- El límite por archivo es de 64 MiB. Por encima de ese límite solo se revisan el nombre y el primer MiB.
- En ZIP y formatos basados en ZIP se coteja el primer nivel, hasta 64 entradas, 8 MiB por entrada y 16 MiB descomprimidos en total. Los métodos admitidos son almacenamiento y Deflate. El informe avisa si hay entradas que no se pudieron revisar. Un ZIP dentro de otro se compara como archivo, sin abrir su segundo nivel.
- Las firmas incluidas corresponden al 15 de diciembre de 2026. Se renuevan al actualizar la extensión. El catálogo procede de los ficheros de muestras de investigaciones públicas de ESET y cubre una selección de amenazas. La licencia BSD de dos cláusulas se conserva en la extensión.
- En Gmail y Outlook se analizan los mensajes visibles y los nombres de los adjuntos. El contenido de cada archivo se analiza únicamente cuando lo eliges. Centinela no vigila el disco ni descarga, abre, ejecuta, elimina o pone archivos en cuarentena.

## ClamAV opcional en macOS y Linux

Para añadir una segunda opinión con una base de firmas que puedes actualizar por separado, instala ClamAV y el conector. La instalación se hace una vez por navegador y usuario. El conector requiere Python 3.9 o posterior en una ruta estable. No instala programas ni modifica configuraciones de ClamAV.

### 1. Prepara ClamAV

En macOS con Homebrew, si aún no lo tienes, instala [ClamAV](https://formulae.brew.sh/formula/clamav). Para la primera configuración, crea el archivo de FreshClam a partir del ejemplo solo si falta. El comando conserva cualquier configuración existente.

~~~sh
brew install clamav
dir="$(brew --prefix)/etc/clamav"
if [ ! -e "$dir/freshclam.conf" ] && [ -s "$dir/freshclam.conf.sample" ]; then
  sed '/^Example$/d' "$dir/freshclam.conf.sample" > "$dir/freshclam.conf"
fi
freshclam
clamscan --version
~~~

En Linux instala los paquetes de ClamAV y FreshClam de tu distribución. Por ejemplo, en Debian o Ubuntu se llaman clamav y clamav-freshclam. Si ya funciona un servicio de actualizaciones, deja que termine y comprueba la versión. Puedes consultar las [instrucciones oficiales](https://docs.clamav.net/manual/Usage/SignatureManagement.html).

La instalación y la actualización de las firmas de ClamAV usan Internet. El análisis de tus archivos se hace localmente. Comprueba que la salida de clamscan --version incluya una versión y una fecha de firmas. El conector solicita actualizar si falta esa fecha, si tiene más de siete días o si está más de una hora en el futuro. Mantén actualizado también el motor.

### 2. Vincula tu navegador

Carga la carpeta **extension**. En **Revisar un archivo → Configurar ClamAV** copia el identificador de 32 letras que muestra tu instalación. Abre Terminal en la carpeta que contiene **extension** y **antivirus**. Sustituye ID_DE_CENTINELA por ese identificador.

~~~sh
python3 antivirus/instalar.py edge ID_DE_CENTINELA
~~~

Usa edge, chrome, chromium o brave según el navegador. Ejecuta el instalador desde tu cuenta, sin sudo. Se crea un registro de mensajería nativa que permite solo ese identificador y una copia privada del conector con la ruta de clamscan. Si cambias la ruta de la extensión y cambia el ID, retira el registro anterior antes de vincular el nuevo. Si actualizas Python o mueves clamscan, vuelve a ejecutar el instalador.

### 3. Analiza un archivo

Elige el archivo, pulsa **Analizar con ClamAV** y concede el permiso de comunicación con aplicaciones nativas. Cada análisis requiere un clic, incluso cuando el navegador conserva el permiso. Puedes cancelar o elegir otro archivo. El conector comprueba el tamaño y la huella y pasa solo los bytes al motor, sin nombre ni ruta. ClamAV puede usar archivos temporales en una carpeta privada durante el análisis.

**Si hay una detección**, no abras el archivo. Confirma el envío por otro canal. Si ves una revisión incompleta, comprueba la instalación, la vigencia de las firmas y los límites de tamaño o cifrado. Una detección EICAR se identifica como prueba. El resultado de ClamAV nunca rebaja otras alertas.

### Retirar el conector

Pulsa **Configurar ClamAV → Retirar permiso local**. Para quitar también el registro y la copia del conector, usa el mismo navegador e identificador.

~~~sh
python3 antivirus/instalar.py edge ID_DE_CENTINELA --quitar
~~~

ClamAV y su base permanecen instalados. En Windows y otros sistemas puedes usar el cotejo incluido y la revisión estructural. Este instalador es para macOS y Linux.
