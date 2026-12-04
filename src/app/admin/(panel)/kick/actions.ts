"use server";

import { requireOwner } from "@/lib/owner";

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
  return { liveUntil: data ?? null, message: operation === "start" ? "Aviso activado." : "Aviso apagado." };
}
