# Fases 7 y 8 · Portada, gestión y revisión de publicación

La rama `feat/home-admin-phases-7-8` continúa desde [las fases 5 y 6](fases-5-6.md). El [informe de auditoría](auditoria-final-publicacion.md) recoge la comprobación de solo lectura del torneo del 30 de noviembre, los riesgos y la secuencia sugerida de publicación.

## Portada

La portada mantiene el trofeo y el acceso a inscripciones y escudos. El bloque de competición consulta una proyección pública compacta y elige un estado:

1. Partido en directo, incluida la cuenta inicial. Si coinciden partidos, se ordenan por inicio y luego por identificadores.
2. Resumen vigente de jornada completa. Entre varios, se elige la más reciente.
3. Último resultado de una jornada todavía en curso. Sigue visible hasta el siguiente inicio.
4. Próximo encuentro con hora definida, luego próximo evento, luego estado informativo.

El contador usa el instante del servidor y la hora del dispositivo para presentar la fecha. Verde significa más de 24 horas, amarillo entre 6 y 24 horas, y rojo menos de 6 horas. El marcador y el cronómetro en directo reutilizan el control de fase 5. Los sondeos duran aproximadamente 2 s en directo o cerca del partido y 6 s en espera. Las pestañas ocultas suspenden las consultas. Al regresar la conexión, se actualiza el bloque. La portada hace un solo sondeo por intervalo y las respuestas de competición se revalidan desde el origen.

## Revisar y finalizar una jornada

Abre **Calendario → Revisar jornada** en la jornada correspondiente. La revisión lista equipos, encuentros pendientes, las resoluciones administrativas y los resultados deportivos. Cuando todos estén resueltos, confirma el cierre con un motivo. PostgreSQL registra la hora, el responsable y la versión revisada de los resultados. Un reintento devuelve el cierre registrado. Si cambian resultados, el acta previa queda en el historial y la revisión muestra que hay que confirmar otra versión si se quiere cerrar esa corrección.

El resumen aparece automáticamente al resolverse la jornada y permanece hasta las **12:00 del día siguiente**, en la zona oficial de la edición. Esto funciona con cualquier número de encuentros. La hora límite corresponde al primer cierre deportivo efectivo de los encuentros y se recalcula si un partido se reabre y vuelve a resolverse. Una corrección de marcador de un resultado que siguió resuelto conserva su hora original. El archivo del calendario y la clasificación conservan sus datos. Las jornadas históricas completas pueden consultarse y el cierre manual es opcional.

## LIVE y OBS

El marco divide las herramientas en **Control de partidos**, **Transmisión**, **Personal autorizado** e **Historial y evidencias**. En transmisión se pueden copiar las URL ya existentes de marcador, clasificación y cuadro. Cada fuente ofrece una vista previa que se carga al abrirla. Las rutas y parámetros de OBS siguen disponibles para las escenas actuales. El historial y las asignaciones permanecen bajo acceso del propietario. Los ayudantes autorizados conservan únicamente su intervención de marcador de trabajo en la edición asignada.

## Gestión de ediciones

Desde **Eventos** usa Activos, Próximos, Finalizados, Ocultos y privados, Archivo o Papelera. En cada edición, **Gestionar evento** muestra cuántas solicitudes, equipos aprobados y resultados registrados contiene. Las acciones requieren confirmación y motivo.

| Acción | Efecto |
| --- | --- |
| Ocultar del listado | Sale de los listados y de la portada. Se conserva el enlace directo. |
| Hacer privado | Retira el detalle, API, calendario, imágenes, exportaciones y fuentes públicas de la edición. |
| Mostrar públicamente | Recupera la visibilidad de listado si el estado del evento permite su publicación. |
| Archivar | Traslada la edición al archivo administrativo. Conserva la visibilidad elegida y sale de portada. |
| Enviar a papelera | Retira la edición de la vista principal y de todas sus vistas públicas. Conserva sus registros. |
| Restaurar ubicación | Devuelve un evento de papelera al archivo o a su lugar previo. Del archivo vuelve a la vista principal. La visibilidad se gestiona por separado. |
| Duplicar como borrador | Pide una nueva fecha de inicio en hora de Costa Rica. Copia configuración reutilizable, formato y reglas. La fecha absoluta de la primera jornada se configura de nuevo. El borrador inicia cerrado, sin inscripciones, historial competitivo ni resultados. |

La base bloquea cambios de visibilidad y ubicación para ediciones oficiales que reciben solicitudes, están a 24 horas o menos de iniciar, todavía están dentro de sus fechas o tienen competición activa. Las ediciones existentes reciben los valores neutros de listado y ubicación principal. La comprobación se aplica al solicitar una acción. La base conserva todas las ediciones al usar la papelera.

## Demostración local

Arranca los servicios si están detenidos y elige un escenario de portada. El segundo comando modifica únicamente los datos ficticios de la demostración. Puede repetirse para observar el cambio sin recargar la página.

```powershell
node 'C:/Users/XT/Projects/cfp-fases-7-8-local/launch.mjs'
node 'C:/Users/XT/Projects/cfp-fases-7-8-local/seed-showcase.mjs' rojo
```

Escenarios disponibles: `verde`, `amarillo`, `rojo`, `directo`, `final`, `resumen`, `siguiente`, `evento` y `vacio`.

- [Portada](http://127.0.0.1:3238/) · [Acceso administrativo ficticio](http://127.0.0.1:3994/entrar)
- [Gestión de la edición ficticia](http://127.0.0.1:3238/admin/eventos/78780000-0000-4000-8000-000000000080/gestion)
- [Jornada de seis partidos](http://127.0.0.1:3238/admin/eventos/78780000-0000-4000-8000-000000000012/jornadas?jornada=1)
- [LIVE y vistas de OBS](http://127.0.0.1:3238/admin/live?evento=78780000-0000-4000-8000-000000000008)
- [Archivo](http://127.0.0.1:3238/admin/eventos?vista=archivo) · [Papelera](http://127.0.0.1:3238/admin/eventos?vista=papelera)

El directorio externo `C:/Users/XT/Projects/cfp-fases-7-8-local/` guarda los escenarios, ensayos y capturas, incluidas la portada móvil y de escritorio, el cierre de jornada y la transmisión. La demo usa PostgreSQL local y Auth/REST simulado. El ensayo adicional `verify-real-stack.mjs` conecta otra instancia exclusivamente a GoTrue/PostgREST y `pg_cron` locales. Todas sus cuentas y equipos son ficticios.
