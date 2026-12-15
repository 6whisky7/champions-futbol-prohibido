import assert from "node:assert/strict";
import { outsideEvent } from "../src/lib/round-planning.ts";

const bounds = { starts: "2026-12-06T20:20:00-06:00", ends: "2026-12-06T21:00:00-06:00" };
assert.equal(outsideEvent("2026-12-07T02:19:59Z", bounds), true);
assert.equal(outsideEvent("2026-12-07T02:20:00Z", bounds), false);
assert.equal(outsideEvent("2026-12-07T03:00:00Z", bounds), false);
assert.equal(outsideEvent("2026-12-07T03:00:01Z", bounds), true);
assert.equal(outsideEvent("2026-12-09T03:00:00Z", { ...bounds, ends: null }), false);
assert.equal(outsideEvent("invalid", bounds), true);
console.log("PASS fechas inclusivas, desfase CR, límite abierto y valor inválido");
