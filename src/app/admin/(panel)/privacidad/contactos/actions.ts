"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/owner";
import { idPattern } from "@/lib/whisky-community";

export async function changeTeamContact(form: FormData) {
  const client = await requireOwner();
  const field = (name: string) => String(form.get(name) ?? "").trim();
  const e = field("evento"), aid = field("equipo"), authorization = field("authorization");
  const rawSlot = field("slot");
  if (!idPattern.test(e) || !idPattern.test(aid) || !/^\d{1,2}$/.test(rawSlot)) redirect("/admin/privacidad/contactos");
  const view = field("vista");
  const base = "/admin/privacidad/contactos?evento=" + e + (["pendientes", "autorizados"].includes(view) ? "&vista=" + view : "");
  const anchor = "#contact-" + aid + "-" + rawSlot;
  const operation = field("operation");
  let saved = false;
  if (operation === "withdraw" && idPattern.test(authorization)) {
    const value = await client.rpc("cfp_revoke_team_contact", { e, aid, auth_id: authorization });
    saved = !value.error && value.data === true;
  } else if (operation === "authorize" && field("verified") === "yes") {
    const day = field("day"), account = field("confirmedAccount"), name = field("name");
    if (/^\d{4}-\d{2}-\d{2}$/.test(day) && account.length <= 25 && name.length <= 40) {
      const value = await client.rpc("cfp_authorize_team_contact", {
        e, aid, slot: Number(rawSlot), expected_roblox: name, confirmed_account: account, confirmed_on: day,
        evidence: field("reference"), representation: field("representation"), guardian: field("guardian") || null,
      });
      saved = !value.error && typeof value.data === "string";
    }
  }
  if (saved) {
    revalidatePath("/eventos/" + e + "/equipos");
    revalidatePath("/admin/privacidad/contactos");
  }
  redirect(base + "&contacto=" + aid + "-" + rawSlot + "&estado=" + (saved ? (operation === "authorize" ? "activo" : "retirado") : "error") + anchor);
}
