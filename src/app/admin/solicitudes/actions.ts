"use server";
import { requireOwner } from "@/lib/owner";
import { revalidatePath } from "next/cache";
import { validateApplication } from "@/lib/application-validation";
import { rosterSettings, type ApplicationPayload } from "@/lib/applications";
export async function reviewApplication(
  id: string,
  decision: string,
  reason: string,
  p: ApplicationPayload | null = null,
) {
  const client = await requireOwner();
  const { error } = await client.rpc("cfp_review_application", {
    aid: id,
    decision,
    reason,
    p,
  });
  if (error) return error.message;
  revalidatePath("/admin/solicitudes");
  revalidatePath("/eventos", "layout");
  return "Guardado.";
}
export async function setRequirement(id:string,member_index:number,requirement:string,checked:boolean,reason:string){
  const c=await requireOwner();
  const {error}=await c.rpc("cfp_set_requirement",{aid:id,member_index,requirement,checked,reason});
  if(error)return error.message;
  revalidatePath("/admin/solicitudes");revalidatePath("/admin");
  return "Comprobación guardada.";
}


export async function editTeam(eventId: string, id: string, payload: ApplicationPayload, revision: number, reason: string) {
  const client = await requireOwner();
  if (![eventId, id].every((key) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(key)) ||
    !Number.isInteger(revision) || revision < 0 || typeof reason !== "string" ||
    reason.trim().length < 3 || reason.trim().length > 1000)
    return "Indica un motivo y abre la versión vigente de la ficha.";
  const event = await client.from("cfp_events").select("competition_setup").eq("id", eventId).maybeSingle();
  if (!event.data || event.error) return "No se pudo comprobar la configuración de la edición.";
  const issues = validateApplication(payload, { strictSpaces: false, roster: rosterSettings(event.data.competition_setup) });
  if (issues.length) return issues[0].message;
  const { error } = await client.rpc("cfp_edit_team", { e: eventId, aid: id, p: payload, expected: revision, reason: reason.trim() });
  if (error) return error.code === "P0001" ? error.message : "No se pudo confirmar la corrección. Actualiza la ficha para comprobar el estado.";
  revalidatePath("/admin", "layout");
  revalidatePath("/eventos", "layout");
  return "Guardado.";
}
