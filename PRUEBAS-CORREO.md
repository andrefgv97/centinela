# Cómo medir la detección con correo histórico

Esta evaluación usa dos colecciones públicas de mensajes etiquetados para comprobar el motor de **Correo seguro**. Permite comparar versiones, contar fraudes que quedan por debajo del umbral y medir cuántos correos legítimos se marcan por error. Se hace localmente, sin acceder a un buzón. Las pruebas del navegador con Gmail y Outlook simulados cubren otra parte del sistema.

## Repetir la medición

1. Descarga `Nazario_5.csv` y `Nigerian_5.csv` de [Phishing Email Curated Datasets, versión 1](https://doi.org/10.5281/zenodo.8339691). También hay una [copia en Hugging Face](https://huggingface.co/datasets/kudzaiprichard/aura-phishing-email-corpus/tree/main). Guarda los dos archivos sin modificarlos, fuera del repositorio, por ejemplo en `../datos-correo/`. Contienen direcciones y texto potencialmente engañoso. Evita abrirlos en una hoja de cálculo o seguir enlaces.
2. Desde la raíz del proyecto, con Node.js (medición realizada con 24.24.0), ejecuta estos comandos. No hacen falta paquetes adicionales.

```sh
# Métricas por archivo y para el conjunto sin duplicados
node herramientas/evaluar-correo.js ../datos-correo

# Prueba de regresión sobre los CSV y pruebas del propio evaluador
CENTINELA_CORPUS=../datos-correo node --test pruebas/evaluar-correo.test.js
```

La suite habitual ejecuta las pruebas del evaluador con datos inventados. La comparación con ambos CSV solo se ejecuta cuando se indica el directorio. El evaluador no descarga datos, no representa HTML, no visita enlaces y no imprime mensajes, direcciones ni huellas individuales. Una huella de archivo distinta, una etiqueta desconocida, una contradicción entre copias o un error interno del motor interrumpen el cálculo.

| Archivo | SHA-256 verificada antes del análisis |
| --- | --- |
| `Nazario_5.csv` | `afef69828165619ced6661ca14a95444a1db82c7b25ae9c2619bbbb108844a44` |
| `Nigerian_5.csv` | `3171eeb9bf560059e7f88458efde65c056fc939b842a5edc158f2d7bb887c8b7` |

Para repetir la medición de referencia con un clon que incluya la etiqueta `v1.3.0`, se puede utilizar el mismo evaluador en una carpeta temporal con los dos archivos originales del motor.

```sh
base=$(mktemp -d)
mkdir -p "$base/herramientas" "$base/extension/correo"
cp herramientas/evaluar-correo.js "$base/herramientas/"
git show v1.3.0:extension/correo/datos.js > "$base/extension/correo/datos.js"
git show v1.3.0:extension/correo/motor.js > "$base/extension/correo/motor.js"
node "$base/herramientas/evaluar-correo.js" ../datos-correo
```

## Qué se mide

- La etiqueta 1 identifica los fraudes y la 0 los legítimos. El motor recibe únicamente el remitente, el asunto, los primeros 60.000 caracteres del cuerpo y hasta 300 URL HTTP(S) visibles en ese texto. Se usa la misma extracción en ambas clases. Se ignora la columna `urls`, que alterna indicadores binarios y listas según la procedencia.
- Se cuentan como detecciones **Sospechoso** y **Peligroso**. **Precaución** queda por debajo de ese umbral aunque el usuario recibe un aviso. Los recuentos de los cuatro niveles se conservan en la salida JSON.
- Se analizaron las 9.396 filas. Las 1.239 repeticiones exactas de remitente, asunto y cuerpo se cuentan una vez en la unión. Quedan 8.157 mensajes distintos con este criterio. Pueden existir variantes muy parecidas de una misma campaña.
- VP son fraudes detectados, FN son fraudes por debajo del umbral, FP son legítimos marcados y VN son legítimos por debajo del umbral. La sensibilidad es VP/(VP+FN). La tasa de falsos positivos es FP/(FP+VN). La precisión es VP/(VP+FP) y depende de la proporción de fraudes de la muestra.

## Resultados

| Versión y conjunto | VP | FN | FP | VN | Sensibilidad | Falsos positivos |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1.3.0 · Nazario | 636 | 929 | 26 | 1.474 | 40,64 % | 1,73 % |
| 1.4.0 · Nazario | 645 | 920 | 26 | 1.474 | 41,21 % | 1,73 % |
| 1.3.0 · Nigerian | 2.505 | 827 | 40 | 2.959 | 75,18 % | 1,33 % |
| 1.4.0 · Nigerian | 2.508 | 824 | 40 | 2.959 | 75,27 % | 1,33 % |
| 1.3.0 · Unión | 3.141 | 1.756 | 46 | 3.214 | 64,14 % | 1,41 % |
| 1.4.0 · Unión | 3.153 | 1.744 | 46 | 3.214 | 64,39 % | 1,41 % |

Con el mismo umbral, la versión 1.4.0 detectó 12 fraudes más en total y mantuvo el número de falsas alarmas. De los 1.744 fraudes por debajo del umbral, 704 recibieron **Precaución** y 1.040 quedaron **Sin alertas**. Entre los 3.260 legítimos hubo 91 avisos de **Precaución** además de los 46 falsos positivos. El evaluador se utilizó durante el desarrollo y permitió detectar una regresión de las reglas de herencias. La prueba opcional falla si disminuyen los VP o aumentan los FP frente a 1.4.0 en cualquier conjunto.

La distribución por gravedad también cambió. De los fraudes, 639 recibieron **Peligroso** en la 1.3.0 y 548 en la 1.4.0. El motor dejó de interpretar las letras «eth» dentro de palabras corrientes como una referencia a criptomonedas. Al comparar mensaje a mensaje, 96 fraudes pasaron de Peligroso a Sospechoso y dos bajaron del umbral conjunto. Otros 14 lo superaron por primera vez. Entre los legítimos hubo tres Peligroso en lugar de cinco.

La muestra está preprocesada y los resultados dependen mucho del tipo de fraude. Solo 192 de los 1.565 fraudes de Nazario conservaron alguna URL HTTP(S) que el evaluador pudo extraer del cuerpo. En Nigerian fueron 1.099 de 3.332. Se han perdido destinos originales de enlaces, imágenes, formularios y archivos adjuntos. Tampoco se dispone del historial de conversación ni de la lista de confianza.

Las cifras sirven para seguir cambios en estas dos colecciones históricas. No estiman el rendimiento en un buzón actual ni la eficacia del antivirus de archivos.

## Procedencia

Se usaron copias de Hugging Face con las sumas MD5 del registro original de A. I. Champa en [Zenodo](https://zenodo.org/records/8339691). No se redistribuyen los CSV. A. I. Champa, M. F. Rabbi y M. F. Zibran describen su investigación en los siguientes trabajos.

- *Why Phishing Emails Escape Detection: A Closer Look at the Failure Points*. IEEE ISDFS, 2024, pp. 1–6.
- *Curated Datasets and Feature Analysis for Phishing Email Detection with Machine Learning*. IEEE ICMI, 2024, pp. 1–7.
