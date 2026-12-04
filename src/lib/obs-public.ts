import "server-only";
import { createClient } from "@/lib/supabase/server";
import { publicEvent } from "@/lib/public-competition";
import type { League } from "@/lib/league/types";
import type { Knockout } from "@/lib/knockout";
import { unresolved } from "@/lib/public-matches";
import type { PublicLive } from "@/lib/live";
import type { ObsDocument, ObsView } from "@/lib/obs-types";
export async function publicObs(
  id: string,
  view: string,
  query: URLSearchParams,
): Promise<ObsDocument | null> {
  if (
    !/^[a-f0-9-]{36}$/i.test(id) ||
    !["marcador", "clasificacion", "cuadro"].includes(view)
  )
    return null;
  if (view === "marcador") {
    const c = await createClient(),
      { data, error } = await c.rpc("cfp_live_public", { e: id });
    if (error) throw Error("No se pudo consultar el marcador público.");
    if (!data) return null;
    const live = data as PublicLive,
      wanted = query.get("partido"),
      match = wanted
        ? live.matches.find((m) => m.id === wanted)
        : (live.matches.find((m) => m.control && !m.control.finished_at && unresolved(m.kind)) ?? live.matches.find(
            (m) => m.active && m.home && m.away && unresolved(m.kind),
          ) ?? live.matches[0]);
    if (wanted && !match) return null;
    return {
      event: live.event,
      now: live.now,
      view: "marcador",
      match: match ?? null,
    };
  }
  const client = await createClient();
  const [event, result] = await Promise.all([
    publicEvent(id),
    client.rpc(view === "clasificacion" ? "cfp_league_read" : "cfp_knockout_read", { e: id, admin: false }),
  ]);
  if (!event) return null;
  if (result.error) throw Error("No se pudo consultar la fuente pública.");
  const base = {
    event: { id: event.id, name: event.name },
    now: new Date().toISOString(),
    view: view as ObsView,
  };
  if (view === "clasificacion") {
    const league = result.data as League | null;
    const rows = league?.table ?? [],
      page = Math.max(
        1,
        Math.min(
          Math.ceil(rows.length / 12) || 1,
          Number.parseInt(query.get("pagina") ?? "1", 10) || 1,
        ),
      );
    return {
      ...base,
      table: rows.slice((page - 1) * 12, page * 12),
      leagueState: league?.state,
      format: league?.format,
      qualified: league?.qualified,
      page,
      total: rows.length,
    };
  }
  const k = result.data as Knockout | null,
    requested = query.has("ronda") ? Number(query.get("ronda")) : null,
    round =
      requested !== null && k?.matches.some((m) => m.round === requested)
        ? requested
        : null;
  return {
    ...base,
    knockout: k
      ? {
          state: k.state,
          teams: k.teams.map(({ id, name, crest, seed, dq }) => ({
            id,
            name,
            crest,
            seed,
            dq,
          })),
          matches: k.matches,
        }
      : null,
    round,
  };
}
