"use server";
import { gate } from "@/lib/astra-server";
import { accountsEnabled } from "@/lib/astra";
import { requireOwner } from "@/lib/owner";
import { revalidatePath } from "next/cache";
export async function checkSlot(op: string, fields: Record<string, unknown>) {
  if (
    !accountsEnabled ||
    !["lookup", "receipt", "revoke", "rotate", "replace"].includes(op) ||
    JSON.stringify(fields).length > 600
  )
    return { error: "Revisa los datos." };
  return gate(op, fields);
}
export async function resolveClaim(form: FormData) {
  if (!accountsEnabled) throw Error("Fuera del piloto");
  const owner = await requireOwner();
  const { error } = await owner.rpc("astra_me", {
    op: "resolve",
    d: {
      id: form.get("id"),
      decision: form.get("decision"),
      checked: form.has("checked"),
      reason: form.get("reason"),
    },
  });
  if (error)
    throw Error("Comprueba el vínculo y el motivo. No se pudo guardar.");
  revalidatePath("/admin/solicitudes");
}
