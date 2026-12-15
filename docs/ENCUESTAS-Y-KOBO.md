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
- En las respuestas, la ubicación GPS se redondea a unos 100 metros. El punto más preciso del control de campo se guarda aparte (ver abajo).
- Las respuestas solo las leen los perfiles operativos y directivos. Los perfiles de consulta solo pueden responder encuestas abiertas.
- Firmas, fotos y otros archivos de Kobo no se copian.
- El token de Kobo vive solo en el servidor; el navegador nunca lo recibe.

## Control de campo: dónde y cuándo se tomó cada encuesta

Sirve para comprobar que cada encuesta se hizo en el sitio del estudio y no, por ejemplo, desde la casa del encuestador. Se activa por encuesta, en **Resultados → Control de campo → Activar control de campo**. Mientras está apagado no se guarda ningún punto nuevo.

**Qué se registra en cada envío**

- El punto GPS del lugar con unos 11 m de aproximación (4 decimales) y la precisión que reportó el teléfono.
- En Kobo, además, el punto donde se abrió el formulario (`start-geopoint`), la hora de inicio y de fin, el usuario de Kobo que lo envió (`_submitted_by`) y una huella irreversible del equipo (nunca su identificador real).
- En la app, la hora de inicio y fin, el usuario que respondió y la hora del servidor de Firebase al recibirla (el teléfono no la puede alterar).
- Nada más: no se copian nombres, direcciones ni otras respuestas a este registro.

**Quién lo ve**

- Se guarda en la colección `capturas_encuesta`, separada de las respuestas.
- Solo lo leen la administración de la organización y los perfiles directivos que ya ven los resultados de esa encuesta. El encuestador, los operadores y los perfiles de consulta no lo leen, ni siquiera el suyo.
- Se borra con la encuesta. Apagar el control no borra lo ya guardado.

**Qué se exige al responder**

- En la app, con «no permitir enviar sin GPS» activo, el formulario no se puede enviar sin una ubicación reciente (menos de 2 minutos). Si la precisión es peor que el máximo configurado, pide confirmación y la encuesta queda marcada. Las reglas de Firestore también rechazan una respuesta sin su punto.
- Al publicar desde la app un formulario en Kobo con el control activo, la pregunta de ubicación queda obligatoria y KoboCollect la acepta sola al llegar a 20 m de precisión (avisa por encima del máximo). También rechaza un punto marcado a mano en el mapa del formulario web, porque llega sin precisión. Se agregan la hora de inicio y fin, el punto de apertura y el equipo.

**Alertas del tablero (por encuestador)**

- *Sin GPS*: el envío no trae ubicación.
- *Punto marcado a mano*: el punto no trae precisión de GPS (Kobo la guarda en 0). Pasa cuando en el formulario web se toca el mapa o se escribe la coordenada; no prueba que el encuestador estuviera allí, aunque el punto caiga dentro de la zona.
- *GPS impreciso*: la precisión supera el máximo (50 m por defecto).
- *Fuera de la zona del estudio*: el punto queda fuera del círculo de su zona. Si se elige la pregunta de localidad, se compara con la zona del mismo nombre; si no, con la más cercana.
- *Varias en el mismo punto*: 3 o más encuestas del mismo encuestador a menos de 20 m entre sí.
- *Muy rápida*: duró menos de 4 minutos.
- *Seguidas*: empezó menos de 4 minutos después de la anterior del mismo encuestador.
- *Traslado imposible*: más de 1 km desde la anterior a más de 80 km/h.
- *Fuera del horario de campo*: empezó antes de las 6 a. m. o desde las 8 p. m., hora de Colombia, según el reloj del teléfono al abrir el formulario. El horario se ajusta; con 0 a 24 no se revisa.
- *Fecha anotada distinta*: la fecha que el encuestador escribió en el formulario no es el día en que lo abrió. Se compara la única pregunta de tipo fecha, o la que se elija en el ajuste.

Todos los umbrales y las zonas se ajustan en **Ajustar el control de campo**. El mapa muestra las encuestas con alerta en rojo y las demás en verde, con las zonas en amarillo. Las alertas indican qué revisar; no prueban por sí solas un fraude.

**Configuración en KoboToolbox**

1. En el proyecto, *Settings → Sharing*: active **Require authentication to submit** y cree un usuario de Kobo para cada encuestador. Sin esto Kobo no dice quién envió cada formulario y el tablero no puede comparar por encuestador.
2. Si el formulario no se publicó desde la app, agregue en el XLSForm una fila `start-geopoint` (por ejemplo `gps_inicio`) y una fila `deviceid`, y en la pregunta de ubicación ponga `required` = `yes`, `parameters` = `capture-accuracy=20 warning-accuracy=50` y `constraint` = `number(selected-at(., 3)) > 0` (rechaza el punto sin precisión). Prefiera que los encuestadores usen KoboCollect y no el enlace web, que permite marcar el punto en el mapa.
3. Active el control en la encuesta y use **Actualizar historial de Kobo**: los envíos anteriores reciben su punto desde ese momento. Los que llegan por la recepción automática lo traen solos.

**Límites**

- Una aplicación que falsea la ubicación del teléfono no se puede descartar por completo. Las alertas de mismo punto, rapidez y traslado ayudan a notar ese patrón, y la revisión en campo sigue siendo necesaria.
- Los envíos tomados antes de activar el control en la app no tienen punto.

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
3. Pulse una tarjeta para ver su fórmula o **Ver todos los cálculos** para revisar el proceso completo. Cada gráfico incluye una tabla. **Excel agregado** descarga las cifras del segmento sin exportar envíos individuales ni el texto de los filtros.
4. Para actualizar una encuesta ya vinculada, un directivo autorizado puede usar **Sincronizar con Kobo** al final del tablero. **Traer a la plataforma** crea otra encuesta. No se necesita para consultar ni actualizar una existente.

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
- `firestore.rules`: permisos de `encuestas`, `respuestas_encuesta` y `capturas_encuesta`.
- `src/lib/surveyFieldControl.ts` y `src/components/surveys/SurveyFieldControl.tsx`: control de campo (puntos, alertas y mapa).
- `src/lib/surveyAnalytics.ts` y `src/lib/surveyExport.ts` contienen los cálculos y la exportación.
- Las pruebas están en `tests/surveyAnalytics.test.ts`, `tests/surveys.test.ts`, `tests/kobo.test.ts`, `tests/surveyFieldControl.test.ts` y `tests/firestore.rules.test.ts`.
