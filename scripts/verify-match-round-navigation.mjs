import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {randomBytes,randomUUID} from "node:crypto";
import {createRequire} from "node:module";
import path from "node:path";
import {chromium} from "playwright";

const stackPath=process.env.CFP_MATCH_NAV_STACK;
if(!stackPath)throw Error("Define CFP_MATCH_NAV_STACK con el archivo de la pila Supabase local.");
const config=Object.fromEntries((await fs.readFile(stackPath,"utf8")).split(/\r?\n/)
 .map(line=>/^([A-Z_]+)="?(.*?)"?$/.exec(line)).filter(Boolean).map(m=>[m[1],m[2]]));
const endpoint=new URL(config.API_URL);
const dbEndpoint=new URL(config.DB_URL);
assert.deepEqual([endpoint.hostname,endpoint.port,dbEndpoint.hostname,dbEndpoint.port],["127.0.0.1","55481","127.0.0.1","55482"]);
const pg=createRequire(path.join(path.dirname(stackPath),"package.json"))("pg");
const db=new pg.Client({connectionString:dbEndpoint.href});
await db.connect();
const ownerBefore=(await db.query("select email from cfp_private.owner_config where singleton")).rows[0];
const temporaryUsers=[];
const base="http://127.0.0.1:3246";
const anonymous=async(url)=>{const response=await globalThis.fetch(url); assert.equal(response.status,200,url);return response.json()};
const names=["Atlético Estelar","Boreal del Valle","Ceniza Azul","Desierto Verde","Estrella de Plata","Fénix del Oeste","Glaciar Naciente","Halcones Serranos",
 "Imperio Antiguo","Jaguares de Bronce","Kondor Central","Luna Serena","Mar del Norte","Neblina Austral","Órbita Blanca","Pinar Dorado"];
const report=[];
const pass=(line)=>{report.push(line);console.log("PASS",line)};
const auth=async(pathname,payload,admin=false,method="POST")=>{
 const apikey=admin?config.SERVICE_ROLE_KEY:config.ANON_KEY;
 const r=await globalThis.fetch(endpoint.origin+pathname,{method,headers:{apikey,Authorization:"Bearer "+apikey,"Content-Type":"application/json"},body:payload?JSON.stringify(payload):undefined});
 return {status:r.status,data:await r.json().catch(()=>null)};
};
async function user(){
 const email=randomUUID()+"@fixture.invalid",password=randomBytes(28).toString("hex");
 const created=await auth("/auth/v1/admin/users",{email,password,email_confirm:true},true);
 assert.equal(created.status,200);
 temporaryUsers.push(created.data.id);
 const token=await auth("/auth/v1/token?grant_type=password",{email,password});
 assert.equal(token.status,200);
 return {email,session:token.data};
}
function routes(e,id){return {admin:base+"/admin/partidos/"+id+"?evento="+e,public:base+"/eventos/"+e+"/partidos/"+id,feed:base+"/api/competicion/"+e+"?partido="+id}}
const tile=(page,id)=>page.locator(".round-match-card[href*='"+id+"']");
const links=(page)=>page.locator(".match-neighbors");
const timeline=(page)=>page.locator(".match-round-list");
const confirmButton=(page,name)=>page.getByRole("button",{name,exact:true});
async function selected(page,id){
 await page.locator(".round-match-card[aria-current=page][href*='"+id+"']").waitFor({timeout:10000});
 return true;
}
const clock=(e,id)=>db.query("select hg,ag,kickoff_at,finished_at from cfp_private.live_control where event_id=$1 and match_id=$2",[e,id]).then(r=>r.rows[0]);
const text=async(locator,regexp)=>{await locator.getByText(regexp).first().waitFor({timeout:12000});};
let browser;
try {
 const owner=await user(), outsider=await user();
 await db.query("update cfp_private.owner_config set email=$1 where singleton",[owner.email]);
 async function fixture(n){
  const e=randomUUID();
  await db.query("begin");
  try{
   await db.query("insert into public.cfp_events(id,name,starts_at,ends_at,capacity,format,status,registration_status,roster_locked,eliminate_after_league) values($1,$2,now()-interval '1 day',now()+interval '7 days',$3,$4,'published','closed',true,$5)",[e,"Navegación ficticia · "+n,n,n===16?"round16":"quarters",n===12]);
   for(const [i,name] of names.slice(0,n).entries()){
    const members=Array.from({length:4},(_,j)=>({roblox:"DemoRonda_"+i+"_"+j,tiktok:"privado.ronda."+i+"."+j}));
    await db.query("insert into cfp_private.applications(event_id,request_key,payload,state,captain_confirmed,requirements_checked,member_checks) values($1,gen_random_uuid(),$2,'approved',true,true,$3)",[e,{name,crest:String(i+1).padStart(2,"0"),captain:"0",members},JSON.stringify(members.map(()=>({follow:true,group:true,friend:true})))]);
   }
   await db.query("set local role authenticated");
   await db.query("select set_config('request.jwt.claim.sub',$1,true)",[owner.session.user.id]);
   await db.query("select public.cfp_league_preview($1)",[e]);
   await db.query("select public.cfp_league_action($1,'confirm',$2,0)",[e,{reason:"Evento aislado para navegación"}]);
   await db.query("commit");
   const rows=(await db.query("select id,round,game_order,home,away from cfp_private.league_matches where event_id=$1 order by round,game_order",[e])).rows;
   return {e,first:rows.filter(m=>m.round===1),other:rows.find(m=>m.round===2)};
  }catch(error){await db.query("rollback");throw error}
 }
 const setup=await fixture(8);
 const {e,first,other}=setup;
 const ids=first.map(m=>m.id);
 const [m1,m2,m3,m4]=ids;
 const start=new Date(Date.now()+3600_000).toISOString();
 const equal=new Date(Date.now()+5400_000).toISOString();
 await db.query("update cfp_private.league_matches set scheduled_at=$2,kind='sport',hg=3,ag=1 where id=$1",[m1,start]);
 await db.query("update cfp_private.league_matches set scheduled_at=$2 where id=any($1::uuid[])",[[m2,m3],equal]);
 await db.query("update cfp_private.league_matches set scheduled_at=$2,kind='absence_away',hg=3,ag=0 where id=$1",[other.id,start]);
 browser=await chromium.launch({channel:"msedge"});
 const ownerCtx=await browser.newContext({viewport:{width:1440,height:940}});
 const visitorCtx=await browser.newContext({viewport:{width:1440,height:940},timezoneId:"Europe/Madrid"});
 const mobileCtx=await browser.newContext({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
 const outsiderCtx=await browser.newContext();
 for(const ctx of [ownerCtx,visitorCtx,mobileCtx,outsiderCtx]) await ctx.route(url=>url.hostname.endsWith(".supabase.co"),route=>route.abort());
 for(const [ctx,account] of [[ownerCtx,owner],[outsiderCtx,outsider]]) await ctx.addCookies([{name:"sb-cvenqmszdmhqaeokzbnz-auth-token",value:"base64-"+Buffer.from(JSON.stringify(account.session)).toString("base64url"),url:base}]);
 const admin=await ownerCtx.newPage(),spectator=await visitorCtx.newPage(),mobile=await mobileCtx.newPage();
 const failures=[];
 for(const page of [admin,spectator,mobile]) page.on("pageerror",err=>failures.push(err.message));

 await spectator.goto(routes(e,m1).public);
 await links(spectator).getByRole("button",{name:"Anterior partido",exact:true}).waitFor();
 assert.equal(await links(spectator).getByRole("button",{name:"Anterior partido",exact:true}).isEnabled(),false);
 await text(tile(spectator,m1),/^Finalizado$/);
 await text(tile(spectator,m2),/^Próximo$/);
 await text(tile(spectator,m4),/Sin horario confirmado/);
 await text(tile(spectator,m2),/Europe\/Madrid/);
 assert.equal(await tile(spectator,m1).locator("img").count(),2);
 assert.equal(await timeline(spectator).locator("a").count(),4);
 assert.deepEqual((await anonymous(routes(e,m1).feed)).round.matches.map(m=>m.id),ids);
 await links(spectator).getByRole("link",{name:"Siguiente partido",exact:true}).click();
 await spectator.waitForURL(routes(e,m2).public);
 await links(spectator).getByRole("link",{name:"Anterior partido",exact:true}).click();
 await spectator.waitForURL(routes(e,m1).public);
 await tile(spectator,m4).click();
 await spectator.waitForURL(routes(e,m4).public);
 assert.equal(await links(spectator).getByRole("button",{name:"Siguiente partido",exact:true}).isEnabled(),false);
 await spectator.reload();
 assert.ok(await selected(spectator,m4));
 await spectator.goBack();
 await spectator.waitForURL(routes(e,m1).public,{timeout:10000});
 assert.ok(await selected(spectator,m1));
 await spectator.goForward();
 await spectator.waitForURL(routes(e,m4).public,{timeout:10000});
 assert.ok(await selected(spectator,m4));
 assert.equal(await tile(spectator,other.id).count(),0);
 pass("Navegación pública, extremos, selección, recarga, historial y límites de jornada; escudos, empate de horario y zona del dispositivo");

 await db.query("update cfp_private.league_matches set scheduled_at=$2,reprogrammed=true where id=$1",[m3,new Date(Date.now()+2700_000).toISOString()]);
 await text(tile(spectator,m3),/^Reprogramado$/);
 assert.deepEqual((await anonymous(routes(e,m4).feed)).round.matches.map(m=>m.id),[m3,m1,m2,m4]);
 await db.query("update cfp_private.league_matches set scheduled_at=$2,reprogrammed=false where id=$1",[m3,equal]);
 await spectator.goto(routes(e,other.id).public);
 await text(tile(spectator,other.id),/^Resolución administrativa$/);
 await spectator.goto(routes(e,m3).public);
 await mobile.goto(routes(e,m4).public);
 await admin.goto(routes(e,m2).admin);
 await confirmButton(admin,"Iniciar alineación").click();
 await admin.locator(".match-prepare").getByRole("button",{name:/^Local ·/}).click();
 const form=admin.locator(".team-roster-editor");
 const input=form.getByLabel("Usuario de Roblox",{exact:true}).first();
 const current=await input.inputValue();
 await input.fill(current+"X");
 await links(admin).getByRole("link",{name:"Siguiente partido",exact:true}).click();
 const guard=admin.getByRole("alertdialog");
 await guard.waitFor();
 await guard.getByRole("button",{name:"Continuar editando",exact:true}).click();
 assert.equal(await input.inputValue(),current+"X");
 await tile(admin,m4).click();
 await guard.getByRole("button",{name:"Descartar cambios y cambiar de partido",exact:true}).click();
 await admin.waitForURL(routes(e,m4).admin);
 assert.ok(await selected(admin,m4));
 const roster=(await db.query("select payload from cfp_private.applications where id=$1",[first[1].home])).rows[0].payload;
 assert.equal(roster.members[0].roblox,current);
 await tile(admin,m2).click();
 await admin.waitForURL(routes(e,m2).admin);
 await confirmButton(admin,"Iniciar alineación").click();
 await admin.locator(".match-prepare").getByRole("button",{name:/^Local ·/}).click();
 await form.waitFor();
 await links(admin).getByRole("link",{name:"Anterior partido",exact:true}).click();
 await admin.waitForURL(routes(e,m1).admin);
 assert.equal(await guard.count(),0);
 pass("Reprogramación actualizada, resultado administrativo, cancelación y descarte confirmados; editor limpio sin aviso ni escritura");

 await tile(admin,m2).click();
 await admin.waitForURL(routes(e,m2).admin);
 await confirmButton(admin,"Iniciar partido").click();
 await confirmButton(admin,"Confirmar inicio").click();
 await text(tile(spectator,m2),/^Cuenta regresiva$/);
 const beginning=await clock(e,m2);
 await tile(admin,m4).click();
 await admin.waitForURL(routes(e,m4).admin);
 await text(tile(admin,m2),/^En juego$/);
 assert.equal((await clock(e,m2)).kickoff_at.toISOString(),beginning.kickoff_at.toISOString());
 assert.ok(await selected(spectator,m3));
 assert.ok(await selected(mobile,m4));
 await tile(admin,m2).click();
 await admin.waitForURL(routes(e,m2).admin);
 await admin.getByRole("button",{name:/Añadir gol/}).first().click();
 const gameScore=(page,expression)=>tile(page,m2).locator(".round-match-score").getAttribute("aria-label").then(v=>assert.match(v,expression));
 await tile(spectator,m2).getByLabel("Marcador provisional: 1 a 0").waitFor({timeout:12000});
 await tile(mobile,m2).getByLabel("Marcador provisional: 1 a 0").waitFor({timeout:12000});
 await confirmButton(admin,"Pausar").click();
 await text(tile(spectator,m2),/^Pausado$/);
 await confirmButton(admin,"Reanudar").click();
 await text(tile(mobile,m2),/^En juego$/);
 await admin.getByRole("button",{name:/Añadir gol/}).last().click();
 await tile(mobile,m2).getByLabel("Marcador provisional: 1 a 1").waitFor({timeout:12000});
 await admin.getByRole("button",{name:/Restar gol/}).last().click();
 await tile(spectator,m2).getByLabel("Marcador provisional: 1 a 0").waitFor({timeout:12000});
 await admin.getByRole("button",{name:/Añadir gol/}).last().click();
 await tile(spectator,m2).getByLabel("Marcador provisional: 1 a 1").waitFor({timeout:12000});
 await db.query("update cfp_private.live_control set running_since=now()-interval '6 minutes' where event_id=$1 and match_id=$2",[e,m2]);
 await text(tile(mobile,m2),/^Tiempo adicional/);
 await admin.getByRole("button",{name:/Añadir gol/}).first().click();
 await text(tile(spectator,m2),/^Finalizado$/);
 await gameScore(spectator,/^Resultado oficial: 2 a 1$/);
 await text(tile(mobile,m2),/^Finalizado$/);
 assert.ok(await selected(spectator,m3));
 assert.ok(await selected(mobile,m4));
 const direct=await anonymous(routes(e,m3).feed);
 const standings=await anonymous(base+"/api/competicion/"+e+"?vista=competition");
 assert.deepEqual(direct.standings,standings.league.table);
 for(const player of [...direct.lineups.home,...direct.lineups.away])assert.deepEqual(Object.keys(player).sort(),["roblox","role"]);
 assert.doesNotMatch(JSON.stringify(direct.round),/tiktok|privado|review_version/);
 assert.equal((await outsiderCtx.request.get(base+"/api/live/"+e+"?partido="+m3)).status(),403);
 assert.equal((await spectator.request.get(base+"/api/live/"+e+"?partido="+m3)).status(),401);
 pass("Tres ventanas con sesión GoTrue real: reloj persistente, goles, correcciones, pausa, reanudación, adicional, resultado y privacidad");

 for(const page of [admin,spectator]){
  for(const width of [320,390,768,1366,1440]){
   await page.setViewportSize({width,height:940});
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false,String(width));
   const coords=await page.locator(".match-arena").evaluate(el=>[...el.children].filter(c=>c.matches("section,.match-arena-sidebar")).map(c=>c.getBoundingClientRect()).map(r=>({x:r.x,y:r.y,w:r.width})));
   assert.ok(width<1000?coords[1].y>coords[0].y:coords[1].x>coords[0].x);
  }
 }
 for(const n of [12,16]){
  const bigger=await fixture(n);
  const payload=await anonymous(routes(bigger.e,bigger.first[0].id).feed);
  assert.equal(payload.round.matches.length,n/2);
  await spectator.goto(routes(bigger.e,bigger.first[0].id).public);
  assert.equal(await timeline(spectator).locator("a").count(),n/2);
 }
 const ics=await globalThis.fetch(routes(e,m2).public+"/calendario");
 assert.equal(ics.status,200);
 assert.match(await ics.text(),/BEGIN:VEVENT/);
 const png=await globalThis.fetch(routes(e,m2).public+"/imagen");
 assert.equal(png.status,200);
 assert.match(png.headers.get("content-type"),/image\/png/);
 assert.deepEqual(failures,[]);
 pass("Cinco anchos sin desbordamiento, rondas de 4, 6 y 8, PNG e ICS, sin errores de aplicación");
}finally{
 await browser?.close();
 if(ownerBefore)await db.query("update cfp_private.owner_config set email=$1 where singleton",[ownerBefore.email]);
 for(const id of temporaryUsers)await auth("/auth/v1/admin/users/"+id,undefined,true,"DELETE");
 await db.end();
}
