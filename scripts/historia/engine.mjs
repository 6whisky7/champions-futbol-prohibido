import { podium, rate, categories } from "../../src/lib/individual.ts";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
export const hash = (s) =>
  createHash("sha256").update(JSON.stringify(s)).digest("hex");
const states = ["pendiente", "aceptada", "corregida", "rechazada"];
const roles = [
  "participó",
  "titular",
  "entró",
  "sin jugar",
  "tardía",
  "provisional",
];
const types = [
  "gol",
  "asistencia",
  "paradas TAB",
  "paradas parciales TAB",
  "paradas cierre",
  "asistencias TAB",
  "parada",
  "MVP",
  "presencia",
  "incidencia",
  "clasificación",
];
export function validate(row, game) {
  assert(
    types.includes(row.type) &&
      states.includes(row.status) &&
      game.teams.includes(row.team),
  );
  for (const v of [row.by, row.role, row.value, row.note, row.clock])
    assert(
      typeof v === "string" &&
        v.length <= 140 &&
        !/[<>@\p{Cc}]|https?:|tiktok|cookie|token|password/iu.test(v),
    );
  assert(!row.by || /^[\p{L}\p{N} _.-]{1,40}$/u.test(row.by));
  assert(!row.clock || /^\d{1,2}:[0-5]\d$/.test(row.clock));
  assert(!row.role || roles.includes(row.role));
  assert(
    row.t === null ||
      (Number.isFinite(row.t) && row.t >= 0 && row.t < game.duration),
  );
  if (row.by) assert(row.by.trim() === row.by);
  if (row.type.endsWith("TAB") || row.type === "paradas cierre")
    assert(!row.value || /^\d{1,2}$/.test(row.value));
  if (row.status !== "rechazada" && row.value === "ninguna")
    assert(row.type === "asistencia" && !row.by);
  if (row.type === "asistencia")
    assert(["", "ninguna"].includes(row.value) && row.link);
  if (["aceptada", "corregida"].includes(row.status)) {
    if (row.type === "clasificación")
      assert(
        ["deportivo", "administrativo"].includes(row.value) &&
          game.dispute &&
          row.note.trim(),
      );
    else if (row.type === "incidencia") assert(row.note.trim());
    else if (row.type === "asistencia" && row.value === "ninguna")
      assert(!row.by);
    else {
      assert(row.by.trim());
      if (row.type.endsWith("TAB") || row.type === "paradas cierre")
        assert(/^\d{1,2}$/.test(row.value));
      if (row.type === "presencia") assert(roles.includes(row.role));
      if (row.type === "asistencia") assert(row.link && !row.value);
      if (
        row.type === "MVP" ||
        row.role === "provisional" ||
        row.id.startsWith("manual-")
      )
        assert(row.t !== null && row.note.trim());
    }
  }
}
export function reconcile(x, m) {
  if (!m) return x;
  const row = {
    ...x,
    ...(m.overrides ?? m),
    status: m.status,
    origin: "manual",
    conflict: Boolean(
      m.conflict || (m.fingerprint && x.fingerprint !== m.fingerprint),
    ),
  };
  if (row.by !== x.by || row.team !== x.team) {
    delete row.archiveName;
    row.accountHint = "";
  }
  return row;
}
export function project(
  base,
  edits = {},
  mode = "propuestas",
  scope = "total",
) {
  const accepted = (x) => ["aceptada", "corregida"].includes(x.status);
  const games = [],
    players = new Map(),
    clubs = {},
    best = [];
  let sports = 0,
    goals = 0,
    credited = 0,
    complete = 0,
    max = -1;
  for (const match of base.games) {
    if (
      !(
        scope === "total" ||
        scope === match.phase ||
        (scope === "liga" && match.phase.startsWith("J"))
      )
    )
      continue;
    const all = match.actions
      .map((x) => reconcile(x, edits[x.id]))
      .concat(
        Object.values(edits).filter(
          (x) => x.match === match.id && x.id.startsWith("manual-"),
        ),
      );
    const selected = all.filter(
      (x) =>
        accepted(x) ||
        (mode === "propuestas" &&
          x.status === "pendiente" &&
          x.origin !== "manual" &&
          x.assessment !== "Sin determinar" &&
          (!x.id.startsWith("manual-") || (x.t !== null && x.note.trim())) &&
          (!(x.type.endsWith("TAB") || x.type === "paradas cierre") ||
            x.value !== "")),
    );
    const kind = all.find(
      (x) => x.type === "clasificación" && accepted(x),
    )?.value;
    const excluded = kind === "administrativo";
    const issues = [],
      seen = new Map(),
      links = new Set(),
      goalsByTeam = {};
    const active = selected.filter(
      (x) => x.by && x.type !== "incidencia" && x.type !== "clasificación",
    );
    function get(x) {
      const key = hash([
        base.edition,
        x.team,
        (x.archiveName || x.by).toLowerCase(),
      ]).slice(0, 32);
      if (!seen.has(key))
        seen.set(key, {
          key,
          name: x.archiveName || x.by,
          team: base.teams[x.team].name,
          crest: base.teams[x.team].crest,
          pj: 1,
          g: 0,
          a: 0,
          s: 0,
          m: 0,
          c: null,
          partial: "",
          refs: [],
          linked: 0,
          st: null,
          at: null,
        });
      const item = seen.get(key);
      if (!item.refs.includes(x.id)) item.refs.push(x.id);
      return item;
    }
    const scored = active.filter((x) => x.type === "gol");
    const goalsById = new Map(scored.map((x) => [x.id, x]));
    for (const x of scored) {
      if (
        x.t != null &&
        scored.some((y) => y !== x && y.t != null && Math.abs(x.t - y.t) < 1)
      )
        issues.push("Gol duplicado o simultáneo");
      get(x).g++;
      goalsByTeam[x.team] = (goalsByTeam[x.team] || 0) + 1;
    }
    let mvp = 0;
    for (const x of selected) {
      if (x.type === "asistencia") {
        const goal = goalsById.get(x.link);
        if (!goal) {
          if (accepted(x)) issues.push("Asistencia sin gol vigente");
          continue;
        }
        if (links.has(x.link)) {
          issues.push("Dos asistencias para un gol");
          continue;
        }
        if (x.value === "ninguna" && !x.by) {
          if (x.team !== goal.team) issues.push("Equipo incorrecto");
          links.add(x.link);
          continue;
        }
        if (!x.by) continue;
        if (
          x.team !== goal.team ||
          x.by.trim().toLowerCase() === goal.by.trim().toLowerCase()
        ) {
          issues.push("Autoasistencia o equipo incorrecto");
          continue;
        }
        links.add(x.link);
        get(x).linked++;
        continue;
      }
      if (!x.by || x.type === "incidencia" || x.type === "clasificación")
        continue;
      if (x.type === "presencia" && x.role === "sin jugar") {
        if (
          active.some(
            (y) =>
              y !== x &&
              y.by === x.by &&
              y.team === x.team &&
              y.role !== "sin jugar",
          )
        )
          issues.push("Actividad incompatible con ausencia");
        continue;
      }
      const r = get(x);
      if (x.type === "MVP") {
        r.m++;
        mvp++;
      }
      if (x.type === "parada") {
        if (
          active.some(
            (y) =>
              y !== x &&
              y.type === "parada" &&
              x.t !== null &&
              y.t !== null &&
              Math.abs(y.t - x.t) < 1,
          )
        )
          issues.push("Parada duplicada");
        r.s++;
      }
      if (x.type.endsWith("TAB") || x.type === "paradas cierre") {
        if (x.type === "paradas parciales TAB") {
          r.floor = Math.max(r.floor ?? 0, Number(x.value));
          continue;
        }
        const col = x.type.startsWith("paradas") ? "st" : "at";
        if (r[col] !== null) issues.push("Dos totales TAB del mismo tipo");
        r[col] = Number(x.value);
      }
    }
    if (mvp > 1) issues.push("Más de un MVP");
    const count = match.score[0] + match.score[1];
    if (match.teams.some((t, i) => (goalsByTeam[t] || 0) > match.score[i]))
      issues.push("Supera el marcador registrado");
    const unassigned = count - scored.length;
    const facts = [...seen.values()];
    for (const p of facts) {
      if (
        (p.at !== null && p.at < p.linked) ||
        (p.st !== null && p.st < Math.max(p.s, p.floor ?? 0))
      )
        issues.push("TAB inferior a las acciones");
      p.a = Math.max(p.at ?? 0, p.linked);
      p.unlinked = p.a - p.linked;
      p.s = Math.max(p.st ?? 0, p.s, p.floor ?? 0);
      p.partial =
        (unassigned ? "g" : "") +
        (p.at === null && links.size < count ? "a" : "") +
        (p.st === null ? "s" : "") +
        (!mvp ? "m" : "");
    }
    for (const [i, t] of match.teams.entries()) {
      const side = facts.filter((x) => x.crest === base.teams[t].crest);
      if (
        side.reduce((n, x) => n + x.a, 0) +
          selected.filter(
            (x) =>
              x.team === t && x.value === "ninguna" && goalsById.has(x.link),
          ).length >
        match.score[i]
      )
        issues.push("Asistencias superiores a goles");
    }
    const pending = all.filter(
      (x) =>
        x.status === "pendiente" &&
        (x.assessment === "Sin determinar" || x.origin === "manual"),
    ).length;
    const full =
      !all.some(
        (x) =>
          x.type === "presencia" && x.role === "provisional" && accepted(x),
      ) &&
      !issues.length &&
      !unassigned &&
      !pending &&
      (!match.dispute || kind) &&
      facts.length &&
      facts.every((p) => !p.partial);
    const row = {
      ...match,
      actions: all,
      excluded,
      kind,
      issues: [...new Set(issues)],
      pending,
      missing: unassigned,
      pj: facts.length,
      people: facts,
      scored: scored.length,
      assists: facts.reduce((n, x) => n + x.a, 0),
      saves: facts.reduce((n, x) => n + x.s, 0),
      mvp: facts.find((x) => x.m)?.name || null,
    };
    games.push(row);
    if (excluded) continue;
    sports++;
    goals += count;
    if (count > max) {
      max = count;
      best.length = 0;
    }
    if (count === max) best.push(match.id);
    for (const [i, t] of match.teams.entries()) {
      const c = (clubs[t] ??= { ...base.teams[t], pj: 0, gf: 0, gc: 0 });
      c.pj++;
      c.gf += match.score[i];
      c.gc += match.score[1 - i];
    }
    if (issues.length) continue;
    credited += scored.length;
    if (full) complete++;
    for (const p of facts) {
      const a = players.get(p.key) ?? {
        ...p,
        pj: 0,
        g: 0,
        a: 0,
        s: 0,
        m: 0,
        refs: [],
        unlinked: 0,
        partial: "",
      };
      for (const k of ["pj", "g", "a", "s", "m", "unlinked"]) a[k] += p[k];
      a.partial = [...new Set(a.partial + p.partial)].join("");
      a.refs.push(...p.refs);
      players.set(p.key, a);
    }
  }
  const people = [...players.values()].map((x) => ({
    key: x.key,
    name: x.name,
    team: x.team,
    crest: x.crest,
    pj: x.pj,
    g: x.g,
    a: x.a,
    m: x.m,
    s: x.s,
    c: null,
    partial: x.partial,
    refs: x.refs,
    unlinked: x.unlinked,
    avg: rate(x.g, x.pj),
  }));
  const incomplete = complete < sports || !base.finished;
  const ranking = Object.fromEntries(
    Object.keys(categories).map((k) => [
      k,
      podium(people, k, true, incomplete).lines.map(({ p, rank }) => ({
        key: p.key,
        rank,
        value: p[k],
      })),
    ]),
  );
  const teams = Object.values(clubs);
  for (const key of ["gf", "gc"]) {
    const [x] = [...teams].sort(
      (a, b) => (a[key] * b.pj - b[key] * a.pj) * (key === "gf" ? -1 : 1),
    );
    for (const t of teams)
      t[key + "Best"] = x && t[key] * x.pj === x[key] * t.pj;
  }
  return {
    games,
    people,
    ranking,
    teams,
    sports,
    goals,
    avg: rate(goals, sports),
    credited,
    complete,
    best,
  };
}
