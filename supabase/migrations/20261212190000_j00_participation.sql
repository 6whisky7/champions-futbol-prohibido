-- Opt-in only. Stable sporting IDs belong to the application, never to an array index.
create table cfp_private.j00_events (
 event_id uuid primary key references public.cfp_events(id), enabled boolean not null default true
);
create table cfp_private.j00_ids (
 team uuid primary key references cfp_private.applications(id) on delete cascade,
 ids uuid[] not null
);
create table cfp_private.j00_attempts (
 id uuid primary key, event_id uuid not null references public.cfp_events(id), match_id uuid not null,
 kickoff timestamptz not null, source_key text not null, roster jsonb not null,
 timeline jsonb not null, rev int not null default 1 check(rev>0),
 outcome text not null default 'open' check(outcome in ('open','finished','cancelled','void','administrative')),
 end_ms bigint check(end_ms>=0), unique(event_id,match_id,kickoff)
);
create unique index j00_open on cfp_private.j00_attempts(event_id,match_id) where outcome='open';
create table cfp_private.j00_changes (
 attempt uuid references cfp_private.j00_attempts(id), rev int not null,
 actor uuid not null, at_time timestamptz not null default clock_timestamp(),
 reason text not null check(char_length(trim(reason)) between 3 and 300),
 previous jsonb not null, primary key(attempt,rev)
);
alter table cfp_private.j00_events enable row level security;
alter table cfp_private.j00_ids enable row level security;
alter table cfp_private.j00_attempts enable row level security;
alter table cfp_private.j00_changes enable row level security;
revoke all on cfp_private.j00_events,cfp_private.j00_ids,cfp_private.j00_attempts,cfp_private.j00_changes from public,anon,authenticated;

create function cfp_private.j00_enable(e uuid, enabled_now boolean) returns void
language plpgsql set search_path='' as $$
begin
 perform 1 from public.cfp_events where id=e for update;
 if exists(select from cfp_private.j00_attempts where event_id=e and outcome='open') then
  raise exception 'Espera al cierre del partido antes de cambiar el piloto.';
 end if;
 insert into cfp_private.j00_events values(e,enabled_now)
 on conflict(event_id) do update set enabled=excluded.enabled;
 insert into cfp_private.j00_ids
 select id,array(select gen_random_uuid() from jsonb_array_elements(payload->'members'))
 from cfp_private.applications where event_id=e and anonymized_at is null on conflict do nothing;
end $$;

create function cfp_private.j00_roster_change() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 previous uuid[]; next_ids uuid[]:='{}'; origin int; member jsonb; n int:=0;
 origins jsonb:=nullif(current_setting('cfp.j00_origins',true),'')::jsonb;
begin
 if not exists(select from cfp_private.j00_events where event_id=new.event_id) then return new; end if;
 if new.anonymized_at is not null then
  delete from cfp_private.j00_ids where team=new.id;
  update cfp_private.j00_changes set reason='Rectificación archivada' where attempt in
    (select id from cfp_private.j00_attempts where event_id=new.event_id and new.id::text in (roster#>>'{home,id}',roster#>>'{away,id}'));
  update cfp_private.j00_attempts set roster=jsonb_set(roster,array[s.k,'members'],'[]')
   from (values('home'),('away')) s(k) where event_id=new.event_id and roster->s.k->>'id'=new.id::text;
  return new;
 end if;
 select ids into previous from cfp_private.j00_ids where team=new.id;
 for member in select value from jsonb_array_elements(new.payload->'members') loop
  origin:=null;
  if previous is not null then
   if origins->>'team'=new.id::text then
    origin:=(origins->'slots'->>n)::int;
   else
    select ord-1 into origin from jsonb_array_elements(old.payload->'members') with ordinality t(m,ord)
      where lower(m->>'roblox')=lower(member->>'roblox');
   end if;
   -- A different Roblox account needs fresh identity even if its slot was reused.
   if lower(old.payload->'members'->origin->>'roblox') is distinct from lower(member->>'roblox') then origin:=null; end if;
  end if;
  next_ids:=array_append(next_ids,coalesce(previous[origin+1],gen_random_uuid()));
  n:=n+1;
 end loop;
 insert into cfp_private.j00_ids values(new.id,next_ids) on conflict(team) do update set ids=excluded.ids;
 return new;
end $$;
create trigger cfp_j00_ids after insert or update of payload,anonymized_at on cfp_private.applications
 for each row execute function cfp_private.j00_roster_change();

-- Forward validated origins to the trigger inside the existing transaction.
-- Fail closed if a later migration has changed this specific update.
do $$
declare f text:=pg_get_functiondef('public.cfp_save_team_roster(uuid,uuid,uuid,jsonb,integer,jsonb,integer,uuid,text,boolean)'::regprocedure);
 needle text:='update cfp_private.applications set payload=next_payload,member_checks=next_checks,';
begin
 if strpos(f,needle)=0 then raise exception 'Revisar el contrato de plantillas'; end if;
 execute replace(f,needle,'perform set_config(''cfp.j00_origins'',jsonb_build_object(''team'',aid,''slots'',origins)::text,true); '||needle);
end $$;

create function cfp_private.j00_roster(e uuid, m jsonb) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('source',m->>'source_key','rules',cfp_private.registration_roster(ev.competition_setup))
 || coalesce((select jsonb_object_agg(case when a.id::text=m->>'home' then 'home' else 'away' end,
 jsonb_build_object('id',a.id,'revision',a.review_version,'name',a.payload->>'name','crest',a.payload->>'crest',
  'members',(select jsonb_agg(p||jsonb_build_object('id',i.ids[ord]) order by ord)
   from jsonb_array_elements(cfp_private.match_lineup_members(e,a.id,false)) with ordinality t(p,ord))))
 from cfp_private.applications a join cfp_private.j00_ids i on i.team=a.id
 where a.event_id=e and a.id in ((m->>'home')::uuid,(m->>'away')::uuid)
 and a.state='approved' and a.anonymized_at is null and not a.roster_review_pending),'{}'::jsonb)
 from public.cfp_events ev where ev.id=e
$$;

-- A frame is an interval boundary. Adjacent equal times retain their ordinal.
create function cfp_private.j00_initial(roster jsonb, picks jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare
 team text; item jsonb; p jsonb; selected jsonb; covered jsonb; out_doc jsonb:='{}';
 cap int:=(roster#>>'{rules,starters}')::int; subs int;
begin
 foreach team in array array['home','away'] loop
  p:=picks->team;
  selected:=p->'on'; covered:=p->'covered'; subs:=0;
  if roster->team is null or p->'revision' is distinct from roster->team->'revision'
    or p->'id' is distinct from roster->team->'id' then raise exception 'Cambió la plantilla o la revisión. Compara ambos equipos.'; end if;
  if jsonb_typeof(selected) is distinct from 'array' or jsonb_typeof(covered) is distinct from 'array'
    or jsonb_array_length(selected) not between (roster#>>'{rules,min_start}')::int and cap
    or (p->>'keeper' is not null and not selected @> jsonb_build_array(p->>'keeper'))
    or (select count(distinct value) from jsonb_array_elements(selected||covered))<>jsonb_array_length(selected||covered)
    then raise exception 'Revisa plazas, duplicados y portero.'; end if;
  for item in select value from jsonb_array_elements(selected||covered) loop
   if jsonb_typeof(item)<>'string' or not (roster->team->'members' @> jsonb_build_array(jsonb_build_object('id',item))) then
    raise exception 'Integrante no habilitado para este lado.';
   end if;
   if roster->team->'members' @> jsonb_build_array(jsonb_build_object('id',item,'role','Suplente')) then
    if covered @> jsonb_build_array(item) then raise exception 'El reemplazado debe ser titular.'; end if;
    subs:=subs+1;
   end if;
  end loop;
  if subs<>jsonb_array_length(covered) then raise exception 'Indica a quién cubre cada suplente.'; end if;
  out_doc:=out_doc||jsonb_build_object(team,jsonb_build_object('id',p->>'id','revision',p->'revision','on',selected,'covered',covered,
    'keeper',p->>'keeper','out','[]'::jsonb,'played',selected));
 end loop;
 return out_doc;
end $$;

create function cfp_private.j00_step(roster jsonb, state jsonb, action jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare
 side text:=action->>'side'; who text:=action->>'player'; op text:=action->>'op';
 team jsonb:=state->side; active jsonb:=team->'on'; missing jsonb:=team->'out';
 played jsonb:=team->'played'; keeper text:=team->>'keeper'; cap int:=(roster#>>'{rules,starters}')::int;
begin
 if team is null or (who is null and op is distinct from 'keeper') then raise exception 'Elige equipo y participante.'; end if;
 if op='keeper' and (who is null or active ? who) then keeper:=who;
 elsif op in ('exit','disconnect') and active ? who then
  active:=active-who;
  if keeper=who then keeper:=null; end if;
  if op='disconnect' then missing:=missing||jsonb_build_array(who); end if;
 elsif op='return' and missing ? who then
  active:=active||jsonb_build_array(who); missing:=missing-who;
 elsif op='late' and cap=3 and not (played ? who) and not (team->'covered' ? who)
   and roster->side->'members' @> jsonb_build_array(jsonb_build_object('id',who,'role','Titular')) then
  active:=active||jsonb_build_array(who); played:=played||jsonb_build_array(who);
 else raise exception 'Movimiento no permitido. Revisa quién juega, salió o fue reemplazado.'; end if;
 if jsonb_array_length(active)>cap then raise exception 'No quedan plazas disponibles.'; end if;
 return jsonb_set(state,array[side],team||jsonb_build_object('on',active,'keeper',keeper,'played',played,'out',missing));
end $$;

-- Replay immutable sporting facts, including a replacement action on correction.
create function cfp_private.j00_rebuild(roster jsonb, points jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare point jsonb; state jsonb; result jsonb:='[]';
begin
 for point in select value from jsonb_array_elements(points) loop
  state:=case when state is null then cfp_private.j00_initial(roster,point->'action')
    when point->'action'->>'op'='void' then state
    else cfp_private.j00_step(roster,state,point->'action') end;
  result:=result||jsonb_build_array(point||jsonb_build_object('state',state));
 end loop;
 return result;
end $$;

create function cfp_private.j00_clock_transition() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' or new.kickoff_at is distinct from old.kickoff_at then
  if exists(select from cfp_private.j00_events where event_id=new.event_id and enabled)
   and nullif(current_setting('cfp.j00_start',true),'') is distinct from new.match_id::text then
   raise exception 'Primero confirma la alineación del partido.';
  end if;
 elsif new.finished_at is not null and old.finished_at is null then
  update cfp_private.j00_attempts set end_ms=new.elapsed_ms,rev=rev+1,
   outcome=case when new.finish_reason='superseded' then 'void' else 'finished' end
   where event_id=new.event_id and match_id=new.match_id and outcome='open' and kickoff=new.kickoff_at;
 end if;
 return new;
end $$;
create trigger j00_clock_transition after insert or update on cfp_private.live_control
for each row execute function cfp_private.j00_clock_transition();

create function cfp_private.j00_resolution() returns trigger
language plpgsql security definer set search_path='' as $$
declare t timestamptz:=clock_timestamp();
begin
 if new.kind='sport' or (new.kind=old.kind and new.home is not distinct from old.home
   and new.away is not distinct from old.away and new.scheduled_at is not distinct from old.scheduled_at) then return new; end if;
 update cfp_private.j00_attempts j set rev=j.rev+1,
 outcome=case when j.kickoff>t then 'cancelled'
    when new.kind in ('pending','replay','postponed','blocked','null') then 'void' else 'administrative' end,
 end_ms=coalesce(j.end_ms,cfp_private.control_elapsed(c,t))
 from cfp_private.live_control c where j.event_id=new.event_id and j.match_id=new.id
 and c.event_id=j.event_id and c.match_id=j.match_id and c.kickoff_at=j.kickoff and j.outcome in ('open','finished');
 return new;
end $$;
create trigger j00_league_resolution after update on cfp_private.league_matches
for each row execute function cfp_private.j00_resolution();
create trigger j00_knockout_resolution after update on cfp_private.knockout_matches
for each row execute function cfp_private.j00_resolution();

create function cfp_private.j00_card(j cfp_private.j00_attempts, detail boolean) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('attempt',j.id,'rev',j.rev,'roster',j.roster,'kickoff',j.kickoff,
 'outcome',j.outcome,'end',j.end_ms,'state',j.timeline->-1->'state','initial',j.timeline->0->'state')
 || case when detail then jsonb_build_object('points',(select jsonb_agg(v-'state' order by ord)
 from jsonb_array_elements(j.timeline) with ordinality t(v,ord))) else '{}'::jsonb end
$$;
create function cfp_private.j00_session() returns text language sql stable set search_path='' as $$
 select md5(auth.uid()::text||coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'session_id','local'))
$$;

-- Only the owner projection receives the draft inputs and the session namespace.
create or replace function public.cfp_match_panel_snapshot(e uuid,mid uuid,admin boolean default false)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare feed jsonb; lineups jsonb; m jsonb; j cfp_private.j00_attempts; info jsonb;
begin
 admin:=coalesce(admin,false);
 if admin and not cfp_private.is_owner() then raise exception 'Acceso denegado'; end if;
 feed:=public.cfp_match_feed(e,'bracket');
 if feed is null then return null; end if;
 lineups:=cfp_private.match_detail_lineups(e,mid,admin);
 if lineups is null then return null; end if;
 if admin then
  select * into j from cfp_private.j00_attempts where event_id=e and match_id=mid order by kickoff desc limit 1;
  if j.outcome in ('open','finished','administrative') then info:=cfp_private.j00_card(j,true);
  elsif exists(select from cfp_private.j00_events where event_id=e and enabled) and not (lineups->>'historic')::boolean then
   select value into m from jsonb_array_elements(cfp_private.live_matches(e)) where value->>'id'=mid::text;
   info:=jsonb_build_object('roster',cfp_private.j00_roster(e,m),'rev',0);
  end if;
  lineups:=lineups||jsonb_build_object('j00',info,'scope',cfp_private.j00_session());
 elsif (lineups->>'historic')::boolean then
  select * into j from cfp_private.j00_attempts where event_id=e and match_id=mid order by kickoff desc limit 1;
  if j.outcome in ('open','finished') and j.kickoff<=statement_timestamp() then
   lineups:=lineups||jsonb_build_object('starters',(select jsonb_object_agg(k,
    (select coalesce(jsonb_agg(p->>'roblox'),'[]') from jsonb_array_elements(j.roster->k->'members') p
     where (j.timeline->0->'state'->k->'on') ? (p->>'id'))) from unnest(array['home','away']) k));
  end if;
 end if;
 return jsonb_build_object('competition',feed,'lineups',lineups);
end $$;

create or replace function public.cfp_live_read(e uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor_role text=cfp_private.live_actor(e);doc jsonb;
begin
 if actor_role is null then raise exception 'Acceso no asignado o revocado';end if;
 doc=cfp_private.live_public_doc(e);if doc is null then raise exception 'Publica el evento antes de usar LIVE';end if;
 if actor_role='owner' and cfp_private.is_owner() then
  doc:=doc||jsonb_build_object('scope',cfp_private.j00_session(),'squads',
   (select jsonb_object_agg(match_id,cfp_private.j00_card(j,false))
    from cfp_private.j00_attempts j where event_id=e and outcome='open'));
 end if;
 return doc||jsonb_build_object('role',actor_role);
end $$;

-- Point-in-time read. Never infer minutes from a registration or a countdown.
create function public.cfp_j00_at(e uuid,mid uuid,attempt uuid,ms bigint,seq int default 2147483647)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare j cfp_private.j00_attempts; point jsonb; c cfp_private.live_control;
begin
 if not cfp_private.is_owner() then raise exception 'Acceso denegado'; end if;
 select * into j from cfp_private.j00_attempts a where a.event_id=e and a.match_id=mid and a.id=attempt;
 if not found or j.kickoff>statement_timestamp() or j.outcome='cancelled' or ms is null or ms<0 then
  return '{"status":"unknown"}'; end if;
 select * into c from cfp_private.live_control where event_id=e and match_id=mid;
 if ms>coalesce(j.end_ms,cfp_private.control_elapsed(c,statement_timestamp())) then return '{"status":"unknown"}';end if;
 select v into point from jsonb_array_elements(j.timeline) with ordinality t(v,n)
 where ((v->>'ms')::bigint,n-1)<=(ms,seq) order by n desc limit 1;
 if point is null then return '{"status":"unknown"}';end if;
 return jsonb_build_object('status',j.outcome,'initial',j.timeline->0->'state','state',point->'state',
 'roster',j.roster,'rev',j.rev,'ended',coalesce(ms=j.end_ms,false));
end $$;

create function public.cfp_j00_receipt(e uuid,mid uuid,request_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not cfp_private.is_owner() then raise exception 'Acceso denegado'; end if;
 perform 1 from public.cfp_events where id=e for update;
 return (select result from cfp_private.live_control_receipts r where r.event_id=e
  and r.request_id=cfp_j00_receipt.request_id and command->>0=mid::text);
end $$;

create function public.cfp_j00_command(e uuid,mid uuid,expected integer,request_id uuid,p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 op text:=p->>'op'; m jsonb; roster jsonb; initial jsonb; point jsonb; s cfp_private.live_control;
 j cfp_private.j00_attempts; t timestamptz; elapsed bigint; target integer;
 cmd jsonb:=jsonb_build_array(mid,'j00',expected,encode(extensions.digest(p::text,'sha256'),'hex'));
 prior cfp_private.live_control_receipts; result jsonb;
begin
 if not cfp_private.is_owner() then raise exception 'Acceso denegado'; end if;
 if request_id is null or expected is null or expected<0 or mid is null or op is null or octet_length(p::text)>16000
  then raise exception 'Revisa los datos de participación.'; end if;
 perform 1 from public.cfp_events where id=e and status='published' for update;
 if not found then raise exception 'Edición no disponible.'; end if;
 select * into prior from cfp_private.live_control_receipts r where r.event_id=e and r.request_id=cfp_j00_command.request_id;
 if found then
  if prior.command<>cmd then raise exception 'Esta referencia ya se usó para otra acción.'; end if;
  return prior.result;
 end if;
 select value into m from jsonb_array_elements(cfp_private.live_matches(e)) where value->>'id'=mid::text;
 if m is null then raise exception 'Encuentro no disponible.'; end if;
 if op='start' then
  if not exists(select from cfp_private.j00_events where event_id=e and enabled)
    or m->>'source_key' is distinct from p->>'source' or p->'room' is distinct from 'true'::jsonb
    then raise exception 'Revisa la sala y la versión del partido.'; end if;
  if exists(select from cfp_private.j00_attempts where event_id=e and match_id=mid and outcome='open')
    then raise exception 'El partido cambió en otra pantalla. Compara la alineación.'; end if;
  roster:=cfp_private.j00_roster(e,m);
  initial:=cfp_private.j00_initial(roster,p);
  perform set_config('cfp.j00_start',mid::text,true);
  result:=public.cfp_control_match(e,mid,'start',expected,request_id,null);
  perform set_config('cfp.j00_start','',true);
  if result ? 'error' then return result; end if;
  insert into cfp_private.j00_attempts(id,event_id,match_id,kickoff,source_key,roster,timeline)
   values(request_id,e,mid,(result#>>'{control,kickoff_at}')::timestamptz,m->>'source_key',roster,
    jsonb_build_array(jsonb_build_object('ms',0,'period',1,'state',initial,'action',jsonb_build_object('op','start')||initial)));
  update cfp_private.live_control_receipts r set command=cmd where r.event_id=e and r.request_id=cfp_j00_command.request_id;
  return result;
 end if;
 select * into j from cfp_private.j00_attempts where event_id=e and match_id=mid and id=(p->>'attempt')::uuid for update;
 if not found or j.rev is distinct from (p->>'rev')::int or j.outcome not in ('open','finished') then
   raise exception 'El acta cambió. Compara los datos antes de continuar.'; end if;
 select * into s from cfp_private.live_control where event_id=e and match_id=mid;
 if s.revision is distinct from expected or s.kickoff_at is distinct from j.kickoff
    or (j.outcome='open' and (s.finished_at is not null or m->>'source_key'<>j.source_key)) then
  raise exception 'El reloj cambió en otra pantalla. Revisa la última lectura.';end if;
 t:=clock_timestamp();
 if op='cancel' and t<j.kickoff and j.outcome='open' then
  update cfp_private.j00_attempts set outcome='cancelled',end_ms=0,rev=rev+1 where id=j.id;
  update cfp_private.live_control set finished_at=t,finish_reason='superseded',source_key='cancelled:'||j.id,
    revision=revision+1 where event_id=e and match_id=mid returning * into s;
  result:=jsonb_build_object('now',t,'control',cfp_private.control_public(s,t));
  insert into cfp_private.live_control_receipts values(e,request_id,cmd,result);
  return result;
 end if;
 if t<j.kickoff then raise exception 'Espera al inicio efectivo.';end if;
 if op='correct' then
  target:=(p->>'seq')::int;
  if target is null or target<0 or target>=jsonb_array_length(j.timeline)
    or coalesce(char_length(trim(p->>'reason')),0) not between 3 and 300 then raise exception 'Indica el movimiento y el motivo de corrección.';end if;
  if target=0 and p#>>'{replacement,op}' is distinct from 'start' then raise exception 'Conserva el inicio.';end if;
  insert into cfp_private.j00_changes values(j.id,j.rev,auth.uid(),t,trim(p->>'reason'),j.timeline);
  j.timeline:=cfp_private.j00_rebuild(j.roster,jsonb_set(j.timeline,array[target::text,'action'],case when target=0 then
   jsonb_build_object('op','start')||cfp_private.j00_initial(j.roster,p->'replacement')
   else jsonb_build_object('op',p#>>'{replacement,op}','side',p#>>'{replacement,side}','player',p#>>'{replacement,player}') end));
 else
  if j.outcome<>'open' then raise exception 'El partido terminó. Utiliza la corrección con motivo.';end if;
  elapsed:=cfp_private.control_elapsed(s,t);
  if cfp_private.control_state(s,t)='awaiting_finish' then elapsed:=greatest(s.duration_ms,s.elapsed_ms);end if;
  point:=jsonb_build_object('action',jsonb_build_object('op',op,'side',p->>'side','player',p->>'player'),'ms',elapsed,'period',case when elapsed>=s.duration_ms then 2 else 1 end,
    'state',cfp_private.j00_step(j.roster,j.timeline->-1->'state',p));
  j.timeline:=j.timeline||jsonb_build_array(point);
 end if;
 update cfp_private.j00_attempts set timeline=j.timeline,rev=rev+1 where id=j.id;
 result:=jsonb_build_object('control',cfp_private.control_public(s,t),'now',t);
 insert into cfp_private.live_control_receipts values(e,request_id,cmd,result);
 return result;
end $$;

revoke all on function cfp_private.j00_enable(uuid,boolean),cfp_private.j00_roster_change(),
 cfp_private.j00_roster(uuid,jsonb),cfp_private.j00_initial(jsonb,jsonb),cfp_private.j00_step(jsonb,jsonb,jsonb),
 cfp_private.j00_rebuild(jsonb,jsonb),cfp_private.j00_clock_transition(),cfp_private.j00_resolution(),
 cfp_private.j00_card(cfp_private.j00_attempts,boolean),cfp_private.j00_session() from public,anon,authenticated;
revoke all on function public.cfp_j00_at(uuid,uuid,uuid,bigint,int),public.cfp_j00_receipt(uuid,uuid,uuid),
 public.cfp_j00_command(uuid,uuid,int,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.cfp_j00_at(uuid,uuid,uuid,bigint,int),public.cfp_j00_receipt(uuid,uuid,uuid),
 public.cfp_j00_command(uuid,uuid,int,uuid,jsonb) to authenticated;
