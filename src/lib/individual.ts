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
  archiveRevision?: number;
  pilot?: boolean;
  period?: string;
  rev?: number;
  ko?: number[];
  goals?: number;
  credited?: number;
  slots?: number;
  closed?: boolean;
  review?: boolean;
  teams?: Club[];
  best?: { match: string; h: string; a: string; hg: number; ag: number }[];
  awards?: Record<string, number>;
  ideal?: {
    picks: string[];
    leaders: Record<string, number>;
    seed: string;
    pending: boolean;
    policy: string;
  };
  name: string;
  days: number[];
  now: string;
  players: PlayerLine[];
  poll: Day | null;
  games: number;
  sports: number;
};
export function rate(goals: number, played: number) {
  return played > 0 ? (goals / played).toFixed(2).replace(".", ",") : "—";
}
export function podium(
  players: PlayerLine[],
  category: Category,
  pilot = false,
  incomplete = false,
) {
  const goals = pilot && category === "g";
  const limit = category === "c" || category === "m" ? 5 : 10;
  const valid = (p: PlayerLine) =>
    !goals || (Number.isSafeInteger(p.pj) && p.pj > 0);
  const invalid = players.filter((p) => Number(p[category]) > 0 && !valid(p));
  const provisional = new Set(
    players
      .filter(
        (p) => goals && (incomplete || !valid(p) || p.partial.includes("g")),
      )
      .map((p) => p.g),
  );
  const compare = (a: PlayerLine, b: PlayerLine) =>
    Number(b[category]) - Number(a[category]) ||
    (goals && !provisional.has(a.g) ? a.pj - b.pj : 0);
  const sorted = players
    .filter((p) => Number(p[category]) > 0 && valid(p))
    .sort((a, b) => compare(a, b) || a.key.localeCompare(b.key, "en"));
  let rank = 1;
  const lines = sorted
    .map((p, i) => {
      if (i && compare(p, sorted[i - 1]) !== 0) rank = i + 1;
      return { p, rank, provisional: provisional.has(p.g) };
    })
    .filter((x) => x.rank <= limit);
  return { limit, lines, invalid };
}

export type Club = {
  name: string;
  crest: string;
  pj: number;
  gf: number | null;
  gc: number | null;
};
