import { Client, cfg, owner, act, read, rejects } from "./knockout-fixture.mjs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
assert.match(cfg.database, /^cfp_fases_7_8_astra/);
const db = new Client(cfg);
const q = (sql, args) => db.query(sql, args);
const val = async (sql, args) => (await q(sql, args)).rows[0]?.v;
const admin = async (fn) => {
  await q("reset role");
  const x = await fn();
  await owner(db);
  return x;
};
export async function prepare(db, n, mode = "league") {
  const run = (sql, p) => db.query(sql, p);
  const one = async (sql, p) => (await run(sql, p)).rows[0].v;
  const e = randomUUID(),
    capacity = mode === "repechage" ? 24 : 8;
  const format = mode === "repechage" ? mode : "quarters";
  await run(
    "insert into public.cfp_events(id,name,competition_setup,starts_at,capacity,format,status,registration_status,roster_locked) values($1,$2,$3,now(),$4,$5,'published','closed',true)",
    [
      e,
      "Copa de práctica · " + n + "v" + n,
      {
        version: 1,
        starters: n,
        substitutes: 1,
        min_start: n - 1,
        roster_max: n + 1,
        duration: 5,
        interval_minutes: 15,
        mercy: true,
        mercy_margin: 4,
        extra_time: true,
        golden_goal: true,
        timezone: "America/Costa_Rica",
        first_match_at: "2040-01-01T01:00:00.000Z",
        league_mode: "reduced",
        rivals: mode === "repechage" ? 8 : 4,
        planned: {
          last_chance: false,
          own_goals: null,
          friendly_fire: null,
          goalkeeper_damage: null,
          items: null,
        },
      },
      capacity,
      format,
    ],
  );
  const teams = Array.from({ length: capacity }, (_, i) => ({
    id: randomUUID(),
    name: "Equipo " + (i + 1),
    crest: String(i + 1).padStart(2, "0"),
    position: i + 1,
    dq: false,
    tie_pending: false,
  }));
  for (const [i, t] of teams.entries()) {
    const members = Array.from({ length: n + 1 }, (_, j) => ({
      roblox:
        (j === 0 && n === 10 ? "NombreExtensoABC" : "Demo") +
        (i + 1) +
        "_" +
        String.fromCharCode(65 + j),
      tiktok: "PRIVATE_" + i + "_" + j,
    }));
    await run(
      "insert into cfp_private.applications(id,event_id,request_key,payload,state) values($1,$2,gen_random_uuid(),$3,'approved')",
      [t.id, e, { name: t.name, crest: t.crest, members, captain: "0" }],
    );
  }
  if (mode !== "league")
    await run(
      "insert into cfp_private.leagues(event_id,state,teams,format,rounds,qualified,final_table) values($1,'closed',$2,$3,$4,$5,$2)",
      [
        e,
        JSON.stringify(teams),
        format,
        mode === "repechage" ? 8 : 4,
        capacity,
      ],
    );
  await run("select cfp_private.j00_enable($1,true)", [e]);
  await run("insert into cfp_private.goal_pause_events(event_id) values($1)", [
    e,
  ]);
  await owner(db);
  let games;
  if (mode === "league") {
    await run("select cfp_league_preview($1)", [e]);
    let rev = await one(
      "select (cfp_league_read($1,true)->>'revision')::int v",
      [e],
    );
    await run("select cfp_league_action($1,'confirm',$2,$3)", [
      e,
      { reason: "Prueba local" },
      rev,
    ]);
    games = (await one("select cfp_league_read($1,true) v", [e])).matches;
  } else {
    await run("select cfp_knockout_preview($1)", [e]);
    await act(db, e, "confirm");
    games = (await read(db, e)).matches;
  }
  return { e, games };
}
export const picks = (r) =>
  Object.fromEntries(
    ["home", "away"].map((s) => [
      s,
      {
        id: r[s].id,
        revision: r[s].revision,
        on: r[s].members.slice(0, r.rules.starters).map((p) => p.id),
        covered: [],
        keeper: null,
      },
    ]),
  );
async function test(n, mode) {
  await q("begin");
  try {
    const { e, games } = await prepare(db, n, mode);
    const mid = games[0].id;
    const snapshot = (m = mid, priv = true) =>
      val("select cfp_match_panel_snapshot($1,$2,$3) -> 'lineups' v", [
        e,
        m,
        priv,
      ]);
    const card = async () => (await snapshot()).j00;
    const saved = () =>
      admin(() =>
        val(
          "select md5(jsonb_agg(a order by id)::text) v from cfp_private.applications a where event_id=$1",
          [e],
        ),
      );
    const previous = await saved();
    const roster = (await card()).roster;
    const command = (p, rev = 0, key = randomUUID()) =>
      val("select cfp_j00_command($1,$2,$3,$4,$5) v", [e, mid, rev, key, p]);
    const clock = (op, rev, key = randomUUID()) =>
      val("select cfp_control_match($1,$2,$3,$4,$5,'home') v", [
        e,
        mid,
        op,
        rev,
        key,
      ]);
    const get = (key) =>
      val("select cfp_j00_receipt($1,$2,$3) v", [e, mid, key]);
    const at = (id, ms = 0, seq = 100) =>
      val("select cfp_j00_at($1,$2,$3,$4,$5) v", [e, mid, id, ms, seq]);
    const start = {
      op: "start",
      room: true,
      source: roster.source,
      ...picks(roster),
    };
    const h = start.home,
      a = start.away,
      bench = roster.home.members[n].id;
    const replaced = h.on.pop();
    h.on.push(bench);
    h.covered = [replaced];
    h.keeper = h.on[1];
    const late = a.on[n - 1];
    if (n === 3) a.on.pop();
    await rejects(db, () => clock("start", 0), /alineación/);
    await rejects(
      db,
      () => command({ ...start, away: { ...a, on: [] } }),
      /plazas/,
    );
    await rejects(
      db,
      () => command({ ...start, home: { ...h, on: [...h.on, bench] } }),
      /plazas/,
    );
    await rejects(
      db,
      () => command({ ...start, home: { ...h, revision: -1 } }),
      /plantilla/,
    );
    await rejects(
      db,
      () => command({ ...start, home: { ...h, keeper: replaced } }),
      /portero/,
    );
    assert.equal((await card()).rev, 0);
    const id = randomUUID(),
      result = await command(start, 0, id);
    assert.equal(
      Date.parse(result.control.kickoff_at) - Date.parse(result.now),
      10000,
    );
    assert.deepEqual(result, await get(id));
    assert.deepEqual(await command(start, 0, id), result);
    await rejects(
      db,
      () => command({ ...start, room: false }, 0, id),
      /referencia/,
    );
    await rejects(db, () => command(start), /cambió/);
    assert.equal((await at(id)).status, "unknown");
    assert.ok(!(await snapshot(mid, false)).starters);
    await admin(async () => {
      await q("select set_config('cfp.j00_start',$1,true)", [mid]);
      await q(
        "update cfp_private.live_control set running_since=now()-interval '1 second',kickoff_at=now()-interval '1 second' where event_id=$1 and match_id=$2",
        [e, mid],
      );
      await q(
        "update cfp_private.j00_attempts set kickoff=now()-interval '1 second' where id=$1",
        [id],
      );
      await q("select set_config('cfp.j00_start','',true)");
    });
    const state = (await card()).state;
    assert.deepEqual(state.home.on, h.on);
    assert.equal(state.home.keeper, h.keeper);
    assert.ok(!state.home.played.includes(replaced));
    const pub = await snapshot(mid, false);
    assert.equal(pub.starters.home.length, n);
    assert.doesNotMatch(
      JSON.stringify(pub),
      /PRIVATE_|attempt|scope|j00|revision|tiktok/i,
    );
    const movement = async (
      op,
      player,
      side = "home",
      v = 1,
      key = randomUUID(),
    ) =>
      command(
        { op, player, side, rev: (await card()).rev, attempt: id },
        v,
        key,
      );
    await rejects(db, () => movement("late", replaced), /permitido/);
    await rejects(
      db,
      () => movement("late", roster.away.members[n].id, "away"),
      /permitido/,
    );
    await rejects(db, () => movement("tactical", bench), /permitido/);
    if (n === 3) {
      let ref = randomUUID();
      const moved = await movement("late", late, "away", 1, ref);
      assert.deepEqual(await get(ref), moved);
    }
    await movement("keeper", bench);
    const stop = await clock("pause", 1);
    await movement("disconnect", bench, "home", 2);
    assert.equal((await card()).state.home.keeper, null);
    await movement("return", bench, "home", 2);
    const current = await card(),
      last = current.points.at(-1);
    assert.equal(last.ms, current.points.at(-2).ms);
    assert.equal(stop.control.elapsed_ms, last.ms);
    assert.equal(current.state.home.played.length, n);
    assert.ok(
      (
        await at(id, last.ms, current.points.length - 2)
      ).state.home.out.includes(bench),
    );
    assert.ok((await at(id, last.ms)).state.home.on.includes(bench));
    await clock("resume", 2);
    let v = 3;
    for (let g = 1; g <= 4; g++) {
      const ref = randomUUID(),
        score = await clock("add", v++, ref);
      assert.deepEqual(await get(ref), score);
      assert.deepEqual(await clock("add", v - 1, ref), score);
      assert.equal(score.control.hg, g);
      if (g < 4) {
        assert.equal(
          Date.parse(score.control.running_since) - Date.parse(score.now),
          20000,
        );
        await clock("resume", v++);
      }
    }
    const closed = await card();
    assert.equal(closed.outcome, "finished");
    assert.ok(closed.end >= last.ms);
    await command(
      {
        op: "correct",
        rev: closed.rev,
        attempt: id,
        seq: 0,
        reason: "Rectificar portero inicial",
        replacement: { ...start, home: { ...h, keeper: null } },
      },
      v,
    );
    assert.equal((await card()).initial.home.keeper, null);
    assert.equal(await saved(), previous);
    const other = games.find(
      (x) => x.id !== mid && [x.home, x.away].includes(games[0].home),
    );
    if (mode === "league") {
      const r = (await snapshot(other.id)).j00.roster;
      assert.ok(
        Object.values(picks(r)).some(
          (t) => t.on.includes(replaced) && !t.on.includes(bench),
        ),
      );
    }
    await admin(() => q("select cfp_private.j00_enable($1,false)", [e]));
    assert.equal((await card()).outcome, "finished");
    await q(
      "select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true)",
    );
    await rejects(db, () => get(id), /Acceso/);
    await rejects(db, () => command(start), /Acceso/);
    await rejects(
      db,
      () => q("select * from cfp_private.j00_attempts"),
      /permission|permiso/i,
    );
    console.log(
      "PASS",
      mode,
      n,
      "inicio, recibos, tiempo, tramos, portería, cierre, privacidad y compatibilidad",
    );
  } finally {
    await q("rollback");
  }
}
async function incidents() {
  await q("begin");
  try {
    const { e, games } = await prepare(db, 3);
    const mid = games[0].id;
    const roster = async () =>
      val(
        "select cfp_match_panel_snapshot($1,$2,true)#>'{lineups,j00,roster}' v",
        [e, mid],
      );
    const cmd = (p, v = 0, k = randomUUID()) =>
      val("select cfp_j00_command($1,$2,$3,$4,$5) v", [e, mid, v, k, p]);
    const open = (r) => ({
      op: "start",
      room: true,
      source: r.source,
      ...picks(r),
    });
    const old = await roster(),
      team = old.home.id,
      original = old.home.members[0];
    await admin(() =>
      q(
        "update cfp_private.applications set payload=jsonb_set(payload,'{members,0,roblox}',to_jsonb('OtroDePrueba'::text)) where id=$1",
        [team],
      ),
    );
    const current = await roster();
    assert.notEqual(current.home.members[0].id, original.id);
    assert.equal(current.home.members[1].id, old.home.members[1].id);
    await rejects(db, () => cmd(open(old)), /plantilla|habilitado/);
    const first = randomUUID();
    await cmd(open(current), 0, first);
    const cancel = { op: "cancel", attempt: first, rev: 1 };
    const k = randomUUID();
    assert.deepEqual(await cmd(cancel, 1, k), await cmd(cancel, 1, k));
    assert.equal(
      (await val("select cfp_j00_at($1,$2,$3,0) v", [e, mid, first])).status,
      "unknown",
    );
    const second = randomUUID();
    const res = await cmd(open(await roster()), 0, second);
    assert.equal(res.control.revision, 3);
    const action = async (kind, id = mid) =>
      val(
        "select cfp_league_action($1,'match',$2,(cfp_league_read($1,true)->>'revision')::int) v",
        [e, { id, kind, reason: "Incidencia de ensayo" }],
      );
    await action("replay");
    const third = randomUUID();
    await cmd(open(await roster()), 0, third);
    assert.equal(
      await admin(() =>
        val(
          "select count(*)::int v from cfp_private.j00_attempts where event_id=$1 and match_id=$2",
          [e, mid],
        ),
      ),
      3,
    );
    await action("absence_home", games[1].id);
    assert.equal(
      await admin(() =>
        val(
          "select count(*)::int v from cfp_private.j00_attempts where event_id=$1 and match_id=$2",
          [e, games[1].id],
        ),
      ),
      0,
    );
    console.log(
      "PASS nueva identidad, revisión caducada, cancelación idempotente, repetición y ausencia sin presencias",
    );
  } finally {
    await q("rollback");
  }
}

if (process.argv[1]?.endsWith("verify-j00.mjs")) {
  await db.connect();
  await incidents();
  try {
    for (const n of [3, 4, 5, 6, 10]) await test(n, "league");
    for (const mode of ["quarters", "repechage"]) await test(4, mode);
  } finally {
    await db.end();
  }
}
