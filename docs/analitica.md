# Analítica de CFP

En **Administración → Analítica**, el dueño puede consultar 1, 7 o 30 días calendario de Costa Rica. La lectura usa una sola RPC con autorización en el servidor y en la base. Se cargan agregados de los datos existentes al abrir la página o cambiar de periodo.

- Ideas visibles hoy en la web, agrupadas por fecha de publicación. Las ocultas o caducadas quedan fuera.
- Votos por fecha en que empezó cada turno, según su sentido vigente. Un cambio de opinión no es un turno nuevo.
- Predicciones por la fecha en que se guardó el último voto de cada navegador por partido. Son registros de participación, no personas únicas.
- Solicitudes recibidas en eventos no marcados como pruebas de CFP; la cantidad incluye todos los estados. No se leen textos ni identificadores de la plantilla para esa métrica.

## Visitas

El proyecto tiene un identificador de Web Analytics de Vercel, pero el sitio publicado consultado el 5 de diciembre de 2026 no carga el recolector de Web Analytics. Su panel puede mostrar lo que ya tenga registrado. La API REST pública documentada no incluye un endpoint de Web Analytics para recuperar estos informes. La vista enlaza al panel autenticado, que ofrece páginas principales y tendencia si hay datos.

Vercel Hobby publica un límite de 50 000 eventos por mes, sin eventos personalizados ni ampliación gratuita de cuota. Conectar su recolector añade una solicitud por vista registrada a Vercel. Los contadores propios necesitarían una infraestructura de agregación que justifique su coste y revisiones de privacidad; con el volumen actual se usa el acceso al panel existente y agregados internos. Las visitas durante jornadas se consultan por fecha en el panel cuando hay datos. El embudo de inscripción permanece sin instrumentar.

No se añaden cookies, tokens, IP, almacenamiento de contenido, escrituras por vista ni scripts de seguimiento. Los índices de actividad acotan las lecturas por fecha en las tablas existentes.

Fuentes oficiales: [Web Analytics](https://vercel.com/docs/analytics), [límites de Vercel](https://vercel.com/docs/analytics/limits-and-pricing), [referencia REST](https://vercel.com/docs/rest-api).
