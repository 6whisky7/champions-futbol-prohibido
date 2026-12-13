import assert from "node:assert/strict";
import { podium, rate } from "../src/lib/individual.ts";
const rows = [
  ["Sol", 4, 2],
  ["Luz", 4, 3],
  ["Leo", 4, 4],
  ["Mar", 4, 4],
  ["Ian", 3, 1],
].map(([key, g, pj]) => ({ key, g, pj, partial: "", a: g }));
const ranks = (data) => podium(data, "g", true).lines.map((x) => x.rank);
assert.deepEqual(ranks(rows), [1, 2, 3, 3, 5]);
assert.deepEqual(
  ranks([...rows, { key: "Vega", g: 5, pj: 8, partial: "" }]),
  [1, 2, 3, 4, 4, 6],
);
assert.deepEqual(
  podium(rows, "a", true).lines.map((x) => x.rank),
  [1, 1, 1, 1, 5],
);
assert.equal(rate(4, 3), "1,33");
assert.equal(rate(2, 0), "—");
rows[0].pj = 3;
assert.deepEqual(ranks(rows), [1, 1, 3, 3, 5]);
rows[0].pj = 4;
assert.deepEqual(ranks(rows), [1, 2, 2, 2, 5]);
rows[1].partial = "g";
assert.deepEqual(ranks(rows), [1, 1, 1, 1, 5]);
rows[1].pj = 0;
assert.equal(podium(rows, "g", true).invalid.length, 1);
const cut = Array.from({ length: 11 }, (_, i) => ({
  key: String(i),
  g: 4,
  pj: 490 + i,
  partial: "",
}));
assert.equal(ranks(cut).length, 10);
cut[10].pj = 499;
assert.equal(ranks(cut).length, 11);
assert.equal(podium(cut, "g", false).lines.length, 11);
console.log(
  "PASS Sol, Luz, Leo, Mar, Ian, Vega, PJ tardíos, cobertura incompleta, 0 PJ, tasa exacta y corte real",
);
