import { publicCompetition } from "@/lib/public-competition";
import Link from "next/link";
import { ApplicationForm } from "@/components/application-form";
import { rosterSettings } from "@/lib/applications";
import { EventStatus, PublicEventNavigation } from "@/components/public-event-navigation";
import { competitionPanel } from "@/lib/competition-panel";
import { CompetitionPanel, TournamentProgress } from "@/components/competition-panel";
import { TeamIdentity } from "@/components/team-identity";
import { crests } from "@/lib/crests";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { eventFormats } from "@/lib/events";
import { CompetitionLive } from "@/components/competition-live";
import { VisitorTime } from "@/components/visitor-time";

export const dynamic = "force-dynamic";
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const competition = await publicCompetition(id);
  return {
    title: competition ? competition.event.name + " | Champions Fútbol Prohibido" : "Evento no disponible",
    description: competition?.event.description,
  };
}

export default async function PublicEvent({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ escudo?: string }>;
}) {
  const { id } = await params;
  const requestedCrest = (await searchParams).escudo;
  const data = await publicCompetition(id);
  if (!data) notFound();

  const { event, teams, league, knockout } = data;
  const initial = { now: new Date().toISOString(), live: null, league, knockout, draws: league?.draws };
  const panel = competitionPanel(event, initial);
  const client = await createClient();
  const privacy = event.registration_status === "open" ? await client.rpc("cfp_registration_status") : null;
  const privacyVersion = privacy && !privacy.error && privacy.data?.enabled ? privacy.data.version as string : null;
  const open = event.status === "published" && event.registration_status === "open" && !!privacyVersion;
  const free = Math.max(0, event.capacity - teams.length);
  const reserved = teams.map(({ crest }) => crest);
  const initialCrest = requestedCrest && crests.some((crest) => crest.id === requestedCrest) &&
    (free === 0 || !reserved.includes(requestedCrest)) ? requestedCrest : "";
  const phase = event.status === "finished" ? "Evento finalizado" : panel.progress?.phase
    ?? (event.starts_at > initial.now ? "Próximo evento" : "Evento publicado");

  return (
    <>
      <SiteHeader />
      <main id="contenido" tabIndex={-1} className="management-page page-width public-event-detail">
        <PublicEventNavigation eventId={id} current="resumen" eventName={event.name} />
        <section className="public-event-hero" aria-labelledby="public-event-title">
          <p className="event-stage-label">{phase}</p>
          <h1 id="public-event-title">{event.name}</h1>
          {event.description && <p className="event-description">{event.description}</p>}
          {open && <div className="event-registration-action"><EventStatus status={event.status} registrationOpen />
            <a className="action-link" href="#inscripcion">{free ? "Inscribir equipo" : "Ir a lista de espera"}</a></div>}
        </section>
        <div className="event-competition">
          {event.status !== "finished" ? <CompetitionLive eventId={id} section="resumen" event={event} initial={initial} />
            : <CompetitionPanel data={panel} now={initial.now} received={null} />}
        </div>
        <section className="event-overview-facts" aria-labelledby="event-facts-title">
          <h2 id="event-facts-title">Datos del evento</h2>
          <dl className="public-event-facts">
            <div><dt>Inicio</dt><dd><VisitorTime date={event.starts_at} /></dd></div>
            {event.ends_at && <div><dt>Fin previsto</dt><dd><VisitorTime date={event.ends_at} /></dd></div>}
            <div><dt>Formato</dt><dd>{eventFormats[event.format].label}</dd></div>
            <div><dt>Cupo</dt><dd>{event.capacity} equipos</dd></div>
            {!open && event.status !== "finished" && <div><dt>Inscripciones</dt><dd>Cerradas</dd></div>}
            {open && <div><dt>Plazas disponibles</dt><dd>{free}</dd></div>}
          </dl>
        </section>
        {event.status === "finished" && panel.progress && <section className="public-event-highlight event-progress" aria-label="Progreso del torneo">
          <div><h2>Progreso del torneo</h2><TournamentProgress data={panel.progress} /></div>
          <Link href={"/eventos/" + id + (panel.bracket ? "/eliminatorias" : "/calendario")}>{panel.bracket ? "Ver eliminatorias" : "Ver calendario"}</Link>
        </section>}
        {open && (
          <section className="public-registration" id="inscripcion">
            <h2>{free ? "Inscribe a tu equipo" : "Lista de espera"}</h2>
            <p>{free ? "Confirma tu solicitud en " + event.review_hours + " horas." : "El cupo está completo. La espera no reserva plaza."}</p>
            <ApplicationForm eventId={id} initialCrest={initialCrest} privacyVersion={privacyVersion}
              defaultWaiting={free === 0} forceWaiting={free === 0} reserved={reserved} roster={rosterSettings(event.competition_setup)} />
          </section>
        )}
        {!!teams.length && (
          <details className="public-event-teams">
            <summary>Equipos del evento ({teams.length})</summary>
            <ul>{teams.map((team) => (
              <li key={team.id}>
                <TeamIdentity href={"/eventos/" + id + "/equipos/" + team.id} name={team.name} crest={team.crest} />
                <span>{team.state === "approved" ? "Aprobado" : "Pendiente"}</span>
              </li>
            ))}</ul>
          </details>
        )}
      </main>
      <SiteFooter />
    </>
  );
}
