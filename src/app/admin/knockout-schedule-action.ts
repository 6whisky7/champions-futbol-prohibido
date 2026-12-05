"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/owner";
import { costaRicaInstant } from "@/lib/event-setup";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export type KnockoutScheduleDraft = { id: string; date: string; tentative: boolean };

export async function saveKnockoutSchedule(
  event: string, revision: number, drafts: KnockoutScheduleDraft[], reason: string, key: string,
) {
  const client = await requireOwner();
  const fail = (message: string) => ({ ok: false as const, message });
  if (!uuid.test(event) || !uuid.test(key) || !Number.isSafeInteger(revision) ||
      !Array.isArray(drafts) || drafts.length < 1 || drafts.length > 16 || typeof reason !== "string") {
    return fail("Revisa los horarios y el motivo del cambio.");
  }
  const changes = [];
  for (const draft of drafts) {
    if (!draft || !uuid.test(draft.id) || typeof draft.date !== "string" || typeof draft.tentative !== "boolean")
      return fail("Revisa los datos del partido.");
    const date = draft.date ? costaRicaInstant(draft.date) : null;
    if (draft.date && !date) return fail("Indica una fecha y hora válidas en Costa Rica.");
    changes.push({ id: draft.id, date, tentative: Boolean(date && draft.tentative) });
  }
  const { data, error } = await client.rpc("cfp_save_knockout_schedule", {
    e: event, expected: revision, changes, reason: reason.trim(), request_key: key,
  });
  if (error || !data) return fail(error?.code === "P0001" ? error.message : "No se pudo confirmar el guardado. Puedes reintentar.");
  revalidatePath("/admin", "layout");
  revalidatePath("/eventos", "layout");
  return { ok: true as const, revision: data.revision as number, message: "Horarios guardados." };
}
