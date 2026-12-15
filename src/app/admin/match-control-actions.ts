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
  const { data, error } = await client.rpc("cfp_control_match", {
    e: event,
    mid: match,
    op: operation,
    expected: revision,
    key: requestId,
    side: side ?? null,
  });
  if (error)
    return {
      error:
        error.code === "P0001"
          ? error.message
          : "No se pudo confirmar la acción. Revisa la conexión.",
    };
  return data as ControlResult;
}

export async function updateParticipation(
  event: string,
  match: string,
  revision: number,
  key: string,
  command: object,
): Promise<ControlResult> {
  const client = await requireOwner();
  const stats = "op" in command && ["credit","remove","mvp","tab","repair"].includes(String(command.op));
  const { data, error } = await client.rpc(stats ? "cfp_stats_command" : "cfp_j00_command", {
    e: event,
    mid: match,
    expected: revision,
    request_id: key,
    p: command,
  });
  if (error)
    return {
      error:
        error.code === "P0001"
          ? error.message
          : "No se pudo confirmar la acción. Verifica el recibo.",
    };
  return data as ControlResult;
}

export async function clockReceipt(
  event: string,
  match: string,
  key: string,
): Promise<ControlResult | null> {
  const client = await requireOwner();
  const { data, error } = await client.rpc("cfp_j00_receipt", {
    e: event,
    mid: match,
    request_id: key,
  });
  if (error) return { error: "No se pudo consultar el recibo." };
  return data;
}
