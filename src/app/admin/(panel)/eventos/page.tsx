import Link from "next/link";
import { readAdminWorkspace } from "@/lib/admin-workspace";
import {
  eventDate,
  eventFormats,
} from "@/lib/events";
const views = [["activos","Activos"],["proximos","Próximos"],["finalizados","Finalizados"],["ocultos","Ocultos y privados"],["archivo","Archivo"],["papelera","Papelera"]] as const;
export default async function Events({ searchParams }: { searchParams: Promise<{ vista?: string; evento?: string }> }) {
  const { events: allEvents } = await readAdminWorkspace();
  const { vista: requested, evento } = await searchParams;
  const selected = allEvents.find((event) => event.id === evento)?.id;
  const view = views.find(([key]) => key === requested)?.[0] ?? "activos";
  const observedAt = new Date().getTime();
  const events = allEvents.filter((event) => {
    const bucket = event.management_bucket ?? "current";
    const visibility = event.public_visibility ?? "listed";
    if (view === "papelera") return bucket === "trash";
    if (view === "archivo") return bucket === "archived";
    if (view === "ocultos") return bucket === "current" && visibility !== "listed";
    if (bucket !== "current" || visibility !== "listed") return false;
    if (view === "finalizados") return event.status === "finished" || event.status === "cancelled";
    const upcoming = event.status === "published" && Date.parse(event.starts_at) > observedAt;
    return view === "proximos" ? upcoming : event.status === "draft" || (event.status === "published" && !upcoming);
  });
  return (
    <div>
      <nav className="admin-tabs season-filters" aria-label="Estado de los eventos">
        {views.map(([key,label]) => <Link key={key} aria-current={key === view ? "page" : undefined}
          href={"/admin/eventos?vista=" + key + (selected ? "&evento=" + selected : "")}>{label}</Link>)}
      </nav>
      <ul className="admin-events">
        {events.map((e) => (
          <li key={e.id}>
            <div>
              <h2>
                <Link href={`/admin/eventos/${e.id}${e.management_bucket === "trash" ? "/gestion" : ""}`}>{e.name}</Link>
              </h2>
              <p>
                {eventFormats[e.format].label} · {eventDate(e.starts_at)}
              </p>
            </div>
            <div>
              <span className="admin-status" data-tone={e.is_test === true ? "warning" : "neutral"}>
                {e.is_test === null ? "Anterior" : e.is_test ? "Prueba" : "Oficial"}
              </span>
              <span className="admin-status" data-tone={e.status === "published" ? "positive" : e.status === "cancelled" ? "danger" : "neutral"}>
                {e.status === "draft" ? "Borrador" : e.status === "published" ? "Publicado" : e.status === "finished" ? "Finalizado" : "Cancelado"}
              </span>
              <span className="admin-status" data-tone={e.registration_status === "open" ? "positive" : "neutral"}>
                Inscripciones{" "}
                {e.registration_status === "open" ? "abiertas" : "cerradas"}
              </span>
              <span className="admin-status" data-tone="neutral">{e.capacity} plazas</span>
            </div>
            <Link href={`/admin/eventos/${e.id}/gestion`}>Gestionar evento →</Link>
          </li>
        ))}
      </ul>
      {!events.length && (
        <div className="admin-empty">
          <h2>{view === "activos" ? "Aún no hay eventos activos" : "No hay eventos en esta vista"}</h2>
          {view === "activos" && <Link className="action-link" href="/admin/eventos/nuevo">Crear evento</Link>}
        </div>
      )}
    </div>
  );
}
