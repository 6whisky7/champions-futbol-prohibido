"use server";

import { requireOwner } from "@/lib/owner";
import { revalidatePath } from "next/cache";
import type { Application, MemberChecks, SavedChecks } from "@/lib/applications";
import type { RosterDraft } from "@/lib/match-lineups";

export async function reviewApplication(id: string, decision: string, revision: number, reason = "") {
  const client = await requireOwner();
  const { error } = await client.rpc("cfp_review_application_versioned", {
    aid: id, decision, expected: revision, reason,
  });
  if (error) return error.code === "P0001" ? error.message : "No se pudo confirmar la decisión. Consulta el estado de la solicitud.";
  revalidatePath("/admin", "layout");
  revalidatePath("/eventos", "layout");
  return "Guardado.";
}

export async function saveRequirements(id: string, revision: number, checks: MemberChecks[]) {
  const client = await requireOwner();
  const { data, error } = await client.rpc("cfp_save_roster_checks", { aid: id, expected: revision, checks });
  if (error || !data) return { error: error?.code === "P0001" ? error.message : "No se pudo confirmar el guardado. Puedes reintentar." };
  revalidatePath("/admin", "layout");
  return { result: data as SavedChecks };
}

export async function editTeam(eventId: string, id: string, draft: RosterDraft, revision: number, requestId: string, verified: boolean, matchId?: string) {
  const client = await requireOwner();
  const { data, error } = await client.rpc("cfp_save_team_roster", {
    e: eventId, aid: id, mid: matchId ?? null, members: draft.members,
    captain: draft.captain, origins: draft.origins, expected: revision, request_id: requestId, reason: "", verified,
  });
  if (error || typeof data?.review_pending !== "boolean") return {
    error: error?.code === "P0001" ? error.message : "No se pudo confirmar la corrección. Puedes reintentar el mismo guardado.",
  };
  revalidatePath("/admin", "layout");
  revalidatePath("/eventos", "layout");
  return { reviewPending: data.review_pending as boolean };
}

export async function editTeamIdentity(eventId: string, id: string, revision: number, name: string, crest: string) {
  const client = await requireOwner();
  const { data, error: loadError } = await client.rpc("cfp_admin_applications", { e: eventId });
  const current = (data as Application[] | null)?.find((application) => application.id === id);
  if (loadError || !current || current.review_version !== revision) return "La ficha cambió. Abre la versión actual antes de guardar.";
  const { error } = await client.rpc("cfp_edit_team", {
    e: eventId, aid: id, p: { ...current.payload, name, crest }, expected: revision, reason: "Nombre o escudo corregidos",
  });
  if (error) return error.code === "P0001" ? error.message : "No se pudo confirmar el guardado.";
  revalidatePath("/admin", "layout");
  revalidatePath("/eventos", "layout");
  return "Guardado.";
}
