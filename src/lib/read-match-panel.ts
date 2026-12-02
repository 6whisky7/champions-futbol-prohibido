import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { CompetitionFeed } from "./live";
import type { MatchDetailFeed } from "./match-lineups";
import { matchRound } from "./match-round";

export async function readMatchPanel(client: SupabaseClient, event: string, match: string, admin = false) {
  // Both RPCs already enforce their own visibility. The round is projected
  // only from the public feed, including when used in the owner panel.
  const [detail, competition] = await Promise.all([
    client.rpc("cfp_match_detail", { e: event, mid: match, admin }),
    client.rpc("cfp_match_feed", { e: event, scope: "bracket" }),
  ]);
  const error = detail.error ?? competition.error;
  if (error || !detail.data || !competition.data) return { data: null, match: null, error };
  const feed = competition.data as CompetitionFeed;
  const summary = detail.data as MatchDetailFeed;
  const round = matchRound(feed, match);
  if (!round) return { data: null, match: null, error: null };
  return {
    data: {
      now: feed.now,
      live: feed.live && { ...feed.live, matches: feed.live.matches.filter((item) => item.id === match) },
      live_active: feed.live?.matches.some((item) => item.control && !item.control.finished_at),
      standings: feed.league?.table ?? summary.standings,
      draws: feed.draws,
      lineups: summary.lineups,
      round: round.group,
    } satisfies MatchDetailFeed,
    match: round.selected,
    error: null,
  };
}
