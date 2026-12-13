# CFP · Participación, MVP de jornada y estadísticas individuales

Revisión local del 13 de diciembre de 2026. Base 6a06fc8. Ninguna migración se aplica automáticamente a una edición existente.

## Operación

1. El propietario abre Estadísticas desde el evento. En el panel, MVP de jornada usa el selector de edición. El enlace junto al cierre mantiene el período.
2. La sala se confirma después de elegir jugadores. Cambiar, cubrir, deshacer o restablecer exige reconfirmar. El servidor comprueba las identidades y revisiones del inicio.
3. J00 acepta al tercer titular habilitado y sin cubrir en 3v3 hasta el instante de cierre, sin duración mínima. El titular cubierto y el suplente sin entrada quedan fuera. Desconectarse y volver conserva un único PJ.
4. En un partido deportivo cerrado, Registrar participación conserva actor, motivo, fecha real de carga, estado anterior y posterior. Sin instante habilita PJ, TAB y selección como MVP. No lo añade al tramo de una jugada. Con instante conocido se reconstruyen los tramos. Un instante ambiguo o incompatible se rechaza y requiere comprobación del organizador. El reloj no se reinicia. Los demás tamaños mantienen las reglas de incorporación de J00.
5. Los goles requieren autor. Si TAB tiene dos asistencias validadas, los vínculos están incluidos en esas dos. Sin total solo se cuentan vínculos confirmados y se marca parcial. Las paradas proceden de TAB para cualquier participante. El MVP oficial, incluso del perdedor, lo consigna el propietario según Roblox.
6. Tras resolver la jornada y cerrar la versión de resultados vigente, revisar candidatos y elegir si abrir. Una jornada sin abrir queda pendiente. Las eliminatorias sin jornada no generan encuesta.

## Piloto J05

La migración matchday_poll concentra el plazo de 24 h en cfp_open_day, la elección reemplazable en ballot y los resultados en tally y day_status. El horario del dispositivo no controla el cierre. La selección usa la cookie de sesión cfp-day y un identificador derivado por HMAC en servidor. El límite corresponde a una sesión por versión, sin verificación de identidad personal. Un navegador que restaure sesiones puede conservar la cookie. Borrarla o cambiar de navegador crea una sesión diferente. Se aplican comprobaciones de origen, tamaño, firma, referencia de reintento y frecuencia de Comunidad. Se necesitan cookies para votar.

Un candidato por identidad deportiva y jornada, incluso con varios MVP. Sin MVP en un encuentro deportivo no se abre. Un solo candidato también necesita votos. Al cierre, el máximo positivo concede un premio por líder y el empate lo comparte. Cero votos implica cero premios. Los premios se calculan sin cron ni asientos duplicados. Cambiar candidatos suspende la versión, retira su premio y exige motivo para otra ventana de 24 horas. Se conserva la versión anterior sin trasladar votos. Un cambio de cifras con candidatos iguales conserva la elección. El usuario puede actualizar la vista. La responsabilidad de custodiar el acta permanece separada del voto.

## J06 y consumo

Las rutas /eventos/[id]/estadisticas y /admin/estadisticas?evento=… comparten cfp_individual. El período se expresa con jornada y la categoría con tipo (g, a, s, m o c). El corte se amplía con empates=1. Posición por totales positivos descendentes con puesto compartido. PJ y minutos no desempatan. El identificador opaco estabiliza el orden visual y la variante de avatar. Se usan los 48 colores de camiseta y tres retratos por escudo, cada uno en dos tamaños. scripts/player-portraits.mjs reconstruye los WebP localmente con sharp. Para cambiar retratos publicados hay que versionar la carpeta y su caché.

La proyección persiste solo participantes válidos por edición y partido. La actualizan escrituras sobre el intento, libro de estadísticas, partido o descalificación. Una discrepancia con el marcador retira el partido hasta que se concilie. La consulta del visitante agrega esas filas y los premios válidos, sin leer cada acta. La pestaña se cambia en cliente. El selector de jornada, la recarga o el botón Actualizar consultan la proyección vigente. No se sondean las actas desde Estadísticas. Desde Calendario se carga la elección bajo demanda. El panel requiere requireOwner y las operaciones de base comprueban sesión y rol. RLS y revocación de permisos directos en las tablas nuevas.

## Instalación y reversión local

Usar una copia aislada, aplicar las tres migraciones en orden sobre la base de 2.1 y comprobar que los datos anteriores siguen presentes. Requiere auth.sessions y auth.jwt de Supabase, rol de propietario confirmado y la configuración firmada de Comunidad. La demo usa su propio adaptador de pruebas. Ningún secreto va en la entrega.

En el laboratorio y con una edición ficticia elegida, ejecutar desde la conexión privada con parámetro de evento y sin partido abierto.

```sql
select cfp_private.individual_enable($1, true);
```

Al activar se habilitan las estadísticas de partido si faltaban y se reconstruye la proyección. Desactivar con la misma función y false oculta la lectura y elimina la caché derivada, preservando libros, votos y resultados. Las versiones afectadas por retirada de candidatos quedan en revisión. Reactivar reconstruye las cifras y requiere revisar cualquier reapertura. Para volver completamente a 2.1 usar una copia del respaldo previo y su código correspondiente en otra base local. No eliminar las auditorías ni debilitar la revocación de sesiones en una base en uso.

Pruebas con CFP_TEST_DIR aislado y los datos de los guiones verify-j00, verify-stats, verify-stats-repair y verify-individual. El último usa una transacción revertida para probar fechas, dobles MVP, premios, versiones, privacidad y cortes. Consultar también la [guía de sesiones de Supabase](https://supabase.com/docs/guides/auth/sessions).
