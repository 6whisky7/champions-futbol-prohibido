import { performance } from "node:perf_hooks";
import { prepare, picks } from "./verify-j00.mjs";
import { Client, cfg, owner, rejects } from "./knockout-fixture.mjs";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
assert.match(cfg.database, /^cfp_fases_7_8_astra2/);
const c = new Client(cfg);
await c.connect();
const q = (s, p) => c.query(s, p);
const one = async (s, p) => (await q(s, p)).rows[0].v;
const admin = async (s, p) => {
  await q("reset role");
  const x = await q(s, p);
  await owner(c);
  return x;
};
async function check(mode) {
  await q("begin");
  try {
    const { e, games } = await prepare(c, 3);
    const mid = games[0].id;
    if (mode !== "legacy")
      await admin("select cfp_private.stats_enable($1,true)", [e]);
    const panel = async () =>
      one("select cfp_match_panel_snapshot($1,$2,true)#>'{lineups,j00}' v", [
        e,
        mid,
      ]);
    const r = (await panel()).roster,
      p = picks(r);
    const k = randomUUID(),
      late = p.home.on.pop();
    let v = 0;
    const start = { op: "start", room: true, source: r.source, ...p };
    const move = (x, key = randomUUID()) =>
      one("select cfp_j00_command($1,$2,$3,$4,$5) v", [e, mid, v, key, x]);
    const clock = async (op, side = null) => {
      let res = await one(
        "select cfp_control_match($1,$2,$3,$4,gen_random_uuid(),$5) v",
        [e, mid, op, v, side],
      );
      assert.ok(res.control, res.error);
      v = res.control.revision;
      return res;
    };
    const update = async (x) => {
      const doc = (await panel()).stats;
      return one("select cfp_stats_command($1,$2,$3,gen_random_uuid(),$4) v", [
        e,
        mid,
        v,
        { ...x, rev: doc.rev, presence: doc.presence, attempt: k },
      ]);
    };
    const presence = async (op, player) =>
      move({ op, player, rev: (await panel()).rev, attempt: k, side: "home" });
    const outcome = async (kind, id = mid) =>
      q(
        "select cfp_league_action($1,'match',$2,(cfp_league_read($1,true)->>'revision')::int)",
        [e, { id, kind, reason: "Ensayo aislado" }],
      );
    await move(start, k);
    v = 1;
    if (mode === "cancel") {
      await move({ op: "cancel", attempt: k, rev: 1 });
      assert.equal((await panel()).stats, undefined);
      await outcome("absence_home", games[1].id);
      assert.equal(
        await one(
          "select cfp_match_panel_snapshot($1,$2,false)#>'{lineups,goals}' v",
          [e, games[1].id],
        ),
        null,
      );
      return;
    }
    await admin("select set_config('cfp.j00_start',$1,true)", [mid]);
    await admin(
      "update cfp_private.live_control set running_since=now()-interval '1 second',kickoff_at=now()-interval '1 second' where event_id=$1 and match_id=$2",
      [e, mid],
    );
    await admin(
      "update cfp_private.j00_attempts set kickoff=now()-interval '1 second' where id=$1",
      [k],
    );
    if (mode === "legacy") {
      const gol = await clock("add", "home");
      assert.equal(
        Date.parse(gol.control.running_since) - Date.parse(gol.now),
        20000,
      );
      assert.equal((await panel()).stats, undefined);
      return;
    }
    if (mode === "gold") {
      // An empty scoresheet at 0–0 is a live tie, not a valid sporting final.
      const sheet = (await panel()).stats;
      assert.equal(sheet.goals.length, 0);
      await rejects(c, () => update({ op: "tab", totals: {} }), /finaliza/);
      await admin(
        "update cfp_private.live_control set elapsed_ms=duration_ms, running_since=clock_timestamp() where event_id=$1 and match_id=$2",
        [e, mid],
      );
      const end = await clock("add", "away");
      assert.ok(end.control.finished_at);
      const g = (await panel()).stats.goals[0];
      assert.equal(g.period, 2);
      await update({
        op: "credit",
        goal: g.id,
        author: p.away.on[0],
        none: true,
      });
      await rejects(c, () => clock("resume"), /resolvió|cronómetro/);
      return;
    }
    await presence("late", late);
    const g1 = await clock("add", "home");
    const goal = (await panel()).stats.goals[0];
    assert.equal(goal.ms, g1.control.elapsed_ms);
    await update({ op: "credit", goal: goal.id, author: late });
    if (mode === "official") {
      for (let i = 0; i < 3; i++) {
        await clock("resume");
        await clock("add", "home");
      }
      assert.equal((await panel()).outcome, "finished");
      await q(
        "select cfp_league_action($1,'match',$2,(cfp_league_read($1,true)->>'revision')::int)",
        [
          e,
          {
            id: mid,
            kind: "sport",
            hg: 3,
            ag: 1,
            reason: "Rectificación aislada del marcador",
          },
        ],
      );
      assert.equal((await panel()).stats.review, true);
      assert.equal(
        await one(
          "select cfp_match_panel_snapshot($1,$2,false)#>'{lineups,goals}' v",
          [e, mid],
        ),
        null,
      );
      await rejects(
        c,
        () => update({ op: "credit", goal: goal.id, author: late }),
        /Revisión|actualizado/,
      );
      return;
    }
    if (mode === "permissions") {
      const helper = randomUUID(),
        email = helper + "@example.invalid";
      await admin(
        "insert into auth.users(id,email,email_confirmed_at,is_anonymous) values($1,$2,now(),false)",
        [helper, email],
      );
      await q("select cfp_live_helper($1,$2,true,$3)", [
        e,
        email,
        "Solo prueba local en transacción",
      ]);
      await q("select set_config('request.jwt.claim.sub',$1,true)", [helper]);
      const feed = await one("select cfp_live_read($1) v", [e]);
      assert.equal(feed.role, "helper");
      assert.equal(feed.squads, undefined);
      assert.doesNotMatch(
        JSON.stringify(feed),
        /PRIVATE_|eligible|stats_books|attempt_id|totals|mvp/,
      );
      await rejects(c, () => panel(), /Acceso/);
      await rejects(
        c,
        () =>
          q("select cfp_stats_command($1,$2,0,gen_random_uuid(),'{}')", [
            e,
            mid,
          ]),
        /Acceso/,
      );
      await q("set local role anon");
      const visible = await one(
        "select cfp_match_panel_snapshot($1,$2,false)->'lineups' v",
        [e, mid],
      );
      assert.ok(visible.goals[0].author);
      assert.doesNotMatch(
        JSON.stringify(visible),
        /PRIVATE_|tiktok|eligible|stats_books|totals|mvp|scope|request_id/i,
      );
      await rejects(
        c,
        () =>
          q("select cfp_stats_command($1,$2,0,gen_random_uuid(),'{}')", [
            e,
            mid,
          ]),
        /permission|permiso/i,
      );
      return;
    }
    if (mode === "replay") {
      await outcome("replay");
      v = 0;
      await move({ ...start, source: (await panel()).roster.source });
      assert.equal((await panel()).stats.goals.length, 0);
      assert.equal((await panel()).stats.mvp, null);
      return;
    }
    if (mode === "conflict") {
      await move({
        op: "correct",
        seq: 1,
        attempt: k,
        rev: (await panel()).rev,
        reason: "Llegó después",
        replacement: { op: "void" },
      });
      assert.ok((await panel()).stats.conflict);
      assert.equal(
        (
          await one(
            "select cfp_match_panel_snapshot($1,$2,false)#>'{lineups,goals}' v",
            [e, mid],
          )
        )[0].author,
        null,
      );
      await update({ op: "credit", goal: goal.id, author: p.home.on[0] });
      assert.ok(!(await panel()).stats.conflict);
      return;
    }
    await clock("pause");
    const player = p.home.on[0];
    for (let i = 0; i < 50; i++) {
      await presence("disconnect", player);
      await presence("return", player);
    }
    const snapshot = await panel();
    assert.equal(snapshot.points.at(-1).ms, goal.ms);
    const ms = performance.now();
    for (let i = 0; i < 10; i++) await panel();
    const size = await admin(
      "select pg_column_size(timeline) bytes from cfp_private.j00_attempts where id=$1",
      [k],
    );
    const live = await one("select cfp_live_read($1)->'squads' v", [e]);
    console.log(
      "102 puntos, bytes PostgreSQL",
      size.rows[0].bytes,
      "panel J00 JSON",
      Buffer.byteLength(JSON.stringify(snapshot)),
      "LIVE plantillas",
      Buffer.byteLength(JSON.stringify(live)),
      "10 lecturas locales ms",
      Math.round(performance.now() - ms),
    );
    assert.equal(live[mid].points, undefined);
    assert.equal((await panel()).stats.goals[0].at, goal.at);
    await clock("resume");
    await clock("add", "away");
    assert.equal((await panel()).stats.goals.length, 2);
  } finally {
    await q("rollback");
  }
}
try {
  for (const mode of [
    "official",
    "permissions",
    "legacy",
    "cancel",
    "gold",
    "replay",
    "conflict",
    "volume",
  ]) {
    await check(mode);
    console.log("PASS", mode);
  }
} finally {
  await c.end();
}
