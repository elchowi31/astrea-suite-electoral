# Encuestas en el mapa de Ubicaciones

Complementa [ENCUESTAS-Y-KOBO.md](ENCUESTAS-Y-KOBO.md).

## Cómo usarlo

1. Abra **Ubicaciones** y pulse **Encuestas** en la barra superior (perfiles operativos y directivos).
2. Elija la encuesta. Cada envío con respuesta de «Ubicación GPS» aparece como un punto rosado. Si el formulario tiene varias preguntas de ubicación, elija cuál usar.
3. Filtre por fechas, origen (Kobo, app, Google Forms, archivo) o por las respuestas de una o varias preguntas. Los filtros son los mismos del tablero gerencial: se retiran las pruebas y se conserva el envío más reciente de cada hogar.
4. Toque un punto o un envío de la lista para abrir su ficha con los datos enviados. Si varios envíos comparten el punto, la ficha permite pasar de uno a otro. **Encuadrar envíos** ajusta el mapa a los resultados.

La ficha no muestra datos personales (no se guardan) ni identificadores del encuestador. La ubicación es la guardada en la plataforma, redondeada a unos 100 metros. Los envíos sin ubicación se cuentan aparte.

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
