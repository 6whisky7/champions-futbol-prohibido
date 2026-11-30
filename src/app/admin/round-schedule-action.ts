"use server";
import type { ScheduleRow } from "@/lib/round-planning";
import { requireOwner } from "@/lib/owner";
import { revalidatePath } from "next/cache";

const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export async function saveRoundSchedule(
  eventId: string,
  round: number,
  rows: ScheduleRow[],
  expected: number,
  reason: string,
  requestKey: string,
) {
  const client = await requireOwner();
  const fail = (error: string, uncertain = false) => ({ saved: [], unchanged: [], replayed: false, error, uncertain });
  if (
    !uuid.test(eventId) || !uuid.test(requestKey) || !Number.isInteger(round) || round < 1 ||
    !Array.isArray(rows) || rows.length < 1 || rows.length > 48 ||
    !Number.isInteger(expected) || expected < 0 || expected > 2147483647 ||
    typeof reason !== "string" || reason.trim().length < 3 || reason.length > 900 ||
    rows.some((row) => !row || typeof row.id !== "string" || !uuid.test(row.id) ||
      typeof row.date !== "string" || !iso.test(row.date) ||
      (row.room !== undefined && (!Number.isInteger(row.room) || row.room < 1 || row.room > 24)) ||
      !Number.isFinite(Date.parse(row.date)) || new Date(row.date).toISOString() !== row.date)
  ) return fail("Revisa jornada, fechas y motivo.");

  try {
    const { data, error } = await client.rpc("cfp_save_round_schedule", {
      e: eventId, target_round: round, rows: rows.map(({ id, date, room }) => ({ id: id.toLowerCase(), date, ...(room === undefined ? {} : { room }) })),
      expected, reason: reason.trim(), request_key: requestKey,
    });
    if (error?.code === "P0001") return fail(error.message);
    if (error || !data) return fail("No se pudo comprobar el guardado. Reintenta esta misma revisión para recuperar la confirmación.", true);
    if (data.saved.length) {
      revalidatePath("/admin", "layout");
      revalidatePath("/eventos", "layout");
    }
    return { saved: data.saved as string[], unchanged: data.unchanged as string[], replayed: data.replayed === true, error: null, uncertain: false };
  } catch {
    return fail("Se cortó la conexión. Reintenta esta misma revisión para recuperar la confirmación.", true);
  }
}
