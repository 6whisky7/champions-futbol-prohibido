import { performance } from "node:perf_hooks";
import { Client, cfg } from "./knockout-fixture.mjs";
import { prepare } from "./verify-j00.mjs";
import assert from "node:assert/strict";
assert.match(cfg.database, /^cfp_fases_7_8_astra24(?:_clean(?:_verif)?)?$/);
const c = new Client(cfg);
await c.connect();
const q = async (s, a) => (await c.query(s, a)).rows;
const val = async (s, a) => (await q("select " + s + " v", a))[0].v;
const period = (e, p = "total") => val("cfp_period($1,$2,false)", [e, p]);
const run = (players, slots = 3) =>
  val("cfp_private.ideal_v1($1,'pilot')", [
    {
      closed: true,
      slots,
      players,
      games: 1,
      sports: 1,
      goals: 4,
      credited: 4,
    },
  ]);
const player = (key, s, m, g, a, pj = 1) => ({
  key,
  s,
  m,
  g,
  a,
  pj,
  partial: "",
});
try {
  await q("begin");
  const four = [
    player("s", 4, 0, 0, 0),
    player("m", 0, 1, 0, 0),
    player("g", 0, 0, 4, 0),
    player("a", 0, 0, 0, 2),
  ];
  const result = await run(four);
  assert.deepEqual(result.picks.sort(), ["g", "m", "s"]);
  assert.equal(result.leaders.a, 8);
  const single = await run([
    player("solo", 4, 2, 4, 2),
    player("x", 0, 0, 4, 0, 2),
  ]);
  assert.deepEqual(single.leaders, { solo: 15 });
  assert.equal(single.picks.length, 2);
  assert.deepEqual((await run(four.slice(1))).picks.sort(), ["a", "g", "m"]);
  assert.equal(
    (await run([...four, { ...four[1], key: "z", s: null, partial: "s" }]))
      .pending,
    true,
  );
  assert.deepEqual((await run([player("z", 0, 0, 0, 0)])).picks, []);
  const many = Array.from({ length: 1000 }, (_, i) =>
    player("p" + i, 1, 1, 1, 1),
  );
  const start = performance.now(),
    ideal = await run(many, 10);
  console.log("1000 empates, ms", Math.round(performance.now() - start));
  assert.equal(new Set(ideal.picks).size, 10);
  assert.deepEqual(await run(many.reverse(), 10), ideal);
  console.log(
    "PASS prioridades, líder múltiple, G/PJ, datos parciales, incompleta y sorteo repetible",
  );
  const { e } = await prepare(c, 4);
  await q("reset role");
  await q("select cfp_private.individual_enable($1,true)", [e]);
  const games = await q(
    "select * from cfp_private.league_matches where event_id=$1 order by round,game_order",
    [e],
  );
  const first = games[0],
    next = games.find((m) => m.round === 2 && m.home === first.home);
  const mark = (id, h, a) =>
    q(
      "update cfp_private.league_matches set kind='sport',hg=$2,ag=$3 where id=$1",
      [id, h, a],
    );
  await mark(first.id, 3, 1);
  await q(
    "update cfp_private.league_matches set kind='absence_home',hg=0,ag=3 where id=$1",
    [games[1].id],
  );
  await q("update cfp_private.league_matches set kind='null' where id=$1", [
    games[2].id,
  ]);
  await q("select cfp_private.four_enable($1,true)", [e]);
  const total = await period(e);
  assert.deepEqual(
    [total.sports, total.games, total.goals, total.credited],
    [1, 0, 4, 0],
  );
  assert.equal((await period(e, "liga")).goals, 4);
  assert.equal((await period(e, "j1")).goals, 4);
  assert.equal(await period(e, "k1"), null);
  const preview = () => val("cfp_match_preview($1,$2)", [e, next.id]);
  const pre = await preview();
  assert.equal(pre.home.gf, 3);
  assert.equal(pre.away.pj, 0);
  assert.ok((await val("cfp_match_preview($1,$2)", [e, first.id])).unavailable);
  await q(
    "insert into cfp_private.j00_attempts(id,event_id,match_id,kickoff,source_key,roster,timeline) values(gen_random_uuid(),$1,$2,clock_timestamp(),md5('source'),$3,'[]')",
    [
      e,
      next.id,
      { home: { crest: pre.home.crest }, away: { crest: pre.away.crest } },
    ],
  );
  const frozen = await preview();
  assert.ok(frozen.kickoff);
  await mark(games[8].id, 2, 0);
  assert.deepEqual(await preview(), frozen);
  await mark(first.id, 2, 1);
  assert.deepEqual(await preview(), { ...frozen, corrected: true });
  assert.equal((await period(e)).goals, 5);
  assert.equal((await period(e, "j2")).rev, 1);
  assert.ok(
    !JSON.stringify(await period(e)).match(
      /tiktok|private_|consent|reason|actor|notes|contact|session|roster/i,
    ),
  );
  console.log(
    "PASS antecedentes, corte, corrección, ausencia, nulo, cobertura, jornada no afectada",
  );
  await q("update cfp_private.leagues set state='closed' where event_id=$1", [
    e,
  ]);
  const league = await period(e, "liga");
  assert.ok(league.ideal.pending);
  await mark(first.id, 1, 1);
  const revised = await period(e, "liga");
  assert.ok(revised.review && revised.rev > league.rev);
  await q("select cfp_private.rebuild_periods($1)", [e]);
  assert.deepEqual((await period(e, "liga")).ideal, revised.ideal);
  assert.equal((await period(e, "liga")).rev, revised.rev);
  assert.deepEqual(
    await val(
      "(select doc->'ideal' from cfp_private.period_history where event_id=$1 and scope='liga' and rev=$2)",
      [e, league.rev],
    ),
    league.ideal,
  );
  await q("select cfp_private.four_enable($1,false)", [e]);
  assert.equal((await period(e)).pilot, undefined);
  assert.equal(await preview(), null);
  await q("select cfp_private.four_enable($1,true)", [e]);
  assert.deepEqual((await period(e, "liga")).ideal, revised.ideal);
  await q("update cfp_events set public_visibility='private' where id=$1", [e]);
  assert.equal(await period(e), null);
  assert.equal(await preview(), null);
  console.log(
    "PASS cierre, revisión, idempotencia, historial, desactivación y visibilidad",
  );
  const ko = await prepare(c, 4, "quarters");
  await q("reset role");
  await q("select cfp_private.individual_enable($1,true)", [ko.e]);
  await q("select cfp_private.four_enable($1,true)", [ko.e]);
  await q(
    "update cfp_private.knockout_matches set kind='sport',hg=1,ag=0 where event_id=$1 and round=1",
    [ko.e],
  );
  assert.equal((await period(ko.e, "k1")).goals, 4);
  assert.equal((await period(ko.e)).goals, 4);
  assert.equal(await period(ko.e, "liga"), null);
  assert.equal(await val("cfp_match_preview($1,$2)", [ko.e, next.id]), null);
  await q(
    "update cfp_private.knockouts set state='finished',champion=teams->0 where event_id=$1",
    [ko.e],
  );
  assert.ok(!(await period(ko.e)).ideal);
  await q("update cfp_events set status='finished' where id=$1", [ko.e]);
  assert.ok((await period(ko.e)).ideal);
  console.log(
    "PASS eliminatorias, cierre doble de edición, aislamiento entre torneos",
  );
} finally {
  await q("rollback");
  await c.end();
}
