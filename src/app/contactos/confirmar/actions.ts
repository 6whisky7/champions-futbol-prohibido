"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { teamContactNoticeVersion } from "@/lib/team-contact-notice";

type Invitation = { purpose: "captain" | "adult"; team: string; event: string; name: string; statement: string; version: string };
type Result = Invitation | { done: true } | { mismatch: true } | { unavailable: true } | null;

export async function contactInvitation(code: string, acceptance?: { version: string; approved: boolean; account: string }): Promise<Result> {
  if (typeof code !== "string" || !/^[a-f0-9]{64}$/.test(code)) return null;
  if (acceptance && (acceptance.approved !== true || acceptance.version !== teamContactNoticeVersion
    || typeof acceptance.account !== "string" || !/^@?[A-Za-z0-9_.]{1,24}$/.test(acceptance.account.trim()))) return { mismatch: true };
  const client = await createClient();
  const { data, error } = await client.rpc("cfp_contact_invitation", {
    code, confirmation: acceptance?.version ?? null, account: acceptance?.account.trim() ?? null,
  });
  if (error) return { unavailable: true };
  if (acceptance && data?.done === true) {
    revalidatePath("/admin/privacidad/contactos");
    revalidatePath("/eventos/[id]/equipos", "page");
  }
  return data as Result;
}
