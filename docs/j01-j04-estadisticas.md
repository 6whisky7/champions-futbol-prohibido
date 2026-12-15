# J01–J04 · Estadísticas de partido

Piloto local encima de J00. La migración 20261212210000_match_statistics.sql es aditiva y no habilita ediciones. No ejecutar en producción como parte de la prueba. Usar un esquema desechable con las migraciones en orden y el contrato de Auth del proyecto.

## Encender y volver atrás

En una sesión local de mantenimiento, con la variable evento_local apuntando a un torneo ficticio y sin relojes activos, ejecutar una de estas acciones.

    select cfp_private.stats_enable(:'evento_local'::uuid,true);
    select cfp_private.stats_enable(:'evento_local'::uuid,false);

La primera activa también J00. La segunda deja J00 operativo y preserva actas y estadísticas. El intento hereda su capacidad al nacer. No se modifica un reloj anterior ni se reconstruyen goles a partir de marcadores. Para retroceder a una interfaz previa, cerrar los intentos, desactivar y mantener las tablas de datos y auditoría. No eliminar la migración. Antes de cualquier despliegue ensayar la instalación sobre una copia desechable con las versiones exactas de PostgREST y Supabase Auth.

## Escritura

- El propietario prepara dos lados, confirma la sala e inicia. Se conservan cuenta de 10 segundos, plantillas, reservas y condiciones de juego. Se descartan borradores anteriores del selector usando otro espacio de claves. Las posiciones no intervienen en las estadísticas.
- cfp_control_match conserva su bloqueo por edición, su recibo y el marcador único. El cambio del reloj y el hecho pendiente forman una transacción. La migración comprueba los puntos de inserción de las funciones precedentes y se detiene si el contrato cambia. El instante de la captura y la reanudación automática se calculan desde el mismo tiempo de servidor. En ediciones con pausa habilitada los intentos del piloto usan 30 segundos. Las otras ediciones conservan su comportamiento.
- Cada gol tiene UUID, lado, equipo, tiempo de servidor, vencimiento, milisegundos deportivos, periodo, revisión y ordinal dentro de la participación del intento. El orden de la lista resuelve coincidencias. La corrección J00 reconstruye los estados sin cambiar ordinales. Los vínculos incompatibles se marcan y no cuentan como confirmados.
- cfp_stats_command exige propietario, revisión de reloj, participación y estadísticas, intento actual y clave de operación. Las repeticiones idénticas devuelven el recibo, las distintas fallan. El navegador recupera por cfp_j00_receipt. Una operación sin respuesta requiere consultar el recibo y una nueva confirmación si no consta. Borradores de selección y TAB por pestaña con caducidad de 30 minutos al leer. Si el navegador impide almacenar, la edición actual solo se conserva en memoria.
- credit modifica el vínculo, remove identifica la anotación exacta y solicita la resta al control existente. Tras el cierre, corregir resultados únicamente con el procedimiento oficial. Si la cuenta no concuerda, se retira el detalle público y se requiere revisión. Los intentos administrativos, cancelados o repetidos no se mezclan. El historial privado guarda la versión anterior.
- tab sustituye los totales de todos los participantes de un intento terminado. Vacío y cero son distintos. Cada pase vinculado ocupa un gol. stats_fit busca caminos alternantes entre las demandas sin vínculo y los goles compatibles restantes. No persiste ninguna asignación hipotética. No se aceptan autoasistencias, goles sin pase confirmado como plazas libres, reclamaciones incompatibles ni totales inferiores a los vínculos. El cambio de un pase anterior deja pendiente su total afectado. Las paradas se guardan como enteros no negativos, sin límite ligado al marcador.
- mvp acepta un participante de cualquier lado o un valor pendiente. Cambiar un MVP existente exige motivo. No existe cálculo automático.

## Lectura y rendimiento

El panel y LIVE de propietario reutilizan las proyecciones de J00. LIVE recibe actas abiertas sin la cronología completa de presencia. Las escrituras producen una actualización puntual. No hay sondeo por segundo ni por persona. La ficha pública solo recibe goles ordenados con lado, acumulado, tiempo deportivo, nombres confirmados y estado sin asistencia. Ningún total TAB reemplaza un vínculo. Los motivos y borradores no se publican. OBS mantiene su contrato. Las tablas nuevas tienen RLS y permisos directos revocados.

## Verificación local

Usar CFP_TEST_DIR con pg, la conexión de pruebas en 127.0.0.1 puerto 55439, base con prefijo cfp_fases_7_8_astra2 y usuarios ficticios de J00. Las pruebas deportivas usan transacciones revertidas.

    node scripts/verify-j00.mjs
    node scripts/verify-j00-rounds.mjs
    node scripts/verify-stats.mjs
    node scripts/verify-stats-edges.mjs

Los casos en cero se comprueban sin convertir un empate en un final válido. Se conserva la regla vigente de desempate. El cartel se distribuye como estudio aislado. No hay integración de cuentas, rankings ni funciones deportivas posteriores.
