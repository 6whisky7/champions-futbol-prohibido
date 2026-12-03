import type { Draw, MatchControl } from "../live";

export type LeagueTeam = {
  id: string;
  name: string;
  crest: string;
  dq: boolean;
};
export type LeagueMatch = {
  id: string;
  home: string;
  away: string;
  round: number;
  game_order: number;
  kind: string;
  hg: number;
  ag: number;
  scheduled_at: string | null;
  room?: number | null;
  slot_minutes?: number | null;
  reprogrammed?: boolean;
  control?: MatchControl | null;
  version: number;
};
export type TieMember = { id: string; name: string; dg: number; played: number; victories: number; gf: number; gc: number; mini?: number };

export type LeagueRow = LeagueTeam & {
  position: number;
  pj: number;
  pg: number;
  pp: number;
  pn: number;
  gf: number;
  gc: number;
  dg: number;
  points: number;
  tie_pending?: boolean;
  tie_key?: string;
  tie_reason?: string;
  tie_opponent?: string;
  tie_mini_teams?: string[];
  tie_mini_wins?: number;
  administrative_gc: number;
  administrative_games?: number;
  live_games?: number;
  sport_played?: number;
  sport_wins?: number;
  sport_gf?: number;
  sport_gc?: number;
  sport_clean?: number;
  tie_match?: string;
  tie_group?: TieMember[];
  tie_mini_group?: TieMember[];
};
export type League = {
  state?: "preview" | "active" | "closed";
  revision: number;
  seed: string;
  rounds: number;
  qualified: number;
  format: string;
  teams: LeagueTeam[];
  matches: LeagueMatch[];
  table: LeagueRow[];
  live_count?: number;
  confirmed_table?: LeagueRow[];
  ranking_rule?: 1 | 2;
  ranking_effective_on?: string | null;
  margin?: number | null;
  draws?: Draw[];
  readiness?: {
    ready: boolean;
    reasons: string[];
    participants: number;
    qualified: number;
  };
  source_stale?: boolean;
  schedule_defaults?: { first_match_at: string | null; interval_minutes: number; duration: number; setup_minutes: number; rooms: number; parallel_matches: number; starts_at: string; ends_at: string | null };
  eligibility?: {
    admitted: number;
    approved: number;
    active: number;
    disqualified: number;
    eligible: number;
    required: number;
    missing: number;
  };
  history?: {
    at: string;
    actor?: string | null;
    action: string;
    reason: string;
    before_value: unknown;
    after_value: unknown;
  }[];
};
export const matchLabels: Record<string, string> = {
  pending: "Pendiente",
  postponed: "Pospuesto",
  sport: "Terminado",
  null: "Nulo · doble ausencia",
  absence_home: "Ausencia local · 0–3",
  absence_away: "Ausencia visitante · 3–0",
  abandon_home: "Abandono local · 0–4",
  abandon_away: "Abandono visitante · 4–0",
  replay: "Repetir desde cero · caída general",
};
