# Fases 5 y 6 · Partidos en vivo y clasificación

Esta entrega continúa en `feat/live-standings-phases-5-6` desde [las fases 3 y 4](fases-3-4.md). Los valores, equipos y cuentas de la demostración son ficticios. La validación se realiza en el PostgreSQL local de pruebas.

## Controlar un partido

1. Abre **Administración → Calendario**. En un encuentro habilitado elige **Iniciar partido** y confirma que ambos equipos y la sala estén listos. En eliminatorias, selecciona el cruce en el cuadro confirmado y abre su control.
2. La cuenta regresiva dura diez segundos. Al terminar empieza el tiempo reglamentario del evento y se habilita el marcador. Usa **+** o **−** junto al equipo correspondiente. Los goles cuentan en la tabla de liguilla desde el inicio del partido.
3. **Pausar** detiene el reloj. **Reanudar** continúa desde el mismo tiempo. Durante la pausa puedes restar un gol registrado por error.
4. Terminado el tiempo, el estado indica si el encuentro sigue o si requiere **Finalizar partido**. Revisa el marcador antes de pulsar **Confirmar resultado**. Para corregir un resultado ya oficial usa el editor de Calendario o Eliminatorias, indica el motivo y confirma. Se conservan las restricciones del cierre y de cruces dependientes.
5. Si pierdes la conexión, vuelve a abrir el mismo enlace. La página recupera el partido y su revisión. Si la pestaña conserva una acción cuya respuesta se perdió, **Recuperar acción** reintenta la misma solicitud. Ante un cambio desde otro panel, espera la actualización y revisa antes de volver a actuar.
6. El enlace **Consultar historial privado de LIVE** abre la auditoría administrativa de inicios, pausas, goles, correcciones y cierres. Liga y eliminatorias conservan además su historial deportivo.

### Reloj y reglas

| Estado | Comportamiento |
| --- | --- |
| Por jugar / cuenta regresiva | Al confirmar, PostgreSQL fija la hora de inicio a diez segundos de distancia. |
| En juego / pausado | Se guarda el tiempo acumulado y la referencia de la última reanudación. El tiempo en pausa queda fuera del cómputo. |
| Tiempo adicional | Con empate se aplica gol de oro. Con **Última oportunidad** activa y exactamente un gol de diferencia al agotarse el tiempo, el partido continúa y el propietario puede cerrarlo. Si se iguala, sigue hasta el gol de oro. Si la ventaja crece a dos durante ese adicional, se conserva el cierre manual. |
| Pendiente de finalización | Con **Última oportunidad** desactivada y marcador con ganador, se requiere confirmación manual. Con la opción activa y ventaja de dos o más al pitazo reglamentario, el trabajador registra el resultado en ese instante deportivo. |
| Finalizado | El resultado oficial entra por las operaciones existentes de liguilla o eliminatorias. El reloj conserva el tiempo y el motivo. |
| Resolución administrativa | Ausencias, abandono, repetición y otras incidencias siguen su procedimiento anterior. |

La diferencia de cuatro goles aplica misericordia durante el juego. El gol de oro y la misericordia cierran al registrar el gol que cumple la regla. Una edición publicada admite la duración configurada y conserva el requisito vigente de prórroga con gol de oro y diferencia máxima de cuatro. Las combinaciones deportivas todavía sin soporte conservan la validación previa. El reloj es de seguimiento del torneo y funciona por separado de Roblox.

### Persistencia, ejecución y sincronización

- `20261130210000_match_clock.sql` añade el control y los recibos privados con RLS. Cada cambio toma un bloqueo de la edición, valida el origen y la revisión del partido y audita la transición. Una clave de solicitud permite repetir la misma acción sin duplicarla. Un control obsoleto recibe un aviso. Los ayudantes mantienen su acceso al marcador de trabajo de LIVE en los encuentros disponibles.
- `cfp_private.process_match_clocks()` encuentra vencimientos y los procesa con la misma lógica que utiliza el panel. La migración registra `cfp-match-clocks` cada cinco segundos si `pg_cron` está instalado. Tras una futura autorización, comprobar en un entorno equivalente que la extensión está instalada, que hay un solo trabajo activo y que su historial registra corridas satisfactorias. La tarea emite avisos SQL por errores de procesamiento. [Supabase Cron](https://supabase.com/docs/guides/cron)
- El PostgreSQL integrado de la demostración carece de `pg_cron`. `clock-worker.mjs`, lanzado como proceso local independiente, ejecuta la misma función cada cinco segundos. Mantiene un bloqueo consultivo que evita arrancar otro trabajador para esa base. Puede cerrar encuentros con todos los navegadores cerrados.
- El navegador calcula el reloj desde la referencia del servidor y su reloj monotónico. Los sondeos se espacian aproximadamente a 1,5 s durante actividad y 4,5 s en espera. Las pestañas ocultas suspenden el sondeo y revalidan al volver o recuperar red. Mientras falta conexión se identifica la lectura anterior. El reloj refleja transiciones persistentes sin escrituras periódicas.
- La API pública entrega datos explícitos por edición y alcance. El marcador provisional queda identificado y las notas, motivos privados, actores y contactos se conservan bajo permisos administrativos.

## Clasificación, proyección y ruleta

- `20261130211000_live_standings.sql` agrega los partidos activos a la misma función de clasificación utilizada por administración, público y OBS. Antes de jugar, aparecen los aprobados en orden alfabético con ceros. Desde el inicio, un empate provisional suma PJ, con puntos, victorias, derrotas y nulos acordes al estado del marcador. Un gol puede cambiar GF, GC, DG, puntos y orden. El duelo directo y la minitabla consultan resultados ya resueltos.
- La tabla muestra **En vivo**, flechas con texto accesible y transiciones de posición con el ajuste de movimiento reducido. Los bloqueos y sanciones de la liguilla se mantienen. La clasificación cerrada se lee de la instantánea oficial existente.
- La proyección comparte las siembras y destinos del cuadro vigente. En Champions con repesca, 1.º a 8.º entran directamente a octavos y 9.º a 24.º disputan la repesca. Los puestos todavía empatados, los equipos descalificados y las plazas faltantes se tratan como puestos pendientes o se excluyen de la proyección según corresponda. El cuadro confirmado sustituye la proyección y conserva su estructura oficial.
- Cuando la liguilla está resuelta y el reglamento exige un sorteo, abre **Administración → Clasificación** y pulsa **Girar ruleta**. PostgreSQL ordena el grupo por claves aleatorias de `pgcrypto` bajo el bloqueo de la edición. Guarda fecha, motivo, propietario y orden antes de mostrarlo. La animación de la primera posición apunta al escudo ganador y el listado muestra el orden íntegro. El público puede cerrar por botón o Escape, o consultar después el resultado vigente. Una corrección deportiva autorizada puede invalidar el desempate vigente antes del cierre. La auditoría privada conserva el sorteo anterior.

## Demostración local

En PowerShell, con el repositorio compilado con las variables de prueba, ejecuta lo siguiente. El lanzador arranca la base, el simulador local de Auth/PostgREST, Next.js y el trabajador del reloj si los servicios estaban detenidos. Para reponer el partido **en juego** de la edición ficticia de ocho equipos, ejecuta también el segundo comando. Su reloj es de cinco minutos y sigue corriendo al cerrar la página.

```powershell
node 'C:/Users/XT/Projects/cfp-fases-5-6-local/launch.mjs'
node 'C:/Users/XT/Projects/cfp-fases-5-6-local/refresh-demo-live.mjs'
```

- [Iniciar sesión como propietario ficticio](http://127.0.0.1:3992/entrar)
- [Calendario administrativo de ocho equipos](http://127.0.0.1:3236/admin/calendario?evento=56560000-0000-4000-8000-000000000008)
- [Clasificación pública](http://127.0.0.1:3236/eventos/56560000-0000-4000-8000-000000000008/clasificacion)
- [Partido en directo](http://127.0.0.1:3236/eventos/56560000-0000-4000-8000-000000000008/partidos/89a167f2-deb6-481a-8e3d-d93253cb585d) y [partido pendiente](http://127.0.0.1:3236/eventos/56560000-0000-4000-8000-000000000008/partidos/03f3f98c-6c5b-43d3-ac55-6576b77c35ca)
- [Partido en tiempo adicional](http://127.0.0.1:3236/eventos/56560000-0000-4000-8000-000000000012/partidos/5daf0834-d651-485e-9377-90ccef9e975a) y [partido finalizado](http://127.0.0.1:3236/eventos/56560000-0000-4000-8000-000000000012/partidos/126b8bcf-a7a5-4ca4-9c7d-74ccab909d3a)
- [Cuadro proyectado de doce equipos](http://127.0.0.1:3236/eventos/56560000-0000-4000-8000-000000000012/eliminatorias)
- [Girar la ruleta demo como propietario](http://127.0.0.1:3236/admin/clasificacion?evento=56560000-0000-4000-8000-000000000081) y [seguir el sorteo en una ventana pública](http://127.0.0.1:3236/eventos/56560000-0000-4000-8000-000000000081/clasificacion)
- [Consultar un sorteo ya resuelto](http://127.0.0.1:3236/eventos/56560000-0000-4000-8000-000000000080/clasificacion)

### Comprobaciones y alcance

- `npm run check` y `npm run build`. La revisión de recursos incluye 48 escudos, trofeo V03 y 49 imágenes de celebración.
- `scripts/verify-match-clock.mjs` prueba 8, 10 y 12 equipos, duraciones de 5, 7 y 10 minutos, correcciones, permisos, repeticiones, privacidad, avance por misericordia en eliminatorias, cuatro tamaños de sorteo y equivalencia de los cuatro cuadros proyectados con el cuadro oficial. Utiliza `CFP_TEST_DIR` apuntando a la demostración y revierte su transacción.
- `verify-worker.mjs`, `verify-sessions.mjs`, `verify-draw.mjs` y `verify-export.mjs` del directorio local reproducen los ensayos de trabajador, navegador y descargas. La prueba de vencimiento adelanta solo el reloj de un encuentro ficticio. Observa el cierre real realizado por el trabajador y la transición resultante en web.
- La evidencia de navegador usa Edge con resoluciones simuladas y Auth/PostgREST de prueba sobre PostgreSQL real. Antes de cualquier publicación, quedan por validar el proveedor de autenticación y el trabajo de Supabase Cron en un entorno autorizado. La demostración requiere los servicios locales de esta máquina.


### Resultados de la sesión de validación

- Se reprodujeron cuatro contextos de Edge. Dos ventanas del propietario enviaron un gol simultáneo sobre la misma revisión. Se guardó un gol y el segundo intento recibió aviso de cambio. Siete pulsaciones rápidas mientras se guardaba también produjeron un solo gol. Tras interrumpir la respuesta de una corrección ya persistida, el reintento recuperó el recibo y el historial conservó una única corrección.
- En una jornada de ocho equipos, un gol tardó entre **0,86 y 1,88 s** en aparecer en las cinco superficies probadas. La clasificación animó el cambio. Marcador, calendario, clasificación y proyección volvieron al estado anterior al corregir el gol. El muestreo de siete vistas registró 75 respuestas de sondeo satisfactorias y tres fallos de red inducidos durante la desconexión móvil, con recuperación. Sin excepciones de JavaScript. Los cuerpos JSON sin comprimir midieron aproximadamente 6,7 KiB por sondeo de marcador y 15,3 KiB por sondeo de calendario o clasificación. Son mediciones de loopback con fixtures, sin extrapolar a tráfico o latencia de producción.
- El trabajador cerró 3–0 con el navegador cerrado y 0–2 dejando solo un espectador que perdió la red. Se guardó una finalización por partido y el tiempo reglamentario exacto. Ventaja de un gol y empate siguieron en tiempo adicional. El empate se resolvió con gol de oro. Con **Última oportunidad** desactivada se verificó la confirmación manual.
- Pruebas de liga, eliminatorias, LIVE, registro, permisos y límites de participación aprobadas en el aislamiento local. El ensayo de exportaciones verificó PNG de campeón a 1080 × 1920, PNG de resultado a 1200 × 630 e ICS con hora UTC.
- Se revisaron 320, 390, 768, 1366 y 1440 px, navegación por teclado y foco de la ruleta. Dos espectadores recibieron el mismo orden y verificaron Escape, Aceptar, movimiento reducido y la consulta posterior sin repetir la animación.
