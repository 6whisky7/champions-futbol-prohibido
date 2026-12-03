import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client, cfg, owner, rejects } from "./knockout-fixture.mjs";

assert.match(cfg.database, /^cfp_match_lineups_/);
const db = new Client(cfg);
const query = (sql, args) => db.query(sql, args);
const value = async (sql, args) => (await query(sql, args)).rows[0]?.v;
const allChecks = { follow: true, group: true, friend: true };
const teamNames = ["Águilas del Oeste", "Bosque Norte", "Costa Ámbar", "Deportivo Horizonte",
  "Estrella del Río", "Faro Azul", "Gran Montaña", "Halcones del Valle", "Imperio Naciente",
  "Jaguares de la Sierra", "Kilómetro Dorado", "Luna Roja"];
const adminId = "11111111-1111-4111-8111-111111111111";
const noChecks = { follow: false, group: false, friend: false };

async function eventFixture(n, label = "Copa Alineaciones · ficticia") {
  const e = await value("insert into public.cfp_events(name,starts_at,capacity,format,status,registration_status,roster_locked) values($1,now()+interval '3 hours',$2,'quarters','published','closed',true) returning id v", [label, n]);
  return e;
}
async function addTeam(e, num, state = "approved", max = 4) {
  const members = Array.from({ length: max }, (_, j) => ({
    roblox: "Ficticio_" + num + "_" + j, tiktok: "privado.alineacion." + num + "." + j,
  }));
  return value(`insert into cfp_private.applications(event_id,request_key,payload,state,expires_at,
    captain_confirmed,requirements_checked,member_checks)
    values($1,gen_random_uuid(),$2,$3,case when $3='pending' then now()+interval '12 hours' end,
      $3='approved',$3='approved',$4) returning id v`, [e,
    { name: teamNames[num - 1], crest: String(num).padStart(2, "0"), captain: "0", members },
    state, JSON.stringify(members.map(() => state === "approved" ? allChecks : noChecks))]);
}
const read = (e) => value("select public.cfp_league_read($1,false) v", [e]);
const detail = (e, mid, admin = false) => value("select public.cfp_match_detail($1,$2,$3) v", [e, mid, admin]);
const application = (id) => value("select to_jsonb(a) v from cfp_private.applications a where id=$1", [id]);
const asAdmin = async (fn) => {
  await query("reset role");
  try { return await fn(); } finally { await owner(db); }
};
function save(e, id, mid, state, members, origins, captain = 0, key = randomUUID()) {
  return query("select public.cfp_save_team_roster($1,$2,$3,$4,$5,$6,$7,$8,'')",
    [e, id, mid, JSON.stringify(members), captain, JSON.stringify(origins), state.review_version, key]);
}
function checks(id, version, values) {
  return value("select public.cfp_save_roster_checks($1,$2,$3) v", [id, version, JSON.stringify(values)]);
}
function review(id, action, expected, reason = "") {
  return query("select public.cfp_review_application_versioned($1,$2,$3,$4)", [id, action, expected, reason]);
}
async function confirmLeague(e) {
  await owner(db);
  await query("select public.cfp_league_preview($1)", [e]);
  await query("select public.cfp_league_action($1,'confirm',$2,0)", [e, { reason: "Fixture aislada" }]);
  return (await read(e)).matches;
}
const clock = (e, id, op, rev, side = null) =>
  value("select public.cfp_control_match($1,$2,$3,$4,$5,$6) v", [e, id, op, rev, randomUUID(), side]);

await db.connect();
try {
  await query("begin");
  const e = await eventFixture(8);
  for (let i = 1; i <= 8; i++) await addTeam(e, i);
  const matches = await confirmLeague(e);
  const first = matches[0];
  const future = matches.find((game) => game.round > first.round && [game.home, game.away].includes(first.home));
  const baseline = await detail(e, future.id);
  const firstBefore = await detail(e, first.id);
  assert.equal(baseline.standings.length, 8);
  assert.equal(firstBefore.lineups.home.filter((m) => m.role === "Suplente").length, 1);
  assert.deepEqual(Object.keys(firstBefore.lineups.home[0]).sort(), ["roblox", "role"]);
  assert.doesNotMatch(JSON.stringify(baseline), /tiktok|privado|review_pending/);
  assert.match((await detail(e, first.id, true)).lineups.home[0].tiktok, /^privado/);

  await asAdmin(() => query("update cfp_private.league_matches set kind='sport',hg=1,ag=0 where id=$1", [first.id]));
  const id = first.home;
  const data = await asAdmin(() => application(id));
  const original = data.payload.members;
  const swapped = [original[0], original[3], original[2], original[1]];
  const ticket = randomUUID();
  await save(e, id, future.id, data, swapped, [0, 3, 2, 1], 0, ticket);
  await save(e, id, future.id, data, swapped, [0, 3, 2, 1], 0, ticket);
  assert.equal(await asAdmin(() => value("select count(*)::int v from cfp_private.application_history where application_id=$1 and action='swap_roles'", [id])), 1);
  await rejects(db, () => save(e, id, future.id, data, original, [0, 1, 2, 3]), /otra ventana/);
  assert.deepEqual((await detail(e, first.id)).lineups.home, firstBefore.lineups.home);
  const futureSide = future.home === id ? "home" : "away";
  assert.deepEqual((await detail(e, future.id)).lineups[futureSide].map((m) => m.roblox), swapped.map((m) => m.roblox));
  assert.equal((await asAdmin(() => application(id))).state, "approved");
  console.log("PASS intercambio, historial de partido, reintento idempotente y versión concurrente");

  const changes = swapped.map((member) => ({ ...member }));
  changes[1].tiktok = "nuevo_tiktok";
  let current = await asAdmin(() => application(id));
  await save(e, id, future.id, current, changes, [0, 1, 2, 3]);
  current = await asAdmin(() => application(id));
  assert.deepEqual(current.member_checks[1], { follow: false, group: false, friend: true });
  assert.equal(current.captain_confirmed, true);
  assert.equal(current.roster_review_pending, true);
  await rejects(db, () => clock(e, future.id, "start", 0), /cuentas pendientes/);
  changes[1].roblox = "RobloxCorregido";
  await save(e, id, null, current, changes, [0, 1, 2, 3]);
  current = await asAdmin(() => application(id));
  assert.deepEqual(current.member_checks[1], noChecks);

  changes[1] = { roblox: "TitularNuevo", tiktok: "titular.nuevo" };
  changes[3] = { roblox: "SuplenteNuevo", tiktok: "suplente.nuevo" };
  await save(e, id, future.id, current, changes, [0, null, 2, null], 2);
  current = await asAdmin(() => application(id));
  assert.deepEqual(current.member_checks[3], noChecks);
  assert.equal(current.captain_confirmed, false);
  assert.equal(current.payload.captain, "2");
  const duplicate = [changes[0], changes[0], changes[2], changes[3]];
  await rejects(db, () => save(e, id, future.id, current, duplicate, [0, 1, 2, 3], 2), /repetido/);
  const opponent = await asAdmin(() => application(future.home === id ? future.away : future.home));
  const conflict = [changes[0], { ...changes[1], tiktok: opponent.payload.members[0].tiktok }, changes[2], changes[3]];
  await rejects(db, () => save(e, id, future.id, current, conflict, [0, 1, 2, 3], 2), /reserva activa/);
  await rejects(db, () => save(e, id, future.id, current, [...changes, ...Array.from({ length: 4 }, (_, i) => ({ roblox: "JugadorExtra" + i, tiktok: "extra.fixture" + i }))],
    [0, 1, 2, 3, null, null, null, null], 2), /no coincide/);
  await rejects(db, () => review(id, "reject", current.review_version, "Motivo aislado"), /no disponible/);
  await review(id, "confirm", current.review_version);
  current = await asAdmin(() => application(id));
  const reviewReceipt = await checks(id, current.review_version, changes.map(() => allChecks));
  assert.equal(reviewReceipt.review_version, current.review_version + 1);
  assert.deepEqual(reviewReceipt, await checks(id, current.review_version, changes.map(() => allChecks)));
  current = await asAdmin(() => application(id));
  assert.equal(current.roster_review_pending, false);
  const extended = [...changes, ...Array.from({ length: 3 }, (_, i) => ({
    roblox: "RelevoResp_" + i, tiktok: "relevo.resp." + i,
  }))];
  const extendedOrigins = [0, 1, 2, 3, null, null, null];
  const rosterSave = (members, origins, captain, verified, version = current.review_version, key = randomUUID()) =>
    value("select public.cfp_save_team_roster($1,$2,$3,$4,$5,$6,$7,$8,'',$9) v",
      [e, id, future.id, JSON.stringify(members), captain, JSON.stringify(origins), version, key, verified]);
  await asAdmin(() => rejects(db, () => value(
    "select cfp_private.validate_application($1,$2,$3,true) v",
    [e, { ...current.payload, members: extended }, id]), /no coincide/));
  const key = randomUUID();
  assert.deepEqual(await rosterSave(extended, extendedOrigins, 2, true, current.review_version, key), { review_pending: false });
  assert.deepEqual(await rosterSave(extended, extendedOrigins, 2, true, current.review_version, key), { review_pending: false });
  await rejects(db, () => rosterSave(extended, extendedOrigins, 2, false, current.review_version, key), /otra edición/);
  await rejects(db, () => rosterSave(extended, extendedOrigins, 2, true), /otra ventana/);
  current = await asAdmin(() => application(id));
  assert.equal(current.payload.members.length, 7);
  assert.ok(current.member_checks.every((record) => record.friend && record.follow && record.group));
  assert.equal(current.roster_review_pending, false);
  const audit = await asAdmin(() => value("select to_jsonb(h) v from cfp_private.application_history h where application_id=$1 order by id desc limit 1", [id]));
  assert.equal(audit.actor, adminId);
  assert.match(audit.reason, /El propietario verificó la amistad/);
  assert.equal(audit.before_payload.members.length, 4);
  assert.equal(audit.after_payload.members.length, 7);

  // A punctuation-only change is a different account, even when team-name normalization is equal.
  const allOrigins = [0, 1, 2, 3, 4, 5, 6];
  const differentRoblox = extended.map((m, i) => i === 4 ? { ...m, roblox: m.roblox.replace("_", "") } : m);
  assert.deepEqual(await rosterSave(differentRoblox, allOrigins, 2, false), { review_pending: true });
  current = await asAdmin(() => application(id));
  assert.deepEqual(current.member_checks[4], { ...allChecks, friend: false });
  const differentTikTok = differentRoblox.map((m, i) => i === 5 ? { ...m, tiktok: m.tiktok.replace(".", "") } : m);
  assert.deepEqual(await rosterSave(differentTikTok, allOrigins, 0, true), { review_pending: true });
  current = await asAdmin(() => application(id));
  assert.equal(current.captain_confirmed, true);
  assert.deepEqual(current.member_checks[4], { ...allChecks, friend: false });
  assert.deepEqual(current.member_checks[5], allChecks);
  await rejects(db, () => clock(e, future.id, "start", 0), /cuentas pendientes/);
  const repaired = differentTikTok.filter((_, i) => i !== 4);
  assert.deepEqual(await rosterSave(repaired, allOrigins.filter((i) => i !== 4), 0, false), { review_pending: false });
  current = await asAdmin(() => application(id));
  const publicTeams = await value("select public.cfp_public_teams($1) v", [e]);
  const publicRoster = publicTeams.find((team) => team.id === id).members;
  assert.equal(publicRoster.filter((member) => member.role === "Suplente").length, 3);
  assert.ok(publicRoster.every((member) => !("tiktok" in member)));
  const historical = (await detail(e, first.id)).lineups;
  assert.deepEqual(historical.home, firstBefore.lineups.home);
  assert.deepEqual(historical.away, firstBefore.lineups.away);
  assert.equal(historical.recorded, true);
  console.log("PASS cuatro suplentes, capacidad pública intacta, confirmación atómica, desaprobación por cuenta, protección y privacidad");

  const started = await clock(e, future.id, "start", 0);
  assert.equal(Date.parse(started.control.kickoff_at) - Date.parse(started.now), 10000);
  await rejects(db, () => save(e, id, future.id, current, changes, [0, 1, 2, 3], 2), /partido iniciado/);
  await asAdmin(() => query("update cfp_private.live_control set kickoff_at=clock_timestamp()-interval '1 second',running_since=clock_timestamp()-interval '1 second' where event_id=$1 and match_id=$2", [e, future.id]));
  const homeGoal = await clock(e, future.id, "add", 1, "home");
  assert.equal(homeGoal.control.hg, 1);
  assert.deepEqual((await detail(e, future.id)).standings, (await read(e)).table);
  const awayGoal = await clock(e, future.id, "add", 2, "away");
  assert.equal(awayGoal.control.ag, 1);
  const correction = await clock(e, future.id, "subtract", 3, "away");
  assert.equal(correction.control.ag, 0);
  const after = await detail(e, future.id);
  assert.equal(after.lineups.recorded, true);
  assert.equal(after.live.matches.length, 1);
  assert.deepEqual(after.standings, (await read(e)).table);
  assert.equal(after.lineups[futureSide][3].roblox, "SuplenteNuevo");
  assert.deepEqual((await detail(e, first.id)).lineups.home, firstBefore.lineups.home);
  assert.notEqual(await asAdmin(() => value("select count(*)::int v from cfp_private.application_history where application_id=$1 and actor=$2 and before_payload is not null and after_payload is not null", [id, adminId])), 0);
  console.log("PASS sustituciones, validaciones, verificaciones por plataforma, inicio y tabla única");

  const e2 = await asAdmin(async () => {
    const event = await eventFixture(12, "Solicitudes y tabla · ficticia");
    for (let i = 1; i <= 10; i++) await addTeam(event, i);
    return event;
  });
  const pending = await asAdmin(() => addTeam(e2, 11, "pending", 3));
  const rejected = await asAdmin(() => addTeam(e2, 12, "pending", 3));
  let app = await asAdmin(() => application(pending));
  await review(pending, "confirm", app.review_version);
  app = await asAdmin(() => application(pending));
  const partial = [allChecks, allChecks, { ...allChecks, group: false }];
  await checks(pending, app.review_version, partial);
  app = await asAdmin(() => application(pending));
  await rejects(db, () => review(pending, "approve", app.review_version), /Acción no disponible/);
  await checks(pending, app.review_version, [allChecks, allChecks, allChecks]);
  app = await asAdmin(() => application(pending));
  await review(pending, "approve", app.review_version);
  const rejectedApp = await asAdmin(() => application(rejected));
  await rejects(db, () => review(rejected, "reject", rejectedApp.review_version), /motivo/);
  await review(rejected, "reject", rejectedApp.review_version, "Solicitud ficticia declinada");
  assert.equal((await asAdmin(() => application(rejected))).state, "rejected");
  // Insert a separate test roster for an already approved twelve-team calendar.
  const twelveId = await asAdmin(async () => {
    const event = await eventFixture(12, "Doce clubes · ficticia");
    for (let i = 1; i <= 12; i++) await addTeam(event, i);
    return event;
  });
  const twelveMatches = await confirmLeague(twelveId);
  const largeFeed = await detail(twelveId, twelveMatches[0].id);
  assert.equal(largeFeed.standings.length, 12);
  assert.deepEqual(largeFeed.standings, (await read(twelveId)).table);
  console.log("PASS aprobación, rechazo, La Chapizza obligatoria y clasificación de doce equipos");

  await query("set local role anon; select set_config('request.jwt.claim.sub','',true)");
  assert.deepEqual(Object.keys((await detail(e, future.id)).lineups.home[0]).sort(), ["roblox", "role"]);
  await rejects(db, () => detail(e, future.id, true), /Acceso denegado/);
  await rejects(db, () => query("select * from cfp_private.match_lineups"), /permission denied/);
  await rejects(db, () => checks(pending, 3, [allChecks, allChecks, allChecks]), /permission denied/);
  await query("set local role authenticated; select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true)");
  await rejects(db, () => detail(e, future.id, true), /Acceso denegado/);
  await rejects(db, () => save(e, id, future.id, current, changes, [0, 1, 2, 3], 2), /Acceso denegado/);
  console.log("PASS RLS, privado por RPC y proyección pública sin datos de TikTok");
} finally {
  await query("rollback");
  await db.end();
}
