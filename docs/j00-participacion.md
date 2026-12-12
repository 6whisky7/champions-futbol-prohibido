# J00 · Participación por intento de partido

Piloto local. No activar en una edición oficial con esta entrega. La migración 20261212190000_j00_participation.sql no habilita ninguna edición por sí sola.

## Operación

Calendario → control del partido → Iniciar partido. En LIVE el propietario puede consultar quién juega y seguir el enlace al control individual. Editar plantilla cambia la inscripción bajo sus permisos y revisiones normales. Alineación del partido solo prepara el intento actual.

1. Verificar ambos lados, sala, revisión, hora y sincronización. Elegir a un suplente con el cupo lleno exige indicar la salida. Si se libera antes una sola plaza, se muestra el reemplazo. Es posible deshacer. Portería puede quedar pendiente.
2. Confirmar una vez. Ambas listas y el arranque se escriben en la misma transacción. La cuenta de diez segundos se puede cancelar. Nunca computar la propuesta ni el tiempo de la cuenta como participación.
3. En cancha → Acciones permite registrar incidencias. Un titular ausente en 3v3 puede llegar si no fue reemplazado. Una desconexión solo permite el reingreso de esa misma persona. Salida es definitiva. El relevo de portería no depende de paradas. En otros tamaños se conserva la incidencia sin adjudicar un resultado. No hay cambios tácticos autorizados.
4. Movimientos y correcciones permite revisar el registro, rectificar el inicio o anular un movimiento con motivo. Se conserva la versión previa y se validan los movimientos posteriores. Una rectificación incompatible se rechaza. La rectificación no resuelve partidos ni cambia clasificaciones.

## Contrato y permisos

- Solo el propietario escribe o lee el detalle. Las cuatro tablas privadas tienen RLS y carecen de permisos directos para usuario autenticado y anónimo. El ayudante mantiene el alcance de LIVE. La proyección de titulares públicos contiene alias deportivos una vez iniciado el juego y la ficha los coteja con su lista pública. No deriva ningún derecho de contacto.
- El identificador de miembro es un UUID en la inscripción de la edición. Se usa el origen validado del editor para conservarlo. Un cambio de cuenta recibe otro identificador, también si fuera una rectificación de escritura. No hay unión automática entre ediciones ni inferencia de identidad por persona física.
- cfp_j00_command toma el bloqueo de edición. La entrada start reutiliza cfp_control_match, sus validaciones, el reloj oficial y sus recibos. Comprueba la fuente, la identidad de ambos lados, las revisiones, el cupo y las funciones. Una misma clave con otro contenido falla. No duplicar la puntuación ni iniciar el piloto por la ruta antigua.
- cfp_j00_at(e, mid, attempt, ms, seq) es una lectura de propietario. El intento es la clave de inicio. Tiempo deportivo en milisegundos, desempate por orden del movimiento. Sin seq devuelve el último cambio de ese instante. initial.on y state.on se consultan dentro de home o away. state.played reúne identidades únicas hasta el instante. keeper es una identidad en cancha o null. Para toda la disputa consultar el tiempo final. Los puntos delimitan intervalos hasta el siguiente cambio o el cierre. Un intento sin información o aún en cuenta devuelve unknown. Un intento anulado debe excluirse de agregaciones. Nunca extrapolar minutos de la plantilla ni tratar el acta administrativa como resultado deportivo.
- P02 guarda en sessionStorage referencia, tipo, lado, versión y fecha, delimitados por sesión, evento y partido. Se conserva aparte el borrador de identidades. Al volver o reconectar se consulta cfp_j00_receipt. Si falta recibo, comprobar la última lectura y confirmar expresamente. Los datos vencen a los 30 minutos al recuperarse. Con almacenamiento deshabilitado solo hay memoria durante esa vista.
- P03 reúne la comprobación de sala, hora, revisión, guardametas y enlace informativo a OBS. P04 calcula antigüedad y tiempo de ida y vuelta sobre el sondeo ya existente. P05 compara la propuesta con la confirmación o plantilla nueva. No se reenvía una edición sobre la revisión siguiente.
- El panel individual devuelve los movimientos sin sus estados intermedios. LIVE del propietario recibe solo actas abiertas sin historial. OBS no recibe tramos. El coste de almacenar la cronología JSONB aumenta con la longitud del partido y cada rectificación archiva la versión anterior. Revisar tamaño con partidos largos antes de ampliar el piloto.

## Activación y vuelta atrás solo en laboratorio

Aplicar las migraciones ordenadas en una base desechable. El adaptador necesita el contrato de Supabase y sus roles. Sustituir el parámetro por el UUID de la edición local en una sesión de mantenimiento. No exponer estas funciones en la interfaz pública.

    select cfp_private.j00_enable(:'evento_local'::uuid, true);
    select cfp_private.j00_enable(:'evento_local'::uuid, false);

Antes de desactivar, esperar el cierre normal de cada intento abierto. La función bloquea el cambio mientras haya uno. Comprobar que las actas previas se leen y que el partido siguiente ofrece el inicio anterior. Si es preciso volver al código anterior, desactivar primero y conservar las tablas, funciones y auditoría. No eliminar la migración ni rellenar partidos anteriores. Una edición nunca habilitada sigue usando el flujo previo.

## Pruebas locales

Usar exclusivamente el directorio de ensayo CFP_TEST_DIR del proyecto, con pg y conexión local de pruebas a 127.0.0.1 en el puerto 55439, base de prefijo cfp_fases_7_8_astra y los dos usuarios ficticios de la suite. Los dos comandos trabajan con transacciones revertidas.

    node scripts/verify-j00.mjs
    node scripts/verify-j00-rounds.mjs

El cartel experimental, el adaptador de autenticación y los ejemplos navegables se guardan fuera de la aplicación. Antes de una entrega en línea repetir con Supabase Auth y PostgREST locales reales, sesiones revocadas, configuración JWT real y dos navegadores independientes. No cambiar la pausa de 20 segundos en J00.
