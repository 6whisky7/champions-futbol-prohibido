# Inscripciones y calendario de CFP

La rama `feat/registration-calendar-phases-3-4` parte de `319ba7a`. La entrega queda para revisión local. Las escrituras de prueba y los cambios de política de demostración se limitan a PostgreSQL en loopback.

## Inscripciones y equipos

- El asistente conserva los campos en memoria al cambiar de paso. La galería muestra miniaturas y disponibilidad del evento. La reserva se verifica en la base al enviar. La espera sigue sin reservar escudo, número de plazas ni cuentas.
- La configuración del evento determina titulares, suplentes, máximo inscrito y mínimo declarado para comenzar. Se admiten hasta 50 integrantes registrados dentro del límite firmado de 6000 bytes. Esta capacidad pertenece al registro de CFP. El organizador debe comprobar por separado cuántos pueden jugar en su sala.
- El capitán pertenece a los titulares. Roblox y TikTok siguen validados por integrante. Los participantes pueden marcar un número privado. El seguimiento de Whisky, La Chapizza y la amistad en Roblox permanecen como requisitos. Kick se ofrece como apoyo voluntario.
- Los cambios de plantilla del evento se bloquean después de recibir solicitudes. El propietario puede editar el equipo con inscripciones cerradas hasta que confirme la liguilla. Un cambio de cuenta o capitán conserva las verificaciones aplicables y devuelve a revisión cuando corresponde. La operación registra antes, después, actor, fecha, motivo y versión. Si cambió un participante aprobado en un sorteo pendiente, se requiere regenerar y revisar el calendario.
- Los equipos fijados se conservan. Tras confirmar la liguilla, la ficha permanece disponible y las sustituciones quedan bloqueadas para preservar el vínculo con los resultados. TikTok, números e historial permanecen privados.

## Jornadas y reprogramaciones

- Se reutiliza el sorteo circular con aprobados pares y la modalidad elegida. Las jornadas, rivales y corte mantienen la política deportiva de la edición.
- La propuesta distribuye partidos entre salas, utiliza la duración reglamentaria más preparación como bloque estimado y respeta el mínimo entre inicios distintos. El panel permite ajustar fechas y salas antes de confirmar.
- La RPC del guardado atómico comparte revisión y bloqueo por evento con las acciones de competición. La programación valida intervalo, fechas, salas, simultaneidad y solapes del mismo equipo. El lote debe contener todos los encuentros sin resolver de la jornada. La reprogramación individual usa la misma RPC con motivo y clave de reintento.
- Los horarios administrativos usan Costa Rica. El calendario público usa la zona del dispositivo y conserva los instantes en ICS. Los visitantes pueden filtrar por equipo. Las reprogramaciones indican su estado y conservan fechas y salas anteriores en el historial.
- La duración configurada sirve para planificar. La aplicación aún no ejecuta reglas adicionales como Última oportunidad ni cambia el criterio vigente de misericordia.

## Migraciones y comprobaciones

Aplicar solo tras aprobación, de forma coordinada con las migraciones de fases 1 y 2 si el entorno aún no las tiene. Secuencia de esta entrega:

1. `20261130200000_dynamic_rosters.sql` para plantillas, proyecciones por rol, versiones y edición privada.
2. `20261130201000_smart_schedule.sql` para salas, ocupación estimada y validación transaccional de horarios.

Las migraciones conservan las solicitudes originales y los horarios históricos. Los partidos anteriores con sala desconocida mantienen ese dato y se consideran en sala 1 para detectar choques. [Documentación de funciones de Supabase](https://supabase.com/docs/guides/database/functions)

Pruebas repetibles con `npm run check`, `npm run build`, `node scripts/verify-event-setup.mjs` y los scripts `verify-registration-calendar.mjs`, `verify-atomic-round.mjs`, `registration-concurrency.mjs`, `verify-submission-limits.mjs` y regresiones de liga/cuadro, con `CFP_TEST_DIR` en el entorno local de pruebas.

La demostración de este PC se recupera con `node C:/Users/XT/Projects/cfp-fases-3-4-local/launch.mjs`. Usa registro firmado y PostgreSQL real. Auth y el transporte REST son simulados. El escenario de demostración contiene exclusivamente datos ficticios.
