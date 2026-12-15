"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/owner";

export async function resolveMatch(input: {
  event: string;
  match: string;
  phase: string;
  revision: number;
  clock: number | null;
  decision: string;
  ticket: string;
}, commit: boolean) {
  const client = await requireOwner();
  const { data, error } = await client.rpc("cfp_resolve_match", {
    e: input.event, mid: input.match, phase_name: input.phase,
    expected: input.revision, clock_rev: input.clock,
    decision: input.decision, ticket: input.ticket, apply_now: commit,
  });
  if (error || !data) {
    if (error?.code === "P0001") return { error: error.message };
    throw new Error("Sin confirmación del servidor");
  }
  if (data.saved) {
    revalidatePath("/admin", "layout");
    revalidatePath("/eventos", "layout");
  }
  return { saved: Boolean(data.saved), final: Boolean(data.final), qualified: data.qualified as string | null };
}
