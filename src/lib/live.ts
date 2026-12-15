import type { League } from "./league/types";
import type { Knockout } from "./knockout";

export type MatchControl = {
  revision: number;
  kickoff_at: string;
  running_since: string;
  elapsed_ms: number;
  duration_ms: number;
  paused: boolean;
  last_chance: boolean;
  finished_at: string | null;
  finish_reason: string | null;
  state: "countdown" | "playing" | "paused" | "goal_pause" | "last_chance" | "golden_goal" | "awaiting_finish" | "finished";
  hg: number;
  ag: number;
};

export const clockStates = {
  countdown: "Cuenta regresiva", playing: "En juego", paused: "Pausado", goal_pause: "Pausa por gol",
  golden_goal: "Tiempo adicional · gol de oro", last_chance: "Tiempo adicional · última oportunidad",
  awaiting_finish: "Pendiente de finalización", finished: "Finalizado",
} as const;

export type ClockOperation = "start" | "pause" | "resume" | "add" | "subtract" | "finish";
export type ScoreSide = "home" | "away";
export type Draw = { id: string; at: string; teams: { id: string; name: string; crest: string }[] };
export type CompetitionFeed = { now: string; live: PublicLive | null; league?: League | null; knockout?: Knockout | null; draws?: Draw[] };

export function readClock(control: MatchControl, now: number) {
  const beforeKickoff = Date.parse(control.kickoff_at) - now;
  const untilResume = Date.parse(control.running_since) - now;
  const elapsed = control.elapsed_ms + (control.paused || control.finished_at ? 0 : Math.max(0, -untilResume));
  const state = control.finished_at ? "finished" : beforeKickoff > 0 ? "countdown"
    : control.paused ? "paused" : untilResume > 0 ? "goal_pause" : elapsed < control.duration_ms ? "playing"
      : control.hg === control.ag ? "golden_goal" : control.last_chance && Math.abs(control.hg - control.ag) === 1 ? "last_chance" : "awaiting_finish";
  const effectiveElapsed = state === "awaiting_finish" ? Math.max(control.elapsed_ms, control.duration_ms) : elapsed;
  return {
    state,
    countdown: Math.min(10, Math.max(0, Math.ceil(beforeKickoff / 1000))),
    resumeIn: state === "goal_pause" ? Math.ceil(untilResume / 1000) : 0,
    remaining: Math.max(0, Math.ceil((control.duration_ms - effectiveElapsed) / 1000)),
    played: Math.floor(effectiveElapsed / 1000),
    extra: Math.max(0, Math.floor((effectiveElapsed - control.duration_ms) / 1000)),
  } as const;
}
export function clockDigits(seconds: number) {
  return String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
}

export type LiveWorking = {
  revision: number;
  needs_reset: boolean;
  hg: number | null;
  ag: number | null;
  called_at: string | null;
  updated_at: string;
};
export type LiveMatch = {
  id: string;
  phase: "league" | "knockout";
  phase_label: string;
  home: string | null;
  away: string | null;
  home_name: string | null;
  away_name: string | null;
  home_crest: string | null;
  away_crest: string | null;
  kind: string;
  hg: number | null;
  ag: number | null;
  scheduled_at: string | null;
  attempt: number;
  active: boolean;
  official_revision: number;
  working: LiveWorking | null;
  control?: MatchControl | null;
};
export type PublicLive = {
  event: { id: string; name: string };
  now: string;
  matches: LiveMatch[];
};
export type LiveDocument = PublicLive & { scope?:string; squads?:Record<string,import("./participation").Card>; role: "owner" | "helper" };
export type LiveAdmin = {
  helpers: {
    user_id: string;
    email: string;
    active: boolean;
    updated_at: string;
  }[];
  evidence: {
    match_id: string;
    url: string;
    public_flag: boolean;
    updated_at: string;
  }[];
  history_total: number;
  history: {
    at: string;
    actor: string | null;
    match_id: string | null;
    action: string;
    reason: string;
    before_value: unknown;
    after_value: unknown;
  }[];
};
export function mergeLive(
  previous: LiveDocument,
  incoming: LiveDocument,
): LiveDocument {
  if (previous.event.id !== incoming.event.id) return incoming;
  return {
    ...incoming,
    now: Date.parse(incoming.now) < Date.parse(previous.now) ? previous.now : incoming.now,
    matches: incoming.matches.map((m) => {
      const old = previous.matches.find((x) => x.id === m.id);
      return old &&
        (old.official_revision > m.official_revision ||
          (old.official_revision === m.official_revision &&
            ((old.working?.revision ?? 0) > (m.working?.revision ?? 0) ||
              (old.control?.revision ?? 0) > (m.control?.revision ?? 0))))
        ? old
        : m;
    }),
  };
}
export function liveTime(
  calledAt: string | null | undefined,
  serverNow: number,
) {
  if (!calledAt || !Number.isFinite(serverNow)) return null;
  return Math.max(
    0,
    Math.ceil((Date.parse(calledAt) + 300000 - serverNow) / 1000),
  );
}
