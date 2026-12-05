import Link from "next/link";
import { requireOwner } from "@/lib/owner";

type Capacity = { databaseBytes: number; storageBytes: number | null; observedAt: string };
let lastReading: { at: number; data: Capacity } | undefined;
const windowMs = 10 * 60 * 1000;
const readingTime = new Intl.DateTimeFormat("es-CR", {
  dateStyle: "short", timeStyle: "short", timeZone: "America/Costa_Rica",
});
const quantity = new Intl.NumberFormat("es-CR", { maximumFractionDigits: 2 });
const megabytes = (bytes: number) => quantity.format(bytes / 1_000_000) + " MB";

async function capacity() {
  const client = await requireOwner();
  if (lastReading && Date.now() - lastReading.at < windowMs) return lastReading.data;
  const { data, error } = await client.rpc("cfp_admin_capacity");
  if (error || !data) return null;
  lastReading = { at: Date.now(), data: data as Capacity };
  return lastReading.data;
}

function StorageGauge({ label, bytes, limit }: { label: string; bytes: number; limit: number }) {
  const share = bytes / limit * 100;
  return <div className="capacity-gauge">
    <h4>{label}</h4>
    <p><strong>{megabytes(bytes)}</strong> de {megabytes(limit)} · {quantity.format(share)} %</p>
    <meter aria-label={label} min={0} max={limit} low={limit * .7} high={limit * .85} optimum={0}
      value={Math.min(bytes, limit)} />
    <p>Margen de referencia · {megabytes(Math.max(0, limit - bytes))}</p>
  </div>;
}

export async function AnalyticsCapacity({ requested, path }: { requested: boolean; path: string }) {
  const data = requested ? await capacity() : null;
  return <section className="admin-card admin-stack" aria-labelledby="analytics-capacity">
    <h2 id="analytics-capacity">Capacidad</h2>
    <div className="traffic-breakdowns">
      <section>
        <h3>Supabase Free</h3>
        {data ? <>
          <StorageGauge label="Tamaño de PostgreSQL" bytes={data.databaseBytes} limit={500_000_000} />
          {data.storageBytes === null ? <p>El tamaño de Storage no está disponible en esta lectura.</p> :
            <StorageGauge label="Objetos vigentes en Storage" bytes={data.storageBytes} limit={1_000_000_000} />}
          <p className="admin-note">Lectura · {readingTime.format(new Date(data.observedAt))} (Costa Rica). Medición del proyecto frente a cuotas de referencia. Para disco, uso acumulado o versiones de objetos, consulta Supabase.</p>
        </> : requested ? <p role="alert">No se pudo obtener el tamaño del proyecto.</p> :
          <Link className="trophy-button" href={path + "&capacidad=1#analytics-capacity"} prefetch={false}>Consultar tamaño actual</Link>}
        <a href="https://supabase.com/dashboard/project/cvenqmszdmhqaeokzbnz/observability" target="_blank" rel="noopener noreferrer">Ver carga e historial en Supabase <span className="sr-only">(nueva pestaña)</span></a>
      </section>
      <section>
        <h3>Vercel Hobby</h3>
        <dl className="capacity-limits">
          <div><dt>Eventos de Web Analytics</dt><dd>50 000 al mes</dd></div>
          <div><dt>Solicitudes CDN</dt><dd>Hasta 1 000 000 incluidas</dd></div>
          <div><dt>Objetivo interno de CFP</dt><dd>500 000 solicitudes CDN al mes</dd></div>
        </dl>
        <p>Consulta el consumo real de CDN, invocaciones, CPU, transferencia y optimización de imágenes en Usage. El total de tráfico del proyecto usa un periodo diferente a las cuotas del equipo.</p>
        <a href="https://vercel.com/whiskyideas/~/usage" target="_blank" rel="noopener noreferrer">Abrir Usage de Vercel <span className="sr-only">(nueva pestaña)</span></a>
      </section>
    </div>
  </section>;
}
