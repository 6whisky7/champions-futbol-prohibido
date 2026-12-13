import { Client, cfg, owner, rejects, act, read } from "./knockout-fixture.mjs";
import { prepare, picks } from "./verify-j00.mjs";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
assert.match(cfg.database, /^cfp_fases_7_8_astra2/);
const c = new Client(cfg);
await c.connect();
const q = (s, p) => c.query(s, p);
const val = async (s, p) => (await q(s, p)).rows[0].v;
const root = async (s, p) => {
  await q("reset role");
  await q(s, p);
  await owner(c);
};
async function play(n, mode) {
  await q("begin");
  try {
    const { e, games } = await prepare(c, n, mode);
    await root("select cfp_private.individual_enable($1,true)", [e]);
    const projection = async () =>
      (await val("select cfp_individual($1,null) v", [e])).players;
    for (const game of mode === "quarters" ? games : [games[0]]) {
      const id = game.id,
        key = randomUUID();
      let v = 0;
      const snapshot = async (priv = true) =>
        val("select cfp_match_panel_snapshot($1,$2,$3)->'lineups' v", [
          e,
          id,
          priv,
        ]);
      const card = async () => (await snapshot()).j00;
      const r = (await card()).roster,
        p = picks(r);
      const a = p.home.on[0],
        b = p.home.on[1],
        bench = r.home.members.at(-1).id,
        absent = p.home.on.pop();
      p.home.on.push(bench);
      p.home.covered = [absent];
      const third = p.away.on[2];
      if (n === 3) p.away.on.pop();
      const j00 = (x, k = randomUUID(), ver = v) =>
        val("select cfp_j00_command($1,$2,$3,$4,$5) v", [e, id, ver, k, x]);
      const start = { op: "start", room: true, ...p, source: r.source };
      await rejects(
        c,
        () => j00({ ...start, home: { ...p.home, keeper: a } }),
        /posiciones/,
      );
      const kicked = await j00(start, key);
      assert.deepEqual(await j00(start, key), kicked);
      v = kicked.control.revision;
      await q("reset role");
      await rejects(
        c,
        () => q("select cfp_private.stats_enable($1,false)", [e]),
        /cierre/,
      );
      await q("select set_config('cfp.j00_start',$1,true)", [id]);
      await q(
        "update cfp_private.live_control set running_since=now()-interval '1 second',kickoff_at=now()-interval '1 second' where event_id=$1 and match_id=$2",
        [e, id],
      );
      await q(
        "update cfp_private.j00_attempts set kickoff=now()-interval '1 second' where id=$1",
        [key],
      );
      await owner(c);
      const move = async (op, player, side = "home") =>
        j00({ op, player, side, rev: (await card()).rev, attempt: key });
      const send = (x, k, ver) =>
        val("select cfp_stats_command($1,$2,$3,$4,$5) v", [e, id, ver, k, x]);
      const stats = async () => (await card()).stats;
      const payload = async (x) => {
        const s = await stats();
        return { ...x, attempt: key, presence: s.presence, rev: s.rev };
      };
      const command = async (x) => {
        let cmd = await payload(x),
          k = randomUUID(),
          ver = v;
        const res = await send(cmd, k, ver);
        assert.ok(!res.error, res.error);
        assert.deepEqual(await send(cmd, k, ver), res);
        assert.deepEqual(
          await val("select cfp_j00_receipt($1,$2,$3) v", [e, id, k]),
          res,
        );
        await rejects(
          c,
          () => send({ ...cmd, reason: "otra operación" }, k, ver),
          /referencia/,
        );
        await rejects(c, () => send(cmd, randomUUID(), ver), /cambió/);
        await q(
          "select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true)",
        );
        await rejects(c, () => send(cmd, k, ver), /denegado/);
        await owner(c);
        v = res.control.revision;
        return res;
      };
      const invalid = async (x, regex) => {
        const cmd = await payload(x);
        await rejects(c, () => send(cmd, randomUUID(), v), regex);
      };
      const clock = async (op, side = null) => {
        const k = randomUUID(),
          ver = v,
          run = () =>
            val("select cfp_control_match($1,$2,$3,$4,$5,$6) v", [
              e,
              id,
              op,
              ver,
              k,
              side,
            ]);
        const res = await run();
        assert.ok(res.control, JSON.stringify(res));
        assert.deepEqual(await run(), res);
        v = res.control.revision;
        return res;
      };
      const add = async (side = "home") => {
        const res = await clock("add", side);
        const g = (await stats()).goals.at(-1);
        assert.equal(Date.parse(g.deadline) - Date.parse(res.now), 30000);
        if (!res.control.finished_at)
          assert.equal(
            Date.parse(res.control.running_since),
            Date.parse(g.deadline),
          );
        return g.id;
      };
      await rejects(c, () => move("keeper", a), /posiciones/);
      await rejects(c, () => move("late", absent), /permitido/);
      if (n === 3) await move("late", third, "away");
      await move("disconnect", b);
      const first = await add();
      await move("return", b);
      await invalid({ op: "credit", goal: first, author: b }, /autor/);
      await invalid(
        { op: "credit", goal: first, author: a, assist: a },
        /autor/,
      );
      await invalid(
        { op: "credit", goal: first, author: p.away.on[0] },
        /autor/,
      );
      await command({ op: "credit", goal: first, author: a, assist: bench });
      await clock("resume");
      const intermediate = await add("away");
      await clock("resume");
      const second = await add();
      await command({ op: "credit", goal: second, author: bench });
      await rejects(c, () => clock("subtract", "away"), /exacto/);
      await command({ op: "remove", goal: intermediate });
      assert.deepEqual(
        (await stats()).goals.map((g) => [g.hg, g.ag]),
        [
          [1, 0],
          [2, 0],
        ],
      );
      await clock("resume");
      const thirdGoal = await add();
      await command({ op: "credit", goal: thirdGoal, author: b, none: true });
      await clock("resume");
      const decisive = await add();
      const end = await card();
      assert.equal(end.outcome, "finished");
      assert.ok(!end.state.home.played.includes(absent));
      const ids = end.state.home.played.concat(end.state.away.played);
      const totals = Object.fromEntries(
        ids.map((x) => [x, { assists: 0, saves: 0 }]),
      );
      await invalid({ op: "tab", totals }, /menor/);
      totals[bench].assists = 2;
      totals[a].assists = 2;
      await invalid({ op: "tab", totals }, /compatibles/);
      totals[a].assists = 0;
      await command({ op: "tab", totals });
      if (n === 4)
        end.state.home.played.forEach(
          (x, i) => (totals[x].saves = [3, 1, 4, 0][i]),
        );
      await command({ op: "tab", totals });
      const name = (id) => r.home.members.find((p) => p.id === id).roblox;
      const before = await projection();
      const line = (rows) => rows.find((p) => p.name === name(bench));
      if (mode === "league") {
        assert.equal(line(before).a, 2);
        assert.ok(!before.some((p) => p.name === name(absent)));
        if (n === 4)
          assert.equal(
            before
              .filter((p) => p.team === r.home.name)
              .reduce((sum, p) => sum + p.s, 0),
            8,
          );
      }
      await command({ op: "credit", goal: decisive, author: a, assist: bench });
      if (mode === "league") assert.equal(line(await projection()).a, 2);
      assert.deepEqual((await stats()).totals, totals);
      await invalid({ op: "mvp", player: absent }, /jugado/);
      await command({ op: "mvp", player: bench });
      await invalid({ op: "mvp", player: p.away.on[0] }, /motivo/);
      await command({
        op: "mvp",
        player: p.away.on[0],
        reason: "Revisado en Roblox",
      });
      assert.equal((await stats()).mvp, p.away.on[0]);
      const visible = (await snapshot(false)).goals;
      assert.equal(visible.length, 4);
      assert.equal(visible[2].none, true);
      assert.equal(visible[1].assist, null);
      assert.doesNotMatch(
        JSON.stringify(visible),
        /PRIVATE_|attempt|eligible|reason|rev|uuid|deadline|player|[a-f0-9]{8}-/i,
      );
      await q("set local role anon");
      await rejects(
        c,
        () => q("select * from cfp_private.stats_books"),
        /permission|permiso/i,
      );
      await owner(c);
      console.log(
        "PASS",
        n,
        mode,
        game.round,
        "30s, presencia, 4 goles, cierre, TAB, MVP, privacidad, reintentos, conflicto",
      );
    }
    if (mode === "quarters") {
      await act(c, e, "close");
      assert.equal((await read(c, e)).state, "finished");
    }
    await root("select cfp_private.stats_enable($1,false)", [e]);
  } finally {
    await q("rollback");
  }
}
try {
  for (const n of [4, 3, 5, 6, 10]) await play(n, "league");
  await play(4, "repechage");
  await play(4, "quarters");
} finally {
  await c.end();
}
