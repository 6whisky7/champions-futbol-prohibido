import type { Badge, Card, Side } from "./render";
import type { Fact } from "../app/jugadores/career";
import archive from "./archivo.json" with { type: "json" };
import revision from "./revision.json" with { type: "json" };
import { createHash } from "node:crypto";

// Compare the visible sports snapshot, never account IDs or private records.
export function sameRevision(rows: Fact[], game?: string) {
  const facts = rows.filter(
    (r) => r.source === "archive" && r.edition === "Primera edición",
  );
  return Object.entries(archive).every(([key, sides]) => {
    if (game && key !== game) return true;
    const lines = facts
      .filter((r) => r.game === key)
      .map((r) =>
        JSON.stringify([
          r.alias,
          r.team,
          r.crest,
          r.pj,
          r.g,
          r.version && r.baseAssist != null ? r.baseAssist : r.a,
          r.s,
          r.m,
          r.c,
          r.partial,
        ]),
      )
      .sort();
    return (
      createHash("sha256")
        .update(JSON.stringify([sides, lines]))
        .digest("hex") === revision[key as keyof typeof revision]
    );
  });
}
export function badge(p: Badge) {
  return { name: p.name, crest: p.crest };
}
export function lineup(list: (Badge & { captain?: boolean })[]) {
  return list
    .slice()
    .sort(
      (a, b) =>
        Number(!!b.captain) - Number(!!a.captain) ||
        a.name.localeCompare(b.name, "es"),
    )
    .map(badge);
}
export function winner(
  card: Card,
  away: boolean,
  people: Badge[],
  route: Badge[],
  historic = false,
): Card {
  const sides = away ? card.sides.slice().reverse() : card.sides;
  const played = sides.every((x) => x.goals != null);
  return {
    ...card,
    kind: "campeon",
    sides,
    route,
    people: played ? people : [],
    lines: [],
    note: !played
      ? "Decisión administrativa · sin marcador deportivo"
      : !people.length
        ? "Campeón de la edición"
        : historic
          ? "Participantes acreditados · final"
          : "Titulares de la final",
  };
}
export function historical(
  rows: Fact[],
  id: string,
  kind: Card["kind"],
  games: Record<string, Side[]> = archive,
): Card | null {
  if (!Object.hasOwn(games, id)) return null;
  const sides = games[id];
  const all = rows.filter(
    (p) => p.source === "archive" && p.edition === "Primera edición",
  );
  if (!all.length) return null;
  const actors = all.filter((p) => p.game === id);
  const period =
    id === "E7"
      ? "Final"
      : id.startsWith("J")
        ? "Jornada " + id[1] + " · Partido " + id[3]
        : Number(id[1]) < 5
          ? "Cuartos"
          : "Semifinal";
  const base: Card = {
    kind,
    edition: "Primera edición",
    period,
    sides,
    people: [],
    note: "Archivo histórico",
    lines: [],
  };
  if (kind === "estadistica") {
    const n = all.reduce((s, p) => s + (p.g ?? 0), 0);
    const total = Object.values(games)
      .flat()
      .reduce((s, p) => s + (p.goals ?? 0), 0);
    if (!n || n > total) return null;
    const counts = new Map<string, number>();
    for (const p of all)
      counts.set(p.context, (counts.get(p.context) ?? 0) + (p.g ?? 0));
    const best = Math.max(...counts.values());
    const leaders = [...counts]
      .filter(([, n]) => n === best)
      .map(([key]) => all.find((p) => p.context === key)!);
    return {
      ...base,
      sides: [],
      period: "Torneo · 23 partidos",
      value: best + " GOLES",
      people: leaders.map((p) => ({ name: p.alias, crest: p.crest })),
      lines: [
        ...leaders.map((p) => p.team),
        n + " de " + total + " goles con autor computable",
      ],
      note: "Cobertura parcial · máximo registrado",
    };
  }
  const bySide = sides.map((t) =>
    actors.filter((p) => p.team === t.name && p.crest === t.crest),
  );
  if (bySide.flat().length !== actors.length) return null;
  const credits = (n: number, k: "a" | "g") =>
    bySide[n]
      .filter((p) => p[k])
      .map((p) => p.alias + " ×" + p[k])
      .join("   ·   ");
  if (kind === "resultado") {
    base.lines = sides.flatMap((t, i) => {
      const missing = t.goals! - bySide[i].reduce((s, p) => s + (p.g ?? 0), 0);
      if (missing < 0) throw Error("Revisar archivo");
      return [
        t.name,
        "Goles   /   " + (credits(i, "g") || "—"),
        ...(missing ? [missing + " sin autor computable"] : []),
        "Asistencias   /   " + (credits(i, "a") || "—"),
      ];
    });
    base.note = ["J1_3", "J3_1", "E4"].includes(id)
      ? "Archivo parcial · incluye un gol deducido"
      : "Archivo · asistencias por jugador · sin minutaje";
    return base;
  }
  if (kind === "mvp") {
    const awards = actors.filter((p) => p.m === 1);
    if (awards.length !== 1) return null;
    const p = awards[0];
    return {
      ...base,
      people: [{ name: p.alias, crest: p.crest }],
      lines: [
        p.team,
        ...(p.a ? [p.a + " asistencias"] : []),
        ...(p.g ? [p.g + " goles"] : []),
      ],
      note: "MVP de Roblox · archivo histórico",
    };
  }
  if (kind !== "campeon" || id !== "E7" || !games.E3 || !games.E6) return null;
  return winner(
    base,
    true,
    lineup(bySide[1].map((p) => ({ name: p.alias, crest: p.crest }))),
    [games.E3[1], games.E6[1], sides[0]].map(badge),
    true,
  );
}
export function example(
  kind: Card["kind"],
  n: number,
  crest: string,
  accent = false,
  rival = "47",
): Card {
  const sides = [
    { name: "Atlético del Valle", crest: rival, goals: 1 },
    { name: "Deportivo Aurora", crest, goals: 4 },
  ];
  const people = Array.from({ length: n }, (_, i) => ({
    name: [
      "Nébula_07",
      "Arce_100",
      "AuroraX",
      "Luz_del_Norte",
      "Ara_05",
      "Sailor",
      "El_Último_Dragón_098",
      "Kairo_8",
      "Rayo",
      "Eclipse",
    ][i],
    crest,
    captain: i === 0,
  }));
  const base: Card = {
    kind,
    sample: true,
    edition: "Copa de prueba",
    period: "Final",
    sides,
    people: [],
    lines: [],
    note: "",
    accent,
  };
  if (kind === "campeon")
    return winner(
      { ...base, sides: n ? sides : sides.map((p) => ({ ...p, goals: null })) },
      true,
      lineup(people),
      n ? [{ name: "Sporting", crest: "22" }, badge(sides[0])] : [],
    );
  if (kind === "ideal")
    return {
      ...base,
      period: "Jornada 2",
      people: people.slice(0, 5).map((p, i) => ({
        name: p.name,
        crest: [crest, "17", "45", "11", "04"][i],
      })),
      value: "SELECCIÓN A06",
      lines: ["Plazas cubiertas  ·  " + Math.min(n, 5) + " de 5"],
      note: "Ejemplo de distribución · sin posiciones asignadas",
    };
  return {
    ...base,
    period: "Jornada 2",
    people: [
      { name: "Arce_100", crest },
      { name: "Sailor", crest: rival },
    ],
    value: "EMPATE",
    lines: ["8 votos por jugador", "16 votos válidos"],
    note: "Votación cerrada · ejemplo",
  };
}
