import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client, cfg, fixture, owner, rejects } from "./knockout-fixture.mjs";
import { countdownTone, countdownDigits } from "../src/lib/spotlight.ts";

assert.match(cfg.database, /^cfp_fases_7_8_/);
assert.equal(countdownTone(24 * 3600000 + 1), "later");
assert.equal(countdownTone(24 * 3600000), "today");
assert.equal(countdownTone(6 * 3600000), "today");
assert.equal(countdownTone(6 * 3600000 - 1), "soon");
assert.equal(countdownTone(0), "waiting");
assert.equal(countdownDigits(27 * 3600000 + 61000), "27:01:01");
const c = new Client(cfg);
await c.connect();
const query = (sql, params) => c.query(sql, params);
const value = async (sql, params) => (await query(sql, params)).rows[0]?.v;
const event = (e) => value("select public.cfp_public_event($1) v", [e]);
const last = (e) => value("select updated_at::text v from public.cfp_events where id=$1", [e]);
const manage = (e, action, expected, key = randomUUID(), start = null) => value(
  "select public.cfp_manage_event($1,$2,$3,$4,$5,$6) v", [e, action, "Ensayo aislado de gestión", expected, key, start],
);
const reviews = (e) => value("select public.cfp_round_reviews($1) v", [e]);
const league = (e) => value("select public.cfp_league_read($1,true) v", [e]);
const close = (e, round, signature) => value("select public.cfp_close_round($1,$2,$3,'Acta revisada') v", [e, round, signature]);
const home = () => value("select public.cfp_home_spotlight() v");
const act = async (e, action, payload) => value(
  "select public.cfp_league_action($1,$2,$3,$4) v", [e, action, { reason: "Resultado ficticio", ...payload }, (await league(e)).revision],
);
const make = async (n, kind = "active") => {
  const e = await fixture(c, "quarters", n);
  if (kind === "active") await query("delete from cfp_private.leagues where event_id=$1", [e]);
  await query("update public.cfp_events set starts_at=now()+interval '10 days', ends_at=now()+interval '20 days' where id=$1", [e]);
  return e;
};

try {
  await query("begin");
  // Avoid influencing or reading other cases saved by the local demonstration.
  await query("update public.cfp_events set management_bucket='archived' where status='published'");
  const managed = await make(8,"historic"), active = await make(12);
  const near = await make(8,"historic");
  await query("update public.cfp_events set starts_at=now(), ends_at=now()+interval '2 days' where id=$1", [near]);
  const before = await query("select id,kind,hg,ag,scheduled_at from cfp_private.league_matches where event_id=$1", [managed]);
  await owner(c);
  const initial = await last(managed);
  let previous = initial;
  const idempotent = randomUUID();
  await rejects(c, () => query("update public.cfp_events set public_visibility='private' where id=$1", [managed]), /gestión/);
  await rejects(c, async () => manage(near,"trash",await last(near)), /bloquea/);
  const unlisted = await manage(managed,"unlist",initial,idempotent);
  assert.deepEqual(await manage(managed,"unlist",initial,idempotent),unlisted);
  await rejects(c, () => manage(managed,"archive",initial,idempotent), /otra acción/);
  await rejects(c, () => manage(managed,"archive",initial), /otra pestaña/);
  assert.equal((await event(managed)).public_visibility,"unlisted");
  await query("reset role; set local role anon");
  assert.equal((await query("select id from public.cfp_events where id=$1",[managed])).rowCount,0);
  assert.ok((await event(managed)).id);
  await rejects(c, () => manage(managed,"trash",initial), /permission denied/);
  await rejects(c, () => reviews(active), /permission denied/);
  await owner(c);
  await manage(managed,"privatize",await last(managed));
  for (const rpc of ["cfp_public_event","cfp_live_public","cfp_match_feed","cfp_league_read","cfp_knockout_read"]) {
    assert.equal(await value("select public."+rpc+"($1) v",[managed]),null);
  }
  assert.deepEqual(await value("select public.cfp_public_teams($1) v",[managed]),[]);
  assert.deepEqual(await value("select public.cfp_public_evidence($1) v",[managed]),[]);
  await manage(managed,"list",await last(managed));
  await manage(managed,"archive",await last(managed));
  assert.equal((await event(managed)).management_bucket,"archived");
  await manage(managed,"trash",await last(managed));
  assert.equal(await event(managed),null);
  await manage(managed,"restore",await last(managed));
  assert.equal((await event(managed)).management_bucket,"archived");
  await manage(managed,"restore",await last(managed));
  assert.equal((await event(managed)).management_bucket,"current");
  previous = await last(managed);
  const future = new Date(Date.now()+86400000*30).toISOString(), copy = randomUUID();
  const duplicate = await manage(managed,"duplicate",previous,copy,future);
  assert.deepEqual(await manage(managed,"duplicate",previous,copy,future),duplicate);
  assert.notEqual(duplicate.id,managed);
  assert.equal(await event(duplicate.id),null);
  assert.equal(await last(managed),previous);
  await query("reset role");
  const draft = (await query("select * from public.cfp_events where id=$1",[duplicate.id])).rows[0];
  assert.equal(draft.status,"draft"); assert.equal(draft.registration_status,"closed"); assert.equal(draft.roster_locked,false);
  assert.equal((await query("select id from cfp_private.applications where event_id=$1",[duplicate.id])).rowCount,0);
  assert.equal((await query("select event_id from cfp_private.leagues where event_id=$1",[duplicate.id])).rowCount,0);
  assert.deepEqual((await query("select id,kind,hg,ag,scheduled_at from cfp_private.league_matches where event_id=$1",[managed])).rows,before.rows);
  await query("update public.cfp_events set management_bucket='archived' where id in ($1,$2)",[managed,near]);
  await owner(c);
  console.log("PASS visibilidad en RLS y RPC, permisos, protección de torneo, papelera reversible y copia independiente");

  assert.equal((await home()).kind,"event");
  await value("select public.cfp_league_preview($1) v", [active]);
  await act(active,"confirm",{});
  const games=(await league(active)).matches;
  const first=games.filter((match)=>match.round===1);
  assert.equal(first.length,6);
  const check=(await reviews(active))[0];
  await rejects(c,()=>close(active,1,check.signature),/Resuelve todos/);
  await rejects(c,async()=>manage(active,"privatize",await last(active)),/bloquea/);
  await query("reset role");
  for (const [i,m] of games.entries()) await query("update cfp_private.league_matches set scheduled_at=now()+($1::int*interval '15 minute') where id=$2",[i+1,m.id]);
  await owner(c);
  assert.equal((await home()).kind,"next");
  await value("select public.cfp_control_match($1,$2,'start',0,gen_random_uuid()) v",[active,first[0].id]);
  assert.equal((await home()).kind,"live");
  await query("reset role");
  await query("update cfp_private.live_control set kickoff_at=now()-interval '6 minutes', running_since=now()-interval '6 minutes', hg=1 where event_id=$1 and match_id=$2",[active,first[0].id]);
  await owner(c);
  await value("select public.cfp_control_match($1,$2,'finish',1,gen_random_uuid()) v",[active,first[0].id]);
  assert.equal((await home()).kind,"final");
  for (const m of first.slice(1)) await act(active,"match",{id:m.id,kind:"sport",hg:2,ag:0,scheduled_at:m.scheduled_at});
  const summary=await home();
  assert.equal(summary.kind,"summary"); assert.equal(summary.results.length,6); assert.equal(summary.round,1);
  const localNoon = new Intl.DateTimeFormat("en-GB",{timeZone:"America/Costa_Rica",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
  assert.equal(localNoon.format(new Date(summary.until)),"12:00");
  await rejects(c,()=>close(active,1,check.signature),/cambiaron/);
  const latest=(await reviews(active))[0].signature;
  const closed=await close(active,1,latest);
  assert.deepEqual(await close(active,1,latest),closed);
  assert.equal((await reviews(active))[0].history_count,1);
  await act(active,"match",{id:first[1].id,kind:"null"});
  const changed=(await reviews(active))[0];
  assert.equal(changed.closed_at,null); assert.equal(changed.history_count,1);
  await close(active,1,changed.signature);
  assert.equal((await reviews(active))[0].history_count,2);
  await query("reset role");
  await query("update cfp_private.match_public_finishes set finished_at=now()-interval '3 days' where event_id=$1",[active]);
  assert.equal((await home()).kind,"next");
  console.log("PASS 12 equipos, 6 resultados por jornada, cierre idempotente, corrección y prioridad hasta mediodía");
} finally {
  await query("rollback");
  await c.end();
}
