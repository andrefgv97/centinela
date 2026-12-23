# ClamAV 1.4.7 LTS en Centinela para Mac

Edición privada de desarrollo para macOS 14.8 o posterior. Los componentes incluyen las arquitecturas Apple Silicon e Intel de 64 bits. Esta adaptación del 22 de diciembre de 2026 es obra de Centinela. Cisco Talos firma los archivos de origen. Las copias adaptadas tienen identidades locales de desarrollo de Centinela y carecen de firma Developer ID y notarización. macOS puede impedir que se abran. El proceso de preparación no cambia los ajustes de seguridad del equipo.

## Qué incluye

- `bin/clamscan` y `bin/freshclam` con `lib/libclamav.12.dylib`, `lib/libfreshclam.3.dylib` y `lib/libclammspack.0.dylib`. Conserva juntos los directorios `bin` y `lib`.
- Centinela usa el analizador y el actualizador de firmas como procesos locales separados. Los archivos seleccionados se analizan localmente. FreshClam utiliza la red para obtener las bases oficiales. Las actualizaciones de firmas no renuevan los binarios del motor.
- Se excluyen el servicio clamd, los módulos opcionales UnRAR y las herramientas de desarrollo. No cuentes con el análisis interno de archivos RAR. La ausencia de alertas no garantiza que un archivo sea inocuo.

## Origen y modificaciones

Los dos archivos proceden de la [versión oficial 1.4.7](https://github.com/Cisco-Talos/clamav/releases/tag/clamav-1.4.7). Se comprobaron los SHA-256 publicados con el lanzamiento y las dos firmas GPG separadas usando la [clave de Cisco Talos](https://raw.githubusercontent.com/Cisco-Talos/clamav-documentation/main/src/manual/cisco-talos.gpg) indicada en sus [instrucciones](https://docs.clamav.net/manual/Installing.html#verifying-clamavnet-downloads-with-gpg). Huella de clave `5BAD CA26 65EF 59DC F8A2 3D8B 707F 0DB4 8083 6771`.

| Archivo | SHA-256 |
| --- | --- |
| [Paquete original de macOS](https://github.com/Cisco-Talos/clamav/releases/download/clamav-1.4.7/clamav-1.4.7.macos.universal.pkg) | `283368d9c4c3a44308caf3ed1924cc88612d5a0513301f1b0a199379c96613e1` |
| [Fuentes de ClamAV](https://github.com/Cisco-Talos/clamav/releases/download/clamav-1.4.7/clamav-1.4.7.tar.gz) | `3f93bf28b193677d09427a19602bf07af30629edbce93fd7f92b92a64e75c027` |

Se extrajeron cinco archivos sin ejecutar el instalador. Cada biblioteca se distribuye con el nombre que usan las referencias `@rpath`. Se ajustó la ruta de bibliotecas de las dos arquitecturas de cada archivo, además del directorio de búsqueda de módulos de libclamav, de `/usr/local/clamav/lib` a `@loader_path/../lib`. El integrador debe pasar una configuración privada a FreshClam con `--config-file` y un directorio absoluto con `--datadir`. Tanto el análisis como la consulta de versión deben pasar el mismo directorio con `--database`. El lanzamiento de los procesos debe usar un entorno controlado sin rutas externas de carga de bibliotecas.

Los componentes modificados se firman de nuevo en modo ad hoc de desarrollo con identificadores `com.centinela.motor.*` y comprobación estricta de las páginas de código. Ningún componente usa credenciales del editor original. Para la distribución pública se requiere preparar y comprobar la firma de distribución y la notarización por separado.

## Reproducción de la adaptación

Las herramientas de esta sección se usan exclusivamente al reconstruir el paquete. Se requieren Python 3.9 o superior y [rcodesign 0.29.0](https://github.com/indygreg/apple-platform-rs/releases/tag/apple-codesign%2F0.29.0). Para Linux x86_64, se verificó que el archivo `apple-codesign-0.29.0-x86_64-unknown-linux-musl.tar.gz` coincide con la huella publicada `dbe85cedd8ee4217b64e9a0e4c2aef92ab8bcaaa41f20bde99781ff02e600002`.

En una carpeta de trabajo nueva con el paquete original verificado, los dos scripts y el manifiesto de hashes, ejecuta lo siguiente con rcodesign en la ruta de programas.

```sh
python3 preparar_motor.py clamav-1.4.7.macos.universal.pkg motor
python3 verificar_firma.py motor/bin/* motor/lib/*
shasum -a 256 -c MOTOR-SHA256SUMS
```

El script de preparación comprueba la huella SHA-256 del paquete antes de leerlo. Dos construcciones independientes del motor privado produjeron los mismos cinco archivos, byte por byte. Se verificaron las referencias dinámicas y las 13 929 páginas de código de las diez imágenes Mach-O. El verificador propio comprueba el directorio de código de la firma ad hoc y recursos internos. No certifica una identidad, la aceptación por macOS ni el funcionamiento de los binarios. El manifiesto se refiere al motor inmediatamente después de este proceso. Una firma posterior del paquete completo puede cambiar sus huellas.

## Licencias

ClamAV se distribuye bajo GNU GPL versión 2, incluida su excepción de enlace con OpenSSL en los términos originales. Consulta `COPYING.txt`, `README.md` y el directorio `COPYING` de las licencias de ClamAV. Entre los titulares están Cisco Systems, Inc. y sus filiales, Sourcefire, Inc., Tomasz Kojm y los demás autores acreditados en las fuentes. Se conservan las licencias y los avisos originales de los componentes de terceros. Los scripts de adaptación y verificación se ofrecen bajo GPL-2.0-only. El software se ofrece sin garantía.

El archivo de fuentes oficial contiene los casos de prueba del proyecto de ClamAV. No es necesario extraerlo ni ejecutar sus ejemplos para usar Centinela. El código de UnRAR en las fuentes tiene su propia licencia. No se puede usar para desarrollar un compresor compatible con RAR o WinRAR.
