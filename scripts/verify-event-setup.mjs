import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

async function moduleUrl(path, transform = (source) => source) {
  const source = await readFile(new URL(path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(transform(source), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  return "data:text/javascript;base64," + Buffer.from(outputText).toString("base64");
}

const events = await moduleUrl("../src/lib/events.ts");
const { eventSetupValues, validateEventSetup, plannedSetupIssues, tournamentProjection, parseEventSetup } =
  await import(await moduleUrl("../src/lib/event-setup.ts", (text) => text.replace('"./events"', JSON.stringify(events))));
const defaults = { ...eventSetupValues(), name: "Copa de prueba", starts_at: "2030-06-21T18:00" };
const validate = (change, old) => validateEventSetup({ ...defaults, ...change }, old);
for (const [capacity, format, qualified, rounds] of [
  [8, "quarters", 8, 4], [10, "quarters", 8, 4], [12, "quarters", 8, 4],
  [16, "round16", 16, 6], [24, "repechage", 24, 8], [32, "round32", 32, 8],
]) {
  const form = { ...defaults, capacity: String(capacity), format };
  assert.deepEqual(validateEventSetup(form), []);
  const preview = tournamentProjection(form);
  assert.equal(preview.qualified, qualified);
  assert.equal(preview.eliminated, capacity - qualified);
  assert.equal(preview.perRound, capacity / 2);
  assert.equal(preview.rounds, rounds);
  assert.equal(preview.matches, capacity * rounds / 2);
  assert.equal(preview.knockoutMatches, qualified - 1);
  assert.equal(tournamentProjection({ ...form, league_mode: "round_robin" }).matches, capacity * (capacity - 1) / 2);
}
for (const capacity of ["7", "9", "11", "-4", "10.5", "2147483648", "50"]) {
  assert.equal(validate({ capacity })[0].field, "capacity");
}
assert.match(validate({ capacity: "9" })[0].message, /8 o 10/);
assert.match(validate({ capacity: "11" })[0].message, /10 o 12/);
assert.equal(validate({ format: "round16" })[0].field, "format");
assert.equal(validate({ format: "round16", capacity: "18", eliminate_after_league: "no" })[0].field, "eliminate_after_league");
assert.equal(validate({ rivals: "8" })[0].field, "rivals");
assert.equal(validate({ starts_at: "2030-02-29T18:00" })[0].field, "starts_at");
assert.equal(validate({ ends_at: "2030-06-20T18:00" })[0].field, "ends_at");
assert.equal(validate({ interval_minutes: "0" })[0].field, "interval_minutes");
assert.equal(validate({ first_match_at: "2030-06-20T18:00" })[0].field, "first_match_at");
assert.equal(validate({ starters: "2", min_start: "3" })[0].field, "min_start");
assert.equal(validate({ starters: "4" })[0].field, "roster_max");
assert.equal(validate({ duration: "0" })[0].field, "duration");
assert.equal(validate({ mercy_margin: "0" })[0].field, "mercy_margin");
assert.equal(validate({ extra_time: "no" })[0].field, "golden_goal");
assert.equal(validate({ golden_goal: "no" })[0].field, "golden_goal");
for (const proposal of [
  { mercy: "no" }, { mercy_margin: "10" },
  { friendly_fire: "yes" }, { own_goals: "no" },
]) {
  assert.deepEqual(validate(proposal), []);
  assert.ok(plannedSetupIssues({ ...defaults, ...proposal }).length > 0);
}
assert.deepEqual(plannedSetupIssues({ ...defaults, starters: "11", roster_max: "50", duration: "9" }), []);
assert.equal(validate({ roster_max: "51" })[0].field, "roster_max");
assert.equal(validate({ rooms: "2", parallel_matches: "3" })[0].field, "parallel_matches");
assert.equal(parseEventSetup({ ...defaults, mercy: "no" }).mercy_margin, null);
assert.deepEqual(parseEventSetup(defaults).planned, {
  last_chance: null, friendly_fire: null, own_goals: null, goalkeeper_damage: null, items: null,
});
assert.equal(parseEventSetup({ ...defaults, last_chance: "yes", items: "no" }).planned.items, false);
assert.equal(parseEventSetup({ ...defaults, first_match_at: "2030-06-21T19:30" }).first_match_at, "2030-06-22T01:30:00.000Z");
console.log("PASS formats, parity, round-robin, projections, roster, rules, dependencies and Costa Rica time");
