export type Member = { binding?:string; label?:string; roblox: string; tiktok: string; number?: string };
export type ApplicationPayload = {
  name: string;
  crest: string;
  /** Legacy team number, carried through edits of existing applications. */
  number?: string;
  captain: string;
  members: Member[];
};
export type MemberChecks = { follow: boolean; group: boolean; friend: boolean };
export type Application = {
  id: string;
  created_at: string;
  review_version: number;
  roster_review_pending?: boolean;
  anonymized_at?: string | null;
  payload: ApplicationPayload;
  state: string;
  expires_at: string | null;
  captain_confirmed: boolean;
  requirements_checked: boolean;
  member_checks?: MemberChecks[];
  accepted_privacy_version?: string | null;
  accepted_privacy_at?: string | null;
  history: {
    at: string;
    actor?: string | null;
    action: string;
    reason: string;
    before_payload?: ApplicationPayload;
    after_payload?: ApplicationPayload;
    before_checks?: MemberChecks[];
    after_checks?: MemberChecks[];
  }[];
};
export type SavedChecks = Pick<Application, "id" | "review_version" | "member_checks" | "requirements_checked" | "roster_review_pending">;

export const stateLabels: Record<string, string> = {
  pending: "Pendiente",
  approved: "Aprobado",
  waiting: "En espera",
  rejected: "Rechazado",
  expired: "Vencido",
};


export type RosterSettings = { starters: number; substitutes: number; min_start: number; roster_max: number };
export const defaultRoster: RosterSettings = { starters: 3, substitutes: 1, min_start: 2, roster_max: 4 };
export function rosterSettings(config?: RosterSettings | null): RosterSettings {
  if (!config) return defaultRoster;
  const { starters, substitutes, min_start, roster_max } = config;
  return { starters, substitutes, min_start, roster_max };
}
export function memberRole(index: number, roster: RosterSettings) {
  return index < roster.starters ? "Titular " + (index + 1) : "Suplente " + (index - roster.starters + 1);
}

/** Editorial capacity for approved teams. Public registration uses rosterSettings unchanged. */
export function approvedRosterSettings(roster: RosterSettings): RosterSettings {
  const maximum = Math.max(Math.min(roster.roster_max, roster.starters + roster.substitutes), Math.min(50, roster.starters + 4));
  return { ...roster, roster_max: maximum, substitutes: maximum - roster.starters };
}
