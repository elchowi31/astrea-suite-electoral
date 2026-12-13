# Encuestas y sondeos con KoboToolbox y Google Forms

Módulo propuesto y dirigido por **Wilson José Arias**. Se encuentra en **Análisis > Encuestas y sondeos**.

## Qué hace

- **Crear encuestas en la app**: en blanco o desde la plantilla *Satisfacción con obra de pavimentación (por hogar)*. Tipos de pregunta: texto, párrafo, número, opción única, varias opciones, lista, fecha, escala de 1 a 5, ubicación aproximada y avisos. Admite secciones y condiciones simples («mostrar solo si…»).
- **Estados**: *Borrador*, *Abierta para responder* y *Cerrada*. Cualquier persona de la organización puede responder una encuesta abierta desde el módulo.
- **Tablero de resultados**: recibidas, marcadas como prueba, hogares repetidos, consideradas e inconsistencias; promedio y porcentaje de satisfechos (4 y 5) por aspecto; totales de las preguntas numéricas (por ejemplo, población por edad y sexo); conteos por opción y filtro por localidad.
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

## Ejercicio con la encuesta de pavimentación

1. Entre a **Encuestas y sondeos > Traer encuestas existentes > KoboToolbox > Ver formularios de Kobo**.
2. Elija la encuesta de pavimentación y pulse **Traer a la plataforma**. Se importan la estructura y los envíos.
3. En **Resultados**, marque como prueba los envíos de ensayo para que no se cuenten.

La conversión muestra avisos sobre lo que no se copia (firmas, fotos, alertas calculadas de Kobo). Las alertas calculadas no se muestran al responder en la app; el tablero revisa que la suma por edades coincida con el total declarado del hogar cuando el formulario tiene esas preguntas.

## Archivos

- `src/lib/surveys.ts`: modelo, conversión Kobo/Google Forms, privacidad, validación y resúmenes.
- `src/server/kobo.ts` y `api/index.ts` (rutas `/api/kobo/*`): conexión con Kobo, solo perfiles directivos.
- `src/lib/surveyStore.ts`, `src/lib/koboApi.ts`, `src/lib/surveyTemplates.ts`.
- `src/components/surveys/`: pantallas del módulo.
- `firestore.rules`: permisos de `encuestas` y `respuestas_encuesta`.
- Pruebas: `tests/surveys.test.ts`, `tests/kobo.test.ts` y el caso de encuestas en `tests/firestore.rules.test.ts`.
