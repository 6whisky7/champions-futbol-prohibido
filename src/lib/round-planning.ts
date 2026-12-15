import type { League, LeagueMatch } from "./league/types";

export type ScheduleRow = { id: string; date: string; room?: number };
const minute = 60_000;

export type EventBounds = { starts: string | null; ends: string | null };

// Both scheduling RPCs check kickoff, not the end of the playing slot.
export function outsideEvent(date: string | number, { starts, ends }: EventBounds) {
  const at = typeof date === "number" ? date : Date.parse(date);
  return !Number.isFinite(at) || (starts !== null && at < Date.parse(starts)) ||
    (ends !== null && at > Date.parse(ends));
}

export function scheduleSettings(league: League) {
  return {
    duration: league.schedule_defaults?.duration ?? 5,
    setup: league.schedule_defaults?.setup_minutes ?? 0,
    interval: league.schedule_defaults?.interval_minutes ?? 15,
    rooms: league.schedule_defaults?.rooms ?? 1,
    parallel: league.schedule_defaults?.parallel_matches ?? 1,
    starts: league.schedule_defaults?.starts_at ?? null,
    ends: league.schedule_defaults?.ends_at ?? null,
  };
}

export function proposeRound(matches: LeagueMatch[], start: string, interval: number, parallel: number, slot: number): ScheduleRow[] {
  const base = Date.parse(start);
  if (!Number.isFinite(base) || !Number.isSafeInteger(interval) || interval < 1 ||
      !Number.isSafeInteger(parallel) || parallel < 1 || !Number.isSafeInteger(slot) || slot < 1) return [];
  return matches.map((match, index) => ({
    id: match.id,
    date: new Date(base + Math.floor(index / parallel) * Math.max(interval, slot) * minute).toISOString(),
    room: index % parallel + 1,
  }));
}

export function scheduleIssues(league: League, rows: ScheduleRow[]) {
  const config = scheduleSettings(league);
  const map = new Map(rows.map((row) => [row.id, row]));
  const violations = new Map<string, string>();
  const occupied = league.matches.flatMap((match) => {
    const row = map.get(match.id);
    const timestamp = row?.date ?? match.scheduled_at;
    if (!timestamp) return [];
    const at = Date.parse(timestamp);
    const prior = match.scheduled_at ? Date.parse(match.scheduled_at) : undefined;
    const room = row?.room ?? match.room ?? 1;
    const changed = Boolean(row && (at !== prior || (row.room !== undefined && row.room !== match.room)));
    const length = changed ? config.duration + config.setup : match.slot_minutes ?? config.duration + config.setup;
    return [{ match, room, at, end: at + length * minute, changed }];
  });
  for (const a of occupied.filter((entry) => entry.changed)) {
    const label = "Partido " + a.match.game_order + " de la jornada " + a.match.round;
    if (outsideEvent(a.at, config) || a.room < 1 || a.room > config.rooms) {
      violations.set(a.match.id, label + ": elige una sala y una fecha dentro del evento.");
      continue;
    }
    for (const b of occupied) {
      if (a.match.id === b.match.id) continue;
      if (a.at < b.end && b.at < a.end) {
        const sameTeam = a.match.home === b.match.home || a.match.home === b.match.away
          || a.match.away === b.match.home || a.match.away === b.match.away;
        if (sameTeam || a.room === b.room) {
          violations.set(a.match.id, (sameTeam ? "Un equipo ya juega" : "La sala " + a.room + " está ocupada") +
            " en el partido " + b.match.game_order + " de la jornada " + b.match.round + ". Elige otra hora o sala.");
          break;
        }
      }
      if (a.match.round === b.match.round && a.at !== b.at && Math.abs(a.at - b.at) < config.interval * minute) {
        violations.set(a.match.id, label + ": separa las horas de inicio al menos " + config.interval + " minutos.");
        break;
      }
    }
    if (!violations.has(a.match.id) && occupied.some((tick) =>
      a.at <= tick.at && tick.at < a.end && occupied.filter((other) => other.at <= tick.at && tick.at < other.end).length > config.parallel)) {
      violations.set(a.match.id, label + ": se superan los " + config.parallel + " partidos simultáneos.");
    }
  }
  return violations;
}
