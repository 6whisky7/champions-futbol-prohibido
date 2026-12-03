import type { CompetitionFeed, LiveMatch } from "./live";
import type { TournamentEvent } from "./events";
import { publicMatches, unresolved } from "./public-matches";

export type CompetitionEvent = Pick<TournamentEvent, "id" | "name" | "status"> & { starts_at?: string };
type Team = { name: string; crest: string | null };
type Match = {
  id: string; home: Team; away: Team; phase: string; kind: string;
  scheduledAt: string | null; score: [number, number] | null; control: LiveMatch["control"];
};
export type Progress = {
  phase: string;
  total: number;
  played: number;
  administrative: number;
  pending: number;
  reprogrammed: number;
};
export type CompetitionPanelData = {
  event: CompetitionEvent; featured: Match | null;
  feature: "live" | "next" | "result" | "event";
  recent: { title: string; matches: Match[] } | null;
  leader: (Team & { points: number }) | null;
  champion: Team | null;
  progress: Progress | null;
  bracket: boolean;
};

export function competitionPanel(event: CompetitionEvent, feed: CompetitionFeed): CompetitionPanelData {
  const { league, knockout, live } = feed;
  const matches = publicMatches(league ?? null, knockout ?? null);
  const matchIndex = new Map(live?.matches.map((match) => [match.id, match]));
  const now = Date.parse(feed.now);
  const inPlay = matches.find((match) => {
    const control = matchIndex.get(match.id)?.control;
    return unresolved(match.kind) && control && !control.finished_at;
  });
  const next = matches.filter((match) => match.kind !== "blocked" && unresolved(match.kind) &&
    match.home && match.away && match.scheduled_at && Date.parse(match.scheduled_at) >= now)
    .sort((a, b) => Date.parse(a.scheduled_at!) - Date.parse(b.scheduled_at!) || a.order - b.order)[0];
  const finished = matches.filter((match) => !unresolved(match.kind));
  const latest = finished.at(-1);
  const completeRounds = [...new Set(league?.matches.map((match) => match.round))].sort((a, b) => b - a)
    .find((round) => league?.matches.filter((match) => match.round === round).every((match) => !unresolved(match.kind)));
  const roundIds = new Set(league?.matches.filter((match) => match.round === completeRounds).map((match) => match.id));
  const bracket = Boolean(knockout && knockout.state !== "preview");
  const activeRound = league?.matches.find((match) => match.id === (inPlay ?? next)?.id)?.round ??
    league?.matches.filter((match) => unresolved(match.kind)).map((match) => match.round).sort((a, b) => a - b)[0];
  const knockoutRound = knockout?.matches.find((match) => unresolved(match.kind))?.round;
  const finalRound = knockout?.matches.reduce((max, match) => Math.max(max, match.round), 0);
  const phase = bracket ? (
    knockoutRound == null ? "Eliminatorias resueltas" : knockoutRound === 0 ? "Repesca"
      : knockoutRound === finalRound ? "Final" : finalRound != null && knockoutRound + 1 === finalRound ? "Semifinales" : "Eliminatorias"
  ) : activeRound && league?.rounds ? "Jornada " + activeRound + " de " + league.rounds
    : league?.state === "closed" || league?.matches.length && finished.length === matches.length ? "Liguilla resuelta" : "Liguilla";
  const played = finished.filter((match) => match.kind === "sport").length;
  const first = league?.table.find((team) => !team.dq && team.position === 1 && !team.tie_pending);
  const champion = knockout?.champion?.team ?? null;

  function display(match: (typeof matches)[number]): Match {
    const control = matchIndex.get(match.id)?.control ?? null;
    const provisional = unresolved(match.kind) && control && !control.finished_at;
    const finalScore = !unresolved(match.kind) && match.kind !== "null" && match.hg != null && match.ag != null;
    return {
      id: match.id, home: { name: match.homeName, crest: match.homeCrest }, away: { name: match.awayName, crest: match.awayCrest },
      phase: match.phase, kind: match.kind, scheduledAt: match.scheduled_at,
      score: provisional ? [control.hg, control.ag] : finalScore ? [match.hg!, match.ag!] : null,
      control: provisional ? control : null,
    };
  }

  const featured = event.status === "finished" ? latest : inPlay ?? next ?? latest;
  const recent = roundIds.size ? { title: "Jornada " + completeRounds, matches: finished.filter((match) => roundIds.has(match.id)).slice(0, 4).map(display) }
    : finished.length ? { title: "Resultados recientes", matches: finished.slice(-4).reverse().map(display) } : null;
  return {
    event, featured: featured ? display(featured) : null,
    feature: !featured ? "event" : event.status !== "finished" && inPlay ? "live" : event.status !== "finished" && next ? "next" : "result",
    recent, leader: first && matches.length && (played || league?.live_count) ? {
      name: first.name, crest: first.crest, points: first.points,
    } : null, champion, bracket,
    progress: matches.length ? { phase, total: matches.length, played, administrative: finished.length - played,
      pending: matches.length - finished.length, reprogrammed: matches.filter((match) => match.reprogrammed || match.kind === "replay" ||
        (match.kind === "postponed" && match.scheduled_at)).length } : null,
  };
}
