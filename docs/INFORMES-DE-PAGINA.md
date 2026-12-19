# Informes de la vista actual

En la cabecera de la sesión, abra **Informes**. En el mapa, el menú está dentro de la barra del mapa. Las opciones se habilitan cuando se ha identificado la organización activa.

1. **Informe gerencial** genera un Word editable con los indicadores, las gráficas disponibles y las tablas con bordes. Las tablas anchas se dividen en bloques que repiten la primera columna.
2. **Descargar datos** genera un Excel con los datos del segmento consultado. El filtro se aplica antes de la paginación. En Encuestas se conserva también el botón de Excel agregado.
3. **Imprimir** abre el cuadro de impresión del navegador con el contenido del informe. Se puede elegir una impresora o guardar en PDF si el navegador lo permite.

Los archivos identifican a **Astrea Suite Electoral**, la organización y la fecha y hora de Bogotá. Word lleva la firma en el pie de página. Excel contiene una hoja **Firma de la plataforma**. Al imprimir se incluye la firma al final del informe. La firma institucional indica procedencia y no acredita la integridad de un archivo editado ni incluye certificado digital.

## Alcance

El informe refleja la selección disponible en la vista al generarlo. Cuando el módulo trabaja con datos de prueba se indica en el archivo. Los módulos con información reservada pueden entregar únicamente totales o datos agrupados. Una ficha en edición o una pantalla sin resultados puede requerir volver a la consulta para generar el informe.

La descarga se prepara en el dispositivo. No se solicitan permisos de lectura adicionales. Los respaldos técnicos y las plantillas de intercambio conservan sus propios formatos.

## Cómo integrar una vista

El componente de resultados registra su consulta con `usePageReport`. Se deben usar los mismos registros autorizados y filtros de la pantalla antes de paginar. Seleccionar las columnas de forma explícita y excluir campos privados, credenciales, textos libres y coordenadas precisas. En pantallas anidadas, dar prioridad al detalle activo y desactivar las fuentes que queden ocultas.

Las tres opciones usan el mismo modelo. Las gráficas comparan valores de igual unidad. Si hay más de diez categorías, las gráficas generales muestran los diez valores mayores y la tabla conserva el detalle. Para comprobar un módulo, cambiar los filtros y la organización, verificar los tres formatos y repetir el recorrido en móvil y escritorio.
