import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, CalendarDays, ClipboardCheck, GitFork, ListOrdered, Radio, Users } from "lucide-react";
import { SelectAdminEvent } from "@/components/select-admin-event";
import { Occupancy } from "@/components/occupancy";
import { ExpiryTime } from "@/components/expiry-time";
import { TeamIdentity } from "@/components/team-identity";
import { readAdminWorkspace } from "@/lib/admin-workspace";
import { adminNextStep, adminPhases } from "@/lib/admin-next-step";
import { eventDate, eventStatusTerminal } from "@/lib/events";
import type { Application } from "@/lib/applications";
import type { League } from "@/lib/league/types";
import type { Knockout } from "@/lib/knockout";
import { nextPublicMatch, publicMatches, unresolved } from "@/lib/public-matches";

const shortcuts = [
  ["calendario", "Ver calendario", CalendarDays],
  ["resultados", "Revisar resultados", ClipboardCheck],
  ["clasificacion", "Clasificación", ListOrdered],
  ["eliminatorias", "Eliminatorias", GitFork],
  ["solicitudes", "Administrar equipos", Users],
  ["live", "Gestionar partidos en LIVE", Radio],
] as const;

const historyLabels: Record<string, string> = {
  pending: "Solicitud recibida", waiting: "Ingreso a espera", approve: "Equipo aprobado",
  confirm: "Capitán confirmado", requirements: "Requisitos revisados", reject: "Solicitud rechazada",
  correct: "Datos corregidos", promote: "Promoción a pendiente", expired: "Plazo vencido",
  edit_team: "Equipo actualizado", replace_member: "Integrante reemplazado",
};

export default async function Admin({ searchParams }: {
  searchParams: Promise<{ evento?: string | string[] }>;
}) {
  const [{ client, events }, { evento }] = await Promise.all([readAdminWorkspace(), searchParams]);
  const now = new Date().getTime();
  if (!evento) {
    const active = events.filter((item) => item.status === "published" && item.is_test !== true &&
      item.public_visibility === "listed" && item.management_bucket === "current" &&
      Date.parse(item.starts_at) <= now);
    if (active.length === 1) redirect("/admin?evento=" + active[0].id);
  }
  const event = events.find((item) => item.id === evento && item.management_bucket !== "trash");
  if (!event) return <div>
    {events.length ? <SelectAdminEvent invalid={Boolean(evento)} /> : <section className="admin-empty">
      <h2>Crea tu primer evento</h2>
      <p>Empieza con un borrador para definir el formato, el cupo y las fechas.</p>
      <Link className="action-link" href="/admin/eventos/nuevo">Crear evento</Link>
    </section>}
  </div>;
  const args = { e: event.id, admin: true };
  const [applications, leagueRead, knockoutRead] = await Promise.all([
    client.rpc("cfp_admin_applications", { e: event.id }),
    client.rpc("cfp_league_read", args),
    client.rpc("cfp_knockout_read", args),
  ]);
  if (applications.error || leagueRead.error || knockoutRead.error) throw new Error("No se pudo consultar el torneo.");
  const league = leagueRead.data as League | null;
  const knockout = knockoutRead.data as Knockout | null;
  const privacy = !league?.state && !eventStatusTerminal(event.status)
    ? await client.rpc("cfp_registration_status") : null;
  const step = adminNextStep(event, league, knockout, privacy?.data?.enabled === true);
  const items = (applications.data ?? []) as Application[];
  const pending = items.filter((item) => item.state === "pending");
  const approved = items.filter((item) => item.state === "approved").length;
  const waiting = items.filter((item) => item.state === "waiting").length;
  const expiring = pending.filter((item) => item.expires_at && Date.parse(item.expires_at) - now <= 6 * 3600000);
  const activity = items.flatMap((item) => item.history.map((action) => ({ ...action, id: item.id, name: item.payload.name })))
    .sort((a, b) => b.at.localeCompare(a.at)).slice(0, 5);
  const matches = publicMatches(league, knockout);
  const remaining = matches.filter((match) => unresolved(match.kind));
  const upcoming = remaining.filter((match) => match.kind !== "blocked" && match.home && match.away);
  const next = nextPublicMatch(upcoming.filter((match) => match.scheduled_at && Date.parse(match.scheduled_at) >= now)) ?? upcoming[0];
  const played = matches.filter((match) => match.kind === "sport").length;
  const currentRound = league?.state === "active" ? league.matches
    .filter((match) => unresolved(match.kind)).sort((a, b) => a.round - b.round)[0]?.round : undefined;
  const phase = event.status === "cancelled" ? "Cancelado" : adminPhases[step.phase] ?? "Finalizado";
  const route = (section: string) => "/admin/" + section + "?evento=" + event.id;
  const review = (view = "pending", id?: string) => route("solicitudes") + "&vista=" + view +
    (id ? "&solicitud=" + id + "#application-detail" : "");

  return <div className="admin-overview">
    <div className="dashboard-lead">
      <section className="admin-surface dashboard-event" aria-labelledby="dashboard-event-name">
        <div>
          <h2 id="dashboard-event-name">{event.name}</h2>
          <p className="dashboard-phase">{phase}{currentRound && " · Jornada " + currentRound + " de " + league?.rounds}</p>
        </div>
        {event.status !== "cancelled" && <p>{step.text}</p>}
        <div className="admin-action-row">
          {event.status !== "cancelled" && step.href && <Link href={step.href} className="action-link" prefetch={false}>
            {step.action}<ArrowRight size={18} aria-hidden="true" />
          </Link>}
          <Link href={"/admin/eventos/" + event.id} className="trophy-button" prefetch={false}>Configurar evento</Link>
        </div>
      </section>
      <section className="admin-surface dashboard-match">
        <h2>{next?.scheduled_at && Date.parse(next.scheduled_at) >= now ? "Próximo partido" : next ? "Partido pendiente" : "Próximo partido"}</h2>
        {next ? <>
          <div className="dashboard-duel">
            <TeamIdentity name={next.homeName} crest={next.homeCrest} />
            <span aria-label="contra">VS</span>
            <TeamIdentity name={next.awayName} crest={next.awayCrest} />
          </div>
          <p>{next.phase} · {next.scheduled_at ? eventDate(next.scheduled_at) : "Horario sin definir"}</p>
          <Link className="trophy-button" href={route("partidos/" + next.id)} prefetch={false}>Abrir control del partido <ArrowRight size={17} aria-hidden="true" /></Link>
        </> : <>
          <p>Por ahora no hay partidos pendientes con equipos definidos.</p>
          <Link className="trophy-button" href={route("calendario")} prefetch={false}>Ver calendario</Link>
        </>}
      </section>
    </div>
    <dl className="dashboard-metrics" aria-label="Cifras de la edición">
      <div><dt>Equipos aprobados</dt><dd>{approved}</dd></div>
      <div><dt>Solicitudes pendientes</dt><dd>{pending.length}</dd></div>
      <div><dt>Partidos disputados</dt><dd>{played}</dd></div>
      <div><dt>Partidos pendientes</dt><dd>{remaining.length}</dd></div>
    </dl>
    <nav className="dashboard-shortcuts" aria-label="Accesos rápidos">
      {shortcuts.map(([section, label, Icon]) => <Link key={section} prefetch={false}
        href={section === "solicitudes" ? review("approved") : route(section)}>
        <Icon size={19} aria-hidden="true" /><span>{label}</span><ArrowRight size={16} aria-hidden="true" />
      </Link>)}
    </nav>
    <div className="admin-summary-grid dashboard-details">
      <div>
        <Occupancy pending={pending.length} approved={approved} capacity={event.capacity} />
        {(pending.length > 0 || waiting > 0) && <section className="admin-surface dashboard-attention">
          <h2>Por revisar</h2>
          {pending.length > 0 && <Link href={review()} prefetch={false}>{pending.length} {pending.length === 1 ? "solicitud pendiente" : "solicitudes pendientes"} <ArrowRight size={16} aria-hidden="true" /></Link>}
          {waiting > 0 && <Link href={review("waiting")} prefetch={false}>{waiting} en lista de espera <ArrowRight size={16} aria-hidden="true" /></Link>}
          {expiring.length > 0 && <>
            <h3>Vencen en las próximas 6 horas</h3>
            <ul className="admin-activity">
              {expiring.map((item) => <li key={item.id}>
                <Link href={review("pending", item.id)} prefetch={false}>{item.payload.name}</Link>
                {item.expires_at && <ExpiryTime at={item.expires_at} />}
              </li>)}
            </ul>
          </>}
        </section>}
      </div>
      <section className="admin-surface dashboard-activity">
        <h2>Actividad de inscripciones</h2>
        {activity.length ? <ul className="admin-activity">
          {activity.map((action, index) => <li key={action.id + ":" + action.at + ":" + index}>
            <Link href={review("", action.id)} prefetch={false}>{action.name}</Link>
            <span>{historyLabels[action.action] ?? "Revisión registrada"}</span>
            <time dateTime={action.at}>{eventDate(action.at)}</time>
          </li>)}
        </ul> : <p>Todavía no hay actividad registrada.</p>}
      </section>
    </div>
  </div>;
}
