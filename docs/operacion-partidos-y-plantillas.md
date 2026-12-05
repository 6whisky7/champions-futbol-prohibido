# Operación de partidos y plantillas

## C01 · Pausa por gol

Un gol registrado durante un encuentro habilitado guarda el marcador y el instante de reanudación en la misma operación. El reloj de CFP permanece detenido 20 segundos. Administración, LIVE y OBS muestran la pausa y su cuenta regresiva. El público ve el estado de la última lectura cada 45 segundos durante el partido. El reloj continúa al llegar al instante guardado, aunque el navegador esté cerrado. Si el juego se reanuda antes, pulsa «Reanudar». Si el juego sigue detenido al terminar la celebración, pulsa «Pausar» durante la cuenta para convertirla en una pausa manual y pulsa «Reanudar» al retomar el juego.

Roblox y CFP tienen relojes separados. El propietario confirmó que Roblox detiene su reloj tras el gol y que puede coordinar la reanudación. El panel modifica exclusivamente el reloj de CFP. La pausa empieza cuando se registra el gol en CFP.

Un gol de oro o una diferencia de cuatro goles conservan su cierre inmediato. Restar un gol no crea ni reinicia una pausa. Las solicitudes repetidas reutilizan el recibo y una ventana desactualizada debe volver a leer la revisión.

La migración `20261203151000_goal_pause.sql` crea la habilitación privada por evento y mantiene las demás ediciones desactivadas. La activación se realiza por separado para la edición autorizada, con el evento bloqueado durante la operación y sin partidos en marcha. Para deshabilitarla, se retira únicamente la configuración de ese evento cuando no haya un partido en curso. Un reloj ya pausado conserva su instante de reanudación. OPT-01 aplica la duración de 20 segundos a nuevos goles mediante `20261204173100_opt01_goal_pause_twenty_seconds.sql`.

## C02, C04, C05 y C06 · Editar plantilla

Los equipos aprobados de la edición de tres titulares admiten hasta **cuatro suplentes** en administración. El formulario público conserva su configuración. La capacidad administrativa se valida en la base de datos. Para ajustar ese límite, versiona el mismo cambio en `cfp_private.approved_roster_capacity` y `approvedRosterSettings`, y vuelve a comprobar el límite del formulario público.

El editor indica el límite, diferencia los campos, permite intercambiar titulares y suplentes y conserva al capitán entre los titulares. Los integrantes se pueden editar cuando el equipo tiene un partido futuro habilitado. Un encuentro en marcha bloquea los cambios y un resultado previo conserva su alineación registrada. Los suplentes adicionales no cambian quién puede incorporarse una vez iniciado el partido.

«Revisar cambios» muestra las cuentas afectadas y la confirmación de capitán cuando corresponde. Usa «Confirmar y guardar · Ya verifiqué» después de comprobar todo lo indicado. Si te falta alguna comprobación, usa «Guardar con verificaciones pendientes». La base guarda todo en una operación versionada. Conserva las comprobaciones independientes y registra quién confirmó la edición, cuándo y qué cambió. Las comprobaciones anteriores de otras cuentas siguen pendientes si ya lo estaban.

La nota privada opcional sale del editor habitual. El historial conserva los registros previos y el backend sigue aceptando el motivo. Los flujos con motivo obligatorio conservan su confirmación.

## C03 · Evento activo en administración

Cuando hay una única edición oficial publicada, visible, iniciada y en la bandeja actual, las pantallas que necesitan un evento añaden su identificador a la URL. La elección explícita siempre prevalece. Si hay varias ediciones elegibles o ninguna, el panel conserva el selector. Cambiar de evento desde un partido lleva al calendario de la edición elegida.

## Ensayos

`scripts/verify-match-lineups.mjs` cubre capacidad, conservación de verificaciones, permisos, revisión concurrente y privacidad. `scripts/verify-goal-pause.mjs` cubre pausa, reanudación y sincronización con las proyecciones de marcador. Utiliza las bases locales con el prefijo esperado por cada script y aplica las dos migraciones antes del ensayo.
