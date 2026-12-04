import { requireOwner } from "@/lib/owner";
import { KickNoticeForm } from "@/components/kick-notice-form";

export default async function AdminKickNotice() {
  const client = await requireOwner();
  const { data, error } = await client.rpc("cfp_kick_notice");
  return <section className="admin-surface" aria-labelledby="kick-settings-title">
    <h2 id="kick-settings-title">Directo de Whisky ZC</h2>
    {error ? <p role="alert">No se pudo consultar el aviso. Vuelve a cargar la página.</p> :
      <KickNoticeForm key={data ?? "off"} liveUntil={data ?? null} />}
  </section>;
}
