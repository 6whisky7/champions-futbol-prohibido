import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { CompetitionFeed } from "./live";
import type { MatchDetailFeed, MatchLineups } from "./match-lineups";
import { matchRound } from "./match-round";

export async function readMatchPanel(client: SupabaseClient, event: string, match: string, admin = false) {
  const { data, error } = await client.rpc("cfp_match_panel_snapshot", { e: event, mid: match, admin });
  if (error || !data) return { data: null, match: null, error };
  return projectMatchPanel(data, match);
}

export function projectMatchPanel(data: unknown, match: string) {
  const { competition: feed, lineups } = data as { competition: CompetitionFeed; lineups: MatchLineups };
  const round = matchRound(feed, match);
  if (!round) return { data: null, match: null, error: null };
  return {
    data: {
      now: feed.now,
      live: feed.live && { ...feed.live, matches: feed.live.matches.filter((item) => item.id === match) },
      live_active: feed.live?.matches.some((item) => item.control && !item.control.finished_at),
      standings: feed.league?.table ?? [],
      draws: feed.draws,
      lineups,
      round: round.group,
    } satisfies MatchDetailFeed,
    match: round.selected,
    error: null,
  };
}
