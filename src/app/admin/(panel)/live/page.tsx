import { SelectAdminEvent } from "@/components/select-admin-event";
import Link from "next/link";
import { readAdminWorkspace, selectWorkspaceEvent } from "@/lib/admin-workspace";
import type { LiveDocument, LiveAdmin } from "@/lib/live";
import { LiveWorkspace } from "@/components/live-workspace";
export default async function AdminLive({
  searchParams,
}: {
  searchParams: Promise<{ evento?: string }>;
}) {
  const [{ client: c, events }, { evento }] = await Promise.all([readAdminWorkspace(), searchParams]);
  const event = selectWorkspaceEvent(events, "/admin/live", { evento });
  if (!event) return <div><SelectAdminEvent invalid={Boolean(evento)} /></div>;
  if (event.management_bucket === "trash") return <div className="admin-empty"><h2>Evento en papelera</h2>
    <Link href={"/admin/eventos/" + event.id + "/gestion"}>Gestionar evento</Link></div>;
  if (event.status !== "published")
    return (
      <div className="admin-empty">
        <h2>El borrador sigue privado</h2>
        <p>
          Publica el evento para utilizar LIVE y las vistas públicas de OBS.
          Esto no abre sus inscripciones ni genera partidos.
        </p>
        <Link className="action-link" href={`/admin/eventos/${event.id}`}>
          Configurar evento
        </Link>
      </div>
    );
  const [live, admin] = await Promise.all([
    c.rpc("cfp_live_read", { e: event.id }),
    c.rpc("cfp_live_admin", { e: event.id }),
  ]);
  if (live.error || admin.error) throw Error("No se pudo consultar LIVE.");
  return (
    <div>
      <LiveWorkspace
        key={event.id}
        initial={live.data as LiveDocument}
        admin={admin.data as LiveAdmin}
        publicAvailable={!event.is_test && event.public_visibility !== "private"}
      />
    </div>
  );
}
