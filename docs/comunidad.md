# Comunidad WhiskyZC

- `/comunidad`: propuestas de texto sin cuentas, filtros y páginas de 12 ideas. Las propuestas normales salen **En votación**. El filtro retiene enlaces o indicios de abuso y rechaza datos de contacto reconocibles. El propietario revisa los reportes en `/admin/comunidad`. Las listas de términos son heurísticas y el botón de reporte sigue disponible.
- Un navegador puede modificar su voto durante una ventana de 24 horas. Después puede emitir otro, hasta cinco ventanas por propuesta. Los contadores representan votos emitidos. Los límites por conexión y navegador frenan envíos automatizados y el reintento exacto devuelve el recibo existente.
- Las predicciones se abren desde el detalle de un partido con participantes definidos. El servidor decide si el partido sigue disponible, tomando el mismo bloqueo que usa el reloj. El resultado es apoyo del público y no participa en la clasificación.
- La campanita consulta una selección de hasta 20 avisos públicos recientes al abrirse, sin sondeo. Los leídos quedan en el navegador. El archivo ICS existente distingue fechas tentativas y confirmadas.

## Activación y operación

La migración deja desactivados los tres controles de escritura. Para activar progresivamente, el propietario usa **Disponibilidad pública**. La recepción requiere la configuración de firma ya existente para inscripciones, con mensajes separados por propósito, y la tarea diaria `cfp-prune-community`. Primero puede habilitar propuestas, luego votos y después predicciones. El mismo panel permite pausar cada función. La caché compartida de lecturas dura 20 segundos y el servidor comprueba los controles en cada escritura.

Las propuestas y sus votos y reportes vencen a los 90 días desde la creación. El trabajo diario retira estos registros junto con los contadores vencidos y los recibos temporales. Las predicciones conservan agregados y eliminan los registros individuales de ediciones finalizadas o canceladas una vez transcurridos 90 días desde el último voto. Si se necesita documentar un caso de seguridad, la revisión debe hacerse antes del plazo por el procedimiento del propietario. El código no mantiene por defecto una copia adicional del texto.

## Verificación y coste

Usar `scripts/verify-community.mjs` únicamente con un PostgreSQL de competición aislado y `CFP_TEST_DIR`. Incluye recuentos, permisos, caducidad, reintentos simultáneos, moderación y exclusión de votos al arrancar el cronómetro. Las pruebas de navegador se realizan con datos ficticios y Auth de demostración.

El coste adicional depende de la participación. Un recorrido sin abrir Comunidad, avisos o predicciones hace **cero solicitudes** a su API. Cada apertura de la lista, cambio de filtro o página, apertura de avisos o consulta de predicción suma una lectura. Cada propuesta, voto, cambio o reporte suma una escritura. En un escenario ilustrativo de 15.000 visitas mensuales, suponiendo un 10 % que consulta ideas, un 5 % que abre avisos, un 5 % que abre una predicción y un 4 % que envía una acción, resultan **3.600 solicitudes adicionales** a la API. Sobre la proyección OPT-01 de 677.250–761.250 solicitudes CDN, el subtotal sería 680.850–764.850, antes de contar navegación, JavaScript y otros recursos de la página nueva. Sin aciertos de caché, esas 3.600 solicitudes significarían hasta 3.600 invocaciones de API y 3.600 llamadas RPC de aplicación. La cuota de 500.000 seguiría superada en este escenario; no son datos de uso real.
