import type { Application, Member } from "./applications";
import type { CompetitionFeed } from "./live";
import type { LeagueRow } from "./league/types";
import type { MatchRound } from "./match-round";

export type LineupMember = { roblox: string; role: "Titular" | "Suplente"; captain?: boolean; tiktok?: string; number?: string };
export type RosterDraft = { members: Member[]; origins: (number | null)[]; captain: number };
export type EditableRoster = Pick<Application, "id" | "payload" | "review_version" | "roster_review_pending">;
export type MatchLineups = {
  historyReview?: boolean;
  goals?:import("./participation").PublicGoal[];
  starters?: {home:string[];away:string[]}; scope?:string; j00?:import("./participation").Card|null;
  home: LineupMember[];
  away: LineupMember[];
  historic: boolean;
  recorded: boolean;
  editors?: EditableRoster[];
  review_pending?: boolean;
};
export type MatchDetailFeed = CompetitionFeed & { live_active?: boolean; standings?: LeagueRow[]; round?: MatchRound; lineups?: MatchLineups | null };
