import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client, cfg, fixture, owner, rejects } from "./knockout-fixture.mjs";

assert.match(cfg.database, /^cfp_fases_7_8_c06_opt01_/);
const db = new Client(cfg);
await db.connect();
const one = async (sql, values = []) => (await db.query(sql, values)).rows[0]?.v;
const standings = (e, token = null) => one("select public.cfp_standings_poll($1,$2) v", [e, token]);
const match = (e, mid, admin = false) => one("select public.cfp_match_panel_snapshot($1,$2,$3) v", [e, mid, admin]);
try {
  await db.query("begin");
  const e = await fixture(db);
  await db.query("delete from cfp_private.leagues where event_id=$1", [e]);
  await owner(db);
  await db.query("select public.cfp_league_preview($1)", [e]);
  await db.query("select public.cfp_league_action($1,'confirm',$2,0)", [e, { reason: "Ensayo aislado del feed" }]);
  await db.query("reset role");
  await db.query("update cfp_private.leagues set ranking_rule=2,ranking_effective_on='2026-12-03' where event_id=$1", [e]);
  const first = await standings(e);
  const mid = first.feed.league.matches[0].id;
  assert.equal(first.feed.league.ranking_rule, 2);
  assert.deepEqual(first.feed.league, await one("select public.cfp_league_read($1,false) v", [e]));
  assert.deepEqual(await standings(e, first.stamp), { stamp: first.stamp, unchanged: true });

  await owner(db);
  await db.query("select public.cfp_control_match($1,$2,'start',0,$3)", [e, mid, randomUUID()]);
  const beforeKickoff = await standings(e, first.stamp);
  assert.equal(beforeKickoff.unchanged, true);
  await db.query("reset role");
  await db.query("update cfp_private.live_control set kickoff_at=clock_timestamp()-interval '15 seconds',running_since=clock_timestamp()-interval '15 seconds' where event_id=$1 and match_id=$2", [e, mid]);
  const inPlay = await standings(e, first.stamp);
  assert.equal(inPlay.feed.league.live_count, 1);
  await owner(db);
  const goal = await one("select public.cfp_control_match($1,$2,'add',1,$3,'away') v", [e, mid, randomUUID()]);
  assert.equal(goal.control.ag, 1);
  const afterGoal = await standings(e, inPlay.stamp);
  assert.equal(afterGoal.feed.league.live_count, 1);
  assert.deepEqual(afterGoal.feed.league, await one("select public.cfp_league_read($1,false) v", [e]));
  assert.deepEqual(afterGoal.feed.league.confirmed_table, first.feed.league.table);
  await one("select public.cfp_control_match($1,$2,'pause',2,$3) v", [e, mid, randomUUID()]);
  assert.equal((await standings(e, afterGoal.stamp)).unchanged, true);
  const ownerLineups = (await match(e, mid, true)).lineups;
  assert.ok(ownerLineups.home.some((player) => player.tiktok));
  assert.deepEqual(ownerLineups.editors, []);

  await db.query("reset role");
  await db.query("select set_config('request.jwt.claim.sub','',true)");
  await db.query("set local role anon");
  const old = await one("select public.cfp_match_detail($1,$2,false) v", [e, mid]);
  const snapshot = await match(e, mid);
  assert.deepEqual(snapshot.lineups, old.lineups);
  assert.deepEqual(snapshot.competition.league.table, old.standings);
  assert.equal(JSON.stringify(snapshot).includes("PRIVATE_"), false);
  await rejects(db, () => match(e, mid, true), /Acceso denegado/);
  await db.query("reset role");
  await db.query("update public.cfp_events set public_visibility='private' where id=$1", [e]);
  await db.query("set local role anon");
  assert.equal(await standings(e, afterGoal.stamp), null);
  assert.equal(await match(e, mid), null);
  const home = await one("select public.cfp_home_panel_poll(null) v");
  assert.notEqual(home.event?.id, e);
  console.log("PASS EV09 v2, 304 al conservar estadísticas, inicio, gol, pausa, visibilidad y plantillas por rol");
} finally {
  await db.query("rollback");
  await db.end();
}
