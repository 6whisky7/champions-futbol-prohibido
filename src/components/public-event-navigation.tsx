import Link from "next/link";
import type { TournamentEvent } from "@/lib/events";

export function EventStatus({ status, registrationOpen }: {
  status: TournamentEvent["status"];
  registrationOpen: boolean;
}) {
  const display = status === "finished" ? ["finished", "Finalizado"]
    : registrationOpen ? ["open", "Inscripciones abiertas"] : ["closed", "Inscripciones cerradas"];
  return <span className="public-event-state" data-state={display[0]}>{display[1]}</span>;
}

const sections = [
  ["equipos", "Equipos"], ["resumen", "Resumen"], ["calendario", "Calendario"], ["resultados", "Resultados"],
  ["clasificacion", "Clasificación"], ["eliminatorias", "Eliminatorias"], ["estadisticas", "Estadísticas"],
];

export function PublicEventNavigation({ eventId, current, eventName }: {
  eventId: string;
  current: string;
  eventName: string;
}) {
  const base = "/eventos/" + eventId;
  return (
    <div className="public-event-navigation">
      <div className="public-event-context">
        <Link className="public-event-back" href="/eventos">← Eventos</Link>
        <p>{eventName}</p>
      </div>
      <nav className="public-event-nav" aria-label="Competición del evento">
      {sections.map(([section, label]) => (
        <Link key={section} prefetch={false}
          aria-current={current === section ? "page" : undefined}
          href={section === "resumen" ? base : base + "/" + section}>
          {label}
        </Link>
      ))}
      </nav>
    </div>
  );
}
