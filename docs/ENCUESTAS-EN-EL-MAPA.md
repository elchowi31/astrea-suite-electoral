# Encuestas en el mapa de Ubicaciones

Complementa [ENCUESTAS-Y-KOBO.md](ENCUESTAS-Y-KOBO.md).

## Qué significa el número de cada marcador

Cada número cuenta registros de la selección actual. El **1** identifica un registro y el **2** indica dos registros con la misma latitud y longitud. La altura y el margen de precisión del GPS pueden ser diferentes. Una diferencia en cualquiera de las dos coordenadas da lugar a otro marcador. Dos capturas en la misma casa pueden dar lecturas distintas, y dos lecturas iguales por sí solas tampoco prueban cuántas personas había.

Las etiquetas cercanas se separan en pantalla. Una línea indica su ancla cuando se desplazan. El acercamiento cambia la presentación y conserva los conteos. En un punto compartido, use **Anterior** y **Siguiente** o las flechas para recorrer sus fichas. En las encuestas, **Ver más envíos** permite acceder al resto de la lista.

En una encuesta de Kobo el servidor compara los pares originales antes del redondeo. El navegador recibe una referencia de coincidencia por organización que solo se utiliza en la vista y no incluye el GPS de la vivienda. Los nuevos formularios propios, archivos y correcciones guardan una referencia para comparar sus capturas. Si falta el dato original o no se puede verificar, cada registro queda separado y se indica en pantalla.

## Encuesta previa a la pavimentación de Astrea

1. Con la cuenta de administración global, elija la organización vinculada a Kobo. En **Encuestas y sondeos**, abra **Encuesta previa a la pavimentación · Astrea, Cesar**.
2. Pulse **Abrir formulario en Kobo** para registrar una visita. Elija **Encuesta de campo** para el recorrido real. Use el mismo código de predio para sus distintos hogares y cambie el número de hogar. Si la persona autoriza el GPS, el botón de captura aparece junto al código del predio. Sin permiso o sin lectura válida puede continuar la entrevista.
3. Pulse **Ver cobertura en el mapa** en el tablero. También puede abrir **Mapa territorial → Encuestas → Encuesta por título** y seleccionar la previa. La encuesta de satisfacción se puede consultar por separado.
4. La primera visita de campo válida con ubicación autorizada ya cuenta en el mapa. La comparación de coincidencias se hace entre las visitas autorizadas. Los marcadores se muestran alrededor del centro de una zona de aproximadamente 1,1 km de lado. Una zona puede contener varios marcadores. El punto exacto y las observaciones quedan en Kobo. Las visitas sin GPS cuentan en el tablero. El desglose por preguntas y por población se habilita desde cinco hogares únicos.
5. Las entrevistas sin conexión aparecerán cuando el dispositivo las envíe a Kobo. El tablero y el mapa reciben un aviso de cambio y consultan los resultados con la sesión autorizada. Además, mientras la vista esté visible, se vuelven a consultar cada 15 segundos en condiciones normales. **Actualizar** fuerza una consulta.

Las pruebas se cuentan aparte. Si hay dos envíos de la misma unidad se toma el último. Una visita rechazada no recupera la versión anterior. Antes de revisar una diferencia entre el tablero y el mapa compruebe el tipo de registro, la fecha, el código de unidad, la autorización y la calidad de la lectura GPS.

## Otras encuestas guardadas en la plataforma

1. Abra **Territorio y campo → Mapa territorial**. Los puntos y las fichas de los archivos cargados están en **Emprendedores**. Pulse **Encuestas** para ver todos los envíos con ubicación de la organización indicada en el encabezado. También puede entrar por **Elegir encuesta en el mapa** en Análisis → Encuestas y sondeos.
2. Escriba parte del nombre de la encuesta o de la organización en **Buscar encuesta** y pulse **Cargar en el mapa** en el resultado. Puede buscar sin tildes. Para ver varias encuestas, elija **Todas las encuestas guardadas**. Cada encuesta aporta sus propios envíos, incluso si la organización tiene más de 25 formularios. Si un formulario tiene varias preguntas GPS, elija cuál usar.
3. Filtre por fechas, origen (Kobo, app, Google Forms, archivo) o por las respuestas de una o varias preguntas. Los filtros son los mismos del tablero gerencial: se retiran las pruebas y se conserva el envío más reciente de cada hogar.
4. Toque un punto o un envío de la lista para abrir su ficha. El número sobre un punto indica cuántos envíos comparten las coordenadas originales. Las flechas permiten pasar de una ficha a otra. **Encuadrar envíos** ajusta el mapa a los resultados.
5. Cierre el panel para ampliar el mapa sin cambiar de vista. Pulse **Emprendedores** para recuperar todos los archivos y encuadrar sus ubicaciones. Al volver a **Encuestas** desde otra vista se muestran de nuevo todas las encuestas y fechas.
6. El botón **Sorteos** de administración global muestra por separado las [entregas de Sorteapp](sorteapp-wellbeing-integration.md). Los equipos y las rutas conservan sus controles.

## Actualización de los puntos

Al abrir una encuesta, Astrea consulta las respuestas de la organización en Firestore y mantiene la consulta activa mientras la vista Encuestas está activa. Cuando el receptor de Kobo guarda un envío, se actualizan los totales y los puntos. El mapa encuadrado sigue los resultados sin desplazar una ficha abierta. En modo de prueba se ofrece pasar a datos reales.

El panel distingue los datos guardados en el dispositivo de los confirmados por el servidor de Astrea. La hora de la última carga de Kobo usa la zona horaria de Bogotá y corresponde al registro de carga más reciente entre las encuestas seleccionadas. El mapa no solicita el catálogo privado de Kobo ni vuelve a importar respuestas. Para revisar un envío que falta, compruebe la recepción automática en **Análisis y escenarios → Encuestas y sondeos**.

La ficha no muestra datos personales (no se guardan) ni identificadores del encuestador. La ubicación es la guardada en la plataforma, redondeada a unos 100 metros. Los envíos sin ubicación se cuentan aparte.

## Corregir un envío

- En la ficha del punto, **Corregir ubicación en el mapa** permite tocar el lugar correcto y guardarlo (se redondea a unos 100 m, como las demás).
- **Corregir datos del envío** abre las preguntas que la plataforma guarda, con las mismas opciones del formulario. Nombres, documentos y teléfonos no se guardan en la plataforma; se corrigen en Kobo.
- Las preguntas corregidas quedan anotadas en `answers._correcciones`. Al volver a sincronizar con Kobo, Google Forms o un archivo se conserva el valor corregido; la recepción automática de Kobo nunca sobrescribe un envío ya guardado.
- Pueden corregir los administradores de la organización y el administrador global (en encuestas que no son de Kobo, también quien creó la encuesta). Las respuestas dadas en la app no se corrigen desde aquí.

## Encuestas de otra organización

El administrador global puede buscar por organización o usar el selector del panel. El mapa consulta una organización por vez. Al abrir Encuestas da prioridad a la organización actual. Si no tiene formularios con campo GPS, busca una que los tenga. El encabezado identifica la organización mostrada. La selección no modifica la organización de la sesión ni la de los archivos de emprendedores. Administración de tenant y candidatos conservan el alcance de Análisis.

## Ubicación que llega desde Kobo

- Sirven las preguntas `geopoint` y la ubicación automática `start-geopoint`, que Kobo toma al abrir el formulario sin que el encuestador haga nada.
- Una pregunta de ubicación no se marca sola como dato personal aunque su etiqueta diga «dirección», porque solo se guarda redondeada. Las demás preguntas con esas palabras sí se siguen marcando.
- Si alguien marcó a mano la ubicación como dato personal, el panel lo avisa. Para verla en el mapa hay que quitar la marca en el editor de la encuesta y volver a sincronizar con Kobo. La sincronización manual actualiza los envíos que ya estaban guardados.

## Clave de hogar estable (`KOBO_HASH_SALT`)

La detección de hogares repetidos usa una clave irreversible. Sin `KOBO_HASH_SALT`, esa clave se calcula a partir de `KOBO_API_TOKEN`. Si se cambia el token, los envíos nuevos dejan de reconocerse como del mismo hogar que los anteriores.

Para fijarla sin alterar las claves ya guardadas, el titular debe crear `KOBO_HASH_SALT` en Vercel (Production, sensible) con el valor que hoy se usa, calculado en su propio equipo con el token vigente:

```
node -e "console.log(require('crypto').createHash('sha256').update('astrea-kobo-hogar:'+process.argv[1]).digest('hex'))" "TOKEN_DE_KOBO"
```

No use un valor nuevo al azar: cambiaría todas las claves de hogar de una vez. Después de crearla, vuelva a desplegar la aplicación.

## Archivos

- `src/lib/surveyMap.ts`: puntos y ficha de cada envío, sin dependencias del navegador.
- `src/components/surveys/SurveyMapLayer.tsx`: estado de la capa, panel de filtros y ficha.
- `src/components/TerritorialMapView.tsx`: botón **Encuestas** y presentación en los tres mapas base.
- Pruebas: `tests/surveyMap.test.ts`.
