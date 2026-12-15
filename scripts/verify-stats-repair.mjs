import crypto from "node:crypto";
import assert from "node:assert/strict";
import { prepare, picks } from "./verify-j00.mjs";
import { Client, cfg, owner, rejects } from "./knockout-fixture.mjs";
assert.match(cfg.database, /^cfp_fases_7_8_astra2[134]/);
const c = new Client(cfg);
await c.connect();
const q = (s, p) => c.query(s, p);
const one = async (s, p) => (await q(s, p)).rows[0].v;
async function run(mode) {
  await q("begin");
  try {
    const { e, games } = await prepare(c, 3),
      mid = games[0].id;
    const admin = async (s, args) => {
      await q("reset role");
      const r = await q(s, args);
      await owner(c);
      return r.rows[0];
    };
    await admin("select cfp_private.individual_enable($1,true)", [e]);
    const panel = () =>
      one("select cfp_match_panel_snapshot($1,$2,true)#>'{lineups,j00}' v", [
        e,
        mid,
      ]);
    const stats = async () => (await panel()).stats;
    const pub = () =>
      one("select cfp_match_panel_snapshot($1,$2,false)#>'{lineups,goals}' v", [
        e,
        mid,
      ]);
    const r = (await panel()).roster,
      p = picks(r),
      attempt = crypto.randomUUID(),
      late = p.home.on.pop();
    let v = 0;
    const projection = () => one("select cfp_individual($1,null) v", [e]);
    const lateLine = async () =>
      (await projection()).players.find(
        (player) =>
          player.name === r.home.members.find((p) => p.id === late).roblox,
      );
    const move = (x, key = crypto.randomUUID()) =>
      one("select cfp_j00_command($1,$2,$3,$4,$5) v", [e, mid, v, key, x]);
    await move({ op: "start", room: true, source: r.source, ...p }, attempt);
    v = 1;
    await admin("select set_config('cfp.j00_start',$1,true)", [mid]);
    await admin(
      "update cfp_private.live_control set running_since=now()-interval '5 seconds',kickoff_at=now()-interval '220 seconds' where event_id=$1 and match_id=$2",
      [e, mid],
    );
    await admin(
      "update cfp_private.j00_attempts set kickoff=now()-interval '220 seconds' where id=$1",
      [attempt],
    );
    const clock = async (op, side = null) => {
      const res = await one(
        "select cfp_control_match($1,$2,$3,$4,gen_random_uuid(),$5) v",
        [e, mid, op, v, side],
      );
      assert.ok(res.control, res.error);
      v = res.control.revision;
      return res.control;
    };
    const draft = async (x) => {
      const b = await stats();
      return {
        ...x,
        attempt,
        rev: b.rev,
        presence: b.presence,
        official: b.official,
      };
    };
    const send = (x, key = crypto.randomUUID()) =>
      one("select cfp_stats_command($1,$2,$3,$4,$5) v", [e, mid, v, key, x]);
    const command = async (x) => send(await draft(x));
    const score = (hg, ag, kind = "sport") =>
      q(
        "select cfp_league_action($1,'match',$2,(cfp_league_read($1,true)->>'revision')::int)",
        [e, { id: mid, kind, hg, ag, reason: "Ensayo de revisión" }],
      );
    const add = async (ms) => {
      await admin(
        "update cfp_private.live_control set elapsed_ms=$2,running_since=clock_timestamp() where match_id=$1",
        [mid, ms],
      );
      await clock("add", "home");
    };
    const arrival = async () =>
      move({
        op: "late",
        attempt,
        player: late,
        side: "home",
        rev: (await panel()).rev,
      });
    if (mode === "awaiting" || mode === "playing") {
      await add(12000);
      await clock("resume");
      if (mode === "awaiting")
        await admin(
          "update cfp_private.live_control set elapsed_ms=duration_ms,running_since=clock_timestamp() where match_id=$1",
          [mid],
        );
      await arrival();
      const point = (await panel()).points.at(-1);
      if (mode === "playing")
        await admin(
          "update cfp_private.live_control set elapsed_ms=duration_ms,running_since=clock_timestamp() where match_id=$1",
          [mid],
        );
      await clock("finish");
      const fin = await panel();
      await command({ op: "mvp", player: late });
      assert.equal((await lateLine()).pj, 1);
      assert.equal((await lateLine()).m, 1);
      assert.equal(fin.state.home.played.filter((id) => id === late).length, 1);
      assert.equal((await stats()).mvp, late);
      assert.equal(point.ms === 300000, mode === "awaiting");
      const totals = Object.fromEntries(
        [...fin.state.home.played, ...fin.state.away.played].map((id) => [
          id,
          { assists: null, saves: id === late ? 0 : null },
        ]),
      );
      await command({ op: "tab", totals });
      assert.equal((await stats()).totals[late].saves, 0);
      console.log(
        mode,
        "llegada",
        point.ms,
        "fin",
        fin.end,
        "jugó",
        fin.state.home.played.includes(late),
        "MVP",
        (await stats()).mvp === late,
      );
      return;
    }
    if (mode === "after") {
      await add(12000);
      await clock("resume");
      await admin(
        "update cfp_private.live_control set elapsed_ms=duration_ms,running_since=clock_timestamp() where match_id=$1",
        [mid],
      );
      await clock("finish");
      const entry = {
        op: "appearance",
        side: "home",
        player: late,
        rev: (await panel()).rev,
        attempt,
        reason: "Confirmación de prueba",
      };
      const key = crypto.randomUUID();
      await move(entry, key);
      await move(entry, key);
      const fin = await panel();
      assert.deepEqual(fin.confirmed.home, [late]);
      assert.equal(fin.state.home.played.filter((id) => id === late).length, 1);
      assert.equal(fin.outcome, "finished");
      await command({ op: "mvp", player: late });
      assert.equal((await lateLine()).pj, 1);
      assert.equal((await lateLine()).m, 1);
      const goal = (await stats()).goals[0].id;
      await rejects(
        c,
        () => command({ op: "credit", goal, author: late, none: true }),
        /autor|jugaba|campo|cancha/i,
      );
      await move({ ...entry, rev: (await panel()).rev, ms: 16000 });
      assert.deepEqual((await panel()).confirmed.home, []);
      assert.equal((await stats()).mvp, late);
      assert.equal(
        (
          await admin(
            "select count(*)::int n from cfp_private.appearance_log where attempt=$1",
            [attempt],
          )
        ).n,
        2,
      );
      return;
    }
    await add(32000);
    const first = (await stats()).goals[0];
    await command({
      op: "credit",
      goal: first.id,
      author: p.home.on[0],
      assist: p.home.on[1],
    });
    await clock("resume");
    await arrival();
    for (const ms of [75000, 128000, 197000]) {
      await add(ms);
      if (ms < 197000) await clock("resume");
    }
    const init = await stats();
    const totals = Object.fromEntries(
      [...p.home.on, late, ...p.away.on].map((id, i) => [
        id,
        { saves: i, assists: i === 1 ? 2 : 0 },
      ]),
    );
    await command({ op: "tab", totals });
    await command({ op: "mvp", player: late });
    assert.equal((await lateLine()).pj, 1);
    assert.equal((await lateLine()).m, 1);
    if (mode === "admin") {
      await score(undefined, undefined, "absence_home");
      assert.equal(await pub(), null);
      await rejects(
        c,
        () =>
          command({
            op: "repair",
            edit: "delete",
            goal: first.id,
            reason: "Administrativa",
          }),
        /acta|resultado|revisa/i,
      );
      return;
    }
    if (mode === "partial") {
      await score(2, 1);
      await command({
        op: "repair",
        edit: "delete",
        goal: first.id,
        reason: "Gol duplicado",
      });
      assert.equal(await pub(), null);
      assert.equal((await stats()).review, true);
      const original = (await stats()).goals[0];
      await command({
        op: "repair",
        edit: "switch",
        goal: original.id,
        reason: "Lado incorrecto",
      });
      assert.equal((await stats()).review, false);
      assert.equal((await pub()).at(-1).hg, 2);
      return;
    }
    const insert = mode === "insert",
      del = mode === "delete";
    await score(insert ? 4 : 3, del ? 0 : 1);
    assert.equal(await pub(), null);
    const request = await draft({
      op: "repair",
      edit: mode === "concurrent" ? "switch" : mode,
      goal: insert ? undefined : first.id,
      side: "away",
      reason: "Comprobación de la jugada",
      ms: 8000,
      evidence: "Grabación del ensayo",
    });
    if (mode === "concurrent") {
      await score(3, 0);
      await rejects(c, () => send(request), /oficial/);
      return;
    }
    const fingerprint = async () =>
      await admin(
        "select md5(to_jsonb(l)::text||to_jsonb(m)::text||to_jsonb(t)::text) hash from cfp_private.leagues l join cfp_private.league_matches m using(event_id) join cfp_private.live_control t on t.match_id=m.id where m.id=$1",
        [mid],
      );
    const before = await fingerprint();
    if (insert) {
      await rejects(c, () => send({ ...request, ms: 0 }), /ambiguo/);
      await rejects(c, () => send({ ...request, ms: 900000 }), /fuera/);
      await rejects(c, () => send({ ...request, evidence: "" }), /evidencia/);
    }
    await rejects(c, () => send({ ...request, reason: "" }), /motivo/);
    const key = crypto.randomUUID();
    const saved = await send(request, key);
    assert.deepEqual(await send(request, key), saved);
    await rejects(
      c,
      () => send({ ...request, reason: "Distinto motivo" }, key),
      /referencia/,
    );
    await rejects(c, () => send(request), /acta/);
    assert.deepEqual(before, await fingerprint());
    const snapshot = await projection();
    assert.equal(snapshot.games, 1);
    assert.ok(snapshot.players.every((p) => p.pj === 1));
    assert.doesNotMatch(
      JSON.stringify(snapshot),
      /PRIVATE_|attempt|eligible|reason|uuid|deadline|[a-f0-9]{8}-/i,
    );
    const after = await stats(),
      visible = await pub();
    assert.equal(after.review, false);
    assert.equal(visible.at(-1).hg, insert ? 4 : 3);
    assert.equal(visible.at(-1).ag, del ? 0 : 1);
    assert.equal(after.mvp, late);
    assert.equal(after.totals[p.home.on[1]].assists, insert ? 2 : null);
    assert.equal(after.totals[p.home.on[1]].saves, 1);
    if (!del) {
      assert.equal(after.goals[0].author, null);
      assert.equal(after.goals[0].side, "away");
      assert.deepEqual(after.goals[0].eligible, p.away.on);
      await rejects(
        c,
        () =>
          command({
            op: "credit",
            goal: after.goals[0].id,
            author: p.home.on[0],
          }),
        /autor/,
      );
    }
    const audit = await admin(
      "select prior,subsequent,actor from cfp_private.stats_audit where attempt=$1 and operation like 'repair_%'",
      [attempt],
    );
    assert.equal(audit.prior.goals.length, 4);
    assert.equal(audit.subsequent.rev, after.rev);
    assert.ok(audit.actor);
    await command({ op: "tab", totals: after.totals });
    await command({
      op: "mvp",
      player: p.away.on[1],
      reason: "Corregir elección de prueba",
    });
    assert.equal((await stats()).mvp, p.away.on[1]);
    assert.equal(init.review, false);
  } finally {
    await q("rollback");
  }
}
try {
  for (const mode of [
    "switch",
    "delete",
    "insert",
    "partial",
    "concurrent",
    "admin",
    "awaiting",
    "playing",
    "after",
  ]) {
    await run(mode);
    console.log("PASS", mode);
  }
} finally {
  await c.end();
}
