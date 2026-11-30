# Configuración del torneo y asistente

Alcance de la rama `feat/event-setup-phases-1-2`. Integra las fases 1 y 2 del encargo posterior a la auditoría. Las pruebas se ejecutan en un entorno aislado. La revisión del propietario precede a cualquier push, integración, despliegue o migración remota.

Las fases posteriores amplían las plantillas admitidas y la programación. Consulta [la continuación](fases-3-4.md).

## Configuración por edición

El asistente de alta y edición utiliza siete pasos dentro de la administración de CFP. Conserva los campos al cambiar de paso y muestra una revisión explícita antes del envío. Al crear una edición, las inscripciones quedan cerradas. La apertura desde el editor requiere publicación y la política vigente de privacidad. El tipo oficial o de ensayo queda fijo al crear. Los eventos terminados se pueden consultar en el mismo asistente.

- Cupo, aprobados y plazas del cuadro se muestran como cifras distintas. Los formatos existentes mantienen 8, 16, 24 o 32 plazas. Solo se aceptan cupos y grupos aprobados pares. El nuevo límite de cupo es 48, por el catálogo de escudos exclusivos. Las ediciones anteriores conservan su cupo guardado.
- Ambos tipos de liguilla reutilizan el sorteo circular. El todos contra todos usa aprobados menos uno. La modalidad reducida conserva los valores por formato y admite otra cifra válida. Antes de sortear se comprueba de nuevo con los aprobados reales. Si el número de jornadas cambió durante la revisión, se debe regenerar el calendario antes de confirmarlo.
- Las plantillas ampliadas, otra duración, la misericordia configurable y los ajustes adicionales de sala se pueden guardar como propuestas de borrador. Para publicar se requieren 3 titulares, 1 suplente opcional, mínimo de 2, máximo de 4, 5 minutos, diferencia de 4 y ajustes adicionales sin definir. El desenlace por gol de oro sigue siendo necesario en los formatos actuales.
- La fecha de la primera jornada y la separación entre partidos sirven como referencias para preparar la secuencia. La hora se introduce en Costa Rica y se guarda como instante UTC. Las vistas públicas de eventos y los calendarios muestran la zona del dispositivo tras cargar. La exportación sigue utilizando instantes absolutos.

## Integridad y migraciones

1. `20261130185959_event_competition_setup.sql` añade una configuración opcional con versión y una instantánea al confirmar la competición. La validación de base de datos protege la estructura, el formato operativo y las reglas congeladas. Una edición previa con configuración nula mantiene los valores originales. El historial y los resultados no se recalculan.
2. `20261130190000_atomic_round_and_eligibility.sql` añade la RPC del lote de horarios y el bloqueo de elegibilidad al cerrar. El lote comparte el bloqueo por evento y la revisión con las acciones de liga. Solo actualiza horarios de los partidos sin resolver de esa jornada. Registra un historial del lote y su referencia de reintento. Si hay una escritura intermedia fallida, PostgreSQL revierte el conjunto.
3. Si faltan elegibles, el panel muestra la diferencia y bloquea el cierre. El cuadro ya exigía ocho, dieciséis, veinticuatro o treinta y dos elegibles. Se conserva esa salvaguarda. La cancelación existente continúa disponible con confirmación y motivo. No se otorgan nuevos pases ni se cambian sanciones. Los cuadros ya formados mantienen sus reglas de avance.

Para una futura entrega remota, comprobar primero el historial de migraciones del proyecto acordado y aplicar estos dos archivos versionados en orden junto con el código. Mantener cerradas las inscripciones reales hasta revisar la política vigente. La RPC comprueba el propietario con la identidad verificada, usa un `search_path` vacío y solo se concede al rol autenticado. [Funciones y permisos en Supabase](https://supabase.com/docs/guides/database/functions)

## Verificación aislada

- `npm run check` y `npm run build`.
- `node scripts/verify-event-setup.mjs` para proyecciones, paridad, reglas y validaciones.
- Con `CFP_TEST_DIR` apuntando a la base PostgreSQL local de estas fases, ejecutar `node scripts/verify-atomic-round.mjs`, `node scripts/verify-league.mjs`, `node scripts/verify-league-regressions.mjs` y las regresiones de eliminatorias.
- `work/` contiene copias históricas locales excluidas de TypeScript y ESLint para que las comprobaciones midan el código de esta rama.
- La demostración usa PostgreSQL real y simula Auth y PostgREST. El iniciador y las capturas se guardan fuera del repositorio. El correo, el enlace mágico real y las opciones del servidor privado de Roblox requieren sus propios ensayos.

En este PC, abre `http://127.0.0.1:3988/entrar` para iniciar la demostración como propietario ficticio. Si los servicios están detenidos, se recuperan con `node C:/Users/XT/Projects/cfp-fases-1-2-local/launch.mjs`.

El recorrido comprobó un alta y una edición con PostgreSQL, el rechazo de la publicación incompatible, el guardado de horarios y el aviso por descalificación. Los tamaños probados fueron 320, 390, 768, 1366 y 1440 px. En tres análisis de axe no hubo infracciones automáticas. Se comprobaron el póster PNG de 1080 × 1920, la imagen de resultado de 1200 × 630 y el archivo de calendario ICS con UTC. Las capturas y los resultados detallados están en la carpeta local de la demostración.
