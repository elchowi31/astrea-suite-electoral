# Encuestas en el mapa de Ubicaciones

Complementa [ENCUESTAS-Y-KOBO.md](ENCUESTAS-Y-KOBO.md).

## Cómo usarlo

1. Abra **Ubicaciones** y pulse **Encuestas** en la barra superior (perfiles operativos y directivos).
2. Elija la encuesta. Cada envío con respuesta de «Ubicación GPS» aparece como un punto rosado. Si el formulario tiene varias preguntas de ubicación, elija cuál usar.
3. Filtre por fechas, origen (Kobo, app, Google Forms, archivo) o por las respuestas de una o varias preguntas. Los filtros son los mismos del tablero gerencial: se retiran las pruebas y se conserva el envío más reciente de cada hogar.
4. Toque un punto o un envío de la lista para abrir su ficha con los datos enviados. Si varios envíos comparten el punto, la ficha permite pasar de uno a otro. **Encuadrar envíos** ajusta el mapa a los resultados.

La ficha no muestra datos personales (no se guardan) ni identificadores del encuestador. La ubicación es la guardada en la plataforma, redondeada a unos 100 metros. Los envíos sin ubicación se cuentan aparte.

## Archivos

- `src/lib/surveyMap.ts`: puntos y ficha de cada envío, sin dependencias del navegador.
- `src/components/surveys/SurveyMapLayer.tsx`: estado de la capa, panel de filtros y ficha.
- `src/components/TerritorialMapView.tsx`: botón **Encuestas** y presentación en los tres mapas base.
- Pruebas: `tests/surveyMap.test.ts`.
