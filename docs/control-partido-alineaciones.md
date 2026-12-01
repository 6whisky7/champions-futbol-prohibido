# Control del partido y alineaciones

El control administrativo mantiene el marcador y el cronómetro. «Iniciar alineación» abre el editor de cualquiera de los dos equipos. «Iniciar partido» conserva la confirmación y la cuenta regresiva de diez segundos. La mini clasificación utiliza las posiciones y los puntos de la misma función que la vista completa. Sus flechas comparan dos lecturas deportivas consecutivas con datos distintos. La primera lectura es neutra.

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
