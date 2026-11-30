"use server";

import { requireOwner } from "@/lib/owner";
import type { ClockOperation, MatchControl, ScoreSide } from "@/lib/live";

type ControlResult = { now: string; control: MatchControl } | { error: string };
export async function changeMatchClock(
  event: string,
  match: string,
  operation: ClockOperation,
  revision: number,
  requestId: string,
  side?: ScoreSide,
): Promise<ControlResult> {
  const client = await requireOwner();
  const { data, error } = await client.rpc("cfp_control_match", { e: event, mid: match, op: operation, expected: revision, key: requestId, side: side ?? null });
  if (error) return { error: error.code === "P0001" ? error.message : "No se pudo confirmar la acción. Revisa la conexión." };
  return data as ControlResult;
}
