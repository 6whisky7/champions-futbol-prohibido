import "server-only";

import type { Fact } from "@/app/jugadores/career";
import type { Club, Individuals, PlayerLine } from "@/lib/individual";
import { publicEvent } from "@/lib/public-competition";
import { createClient } from "@/lib/supabase/server";

export const firstEditionEventId = "a48541f1-70d0-4c46-8c56-3b78e9c733d0";

type Side = { name: string; crest: string; goals: number };
type Archive = {
  archiveRevision: number | null;
  archiveGames: Record<string, [Side, Side]> | null;
  rows: Fact[];
};

const metrics = ["g", "a", "s", "m"] as const;

function periodOf(game: string) {
  const league = /^(J[1-4])_[1-4]$/.exec(game);
  if (league) return league[1].toLowerCase();
  if (/^E[1-4]$/.test(game)) return "k1";
  if (/^E[56]$/.test(game)) return "k2";
  if (game === "E7") return "k3";
}

export function archiveStatistics(
  archive: Archive,
  eventName: string,
  period: string,
): Individuals | null {
  const { archiveRevision, archiveGames, rows } = archive;
  if (!archiveRevision || !archiveGames) return null;
  const fixtures = Object.entries(archiveGames).filter(([id]) => periodOf(id));
  const available = new Set(fixtures.map(([id]) => periodOf(id)!));
  if (!fixtures.length || (period !== "total" && period !== "liga" && !available.has(period)))
    return null;

  const matches = fixtures.filter(([id]) =>
    period === "total" || (period === "liga" ? id.startsWith("J") : periodOf(id) === period),
  );
  const codes = new Set(matches.map(([id]) => id));
  const players = new Map<string, PlayerLine>();
  const covered = new Set<string>();

  for (const row of rows) {
    if (row.source !== "archive" || row.edition !== "Primera edición" || !codes.has(row.game))
      continue;
    covered.add(row.game);
    const player = players.get(row.context) ?? {
      key: row.context,
      name: row.alias,
      team: row.team,
      crest: row.crest,
      partial: "",
      pj: 0,
      g: null,
      a: null,
      s: null,
      m: null,
      c: null,
    };
    player.pj += row.pj ?? 0;
    for (const metric of metrics) {
      const value = row[metric];
      if (value !== null) player[metric] = (player[metric] ?? 0) + value;
      if ((value === null || row.partial.includes(metric)) && !player.partial.includes(metric))
        player.partial += metric;
    }
    players.set(player.key, player);
  }

  const teams = new Map<string, Club>();
  let goals = 0;
  for (const [, [home, away]] of matches) {
    goals += home.goals + away.goals;
    for (const [team, opponent] of [[home, away], [away, home]]) {
      const line = teams.get(team.crest) ?? { name: team.name, crest: team.crest, pj: 0, gf: 0, gc: 0 };
      line.pj++;
      line.gf = (line.gf ?? 0) + team.goals;
      line.gc = (line.gc ?? 0) + opponent.goals;
      teams.set(team.crest, line);
    }
  }

  const mostGoals = Math.max(0, ...matches.map(([, [h, a]]) => h.goals + a.goals));
  const list = [...players.values()];
  return {
    archiveRevision,
    pilot: true,
    name: eventName,
    period,
    now: "",
    days: [...available].filter((p) => p.startsWith("j")).map((p) => Number(p.slice(1))).sort(),
    ko: [...available].filter((p) => p.startsWith("k")).map((p) => Number(p.slice(1))).sort(),
    poll: null,
    players: list,
    games: covered.size,
    sports: matches.length,
    goals,
    credited: list.reduce((sum, p) => sum + (p.g ?? 0), 0),
    teams: [...teams.values()].sort((a, b) => a.name.localeCompare(b.name, "es")),
    best: matches
      .filter(([, [h, a]]) => h.goals + a.goals === mostGoals)
      .map(([match, [h, a]]) => ({ match, h: h.crest, a: a.crest, hg: h.goals, ag: a.goals })),
  };
}

export async function readFirstEditionStatistics(eventId: string, period: string) {
  if (eventId !== firstEditionEventId) return null;
  const event = await publicEvent(eventId);
  if (!event) return null;

  const client = await createClient();
  const { data, error } = await client.rpc("astra_board", { k: null, game_id: null });
  if (error) throw new Error("No se pudo consultar el archivo deportivo.");
  return data ? archiveStatistics(data, event.name, period) : null;
}
