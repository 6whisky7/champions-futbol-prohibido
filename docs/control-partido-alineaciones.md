# Control del partido y alineaciones

El control administrativo mantiene el marcador y el cronómetro. «Editar titulares» abre las fichas del local y el visitante. Cada ficha permite editar cuentas y puestos o consultar sus verificaciones sin salir del control. «Iniciar partido» conserva la confirmación y la cuenta regresiva de diez segundos. La mini clasificación utiliza las posiciones y los puntos de la misma función que la vista completa. Sus flechas comparan dos lecturas deportivas consecutivas con datos distintos. La primera lectura es neutra.

El editor también se abre desde Inscripciones y equipos. Antes de confirmar la liguilla, la ficha conserva la corrección de nombre y escudo. Cambiar un rol, una cuenta, el capitán o una plaza de suplente guarda la plantilla vigente. El intercambio conserva ambas fichas. El reemplazo registra una incorporación explícita. La nota es opcional. La auditoría registra actor, hora, tipo y datos antes y después.

Con la competición confirmada, el propietario puede editar un equipo aprobado con un partido pendiente y habilitado. La edición conserva su plaza, escudo, estado y calendario. Una cuenta nueva queda pendiente de revisión. Un cambio de TikTok reinicia seguimiento y La Chapizza. Un cambio de Roblox reinicia la amistad. Cambiar quién ejerce como capitán o su cuenta de TikTok exige volver a confirmar al capitán. Las verificaciones se guardan en conjunto después de revisarlas. Seguir en Kick es opcional. El rechazo de una solicitud pendiente o en espera exige motivo.

## Vigencia, historial y despliegue

- Los próximos partidos leen la plantilla oficial. Al iniciar o resolver un encuentro se guarda su alineación. Si una edición anterior tiene un partido resuelto sin instantánea, se conserva la plantilla conocida justo antes de la primera edición. Ese registro no permite deducir quién asistió.
- La lectura pública del encuentro entrega únicamente Roblox y rol por integrante. Los datos de TikTok se consultan en administración para plantillas vigentes y partidos en juego. Las instantáneas carecen de TikTok y se anonimizan si se aplica el procedimiento de conservación ya existente.
- Las escrituras verifican al propietario y bloquean la fila del evento. La revisión evita sobrescribir cambios de otra ventana. El editor reutiliza la referencia de un guardado si se pierde la respuesta. La revisión manual comprueba la versión de la plantilla.
- La migración agrega tablas, permisos, disparadores y consultas. Su instalación no toca equipos, partidos ni resultados existentes. Al publicar en una ventana autorizada, aplicar primero la migración y comprobar las lecturas anteriores. Después publicar la aplicación. Los RPC anteriores mantienen sus firmas.
- La edición de alineaciones durante encuentros iniciados y la edición retroactiva siguen bloqueadas. El registro de asistencia efectiva y las sustituciones dentro de un partido siguen sujetos al reglamento existente.

## Pruebas con datos ficticios

La prueba SQL se ejecuta en una base local dedicada. Utiliza el auxiliar de las regresiones y devuelve los datos de prueba mediante rollback.

    $env:CFP_TEST_DIR = '<directorio local aislado>'
    node scripts/verify-match-lineups.mjs

El directorio necesita el acceso de pruebas a PostgreSQL usado por el repositorio. El script exige la dirección de loopback, el puerto local de pruebas y el prefijo de base cfp_match_lineups_. La demostración del equipo usa PostgreSQL local para escrituras, revisiones, permisos e historial. La capa de Auth/REST puede simularse para el navegador. Su validez debe indicarse por separado al reportar resultados.

## Navegación entre encuentros

El control y el detalle público tienen enlaces al encuentro anterior y siguiente y una lista junto a la mini clasificación. La liguilla navega dentro de la jornada. En eliminatorias, la lista se limita a la ronda del encuentro, incluida la repesca. El orden usa hora programada, orden de calendario y el identificador como desempate. Los encuentros sin hora quedan al final.

La tarjeta seleccionada corresponde a la URL de esa ventana. El estado, el marcador y la indicación del próximo encuentro se toman de la lectura de competición. Los goles de un partido activo son provisionales hasta su resolución. El evento conserva su marcador, cronómetro y selección de OBS al cambiar de URL.

Los enlaces del control consultan el borrador de alineación antes de cambiar de partido. El diálogo permite volver al editor o descartar los cambios. Se mantiene un aviso nativo al recargar o cerrar la pestaña con cambios.

El panel consulta los RPC existentes con una sola solicitud de actualización por ventana, usando los mismos intervalos y la misma pausa cuando la ventana está oculta. La ronda y la clasificación se proyectan de la misma lectura de competición. Esta entrega no introduce migraciones.

## Guardado y revisión en el encuentro

Confirma primero qué jugadores y roles se guardarán. Si se cambian las cuentas, Supabase determina los requisitos que deben volver a revisarse. Usa «Revisar ahora», comprueba cada requisito aplicable y guarda las marcas desde el encuentro. Confirmar a un capitán requiere revisar la cuenta declarada y accionar su confirmación. El cierre del partido y la cuenta regresiva conservan sus operaciones.

Si se pierde la respuesta al guardar la plantilla, conserva sus datos visibles y usa «Reintentar el mismo guardado». Se reenvía la misma clave de solicitud. La edición y cada confirmación vuelven a comprobar propietario y versión. La consulta administrativa comprueba que el equipo pertenece al partido editable. No se requirió una migración para este recorrido.
