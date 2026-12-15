# Publicación del archivo deportivo

Las migraciones del módulo crean el esquema de cuentas apagado y el registro de revisiones vacío. No contienen correos, credenciales ni datos del archivo privado. La activación, el correo y la importación de la proyección revisada son pasos separados.

## Primera edición

1. Importar únicamente la proyección deportiva aprobada en el servidor de base de datos. Mantener las evidencias y la base de revisión fuera del despliegue. El archivo aprobado conserva 23 partidos, 95 goles colectivos, 75 goles con autor computable y 20 sin autor.
2. Ejecutar `scripts/astra/publish-first-edition.sql` con psql, `ON_ERROR_STOP=1`, el JSON de `src/laminas/archivo.json` como variable `fixtures` y un UUID de operación como `ticket`. Verificar los totales y el cartel antes de activar las cuentas y carteles.
3. Para una corrección revisada, partir de `games` y `credits` de la revisión vigente. Cambiar los valores autorizados, conservar identidades y presentar los documentos completos a `astra.publish_archive` con el identificador de la revisión vigente, un UUID de operación y el motivo. Reutilizar el UUID únicamente al repetir la misma operación. La función comprueba cobertura, participantes, marcador y créditos y publica la revisión en una transacción.
4. Probar la ficha, el ranking y el cartel de las actas corregidas. La tarjeta generada desde una ficha queda ligada a esa revisión. Si cambió, recargar la ficha para ver y exportar los datos vigentes.
5. Para volver a una revisión anterior usar `astra.restore_archive(expected, ticket, reason, restore_id)`. Queda una nueva revisión auditada y se conservan ambas versiones anteriores.

La corrección requiere acceso privado a PostgreSQL. Las funciones de escritura no están expuestas a visitantes, jugadores ni funciones del sitio. Los partidos de una edición en curso conservan su control deportivo y su mecanismo de corrección oficial. Esta publicación no cambia las eliminatorias, la clasificación ni los marcadores de las tablas oficiales.

El esquema de producción se instala con las migraciones. `scripts/astra/03-archive-revisions.sql` se conserva para reproducir una prueba previa de asistencia en el laboratorio. No aplicarlo sobre la proyección nueva.

