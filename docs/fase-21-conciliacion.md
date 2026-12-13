# Fase 2.1 · Conciliación y ficha en vivo

Trabajo local desde 2f772b4. Requiere 20261213045753_reconcile_match_stats.sql después de J00–J04. No hay activación automática ni relleno de partidos previos. Mantener la activación explícita por edición. No aplicar a un entorno oficial durante la revisión.

## Flujo y seguridad

La vía anterior bloqueaba correctamente la edición, pero no permitía regresar al estado normal sin alterar el resultado. La nueva opción del propietario llama al mismo cfp_stats_command. Se conservan bloqueo por edición, dueño, reloj, identidad del intento, revisiones de J00 y estadísticas, recibo y huella del comando. La función privada comprueba también que la sesión siga presente donde existe auth.sessions. La comprobación corresponde a nuevas reparaciones. No sustituye la revisión pendiente de otras RPC.

- Si el último intento terminó con un resultado deportivo y emparejamiento compatible, la ficha administrativa compara el acta con los goles oficiales y su revisión. En revisión el público recibe un aviso, sin jugadas incompatibles. Una resolución administrativa no se puede conciliar como juego deportivo.
- Cada cambio exige motivo. Seleccionar un gol excedente por identificador permite retirarlo o pasarlo al otro lado si faltan goles allí. El traslado conserva instante y secuencia, cambia la identidad de equipo y quita autor, asistencia y declaración de gol sin pase. El total TAB de quien pierde un pase vinculado pasa a pendiente. Se conservan paradas y MVP. Se comprueban los restantes totales con el validador conjunto de J02.
- Añadir exige evidencia e instante deportivo fiable dentro del intento. Se ordena por milisegundos y se usa el último estado anterior de participación. No se aceptan coincidencias exactas con otra anotación, un movimiento o el límite reglamentario. Dejar pendiente si no se conoce el orden. Nunca se asignan nombres por deducción.
- Solo se acepta una jugada que reduzca la suma de discrepancias absolutas. Se conserva cada avance en la auditoría privada con actor, fecha, motivo, intento, revisiones, antes y después. El cierre es automático solo con igualdad por ambos lados. Se puede dejar pendiente sin guardar la selección actual. Ninguna reparación escribe en el calendario, reloj, tabla ni cuadro.

## Actualización

La ficha consulta cfp_match_panel_poll, sin bandera de administrador. Comprueba visibilidad y devuelve una huella ETag o la proyección pública existente. Los cambios de control, intento, participación, estadísticas, competición y contexto invalidan la respuesta. Se renueva además cada 45 segundos para información secundaria. El encabezado no-store evita conservar respuestas en cachés públicas.

Se mantienen pausas de sondeo al ocultar o desconectar, una lectura simultánea por componente, revalidación al volver, tiempo de servidor y rechazo de revisiones antiguas. El temporizador de presentación no emite peticiones. El cambio se limita a la ficha individual. No se habilitaron canales nuevos para LIVE ni OBS.

## Ensayo

Usar una instalación desechable con migraciones ordenadas. En PostgreSQL aislado, scripts/verify-stats-repair.mjs espera CFP_TEST_DIR con el contrato de scripts/knockout-fixture.mjs, base cfp_fases_7_8_astra21* y usuarios ficticios. Los casos se revierten. Ejecutar además las pruebas de J00, estadísticas y bordes, tipos, lint, recursos, compilación y navegador. La prueba de Auth y PostgREST usa una pila local separada y usuarios generados.

No se alteraron las decisiones deportivas sobre llegadas ni las confirmaciones de sala. Los cinco expedientes históricos pendientes, la producción, los carteles y J05–J06 siguen fuera del cambio.
