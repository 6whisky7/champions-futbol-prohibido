import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { base, open, apply, load, calculate, next } from "./storage.mjs";
import { project, validate, hash } from "./engine.mjs";
const b = base(),
  initial = hash(b),
  client = await open();
const tag = "test-" + randomUUID();
const c = {
  query: (sql, args) =>
    client.query(
      sql,
      args?.map((x) => (x === "ensayo" ? tag : x)),
    ),
};
const rows = b.games.flatMap((m) =>
  m.actions.map((x) => {
    validate(x, m);
    return x;
  }),
);
const find = (id) => rows.find((x) => x.id === id);
const request = (data, rev, op = "editar") => ({
  data,
  rev,
  op,
  req: randomUUID(),
});
const accept = (id, delta = {}) => ({
  ...find(id),
  status: "aceptada",
  ...delta,
});
const preview = (data, edits = {}) =>
  next(c, b, "ensayo", { edits, rev: 0 }, request(data));
const save = (r) => apply(c, b, "ensayo", r);
const manual = (id, delta) => ({
  ...accept(id),
  id: "manual-" + randomUUID(),
  note: "Ensayo aislado",
  ...delta,
});
try {
  assert.equal(new Set(rows.map((x) => x.id)).size, rows.length);
  const before = project(b);
  assert.deepEqual(
    [
      before.sports,
      before.goals,
      before.credited,
      before.games.filter((x) => x.dispute).length,
    ],
    [23, 95, 75, 5],
  );
  assert(before.games.every((x) => !x.issues.length));
  assert.equal(project(b, {}, "aceptadas").people.length, 0);
  assert.equal(
    before.games
      .find((x) => x.id === "J3_1")
      .people.find((p) => p.name === "nothing_clous").unlinked,
    1,
  );
  assert.equal(before.games.find((x) => x.id === "J3_1").saves, 3);
  assert.equal(before.games.find((x) => x.id === "J4_4").mvp, null);
  assert.equal(before.games.find((x) => x.id === "E7").score.join("-"), "1-4");
  assert(
    before.games.some((x) => x.actions.some((y) => y.role === "provisional")),
  );
  const r = request(accept("E7_G01"), 0);
  assert.equal(await save(r), 1);
  assert.equal(await save(r), 1);
  await assert.rejects(save(request(accept("E7_G02"), 0)));
  const one = await load(c, "ensayo");
  assert.deepEqual(project(base(), one.edits), project(b, one.edits));
  await save(
    request(accept("E7_G01", { status: "corregida", by: "AliasLocal" }), 1),
  );
  const two = await load(c, "ensayo");
  const changed = project(b, two.edits);
  assert.deepEqual(before.games.slice(0, -1), changed.games.slice(0, -1));
  assert.equal(project(b, two.edits, "aceptadas").people[0].name, "AliasLocal");
  await save(request(accept("E7_G01", { status: "rechazada" }), 2));
  assert.equal(project(b, (await load(c, "ensayo")).edits).credited, 74);
  await save(request({}, 3, "deshacer"));
  assert.deepEqual((await load(c, "ensayo")).edits, two.edits);
  await save(
    request(
      { ref: b.ref, edition: b.edition, space: "ensayo", edits: one.edits },
      4,
      "restaurar",
    ),
  );
  assert.deepEqual((await load(c, "ensayo")).edits, one.edits);
  await assert.rejects(preview(accept("E1_D", { value: "administrativo" })));
  const decision = await preview(
    accept("E1_D", { value: "administrativo", note: "Prueba sintética" }),
  );
  assert.equal(decision.view.sports, 22);
  assert.equal(decision.view.goals, 91);
  const late = manual("E7_G01", {
    type: "presencia",
    role: "tardía",
    clock: "05:00",
  });
  const first = await preview(late, one.edits);
  assert.equal(first.strict.people[0].pj, 1);
  const late2 = await preview(
    { ...late, by: "Otro", role: "entró" },
    one.edits,
  );
  assert.equal(late2.strict.people.length, 2);
  assert.equal(
    (await preview({ ...late, by: "Otro", role: "sin jugar" }, one.edits))
      .strict.people.length,
    1,
  );
  await assert.rejects(
    preview(accept("E7_A01", { by: find("E7_G01").by }), one.edits),
  );
  await assert.rejects(preview(accept("E7_A01")));
  await assert.rejects(preview(manual("E7_G01", {}), one.edits));
  await assert.rejects(preview(accept("J3_1_TA", { value: "0" })));
  assert.equal(
    (await preview(accept("E7_A01", { by: "", value: "ninguna" }), one.edits))
      .strict.people[0].a,
    0,
  );
  for (const scope of [
    "total",
    "liga",
    "J1",
    "J2",
    "J3",
    "J4",
    "Cuartos",
    "Semifinales",
    "Final",
  ]) {
    const view = await calculate(c, b, {}, "propuestas", scope);
    assert.equal(Object.keys(view.ranking).length, 5);
    assert.equal(view.ranking.c.length, 0);
    if (!["Cuartos", "Semifinales", "Final"].includes(scope))
      assert(view.ideal.pending);
    else assert(!view.ideal);
  }
  assert.equal(hash(base()), initial);
  const grants = (
    await c.query(
      "select has_table_privilege(current_user,'lab.history','UPDATE,DELETE,TRUNCATE') bad",
    )
  ).rows[0];
  assert(!grants.bad);
  console.log(
    "PASS integridad, 23/95, cinco diferencias, final, parciales, suplencia, TAB y ausencia MVP",
  );
  console.log(
    "PASS idempotencia, concurrencia, alias, rechazo, deshacer, reimportación, reclasificación explícita",
  );
  console.log(
    "PASS 05:00, reingreso, sin jugar, duplicados, autoasistencia, sin asistencia, ámbitos, premios provisionales y permisos",
  );
  const samples = [];
  for (let i = 0; i < 60; i++) {
    const t = performance.now();
    await calculate(c, b, {}, "propuestas", "total");
    samples.push(performance.now() - t);
  }
  samples.sort((a, b) => a - b);
  console.log(
    JSON.stringify({
      hash: initial,
      n: samples.length,
      median: samples[29],
      p95: samples[56],
      bytes: JSON.stringify(before).length,
      rss: process.memoryUsage().rss,
    }),
  );
} finally {
  await client.end();
}
