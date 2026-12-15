import type { ScoreSide } from "./live";

export type Pair<T> = Record<ScoreSide, T>;
export const sides = ["home", "away"] as const;
export type Player = {
  id: string;
  roblox: string;
  role: string;
  captain: boolean;
};
export type Squad = {
  id: string;
  name: string;
  crest: string;
  revision: number;
  members: Player[];
};
export type Roster = Pair<Squad> & {
  source: string;
  rules: { starters: number; min_start: number };
};
export type Selection = {
  id: string;
  revision: number;
  on: string[];
  covered: string[];
};
export type Field = Selection & { out: string[]; played: string[] };
export type Change = {
  op: string;
  ms?: number;
  side?: ScoreSide;
  player?: string | null;
  attempt?: string;
  rev?: number;
  seq?: number;
  reason?: string;
  replacement?: unknown;
};
export type PublicGoal = {
  ms: number;
  side: ScoreSide;
  hg: number;
  ag: number;
  author: string | null;
  assist: string | null;
  none: boolean;
};
export type Goal = PublicGoal & {
  id: string;
  at: string;
  deadline: string;
  eligible: string[];
  conflict: boolean;
};
export type Line = { assists: number | null; saves: number | null };
export type Stats = {
  hg: number;
  ag: number;
  attempt: string;
  rev: number;
  presence: number;
  goals: Goal[];
  totals: Record<string, Line>;
  mvp: string | null;
  official?: { hg: number; ag: number; version: number };
  review: boolean;
  conflict: boolean;
  warning: string | null;
};
export type StatChange = {
  op: "credit" | "remove" | "tab" | "mvp" | "repair";
  official?: Stats["official"];
  edit?: "insert" | "delete" | "switch";
  ms?: number;
  evidence?: string;
  side?: ScoreSide;
  attempt: string;
  rev: number;
  presence: number;
  goal?: string;
  author?: string | null;
  assist?: string | null;
  none?: boolean;
  totals?: Record<string, Line>;
  player?: string | null;
  reason?: string;
};
export type Card = {
  stats?: Stats;
  confirmed?: Pair<string[]>;
  roster: Roster;
  rev: number;
  attempt?: string;
  kickoff: string;
  outcome: string;
  state: Pair<Field>;
  initial: Pair<Field>;
  points?: { ms: number; period: number; action: Change }[];
};
export const movements: Record<string, string> = {
  start: "Inicio",
  late: "Llegada tardía",
  disconnect: "Desconexión",
  return: "Reingreso",
  exit: "Salida",

  void: "Movimiento anulado",
};

export function proposed(team: Squad): Selection {
  return {
    id: team.id,
    revision: team.revision,
    on: team.members.filter((p) => p.role === "Titular").map((p) => p.id),

    covered: [],
  };
}
export function player(team: Squad, id?: string | null) {
  return team?.members.find((p) => p.id === id)?.roblox ?? "Pendiente";
}
