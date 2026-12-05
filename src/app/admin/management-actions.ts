"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/owner";
import { costaRicaInstant } from "@/lib/event-setup";
import { managementActions } from "@/lib/event-management";

const validId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export async function changeEventManagement(_previous: string, form: FormData) {
  const c = await requireOwner();
  const e = String(form.get("event")), operation = String(form.get("operation"));
  const expected = String(form.get("expected")), request_key = String(form.get("request_key"));
  const reason = String(form.get("reason") ?? "").trim();
  if (!validId.test(e) || !validId.test(request_key) || !Object.hasOwn(managementActions,operation) ||
    !Number.isFinite(Date.parse(expected)) || reason.length < 3 || reason.length > 1000 || form.get("confirm") !== "on")
    return "Revisa los datos y confirma la acción.";
  const starts = operation === "duplicate" ? costaRicaInstant(String(form.get("starts") ?? "")) : null;
  if (operation === "duplicate" && !starts) return "Indica una fecha de inicio válida.";
  const { error, data } = await c.rpc("cfp_manage_event", { e, operation, reason, expected, request_key, starts });
  if (error || !data) return error?.code === "P0001" ? error.message : "No se pudo confirmar la acción. Actualiza para revisar.";
  revalidatePath("/admin", "layout");
  revalidatePath("/eventos", "layout");
  revalidatePath("/");
  if (operation === "duplicate") redirect("/admin/eventos/" + data.id + "?guardado=1");
  return "Estado actualizado.";
}

export async function confirmRound(_previous: string, form: FormData) {
  const c = await requireOwner();
  const e = String(form.get("event")), jornada = Number(form.get("round")), expected = String(form.get("signature"));
  const reason = String(form.get("reason") ?? "").trim();
  if (!validId.test(e) || !Number.isSafeInteger(jornada) || jornada < 1 || !/^[0-9a-f]{64}$/.test(expected) ||
    form.get("confirm") !== "on" || (reason.length > 0 && reason.length < 3) || reason.length > 1000) return "Revisa la jornada y confirma el cierre.";
  const { error } = await c.rpc("cfp_close_round", { e, jornada, expected, reason: reason || null });
  if (error) return error.code === "P0001" ? error.message : "No se pudo confirmar el cierre. Vuelve a revisar.";
  revalidatePath("/admin/eventos/" + e + "/jornadas");
  revalidatePath("/admin/calendario");
  redirect("/admin/calendario?evento=" + e + "&jornada=" + jornada + "&cierre=jornada");
}
