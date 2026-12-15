import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client, cfg, fixture, owner, rejects, read, act } from "./knockout-fixture.mjs";

assert.match(cfg.database, /^cfp_fases_7_8_/);
const client = new Client(cfg);
await client.connect();
const value = async (sql, params) => (await client.query(sql, params)).rows[0]?.v;
try {
  for (const [format, teams, labels] of [
    ["quarters", 8, [1, 2, 3]], ["round16", 16, [1, 2, 3, 4]],
    ["round32", 32, [1, 2, 3, 4, 5]], ["repechage", 24, [0, 1, 2, 3, 4]],
  ]) {
    await client.query("begin");
    const e = await fixture(client, format, teams);
    await owner(client);
    await value("select public.cfp_knockout_preview($1) v", [e]);
    const first = await read(client, e);
    assert.deepEqual([...new Set(first.matches.map((m) => m.round))], labels);
    assert.equal(await value("select public.cfp_knockout_read($1,false) v", [e]), null);
    const initialTime = Date.now() + 3600000;
    const date = (minutes) => new Date(initialTime + 60000 * minutes).toISOString();
    const early = first.matches.filter((m) => m.round === labels[0]);
    const firstRound = early.map((m, i) => ({ id: m.id, date: date(i * 15), tentative: false }));
    const reason = "Agenda controlada de prueba";
    const save = (revision, rows, key = randomUUID()) =>
      value("select public.cfp_save_knockout_schedule($1,$2,$3,$4,$5) v", [e, revision, JSON.stringify(rows), reason, key]);
    await client.query("reset role; set local role anon");
    await rejects(client, () => save(0, firstRound), /permission denied/);
    await client.query("set local role authenticated; select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true)");
    await rejects(client, () => save(0, firstRound), /Acceso denegado/);
    await owner(client);
    const key = randomUUID();
    assert.deepEqual(await save(0, firstRound, key), { revision: 1 });
    assert.deepEqual(await save(0, firstRound, key), { revision: 1 });
    await rejects(client, () => save(0, firstRound.slice(0, 1), key), /reintento/);
    await rejects(client, () => save(0, firstRound.slice(0, 1)), /cambió/);
    if (format === "quarters") {
      await client.query("reset role");
      await client.query("update public.cfp_events set ends_at=$2 where id=$1", [e, date(310)]);
      await owner(client);
      const semi = first.matches.find((match) => match.round === 2);
      await rejects(client, () => save(1, [{ id: semi.id, tentative: true, date: date(311) }]), /dentro de las fechas/);
      assert.equal((await read(client, e)).revision, 1);
    }
    const final = first.matches.at(-1);
    const tentative = { id: final.id, date: date(300), tentative: true };
    await rejects(client, () => save(1, [{ ...firstRound[0], date: firstRound[1].date }]), /se cruza/);
    await rejects(client, () => save(1, [firstRound[0], tentative]), /ronda/);
    await rejects(client, () => save(1, [{ ...tentative, tentative: false }]), /tentativo/);
    await rejects(client, () => save(1, [{ ...tentative, date: date(-90) }]), /dentro de las fechas/);
    assert.equal((await read(client, e)).revision, 1);
    assert.equal(Date.parse((await read(client, e)).matches[0].scheduled_at), initialTime);
    assert.deepEqual(await save(1, [tentative]), { revision: 2 });
    assert.equal(await value("select public.cfp_knockout_read($1,false) v", [e]), null);
    await act(client, e, "confirm");
    const before = await value("select public.cfp_knockout_read($1,false) v", [e]);
    assert.equal(before.matches.at(-1).schedule_tentative, true);
    assert.equal(before.history, undefined);
    const start = await value("select public.cfp_control_match($1,$2,'start',0,gen_random_uuid()) v", [e, early[0].id]);
    assert.equal(start.control.state, "countdown");
    await rejects(client, () => save(3, [{ ...firstRound[0], date: date(280) }]), /cronómetro/);
    assert.deepEqual(await save(3, [{ ...firstRound[1], date: date(280) }]), { revision: 4 });
    const after = await read(client, e);
    assert.equal(after.matches.find((m) => m.id === early[1].id).schedule_reprogrammed, true);
    assert.equal(after.history.filter((h) => h.action === "schedule_round").length, 3);
    const sportingFields = (match) => Object.fromEntries(Object.entries(match)
      .filter(([key]) => !["scheduled_at", "schedule_tentative", "schedule_reprogrammed"].includes(key)));
    assert.deepEqual(after.matches.map(sportingFields), before.matches.map(sportingFields));
    await act(client, e, "match", { id: early[1].id, kind: "sport", hg: 2, ag: 0, scheduled_at: date(280) });
    await rejects(client, () => save(5, [firstRound[1]]), /pendientes/);
    assert.ok((await read(client, e)).matches.find((m) => m.id === early[1].id).winner);
    await client.query("rollback");
    console.log("PASS programación, permisos, reintentos, conflictos, cronómetro y cuadro intacto · " + format);
  }
} finally {
  await client.query("rollback");
  await client.end();
}
