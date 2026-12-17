# Sorteos gratuitos desde Sorteapp

## Tablero de inscripciones y entregas

En **Otros proyectos → Sorteos gratuitos**, administración global ve los sorteos de las organizaciones activas. Elija un sorteo para consultar en vivo todos los registros vigentes. La lista empieza por las inscripciones recién recibidas y no tiene un límite de 200. Se indican el total, los casos con y sin GPS y el último recibido. En **Territorio y campo → Sorteos**, la misma lista acompaña al mapa. Cada inscripción de Sorteapp debe generar su aviso al registrarse. La actualización depende de la conexión y de la recepción del evento.

**Todos** es el filtro inicial. Se pueden consultar los ganadores, los premios pendientes, las entregas y los casos que requieren revisión. Los registros sin GPS se gestionan en la lista. Para entregar un premio abra la ficha del ganador, pulse **Registrar entrega**, agregue una referencia opcional y pulse **Confirmar entrega**. Se registra el usuario y la hora del servidor. Cada unidad de premio se registra una sola vez en `sorteos_bienestar/{drawHash}/entregas/{prizeKey}`. La transacción vuelve a comprobar organización, inscripción, resultado y comprobante.

[Contrato para Sorteapp, con ejemplos de inscripciones comunitarias y resultados](SORTEAPP-COMUNIDAD.md).

## Recuperación automática de inscripciones

Al abrir Sorteos en el tablero o el mapa, al volver a la pestaña, al recuperar conexión y cada 45 segundos con la vista visible, Astrea también verifica la cola de Sorteapp. Este mecanismo complementa los avisos directos. La cola solo admite las inscripciones activas devueltas por el servidor de Sorteapp. El envío directo sigue siendo necesario para gestionar resultados y retiros y para vaciar la cola de origen.

El servidor verifica la sesión de administración global, el listado de organizaciones habilitadas y el estado de cada organización. Firma la consulta de la cola con el protocolo `pending-v1` y guarda las inscripciones con los permisos de Firestore de esa sesión. No envía el token del usuario a Sorteapp. El navegador recibe contadores durante la recuperación. Si falla la escritura, se incluyen las altas validadas que aún no se pudieron guardar. Solo se muestran en memoria con la etiqueta **En espera de guardado** y no habilitan entregas. Al recibir la confirmación o el retiro, la versión de Firestore tiene prioridad y la cola no puede duplicar ni reactivar la ficha. Se reutilizan las comprobaciones de autorización, el identificador del aviso, la inscripción y los retiros del receptor original. Si un aviso ya se procesó, su reintento conserva una sola ficha.

La sección **Comprobar avisos pendientes en Sorteapp** permite consultar la cola de origen para diagnóstico. Puede contener avisos ya incorporados a Astrea que esperan el acuse del envío directo. La consulta de recuperación cubre hasta 50 avisos por organización y por respuesta, según el límite del emisor. Si hay más se avisa en pantalla. La lista confirmada del tablero no aplica este límite.

## Separación de datos

Astrea recibe sorteos internos gratuitos (`employee_wellbeing_free`) y comunitarios gratuitos (`community_free`), cada uno con su propio propósito de inscripción. No se reciben rifas comerciales, pagos, comprobantes, boletas pagadas, perfiles políticos ni datos de votantes. El módulo de Astrea se llama **Sorteos gratuitos** y sus documentos se guardan en:

- `sorteos_bienestar/{drawHash}`
- `sorteos_bienestar/{drawHash}/participantes/{entryHash}`
- `integraciones_sorteapp_eventos/{eventHash}` para idempotencia y auditoría técnica

Los identificadores externos se convierten en SHA-256 antes de guardarse como rutas. El receptor conserva nombre, contacto, fecha de inscripción y constancia de consentimiento con su versión. Si el evento incluye el bloque opcional de entrega, también conserva los datos de entrega autorizados. Un retiro elimina del registro los datos personales y conserva únicamente un marcador mínimo con identificadores codificados para impedir que un reintento atrasado vuelva a crear la participación, más el recibo técnico.

## Endpoint de Astrea

Después de desplegar esta versión, Sorteapp enviará `POST` a:

`https://astrea-suite-electoral.vercel.app/api/integrations/sorteapp/reward-entries`

Use `Content-Type: application/json` y la cabecera `X-Sorteapp-Signature` con `sha256=` seguido del HMAC-SHA256 del cuerpo HTTP exacto, firmado con `SORTEAPP_WEBHOOK_SECRET`. No firme una representación JSON reconstruida: el orden, espacios y bytes deben ser los mismos que se envían.

Variables server-only de Vercel Production:

- `SORTEAPP_REWARDS_ENABLED=true`
- `SORTEAPP_WEBHOOK_SECRET`: secreto aleatorio de al menos 32 caracteres, compartido de forma segura entre los dos servidores.
- `SORTEAPP_REWARDS_TENANT_IDS`: lista separada por comas de los identificadores de organizaciones Astrea autorizadas a recibir estos sorteos.
- `GOOGLE_CLOUD_PROJECT_NUMBER`, `GOOGLE_WORKLOAD_IDENTITY_POOL_ID`, `GOOGLE_WORKLOAD_IDENTITY_PROVIDER_ID` y `GOOGLE_SERVICE_ACCOUNT_EMAIL`: identificadores de la federación descrita abajo; no contienen claves privadas.
- `FIREBASE_PROJECT_ID` y `FIRESTORE_DATABASE_ID` pueden usar los valores existentes del proyecto Astrea.

Mantenga `SORTEAPP_REWARDS_ENABLED=false` hasta desplegar ambas partes y verificar una prueba. Incluya únicamente organizaciones activas que participarán. Nunca incluya el secreto en el navegador, repositorio, cuerpo del evento ni chat.

### Acceso de Vercel a Firestore sin claves

Google Cloud bloquea las claves privadas de cuentas de servicio en este proyecto. Configure Workload Identity Federation con la identidad OIDC de Vercel en lugar de crear o copiar una clave:

La federación ya está creada en el proyecto Google Cloud `gen-lang-client-0498782352` (número `243559457978`): pool `astrea-vercel`, proveedor `vercel-production`, emisor `https://oidc.vercel.com/wilson-joses-projects` y audiencia `https://vercel.com/wilson-joses-projects`. El proveedor mapea `google.subject=assertion.sub`, `attribute.project=assertion.project_id` y `attribute.environment=assertion.environment`; solo acepta el proyecto Vercel `prj_gp0Vx6QrpUG25MzMFpeDBZCYCNfX` en `production`.

La cuenta de servicio dedicada es `astrea-firestore@gen-lang-client-0498782352.iam.gserviceaccount.com`. Tiene `roles/datastore.user` en el proyecto Astrea y permite `roles/iam.workloadIdentityUser` únicamente al asunto `owner:wilson-joses-projects:project:astrea-suite-electoral:environment:production` del pool. No se creó ninguna clave privada. En Vercel, el proyecto `astrea-suite-electoral` tiene OIDC de equipo habilitado y las variables de federación configuradas solo para Production.

El endpoint usa el token OIDC de la solicitud de Vercel para obtener un token de Firestore de corta duración. No almacena una clave privada ni conserva el token del usuario que envía el webhook. La aplicación valida además el HMAC del webhook antes de usar la federación.

## Inscripciones y retiros de versión 1

### Inscripción interna consentida

```json
{
  "schemaVersion": 1,
  "eventId": "uuid-unico-del-evento",
  "eventType": "draw.entry.created",
  "occurredAt": "2026-11-06T15:00:00.000Z",
  "draw": {
    "id": "uuid-del-sorteo",
    "tenantId": "tenant-astrea-2026",
    "title": "Sorteo de bienestar del equipo",
    "prize": "Licuadora",
    "kind": "employee_wellbeing_free",
    "paid": false,
    "entryPrice": 0,
    "currency": "COP",
    "startsAt": "2026-11-01T00:00:00.000Z",
    "endsAt": "2026-11-30T23:59:59.000Z"
  },
  "entry": {
    "id": "uuid-unico-de-la-inscripcion",
    "name": "Nombre de la persona",
    "email": "persona@example.com",
    "phone": "+573001234567",
    "registeredAt": "2026-11-06T15:00:00.000Z"
  },
  "consent": {
    "accepted": true,
    "purpose": "employee_reward_draw",
    "policyVersion": "2026-11",
    "acceptedAt": "2026-11-06T14:59:00.000Z"
  }
}
```

`email` o `phone` puede omitirse; se requiere al menos uno. El consentimiento debe registrarse antes de la inscripción. El cuerpo no admite campos adicionales. No envíe fecha de nacimiento, documento, partido, candidatura, intención de voto ni campos de pago. La ubicación solo se admite en el bloque opcional de entrega.

### Entregas en Territorio y campo

En **Mapa territorial → Sorteos**, administración global puede elegir un sorteo gratuito de una organización activa, buscar un participante o municipio y consultar las fichas de cada ubicación. Los marcadores numerados agrupan las inscripciones con las mismas coordenadas. La vista se actualiza al recibir inscripciones o retiros. Espera la confirmación del servidor antes de presentar los puntos.

El receptor ya admite `entry.delivery` con dirección de Colombia y consentimiento para `reward_delivery`. Una dirección escrita sin GPS se contabiliza por separado. Para mostrar el punto se requiere `delivery.consent.scopes` con `address` y `location`, más `delivery.location` con `latitude`, `longitude`, `accuracyMeters`, `capturedAt`, `source: device_geolocation` y `confirmedForDelivery: true`. La captura debe ocurrir entre la aceptación y la inscripción. El aviso `draw.results.published` de versión 2 incluye el resultado completo por revisión. El receptor lo guarda en `results` del sorteo y asocia los ganadores mediante los identificadores originales codificados. Antes de la primera alta, una reserva impide atribuir un resultado anticipado a otra organización. Las bajas no se revierten. Una revisión posterior a una entrega conserva el comprobante y señala cualquier discrepancia.

### Retiro de una inscripción

```json
{
  "schemaVersion": 1,
  "eventId": "uuid-unico-del-evento-de-retiro",
  "eventType": "draw.entry.deleted",
  "occurredAt": "2026-11-07T10:00:00.000Z",
  "draw": {"id": "uuid-del-sorteo", "tenantId": "tenant-astrea-2026"},
  "entry": {"id": "uuid-unico-de-la-inscripcion"}
}
```

Cada aviso debe tener un `eventId` nuevo. En reintentos, Sorteapp conserva el mismo `eventId` y exactamente el mismo cuerpo. Astrea responde HTTP 200 con `success: true` tras guardar el evento o reconocer un duplicado. Un HTTP 5xx se debe reintentar con retroceso exponencial; 4xx indica que se debe corregir el aviso o la firma.

## Seguridad y operación

- Sorteapp envía datos solo después de obtener el consentimiento específico para administrar la inscripción y contactar a la persona sobre el sorteo.
- La selección del ganador y cualquier contacto posterior quedan dentro del propósito informado. No se habilita mercadeo ni uso electoral mediante este contrato.
- Astrea comprueba la firma, la organización activa, el formato, el carácter gratuito y los requisitos de consentimiento antes de guardar.
- El receptor usa identificadores codificados con SHA-256 para evitar duplicados en reintentos. La operación de guardado de inscripción, sorteo y recibo es atómica en Firestore.
- El administrador global consulta las inscripciones y registra las entregas. Las inscripciones y resultados proceden del receptor firmado.
- Antes de lanzar el sorteo, confirme con la autoridad competente qué autorización aplica según su alcance geográfico.

## Estado de preparación

La modalidad comunitaria y los resultados utilizan el mismo receptor y las organizaciones autorizadas en producción. Comprobar el emisor de Sorteapp con datos ficticios de un entorno de prueba antes de la primera operación. El tablero vacío no confirma que el emisor esté conectado.

WhatsApp Cloud comparte la federación segura de Firestore y tiene preparado el secreto de conversación, pero aún requiere la configuración de la app Meta, el token de acceso y el identificador del número antes de poder activar su webhook.
