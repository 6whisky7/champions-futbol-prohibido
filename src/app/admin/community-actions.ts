"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/owner";
import { idPattern, ideaStates } from "@/lib/whisky-community";

export async function moderateCommunity(_message: string, form: FormData) {
  const client = await requireOwner();
  const operation = String(form.get("operation") ?? "");
  const id = String(form.get("idea") ?? "");
  const flags = operation === "flags";
  if (!flags && (!idPattern.test(id) || (operation !== "review" && !Object.hasOwn(ideaStates, operation)))) {
    return "Revisa la operación.";
  }
  const { error } = await client.rpc("cfp_community_moderate", {
    id: flags ? null : id, operation,
    data: flags ? {
      suggestions: form.has("suggestions"), votes: form.has("votes"), predictions: form.has("predictions"),
    } : {},
  });
  if (error) return "No se pudo guardar. Vuelve a intentarlo.";
  revalidatePath("/admin/comunidad");
  return flags ? "Controles guardados." : "Moderación guardada.";
}
