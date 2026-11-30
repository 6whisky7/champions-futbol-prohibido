import type { League } from "./types";

const order = {
  quarters: [1, 3, 2, 4],
  round16: [1, 8, 3, 6, 2, 7, 4, 5],
  round32: [1, 16, 8, 9, 3, 14, 6, 11, 2, 15, 7, 10, 4, 13, 5, 12],
  repechage: [1, 8, 3, 6, 2, 7, 4, 5],
} as const;
type Seat = { seed?: number; source?: number };
export type ProjectedRound = { label: string; matches: { id: number; seats: [Seat, Seat] }[] };

export function projectBracket(format: string): ProjectedRound[] {
  if (!Object.hasOwn(order, format)) return [];
  const key = format as keyof typeof order;
  let id = 0;
  const pair = (home: Seat, away: Seat) => ({ id: ++id, seats: [home, away] as [Seat, Seat] });
  const seed = (position: number) => ({ seed: position });
  const source = (match: number) => ({ source: match });

  const rounds: ProjectedRound[] = [];
  if (key === "repechage") rounds.push({
    label: "Repesca",
    matches: Array.from({ length: 8 }, (_, i) => pair(seed(9 + i), seed(24 - i))),
  });
  const q = order[key].length * 2;
  let matches = order[key].map((position) => pair(seed(position), key === "repechage" ? source(9 - position) : seed(q + 1 - position)));
  const labels: Record<number, string> = { 16: "Dieciseisavos", 8: "Octavos", 4: "Cuartos", 2: "Semifinales", 1: "Final" };
  for (;;) {
    rounds.push({ label: labels[matches.length], matches });
    if (matches.length === 1) return rounds;
    matches = Array.from({ length: matches.length / 2 }, (_, i) => pair(source(matches[2 * i].id), source(matches[2 * i + 1].id)));
  }
}

export function projectedTeam(league: League, seed: number) {
  const eligible = league.table.filter((row) => !row.dq);
  if (!eligible.some((row) => row.pj > 0)) return undefined;
  const entry = eligible[seed - 1];
  return entry && !entry.tie_pending ? entry : undefined;
}
