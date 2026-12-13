export const categories = {
  g: "Goles",
  a: "Asistencias",
  s: "Paradas",
  m: "MVP oficial",
  c: "MVP comunitario",
} as const;
export type Category = keyof typeof categories;
export type PlayerLine = {
  key: string;
  name: string;
  team: string;
  crest: string;
  pj: number;
  partial: string;
} & Record<Category, number | null>;
export type Counts = {
  total: number;
  leaders: string[];
  counts: Record<string, number>;
};
export const labels = {
  pending: "Pendiente",
  open: "Abierta",
  closed: "Cerrada",
  empty: "Sin votos",
  tie: "Empate",
  review: "En revisión",
};
export type Day = {
  round: number;
  closed: boolean;
  pending: number;
  delayed: number;
  missing: number;
  version: number;
  phase: keyof typeof labels;
  closes: string | null;
  results: Counts | null;
};
export type Individuals = {
  name: string;
  days: number[];
  now: string;
  players: PlayerLine[];
  poll: Day | null;
  games: number;
  sports: number;
};
export function podium(players: PlayerLine[], category: Category) {
  const limit = category === "c" || category === "m" ? 5 : 10;
  const sorted = players
    .filter((p) => Number(p[category]) > 0)
    .sort(
      (a, b) =>
        Number(b[category]) - Number(a[category]) ||
        a.key.localeCompare(b.key, "en"),
    );
  let rank = 1;
  const lines = sorted
    .map((p, i) => {
      if (i && p[category] !== sorted[i - 1][category]) rank = i + 1;
      return { p, rank };
    })
    .filter((x) => x.rank <= limit);
  return { limit, lines };
}
