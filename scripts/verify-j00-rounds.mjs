import { randomUUID } from "node:crypto";
import { prepare, picks } from "./verify-j00.mjs";
import { act, read, Client, cfg } from "./knockout-fixture.mjs";

import assert from "node:assert/strict";
assert.match(cfg.database, /^cfp_fases_7_8_astra/);
const c = new Client(cfg);
await c.connect();
const q = async (sql, args) => (await c.query(sql, args)).rows;
await q("begin");
try {
  const { e, games } = await prepare(c, 4, "quarters");
  const one = async (s, args) => (await q(s, args))[0].v;
  async function immutable() {
    await q("reset role");
    const hashes = {};
    for (let t of [
      "applications",
      "application_history",
      "team_contact_authorizations",
      "team_contact_declarations",
      "team_contact_holds",
      "team_contact_invitations",
      "leagues",
      "match_lineups",
    ])
      hashes[t] = await one(
        "select md5(coalesce(jsonb_agg(x order by to_jsonb(x)::text)::text,'')) v from cfp_private." +
          t +
          " x" +
          (t === "match_lineups" ? " where event_id<>$1" : ""),
        t === "match_lineups" ? [e] : [],
      );
    await q("set local role authenticated");
    return hashes;
  }
  const before = await immutable();
  for (const { id: mid } of games) {
    const key = randomUUID();
    const r = await one(
      "select cfp_match_panel_snapshot($1,$2,true)#>'{lineups,j00,roster}' v",
      [e, mid],
    );
    const p = picks(r);
    if (mid === games[0].id) {
      p.home.covered.push(p.home.on.pop());
      p.home.on.push(r.home.members.at(-1).id);
      p.home.keeper = p.home.on[2];
    }
    const start = await one("select cfp_j00_command($1,$2,0,$3,$4) v", [
      e,
      mid,
      key,
      { ...p, op: "start", room: true, source: r.source },
    ]);
    assert.ok(start.control);
    assert.deepEqual(await immutable(), before);
    await q("reset role");
    assert.equal(
      await one(
        "select count(*)::int v from cfp_private.match_lineups where event_id=$1 and match_id=$2",
        [e, mid],
      ),
      1,
    );
    await q("reset role");
    await q("select set_config('cfp.j00_start',$1,true)", [mid]);
    await q(
      "update cfp_private.live_control set running_since=now()-interval '1 second',kickoff_at=now()-interval '1 second' where event_id=$1 and match_id=$2",
      [e, mid],
    );
    await q(
      "update cfp_private.j00_attempts set kickoff=now()-interval '1 second' where id=$1",
      [key],
    );
    await q("set local role authenticated");
    let rev = 1;
    for (let i = 0; i < 4; i++) {
      await q(
        "select cfp_control_match($1,$2,'add',$3,gen_random_uuid(),'home')",
        [e, mid, rev++],
      );
      if (i < 3)
        await q(
          "select cfp_control_match($1,$2,'resume',$3,gen_random_uuid(),null)",
          [e, mid, rev++],
        );
    }
    const j = await one("select cfp_j00_at($1,$2,$3,0) v", [e, mid, key]);
    assert.equal(j.status, "finished");
    assert.deepEqual(j.initial.home.on, p.home.on);
    assert.equal(j.initial.home.keeper, p.home.keeper);
    const m = (await read(c, e)).matches.find((m) => m.id === mid);
    assert.equal(m.winner, m.home);
    console.log(
      "PASS ronda",
      m.round,
      "acta cerrada, ganador local y datos de inscripción intactos",
    );
  }
  await act(c, e, "close");
  let result = await read(c, e);
  assert.equal(result.state, "finished");
  assert.ok(result.champion.team);
  console.log(
    "PASS 7 partidos, campeón, sin sustraer al suplente de la inscripción",
  );
} finally {
  await q("rollback");
  await c.end();
}
