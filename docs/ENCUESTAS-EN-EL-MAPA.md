# Encuestas en el mapa de Ubicaciones

Complementa [ENCUESTAS-Y-KOBO.md](ENCUESTAS-Y-KOBO.md).

## Cómo usarlo

1. Abra **Territorio y campo → Mapa territorial**. Los puntos y las fichas de los archivos cargados están en **Emprendedores**. Pulse **Encuestas** para ver todos los envíos con ubicación de la organización indicada en el encabezado. También puede entrar por **Ver todas en el mapa** en Análisis → Encuestas y sondeos.
2. Escriba parte del nombre de la encuesta o de la organización en **Buscar encuesta** y pulse **Cargar en el mapa** en el resultado. Puede buscar sin tildes. Para ver varias encuestas, elija **Todas las encuestas**. Cada encuesta aporta sus propios envíos, incluso si la organización tiene más de 25 formularios. Si un formulario tiene varias preguntas GPS, elija cuál usar.
3. Filtre por fechas, origen (Kobo, app, Google Forms, archivo) o por las respuestas de una o varias preguntas. Los filtros son los mismos del tablero gerencial: se retiran las pruebas y se conserva el envío más reciente de cada hogar.
4. Toque un punto o un envío de la lista para abrir su ficha. El número sobre un punto indica cuántos envíos comparten esa ubicación aproximada. Las flechas permiten pasar de una ficha a otra. **Encuadrar envíos** ajusta el mapa a los resultados.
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
