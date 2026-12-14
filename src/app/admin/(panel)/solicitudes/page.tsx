import {accountsEnabled} from "@/lib/astra";
import {AstraReview} from "@/components/astra-review";
import { SelectAdminEvent } from "@/components/select-admin-event";
import { readAdminWorkspace, selectWorkspaceEvent } from "@/lib/admin-workspace";
import { ApplicationManager } from "@/components/application-manager";
import { rosterSettings, type Application } from "@/lib/applications";
import Link from "next/link";
export const dynamic = "force-dynamic";
export default async function Applications({
  searchParams,
}: {
  searchParams: Promise<{
    evento?: string;
    vista?: string;
    solicitud?: string;
  }>;
}) {
  const { client, events } = await readAdminWorkspace();
  const { evento, vista, solicitud } = await searchParams;
  const event = selectWorkspaceEvent(events, "/admin/solicitudes", { evento, vista, solicitud });
  if (!event) return <div><SelectAdminEvent invalid={Boolean(evento)} /></div>;
  const [result, league, pilot] = await Promise.all([
    client.rpc("cfp_admin_applications", { e: event.id }),
    client.rpc("cfp_league_read", { e: event.id, admin: true }),
    accountsEnabled?client.rpc("astra_me",{op:"admin",d:{event:event.id}}):null,
  ]);
  if (result.error || league.error) throw new Error("No se pudieron cargar las solicitudes.");
  return (
    <div className="admin-requests">
      {vista === "approved" && <p><Link href={"/admin/privacidad/contactos?evento=" + event.id}>Gestionar contactos públicos de los titulares</Link></p>}
      {accountsEnabled&&<AstraReview event={event.id} data={pilot?.data}/>}
      <ApplicationManager invites={pilot?.data?.requests??[]}
        initialFilter={vista ?? "pending"}
        initialSelected={solicitud}
        key={event.id + (vista ?? "pending") + (solicitud ?? "")}
        eventId={event.id}
        capacity={event.capacity}
        identityLocked={["active", "closed"].includes(league.data?.state)}
        locked={["cancelled", "finished"].includes(event.status)}
        roster={rosterSettings(event.competition_setup)}
        open={event.registration_status === "open"}
        items={result.data as Application[]}
      />
    </div>
  );
}
