# Analítica de CFP

En **Administración → Analítica**, el dueño puede consultar 1, 7 o 30 días calendario de Costa Rica. La lectura usa una sola RPC con autorización en el servidor y en la base. Se cargan agregados de los datos existentes al abrir la página o cambiar de periodo.

- Ideas creadas y conservadas, agrupadas por fecha de creación. Visibles, aprobadas y realizadas reflejan el estado actual. Las propuestas eliminadas por retención no se reconstruyen.
- Votos por fecha en que empezó cada turno, según su sentido vigente. Un cambio de opinión no es un turno nuevo.
- Predicciones por la fecha en que se guardó el último voto de cada navegador por partido. Son registros de participación, no personas únicas.
- Solicitudes recibidas en eventos no marcados como pruebas de CFP; la cantidad incluye todos los estados. No se leen textos ni identificadores de la plantilla para esa métrica.
- Categorías y propuestas más apoyadas usan votos del periodo. Los rankings omiten ideas ocultas y caducadas, aunque sus votos conservados todavía forman parte de la actividad agregada. Predicciones cuentan registros, no personas únicas.

## Visitas

El recolector oficial se monta únicamente en Production y en páginas públicas conocidas sin parámetros. Excluye acceso, administración, OBS y API. El filtro `beforeSend` elimina fragmentos, reemplaza UUID de evento, equipo y partido por el patrón de la página y descarta referencias que podrían incluir datos privados. CFP no envía eventos personalizados.

La [API oficial de Web Analytics](https://vercel.com/docs/analytics/web-analytics-api) devuelve visitantes y vistas por periodo, tendencias, rutas y dimensiones de procedencia. Los periodos de tráfico siguen UTC, tal como los agrupa Vercel. Comunidad usa Costa Rica. La API documentada no expone tasa de rebote ni visitantes en directo. El embudo de inscripción permanece sin instrumentar.

### Conectar la lectura de tráfico

1. Desde la cuenta propietaria, crea un token en [Vercel Tokens](https://vercel.com/account/tokens). Restringe el ámbito a `whiskyideas` y elige un vencimiento. Usa permisos de lectura si el plan los ofrece para ese token. CFP limita su uso al identificador fijo del proyecto y a consultas GET de Analytics.
2. Guarda el token como variable secreta `VERCEL_ANALYTICS_API_TOKEN` de **Production** en Vercel. Redepliega para que la función lo reciba.
3. Abre **Administración → Analítica**. Si está sin configurar, CFP sigue recogiendo vistas públicas y muestra el enlace autenticado a Vercel.

Los agregados se solicitan solo tras comprobar el propietario y se guardan diez minutos. Las consultas comparten solicitudes en curso y respetan pausas tras un 429. Los tokens y las respuestas sin procesar quedan en el servidor. El registro público no depende del token privado.

Vercel Hobby incluye 50 000 eventos de Web Analytics al mes, sin eventos personalizados ni ampliación gratuita de cuota. El recolector añade una solicitud por vista elegible y un script servido con caché. CFP no incluye un rastreador propio ni escribe visitas en Supabase.

### Capacidad y planes gratuitos

La API de tráfico mide visitas y páginas vistas. El objetivo operativo de aproximadamente 500 000 solicitudes CDN mensuales es independiente. La CLI oficial de Billing Usage no devolvió consumo para la cuenta Hobby en el periodo consultado. Los consumos de CDN, funciones, CPU, transferencia, imágenes y eventos de la cuenta se verifican en Usage. No se estiman multiplicando visitas.

En **Consultar tamaño actual**, una RPC de propietario mide PostgreSQL y los objetos vigentes con metadatos completos en Storage. La lectura se reutiliza hasta diez minutos en la misma instancia. Los límites de referencia son 500 MB de base de datos y 1 GB de Storage. La medición excluye WAL, disco total, versiones no contempladas en los objetos vigentes y consumo facturado de la organización. Para evolución y carga se enlaza al panel de Supabase. [Cuotas de Supabase](https://supabase.com/pricing) · [Tamaño de base frente a disco](https://supabase.com/docs/guides/platform/database-size) · [Uso de Vercel](https://vercel.com/docs/pricing/manage-and-optimize-usage)

Fuentes oficiales: [Web Analytics](https://vercel.com/docs/analytics), [límites de Vercel](https://vercel.com/docs/analytics/limits-and-pricing), [referencia REST](https://vercel.com/docs/rest-api).
