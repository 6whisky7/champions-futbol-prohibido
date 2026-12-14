// Run with Node 24 --experimental-strip-types in the isolated checkout.
import assert from "node:assert/strict";
import { example, winner, lineup, historical } from "../src/laminas/cards.ts";
import { poster } from "../src/laminas/render.ts";
import data from "../src/laminas/archivo.json" with { type: "json" };
assert.equal(Object.keys(data).length, 23);
assert.equal(
  Object.values(data)
    .flat()
    .reduce((s, t) => s + t.goals, 0),
  95,
);
for (let i = 0; i <= 10; i++) {
  const c = example("campeon", i, "12");
  assert.equal(c.people.length, i);
  assert.equal(c.sides[0].crest, "12");
  assert.equal(c.sides[0].goals, i ? 4 : null);
  assert.equal(new Set(c.people.map((p) => p.name)).size, i);
}
const roster = ["Zeta", "Beta", "Álex", "Banca"].map((name, i) => ({
  name,
  crest: "12",
  captain: i === 3,
}));
const played = lineup(roster.slice(0, 2));
assert.equal(played[0].name, "Beta");
assert.equal(lineup(roster)[0].name, "Banca");
assert.equal(
  winner(example("campeon", 0, "12"), false, played, []).people.length,
  0,
);
const rows = [
  ["Zyrae", 4, 0, 0],
  ["Idk", 0, 3, 1],
  ["rou23pc", 0, 1, 0],
].map(([alias, g, a, m]) => ({
  alias,
  team: "Akiperdemos",
  crest: "12",
  source: "archive",
  edition: "Primera edición",
  game: "E7",
  g,
  a,
  m,
  tiktok: "PRIVATE",
}));
const card = (k) => historical(rows, "E7", k);
assert.equal(card("mvp").people[0].name, "Idk");
assert.equal(card("resultado").sides[0].goals, 1);
assert(card("resultado").lines.some((t) => t.includes("sin autor")));
assert(!JSON.stringify(card("campeon")).includes("PRIVATE"));
assert.equal(card("comunidad"), null);
assert.equal(card("ideal"), null);
const cached = (k) => poster(card(k), false, "test");
await cached("campeon").bytes;
await cached("resultado").bytes;
rows[1].a--;
assert.equal(cached("campeon").status, "hit");
const changed = cached("resultado");
assert.equal(changed.status, "new");
await changed.bytes;
rows[0].alias = "Nuevo";
const renamed = cached("campeon");
assert.equal(renamed.status, "new");
await renamed.bytes;
rows.pop();
const fewer = cached("campeon");
assert.equal(fewer.status, "new");
await fewer.bytes;
console.log(
  "PASS 23/95, 0–10, baja, capitán ausente, resolución, E7, identidad, actualización selectiva",
);
