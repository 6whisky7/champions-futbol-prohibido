import Link from "next/link";
import { notFound } from "next/navigation";
import { randomUUID } from "node:crypto";
import { requireOwner } from "@/lib/owner";
import { eventColumns, eventDate, type TournamentEvent } from "@/lib/events";
import { managementActions, type EventManagement, type ManagementOperation } from "@/lib/event-management";
import { changeEventManagement } from "@/app/admin/management-actions";
import { ManagementConfirm } from "@/components/management-confirm";

export default async function ManageEdition({ params }: { params: Promise<{ id: string }> }) {
  const c = await requireOwner();
  const { id } = await params;
  if (!/^[a-f0-9-]{36}$/i.test(id)) notFound();
  const [eventResult, management] = await Promise.all([
    c.from("cfp_events").select(eventColumns).eq("id",id).maybeSingle(),
    c.rpc("cfp_event_management_read", { e: id }),
  ]);
  if (eventResult.error || management.error) throw new Error("No se pudo consultar la edición.");
  if (!eventResult.data || !management.data) notFound();
  const event = eventResult.data as TournamentEvent;
  const info = management.data as EventManagement;
  const trash = event.management_bucket === "trash";
  const state = event.management_bucket === "archived" ? "En archivo" : trash ? "En papelera" : "En vista principal";
  const visibility = event.public_visibility === "private" ? "Privado" : event.public_visibility === "unlisted" ? "Solo con enlace" : "Listado si está publicado";
  const options: ManagementOperation[] = ["duplicate"];
  if (!info.locked) {
    if (trash) options.unshift("restore");
    else {
      if (event.public_visibility !== "unlisted") options.push("unlist");
      if (event.public_visibility !== "private") options.push("privatize");
      if (event.public_visibility !== "listed") options.push("list");
      options.push(event.management_bucket === "archived" ? "restore" : "archive", "trash");
    }
  }
  return <main className="admin-editor management-page-controls">
    <nav className="admin-tabs" aria-label="Navegación del evento">
      <Link href="/admin/eventos">← Eventos</Link>
      {!trash && <Link href={"/admin/eventos/" + id}>Configuración del evento</Link>}
    </nav>
    <section className="admin-surface">
      <h2>Gestionar la edición</h2>
      <p>{event.name}</p>
      <p>{state} · {visibility}</p>
      <p>{info.teams} equipos aprobados · {info.applications} solicitudes registradas · {info.results} resultados registrados</p>
      {info.locked && <p className="locked-note">La visibilidad y el traslado están bloqueados mientras se prepara el inicio, se reciben inscripciones o hay competición en curso.</p>}
      {options.map((key) => <details className="management-option" key={key}>
        <summary>{managementActions[key].label}</summary>
        <p>{managementActions[key].description}</p>
        <ManagementConfirm submit={changeEventManagement} label={managementActions[key].label} key={event.updated_at}>
          <input type="hidden" name="event" value={id} />
          <input type="hidden" name="operation" value={key} />
          <input type="hidden" name="expected" value={event.updated_at} />
          <input type="hidden" name="request_key" value={randomUUID()} />
          {key === "duplicate" && <label>Inicio de la nueva edición · Costa Rica<input name="starts" type="datetime-local" required /></label>}
        </ManagementConfirm>
      </details>)}
    </section>
    <section className="admin-surface"><h2>Historial de gestión</h2>
      {info.history.length ? <ol>{info.history.map((entry) => <li key={entry.at}>
        <strong>{managementActions[entry.action].label}</strong><p>{eventDate(entry.at)} · {entry.reason}</p>
      </li>)}</ol> : <p>Aún no hay cambios de organización.</p>}
    </section>
  </main>;
}
