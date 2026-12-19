# Encuestas y sondeos con KoboToolbox y Google Forms

Módulo propuesto y dirigido por **Wilson José Arias**. Se encuentra en **Análisis > Encuestas y sondeos**.

## Qué hace

- **Crear encuestas en la app**: en blanco o desde la plantilla *Satisfacción con obra de pavimentación (por hogar)*. Tipos de pregunta: texto, párrafo, número, opción única, varias opciones, lista, fecha, escala de 1 a 5, ubicación aproximada y avisos. Admite secciones y condiciones simples («mostrar solo si…»).
- **Estados**: *Borrador*, *Abierta para responder* y *Cerrada*. Cualquier persona de la organización puede responder una encuesta abierta desde el módulo.
- **Tablero gerencial** con indicadores, segmentación, gráficos, tablas, cálculos y exportación agregada a Excel.
- **KoboToolbox (API v2)**: listar los formularios de la cuenta, traer un formulario con sus envíos, volver a sincronizar y publicar en Kobo una encuesta creada en la app.
- **Google Forms**: traer formularios creados desde el módulo de Formularios (o con su enlace de edición) junto con sus respuestas.
- **Archivo**: cargar la exportación XLSX o CSV de Kobo o de Google Forms dentro de una encuesta.

Repetir una sincronización o una carga actualiza las respuestas; no las duplica.

## Privacidad

- Las preguntas marcadas como dato personal (nombre, documento, teléfono, correo, firma, dirección, número de casa) **no se guardan** en Firestore, vengan de la app, de Kobo, de Google Forms o de un archivo.
- La dirección solo se usa para calcular una clave anónima e irreversible del hogar, que permite contar una sola vez a cada hogar (se conserva la respuesta más reciente).
- La ubicación GPS se redondea a unos 100 metros.
- Las respuestas solo las leen los perfiles operativos y directivos. Los perfiles de consulta solo pueden responder encuestas abiertas.
- Firmas, fotos y otros archivos de Kobo no se copian.
- El token de Kobo vive solo en el servidor; el navegador nunca lo recibe.

## Configuración (la hace el administrador técnico)

1. En Kobo, abra **Configuración de la cuenta > Seguridad** y copie la *API Key*. No la pegue en chats, correos ni archivos del repositorio.
2. En Vercel, abra el proyecto > **Settings > Environment Variables** y cree, para *Production* (y *Preview* si quiere probar antes):
   - `KOBO_API_TOKEN`: la API Key de Kobo.
   - `KOBO_SERVER`: `https://kf.kobotoolbox.org` (o `https://eu.kobotoolbox.org`).
   - `KOBO_TENANT_IDS`: el o los `tenantId` de las organizaciones que pueden usar esa cuenta, separados por coma.
   - `KOBO_HASH_SALT` (opcional): un texto secreto largo. Si no se define, se deriva del token.
3. Vuelva a desplegar para que las variables tomen efecto.
4. Publique las reglas de Firestore actualizadas (colecciones `encuestas` y `respuestas_encuesta`):
   `npx firebase-tools deploy --only firestore:rules`
5. Para servidores locales (`npm run dev`), use un archivo `.env` no versionado con las mismas variables.

Sin estas variables el módulo funciona igual para encuestas creadas en la app, Google Forms y archivos; la sección de Kobo indica que falta configurar la conexión.

## Consultar una encuesta existente

1. Compruebe la organización activa. Entre a **Análisis y escenarios → Encuestas y sondeos**, elija la encuesta y abra **Tablero gerencial**. Una encuesta cerrada conserva sus resultados.
2. Abra **Segmentar por fecha, origen o respuesta**. Puede elegir varias opciones de una pregunta y luego cambiar de pregunta para añadir otra condición. Una respuesta debe cumplir todos los filtros y coincidir al menos con una opción de cada pregunta seleccionada.
3. Pulse una tarjeta para ver su fórmula o **Ver todos los cálculos** para revisar el proceso completo. Cada gráfico incluye una tabla. Debajo de los indicadores está la sección **Descargar**.
4. Para actualizar una encuesta ya vinculada, un directivo autorizado puede usar **Sincronizar con Kobo** al final del tablero. **Traer a la plataforma** crea otra encuesta. No se necesita para consultar ni actualizar una existente.

### Descargar resultados

Las tres descargas usan la encuesta y las respuestas consideradas en el momento de pulsar el botón. **Limpiar filtros** recupera todas las respuestas únicas. Con cero respuestas consideradas, los botones se desactivan. Una encuesta cerrada conserva las descargas para los perfiles con acceso a sus resultados.

- **Informe gerencial · Word** genera un documento con tablas enmarcadas y gráficas editables. Según los datos disponibles, muestra la distribución de notas, el promedio por aspecto y las personas por grupo de edad. Cuando no hay calificaciones, representa las frecuencias de una pregunta de opciones o la cantidad de respuestas válidas por pregunta. Los gráficos muestran hasta diez categorías y las tablas conservan el detalle. Para consultar los valores de una gráfica en Word, selecciónela y pulse **Diseño de gráfico → Editar datos**. El libro incrustado contiene solo cifras agregadas y etiquetas. Los filtros territoriales de texto se indican sin publicar lo escrito en campo.
- **Base de datos · Excel** incluye una fila por respuesta en **Respuestas**. **Corte** explica los filtros y las exclusiones. **Diccionario** identifica las columnas. Se conservan el origen, la fecha de análisis, los avisos de consistencia, los territorios admitidos por el tablero y las respuestas estructuradas. Las celdas vacías indican que falta un valor válido o que la pregunta no aplica. El archivo es de uso interno.
- **Excel agregado** conserva el resumen estadístico del segmento sin filas individuales ni valores de los filtros.

Los archivos se generan en el navegador. Se excluyen los campos de identificación personal, las claves de hogar, el GPS, los comentarios y las fichas de seguimiento individual.

### Interpretar los resultados

- Se retiran las pruebas y se conserva el envío más reciente por clave de hogar antes de aplicar filtros. Los envíos sin clave se cuentan por separado. **Respuestas recibidas** permite revisar y deshacer exclusiones.
- La serie usa la fecha de aplicación válida o, en su defecto, el día del envío en Bogotá. Los envíos sin fecha fiable quedan fuera de la serie y de los períodos filtrados.
- En pavimentación, la referencia es la pregunta 8. Cada promedio usa las calificaciones enteras de 1 a 5 de esa pregunta. El porcentaje de notas altas cuenta 4 y 5 sobre esa misma base. El impacto positivo agrupa las dos opciones afirmativas de la pregunta 9 y la continuidad cuenta las respuestas afirmativas de la 14.
- La población suma las personas declaradas por hogar. El desglose suma las cantidades de cada grupo de edad y sexo, sin volver a contar subtotales. Las diferencias generan avisos sin excluir respuestas.
- Cada opción múltiple cuenta una vez por envío. Los porcentajes pueden sumar más del 100 %. «Sin base» indica que faltan datos válidos. Los resultados describen la muestra y no se extrapolan al municipio.

## Archivos

- `src/lib/surveys.ts`: modelo, conversión Kobo/Google Forms, privacidad, validación y resúmenes.
- `src/server/kobo.ts` y `api/index.ts` (rutas `/api/kobo/*`): conexión con Kobo, solo perfiles directivos.
- `src/lib/surveyStore.ts`, `src/lib/koboApi.ts`, `src/lib/surveyTemplates.ts`.
- `src/components/surveys/`: pantallas del módulo.
- `firestore.rules`: permisos de `encuestas` y `respuestas_encuesta`.
- `src/lib/surveyAnalytics.ts` y `src/lib/surveyExport.ts` contienen los cálculos y la exportación.
- Las pruebas están en `tests/surveyAnalytics.test.ts`, `tests/surveys.test.ts`, `tests/kobo.test.ts` y `tests/firestore.rules.test.ts`.
