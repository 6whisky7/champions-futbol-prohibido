import Link from "next/link";
import { requireOwner } from "@/lib/owner";
import {
  eventColumns,
  eventDate,
  eventFormats,
  type TournamentEvent,
} from "@/lib/events";
const views = [["activos","Activos"],["proximos","Próximos"],["finalizados","Finalizados"],["ocultos","Ocultos y privados"],["archivo","Archivo"],["papelera","Papelera"]] as const;
export default async function Events({ searchParams }: { searchParams: Promise<{ vista?: string }> }) {
  const client = await requireOwner();
  const { data, error } = await client
    .from("cfp_events")
    .select(eventColumns)
    .order("starts_at");
  if (error) throw new Error("No se pudieron consultar los eventos.");
  const requested = (await searchParams).vista;
  const view = views.find(([key]) => key === requested)?.[0] ?? "activos";
  const observedAt = new Date().getTime();
  const events = (data as TournamentEvent[]).filter((event) => {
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
    <main>
      <nav className="admin-tabs season-filters" aria-label="Estado de los eventos">
        {views.map(([key,label]) => <Link key={key} aria-current={key === view ? "page" : undefined}
          href={"/admin/eventos?vista=" + key}>{label}</Link>)}
      </nav>
      <p className="admin-note">
        Los borradores solo son visibles para ti. Abrir inscripciones requiere
        un evento publicado.
      </p>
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
              <span className="admin-status">
                {e.is_test === null ? "ANTERIOR · SIN CLASIFICAR" : e.is_test ? "PRUEBA" : "OFICIAL"} · {e.status === "draft" ? "Borrador" : e.status === "published" ? "Publicado" : e.status === "finished" ? "Finalizado" : "Cancelado"}
              </span>
              <span className="admin-status">
                Inscripciones{" "}
                {e.registration_status === "open" ? "abiertas" : "cerradas"}
              </span>
              <span>{e.capacity} plazas</span>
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
    </main>
  );
}
