"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/owner";
import { idPattern } from "@/lib/whisky-community";

export type IssuedContactLinks = {
  links?: { name: string; handle: string; token: string }[];
  error?: string;
  complete?: boolean;
};

export async function issueContactLinks(_previous: IssuedContactLinks, form: FormData): Promise<IssuedContactLinks> {
  const client = await requireOwner();
  const e = String(form.get("evento") ?? ""), aid = String(form.get("equipo") ?? "");
  const purpose = form.get("purpose");
  if (!idPattern.test(e) || !idPattern.test(aid) || (purpose !== "adult" && purpose !== "captain")
    || form.get("delivery") !== "verified") return { error: "Confirma cómo entregarás los enlaces." };
  const exclude = form.getAll("exception");
  if (exclude.length > 50 || exclude.some(slot => typeof slot !== "string" || !/^\d{1,2}$/.test(slot))) {
    return { error: "Revisa los integrantes seleccionados." };
  }
  const { data, error } = await client.rpc("cfp_issue_contact_links", { e, aid, purpose, exclude_slots: exclude.map(Number) });
  if (error || !Array.isArray(data)) return { error: "No se pudieron generar los enlaces. Revisa el estado del equipo." };
  revalidatePath("/admin/privacidad/contactos");
  return { complete: true, links: data };
}

export async function changeTeamContact(form: FormData) {
  const client = await requireOwner();
  const field = (name: string) => String(form.get(name) ?? "").trim();
  const e = field("evento"), aid = field("equipo"), authorization = field("authorization");
  const rawSlot = field("slot");
  if (!idPattern.test(e) || !idPattern.test(aid) || !/^\d{1,2}$/.test(rawSlot)) redirect("/admin/privacidad/contactos");
  const base = "/admin/privacidad/contactos?evento=" + e;
  const anchor = "#contact-" + aid + "-" + rawSlot;
  const operation = field("operation");
  let saved = false;
  if (operation === "withdraw" && idPattern.test(authorization)) {
    const value = await client.rpc("cfp_revoke_team_contact", { e, aid, auth_id: authorization });
    saved = !value.error && value.data === true;
  } else if (operation === "clear-hold" && field("adultVerified") === "yes") {
    const value = await client.rpc("cfp_clear_contact_hold", { e, aid, slot: Number(rawSlot), expected_handle: field("confirmedAccount") });
    saved = !value.error && value.data === true;
  } else if (operation === "authorize" && field("verified") === "yes") {
    const day = field("day"), account = field("confirmedAccount"), name = field("name");
    if (/^\d{4}-\d{2}-\d{2}$/.test(day) && account.length <= 25 && name.length <= 40) {
      const value = await client.rpc("cfp_authorize_team_contact", {
        e, aid, slot: Number(rawSlot), expected_roblox: name, confirmed_account: account, confirmed_on: day,
        evidence: field("reference"), representation: "guardian", guardian: field("guardian") || null,
      });
      saved = !value.error && typeof value.data === "string";
    }
  }
  if (saved) {
    revalidatePath("/eventos/" + e + "/equipos");
    revalidatePath("/admin/privacidad/contactos");
  }
  const outcome = operation === "authorize" ? "activo" : operation === "withdraw" ? "retirado" : "desbloqueado";
  redirect(base + "&contacto=" + aid + "-" + rawSlot + "&estado=" + (saved ? outcome : "error") + anchor);
}
