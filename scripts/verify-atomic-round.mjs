import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client, cfg, owner, rejects } from "./knockout-fixture.mjs";

assert.match(cfg.database, /^cfp_fases_(1_2|3_4|5_6|7_8)_/);
const db = new Client(cfg);
await db.connect();

const defaults = {
  version: 1, starters: 3, substitutes: 1, min_start: 2, roster_max: 4,
  duration: 5, mercy: true, mercy_margin: 4, extra_time: true, golden_goal: true,
  planned: { last_chance: null, friendly_fire: null, own_goals: null, goalkeeper_damage: null, items: null },
  league_mode: "reduced", rivals: null, first_match_at: null, interval_minutes: 15, timezone: "America/Costa_Rica",
};
const scalar = async (c, sql, args = []) => (await c.query(sql, args)).rows[0]?.v;
const read = (e) => scalar(db, "select public.cfp_league_read($1,true) v", [e]);
const schedule = (c, e, round, rows, revision, key, reason = "Horario comprobado") =>
  scalar(c, "select public.cfp_save_round_schedule($1,$2,$3,$4,$5,$6) v",
    [e, round, JSON.stringify(rows), revision, reason, key]);
const act = async (e, action, p = {}) => {
  const revision = (await read(e)).revision;
  return scalar(db, "select public.cfp_league_action($1,$2,$3,$4) v", [e, action, { reason: "Prueba local", ...p }, revision]);
};
async function create(c, n, setup = null, status = "published", capacity = n) {
  const id = randomUUID();
  await c.query(`insert into public.cfp_events(id,name,starts_at,capacity,format,status,registration_status,roster_locked,competition_setup)
    values($1,'Torneo local aislado','2030-06-21T15:00:00Z',$2,'quarters',$3,'closed',true,$4)`, [id, capacity, status, setup]);
  for (let i = 0; i < n; i++) {
    await c.query(`insert into cfp_private.applications(event_id,request_key,payload,state)
      values($1,gen_random_uuid(),$2,'approved')`, [id, { name: "Club " + i, crest: String(i + 1).padStart(2, "0"), captain: 0, members: [] }]);
  }
  return id;
}
const rowsFor = (doc, round, hour = 18, interval = 15) => doc.matches.filter((m) => m.round === round).map((m, index) =>
  ({ id: m.id, date: new Date(Date.UTC(2030, 5, 22, hour, index * interval)).toISOString() }));
const snapshot = (e) => scalar(db, `select jsonb_build_object(
  'matches', (select jsonb_agg(to_jsonb(m) order by m.id) from cfp_private.league_matches m where event_id=$1),
  'revisions', (select revision from cfp_private.leagues where event_id=$1),
  'history', (select count(*) from cfp_private.league_history where event_id=$1)) v`, [e]);

let concurrentEvent;
try {
  await db.query("begin");
  const e = await create(db, 8, { ...defaults, league_mode: "round_robin", interval_minutes: 20 });
  const second = await create(db, 8);
  const over = await create(db, 8, { ...defaults, rivals: 9 }, "published", 12);
  const odd = await create(db, 9, defaults, "published", 10);
  const advanced = await create(db, 0, {
    ...defaults, starters: 11, roster_max: 50, duration: 12, mercy: false, mercy_margin: null,
    planned: { ...defaults.planned, last_chance: true, own_goals: false },
  }, "draft", 8);
  await owner(db);
  await rejects(db, () => db.query("update public.cfp_events set status='published' where id=$1", [advanced]), /diferencia máxima de 4/);
  assert.equal(await scalar(db, "select (competition_setup->'planned'->>'last_chance')::boolean v from public.cfp_events where id=$1", [advanced]), true);
  await rejects(db, () => create(db, 0, defaults, "draft", 9), /cfp_events_capacity_check/);
  await rejects(db, () => create(db, 0, defaults, "draft", 50), /48 equipos/);
  await rejects(db, () => create(db, 0, { ...defaults, mercy_margin: 0 }, "draft", 8), /diferencia/);
  await rejects(db, () => create(db, 0, { ...defaults, golden_goal: false }, "draft", 8), /gol de oro/);
  const longer = await create(db, 0, { ...defaults, duration: 9 }, "published", 8);
  assert.equal(await scalar(db, "select (competition_setup->>\x27duration\x27)::int v from public.cfp_events where id=$1", [longer]), 9);
  await rejects(db, () => db.query("select public.cfp_league_preview($1)", [over]), /hasta 7 rivales/);
  await rejects(db, () => db.query("select public.cfp_league_preview($1)", [odd]), /número par/);
  for (const id of [e, second]) {
    await db.query("select public.cfp_league_preview($1)", [id]);
    await act(id, "confirm");
  }
  let league = await read(e);
  const legacy = await read(second);
  assert.equal(league.rounds, 7);
  assert.equal(league.matches.length, 28);
  assert.equal(new Set(league.matches.map((m) => [m.home, m.away].sort().join(":"))).size, 28);
  assert.equal(legacy.rounds, 4);
  assert.equal(legacy.matches.length, 16);
  assert.equal(league.schedule_defaults.interval_minutes, 20);
  await db.query("update public.cfp_events set competition_setup=jsonb_set(competition_setup,'{interval_minutes}','25') where id=$1", [e]);
  league = await read(e);
  await rejects(db, () => db.query("update public.cfp_events set competition_setup=jsonb_set(competition_setup,'{league_mode}','\"reduced\"') where id=$1", [e]), /ya comenzó/);
  await db.query("reset role");
  assert.equal(await scalar(db, "select (confirmed_setup->'setup'->>'interval_minutes')::integer v from cfp_private.leagues where event_id=$1", [e]), 20);

  const rows = rowsFor(league, 1, 18, 25);
  const before = await snapshot(e);
  await owner(db);
  await rejects(db, () => schedule(db, e, 1, rows.map((r, i) => i === 2 ? { ...r, date: "2030-02-30T18:00:00Z" } : r), league.revision, randomUUID()), /horario inválido/);
  await rejects(db, () => schedule(db, e, 1, rows.map((r) => ({ ...r, date: rows[0].date })), league.revision, randomUUID()), /sala 1 está ocupada/);
  await rejects(db, () => schedule(db, e, 1, rowsFor(legacy, 1), league.revision, randomUUID()), /cada partido/);
  await db.query("reset role");
  assert.deepEqual(await snapshot(e), before);
  await db.query(`create function pg_temp.fail_round_history() returns trigger language plpgsql as $$
    begin raise exception 'Fallo controlado después de actualizar horarios'; end; $$;
    create trigger fail_round_history before insert on cfp_private.league_history
    for each row when (new.action='round_schedule') execute function pg_temp.fail_round_history();`);
  await owner(db);
  await rejects(db, () => schedule(db, e, 1, rows, league.revision, randomUUID()), /Fallo controlado/);
  await db.query("reset role");
  assert.deepEqual(await snapshot(e), before);
  await db.query("drop trigger fail_round_history on cfp_private.league_history");
  await owner(db);
  const key = randomUUID();
  const saved = await schedule(db, e, 1, rows, league.revision, key);
  assert.equal(saved.saved.length, rows.length);
  assert.equal((await read(e)).revision, league.revision + 1);
  assert.deepEqual(await schedule(db, e, 1, [...rows].reverse(), league.revision, key), { ...saved, replayed: true });
  await rejects(db, () => schedule(db, e, 1, rows, league.revision, key, "Motivo distinto"), /otra revisión/);
  await rejects(db, () => schedule(db, e, 1, rows, league.revision, randomUUID()), /otra pestaña/);
  await db.query("reset role");
  assert.equal((await snapshot(e)).history, before.history + 1);
  assert.equal(await scalar(db, "select count(*)::int v from cfp_private.league_matches where event_id=$1 and scheduled_at is not null", [second]), 0);

  await db.query("set local role anon");
  await rejects(db, () => schedule(db, e, 1, rows, league.revision, randomUUID()), /permission denied/);
  assert.equal(await scalar(db, "select (public.cfp_league_read($1,false) ? 'eligibility') v", [e]), false);
  await db.query("reset role;set local role authenticated");
  await db.query("select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true)");
  await rejects(db, () => schedule(db, e, 1, rows, league.revision, randomUUID()), /Acceso denegado/);
  await db.query("select set_config('request.jwt.claim.sub','',true)");
  await rejects(db, () => db.query("select public.cfp_league_read($1,true)", [e]), /Acceso denegado/);
  await owner(db);
  await act(e, "disqualify", { id: league.teams[0].id });
  const after = await read(e);
  for (const m of after.matches.filter((match) => match.kind === "pending")) {
    await act(e, "match", { id: m.id, kind: "sport", hg: 2, ag: 0 });
  }
  const standings = await read(e);
  for (const key of new Set(standings.table.filter((row) => row.tie_pending).map((row) => row.tie_key))) {
    await act(e, "lot", { key });
  }
  assert.deepEqual((await read(e)).eligibility, { admitted: 8, approved: 8, active: 7, disqualified: 1, eligible: 7, required: 8, missing: 1 });
  await rejects(db, () => act(e, "close"), /Faltan 1 equipos elegibles/);
  assert.equal((await read(e)).state, "active");
  await rejects(db, () => db.query("select public.cfp_knockout_preview($1)", [e]), /Cierra primero la liguilla/);
  await db.query("rollback");
  console.log("PASS persisted proposals, publication guards, legacy format, snapshots, rollback, idempotency, event scope, roles and qualification");

  await db.query("begin");
  concurrentEvent = await create(db, 8, defaults);
  await owner(db);
  await db.query("select public.cfp_league_preview($1)", [concurrentEvent]);
  await act(concurrentEvent, "confirm");
  const current = await read(concurrentEvent);
  await db.query("commit");
  const contender = new Client(cfg);
  await contender.connect();
  try {
    await db.query("begin");
    await owner(db);
    await contender.query("begin");
    await owner(contender);
    await schedule(db, concurrentEvent, 1, rowsFor(current, 1), current.revision, randomUUID());
    const competing = assert.rejects(() =>
      schedule(contender, concurrentEvent, 1, rowsFor(current, 1, 19), current.revision, randomUUID()), /otra pestaña/);
    await db.query("commit");
    await competing;
    await contender.query("rollback");
    const actual = await scalar(db, `select jsonb_agg(to_char(scheduled_at at time zone 'UTC','HH24:MI') order by game_order) v
      from cfp_private.league_matches where event_id=$1 and round=1`, [concurrentEvent]);
    assert.deepEqual(actual, ["18:00", "18:15", "18:30", "18:45"]);
    console.log("PASS concurrent writers: one revision and every row from the winning request");
  } finally {
    await contender.end();
  }
} finally {
  await db.query("rollback");
  if (concurrentEvent) {
    await db.query("delete from cfp_private.league_history where event_id=$1", [concurrentEvent]);
    await db.query("delete from cfp_private.league_matches where event_id=$1", [concurrentEvent]);
    await db.query("delete from cfp_private.leagues where event_id=$1", [concurrentEvent]);
    await db.query("delete from cfp_private.applications where event_id=$1", [concurrentEvent]);
    await db.query("delete from public.cfp_events where id=$1", [concurrentEvent]);
  }
  await db.end();
}
