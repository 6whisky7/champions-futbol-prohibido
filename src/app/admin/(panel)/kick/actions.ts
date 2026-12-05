"use server";

import { requireOwner } from "@/lib/owner";
import { revalidatePath } from "next/cache";
import { kickConfigured, readKickStream, subscribeKickChannel } from "@/lib/kick-api";

export type KickNoticeResult = { liveUntil: string | null; message?: string; error?: string };

export async function updateKickNotice(previous: KickNoticeResult, form: FormData): Promise<KickNoticeResult> {
  const client = await requireOwner();
  const operation = form.get("operation");
  if (operation !== "start" && operation !== "stop") {
    return { liveUntil: previous.liveUntil, error: "Elige si vas a activar o apagar el aviso." };
  }
  const { data, error } = await client.rpc("cfp_set_kick_notice", { active: operation === "start" });
  if (error || (operation === "start" && typeof data !== "string")) {
    return { liveUntil: previous.liveUntil, error: "No se pudo confirmar el cambio. Consulta el estado antes de reintentar." };
  }
  revalidatePath("/admin/kick");
  return { liveUntil: data ?? null, message: operation === "start" ? "Aviso activado." : "Aviso apagado." };
}

export async function manageKickAutomation(_previous: string, form: FormData) {
  const client = await requireOwner();
  const action = form.get("automation");
  if (action === "disable") {
    const { error } = await client.rpc("cfp_kick_configure", { enabled: false, channel: null });
    if (error) return "No se pudo pausar la automatización.";
    revalidatePath("/admin/kick");
    return "Automatización pausada.";
  }
  if (!kickConfigured()) return "Faltan las credenciales de la aplicación oficial de Kick.";
  let channel: number | null = null;
  try {
    if (action === "enable") {
      channel = await subscribeKickChannel();
      const { error } = await client.rpc("cfp_kick_configure", { enabled: true, channel });
      if (error) return "Kick autorizó la suscripción, pero CFP no pudo guardar su estado.";
    } else if (action === "reconcile") {
      const { data, error } = await client.rpc("cfp_kick_status_admin");
      if (error || !data?.enabled || !Number.isSafeInteger(data.channel_id))
        return "Conecta primero la automatización.";
      channel = data.channel_id;
      if (data.attempted_at && Date.now() - Date.parse(data.attempted_at) < 30000)
        return "Espera 30 segundos entre comprobaciones.";
    } else return "Selecciona una operación.";
    const { observed, started } = await readKickStream(channel!);
    const { data: updated, error } = await client.rpc("cfp_kick_reconcile", { channel, observed, started, outcome: "ok" });
    if (error) return "Kick respondió, pero CFP no pudo guardar la lectura.";
    revalidatePath("/admin/kick");
    return updated ? "Estado de Kick actualizado." : "Se conservó una actualización más reciente.";
  } catch (error) {
    const outcome = error instanceof Error && error.message === "authorization" ? "authorization" : "api_error";
    if (channel) await client.rpc("cfp_kick_reconcile", { channel, observed: new Date().toISOString(), started: null, outcome });
    revalidatePath("/admin/kick");
    return outcome === "authorization" ? "Kick no autorizó la consulta. Revisa los permisos de la aplicación."
      : "La API oficial de Kick no respondió como se esperaba. El aviso manual sigue disponible.";
  }
}
