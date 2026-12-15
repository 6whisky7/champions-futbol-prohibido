// Destructive clock overrides are confined to a rolled-back synthetic transaction.
import assert from "node:assert/strict";
import { randomUUID, createHmac, randomBytes } from "node:crypto";
import { Client, cfg, owner, rejects } from "./knockout-fixture.mjs";
import { prepare } from "./verify-j00.mjs";
import { podium } from "../src/lib/individual.ts";
assert.match(cfg.database, /^cfp_fases_7_8_astra2[34]/);
const c = new Client(cfg);
await c.connect();
const q = async (s, a) => (await c.query(s, a)).rows;
const one = async (s, a) => (await q(s, a))[0].v;
try {
  await q("begin");
  const { e } = await prepare(c, 4);
  const view = () => one("select cfp_individual($1,1,false) v", [e]);
  assert.equal(await view(), null);
  await q("reset role");
  const key = randomBytes(48).toString("hex");
  await q("update cfp_private.ingress_config set signing_key=$1", [key]);
  await q("select cfp_private.individual_enable($1,true)", [e]);
  const read = await view();
  assert.equal(read.poll.pending, 4);
  assert.deepEqual(read.players, []);
  await owner(c);
  const open = (v, why = null) =>
    one("select cfp_open_day($1,1,$2,$3) v", [e, v, why]);
  await rejects(c, () => open(0), /Cierra/);
  await q("reset role");
  await q(
    "update cfp_private.league_matches set kind='sport',hg=1,ag=0 where event_id=$1 and round=1",
    [e],
  );
  const signature = await one(
    "select cfp_private.round_review($1,1)->>'signature' v",
    [e],
  );
  await owner(c);
  await q("select cfp_close_round($1,1,$2,null)", [e, signature]);
  assert.equal((await view()).poll.missing, 4);
  await rejects(c, () => open(0), /Cierra/);
  await q("reset role");
  // Deliberate double header for the same player. Real acta -> projection verified in verify-stats.
  const ids = Array.from({ length: 4 }, () => randomBytes(16).toString("hex"));
  const rows = await q(
    "select id from cfp_private.league_matches where event_id=$1 and round=1 order by game_order",
    [e],
  );
  const set = async (i, k, g = 1) =>
    q(
      "insert into cfp_private.individual_games values($1,$2,1,$3) on conflict(event_id,match_id) do update set data=excluded.data",
      [
        e,
        rows[i].id,
        JSON.stringify([
          {
            key: ids[k],
            name: "Ejemplo",
            team: "Práctica",
            crest: "04",
            g,
            a: 0,
            s: null,
            m: 1,
            ga: false,
            aa: false,
          },
        ]),
      ],
    );
  for (let i = 0; i < 4; i++) await set(i, 0);
  await owner(c);
  assert.equal(await open(0), 1);
  await rejects(c, () => open(0), /versión/);
  await q("reset role");
  const expires = () =>
    q(
      "update cfp_private.day_polls set opened=opened-interval '25 hours',closes=closes-interval '25 hours' where event_id=$1 and suspended is null",
      [e],
    );
  const ballot = async (version, choice, who, request = randomUUID()) => {
    const browser = who.repeat(64),
      network = "f".repeat(64),
      issued = Math.floor(Date.now() / 1000),
      raw = JSON.stringify({
        event: e,
        round: "1",
        choice,
        version: String(version),
      });
    const proof = createHmac("sha256", key)
      .update(
        [
          "community-v1",
          "matchday",
          request,
          browser,
          network,
          issued,
          raw,
        ].join("\n"),
      )
      .digest("hex");
    return one("select cfp_community_command('matchday',$1,$2,$3,$4,$5,$6) v", [
      request,
      browser,
      network,
      issued,
      raw,
      proof,
    ]);
  };
  assert.equal((await view()).players.length, 1);
  assert.equal(
    await one(
      "select closes-opened=interval '24 hours' v from cfp_private.day_polls where event_id=$1",
      [e],
    ),
    true,
  );
  await expires();
  assert.equal((await view()).poll.phase, "empty");
  assert.equal((await ballot(1, ids[0], "a")).closed, true);
  console.log(
    "PASS desactivado, jornada abierta, sin MVP, candidatura única, plazo y cero votos",
  );
  await set(2, 1);
  await set(3, 2);
  const candidates = (await view()).players;
  assert.equal(candidates.length, 3);
  assert.equal(candidates.find((p) => p.key === ids[0]).m, 2);
  await owner(c);
  await rejects(c, () => open(1), /motivo/);
  assert.equal(await open(1, "Rectificación de partido"), 2);
  await q("set local role anon");
  await rejects(
    c,
    () => q("select * from cfp_private.day_votes"),
    /permission|permiso/i,
  );
  const token = randomUUID();
  assert.ok((await ballot(2, ids[3], "a")).error);
  for (let i = 0; i < 2; i++)
    assert.equal((await ballot(2, ids[1], "a", token)).results.total, 1);
  assert.equal((await ballot(2, ids[0], "a")).results.total, 1);
  assert.equal((await ballot(2, ids[1], "a", token)).selected, ids[0]);
  assert.equal((await ballot(2, ids[1], "b")).results.total, 2);
  assert.equal((await view()).poll.results, null);
  await q("reset role");
  await set(0, 0, 5);
  assert.equal((await view()).poll.phase, "open");
  await expires();
  for (let i = 0; i < 3; i++) {
    const x = await view();
    assert.equal(x.poll.phase, "tie");
    assert.equal(x.players.filter((p) => p.c === 1).length, 2);
    assert.equal(x.players.find((p) => p.key === ids[0]).g, 6);
  }
  await set(3, 3);
  assert.equal((await view()).poll.phase, "review");
  assert.ok((await view()).players.every((p) => p.c === 0));
  await owner(c);
  assert.equal(await open(2, "Cambio de MVP"), 3);
  await q("reset role");
  assert.equal((await ballot(3, ids[0], "a")).results.total, 1);
  await set(3, 2);
  assert.equal((await view()).poll.phase, "review");
  assert.equal((await ballot(3, ids[0], "a")).closed, true);
  assert.equal(
    await one(
      "select count(*)::int v from cfp_private.day_votes where event_id=$1",
      [e],
    ),
    3,
  );
  console.log(
    "PASS dos MVP, RLS, firma, reintento tras cambio, empate, suspensión antes y después del cierre, versiones",
  );
  const isolated = await one(
    "insert into public.cfp_events(id,name,starts_at,capacity,format,status,registration_status,is_test) values(gen_random_uuid(),'Práctica local',now(),8,'quarters','published','closed',true) returning id v",
  );
  await q("select cfp_private.individual_enable($1,true)", [isolated]);
  assert.equal(
    await one("select cfp_individual($1,null,false) v", [isolated]),
    null,
  );
  await q("update cfp_events set public_visibility='private' where id=$1", [e]);
  assert.equal(await view(), null);
  await q(
    "update cfp_events set public_visibility='listed',management_bucket='archived' where id=$1",
    [e],
  );
  assert.ok((await view()).games === 4);
  assert.ok((await ballot(3, ids[1], "a")).error);
  await q("select cfp_private.individual_enable($1,false)", [e]);
  assert.equal(await view(), null);
  assert.equal(
    await one(
      "select count(*)::int v from cfp_private.day_votes where event_id=$1",
      [e],
    ),
    3,
  );
  assert.equal(
    await one(
      "select count(*)::int v from cfp_private.league_matches where event_id=$1 and kind='sport'",
      [e],
    ),
    4,
  );
  for (const [k, n] of [
    ["g", 10],
    ["a", 10],
    ["s", 10],
    ["m", 5],
    ["c", 5],
  ]) {
    const scores = [5, 4, 4, ...Array(12).fill(3), 0, null];
    const { lines, limit } = podium(
      scores.map((v, i) => ({ key: String(i), [k]: v, pj: i })),
      k,
    );
    assert.equal(limit, n);
    assert.equal(lines.length, 15);
    assert.deepEqual(
      lines.slice(0, 4).map((x) => x.rank),
      [1, 2, 2, 4],
    );
  }
  console.log(
    "PASS aislamiento, reversión sin pérdida de votos ni resultados, cinco cortes compartidos",
  );
} finally {
  await q("rollback");
  await c.end();
}
