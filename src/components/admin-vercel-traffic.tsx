import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { dimensions, vercelTraffic, type TrafficDimension, type TrafficPeriod } from "@/lib/vercel-traffic";

const number = new Intl.NumberFormat("es-CR");
const ratio = new Intl.NumberFormat("es-CR", { maximumFractionDigits: 2 });
const day = new Intl.DateTimeFormat("es-CR", { day: "numeric", month: "short", timeZone: "UTC" });
const readTime = new Intl.DateTimeFormat("es-CR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Costa_Rica" });
const dashboard = "https://vercel.com/whiskyideas/champions-futbol-prohibido/analytics";
const destinationNames: Record<string, string> = {
  "/": "Inicio", "/eventos": "Eventos", "/evento-actual": "Evento actual", "/eventos/[id]": "Resumen de evento",
  "/eventos/[id]/calendario": "Calendario", "/eventos/[id]/clasificacion": "Clasificación",
  "/eventos/[id]/eliminatorias": "Eliminatorias", "/eventos/[id]/resultados": "Resultados",
  "/eventos/[id]/equipos": "Equipos", "/eventos/[id]/equipos/[team]": "Ficha de equipo",
  "/eventos/[id]/partidos/[match]": "Detalles de partidos", "/comunidad": "Comunidad",
  "/campeones": "Campeones", "/escudos": "Escudos", "/como-se-juega": "Reglas", "/privacidad": "Privacidad",
};
const notices = {
  "sin-configurar": "Falta el token privado de lectura de Vercel en Production. La recopilación pública funciona de forma independiente.",
  token: "Vercel rechazó el token de lectura. Revisa su vigencia en el proyecto.",
  permiso: "Vercel no concedió acceso a estas estadísticas con el token o plan actual.",
  limite: "Vercel limitó temporalmente las consultas. El panel volverá a intentarlo al abrirlo después de la pausa.",
  api: "La API de Vercel no respondió con estadísticas válidas. Vuelve a consultar más tarde.",
};

type Row = { label: string; visitors: number; pageviews: number };
function TrafficTrend({ daily }: { daily: Row[] }) {
  const peak = Math.max(1, ...daily.map(row => Math.max(row.visitors, row.pageviews)));
  const paths = (key: "visitors" | "pageviews") => daily.map((row, i) => [
    14 + i * 572 / Math.max(1, daily.length - 1), 150 - row[key] * 136 / peak,
  ].join(",")).join(" ");
  return <figure className="traffic-trend">
    <figcaption>Tendencia diaria · UTC</figcaption>
    <ul className="traffic-legend"><li data-series="views">Páginas vistas</li><li data-series="visitors">Visitantes</li></ul>
    <svg viewBox="0 0 600 164" aria-hidden="true">
      {[14,82,150].map(y => <line key={y} x1="14" x2="586" y1={y} y2={y} />)}
      {(["pageviews","visitors"] as const).map(key =>
        <polyline key={key} data-series={key} points={paths(key)} fill="none" vectorEffect="non-scaling-stroke" />)}
      {daily.length === 1 && (["pageviews","visitors"] as const).map(key =>
        <circle key={key} data-series={key} cx="14" cy={150 - daily[0][key] * 136 / peak} r="4" />)}
    </svg>
    <div className="traffic-chart-endpoints" aria-hidden="true"><span>{day.format(new Date(daily[0].label))}</span>
      {daily.length > 1 && <span>{day.format(new Date(daily.at(-1)!.label))}</span>}</div>
    <details className="analytics-details">
      <summary>Ver cifras de tráfico por día</summary>
      <ul>{daily.map(row => <li key={row.label}><time dateTime={row.label}>{day.format(new Date(row.label))}</time>
        <span>{number.format(row.pageviews)} vistas · {number.format(row.visitors)} visitantes</span></li>)}</ul>
    </details>
  </figure>;
}

function TrafficRanking({ rows, dimension }: { rows: Row[]; dimension: string }) {
  if (!rows.length) return <p>Todavía no hay datos para este desglose.</p>;
  const peak = Math.max(1, ...rows.map(row => row.pageviews));
  return <table className="traffic-ranking">
    <thead><tr><th scope="col">{dimension}</th><th scope="col">Vistas</th><th scope="col">Visitantes</th></tr></thead>
    <tbody>{rows.map(row => <tr key={row.label}>
      <th scope="row">{dimension === "Ruta" ? destinationNames[row.label] ?? "Otras rutas" : row.label === "Others" ? "Otros" : row.label}
        <span className="traffic-rank-bar" aria-hidden="true"><span style={{ width: row.pageviews * 100 / peak + "%" }} /></span></th>
      <td>{number.format(row.pageviews)}</td><td>{number.format(row.visitors)}</td>
    </tr>)}</tbody>
  </table>;
}

export async function VercelTraffic({ days, dimension }: { days: TrafficPeriod; dimension: TrafficDimension }) {
  const traffic = await vercelTraffic(days, dimension);
  const ready = traffic.state === "ok";
  return <section className="admin-card admin-stack" aria-labelledby="analytics-traffic">
    <div className="analytics-toolbar">
      <div><h2 id="analytics-traffic">Visitas a la web</h2><p>Vercel Web Analytics · Producción · UTC</p></div>
      <a className="trophy-button" href={dashboard} target="_blank" rel="noopener noreferrer">Abrir Vercel <ExternalLink size={16} aria-hidden="true" /><span className="sr-only"> (nueva pestaña)</span></a>
    </div>
    {ready ? <>
      <dl className="analytics-totals">
        <div><dt>Visitantes</dt><dd>{number.format(traffic.total.visitors)}</dd></div>
        <div><dt>Páginas vistas</dt><dd>{number.format(traffic.total.pageviews)}</dd></div>
        <div><dt>Vistas por visitante</dt><dd>{traffic.total.visitors > 0 ? ratio.format(traffic.total.pageviews / traffic.total.visitors) : "—"}</dd></div>
      </dl>
      {traffic.previous && traffic.previous.pageviews > 0 && <p>Vistas en el periodo anterior · {number.format(traffic.previous.pageviews)}. Visitantes · {number.format(traffic.previous.visitors)}.</p>}
      {traffic.at && <p className="admin-note">{traffic.stale ? "Última lectura disponible" : "Lectura de Vercel"} · {readTime.format(new Date(traffic.at))} (Costa Rica). {days === 30 ? "La ventana Hobby no cubre otros 30 días anteriores." : "El día actual puede estar incompleto."}</p>}
      {traffic.total.pageviews === 0 && <p>Todavía no se registran visitas en este periodo.</p>}
      {traffic.daily.length > 0 && <TrafficTrend daily={traffic.daily} />}
      <div className="traffic-breakdowns">
        <section><h3>Páginas populares</h3><TrafficRanking rows={traffic.pages} dimension="Ruta" /></section>
        <section>
          <h3>Procedencia y dispositivos</h3>
          <nav className="analytics-periods traffic-dimensions" aria-label="Desglose de tráfico">
            {(Object.entries(dimensions) as [TrafficDimension, string][]).map(([id, label]) => <Link key={id}
              href={`/admin/analitica?periodo=${days}&desglose=${id}`} prefetch={false}
              aria-current={dimension === id ? "page" : undefined}>{label}</Link>)}
          </nav>
          {traffic.breakdown ? <TrafficRanking rows={traffic.breakdown} dimension={dimensions[dimension]} /> : <p>Este desglose está temporalmente sin datos.</p>}
        </section>
      </div>
    </> : <p role={traffic.state === "sin-configurar" ? "status" : "alert"}>{notices[traffic.state]}</p>}
    <p className="admin-note">La API de Web Analytics no ofrece tasa de rebote ni visitantes activos. Vercel mide visitantes mediante un identificador que cambia cada día.</p>
  </section>;
}
