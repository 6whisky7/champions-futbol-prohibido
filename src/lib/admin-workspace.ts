import "server-only";
import { cache } from "react";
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
