import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { projectBracket, projectedTeam } from "../src/lib/league/project-bracket.ts";
import { Client, cfg, fixture, owner, rejects } from "./knockout-fixture.mjs";

assert.match(cfg.database, /^cfp_fases_(5_6|7_8)_/);
const client = new Client(cfg);
const query = (sql, args) => client.query(sql, args);
const scalar = async (sql, args) => (await query(sql, args)).rows[0]?.v;
const privileged = async (fn) => {
  await query("reset role");
  const result = await fn(); await owner(client); return result;
};
const read = (e, admin = false) => scalar("select public.cfp_league_read($1,$2) v", [e, admin]);
const feed = (e) => scalar("select public.cfp_match_feed($1,'bracket') v", [e]);
const control = (e, mid, op, expected, side = null, key = randomUUID()) =>
  scalar("select public.cfp_control_match($1,$2,$3,$4,$5,$6) v", [e, mid, op, expected, key, side]);
async function league(e, action, params = {}) {
  const doc = await read(e, true);
  return scalar("select public.cfp_league_action($1,$2,$3,$4) v", [e, action, { reason: "Prueba aislada", ...params }, doc.revision]);
}
const setting = (duration, lastChance) => ({
  version: 1, starters: 3, substitutes: 1, min_start: 2, roster_max: 4, duration, interval_minutes: 15,
  mercy: true, mercy_margin: 4, extra_time: true, golden_goal: true, timezone: "America/Costa_Rica", first_match_at: "2040-01-01T01:00:00.000Z",
  league_mode: "reduced", rivals: 4,
  planned: { last_chance: lastChance, own_goals: null, friendly_fire: null, goalkeeper_damage: null, items: null },
});
async function makeLeague(n, duration, lastChance) {
  const e = await privileged(async () => {
    const id = await fixture(client, "quarters", n);
    await query("delete from cfp_private.leagues where event_id=$1", [id]);
    await query("update public.cfp_events set competition_setup=$2, eliminate_after_league=true where id=$1", [id, setting(duration, lastChance)]);
    return id;
  });
  const before = await read(e);
  assert.equal(before.table.length, n);
  const names = before.table.map((row) => row.name);
  assert.deepEqual(names, [...names].sort());
  assert.ok(before.table.every((row) => !row.tie_pending && ["pj","pg","pp","pn","gf","gc","dg","points"].every((k) => row[k] === 0)));
  await scalar("select public.cfp_league_preview($1) v", [e]);
  assert.deepEqual((await read(e)).matches, []);
  await league(e, "confirm");
  return e;
}
async function elapsed(e, mid, milliseconds) {
  await privileged(() => query(`update cfp_private.live_control set kickoff_at=clock_timestamp()-interval '1 minute',
    running_since=clock_timestamp()-$3::bigint*interval '1 millisecond', elapsed_ms=0 where event_id=$1 and match_id=$2`,
  [e, mid, milliseconds]));
}

await client.connect();
try {
  await query("begin");
  await owner(client);
  for (const [n, duration, lastChance] of [[8, 5, true], [10, 7, false], [12, 10, true]]) {
    const e = await makeLeague(n, duration, lastChance);
    const initial = await read(e);
    assert.equal(initial.matches.length, n * 2);
    assert.equal(initial.qualified, 8);
    for (let round = 1; round <= 4; round++) assert.equal(initial.matches.filter((m) => m.round === round).length, n / 2);
    const game = initial.matches[0];
    const { id: mid } = game;
    const firstKey = randomUUID();
    const started = await control(e, mid, "start", 0, null, firstKey);
    assert.equal(started.control.duration_ms, duration * 60000);
    assert.equal(Date.parse(started.control.kickoff_at) - Date.parse(started.now), 10000);
    assert.deepEqual(started, await control(e, mid, "start", 0, null, firstKey));
    assert.equal((await read(e)).live_count, 0);
    await rejects(client, () => control(e, mid, "add", 1, "home"), /empiece/);

    await elapsed(e, mid, 1200);
    const startFeed = await feed(e);
    assert.equal(startFeed.live.matches.find((m) => m.id === mid).control.state, "playing");
    assert.equal(startFeed.league.live_count, 1);
    assert.equal(projectedTeam(startFeed.league, 1), undefined);
    const stats = (d, team) => d.table.find((row) => row.id === team);
    for (const team of [game.home, game.away]) {
      const row = stats(startFeed.league, team);
      assert.deepEqual([row.pj, row.pg, row.pp, row.pn], [1, 0, 0, 0]);
    }
    await rejects(client, () => control(e, mid, "subtract", 1, "home"), /negativo/);
    const goalKey = randomUUID();
    const goal = await control(e, mid, "add", 1, "home", goalKey);
    assert.deepEqual(goal, await control(e, mid, "add", 1, "home", goalKey));
    assert.match((await control(e, mid, "add", 1, "away")).error, /otra pantalla/);
    const goalTable = (await feed(e)).league;
    assert.deepEqual(goalTable.table, (await read(e, true)).table);
    assert.equal(projectedTeam(goalTable, 1)?.id, game.home);
    const home = stats(goalTable, game.home), away = stats(goalTable, game.away);
    assert.deepEqual([home.gf, home.dg, home.points, home.pg, away.gc, away.dg, away.points, away.pp], [1, 1, 3, 1, 1, -1, 0, 1]);
    await rejects(client, () => league(e, "match", { id: mid, kind: "sport", hg: 1, ag: 0 }), /panel de control/);
    const pause = (await control(e, mid, "pause", 2)).control;
    assert.equal(pause.state, "paused");
    assert.equal((await feed(e)).live.matches.find((m) => m.id === mid).control.elapsed_ms, pause.elapsed_ms);
    const resume = (await control(e, mid, "resume", 3)).control;
    assert.equal(resume.elapsed_ms, pause.elapsed_ms);
    const subtracted = (await control(e, mid, "subtract", 4, "home")).control;
    assert.equal(subtracted.hg, 0);
    assert.equal(stats((await read(e)), game.home).points, 0);
    assert.equal(projectedTeam(await read(e), 1), undefined);
    const leading = (await control(e, mid, "add", 5, lastChance ? "home" : "away")).control;

    if (lastChance && n === 8) {
      await elapsed(e, mid, duration * 60000 + 2500);
      assert.equal((await feed(e)).live.matches.find((m) => m.id === mid).control.state, "last_chance");
      const tied = (await control(e, mid, "add", leading.revision, "away")).control;
      assert.equal(tied.state, "golden_goal");
      const finish = (await control(e, mid, "add", tied.revision, "home")).control;
      assert.equal(finish.finish_reason, "Gol de oro");
      assert.ok(finish.elapsed_ms > finish.duration_ms);
    } else {
      const side = lastChance ? "home" : "away";
      const two = (await control(e, mid, "add", leading.revision, side)).control;
      const three = (await control(e, mid, "add", two.revision, side)).control;
      await elapsed(e, mid, duration * 60000 + 4000);
      const finished = await privileged(() => scalar("select cfp_private.process_match_clocks() v"));
      if (lastChance) {
        assert.equal(finished, 1);
        const final = (await feed(e)).live.matches.find((m) => m.id === mid);
        assert.equal(final.control.elapsed_ms, duration * 60000);
        assert.match(final.control.finish_reason, /Fin reglamentario/);
        assert.equal(final.hg, 3);
        assert.equal(final.ag, 0);
      } else {
        assert.equal(finished, 0);
        assert.equal((await feed(e)).live.matches.find((m) => m.id === mid).control.state, "awaiting_finish");
        const final = (await control(e, mid, "finish", three.revision)).control;
        assert.equal(final.elapsed_ms, duration * 60000);
        assert.equal(final.ag, 3);
      }
    }
    const official = (await read(e)).matches.find((m) => m.id === mid);
    assert.equal(official.kind, "sport");
    assert.equal((await read(e)).live_count, 0);
    await league(e, "match", { id: mid, kind: "sport", hg: 2, ag: 1 });
    assert.equal((await read(e)).matches.find((m) => m.id === mid).ag, 1);
    const history = (await read(e, true)).history.filter((row) => row.action === "match");
    assert.equal(history.length, 2);
    assert.ok(history.every((row) => row.actor && row.reason));
    assert.ok(!JSON.stringify(await feed(e)).includes("PRIVATE_"));
    await query("reset role; set local role anon");
    await rejects(client, () => control(e, mid, "start", 0), /permission denied/);
    await owner(client);
    await query("select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true)");
    await rejects(client, () => control(e, mid, "start", 0), /Acceso denegado/);
    await owner(client);
    if (n > 8) {
      const unresolved = (await read(e)).matches.filter((m) => m.kind === "pending");
      for (const m of unresolved) await league(e, "match", { id: m.id, kind: "sport", hg: 1, ag: 0 });
      const ties = new Set((await read(e)).table.filter((t) => t.tie_pending).map((t) => t.tie_key));
      for (const key of ties) await league(e, "lot", { key });
      await league(e, "close");
      await scalar("select public.cfp_knockout_preview($1) v", [e]);
      const adminKO = await scalar("select public.cfp_knockout_read($1,true) v", [e]);
      const closed = await read(e);
      assert.equal(adminKO.teams.length, 8);
      assert.deepEqual(adminKO.teams.toSorted((a, b) => a.seed - b.seed).map((t) => t.id), closed.table.slice(0, 8).map((t) => t.id));
      assert.equal(closed.table.length - adminKO.teams.length, n - 8);
    }
    console.log("PASS", n, "equipos,", duration, "min · reloj, revisiones, reintento, pausa, resultado, clasificación y permisos");
  }
  for (const size of [2, 3, 4, 8]) {
    const drawEvent = await makeLeague(8, 5, false);
    const schedule = (await read(drawEvent)).matches;
    for (const [i, m] of schedule.entries()) {
      const win = size !== 8 && i < size;
      await league(drawEvent, "match", { id: m.id, kind: win ? "sport" : "null", hg: win ? 1 : 0, ag: 0 });
    }
    const tied = (await read(drawEvent)).table;
    const tie = tied[0].tie_key;
    assert.equal(tied.filter((row) => row.tie_key === tie).length, size);
    await league(drawEvent, "lot", { key: tie });
    const complete = await feed(drawEvent);
    assert.equal(complete.draws.length, 1);
    const resultIds = complete.draws[0].teams.map((team) => team.id);
    assert.equal(resultIds.length, size);
    assert.equal(new Set(resultIds).size, size);
    assert.deepEqual(resultIds, complete.league.table.slice(0, size).map((row) => row.id));
    assert.equal(complete.draws[0].actor, undefined);
    assert.equal(complete.draws[0].reason, undefined);
    await rejects(client, () => league(drawEvent, "lot", { key: tie }), /no está pendiente/);
    assert.equal((await read(drawEvent, true)).history.filter((entry) => entry.action === "lot").length, 1);
    if (size === 8) {
      await league(drawEvent, "close");
      await scalar("select public.cfp_knockout_preview($1) v", [drawEvent]);
      await scalar("select public.cfp_knockout_action($1,'confirm',$2,0) v", [drawEvent, { reason: "Cuadro revisado" }]);
      const official = await feed(drawEvent);
      assert.equal(official.knockout.matches.length, 7);
      assert.deepEqual(official.league.table, complete.league.table);
      await rejects(client, () => league(drawEvent, "match", { id: schedule[0].id, kind: "sport", hg: 3, ag: 0 }), /Liguilla cerrada/);
      assert.deepEqual((await feed(drawEvent)).knockout.matches, official.knockout.matches);
    }
    console.log("PASS ruleta reglamentaria, orden público único y bloqueo de repetición:", size);
  }

  const mercyEvent = await privileged(() => fixture(client, "quarters", 8));
  await scalar("select public.cfp_knockout_preview($1) v", [mercyEvent]);
  await scalar("select public.cfp_knockout_action($1,'confirm',$2,0) v", [mercyEvent, { reason: "Cuadro revisado" }]);
  const quarter = (await feed(mercyEvent)).knockout.matches[0];
  await control(mercyEvent, quarter.id, "start", 0);
  await elapsed(mercyEvent, quarter.id, 10000);
  let mercy;
  for (let rev = 1; rev <= 4; rev++) mercy = (await control(mercyEvent, quarter.id, "add", rev, "home")).control;
  assert.match(mercy.finish_reason, /Misericordia/);
  const afterMercy = (await feed(mercyEvent)).knockout;
  assert.equal(afterMercy.matches.find((m) => m.id === quarter.id).winner, quarter.home);
  assert.ok(afterMercy.matches.some((m) => m.home_source === quarter.id && m.home === quarter.home));
  console.log("PASS misericordia en eliminatorias, resultado oficial y avance al destino vigente");

  for (const [format, n] of [["quarters", 8], ["round16", 16], ["repechage", 24], ["round32", 32]]) {
    const e = await privileged(() => fixture(client, format, n));
    await scalar("select public.cfp_knockout_preview($1) v", [e]);
    const official = await scalar("select public.cfp_knockout_read($1,true) v", [e]);
    const numbers = new Map(official.matches.map((m) => [m.id, m.number]));
    const seats = (m) => ["home","away"].map((side) => m[side + "_seed"] == null
      ? { source: numbers.get(m[side + "_source"]) } : { seed: m[side + "_seed"] });
    const projection = projectBracket(format).flatMap((round) => round.matches);
    assert.deepEqual(projection, official.matches.map((m) => ({ id: m.number, seats: seats(m) })));
    const entrants = projection.flatMap((m) => m.seats.flatMap((seat) => seat.seed ? [seat.seed] : []));
    assert.deepEqual(entrants.toSorted((a, b) => a - b), Array.from({length: n}, (_, i) => i + 1));
    const league = await read(e);
    league.table = league.table.map((row) => ({ ...row, pj: 1 }));
    league.table[0].dq = true;
    league.table[2].tie_pending = true;
    assert.equal(projectedTeam(league, 1)?.id, league.table[1].id);
    assert.equal(projectedTeam(league, 2), undefined);
    assert.equal(projectedTeam(league, n), undefined);
    console.log("PASS proyección y destinos iguales al cuadro oficial:", format, n);
  }
} finally {
  await query("rollback");
  await client.end();
}
