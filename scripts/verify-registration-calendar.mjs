import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client, cfg, owner, rejects } from "./knockout-fixture.mjs";
import { ingressArgs, unwrapIngress } from "./local-ingress.mjs";

assert.match(cfg.database, /^cfp_fases_(3_4|5_6|7_8)_/);
const c = new Client(cfg);
await c.connect();
const setup = {
  version: 1, starters: 5, substitutes: 2, min_start: 4, roster_max: 7, duration: 7,
  mercy: true, mercy_margin: 4, extra_time: true, golden_goal: true,
  planned: {last_chance:null,friendly_fire:null,own_goals:null,goalkeeper_damage:null,items:null},
  league_mode:"reduced", rivals:4, first_match_at:null, interval_minutes:15,
  timezone:"America/Costa_Rica", rooms:2, parallel_matches:2, setup_minutes:3,
};
const start = "2034-06-22T02:00:00.000Z";
const mark = (offset) => new Date(Date.parse(start) + offset * 60_000).toISOString();
const value = async (db, sql, args) => (await db.query(sql, args)).rows[0]?.v;
const payload = (index, size, crest = index) => ({
  name: "Equipo " + String.fromCharCode(64 + index),
  crest: String(crest).padStart(2,"0"), captain:"0",
  members: Array.from({length:size},(_,i)=>({
    roblox:"Jugador_" + index + "_" + i, tiktok:"privado.liga."+index+"."+i, number:"11",
  })),
});
async function event(db, cap, config, open = true, format = "quarters") {
  return value(db,`insert into public.cfp_events(name,starts_at,ends_at,capacity,format,status,registration_status,roster_locked,competition_setup)
    values('Evento de pruebas 3 y 4',$1,'2034-06-28T02:00:00Z',$2,$3,'published',$4,$5,$6) returning id v`,
    [start,cap,format,open?"open":"closed",!open,config]);
}
const submit = async (db,e,p,k=randomUUID(),waiting=false) => unwrapIngress(await value(db,
  "select public.cfp_submit_application_secure($1,$2,$3,$4,$5,$6,$7,$8) v", ingressArgs([e,p,k,waiting])));
const read = (e) => value(c,"select public.cfp_league_read($1,true) v",[e]);
const applications = (e) => value(c,"select public.cfp_admin_applications($1) v",[e]);
const act = async (e,kind,p={}) => value(c,"select public.cfp_league_action($1,$2,$3,$4) v",
  [e,kind,{reason:"Prueba de calendario",...p},(await read(e)).revision]);
const schedule = (e,round,rows,revision,key=randomUUID()) => value(c,
  "select public.cfp_save_round_schedule($1,$2,$3,$4,$5,$6) v",
  [e,round,JSON.stringify(rows),revision,"Revisión de prueba",key]);
const review = (id,decision) => c.query("select public.cfp_review_application($1,$2,'Evidencia ficticia')",[id,decision]);
const edit = (e,id,p,version) => c.query("select public.cfp_edit_team($1,$2,$3,$4,'Corrección de prueba')",[e,id,p,version]);

try {
  await c.query("begin");
  const legacy = await event(c,8,null);
  const e = await event(c,12,setup);
  const big = await event(c,8,{...setup,starters:10,min_start:5,substitutes:40,roster_max:50});
  const ordinary = payload(1,4);
  const full = payload(2,7);
  full.captain = "4";
  await c.query("set local role anon");
  assert.equal((await submit(c,legacy,ordinary)).state,"pending");
  await rejects(c,()=>submit(c,e,payload(3,4)),/plantilla no coincide/);
  await rejects(c,()=>submit(c,e,{...full,captain:"5"}),/capitán entre los titulares/);
  const key = randomUUID();
  const receipt = await submit(c,e,full,key);
  assert.equal((await submit(c,e,full,key)).id,receipt.id);
  assert.equal((await submit(c,e,payload(5,5))).state,"pending");
  const duplicate = payload(3,5);
  duplicate.members[1].roblox = full.members[0].roblox.toUpperCase();
  await rejects(c,()=>submit(c,e,duplicate),/reserva activa/);
  await rejects(c,()=>submit(c,e,payload(4,5,2)),/escudo ya tiene/);
  assert.equal((await submit(c,e,payload(6,5,2),randomUUID(),true)).state,"waiting");
  const fifty = payload(7,50);
  fifty.members = fifty.members.map((member,i) => ({
    roblox: ("Roster_" + i).padEnd(20,"a"), tiktok: ("roster."+i+".").padEnd(24,"a"), number:member.number,
  }));
  assert.ok(Buffer.byteLength(JSON.stringify(fifty)) < 6000);
  assert.equal((await submit(c,big,fifty)).state,"pending");
  const publicly = await value(c,"select public.cfp_public_teams($1) v",[e]);
  assert.equal(publicly.find((p)=>p.id===receipt.id).members[5].role,"Suplente");
  assert.ok(!JSON.stringify(publicly).includes("privado.liga"));
  await rejects(c,()=>edit(e,receipt.id,full,0),/permission denied/);
  await c.query("reset role");
  await owner(c);
  await review(receipt.id,"confirm");
  for (let i=0;i<7;i++) for(const k of ["follow","group","friend"]) {
    if(i===6&&k==="group") continue;
    await c.query("select public.cfp_set_requirement($1,$2,$3,true,'Verificación ficticia')",[receipt.id,i,k]);
  }
  await rejects(c,()=>review(receipt.id,"approve"),/Acción no disponible/);
  await c.query("select public.cfp_set_requirement($1,6,'group',true,'La Chapizza verificada')",[receipt.id]);
  await review(receipt.id,"approve");
  await c.query("update public.cfp_events set registration_status='closed' where id=$1",[e]);
  await rejects(c,()=>c.query("update public.cfp_events set competition_setup=jsonb_set(competition_setup,'{starters}','4') where id=$1",[e]),/recibió solicitudes/);
  const original = (await applications(e)).find((p)=>p.id===receipt.id);
  await edit(e,receipt.id,{...full,name:"Club del Lago"},original.review_version);
  let updated = (await applications(e)).find((p)=>p.id===receipt.id);
  assert.equal(updated.state,"approved");
  assert.equal(updated.history[0].before_payload.name,full.name);
  assert.equal(updated.history[0].after_payload.name,"Club del Lago");
  assert.ok(updated.history[0].actor);
  await rejects(c,()=>edit(e,receipt.id,full,original.review_version),/otra pestaña/);
  const replacement = { ...updated.payload, members: [...updated.payload.members] };
  replacement.members[5] = {roblox:"Reemplazo_6",tiktok:"reemplazo.seis"};
  await edit(e,receipt.id,replacement,updated.review_version);
  updated = (await applications(e)).find((p)=>p.id===receipt.id);
  assert.equal(updated.state,"pending");
  assert.equal(updated.member_checks[5].group,false);
  assert.equal(updated.member_checks[4].group,true);
  assert.equal(await value(c,"select registration_status v from public.cfp_events where id=$1",[e]),"closed");
  await review(receipt.id,"reject");
  await c.query("rollback");
  console.log("PASS signed 3+1, 5+2, optional substitutes, 50 members, duplicate users/crests, private handles, La Chapizza, closed edits and stale versions");

  await c.query("begin");
  const n = await event(c,8,setup,false);
  for(let i=1;i<=8;i++){
    await c.query("insert into cfp_private.applications(event_id,request_key,payload,state,captain_confirmed,requirements_checked) values($1,gen_random_uuid(),$2,'approved',true,true)",[n,payload(i,5)]);
  }
  await owner(c);
  await c.query("select public.cfp_league_preview($1)",[n]);
  const [team] = await applications(n);
  await edit(n,team.id,{...team.payload,name:"Nombre actualizado"},team.review_version);
  const stale = await read(n);
  assert.equal(stale.source_stale,true);
  await rejects(c,()=>act(n,"confirm"),/Regenera/);
  await act(n,"regenerate");
  assert.equal((await read(n)).source_stale,false);
  await act(n,"confirm");
  await rejects(c,()=>edit(n,team.id,team.payload,team.review_version+1),/fijó sus participantes/);
  const doc = await read(n);
  assert.equal(doc.matches.length,16);
  const round = doc.matches.filter((m)=>m.round===1);
  const spaces = round.map((m,i)=>({id:m.id,date:mark(Math.floor(i/2)*15),room:(i%2)+1}));
  const repeatedRoom = spaces.map((r)=>({...r,room:1}));
  await rejects(c,()=>schedule(n,1,repeatedRoom,doc.revision),/sala 1 está ocupada/);
  const tight = spaces.map((r,i)=>i===2?{...r,date:mark(11)}:r);
  await rejects(c,()=>schedule(n,1,tight,doc.revision),/al menos 15 minutos/);
  const outside = spaces.map((r,i)=>i===2?{...r,date:mark(-1)}:r);
  await rejects(c,()=>schedule(n,1,outside,doc.revision),/dentro de las fechas/);
  assert.equal((await read(n)).matches.filter((m)=>m.scheduled_at).length,0);
  const receiptKey = randomUUID();
  assert.equal((await schedule(n,1,spaces,doc.revision,receiptKey)).saved.length,4);
  assert.equal((await schedule(n,1,spaces,doc.revision,receiptKey)).replayed,true);
  assert.equal((await read(n)).matches.find((m)=>m.id===round[0].id).slot_minutes,10);
  const revision = (await read(n)).revision;
  const other = doc.matches.find((m)=>m.round===2 && [m.home,m.away].includes(round[0].home));
  await rejects(c,()=>schedule(n,2,{single:true,matches:[{id:other.id,date:mark(0),room:2}]},revision),/Un equipo ya tiene/);
  assert.equal((await schedule(n,1,{single:true,matches:[{...spaces[0],date:mark(45)}]},revision)).saved.length,1);
  let shifted = (await read(n)).matches.find((m)=>m.id===round[0].id);
  assert.equal(shifted.reprogrammed,true);
  assert.equal(Date.parse(shifted.scheduled_at),Date.parse(mark(45)));
  await act(n,"match",{id:shifted.id,kind:"sport",hg:7,ag:3,scheduled_at:shifted.scheduled_at});
  shifted = (await read(n)).matches.find((m)=>m.id===round[0].id);
  await rejects(c,()=>schedule(n,1,{single:true,matches:[{...spaces[0],date:mark(60)}]},revision+2),/partido sin resolver/);
  assert.equal(shifted.hg,7);
  await c.query("rollback");
  console.log("PASS preview invalidation, frozen roster, two rooms, duration and preparation, bounds, overlap, atomic replays and reprogramming");

  await c.query("begin");
  const twelve = await event(c,12,setup);
  const ids = [];
  await c.query("set local role anon");
  for (let i=1;i<=12;i++) ids.push((await submit(c,twelve,payload(i,i%2 ? 5 : 7))).id);
  await owner(c);
  for (const id of ids) {
    await review(id,"confirm");
    await review(id,"requirements");
    await review(id,"approve");
  }
  await c.query("update public.cfp_events set registration_status='closed' where id=$1",[twelve]);
  await c.query("select public.cfp_league_preview($1)",[twelve]);
  await act(twelve,"confirm");
  const integrated = await read(twelve);
  assert.deepEqual(integrated.teams.map((team)=>team.id).sort(),[...ids].sort());
  assert.equal(integrated.qualified,8);
  assert.equal(integrated.rounds,4);
  assert.equal(integrated.matches.length,24);
  for (const team of integrated.teams) {
    assert.equal(integrated.matches.filter((m)=>m.home===team.id || m.away===team.id).length,4);
  }
  await c.query("rollback");
  console.log("PASS 12 signed teams approved, 4 rounds of 6, 8 qualify and 4 eliminated in projection");
} finally {
  await c.query("rollback");
  await c.end();
}
