# Calendario de la competición

El calendario público y el administrativo permiten consultar jornadas y rondas reales, horarios por fecha, pendientes y finalizados. La lista pública solo muestra eliminatorias confirmadas. La fecha se interpreta en la zona horaria del visitante, mientras el panel utiliza Costa Rica (UTC−6).

En el calendario administrativo, elige Eliminatorias y una ronda para preparar un lote. En el cuadro puedes editar la ronda o un partido. Una propuesta con intervalos rellena el formulario y se revisa antes de confirmar. Una fecha puede ser tentativa aunque falten participantes. Para confirmarla deben estar definidos ambos equipos. La agenda usa el mismo turno de juego en eliminatorias y comprueba solapamientos y dependencias del cuadro. Los estados deportivos usan las operaciones existentes.

En un cuadro privado, **Revisar y confirmar cuadro** lleva a la confirmación explícita de los emparejamientos. Después, **Abrir control del partido** lleva al mismo marcador, cronómetro y editor de titulares de la liguilla. **Volver al calendario de eliminatorias** conserva la ronda y el partido. Los cruces pendientes de participantes o de una decisión indican el bloqueo. Los resultados finalizados se consultan con **Ver resultado** y conservan las correcciones autorizadas del cuadro.

Para confirmar un horario provisional existente, elige **Confirmado** en el estado del horario y revisa antes de guardar. Si dejas igual el campo de fecha y hora, la confirmación conserva el instante registrado.

El cierre ordinario conserva la confirmación explícita y admite un motivo opcional. El servidor registra administrador, hora, jornada y firma de los resultados. Si faltan partidos o cambia la firma, hay que revisar de nuevo. El cierre devuelve al Calendario con la jornada seleccionada. Las acciones excepcionales conservan sus propios requisitos de auditoría.

## Verificación aislada

- `npm run check` y `npm run build`.
- `node scripts/verify-unified-calendar.mjs`: requiere `CFP_TEST_DIR` con el PostgreSQL local de las pruebas de competición. Prueba los cuatro formatos, la privacidad del cuadro preliminar, la edición tentativa, los permisos, los conflictos, el reintento y la conservación de cruces y resultados.
- Regresiones de eliminatorias, gestión de jornadas y EV09 v2. Edge con datos ficticios para navegación pública y administrativa, teclado y fechas en Costa Rica y Madrid, anchuras de 390, 1440 y 1920 px y zoom de 200 %. Para el recorrido administrativo, PostgreSQL fue real y Supabase Auth se simuló en loopback.
