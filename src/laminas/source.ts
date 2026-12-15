import "server-only";
import type { Fact } from "@/app/jugadores/career";
import { createClient } from "@/lib/supabase/server";
import { idPattern } from "@/lib/whisky-community";
import { readMatchPanel } from "@/lib/read-match-panel";
import { publicResults } from "@/lib/public-competition";
import { readFirstEditionStatistics } from "@/lib/first-edition-statistics";
import { unresolved } from "@/lib/public-matches";
import {
  categories,
  podium,
  type Individuals,
  type Category,
} from "@/lib/individual";
import { defeatedRivals } from "@/lib/champion-poster-data";
import type { Card, Side } from "./render";
import {
  sameRevision,
  historical,
  example,
  winner,
  lineup,
  badge,
} from "./cards";

function awards(
  data: Individuals,
  kind: Card["kind"],
  metric: Category,
  scope: string,
): Card | null {
  const { poll, ideal, players } = data;
  const base: Card = {
    kind,
    edition: data.name,
    period:
      scope === "total"
        ? "Torneo"
        : scope === "liga"
          ? "Liguilla"
          : (scope[0] === "j" ? "Jornada " : "Eliminatorias · ronda ") +
            scope.slice(1),
    sides: [],
    people: [],
    lines: [],
    note: "",
  };
  if (data.review || !players.length) return null;
  if (kind === "comunidad") {
    if (
      !poll?.results?.total ||
      !["closed", "tie"].includes(poll.phase) ||
      !poll.closed
    )
      return null;
    const list = players.filter((p) => poll.results!.leaders.includes(p.key));
    if (!list.length || list.length !== poll.results.leaders.length)
      return null;
    const n = poll.results.counts[list[0].key];
    if (!n) return null;
    return {
      ...base,
      people: list.map(badge),
      value: list.length > 1 ? "EMPATE" : "MVP",
      lines: [
        n + " votos" + (list.length > 1 ? " por jugador" : ""),
        poll.results.total + " votos válidos",
      ],
      note: "Votación cerrada",
    };
  }
  if (kind === "ideal") {
    if (!data.closed || !ideal || ideal.pending || !ideal.picks.length)
      return null;
    const people = ideal.picks.flatMap((k) =>
      players.filter((p) => p.key === k).map(badge),
    );
    if (people.length !== ideal.picks.length) return null;
    return {
      ...base,
      people,
      value: "SELECCIÓN A06",
      lines: [
        "Plazas cubiertas · " +
          people.length +
          " de " +
          (data.slots ?? people.length),
      ],
      note: "Selección de la edición",
    };
  }
  if (
    metric === "c" &&
    data.poll &&
    !["closed", "tie"].includes(data.poll.phase)
  )
    return null;
  if (!Object.hasOwn(categories, metric)) return null;
  const { lines } = podium(
    players,
    metric,
    data.pilot,
    data.games < data.sports,
  );
  const list = lines.filter((p) => p.rank === 1);
  if (!list.length) return null;
  const partial =
    data.games < data.sports || players.some((p) => p.partial.includes(metric));
  return {
    ...base,
    people: list.map((x) => badge(x.p)),
    value: list[0].p[metric] + " " + categories[metric].toUpperCase(),
    lines: [
      data.games + " de " + data.sports + " partidos",
      list.length > 1 ? "Marca compartida" : list[0].p.team,
    ],
    note: partial
      ? "Cobertura parcial · máximo registrado"
      : "Máximo registrado",
  };
}
export async function source(q: URLSearchParams): Promise<Card | null> {
  const kind = q.get("tipo") as Card["kind"];
  if (
    ![
      "campeon",
      "resultado",
      "mvp",
      "comunidad",
      "ideal",
      "estadistica",
    ].includes(kind)
  )
    return null;
  const e = q.get("e"),
    mid = q.get("partido") || "E7",
    scope = q.get("periodo") || "total";
  if (q.get("demo") === "1") {
    const n = Number(q.get("n") ?? 3),
      crest = q.get("escudo") || "12";
    if (
      !Number.isInteger(n) ||
      n < 0 ||
      n > 10 ||
      !/^([0][1-9]|[1-3]\d|4[0-8])$/.test(crest) ||
      !["campeon", "comunidad", "ideal"].includes(kind) ||
      (!n && kind === "ideal")
    )
      return null;
    return example(kind, n, crest, q.get("acento") === "1");
  }
  const client = await createClient();
  if (e === null) {
    if (
      !/^(E[1-7]|J[1-4]_[1-4])$/.test(mid) ||
      kind === "ideal" ||
      kind === "comunidad"
    )
      return null;
    const { data, error } = await client.rpc("astra_board", {
      k: null,
      game_id: kind === "estadistica" || kind === "campeon" ? null : mid,
    });
    if (error || !data) return null;
    const requested = q.get("revision");
    if (requested !== null && requested !== String(data.archiveRevision)) return null;
    if (data.archiveRevision && data.archiveGames)
      return historical(data.rows, mid, kind, data.archiveGames);
    return sameRevision(data.rows, kind === "estadistica" ? undefined : mid)
      ? historical(data.rows, mid, kind)
      : null;
  }
  if (!idPattern.test(e)) return null;
  if (["ideal", "comunidad", "estadistica"].includes(kind)) {
    if (!/^(total|liga|[jk][1-9]\d?)$/.test(scope)) return null;
    const archive = kind === "estadistica" ? await readFirstEditionStatistics(e, scope) : null;
    if (archive) {
      const revision = q.get("revision");
      if (revision !== null && revision !== String(archive.archiveRevision)) return null;
      return awards(archive, kind, (q.get("metrica") || "g") as Category, scope);
    }
    const { data, error } = await client.rpc("cfp_period", {
      e,
      period: scope,
      admin: false,
    });
    if (data?.pilot && data.awards)
      for (const player of data.players)
        player.c = data.awards[player.key] ?? 0;
    return error || !data
      ? null
      : awards(data, kind, (q.get("metrica") || "g") as Category, scope);
  }
  if (!idPattern.test(mid)) return null;
  const event = await publicResults(e);
  const match = event?.matches.find((m) => m.id === mid);
  if (
    !event ||
    !match ||
    unresolved(match.kind) ||
    !match.homeCrest ||
    !match.awayCrest
  )
    return null;
  const panel = await readMatchPanel(client, e, mid);
  if (
    !panel.match ||
    panel.match.hg !== match.hg ||
    panel.match.ag !== match.ag ||
    panel.match.kind !== match.kind
  )
    return null;
  const l = panel.data?.lineups,
    card = l?.j00,
    stats = card?.stats;
  if (l?.historyReview || l?.review_pending || stats?.review || stats?.conflict)
    return null;
  const sport = match.kind === "sport";
  const sides: Side[] = [
    {
      name: match.homeName,
      crest: match.homeCrest,
      goals: sport ? match.hg : null,
    },
    {
      name: match.awayName,
      crest: match.awayCrest,
      goals: sport ? match.ag : null,
    },
  ];
  const base: Card = {
    edition: event.event.name,
    period: match.phase,
    kind,
    sides,
    people: [],
    lines: [],
    note: sport ? "Resultado deportivo" : "Decisión administrativa",
  };
  if (kind === "campeon") {
    const k = event.knockout,
      c = k?.champion;
    if (!k || k.state !== "finished" || !c || c.final.id !== mid) return null;
    const away = c.team.id === match.away,
      side = away ? "away" : "home";
    const selected = card?.initial?.[side]?.on;
    const list = selected
      ? card!.roster[side].members.filter((p) => selected.includes(p.id))
      : l?.starters
        ? l[side].filter((p) => l.starters?.[side]?.includes(p.roblox))
        : [];
    const expected = selected?.length ?? l?.starters?.[side]?.length;
    const people =
      sport && list.length === expected &&
      list.length <= (card?.roster.rules.starters ?? 10)
        ? lineup(
            list.map((p) => ({
              name: p.roblox,
              crest: c.team.crest,
              captain: p.captain,
            })),
          )
        : [];
    const route = defeatedRivals(k, c).map((r) => badge(r.team));
    if (sport && c.runner_up) route.push(badge(c.runner_up));
    return winner({ ...base, period: "Final" }, away, people, route);
  }
  if (kind === "mvp") {
    if (!sport) return null;
    const { data, error } = await client.rpc("astra_season", { e });
    const awards = ((data?.rows ?? []) as Fact[]).filter(
      (p) => p.game === mid && p.m === 1,
    );
    if (error || awards.length !== 1) return null;
    const p = awards[0];
    if (!sides.some((t) => t.crest === p.crest && t.name === p.team))
      return null;
    return {
      ...base,
      people: [{ name: p.alias, crest: p.crest }],
      lines: [
        p.team,
        ...(p.g ? [p.g + " goles"] : []),
        ...(p.a ? [p.a + " asistencias"] : []),
      ],
      note: "MVP de Roblox",
    };
  }
  if (!sport)
    return {
      ...base,
      lines: [
        match.winner
          ? match.winner === match.home
            ? match.homeName
            : match.awayName
          : "Sin ganador deportivo",
      ],
    };
  const lines = sides.flatMap((t, i) => {
    const goals = (l?.goals ?? []).filter(
      (g) => g.side === (i ? "away" : "home"),
    );
    const names = (k: "author" | "assist") => {
      const map = new Map<string, number>();
      for (const g of goals) if (g[k]) map.set(g[k], (map.get(g[k]) ?? 0) + 1);
      return (
        Array.from(map, ([name, n]) => name + " ×" + n).join("   ·   ") || "—"
      );
    };
    const missing = t.goals! - goals.filter((g) => g.author).length;
    return [
      t.name,
      "Goles   /   " + names("author"),
      ...(missing ? [missing + " sin autor computable"] : []),
      "Asistencias   /   " + names("assist"),
    ];
  });
  return { ...base, lines };
}
