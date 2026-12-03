import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { eventColumns, type TournamentEvent } from "@/lib/events";
import { requireOwner } from "@/lib/owner";

export type WorkspaceEvent = TournamentEvent & { roster_locked: boolean };

// Layout and pages share one owner-verified read within the same server render.
export const readAdminWorkspace = cache(async () => {
  const client = await requireOwner();
  const { data, error } = await client.from("cfp_events")
    .select(eventColumns + ",roster_locked").order("starts_at");
  if (error) throw new Error("No se pudieron cargar los eventos.");
  return { client, events: (data ?? []) as unknown as WorkspaceEvent[] };
});

export function selectWorkspaceEvent(
  events: WorkspaceEvent[],
  path: string,
  query: Record<string, string | string[] | undefined>,
) {
  if (query.evento !== undefined) return events.find((item) => item.id === query.evento);
  const now = Date.now();
  const active = events.filter((item) => item.status === "published" && item.is_test !== true &&
    item.public_visibility === "listed" && item.management_bucket === "current" &&
    Date.parse(item.starts_at) <= now);
  if (active.length !== 1) return undefined;

  const params = new URLSearchParams({ evento: active[0].id });
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) {
      for (const entry of typeof value === "string" ? [value] : value) params.append(key, entry);
    }
  }
  redirect(path + "?" + params);
}
