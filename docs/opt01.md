# OPT-01 · Frecuencia de actualización y solicitudes

| Vista | Frecuencia anterior | Frecuencia OPT-01 |
| --- | --- | --- |
| Marcador y superficies públicas con marcador | 1,5 s en actividad, 4,5 s en reposo | 45 s en actividad, 90 s para el tablero en reposo. El partido resuelto deja de programar sondeos |
| Portada | 2 s en actividad, 6 s en reposo | 30 s en actividad o cerca del inicio, 90 s en reposo |
| Clasificación pública | 1,5 s en actividad, 4,5 s en reposo | 120 s, con respuesta condicional. Fin de liguilla sin sondeo periódico |
| Control administrativo del partido | 1,5 s en actividad, 4,5 s en reposo | 4 s de sincronización |
| Clasificación administrativa | 3 s | 9 s en liguilla activa |
| LIVE administrativo | 5 s | 10 s |
| OBS, tres fuentes | 5 s | 8 s |
| Aviso de Kick | 30 s | 60 s. La caducidad del aviso sigue computándose en el navegador |

Las acciones de partido conservan su envío inmediato y el recibo de idempotencia. La sincronización periódica detecta cambios externos. El reloj administrativo y el de OBS avanzan localmente. La web pública muestra la hora de la lectura y mantiene esa instantánea hasta que llega otra. Un partido terminado no necesita un temporizador público. Una lectura al volver a la pestaña puede detectar una corrección posterior.

Portada y clasificación usan un validador de revisión. Un 304 ahorra cuerpo y cálculo, mientras la consulta HTTP y la verificación de visibilidad siguen contando. Las vistas de partido agrupan sus lecturas en una RPC autorizada. OBS pide solo las proyecciones que cada fuente usa. Los enlaces que llevan a vistas dinámicas costosas se abren bajo demanda. El navegador conserva temporariamente el acceso de evento actual y los recursos estáticos del trofeo y miniaturas. Usar las miniaturas ya preparadas en el marcador preserva los originales.

## Pausa tras gol

La pausa cambia de 12 a 20 segundos para nuevos goles en ediciones habilitadas. La migración se aborta con un reloj activo en una edición habilitada y usa el mismo bloqueo por evento que el control del partido. Una pausa o recibo preexistente conserva su hora de reanudación. Consultar [operación de partidos](operacion-partidos-y-plantillas.md).

## Comunidad futura

Las sugerencias públicas tendrán una fecha de expiración a los **90 días de publicación**. Diseñar una tarea diaria de PostgreSQL con búsqueda por fecha de expiración y lotes acotados. Al vencer, retirar la publicación y limpiar sus votos, registros temporales y datos de moderación sin justificación de conservación. Una retención justificada queda privada y se revisa con su propio plazo. El alcance se circunscribe a comunidad y deja intactos eventos, actas, historial y resultados. Preparar una prueba aislada de fecha límite e idempotencia al construir el esquema.

## Proyección

El modelo base usa 36,75 peticiones por visita como hipótesis histórica. Para el directo, peticiones = espectadores simultáneos × noches × segundos por noche ÷ intervalo. La portada, la ficha y la clasificación son escenarios alternativos de la misma audiencia. El aviso de Kick es una petición adicional de cada página visible. Separar solicitudes CDN, invocaciones, RPC y transferencia. Los modelos de carga ejecutados en localhost no miden cuota ni latencia regional de producción.
