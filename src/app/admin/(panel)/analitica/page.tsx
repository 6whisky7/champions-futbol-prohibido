import Link from "next/link";
import { requireOwner } from "@/lib/owner";
import { VercelTraffic } from "@/components/admin-vercel-traffic";
import { dimensions, type TrafficDimension } from "@/lib/vercel-traffic";

const periods = [[1, "Hoy"], [7, "7 días"], [30, "30 días"]] as const;
const community = [["ideas", "Ideas visibles"], ["positive", "Votos a favor"], ["negative", "Votos en contra"], ["predictions", "Predicciones"]] as const;
const metrics = [...community, ["registrations", "Solicitudes recibidas"]] as const;
type Daily = { date: string } & Record<typeof metrics[number][0], number>;
type MatchVotes = { id: string; event: string; home: string | null; away: string | null; count: number };
const numbers = new Intl.NumberFormat("es-CR");
const shortDay = new Intl.DateTimeFormat("es-CR", { day: "numeric", month: "short", timeZone: "America/Costa_Rica" });
const dateLabel = (date: string) => shortDay.format(new Date(date + "T12:00:00-06:00"));
const activity = (day: Daily) => community.reduce((sum, [key]) => sum + day[key], 0);

export default async function AnalyticsPage({ searchParams }: {
  searchParams: Promise<{ periodo?: string; desglose?: string }>;
}) {
  const { periodo, desglose } = await searchParams;
  const days = periods.find(([days]) => String(days) === periodo)?.[0] ?? 7;
  const dimension = typeof desglose === "string" && Object.hasOwn(dimensions, desglose) ? desglose as TrafficDimension : "country";
  const client = await requireOwner();
  const { data, error } = await client.rpc("cfp_admin_analytics", { days });
  const report = error ? null : data as { daily: Daily[]; matches: MatchVotes[] } | null;
  const daily = report?.daily ?? [];
  const peak = Math.max(0, ...daily.map(activity));

  return <div className="admin-stack analytics">
    <VercelTraffic days={days} dimension={dimension} />
    <section className="admin-card admin-stack" aria-labelledby="analytics-activity">
      <div className="analytics-toolbar">
        <div><h2 id="analytics-activity">Actividad en CFP</h2><p>Toda la web · Hora de Costa Rica</p></div>
        <nav className="analytics-periods" aria-label="Periodo de analítica">
          {periods.map(([n, label]) => <Link key={n} href={`/admin/analitica?periodo=${n}&desglose=${dimension}`} prefetch={false}
            aria-current={days === n ? "page" : undefined}>{label}</Link>)}
        </nav>
      </div>
      {!report ? <p role="alert">No se pudo consultar la actividad. Vuelve a cargar la página.</p> : <>
        <dl className="analytics-totals">{metrics.map(([key, label]) => <div key={key}>
          <dt>{label}</dt><dd>{numbers.format(daily.reduce((sum, day) => sum + day[key], 0))}</dd>
        </div>)}</dl>
        <p className="admin-note">Votos por fecha del turno, con su sentido vigente. Predicciones por fecha del último voto guardado. Las solicitudes incluyen todos los estados y excluyen eventos de prueba.</p>
        <h3>Participación por día</h3>
        {peak === 0 ? <p>Todavía no hay actividad comunitaria en este periodo.</p> : <>
          <ul className="analytics-legend" aria-label="Series del gráfico">
            {community.map(([key, label]) => <li key={key}><i aria-hidden="true" data-series={key} />{label}</li>)}
          </ul>
          <ol className="analytics-chart" aria-label="Totales diarios de actividad">
            {daily.map(day => <li key={day.date}>
              <time dateTime={day.date}>{dateLabel(day.date)}</time>
              <span className="analytics-bar" aria-hidden="true">{community.map(([key]) =>
                <i key={key} data-series={key} style={{ width: day[key] * 100 / peak + "%" }} />)}</span>
              <strong>{numbers.format(activity(day))}</strong>
            </li>)}
          </ol>
        </>}
        <details className="analytics-details">
          <summary>Ver cifras por día</summary>
          <ul>{daily.map(day => <li key={day.date}>
            <h4><time dateTime={day.date}>{dateLabel(day.date)}</time></h4>
            <dl>{metrics.map(([key,label]) => <div key={key}><dt>{label}</dt><dd>{numbers.format(day[key])}</dd></div>)}</dl>
          </li>)}</ul>
        </details>
      </>}
    </section>
    {report && <section className="admin-card admin-stack">
      <h2>Partidos con más predicciones</h2>
      {report.matches.length ? <ol className="analytics-matches">{report.matches.map(m => <li key={m.id}>
        <div><strong>{m.home ?? "Local"} vs. {m.away ?? "Visitante"}</strong><span>{m.event}</span></div>
        <span>{numbers.format(m.count)} {m.count === 1 ? "predicción" : "predicciones"}</span>
      </li>)}</ol> : <p>Todavía no hay predicciones en este periodo.</p>}
    </section>}
  </div>;
}
