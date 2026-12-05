import { requireOwner } from "@/lib/owner";
import { KickNoticeForm } from "@/components/kick-notice-form";
import { KickAutomationForm } from "@/components/kick-automation-form";
import { kickConfigured } from "@/lib/kick-api";
import { eventDate } from "@/lib/events";

export default async function AdminKickNotice() {
  const client = await requireOwner();
  const [{ data, error }, { data: status, error: statusError }] = await Promise.all([
    client.rpc("cfp_kick_notice"), client.rpc("cfp_kick_status_admin"),
  ]);
  const ready = kickConfigured(), enabled = status?.enabled === true;
  return <div className="community-admin">
    <section className="admin-surface" aria-labelledby="kick-auto-title">
      <h2 id="kick-auto-title">Automatización de Kick</h2>
      <p>{enabled ? "Suscripción habilitada para whiskyzc1." :
        ready ? "Canal listo para conectar." : "Pendiente de configurar la aplicación oficial de Kick."}</p>
      {statusError && <p role="alert">No se pudo consultar la automatización.</p>}
      {enabled && <p>{status.online ? "Kick registró un directo." :
        status.synced_at ? "La última lectura indica que no hay directo activo." : "Aún sin una lectura del canal."}</p>}
      {status?.synced_at && <p>Última sincronización · {eventDate(status.synced_at)} ({status.source === "webhook" ? "evento de Kick" : "consulta oficial"})</p>}
      {status?.last_error && <p role="alert">{status.last_error === "authorization" ? "Kick rechazó la autorización de la última consulta." : "Falló la última consulta a Kick."}</p>}
      {enabled && !ready && <p role="alert">Faltan credenciales de servidor. Puedes pausar la automatización.</p>}
      {!statusError && <KickAutomationForm ready={ready} enabled={enabled} />}
    </section>
    <section className="admin-surface" aria-labelledby="kick-settings-title">
      <h2 id="kick-settings-title">Aviso manual de emergencia</h2>
      {error ? <p role="alert">No se pudo consultar el aviso. Vuelve a cargar la página.</p> :
        <KickNoticeForm key={data ?? "off"} liveUntil={data ?? null} automatic={enabled} />}
    </section>
  </div>;
}
