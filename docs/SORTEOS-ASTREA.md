# Sorteos comunitarios en Astrea

## Crear y compartir

1. En administración global abra **Otros proyectos → Sorteos gratuitos → Crear sorteo comunitario**.
2. Elija la organización activa, escriba el nombre del sorteo, el premio por persona y la cantidad de ganadores. La versión inicial admite de 1 a 100 unidades del mismo premio.
3. Pulse **Crear y obtener enlace**. Se abre la inscripción. **Abrir formulario** muestra la vista de los participantes. **Copiar enlace** permite distribuirlo por el canal que elija. Astrea no envía mensajes.
4. El enlace público no exige una cuenta ni muestra la lista. Se admite una inscripción por celular colombiano por sorteo. El formulario registra el nombre, celular y autorización. El teléfono es declarado y no se verifica mediante SMS.
5. La nueva inscripción requiere un lugar de entrega. Al autorizar el uso y pulsar **Enviar dirección** el navegador solicita una posición puntual y envía la inscripción. Si la persona prefiere otro lugar o falla el GPS, puede escribir municipio y dirección o referencia. Una dirección escrita queda en la ficha sin generar un marcador inventado. Al terminar debe conservar su comprobante privado.

El formulario público de producción abre en `https://sorteos-comunitarios-astrea.vercel.app/sorteos/…`. Tiene página y vista previa independientes del panel. El enlace no incluye comprobantes ni datos personales.

## Editar un sorteo y buscar los números

En **Otros proyectos → Sorteos gratuitos**, seleccione la actividad y pulse **Editar sorteo**. El administrador global puede corregir el título y el premio y definir la cantidad de ganadores antes de sortear o cancelar. Para entregar un kit a una sola persona, incluya todos los artículos en el premio y deje un ganador. **Guardar cambios** mantiene las inscripciones, el organizador, la organización interna y los enlaces compartidos. Puede añadir un segundo enlace corto una sola vez. La edición en Astrea no modifica la página externa de Sorteapp.

En **Personas inscritas**, elija **Orden → Por número**. La búsqueda acepta número, celular, nombre o municipio. **Ver ficha** muestra el contacto disponible. Cada número identifica una inscripción dentro del mismo sorteo, independientemente del orden de la lista. El servidor asigna números aleatorios sin repetir del **0001** al **9999**, incluidos los registros de Sorteapp del sorteo continuado. El comprobante privado y la posición del premio son distintos del número de participación. El formulario muestra el número al confirmar una inscripción nueva. Los inscritos previos se numeran en Astrea sin tener que volver a registrarse.

## Continuar un sorteo de Sorteapp

En un sorteo gratuito sin resultados ni avisos pendientes, **Continuar en Astrea** permite definir un organizador responsable, título y final del enlace. Confirme que corresponde a un único premio. El tablero conserva el identificador, la organización interna, todas las altas anteriores y sus autorizaciones originales. La operación admite hasta 498 celulares previos sin repetición. La administración del resultado pasa a Astrea. No realice otro sorteo en Sorteapp.

Comparta el nuevo enlace. El enlace anterior sigue bajo el control de Sorteapp. Los avisos firmados de inscripción se aceptan hasta el cierre y los retiros continúan disponibles. Si ambos canales aportan el mismo celular colombiano se evita una nueva inscripción. Una inscripción externa sin celular no se puede comprobar por este método.

## Sorteo en vivo

En **Editar sorteo**, indique fecha y hora de Colombia. El enlace público muestra la fecha y permite entrar en **Ver sorteo en vivo**. Al completar su inscripción cada persona recibe un número. La animación presenta el número registrado. **Ensayar sorteo** muestra una secuencia ficticia solo en la pantalla del administrador, sin modificar el sorteo.

El administrador debe cerrar inscripciones y pulsar **Iniciar sorteo en vivo** cuando llegue la hora. Al confirmar, el servidor selecciona al azar una sola vez entre los inscritos activos y bloquea los cambios. Cada pulsación de **Revelar cifra** publica un dígito. Se requieren cuatro pulsaciones por ganador. Una reconexión recupera el avance. Al terminar se habilitan los ganadores y las entregas. La sala pública solo muestra las cifras reveladas. Los datos personales se mantienen en el tablero del administrador.

## Si se agota la cuota al continuar un sorteo

Ante un rechazo explícito por cuota diaria de escritura en la activación, el servidor puede conservar temporalmente una sola continuación en Vercel Blob privado. Requiere `BLOB_READ_WRITE_TOKEN` de un almacén privado, `DRAW_QUEUE_KEY` de 32 bytes hexadecimales y `CRON_SECRET`, exclusivos de producción. No rotar la clave de cifrado ni desconectar el almacén mientras haya pendientes.

La cola cifrada admite 650 inscripciones nuevas. El tablero y el mapa consultan cada 45 segundos mientras son visibles. Se bloquea el sorteo hasta completar la sincronización. El servidor la reintenta al consultar el formulario o tablero después de 15 minutos y una vez al día en la hora programada de las 09 UTC. El primer lote confirma la activación y los demás conservan los comprobantes y fechas originales. El archivo temporal se elimina de forma condicional después de confirmar la última inscripción. Si aparece un conflicto de datos, revisar la cola antes de realizar el sorteo. Esta contingencia no reemplaza la disponibilidad de lectura de Firestore ni aplica al resto de módulos.

## Tablero, mapa y entrega

- **Todos** muestra los inscritos, incluso sin ubicación. Use **Ver mapa de entregas** o **Territorio y campo → Mapa territorial → Sorteos**. Los botones **Satelital HD**, **Calles** y **Google Maps** cambian el fondo del mapa. La resolución depende de la zona y del proveedor. Las opciones que consultan imágenes necesitan conexión.
- Pulse **Cerrar inscripciones**. Puede reabrirlas antes de sortear. Al pulsar **Iniciar sorteo en vivo**, revise el total y confirme. El servidor elige al azar sin reemplazo. No intervienen las ubicaciones ni la incorporación al equipo. El resultado es definitivo. La cancelación previa también es definitiva.
- El mapa distingue a los participantes en violeta, ganadores pendientes en dorado y entregas en verde. Naranja indica revisión. En la lista use **Gestionar entrega → Registrar entrega → Confirmar entrega**. La referencia de entrega es opcional.
- La administración debe comunicar el resultado y coordinar la entrega. El formulario público no publica datos de los ganadores.

## Puntos y reconocimientos por invitación

Al inscribirse se genera una boleta y un enlace personal. **Copiar mi enlace para invitar** comparte solamente la invitación. Para volver al marcador, use **Ya me inscribí** en el formulario con el comprobante privado. El administrador también puede recuperar un enlace personal desde **Ver ficha**, incluso en una boleta anterior de Sorteapp.

Cada nueva inscripción directa y aceptada por ese enlace suma un punto. Abrirlo, duplicar un celular o invitar indirectamente no suma. Un registro válido comprueba una inscripción por celular declarado, sin verificación por SMS. Los puntos no generan boletas ni dependen de una campaña.

Por defecto hay un reconocimiento al llegar a 10 puntos y otro cada 5 adicionales. Con 20 puntos hay tres reconocimientos. Antes del primer punto el administrador puede cambiar las metas y describir la recompensa inicial y la adicional desde **Editar sorteo → Puntos y reconocimientos**. Después se conservan las condiciones. Use **Orden → Más puntos → Ver ficha → Registrar entrega de reconocimiento**. Cada nivel tiene su propia confirmación. Las entregas son manuales e independientes del kit.

## Incorporación al equipo

En un sorteo propio, la estadística equivale a **100 × altas confirmadas con referencia voluntaria / inscripciones del sorteo**. Sin inscripciones aparece un guion. No se intenta identificar integrantes por su teléfono, dirección o cercanía geográfica.

La persona que se incorporó posteriormente, con una cuenta de equipo activa en la misma organización, puede entrar por su menú de cuenta a **Mi perfil y acceso → Referencia voluntaria de un sorteo de Astrea**. Debe pegar su comprobante, autorizar el uso estadístico y confirmar. La referencia no crea la cuenta ni afecta la posibilidad de ganar. Se cuenta una vez por comprobante y cuenta dentro del sorteo. Es una medida histórica de incorporaciones declaradas, no de permanencia ni de causalidad. En sorteos continuados, el denominador incluye la lista activa completa. Solo las altas desde el formulario propio emiten comprobantes para una posible referencia voluntaria posterior.

En **Conversión al equipo → Crear enlace de invitación por líder**, seleccione un líder de la organización del sorteo. Este enlace guarda la referencia de origen en el comprobante privado. Es distinto del enlace de puntos de una boleta. No se pasa la lista de participantes a la campaña.

Al crear la cuenta desde **Usuarios y accesos**, registre el **Líder que gestionó el alta** cuando se conozca. La auditoría conserva ese dato aunque cambie el líder asignado. Solo cuando el titular aporta su comprobante con autorización se incluyen en **Línea de tiempo por líder** los días de inscripción, alta y confirmación en Colombia. Los grupos distinguen el mismo líder, otro líder, inscripciones sin enlace de líder y altas sin líder registrado. Una fecha previa y un comprobante voluntario no demuestran causalidad.

Las inscripciones residen en `sorteos_bienestar`, los accesos en `usuarios` y las estadísticas autorizadas en `estadisticas_incorporacion`. Las nuevas estadísticas excluyen el nombre, contacto, ubicación, boleta e identificador de cuenta. Hay dos controles de duplicados separados, por cuenta y comprobante, con resúmenes autenticados. La interfaz administrativa es global. Conserve estable la variable de servidor `DRAW_INVITATION_KEY` de 32 bytes en hexadecimal. No incluirla en el cliente ni en archivos versionados.

## Puntos de referencia de líderes

En **Mapa territorial → Equipos** busque al líder y pulse **Ubicar líder** o **Editar ubicación**. Elija un punto tocando el mapa, escriba ambas coordenadas o use **Usar mi ubicación GPS** solo si el dispositivo se encuentra en el lugar a registrar. Confirme con **Guardar ubicación**. El GPS del dispositivo obtiene una posición puntual. Un reporte de recorrido activo conserva su prioridad en la vista de seguimiento.

**Nuevo líder** también admite estas opciones y puede guardarse sin punto. En **Mi perfil y acceso**, un líder con cuenta activa de líder veredal puede editar su referencia si tiene una ficha única vinculada por su correo dentro de la misma organización y coincide la asignación, cuando exista.
