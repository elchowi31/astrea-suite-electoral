# Auditoría y recorrido completo · 2026-12-15

Recorrido con una cuenta y organización nuevas contra los emuladores de Firebase (Auth y Firestore con `firestore.rules`), navegador Chromium, 1366 px y 335 px.

## Validación

- `npm run check` (tsc, 390 pruebas, verificación de la API, build): sin errores.
- Pruebas de Firestore con emulador (las mismas del CI): 104 de 104.
- Los 25 módulos abren sin errores de consola; ninguno desborda a 335 px.
- Guardado comprobado desde la interfaz y confirmado en Firestore: votante, líder, candidatura, gasto (Finanzas), gasto (Control de gastos), jornada, solicitud, evento de pasajeros, propuesta, encuesta, usuario, coordinación y asignación de testigo.

## Correcciones

| Hallazgo | Corrección |
| --- | --- |
| «Crear coordinación» fallaba con permiso denegado: el identificador `coord-…` no llevaba el prefijo de la organización que exigen las reglas. | Usa `createRecordId(tenantId, 'coordinacion')`. |
| Formularios que no hacían nada al pulsar guardar con datos incompletos (Control de gastos con total 0, candidatura, aporte, propuesta, organización). | Muestran el motivo en el aviso del formulario y conservan los datos. |
| `alert()` del navegador en votante y en eliminación de organización. | Mensaje dentro del formulario o del diálogo. |
| Votante: en una organización nueva el selector de municipio salía vacío. | Ofrece el municipio del usuario y el catálogo del Cesar. |
| Votante: se guardaban valores inventados («Líder Barrial Asignado», «Candidato General», «Puesto Cabecera Municipal», mesa 1, teléfono «No registrada»); el sector contaba un líder inexistente. | Se guardan vacíos y la tabla muestra «Sin líder asignado», «Puesto sin registrar», etc. |
| Menú lateral: al pasar el mouse los textos se partían letra por letra y los botones se movían, así que el clic podía caer en otro espacio. | Posiciones fijas entre menú contraído y expandido; etiquetas en una línea. |
| Solicitud de transporte: la opción vacía decía «Operación general» aunque el transporte exige jornada. | Dice «Seleccione la jornada del transporte». |
| Líder: teléfono, correo y meta eran obligatorios sin marca; se mostraba una ruta técnica `Doc: /lideres/…` que no coincidía con el identificador real. | Campos marcados con *; nota de obligatorios. |
| Gráficos: el cursor del tooltip era una franja gris claro sobre fondo oscuro. | Cursor tenue acorde al tema. |

## Fuera del alcance de este entorno

Imágenes satelitales, Google Maps, Kobo, Gemini y WhatsApp dependen de credenciales o dominios externos que el entorno de prueba no alcanza; Kobo y WhatsApp se revisan en el PR #37.
