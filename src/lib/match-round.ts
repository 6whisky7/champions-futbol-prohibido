import type { CompetitionFeed, MatchControl } from "./live";
import { publicMatches, unresolved } from "./public-matches";
import { knockoutRoundName } from "./knockout";

export type RoundMatch = {
  id: string;
  home: string;
  away: string;
  homeCrest: string | null;
  awayCrest: string | null;
  scheduledAt: string | null;
  reprogrammed: boolean;
  kind: string;
  clock: MatchControl["state"] | null;
  score: [number, number] | null;
};

export type MatchRound = { number: number; title: string; matches: RoundMatch[]; nextId: string | null };

export function matchRound(feed: CompetitionFeed, id: string) {
  const matches = publicMatches(feed.league ?? null, feed.knockout ?? null);
  const selected = matches.find((match) => match.id === id);
  if (!selected) return null;
  const ko = feed.knockout?.matches.find((match) => match.id === id);
  const round = ko?.round ?? feed.league?.matches.find((match) => match.id === id)?.round;
  if (round === undefined) return null;
  const roundIds = new Set(
    (ko ? feed.knockout?.matches : feed.league?.matches)?.filter((match) => match.round === round).map((match) => match.id),
  );
  const controls = new Map(feed.live?.matches.map((match) => [match.id, match.control]));
  const dates = (date: string | null) => date ? Date.parse(date) : Infinity;
  const ordered = matches.filter((match) => roundIds.has(match.id)).sort((a, b) =>
    (dates(a.scheduled_at) - dates(b.scheduled_at)) || a.order - b.order || a.id.localeCompare(b.id),
  );
  const next = ordered.find((match) =>
    match.kind !== "blocked" && unresolved(match.kind) &&
    match.home && match.away && match.scheduled_at && Date.parse(match.scheduled_at) >= Date.parse(feed.now) &&
    (!controls.get(match.id) || controls.get(match.id)?.finished_at),
  );
  const games = ordered.map((match): RoundMatch => {
    const control = controls.get(match.id);
    const active = unresolved(match.kind) && control && !control.finished_at ? control : null;
    const hasOfficialScore = ["sport", "absence_home", "absence_away", "abandon_home", "abandon_away"].includes(match.kind);
    const score = active ? [active.hg, active.ag] as [number, number]
      : hasOfficialScore && match.hg != null && match.ag != null ? [match.hg, match.ag] as [number, number] : null;
    return {
      id: match.id, home: match.homeName, away: match.awayName,
      homeCrest: match.homeCrest, awayCrest: match.awayCrest,
      scheduledAt: match.scheduled_at, reprogrammed: Boolean(match.reprogrammed) || Boolean(match.scheduled_at && (match.kind === "replay" || match.kind === "postponed")),
      kind: match.kind, clock: active?.state ?? null, score,
    };
  });
  const title = ko && feed.knockout
    ? knockoutRoundName(round, Math.max(...feed.knockout.matches.map((m) => m.round)))
    : "Jornada " + round;
  return { selected, group: { number: round, title, matches: games, nextId: next?.id ?? null } };
}
