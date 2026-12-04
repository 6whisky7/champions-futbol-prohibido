import Link from "next/link";
import { CalendarDays, Trophy, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { EventStatus } from "@/components/public-event-navigation";
import { VisitorTime } from "@/components/visitor-time";
import { eventFormats, eventColumns, publicEventFilter, type TournamentEvent } from "@/lib/events";

export const dynamic = "force-dynamic";
export const metadata = { title: "Eventos | Champions Fútbol Prohibido" };

export default async function Events({ searchParams }: { searchParams: Promise<{ inscripciones?: string; "sin-actual"?: string }> }) {
  const query = await searchParams;
  const onlyOpen = query.inscripciones === "abiertas";
  const client = await createClient();
  const [policy, { data, error }] = await Promise.all([
    client.rpc("cfp_registration_status"),
    client.from("cfp_events").select(eventColumns).or(publicEventFilter).eq("public_visibility", "listed").neq("management_bucket", "trash")
      .in("status", ["published", "finished"]).order("starts_at"),
  ]);
  const available = !policy.error && !!policy.data?.enabled && !!policy.data?.version;
  const isOpen = (event: TournamentEvent) => available && event.status === "published" && event.registration_status === "open";
  const now = new Date().getTime();
  const priority = (event: TournamentEvent) => event.status === "finished" ? 3
    : Date.parse(event.starts_at) <= now ? 0 : isOpen(event) ? 1 : 2;
  const events = ((data ?? []) as TournamentEvent[]).filter((event) => !onlyOpen || isOpen(event)).sort((a, b) =>
    priority(a) - priority(b) ||
    (priority(a) === 3 ? Date.parse(b.starts_at) - Date.parse(a.starts_at) : Date.parse(a.starts_at) - Date.parse(b.starts_at)) ||
    a.id.localeCompare(b.id));
  const places = new Map(await Promise.all(events.filter(isOpen).map(async (event) => {
    const result = await client.rpc("cfp_public_teams", { e: event.id });
    return [event.id, result.error ? null : Math.max(0, event.capacity - (result.data?.length ?? 0))] as const;
  })));

  return (
    <>
      <SiteHeader />
      <main id="contenido" tabIndex={-1} className="management-page page-width public-events">
        <div className="public-events-heading">
          <h1>Eventos del torneo</h1>
          <nav className="public-event-nav" aria-label="Filtrar eventos">
            <Link prefetch={false} href="/eventos" aria-current={!onlyOpen ? "page" : undefined}>Todos</Link>
            <Link prefetch={false} href="/eventos?inscripciones=abiertas" aria-current={onlyOpen ? "page" : undefined}>Inscripciones abiertas</Link>
          </nav>
        </div>
        {query["sin-actual"] && <p className="public-event-empty" role="status">{query["sin-actual"] === "error"
          ? "No pudimos consultar el evento actual. Puedes explorar las ediciones publicadas."
          : "Por ahora no hay un evento oficial en curso. Puedes explorar las ediciones publicadas."}</p>}
        {error ? (
          <p className="public-event-empty" role="alert">No pudimos cargar los eventos. Inténtalo de nuevo en unos minutos.</p>
        ) : !events.length ? (
          <p className="public-event-empty">{onlyOpen ? "Por ahora no hay inscripciones abiertas." : "Todavía no hay eventos publicados."}</p>
        ) : (
          <ul className="public-event-cards">
            {events.map((event) => {
              const open = isOpen(event);
              const remaining = places.get(event.id);
              const waiting = open && remaining === 0;
              return (
                <li key={event.id}>
                  <article className="public-event-card">
                    <EventStatus status={event.status} registrationOpen={open} />
                    {event.status === "published" && <p className="event-stage-label">{Date.parse(event.starts_at) <= now ? "En curso" : "Próximo evento"}</p>}
                    <h2>{event.name}</h2>
                    <ul className="public-event-card-facts">
                      <li><CalendarDays size={18} aria-hidden="true" /><VisitorTime date={event.starts_at} /></li>
                      <li><Trophy size={18} aria-hidden="true" />{eventFormats[event.format].label}</li>
                      <li><Users size={18} aria-hidden="true" />{event.capacity} equipos</li>
                    </ul>
                    {open && remaining != null && <p className="public-event-places">
                      {waiting ? "Cupo completo · Lista de espera" : remaining + (remaining === 1 ? " plaza disponible" : " plazas disponibles")}
                    </p>}
                    <Link prefetch={false} className={open ? "action-link" : "trophy-button"}
                      href={"/eventos/" + event.id + (open ? "#inscripcion" : "")}>
                      {waiting ? "Ir a lista de espera" : open ? "Inscribir equipo" : event.status === "finished" ? "Ver edición" : "Ver evento"}
                    </Link>
                  </article>
                </li>
              );
            })}
          </ul>
        )}
      </main>
      <SiteFooter />
    </>
  );
}
