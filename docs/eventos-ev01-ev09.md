# Eventos y clasificación EV01–EV09

## Tabla y vistas

La tabla única conserva las trece columnas en escritorio y móvil. En móvil, el encabezado y el equipo se mantienen al desplazar horizontalmente la región. PJ cuenta partidos deportivos confirmados. PG, PP, GF, GC, DG y puntos siguen el cómputo oficial, que puede incluir resoluciones administrativas. PN identifica nulos. El detalle por equipo muestra tamaño de muestra, resoluciones administrativas, porterías a cero y goles recibidos por partido deportivo.

%V divide victorias deportivas entre partidos deportivos confirmados. %BG divide goles deportivos a favor entre la suma de goles deportivos a favor y en contra. Un equipo sin muestra tiene «—». Los 100 GC de sanción quedan fuera de las dos métricas. El selector de clasificación distingue los datos confirmados de la proyección durante un partido en directo. La exportación usa resultados confirmados y el cuadro proyectado identifica su estado antes de que el propietario confirme el cuadro oficial.

## Resoluciones y simulación

El simulador público envía un escenario limitado a la función de solo lectura. PostgreSQL utiliza el mismo cálculo que la tabla, sobre una copia temporal de los encuentros de la misma revisión. Conserva las reglas efectivas de la edición y no persiste marcadores. Un empate de tiempo reglamentario necesita el resultado posterior a gol de oro. Con la regla actual, 5–1 es válido y 6–1 supera la diferencia máxima. Si cambia la revisión, hay que actualizar el escenario.

La descalificación conserva la operación y permisos vigentes. Antes de pedir confirmación, el panel consulta los resultados originales y los administrativos previstos, los puntos, la elegibilidad y la proyección. La confirmación usa la revisión de esa comparación. Ningún cambio de una segunda ventana se aplica silenciosamente.

## Reglamentos por edición

La versión 1 conserva puntos, enfrentamiento directo o minitabla, DG, GF y sorteo. La versión 2 (EV09) aplica puntos, enfrentamiento directo o minitabla, DG, porcentaje de victorias deportivas y el último criterio deportivo según la DG. Con DG positiva se compara el balance de goles. Con DG cero o negativa se comparan los GC por encuentro deportivo, de menor a mayor, si el grupo tiene una muestra no vacía del mismo tamaño. Si no queda un criterio que separe el grupo, se conserva su empate y el sorteo registrado cuando corresponda.

La migración instala el cálculo conservando la versión previa de cada evento. En el panel, el propietario consulta la comparación y la fecha antes de confirmar. El cambio se serializa bajo el mismo bloqueo del evento, comprueba la revisión y queda registrado en el historial con la tabla anterior y la nueva. Las liguillas cerradas, los sorteos guardados, los cuadros existentes, los relojes abiertos y los partidos cercanos al inicio bloquean la activación. Cambiar la regla no modifica equipos, resultados, horarios, reloj ni cruces persistidos.

El propietario autorizó el 3 de diciembre de 2026 aplicar EV09 a toda la liguilla del torneo oficial, con todos los resultados confirmados desde la jornada 1. La fecha de vigencia que muestra la web sale del registro de la edición y solo aparece al activar la versión.

## Verificación

`scripts/verify-event-standings.mjs` usa el PostgreSQL local aislado del proyecto, con el nombre de base `cfp_ev09_...` y `CFP_TEST_DIR` apuntando a su configuración. Cubre porcentajes, minitablas, sorteos, permisos, paridad entre simulación y resultados efectivos, clasificación en directo, cierre, activación e historial. La transacción de ensayo se revierte.

El sondeo de competición usa una respuesta 304 cuando la revisión pública y los controles se mantienen sin cambios. Los relojes abiertos conservan la cadencia original. La navegación de partidos conserva el origen, jornada, equipo o ronda, y los enlaces anteriores siguen disponibles.
