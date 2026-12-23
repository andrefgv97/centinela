# Origen y comprobaciones del motor para Linux

El motor incluido procede de la [publicación oficial de Cisco Talos para ClamAV 1.4.7 LTS](https://github.com/Cisco-Talos/clamav/releases/tag/clamav-1.4.7). El archivo `origen-linux.json` registra las huellas SHA-256 del paquete, la fuente y los cinco componentes que se extraen sin modificar sus bytes. Se empaquetan dos ejecutables y tres bibliotecas con el nombre de carga de cada biblioteca. La distribución está dirigida a Linux x86_64 con glibc 2.34 o posterior y libgcc_s.so.1. No se incluye el módulo opcional UnRAR. La inspección interna de RAR no está garantizada.

La verificación de preparación comparó las huellas del paquete y la fuente con las de GitHub y comprobó ambas firmas GPG con la [clave pública del proyecto](https://raw.githubusercontent.com/Cisco-Talos/clamav-documentation/main/src/manual/cisco-talos.gpg), huella `5BAD CA26 65EF 59DC F8A2 3D8B 707F 0DB4 8083 6771`. ClamAV se distribuye bajo GPLv2, con las licencias de sus componentes. Se proporcionan los textos de la distribución original y la fuente `clamav-1.4.7.tar.gz`. La base de firmas se obtiene con FreshClam y se conserva en la cuenta de cada usuario.

## Reproducción para desarrolladores

Estos comandos sirven para verificar de forma independiente el motor empaquetado. La primera línea requiere internet, Python 3 y dpkg-deb. Si ya tienes ambos archivos de origen, colócalos en el directorio actual y omite la opción de descarga.

```sh
python3 preparar_linux.py verificacion --descargar
python3 prueba_linux.py verificacion/motor
python3 prueba_oficial.py verificacion/motor "/ruta/a/la/base/de/firmas"
```

La segunda línea comprueba las huellas de los archivos incluidos, las versiones del motor y del actualizador y los resultados de archivos inocuos y EICAR con una firma de laboratorio temporal. También verifica que el modo oficial no admita esa firma. La tercera requiere que FreshClam ya haya descargado las tres bases oficiales. Esta prueba usa las bases en modo de lectura, analiza por entrada estándar los dos archivos anteriores y sus versiones ZIP y comprueba el resultado de cada proceso. La muestra EICAR se construye en memoria y no se ejecuta. Ninguna de las dos pruebas descarga datos.

En Debian 13 x86_64 se ensayaron el 22 de diciembre de 2026 las bases oficiales daily 28219, main 63 y bytecode 339. El motor informó 3 628 217 firmas. Los controles inocuos quedaron sin coincidencias. Los dos ejemplos EICAR se reconocieron como `Eicar-Test-Signature`. Esta comprobación valida la integración con el motor en Linux y no mide el porcentaje de amenazas reales que detectará.
