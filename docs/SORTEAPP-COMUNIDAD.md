# Sorteapp → Astrea
## Integración para sorteos comunitarios gratuitos

**Enviar cada inscripción en cuanto se confirme, sin esperar el resultado del sorteo.** El tablero de Astrea se actualiza con cada evento recibido. Las inscripciones sin GPS también deben enviarse. Cuando se publique el resultado, enviar un aviso adicional con los ganadores. Sorteapp decide el resultado y Astrea registra la entrega de cada premio.

El mismo receptor admite altas y retiros de versión 1 y resultados de versión 2. Antes de activar el envío, confirmar con Astrea el identificador de la organización receptora y acordar la prueba conjunta. Los sorteos comunitarios gratuitos se identifican con `community_free` y la autorización de inscripción `community_reward_draw`. Para sorteos internos siguen vigentes `employee_wellbeing_free` y `employee_reward_draw`. No intercambiar las categorías ni las autorizaciones.

## 1. Inscripciones y retiros compatibles con la versión actual

- Enviar desde el servidor un POST en JSON a `https://astrea-suite-electoral.vercel.app/api/integrations/sorteapp/reward-entries` con `Content-Type: application/json`. Máximo 64 KiB por evento.
- Usar la cabecera `X-Sorteapp-Signature` con `sha256=` seguido del HMAC-SHA256 en hexadecimal de los bytes exactos del cuerpo enviado. Coordinar la clave compartida por un canal seguro entre responsables de los servidores. No incluirla en el formulario, en las muestras ni en los mensajes de prueba.
- Usar el `draw.tenantId` asignado y habilitado por Astrea. Mantener `draw.id` único entre organizaciones y `entry.id` estable dentro del sorteo. Cada evento nuevo lleva un `eventId` único. Para los identificadores usar de 1 a 120 letras ASCII, números, guiones o guiones bajos. Fechas en ISO 8601 con zona horaria.
- Conservar una cola de envío. Confirmar recepción con HTTP 200 y `success: true`. Ante errores de red o 5xx, reintentar con espera creciente, el mismo identificador y el mismo cuerpo. Ante un rechazo de validación o firma, revisar el motivo antes de reenviar.
- Si existen inscripciones anteriores aún vigentes que Astrea nunca recibió, acordar el envío inicial con los mismos identificadores y las autorizaciones correspondientes. La versión actual trata una inscripción repetida como duplicada. Reenviar el alta no actualiza coordenadas ni datos. Acordar por separado las correcciones y la retirada del permiso de ubicación sin retirar la inscripción.

### Inscripción ficticia con GPS

Ejemplo de inscripción comunitaria. Sustituir los datos de ejemplo en un entorno autorizado. No añadir campos fuera del esquema.

```json
{
  "schemaVersion": 1,
  "eventId": "evento-demo-001",
  "eventType": "draw.entry.created",
  "occurredAt": "2026-12-10T15:01:00Z",
  "draw": {
    "id": "sorteo-demo-001",
    "tenantId": "organizacion-demo",
    "title": "Sorteo comunitario de prueba",
    "prize": "Premio de ejemplo",
    "kind": "community_free",
    "paid": false,
    "entryPrice": 0,
    "currency": "COP"
  },
  "entry": {
    "id": "inscripcion-demo-001",
    "name": "Participante de prueba",
    "email": "prueba@example.invalid",
    "registeredAt": "2026-12-10T15:01:00Z",
    "delivery": {
      "address": {
        "countryCode": "CO",
        "department": "Cesar",
        "municipality": "Astrea",
        "line1": "Dirección de ejemplo"
      },
      "consent": {
        "accepted": true,
        "purpose": "reward_delivery",
        "policyVersion": "demo-1",
        "acceptedAt": "2026-12-10T15:00:00Z",
        "scopes": ["address", "location"]
      },
      "location": {
        "latitude": 9.5,
        "longitude": -74.0,
        "accuracyMeters": 18,
        "capturedAt": "2026-12-10T15:00:30Z",
        "source": "device_geolocation",
        "confirmedForDelivery": true
      }
    }
  },
  "consent": {
    "accepted": true,
    "purpose": "community_reward_draw",
    "policyVersion": "demo-1",
    "acceptedAt": "2026-12-10T14:59:00Z"
  }
}
```

Se requiere nombre y al menos un medio de contacto, `email` o `phone` de 8 a 15 dígitos. La dirección admite `neighborhood` e `instructions` opcionales. En el formulario, ofrecer **Usar mi ubicación para la entrega** y pedir que la persona confirme el lugar. La captura debe quedar entre la autorización de entrega y la inscripción. Si solo se autorizó una dirección escrita, omitir `location` y usar `scopes: ["address"]`. Si no se autorizó la entrega, omitir `delivery`. No inventar un punto ni usar el centro del municipio. No enviar documentos de identidad ni datos electorales.

### Retiro ficticio de una inscripción

```json
{
  "schemaVersion": 1,
  "eventId": "evento-demo-retiro-002",
  "eventType": "draw.entry.deleted",
  "occurredAt": "2026-12-10T16:00:00Z",
  "draw": {"id": "sorteo-demo-001", "tenantId": "organizacion-demo"},
  "entry": {"id": "inscripcion-demo-002"}
}
```

## 2. Ganadores y revisiones

Usar el mismo POST firmado de las inscripciones. Solo se procesa un resultado por sorteo y revisión. Una nueva revisión contiene el resultado completo y sustituye a la anterior.

```json
{
  "schemaVersion": 2,
  "eventId": "evento-demo-resultado-001",
  "eventType": "draw.results.published",
  "occurredAt": "2026-12-11T20:00:00Z",
  "draw": {"id": "sorteo-demo-001", "tenantId": "organizacion-demo"},
  "revision": 1,
  "status": "confirmed",
  "winners": [
    {
      "entryId": "inscripcion-demo-001",
      "prizeId": "premio-001",
      "prize": "Premio de ejemplo",
      "position": 1
    }
  ]
}
```

- `winners[].entryId` debe coincidir exactamente con `entry.id` de la inscripción original. El cruce se hace dentro de la misma organización y sorteo. No volver a enviar nombres, teléfonos, direcciones ni coordenadas en los resultados.
- Asignar un `prizeId` único y estable por unidad de premio, incluso cuando se entreguen varios premios iguales. Mantenerlo al sustituir a un ganador. No repetir el identificador dentro de la lista. Enviar la lista completa de ganadores confirmados, con cada premio y su posición. No incluir suplentes como ganadores. En caso de reemplazo o rectificación, enviar la lista completa corregida con un nuevo `eventId` y una `revision` mayor. Para anular el resultado, enviar `status: "cancelled"` y `winners: []`.
- Astrea ignora las revisiones antiguas. Una revisión repetida con otros ganadores se rechaza. Un resultado sin inscripción coincidente queda pendiente. Si llega antes de la primera inscripción, se mostrará tras validar el sorteo con la primera alta. Nunca se recuperan ubicaciones retiradas.
- Los comprobantes de entrega quedan en Astrea. Si se sustituye al ganador de un premio ya entregado, el comprobante se conserva para revisión y se bloquea una segunda entrega.

## 3. Prueba conjunta solicitada

Preparar datos ficticios en un entorno de prueba. Comprobar un ingreso con GPS, uno sin GPS, un reintento sin duplicados y un retiro. Probar dos premios, un ganador sin GPS y una sustitución. Verificar que una revisión antigua no restaure al ganador reemplazado.

Confirmar el procedimiento de activación, la fecha de prueba y el mecanismo de reenvío de eventos faltantes. No compartir secretos ni datos de participantes por chat.
