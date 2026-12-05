import assert from "node:assert/strict";
import { createHmac, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { Client, cfg, owner, rejects } from "./knockout-fixture.mjs";
import { kickDeliveryRecent, parseKickStatus, verifyKickDelivery } from "../src/lib/kick-webhook.ts";

assert.match(cfg.database, /^cfp_fases_7_8_/);
const fixtures = {
  ...generateKeyPairSync("rsa",{ modulusLength:2048 }), channel:982137,
  time:Date.now(), secret:randomBytes(32).toString("hex"),
};
const iso = (minutes) => new Date(fixtures.time + minutes * 60000).toISOString();
const id = (number) => "01KJH8HGQKZFF4CR0YH269X" + String(number).padStart(3,"0");
const payload = (live, start, end = null, slug = "whiskyzc1", channel = fixtures.channel) =>
  ({ broadcaster:{ user_id:channel,channel_slug:slug }, is_live:live, started_at:iso(start), ended_at:end === null ? null : iso(end) });
const body = Buffer.from(JSON.stringify(payload(true,-30)));
const timestamp = iso(0);
const signed = sign("RSA-SHA256",Buffer.concat([Buffer.from(id(1)+"."+timestamp+"."),body]),fixtures.privateKey).toString("base64");
assert.equal(verifyKickDelivery(fixtures.publicKey,id(1),timestamp,body,signed),true);
assert.equal(verifyKickDelivery(fixtures.publicKey,id(2),timestamp,body,signed),false);
assert.equal(verifyKickDelivery(fixtures.publicKey,id(1),timestamp,Buffer.from("{}"),signed),false);
assert.equal(kickDeliveryRecent(iso(-11),fixtures.time),false);
assert.equal(kickDeliveryRecent(iso(0),fixtures.time),true);
assert.equal(parseKickStatus(payload(true,-30,null,"other_channel")),null);
assert.equal(parseKickStatus(payload(false,-30,-31)),null);
assert.equal(parseKickStatus(payload(false,-30,-29)).ended,iso(-29));

const db = new Client(cfg);
await db.connect();
const val = async (query,params=[]) => (await db.query(query,params)).rows[0]?.v;
const notice = () => val("select public.cfp_kick_notice() v");
const status = () => val("select public.cfp_kick_status_admin() v");
const deliver = (seq, snapshot, valid = true) => {
  const raw = JSON.stringify(snapshot), used = Math.floor(Date.now()/1000);
  const mac = createHmac("sha256",fixtures.secret).update(["kick-v1",id(seq),used,raw].join("\n")).digest("hex");
  return val("select public.cfp_kick_delivery($1,$2,$3,$4) v",[id(seq),used,raw,valid ? mac : "0".repeat(64)]);
};
try {
  await db.query("begin");
  await db.query("update cfp_private.ingress_config set signing_key=$1",[fixtures.secret]);
  await owner(db);
  await db.query("select public.cfp_kick_configure(false,null)");
  await db.query("select public.cfp_set_kick_notice(false)");
  assert.equal(await deliver(1,parseKickStatus(payload(true,-30))),"disabled");
  assert.equal(await notice(),null);
  await db.query("set local role anon");
  await rejects(db,status,/permission denied/);
  await rejects(db,() => val("select public.cfp_kick_configure(true,1) v"),/permission denied/);
  await owner(db);
  await db.query("select public.cfp_kick_configure(true,$1)",[fixtures.channel]);
  const first = parseKickStatus(payload(true,-30));
  assert.equal(await deliver(1,first,false),"invalid");
  assert.equal(await notice(),null);
  assert.equal(await deliver(1,first),"applied");
  assert.equal((await status()).online,true);
  const active = await notice();
  assert.ok(Date.parse(active)>fixtures.time);
  assert.equal(await deliver(1,first),"duplicate");
  assert.deepEqual(await notice(),active);
  assert.equal(await deliver(2,{...first,channel:fixtures.channel+1}),"wrong_channel");
  assert.equal(await deliver(3,parseKickStatus(payload(false,-50,-20))),"old");
  assert.deepEqual(await notice(),active);
  await db.query("select public.cfp_set_kick_notice(false)");
  assert.equal(await notice(),null);
  assert.equal(await deliver(4,parseKickStatus(payload(true,-25))),"applied");
  assert.ok(await notice());
  assert.equal(await deliver(5,parseKickStatus(payload(false,-25,-15))),"applied");
  assert.equal(await notice(),null);
  assert.equal(await deliver(6,parseKickStatus(payload(true,-25))),"old");
  const reconcile = (start, outcome) => val("select public.cfp_kick_reconcile($1,clock_timestamp(),$2,$3) v",[fixtures.channel,start,outcome]);
  assert.equal(await reconcile(iso(-10),"ok"),true);
  assert.ok(await notice());
  assert.equal(await reconcile(null,"api_error"),true);
  assert.ok(await notice());
  assert.equal((await status()).last_error,"api_error");
  assert.equal(await reconcile(null,"ok"),true);
  assert.equal(await notice(),null);
  await db.query("select public.cfp_kick_configure(false,null)");
  const manual = await val("select public.cfp_set_kick_notice(true) v");
  assert.deepEqual(await notice(),manual);
  await db.query("select public.cfp_set_kick_notice(false)");
  assert.equal(await notice(),null);
  await db.query("rollback");
  console.log("PASS Kick: RSA, firma inválida, canal, duplicados, orden, inicio, fin, conciliación, fallo y control manual.");
} finally {
  await db.query("rollback");
  await db.end();
}
