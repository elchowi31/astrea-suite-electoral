# Sorteos gratuitos: ubicación con un botón y mapa de participantes

Complementa [sorteapp-wellbeing-integration.md](sorteapp-wellbeing-integration.md).

## Cómo llega la ubicación

1. La persona se inscribe en el formulario público de SorteApp. Ese formulario usa `integrations/sorteapp/RewardDeliveryFields.tsx`.
2. Marca la autorización de entrega y pulsa **📍 Usar mi ubicación**. El navegador pide permiso una vez y toma una sola lectura (sin seguimiento continuo, `maximumAge: 0`, 15 s de espera).
3. Confirma que está en el lugar donde quiere recibir el regalo. Ya no tiene que escribir la dirección; puede agregarla como apoyo. Si niega el permiso o el GPS falla, se abre la dirección escrita.
4. El servidor de SorteApp envía el aviso firmado a `/api/integrations/sorteapp/reward-entries`. Astrea valida firma, organización, consentimiento y coordenadas y guarda la inscripción.

## Dónde se ve

**Sorteos gratuitos** (administrador global) › **Ver todos en el mapa**:

- Un color por sorteo (hasta los 25 más recientes, 200 inscripciones por sorteo).
- Filtros por sorteo y por fecha de inscripción.
- Conteo de inscripciones, cuántas están en el mapa, cuántas solo tienen dirección escrita y cuántas no tienen lugar de entrega.
- Al tocar un punto se abre la ficha: nombre, contacto, sorteo, fechas, precisión y **Cómo llegar · Google Maps**.

El mapa de cada sorteo («Ver mapa de entregas») sigue disponible junto a la tabla de inscritos.

Los sorteos **no** aparecen en Ubicaciones ni se cruzan con encuestas, líderes o votantes: la autorización que firma la persona dice que sus datos no se usan con fines electorales ni de publicidad. La coordenada se guarda exacta porque su único fin es llevar el regalo.

## Base de datos (Firestore)

```
organizaciones/{tenantId}
sorteos_bienestar/{sha256(drawId)}                      ← un documento por sorteo
  id, tenantId, source:'sorteapp', sourceDrawHash, name, prize,
  kind:'employee_wellbeing_free', paid:false, entryPrice:0, currency:'COP',
  startsAt?, endsAt?, createdAt, updatedAt
  └─ participantes/{sha256(drawId:entryId)}             ← una inscripción
       id, tenantId, drawId, source, kind, paid, entryPrice, currency,
       participant {name, email?, phone?},
       consent {accepted, purpose:'employee_reward_draw', policyVersion, acceptedAt},
       registeredAt, receivedAt,
       delivery? {
         address? {countryCode:'CO', department, municipality, line1, neighborhood?, instructions?},
         consent {accepted, purpose:'reward_delivery', policyVersion, acceptedAt, scopes:['address'|'location']},
         location? {latitude, longitude, accuracyMeters, capturedAt, source:'device_geolocation', confirmedForDelivery:true}
       }
       — retiro: se reemplaza por {id, tenantId, drawId, source, kind, status:'withdrawn', withdrawnAt}
integraciones_sorteapp_eventos/{sha256(eventId)}        ← recibo técnico e idempotencia
  id, source, eventType, tenantId, drawId, entryKey, outcome, receivedAt
```

- Escribe solo el receptor servidor a servidor (federación OIDC de Vercel). Lee solo el administrador global (`platformAdmin` en `firestore.rules`).
- Cada sorteo e inscripción lleva `tenantId`; la vista filtra por la organización activa.
- Al retirar una inscripción se borran nombre, contacto, dirección y ubicación.

## Archivos

- `src/lib/rewardDelivery.ts`: contrato de entrega, captura de ubicación y textos.
- `src/lib/rewardDrawMap.ts`: puntos, colores, filtros y conteos del mapa.
- `src/components/RewardDrawsMap.tsx`: mapa de todos los sorteos con ficha.
- `src/components/RewardDeliveryPanel.tsx`: mapa y ficha de un sorteo.
- `src/server/sorteappRewards.ts`: validación del aviso (dirección opcional si llega ubicación).
- `integrations/sorteapp/RewardDeliveryFields.tsx`: bloque para el formulario de SorteApp.
- Pruebas: `tests/rewardDrawMap.test.ts`, `tests/rewardDelivery.test.ts`, `tests/sorteappRewards.test.ts`.

## Pendiente fuera de Astrea

SorteApp debe copiar la nueva versión de `RewardDeliveryFields.tsx` y enviar `entry.delivery` en su aviso. Mientras no lo haga, las inscripciones siguen llegando sin lugar de entrega.
