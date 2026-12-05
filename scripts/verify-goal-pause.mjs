import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import { Client, cfg, fixture, owner } from "./knockout-fixture.mjs";
import { readClock } from "../src/lib/live.ts";

assert.match(cfg.database, /^cfp_fases_7_8_c06_/);
const db = new Client(cfg);
const second = new Client(cfg);
await Promise.all([db.connect(), second.connect()]);

async function asOwner(c, sql, params) {
  await c.query("begin");
  try {
    await owner(c);
    const { rows } = await c.query(sql, params);
    await c.query("commit");
    return rows[0]?.v;
  } catch (error) {
    await c.query("rollback");
    throw error;
  }
}

const e = await fixture(db);
try {
  await db.query("delete from cfp_private.leagues where event_id=$1", [e]);
  await db.query("insert into cfp_private.goal_pause_events(event_id) values ($1)", [e]);
  await asOwner(db, "select public.cfp_league_preview($1)", [e]);
  await asOwner(db, "select public.cfp_league_action($1,'confirm',$2,0)", [e, { reason: "Ensayo de cronómetro aislado" }]);
  const doc = (scope) => db.query("select public.cfp_match_feed($1,$2) v", [e, scope]).then((r) => r.rows[0].v);
  const matches = (await doc("competition")).league.matches;
  const mid = matches[0].id;
  const match = (feed) => feed.live.matches.find((m) => m.id === mid);
  const change = (op, revision, side, key = randomUUID(), connection = db, game = mid) =>
    asOwner(connection, "select public.cfp_control_match($1,$2,$3,$4,$5,$6) v", [e, game, op, revision, key, side ?? null]);
  const moveClock = (milliseconds, goals = 0, game = mid) => db.query(
    "update cfp_private.live_control set kickoff_at=clock_timestamp()-interval '1 minute', " +
    "running_since=clock_timestamp()-$3::int*interval '1 millisecond', elapsed_ms=0, hg=$4, ag=0 where event_id=$1 and match_id=$2",
    [e, game, milliseconds, goals]);

  assert.equal((await change("start", 0)).control.state, "countdown");
  await moveClock(1200);
  const key = randomUUID();
  const [a, b] = await Promise.all([change("add", 1, "home", key), change("add", 1, "home", key, second)]);
  assert.deepEqual(a, b);
  assert.equal(a.control.hg, 1);
  assert.equal(a.control.state, "goal_pause");
  assert.equal(Date.parse(a.control.running_since) - Date.parse(a.now), 20000);
  assert.equal(readClock(a.control, Date.parse(a.now)).resumeIn, 20);
  assert.match((await change("add", 1, "away", randomUUID(), second)).error, /otra pantalla/);
  await assert.rejects(() => change("add", 2, "away"), /no está disponible/);
  for (const scope of ["score", "competition", "bracket"]) {
    const feed = await doc(scope);
    const control = match(feed).control;
    assert.equal(control.state, "goal_pause");
    assert.equal(control.running_since, a.control.running_since);
    assert.equal(readClock(control, Date.parse(feed.now)).played, readClock(a.control, Date.parse(a.now)).played);
  }
  const correction = await change("subtract", 2, "home");
  assert.equal(correction.control.hg, 0);
  assert.equal(correction.control.running_since, a.control.running_since);
  assert.equal(correction.control.state, "goal_pause");
  const resumeAt = Date.parse(a.control.running_since);
  // No request mutates the clock during the break, as when the browser is closed.
  await setTimeout(Math.max(0, resumeAt - Date.now()) + 80);
  const after = await doc("score");
  assert.equal(match(after).control.state, "playing");
  assert.equal(match(after).control.revision, 3);
  assert.equal(readClock(a.control, Date.parse(after.now)).state, "playing");
  const history = await db.query("select count(*)::int n from cfp_private.live_history where event_id=$1 and match_id=$2 and action='clock_add'", [e, mid]);
  assert.equal(history.rows[0].n, 1);
  console.log("PASS pausa real de 20 s, marcador inmediato, dos conexiones, corrección, reanudación sin pestaña y proyecciones públicas/OBS");

  const goal = await change("add", 3, "home");
  const early = await change("resume", 4);
  assert.equal(early.control.state, "playing");
  assert.ok(Date.parse(early.control.running_since) < Date.parse(goal.control.running_since));
  const manual = await change("pause", 5);
  assert.equal(manual.control.state, "paused");
  assert.equal(readClock(manual.control, Date.parse(manual.now) + 20000).state, "paused");
  const revert = await change("subtract", 6, "home");
  assert.equal(revert.control.state, "paused");
  assert.equal((await change("resume", 7)).control.state, "playing");

  await moveClock(299600, 1);
  const lastSeconds = await change("add", 8, "home");
  assert.equal(lastSeconds.control.state, "goal_pause");
  assert.equal(readClock(lastSeconds.control, Date.parse(lastSeconds.now)).remaining, 1);
  assert.equal(readClock(lastSeconds.control, Date.parse(lastSeconds.now) + 20000).remaining, 1);
  const extendedDeadline = await db.query(
    "select cfp_private.control_state(s,s.running_since+interval '1 second') v from cfp_private.live_control s where event_id=$1 and match_id=$2", [e, mid]);
  assert.equal(extendedDeadline.rows[0].v, "awaiting_finish");

  await moveClock(10000, 3);
  const mercy = await change("add", 9, "home");
  assert.equal(mercy.control.state, "finished");
  assert.match(mercy.control.finish_reason, /Misericordia/);
  assert.ok((await change("pause", 10)).error);
  const other = matches[1].id;
  assert.equal((await change("start", 0, null, randomUUID(), db, other)).control.state, "countdown");
  await moveClock(302000, 0, other);
  const golden = await change("add", 1, "home", randomUUID(), db, other);
  assert.equal(golden.control.state, "finished");
  assert.equal(golden.control.finish_reason, "Gol de oro");
  const third = matches[2].id;
  assert.equal((await change("start", 0, null, randomUUID(), db, third)).control.state, "countdown");
  await moveClock(4000, 0, third);
  assert.equal((await change("add", 1, "home", randomUUID(), db, third)).control.hg, 1);
  await change("resume", 2, null, randomUUID(), db, third);
  const visitor = await change("add", 3, "away", randomUUID(), db, third);
  assert.equal(visitor.control.state, "goal_pause");
  assert.equal(visitor.control.ag, 1);
  assert.equal(Date.parse(visitor.control.running_since) - Date.parse(visitor.now), 20000);
  console.log("PASS anotación consecutiva de equipos local y visitante");
  console.log("PASS reanudación anticipada, pausa manual, reloj casi agotado, misericordia y gol de oro");
} finally {
  await Promise.all([db.end(), second.end()]);
}
