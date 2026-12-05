import Link from "next/link";
import { requireOwner } from "@/lib/owner";
import { VercelTraffic } from "@/components/admin-vercel-traffic";
import { AnalyticsCapacity } from "@/components/admin-analytics-capacity";
import { dimensions, type TrafficDimension } from "@/lib/vercel-traffic";
import { ideasCategories } from "@/lib/whisky-community";

const periods = [[1, "Hoy"], [7, "7 días"], [30, "30 días"]] as const;
const ideas = [["created", "Creadas"], ["ideas", "Visibles"], ["approved", "Aprobadas"], ["done", "Realizadas"]] as const;
const votes = [["positive", "Votos a favor"], ["negative", "Votos en contra"]] as const;
const metrics = [...ideas, ...votes, ["predictions", "Predicciones"], ["registrations", "Solicitudes recibidas"]] as const;
type Metric = typeof metrics[number][0];
type Daily = { date: string } & Record<Metric, number>;
type MatchVotes = { id: string; event: string; home: string | null; away: string | null; count: number };
type Report = { daily: Daily[]; matches: MatchVotes[]; categories?: { category: keyof typeof ideasCategories; ideas: number; votes: number }[];
  supported?: { id: string; title: string; positive: number; negative: number }[] };
const numbers = new Intl.NumberFormat("es-CR");
const shortDay = new Intl.DateTimeFormat("es-CR", { day: "numeric", month: "short", timeZone: "America/Costa_Rica" });
const dateLabel = (date: string) => shortDay.format(new Date(date + "T12:00:00-06:00"));

function DailyBars({ daily, series, title }: {
  daily: Daily[]; series: readonly (readonly [Metric,string])[]; title: string;
}) {
  const values = (day: Daily) => series.reduce((sum,[key]) => sum + (day[key] ?? 0), 0);
  const peak = Math.max(0, ...daily.map(values));
  return <section className="admin-stack">
    <h3>{title}</h3>
    {peak === 0 ? <p>Sin actividad en este periodo.</p> : <>
      <ul className="analytics-legend" aria-label="Series del gráfico">
        {series.map(([key,label]) => <li key={key}><i aria-hidden="true" data-series={key} />{label}</li>)}
      </ul>
      <ol className="analytics-chart" aria-label={title}>
        {daily.map(day => <li key={day.date}>
          <time dateTime={day.date}>{dateLabel(day.date)}</time>
          <span className="analytics-bar" aria-hidden="true">{series.map(([key]) =>
            <i key={key} data-series={key} style={{ width: (day[key] ?? 0) * 100 / peak + "%" }} />)}</span>
          <strong>{numbers.format(values(day))}</strong>
        </li>)}
      </ol>
    </>}
  </section>;
}

export default async function AnalyticsPage({ searchParams }: {
  searchParams: Promise<{ periodo?: string; desglose?: string; capacidad?: string }>;
}) {
  const { periodo, desglose, capacidad } = await searchParams;
  const days = periods.find(([days]) => String(days) === periodo)?.[0] ?? 7;
  const dimension = typeof desglose === "string" && Object.hasOwn(dimensions, desglose) ? desglose as TrafficDimension : "country";
  const client = await requireOwner();
  const { data, error } = await client.rpc("cfp_admin_analytics", { days });
  const report = error ? null : data as Report | null;
  const daily = report?.daily ?? [];
  const predictionPeak = Math.max(1, ...(report?.matches ?? []).map(match => match.count));
  const path = `/admin/analitica?periodo=${days}&desglose=${dimension}`;

  return <div className="admin-stack analytics">
    <div className="analytics-toolbar">
      <nav className="analytics-section-nav" aria-label="Secciones de analítica">
        <a href="#analytics-traffic">Visitas</a><a href="#analytics-community">Comunidad</a>
        <a href="#analytics-predictions">Predicciones</a><a href="#analytics-capacity">Capacidad</a>
      </nav>
      <nav className="analytics-periods" aria-label="Periodo de analítica">
        {periods.map(([n, label]) => <Link key={n} href={`/admin/analitica?periodo=${n}&desglose=${dimension}`} prefetch={false}
          aria-current={days === n ? "page" : undefined}>{label}</Link>)}
      </nav>
    </div>
    <VercelTraffic days={days} dimension={dimension} />
    <section className="admin-card admin-stack" aria-labelledby="analytics-community">
      <div><h2 id="analytics-community">Comunidad</h2><p className="admin-note">Supabase · Hora de Costa Rica</p></div>
      {!report ? <p role="alert">No se pudo consultar la actividad. Vuelve a cargar la página.</p> : <>
        <dl className="analytics-totals">{[...ideas, ...votes].map(([key, label]) => <div key={key}>
          <dt>{label}</dt><dd>{numbers.format(daily.reduce((sum, day) => sum + (day[key] ?? 0), 0))}</dd>
        </div>)}</dl>
        <p className="admin-note">Contamos las propuestas conservadas de este periodo según su estado actual. Los votos se agrupan por fecha del turno y sentido vigente.</p>
        <div className="traffic-breakdowns">
          <DailyBars daily={daily} series={[ideas[0]]} title="Propuestas por día" />
          <DailyBars daily={daily} series={votes} title="Votos por día" />
        </div>
        <div className="traffic-breakdowns">
          <section>
            <h3>Categorías más populares</h3>
            {report.categories?.length ? <ol className="analytics-matches">{report.categories.map(item =>
              <li key={item.category}><strong>{ideasCategories[item.category]}</strong>
                <span>{numbers.format(item.ideas)} ideas visibles · {numbers.format(item.votes)} votos</span></li>)}</ol>
              : <p>Sin actividad pública por categoría en este periodo.</p>}
          </section>
          <section>
            <h3>Propuestas más apoyadas</h3>
            {report.supported?.length ? <ol className="analytics-matches">{report.supported.map(item =>
              <li key={item.id}><div><strong>{item.title}</strong>
                <span>{numbers.format(item.positive)} a favor · {numbers.format(item.negative)} en contra</span></div></li>)}</ol>
              : <p>Ninguna propuesta visible recibió apoyo en este periodo.</p>}
          </section>
        </div>
        <details className="analytics-details">
          <summary>Ver cifras por día</summary>
          <ul>{daily.map(day => <li key={day.date}>
            <h4><time dateTime={day.date}>{dateLabel(day.date)}</time></h4>
            <dl>{metrics.map(([key,label]) => <div key={key}><dt>{label}</dt><dd>{numbers.format(day[key] ?? 0)}</dd></div>)}</dl>
          </li>)}</ul>
        </details>
      </>}
    </section>
    {report && <section className="admin-card admin-stack" aria-labelledby="analytics-predictions">
      <div><h2 id="analytics-predictions">Predicciones</h2>
      <p className="admin-note">{numbers.format(daily.reduce((sum, day) => sum + day.predictions, 0))} registros en el periodo · Fecha del último voto guardado</p></div>
      <h3>Partidos con más predicciones</h3>
      {report.matches.length ? <ol className="analytics-matches analytics-prediction-matches">{report.matches.map(m => <li key={m.id}>
        <div><strong>{m.home ?? "Local"} vs. {m.away ?? "Visitante"}</strong><span>{m.event}</span></div>
        <span>{numbers.format(m.count)} {m.count === 1 ? "predicción" : "predicciones"}</span>
        <span className="traffic-rank-bar" aria-hidden="true"><span style={{ width: m.count * 100 / predictionPeak + "%" }} /></span>
      </li>)}</ol> : <p>Todavía no hay predicciones en este periodo.</p>}
    </section>}
    <AnalyticsCapacity requested={capacidad === "1"} path={path} />
  </div>;
}
