# Auditoría de las fases 1 a 8 y preparación de publicación

## Estado de compatibilidad del torneo del 30 de noviembre de 2026

**CHAMPIONS FUTBOL PROHIBIDO X WHISKYZC** · `a48541f1-70d0-4c46-8c56-3b78e9c733d0`. La edición pública indica inicio el 30 de noviembre a las 8:00 p. m. y fin previsto el 6 de diciembre a las 8:00 p. m., hora de Costa Rica. El primer partido figura a las 8:10 p. m. [Página oficial de la edición](https://champions-futbol-prohibido.vercel.app/eventos/a48541f1-70d0-4c46-8c56-3b78e9c733d0)

La auditoría consultó el dominio público, Vercel y Supabase exclusivamente en lectura. Al observarla, la edición era oficial, publicada, con inscripciones cerradas, plantillas bloqueadas, formato de cuartos y sin eliminación en liguilla. Supabase devolvió ocho aprobadas y cuatro rechazadas, sin pendientes ni espera. El calendario tenía 16 cruces pendientes en cuatro jornadas, todos con fecha, sin parejas repetidas ni instantes de inicio duplicados. El cuadro de eliminatorias todavía no era público. Las tres API de OBS devolvieron HTTP 200 y el propietario figura verificado. Ninguna escritura de prueba usó este evento.

### Matriz de compatibilidad

| Elemento | Evidencia | Riesgo y protección |
| --- | --- | --- |
| Evento | Se comprobó el ID, estado, fechas, cupo y formato. El ensayo de migración parte de una edición sintética con el mismo perfil. | La edición usa el esquema histórico y la nueva interfaz requiere RPC pendientes. Desplegar código antes de migrar puede romper las lecturas. |
| Equipos | 8 aprobados para 8 plazas, 4 rechazados y cero pendientes en la lectura administrativa de agregados. | El ensayo conserva filas y estados. Toda prueba de escritura se hizo en bases aisladas. |
| Integrantes y privacidad | 26 integrantes públicos de Roblox, sin repetidos, sin escudos repetidos ni claves TikTok en la respuesta pública. RLS de eventos activa. | No se reprodujo la identidad de integrantes ni se abrió acceso al propietario en producción. El ensayo con roles reales se hizo con cuentas ficticias. |
| Calendario y horarios | 4 jornadas, 16 cruces fechados, sin duplicados. El ensayo comparó cada cruce e instante antes y después de las ocho migraciones. | La zona del dispositivo solo afecta presentación. Las mutaciones de programación y cierre se ensayaron aparte de producción. |
| Reglas | Sin configuración nueva en producción. Se usa el perfil histórico de cinco minutos, gol de oro y diferencia de cuatro. | La edición conserva su configuración histórica. Los cambios de visibilidad y ubicación de competiciones activas están bloqueados en el candidato. |
| Resultados y clasificación | Todos los partidos del torneo estaban pendientes en la consulta. Se preservó el historial original en el ensayo de actualización. | La tabla nueva cambia su presentación durante un partido controlado. Una clasificación cerrada se sigue leyendo de su instantánea oficial. |
| Eliminatorias | El cuadro del evento real aún no era público. Se probaron los cuatro formatos y los destinos oficiales con fixtures. | El cierre de jornada registra un acta. El cierre de liguilla y la confirmación de cuadro siguen siendo operaciones separadas. |
| LIVE y OBS | Las fuentes de marcador, tabla y cuadro respondieron. Las RPC de escritura para anónimo están denegadas. El evento no tenía ayudantes activos al consultar. | El nuevo cron todavía no existe en producción. Se ensayó en otra instancia local, con GoTrue/PostgREST reales y sin navegador abierto. |

**Decisión de publicación:** esperar al cierre deportivo del evento y a una ventana acordada con el propietario. El candidato local tiene pruebas repetibles. La autorización de la ventana, el respaldo verificable y la decisión de incorporar cambios a producción siguen pendientes.

## Código publicado y migraciones

Vercel confirmó `Production · Ready` para `76e44dd2e01b853716cacc8612fa4c748c43d6f5`, que coincidía con `origin/main`. Las ramas de fases 5–6 y 7–8 no tenían referencia remota. Supabase registraba 16 migraciones anteriores, hasta `20261116185239`. `pg_cron` estaba instalado y el trabajo `cfp-match-clocks` no figuraba.

| Orden | Migración pendiente | Dependencia o alcance |
| --- | --- | --- |
| 1 | `20261130185959_event_competition_setup.sql` | Configuración de evento y calendarios variables. |
| 2 | `20261130190000_atomic_round_and_eligibility.sql` | Revisión atómica, elegibilidad e historial. |
| 3 | `20261130200000_dynamic_rosters.sql` | Plantillas y proyecciones explícitas. |
| 4 | `20261130201000_smart_schedule.sql` | Salas, intervalos, conflictos y reintentos. |
| 5 | `20261130210000_match_clock.sql` | Control, recibos y trabajador de partidos. |
| 6 | `20261130211000_live_standings.sql` | Clasificación única y lecturas sincronizadas. |
| 7 | `20261130220000_event_management.sql` | Visibilidad, archivo, papelera y duplicación con auditoría. |
| 8 | `20261130221000_rounds_and_home.sql` | Cierre de jornada y selección pública de portada. |

La instancia local estándar carecía de la función de plataforma `public.rls_auto_enable()` que espera una migración histórica. Se verificó que existe en producción y se reprodujo el requisito en la pila aislada con una preparación externa. Los archivos previos ajenos permanecen excluidos. La aplicación usa nuevas RPC después de las migraciones y mantiene las firmas de las RPC anteriores. Los valores por defecto de las nuevas columnas no cambian la visibilidad de una edición existente.

## Ensayos

- TypeScript, ESLint, comprobación de los escudos, trofeo y biblioteca de campeones, y compilación de producción.
- PostgreSQL aislado y ensayo temporal de actualización de las ocho migraciones sobre un calendario histórico sintético. Se compararon filas de edición, solicitudes, integrantes, equipos, calendario, horarios e historial.
- Regresiones de configuración, inscripciones, plantillas, solicitudes, reservas, lista de espera, privacidad, horarios, revisión atómica, liguilla, eliminatorias y LIVE. Liga con 8, 10 y 12 equipos, octavos con 16, repesca con 24 y dieciseisavos con 32. Cierre, gol de oro, última oportunidad, ruleta y campeón en datos ficticios.
- GoTrue y PostgREST reales en Docker local. Se verificaron credenciales ficticias, cookies de Next, propietario, ajeno, ayudante asignado/no asignado, RLS y puertas privadas de web/API. El cron de la pila cerró un partido sin navegador y registró exactamente una resolución. Esto prueba el flujo en la infraestructura local, sin escribir en el Supabase publicado. La entrega de correo y el callback del dominio publicado se reservan para la ventana autorizada.
- Playwright y Edge en 320, 390, 768, 1366 y 1440 px. Se comprobó la portada dinámica, la zona del visitante, el cierre, las fuentes OBS y las operaciones administrativas. Axe no reportó infracciones en las tres superficies nuevas inspeccionadas. La prueba de inscripción adaptada a tres pasos pasó 15 escenarios, con Edge, vista táctil Android simulada y WebKit. También se comprobaron seis rutas de competición y control y se repitió la ruleta con dos espectadores. Las capturas están fuera del repositorio.
- Dos peticiones simultáneas de cierre vía PostgREST devolvieron el mismo acta y guardaron una única fila. La prueba de exportación confirmó el PNG de campeón a 1080 × 1920, el PNG de resultado a 1200 × 630 y la hora UTC en ICS.
- La portada cambió de estado sin recarga y recuperó la lectura al reconectar. Las transiciones observadas tardaron hasta 6,3 s en loopback. El mayor cuerpo de portada del recorrido fue 1999 bytes. En 48 peticiones por ruta y hasta 12 simultáneas, el p95 local fue 64 ms en portada, 31 ms en el feed de clasificación y 26 ms en OBS. Estas cifras no estiman latencia pública ni capacidad de producción.
- La prueba de navegador identificó un desbordamiento en la convocatoria LIVE a 320 px y se corrigió. El navegador del formulario todavía esperaba la interfaz anterior a los tres pasos. Se actualizó el recorrido y volvió a pasar con validación, reintentos, firma y recepción.

## Orden recomendado al tener autorización

1. Confirmar el cierre deportivo del evento, la ausencia de encuentros o inscripciones en curso y la ventana autorizada por el propietario. Inventariar los commits de base `319ba7a`, `4f70e81`, `8eb7606` y el candidato de esta rama. Volver a comparar el SHA con `origin/main`.
2. Obtener un respaldo verificado y probar su restauración en un entorno separado. Validar el inventario de migraciones, el requisito de RLS de plataforma, los permisos y la configuración de correo, cookies y Cron. Probar primero un entorno equivalente contra la versión publicada y el candidato.
3. Preparar PR y comprobar CI. En la ventana acordada, aplicar únicamente las migraciones pendientes en el orden anterior y comprobar que la versión publicada sigue leyendo el calendario, la clasificación previa y las fuentes OBS durante el cambio. La aplicación nueva se publica cuando el API de base y sus permisos estén disponibles.
4. Comprobar el SHA exacto en Vercel Production Ready, portada, rutas de evento, permisos, exportaciones y estado del trabajo Cron. Confirmar que ningún calendario, resultado o portal de inscripción de ediciones anteriores cambió durante la actualización.
5. Ante un fallo, revertir el código de Vercel al despliegue anterior, detener cambios adicionales y revisar Cron y permisos. La reversión de Vercel no revierte SQL. Conservar las tablas aditivas y corregir hacia delante. Si ya existen ediciones ocultas o privadas, comprobar su acceso también con el código anterior. Una edición no listada puede quedar temporalmente inaccesible desde la web anterior, que consulta la tabla pública. Restaurar una copia exigiría reconciliar escrituras realizadas desde el respaldo antes de decidir. [Reversión en Vercel](https://vercel.com/docs/instant-rollback) · [Supabase Cron](https://supabase.com/docs/guides/cron)


## Git y evidencias

La rama local es `feat/home-admin-phases-7-8`. Para ver el SHA y el inventario exactos ejecuta `git show --stat --oneline HEAD` en el repositorio. El trabajo local excluye archivos de evidencia ajenos, credenciales y la migración local previa sin seguimiento. No se hizo push, integración ni despliegue y todas las mutaciones fueron ensayos locales.
