-- The match clock stores transitions. Time is derived from PostgreSQL instants.
create table cfp_private.live_control (
 event_id uuid not null references public.cfp_events(id),
 match_id uuid not null,
 source_key text not null,
 phase text not null check(phase in ('league','knockout')),
 home uuid not null, away uuid not null,
 kickoff_at timestamptz not null,
 running_since timestamptz not null,
 elapsed_ms bigint not null default 0 check(elapsed_ms>=0),
 duration_ms bigint not null check(duration_ms>0),
 paused boolean not null default false,
 last_chance boolean not null default false,
 hg integer not null default 0 check(hg>=0), ag integer not null default 0 check(ag>=0),
 revision integer not null check(revision>0),
 started_by uuid not null,
 finished_at timestamptz,
 finish_reason text,
 primary key(event_id,match_id)
);
create index live_control_auto_due on cfp_private.live_control(running_since) where finished_at is null and last_chance and not paused;
alter table cfp_private.live_control enable row level security;
revoke all on cfp_private.live_control from public,anon,authenticated;

create table cfp_private.live_control_receipts(
 event_id uuid not null references public.cfp_events(id),
 request_id uuid not null,
 command jsonb not null,
 result jsonb not null,
 primary key(event_id,request_id)
);
alter table cfp_private.live_control_receipts enable row level security;
revoke all on cfp_private.live_control_receipts from public,anon,authenticated;

create function cfp_private.control_elapsed(s cfp_private.live_control, at_time timestamptz) returns bigint
language sql immutable set search_path='' as $$
 select s.elapsed_ms + case when s.paused or s.finished_at is not null then 0
 else greatest(0,floor(extract(epoch from (at_time-s.running_since))*1000)::bigint) end;
$$;
revoke all on function cfp_private.control_elapsed(cfp_private.live_control,timestamptz) from public,anon,authenticated;

create function cfp_private.control_state(s cfp_private.live_control, at_time timestamptz) returns text
language sql immutable set search_path='' as $$
 select case
 when s.finished_at is not null then 'finished'
 when at_time<s.kickoff_at then 'countdown'
 when s.paused then 'paused'
 when cfp_private.control_elapsed(s,at_time)<s.duration_ms then 'playing'
 when s.hg=s.ag then 'golden_goal'
 when s.last_chance and abs(s.hg::bigint-s.ag)=1 then 'last_chance'
 else 'awaiting_finish' end;
$$;
revoke all on function cfp_private.control_state(cfp_private.live_control,timestamptz) from public,anon,authenticated;

create function cfp_private.control_public(s cfp_private.live_control, at_time timestamptz) returns jsonb
language sql immutable set search_path='' as $$
 select case when s.match_id is not null then jsonb_build_object(
 'revision',s.revision,'kickoff_at',s.kickoff_at,'running_since',s.running_since,
 'elapsed_ms',s.elapsed_ms,'duration_ms',s.duration_ms,'paused',s.paused,'last_chance',s.last_chance,
 'finished_at',s.finished_at,'finish_reason',s.finish_reason,'state',cfp_private.control_state(s,at_time),
 'hg',s.hg,'ag',s.ag) end;
$$;
revoke all on function cfp_private.control_public(cfp_private.live_control,timestamptz) from public,anon,authenticated;

create function cfp_private.control_running(e uuid,mid uuid) returns boolean
language sql stable set search_path='' as $$
 select exists(select 1 from cfp_private.live_control s
 cross join lateral jsonb_array_elements(cfp_private.live_matches(e)) m
 where s.event_id=e and s.match_id=mid and s.finished_at is null
 and m->>'id'=mid::text and s.source_key=m->>'source_key');
$$;
revoke all on function cfp_private.control_running(uuid,uuid) from public,anon,authenticated;

create or replace function cfp_private.league_action_core(e uuid,action text,p jsonb,expected int,actor uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare ev public.cfp_events; l cfp_private.leagues; m cfp_private.league_matches; reason text=trim(p->>'reason'); before_doc jsonb; new_kind text; h int; a int; ids text[]; key text; lot jsonb; standings jsonb; ready jsonb;
begin
 select * into ev from public.cfp_events where id=e for update;select * into l from cfp_private.leagues where event_id=e;
 if not found then raise exception 'Genera primero una revisión del calendario';end if;
 if action='confirm' and l.state in ('active','closed') then return jsonb_build_object('existing',true);end if;
 if expected is null or expected<0 or l.revision<>expected then raise exception 'La competición cambió en otra pestaña. Recarga antes de guardar.';end if;
 if coalesce(char_length(reason),0) not between 3 and 1000 then raise exception 'Indica un motivo de 3–1000 caracteres';end if;
 if l.state='closed' then raise exception 'Liguilla cerrada: clasificación conservada';end if;
 before_doc=to_jsonb(l)||jsonb_build_object('matches',cfp_private.effective_matches(e));
 if action='regenerate' and l.state='preview' then
  ready=cfp_private.league_ready(e);if not (ready->>'ready')::boolean then raise exception '%',ready->'reasons';end if;
  -- The new source is captured under the same event lock; old preview is retained in this audit.
  update cfp_private.leagues set state='preview' where event_id=e;
  delete from cfp_private.league_matches where event_id=e;
  perform cfp_private.regenerate_preview(e);
 elsif action='confirm' and l.state='preview' then
  ready=cfp_private.league_ready(e);if not (ready->>'ready')::boolean then raise exception '%',ready->'reasons';end if;
  if l.format<>ev.format or exists(select 1 from cfp_private.applications where event_id=e and state='approved' and not exists(select 1 from jsonb_array_elements(l.teams)t where t->>'id'=id::text)) or jsonb_array_length(l.teams)<>(ready->>'participants')::int then raise exception 'Participantes o formato cambiaron; revisa el borrador del sorteo.';end if;
  update cfp_private.leagues set state='active' where event_id=e;
 elsif l.state<>'active' then raise exception 'Confirma primero el calendario';
 elsif action='match' then
  select * into m from cfp_private.league_matches where id=(p->>'id')::uuid and event_id=e;
  if not found then raise exception 'Partido inexistente';end if;
  if exists(select 1 from jsonb_array_elements(l.teams)t where (t->>'dq')::boolean and t->>'id' in(m.home::text,m.away::text)) then raise exception 'Partido sustituido por descalificación';end if;
  new_kind=p->>'kind';h=coalesce((p->>'hg')::int,0);a=coalesce((p->>'ag')::int,0);
  if new_kind not in ('pending','postponed','sport','null','absence_home','absence_away','abandon_home','abandon_away','replay') or new_kind is null then raise exception 'Estado inválido';end if;
  if h<0 or a<0 or (new_kind='sport' and (h=a or abs(h::bigint-a::bigint)>4)) then raise exception 'Marcador inválido: ganador y diferencia máxima de cuatro, sin límite de cuatro goles totales.';end if;
  if new_kind<>'sport' then h=case when new_kind='absence_away' then 3 when new_kind='abandon_away' then 4 else 0 end;a=case when new_kind='absence_home' then 3 when new_kind='abandon_home' then 4 else 0 end;end if;
  update cfp_private.league_matches set kind=new_kind,hg=h,ag=a,scheduled_at=nullif(p->>'scheduled_at','')::timestamptz,version=version+1 where id=m.id;
  if m.kind<>new_kind or m.hg<>h or m.ag<>a then update cfp_private.leagues set lots='{}' where event_id=e;end if;
 elsif action='disqualify' then
  if not exists(select 1 from jsonb_array_elements(l.teams)t where t->>'id'=p->>'id' and not (t->>'dq')::boolean) then raise exception 'Equipo inexistente o ya descalificado';end if;
  update cfp_private.leagues set teams=(select jsonb_agg(case when t->>'id'=p->>'id' then t||'{"dq":true}'::jsonb else t end) from jsonb_array_elements(l.teams)t),lots='{}' where event_id=e;
 elsif action='lot' then
  if exists(select 1 from jsonb_array_elements(cfp_private.effective_matches(e))mx where mx->>'kind' in ('pending','postponed','replay')) then raise exception 'Resuelve todos los partidos antes del sorteo final';end if;
  key=p->>'key';standings=cfp_private.league_table(e);
  if not exists(select 1 from jsonb_array_elements(standings)t where t->>'tie_key'=key and (t->>'tie_pending')::boolean) then raise exception 'Ese empate ya no está pendiente';end if;
  select jsonb_agg(v order by extensions.gen_random_bytes(24)) into lot from unnest(string_to_array(key,','))v;
  update cfp_private.leagues set lots=jsonb_set(lots,array[key],lot) where event_id=e;
 elsif action='close' then
  if exists(select 1 from jsonb_array_elements(cfp_private.effective_matches(e))mx where mx->>'kind' in ('pending','postponed','replay')) then raise exception 'Faltan encuentros por resolver';end if;
  standings=cfp_private.league_table(e);if exists(select 1 from jsonb_array_elements(standings)t where coalesce((t->>'tie_pending')::boolean,false)) then raise exception 'Faltan sorteos de desempate';end if;
  update cfp_private.leagues set state='closed',final_table=standings where event_id=e;
 else raise exception 'Acción no disponible';end if;
 update cfp_private.leagues set revision=revision+1 where event_id=e;
 insert into cfp_private.league_history(event_id,actor,action,reason,before_value,after_value) values(e,actor,action,reason,before_doc-'history',(select to_jsonb(z)||jsonb_build_object('matches',cfp_private.effective_matches(e)) from cfp_private.leagues z where z.event_id=e));
 return jsonb_build_object('saved',true);
end;$$;

create or replace function cfp_private.knockout_action_core(e uuid,action text,p jsonb,expected int,actor uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare k cfp_private.knockouts;m cfp_private.knockout_matches;f cfp_private.knockout_matches;before_doc jsonb;reason text=trim(p->>'reason');typ text;w uuid;lo uuid;h int;a int;champ jsonb;runner jsonb;
begin
 perform 1 from public.cfp_events where id=e for update;select * into k from cfp_private.knockouts where event_id=e;
 if not found then raise exception 'Genera primero la revisión del cuadro';end if;
 if action='confirm' and k.state in ('active','finished') then return jsonb_build_object('existing',true);end if;
 if expected is null or expected<0 or k.revision<>expected then raise exception 'El cuadro cambió en otra pestaña. Recarga antes de guardar.';end if;
 if coalesce(char_length(reason),0) not between 3 and 1000 then raise exception 'Indica un motivo de 3–1000 caracteres';end if;
 if k.state='finished' then raise exception 'Evento terminado: campeón conservado. Los casos posteriores requieren una decisión aún no definida.';end if;
 before_doc=cfp_private.knockout_snapshot(e);
 if action='confirm' and k.state='preview' then
  if not exists(select 1 from cfp_private.leagues where event_id=e and state='closed' and final_table=k.origin_table and format=k.format) then raise exception 'La clasificación de origen cambió';end if;
  update cfp_private.knockouts set state='active' where event_id=e;
 elsif k.state<>'active' then raise exception 'Confirma primero el cuadro';
 elsif action='schedule' then
  update cfp_private.knockout_matches set scheduled_at=nullif(p->>'scheduled_at','')::timestamptz where event_id=e and id=(p->>'id')::uuid;
  if not found then raise exception 'Encuentro inexistente';end if;
 elsif action in ('match','reset','double_absence') then
  select * into m from cfp_private.knockout_matches where id=(p->>'id')::uuid and event_id=e;
  if not found then raise exception 'Encuentro inexistente';end if;
  if action='reset' then update cfp_private.knockout_matches set kind='pending',hg=null,ag=null,winner=null,loser=null where id=m.id;
  elsif action='double_absence' then
   if m.home is null or m.away is null or m.kind in ('bye','void','blocked') then raise exception 'Faltan participantes habilitados';end if;
   if m.attempt=1 then update cfp_private.knockout_matches set attempt=2,kind='postponed',hg=null,ag=null,winner=null,loser=null,scheduled_at=null where id=m.id;
   else
    select (t->>'id')::uuid into w from jsonb_array_elements(k.teams)t where t->>'id' in(m.home::text,m.away::text) and not (t->>'dq')::boolean order by (t->>'seed')::int limit 1;
    if w is null then raise exception 'No hay ganador habilitado: pendiente de decisión administrativa';end if;
    update cfp_private.knockout_matches set kind='classification',hg=null,ag=null,winner=w,loser=case when w=m.home then m.away else m.home end where id=m.id;
   end if;
  else
   typ=p->>'kind';if typ is null or typ not in ('pending','postponed','sport','absence_home','absence_away','abandon_home','abandon_away','replay') then raise exception 'Decisión inválida';end if;
   h=null; a=null;w=null;lo=null;
   if typ not in ('pending','postponed','replay') then
    if m.home is null or m.away is null then raise exception 'Falta conocer un participante';end if;
    if typ='sport' then h=(p->>'hg')::int;a=(p->>'ag')::int;if h is null or a is null or h<0 or a<0 or h=a or abs(h::bigint-a::bigint)>4 then raise exception 'Marcador deportivo inválido: ganador, enteros no negativos y diferencia máxima de cuatro.';end if;
    else h=case when typ='absence_away' then 3 when typ='abandon_away' then 4 else 0 end;a=case when typ='absence_home' then 3 when typ='abandon_home' then 4 else 0 end;end if;
    w=case when h>a then m.home else m.away end;lo=case when w=m.home then m.away else m.home end;
    if exists(select 1 from jsonb_array_elements(k.teams)t where t->>'id'=w::text and (t->>'dq')::boolean) then raise exception 'Un equipo inhabilitado no puede avanzar';end if;
   end if;
   update cfp_private.knockout_matches set kind=typ,hg=h,ag=a,winner=w,loser=lo,scheduled_at=nullif(p->>'scheduled_at','')::timestamptz where id=m.id;
  end if;
  perform cfp_private.knockout_refresh(e);
 elsif action='ineligible' then
  if not exists(select 1 from jsonb_array_elements(k.teams)t where t->>'id'=p->>'id' and not (t->>'dq')::boolean) then raise exception 'Equipo inexistente o ya inhabilitado';end if;
  update cfp_private.knockouts set teams=(select jsonb_agg(case when t->>'id'=p->>'id' then t||'{"dq":true}' else t end) from jsonb_array_elements(k.teams)t) where event_id=e;
  perform cfp_private.knockout_refresh(e);
 elsif action='close' then
  select * into f from cfp_private.knockout_matches where event_id=e order by round desc,slot limit 1;
  if f.winner is null or f.kind not in ('sport','absence_home','absence_away','abandon_home','abandon_away','classification','bye') or exists(select 1 from jsonb_array_elements(k.teams)t where t->>'id'=f.winner::text and (t->>'dq')::boolean) then raise exception 'La final no tiene campeón habilitado. Pendiente de decisión administrativa.';end if;
  select t into champ from jsonb_array_elements(k.teams)t where t->>'id'=f.winner::text;select t into runner from jsonb_array_elements(k.teams)t where t->>'id'=f.loser::text;
  update cfp_private.knockouts set state='finished',champion=jsonb_build_object('team',champ,'runner_up',runner,'final',to_jsonb(f),'event_name',(select name from public.cfp_events where id=e),'closed_at',clock_timestamp()) where event_id=e;
 else raise exception 'Acción no disponible';end if;
 update cfp_private.knockouts set revision=revision+1 where event_id=e;
 insert into cfp_private.knockout_history(event_id,actor,action,reason,before_value,after_value) values(e,actor,action,reason,before_doc,cfp_private.knockout_snapshot(e));
 return jsonb_build_object('saved',true);
end;$$;

revoke all on function cfp_private.league_action_core(uuid,text,jsonb,integer,uuid) from public,anon,authenticated;
create or replace function public.cfp_league_action(e uuid,action text,p jsonb,expected int) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if not cfp_private.is_owner() then raise exception 'Acceso denegado'; end if;
 perform 1 from public.cfp_events where id=e for update;
 if action='match' and p->>'kind'='sport' and cfp_private.control_running(e,(p->>'id')::uuid) then
   raise exception 'Finaliza este partido en su panel de control en vivo.';
 end if;
 return cfp_private.league_action_core(e,action,p,expected,auth.uid());
end;
$$;

revoke all on function cfp_private.knockout_action_core(uuid,text,jsonb,integer,uuid) from public,anon,authenticated;
create or replace function public.cfp_knockout_action(e uuid,action text,p jsonb,expected int) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if not cfp_private.is_owner() then raise exception 'Acceso denegado'; end if;
 perform 1 from public.cfp_events where id=e for update;
 if action='match' and p->>'kind'='sport' and cfp_private.control_running(e,(p->>'id')::uuid) then
   raise exception 'Finaliza este partido en su panel de control en vivo.';
 end if;
 return cfp_private.knockout_action_core(e,action,p,expected,auth.uid());
end;
$$;


-- Automatic and manual finishes both use the existing competition operations.
create function cfp_private.control_finish(s cfp_private.live_control, source jsonb, at_time timestamptz,
  why text, actor_id uuid) returns cfp_private.live_control
language plpgsql set search_path='' as $$
declare
 args jsonb := jsonb_build_object('id',s.match_id,'kind','sport','hg',s.hg,'ag',s.ag,'scheduled_at',source->'scheduled_at','reason',why);
begin
 if s.hg=s.ag then raise exception 'El partido necesita un ganador.'; end if;
 if s.phase='league' then
   perform cfp_private.league_action_core(s.event_id,'match',args,(source->>'official_revision')::int,actor_id);
 else
   perform cfp_private.knockout_action_core(s.event_id,'match',args,(source->>'official_revision')::int,actor_id);
 end if;
 s.elapsed_ms:=cfp_private.control_elapsed(s,at_time);
 s.finished_at:=at_time;
 s.paused:=false;
 s.finish_reason:=why;
 return s;
end;
$$;
revoke all on function cfp_private.control_finish(cfp_private.live_control,jsonb,timestamptz,text,uuid) from public,anon,authenticated;

create function cfp_private.complete_match_clocks(e uuid) returns integer
language plpgsql security definer set search_path='' as $$
declare
 s cfp_private.live_control;
 prior cfp_private.live_control;
 m jsonb;
 effective_end timestamptz;
 ref timestamptz:=clock_timestamp();
 processed int:=0;
begin
 if not exists(select 1 from cfp_private.live_control w where w.event_id=e and w.finished_at is null
  and w.last_chance and not w.paused and abs(w.hg::bigint-w.ag)>=2
  and w.running_since+(w.duration_ms-w.elapsed_ms)*interval '1 millisecond'<=ref) then return 0; end if;
 perform 1 from public.cfp_events ev where ev.id=e and ev.status='published' for update;
 if not found then return 0; end if;
 ref:=clock_timestamp();
 for s in select * from cfp_private.live_control w where w.event_id=e and w.finished_at is null
   and w.last_chance and not w.paused and abs(w.hg::bigint-w.ag)>=2
   and w.running_since+(w.duration_ms-w.elapsed_ms)*interval '1 millisecond'<=ref
 loop
  prior:=s;
  select value into m from jsonb_array_elements(cfp_private.live_matches(e)) where value->>'id'=s.match_id::text;
  if m is null or s.source_key is distinct from m->>'source_key' then
    s.finished_at:=ref; s.finish_reason:='superseded';
  elsif s.elapsed_ms>=s.duration_ms then
    -- The lead reached two goals after regulation. The operator finishes explicitly.
    continue;
  else
    effective_end:=s.running_since+(s.duration_ms-s.elapsed_ms)*interval '1 millisecond';
    s:=cfp_private.control_finish(s,m,effective_end,'Fin reglamentario · Última oportunidad no aplicable por diferencia de goles',s.started_by);
  end if;
  s.revision:=s.revision+1;
  update cfp_private.live_control w set finished_at=s.finished_at,finish_reason=s.finish_reason,
    elapsed_ms=s.elapsed_ms,paused=s.paused,revision=s.revision where w.event_id=e and w.match_id=s.match_id;
  insert into cfp_private.live_history(event_id,match_id,actor,action,reason,before_value,after_value)
  values(e,s.match_id,null,'clock_auto',s.finish_reason,to_jsonb(prior),to_jsonb(s));
  processed:=processed+1;
 end loop;
 return processed;
end;
$$;
revoke all on function cfp_private.complete_match_clocks(uuid) from public,anon,authenticated;

create function cfp_private.process_match_clocks() returns integer language plpgsql security definer set search_path='' as $$
declare id uuid; processed int:=0;
begin
 for id in select distinct s.event_id from cfp_private.live_control s
   join public.cfp_events ev on ev.id=s.event_id and ev.status='published'
   where s.finished_at is null and s.last_chance and not s.paused and abs(s.hg::bigint-s.ag)>=2
   and s.elapsed_ms<s.duration_ms
   and s.running_since+(s.duration_ms-s.elapsed_ms)*interval '1 millisecond'<=clock_timestamp()
 loop
  begin
   processed:=processed+cfp_private.complete_match_clocks(id);
  exception when others then
   raise warning 'CFP clock job could not finish event % [%]',id,sqlstate;
  end;
 end loop;
 return processed;
end;
$$;
revoke all on function cfp_private.process_match_clocks() from public,anon,authenticated;

create function public.cfp_control_match(e uuid, mid uuid, op text, expected integer, key uuid, side text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 ev public.cfp_events;
 m jsonb;
 s cfp_private.live_control;
 prior cfp_private.live_control;
 receipt cfp_private.live_control_receipts;
 command jsonb;
 result jsonb;
 at_time timestamptz;
 stage text;
 elapsed_now bigint;
 why text;
begin
 if not cfp_private.is_owner() then raise exception 'Acceso denegado'; end if;
 if e is null or mid is null or key is null or expected is null or expected<0 or
    coalesce(op,'') not in ('start','pause','resume','add','subtract','finish') or
    (op in ('add','subtract') and coalesce(side,'') not in ('home','away')) then
   raise exception 'Revisa partido, versión y acción.';
 end if;
 select * into ev from public.cfp_events where id=e and status='published' for update;
 if not found then raise exception 'Publica el evento y selecciona un partido confirmado.'; end if;
 command:=jsonb_build_array(mid,op,expected,side);
 select * into receipt from cfp_private.live_control_receipts where event_id=e and request_id=key;
 if found then
  if receipt.command is distinct from command then raise exception 'Esta referencia ya se usó para otra acción.'; end if;
  return receipt.result;
 end if;
 -- A request near the deadline must observe the same determinate outcome as the worker.
 perform cfp_private.complete_match_clocks(e);
 at_time:=clock_timestamp();
 select value into m from jsonb_array_elements(cfp_private.live_matches(e)) where value->>'id'=mid::text;
 if m is null or not (m->>'active')::boolean or m->>'home' is null or m->>'away' is null or
    m->>'kind' not in ('pending','postponed','replay') then
   return jsonb_build_object('error','Este encuentro ya se resolvió o no está habilitado.');
 end if;
 select * into s from cfp_private.live_control where event_id=e and match_id=mid;
 prior:=s;
 if coalesce(s.revision,0)<>expected and not (op='start' and expected=0 and s.source_key is distinct from m->>'source_key') then
   return jsonb_build_object('error','El partido cambió en otra pantalla. Actualiza antes de continuar.');
 end if;
 if op='start' then
   if s.finished_at is null and s.source_key=m->>'source_key' then raise exception 'Este partido ya tiene un cronómetro.'; end if;
   if exists(select 1 from cfp_private.live_control w join lateral jsonb_array_elements(cfp_private.live_matches(e)) other
       on other->>'id'=w.match_id::text and other->>'source_key'=w.source_key
       where w.event_id=e and w.match_id<>mid and w.finished_at is null
       and (w.home::text in (m->>'home',m->>'away') or w.away::text in (m->>'home',m->>'away'))) then
     raise exception 'Uno de los equipos ya está jugando en este evento.';
   end if;
   insert into cfp_private.live_control(event_id,match_id,source_key,phase,home,away,kickoff_at,running_since,duration_ms,last_chance,revision,started_by)
   values(e,mid,m->>'source_key',m->>'phase',(m->>'home')::uuid,(m->>'away')::uuid,at_time+interval '10 seconds',
       at_time+interval '10 seconds',coalesce((ev.competition_setup->>'duration')::bigint,5)*60000,
       coalesce((ev.competition_setup->'planned'->>'last_chance')::boolean,false),coalesce(s.revision,0)+1,auth.uid())
   on conflict(event_id,match_id) do update set source_key=excluded.source_key,phase=excluded.phase,home=excluded.home,away=excluded.away,
    kickoff_at=excluded.kickoff_at,running_since=excluded.running_since,elapsed_ms=0,paused=false,hg=0,ag=0,duration_ms=excluded.duration_ms,
    last_chance=excluded.last_chance,revision=excluded.revision,started_by=excluded.started_by,finished_at=null,finish_reason=null
   returning * into s;
   why:='Inicio y cuenta regresiva';
 else
   if s.match_id is null or s.finished_at is not null or s.source_key is distinct from m->>'source_key' then
     raise exception 'Abre el cronómetro vigente del partido.';
   end if;
   stage:=cfp_private.control_state(s,at_time);
   elapsed_now:=cfp_private.control_elapsed(s,at_time);
   if stage='countdown' then raise exception 'Espera a que empiece el partido.'; end if;
   if op='pause' and stage in ('playing','golden_goal','last_chance') then
     s.elapsed_ms:=elapsed_now; s.paused:=true; why:='Pausa';
   elsif op='resume' and stage='paused' then
     s.running_since:=at_time; s.paused:=false; why:='Reanudación';
   elsif op in ('add','subtract') and (stage<>'paused' or op='subtract') then
     if op='subtract' and (case when side='home' then s.hg else s.ag end)=0 then raise exception 'El marcador no puede quedar en negativo.'; end if;
     if side='home' then s.hg:=s.hg+case when op='add' then 1 else -1 end;
     else s.ag:=s.ag+case when op='add' then 1 else -1 end; end if;
     why:=case when op='add' then 'Gol registrado' else 'Corrección de un gol' end;
     if abs(s.hg::bigint-s.ag)>=4 then
       s:=cfp_private.control_finish(s,m,at_time,'Misericordia · diferencia de cuatro goles',auth.uid());
     elsif stage='golden_goal' and op='add' then
       s:=cfp_private.control_finish(s,m,at_time,'Gol de oro',auth.uid());
     elsif elapsed_now>=s.duration_ms then
       s.elapsed_ms:=case when stage='awaiting_finish' then s.duration_ms else elapsed_now end;
       s.running_since:=at_time;
     end if;
   elsif op='finish' and stage in ('awaiting_finish','last_chance','paused') and elapsed_now>=s.duration_ms and s.hg<>s.ag then
     if stage='awaiting_finish' and elapsed_now>s.duration_ms then
       s.elapsed_ms:=greatest(s.elapsed_ms,s.duration_ms); s.running_since:=at_time;
     end if;
     why:='Finalización confirmada por el propietario';
     s:=cfp_private.control_finish(s,m,at_time,why,auth.uid());
   else
     raise exception 'La acción no está disponible en este momento. Un empate exige gol de oro.';
   end if;
   s.revision:=s.revision+1;
   update cfp_private.live_control w set hg=s.hg,ag=s.ag,revision=s.revision,elapsed_ms=s.elapsed_ms,
    running_since=s.running_since,paused=s.paused,finished_at=s.finished_at,finish_reason=s.finish_reason
   where w.event_id=e and w.match_id=mid;
 end if;
 insert into cfp_private.live_history(event_id,match_id,actor,action,reason,before_value,after_value)
 values(e,mid,auth.uid(),'clock_'||op,coalesce(s.finish_reason,why),to_jsonb(prior),to_jsonb(s));
 result:=jsonb_build_object('control',cfp_private.control_public(s,at_time),'now',at_time);
 insert into cfp_private.live_control_receipts(event_id,request_id,command,result) values(e,key,command,result);
 return result;
end;
$$;
revoke all on function public.cfp_control_match(uuid,uuid,text,integer,uuid,text) from public,anon;
grant execute on function public.cfp_control_match(uuid,uuid,text,integer,uuid,text) to authenticated;

create or replace function cfp_private.guard_competition_setup() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  cfg jsonb := new.competition_setup;
  k text;
  first_match timestamptz;
  legacy jsonb := '{"version":1,"starters":3,"substitutes":1,"min_start":2,"roster_max":4,"duration":5,
    "mercy":true,"mercy_margin":4,"extra_time":true,"golden_goal":true,
    "planned":{"last_chance":null,"friendly_fire":null,"own_goals":null,"goalkeeper_damage":null,"items":null},
    "league_mode":"reduced","rivals":null,"timezone":"America/Costa_Rica"}';
begin
  if new.capacity > 48 and (tg_op = 'INSERT' or new.capacity is distinct from old.capacity) then
    raise exception 'El catálogo permite un máximo de 48 equipos con escudo exclusivo.';
  end if;
  if tg_op = 'UPDATE' then
    if coalesce(new.competition_setup - 'first_match_at' - 'interval_minutes' - 'rooms' - 'parallel_matches' - 'setup_minutes', legacy)
       is distinct from coalesce(old.competition_setup - 'first_match_at' - 'interval_minutes' - 'rooms' - 'parallel_matches' - 'setup_minutes', legacy)
       and exists(select 1 from cfp_private.leagues where event_id = old.id and state <> 'preview') then
      raise exception 'La competición ya comenzó. Solo puedes editar las preferencias de horario.';
    end if;
    if old.competition_setup is not null and cfg is null then raise exception 'La configuración guardada no se puede borrar.'; end if;
  end if;
  if tg_op = 'UPDATE' and (
    select cfp_private.registration_roster(old.competition_setup) <> cfp_private.registration_roster(cfg)
  ) and exists(select 1 from cfp_private.applications where event_id = old.id) then
    raise exception 'La edición ya recibió solicitudes. Conserva su configuración de plantilla.';
  end if;
  if cfg is null then return new; end if;
  if jsonb_typeof(cfg) <> 'object' or cfg->'version' is distinct from '1'::jsonb
     or cfg->>'timezone' is distinct from 'America/Costa_Rica'
     or coalesce(cfg->>'league_mode', '') not in ('reduced', 'round_robin')
     or jsonb_typeof(cfg->'planned') is distinct from 'object' then
    raise exception 'Configuración de torneo inválida.';
  end if;
  if cfg - array['version', 'timezone', 'league_mode', 'planned', 'starters', 'substitutes', 'min_start',
    'roster_max', 'duration', 'interval_minutes', 'mercy', 'mercy_margin', 'extra_time', 'golden_goal', 'rivals', 'first_match_at', 'rooms', 'parallel_matches', 'setup_minutes'] <> '{}'::jsonb
    or (cfg->'planned') - array['last_chance', 'friendly_fire', 'own_goals', 'goalkeeper_damage', 'items'] <> '{}'::jsonb then
    raise exception 'Hay un ajuste que no pertenece a la configuración del torneo.';
  end if;
  foreach k in array array['starters', 'substitutes', 'min_start', 'roster_max', 'duration', 'interval_minutes'] loop
    if jsonb_typeof(cfg->k) is distinct from 'number' or (cfg->>k) !~ '^[0-9]{1,10}$'
       or (cfg->>k)::numeric > 2147483647 or (k <> 'substitutes' and (cfg->>k)::numeric = 0) then
      raise exception 'Usa números enteros válidos en la configuración.';
    end if;
  end loop;
  if (cfg->>'roster_max')::integer > 50 then
    raise exception 'El registro admite un máximo técnico de 50 integrantes.';
  end if;
  if (cfg->>'min_start')::integer > (cfg->>'starters')::integer
     or (cfg->>'starters')::bigint + (cfg->>'substitutes')::bigint > (cfg->>'roster_max')::integer then
    raise exception 'El mínimo, los titulares, los suplentes y el tamaño máximo de plantilla no coinciden.';
  end if;
  if jsonb_typeof(cfg->'mercy') is distinct from 'boolean'
     or cfg->'extra_time' is distinct from 'true'::jsonb or cfg->'golden_goal' is distinct from 'true'::jsonb then
    raise exception 'El formato requiere prórroga con gol de oro para resolver el empate.';
  end if;
  if (cfg->>'mercy')::boolean then
    if jsonb_typeof(cfg->'mercy_margin') is distinct from 'number'
       or (cfg->>'mercy_margin') !~ '^[0-9]{1,10}$' or (cfg->>'mercy_margin')::numeric not between 1 and 2147483647 then
      raise exception 'Indica una diferencia de goles entera y positiva.';
    end if;
  elsif cfg->'mercy_margin' is distinct from 'null'::jsonb then
    raise exception 'Una misericordia desactivada no tiene umbral.';
  end if;
  foreach k in array array['last_chance', 'friendly_fire', 'own_goals', 'goalkeeper_damage', 'items'] loop
    if coalesce(jsonb_typeof(cfg->'planned'->k), '') not in ('boolean', 'null') then
      raise exception 'Los ajustes de sala deben ser booleanos o quedar sin definir.';
    end if;
  end loop;
  if new.status = 'published' or new.registration_status = 'open' then
    if cfg->'mercy' <> 'true'::jsonb or cfg->'mercy_margin' <> '4'::jsonb
       or exists(select 1 from jsonb_each(cfg->'planned') p where p.key <> 'last_chance' and p.value <> 'null'::jsonb) then
      raise exception 'Para publicar, usa diferencia máxima de 4 y deja sin definir los ajustes de sala pendientes de soporte.';
    end if;
  end if;
  foreach k in array array['rooms','parallel_matches','setup_minutes'] loop
    if cfg ? k and (jsonb_typeof(cfg->k) is distinct from 'number' or (cfg->>k) !~ '^[0-9]{1,3}$') then
      raise exception 'Revisa salas, simultaneidad y preparación.';
    end if;
  end loop;
  if coalesce((cfg->>'rooms')::int,1) not between 1 and 24
     or coalesce((cfg->>'parallel_matches')::int,1) not between 1 and coalesce((cfg->>'rooms')::int,1)
     or coalesce((cfg->>'setup_minutes')::int,0) not between 0 and 180 then
    raise exception 'Usa entre 1 y 24 salas, simultáneos hasta el número de salas y de 0 a 180 minutos de preparación.';
  end if;
  if (cfg->>'interval_minutes')::int > 180 then raise exception 'Indica de 1 a 180 minutos entre inicios.'; end if;
  if cfg->'rivals' is distinct from 'null'::jsonb
    and (cfg->>'league_mode' <> 'reduced' or jsonb_typeof(cfg->'rivals') is distinct from 'number'
      or (cfg->>'rivals') !~ '^[0-9]{1,10}$' or (cfg->>'rivals')::numeric not between 1 and new.capacity - 1) then
    raise exception 'Cada equipo debe tener entre 1 rival y el cupo menos 1.';
  end if;
  if cfg->'first_match_at' is distinct from 'null'::jsonb then
    if jsonb_typeof(cfg->'first_match_at') is distinct from 'string' or (cfg->>'first_match_at') !~
      '^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](\.[0-9]{1,3})?Z$' then
      raise exception 'La primera jornada necesita un instante válido.';
    end if;
    first_match := (cfg->>'first_match_at')::timestamptz;
    if first_match < new.starts_at or (new.ends_at is not null and first_match > new.ends_at) then
      raise exception 'La primera jornada debe estar dentro de las fechas del evento.';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.cfp_live_save(e uuid,mid uuid,action text,p jsonb,expected integer) returns void language plpgsql security definer set search_path='' as $$
declare actor_role text=cfp_private.live_actor(e);m jsonb;w cfp_private.live_working;had boolean;h integer;a integer;called timestamptz;why text;
begin
 if actor_role is null then raise exception 'Acceso no asignado o revocado';end if;
 perform 1 from public.cfp_events where id=e for update;
 if cfp_private.control_running(e,mid) then raise exception 'Este partido se controla desde el panel con cronómetro.'; end if;
 select value into m from jsonb_array_elements(cfp_private.live_matches(e)) where value->>'id'=mid::text;
 if m is null or m->>'home' is null or m->>'away' is null or not (m->>'active')::boolean or m->>'kind' not in('pending','postponed','replay','blocked') then raise exception 'Este partido no admite marcador de trabajo';end if;
 if action is null or action not in('score','call','reset') or p is null or jsonb_typeof(p)<>'object' then raise exception 'Acción inválida';end if;
 if actor_role<>'owner' and action<>'score' then raise exception 'El ayudante solo puede editar el marcador de trabajo';end if;
 select * into w from cfp_private.live_working where event_id=e and match_id=mid for update;had=found;
 if expected is null or expected<>coalesce(w.revision,0) then raise exception 'Otro operador cambió el marcador. Actualiza antes de reintentar';end if;
 if action='score' and had and (w.needs_reset or w.source_key is distinct from m->>'source_key') then raise exception 'El partido cambió: el propietario debe preparar este intento';end if;
 why=p->>'reason';if why is null or char_length(trim(why)) not between 3 and 1000 then raise exception 'Indica un motivo de 3–1000 caracteres';end if;
 if action='score' then
  if jsonb_typeof(p->'hg') is distinct from 'number' or jsonb_typeof(p->'ag') is distinct from 'number' or p->>'hg' !~ '^[0-9]{1,2}$' or p->>'ag' !~ '^[0-9]{1,2}$' then raise exception 'Goles enteros de 0 a 99';end if;
  h=(p->>'hg')::integer;a=(p->>'ag')::integer;called=w.called_at;
 elsif action='call' then
  if p->'room_ready' is distinct from 'true'::jsonb then raise exception 'Confirma que convocaste con sala disponible';end if;
  h=0;a=0;called=clock_timestamp();
 else h=0;a=0;called=null;
 end if;
 insert into cfp_private.live_working(event_id,match_id,source_key,hg,ag,called_at,updated_by) values(e,mid,m->>'source_key',h,a,called,auth.uid()) on conflict(event_id,match_id) do update set source_key=excluded.source_key,needs_reset=false,hg=excluded.hg,ag=excluded.ag,called_at=excluded.called_at,revision=live_working.revision+1,updated_at=clock_timestamp(),updated_by=auth.uid();
 insert into cfp_private.live_history(event_id,match_id,actor,action,reason,before_value,after_value) values(e,mid,auth.uid(),action,why,case when had then to_jsonb(w) end,(select to_jsonb(x) from cfp_private.live_working x where event_id=e and match_id=mid));
end;$$;

create or replace function cfp_private.live_public_doc(e uuid) returns jsonb language plpgsql stable set search_path='' as $$
declare ev public.cfp_events;result jsonb;
begin
 select * into ev from public.cfp_events where id=e and status='published';if not found then return null;end if;
 select coalesce(jsonb_agg((m-'source_key')||jsonb_build_object('control',cfp_private.control_public(s,statement_timestamp()),'working',case when w.match_id is null then null else jsonb_build_object('revision',w.revision,'needs_reset',w.needs_reset or w.source_key is distinct from m->>'source_key','hg',case when not w.needs_reset and w.source_key=m->>'source_key' then w.hg end,'ag',case when not w.needs_reset and w.source_key=m->>'source_key' then w.ag end,'called_at',case when not w.needs_reset and w.source_key=m->>'source_key' then w.called_at end,'updated_at',w.updated_at) end)),'[]') into result from jsonb_array_elements(cfp_private.live_matches(e))m left join cfp_private.live_working w on w.event_id=e and w.match_id=(m->>'id')::uuid
 left join cfp_private.live_control s on s.event_id=e and s.match_id=(m->>'id')::uuid
 and ((s.finished_at is null and s.source_key=m->>'source_key') or
 (s.finished_at is not null and s.finish_reason<>'superseded' and m->>'kind'='sport' and s.home::text=m->>'home' and s.away::text=m->>'away'));
 return jsonb_build_object('event',jsonb_build_object('id',ev.id,'name',ev.name),'now',statement_timestamp(),'matches',result);
end;$$;

-- Production installations that have pg_cron run the same tested worker independently of any tab.
do $clock_job$
begin
 if exists(select 1 from pg_extension where extname='pg_cron') then
   perform cron.schedule('cfp-match-clocks','5 seconds','select cfp_private.process_match_clocks()');
 end if;
end;
$clock_job$;



-- Scheduling may revise future games while a clock is running, but cannot silently replace
-- the source revision under a match already in progress. Explicit incident decisions retain their existing path.
create or replace function cfp_private.keep_active_clock_schedule() returns trigger
language plpgsql set search_path='' as $$
begin
 if (new.scheduled_at is distinct from old.scheduled_at
     or to_jsonb(new)->'room' is distinct from to_jsonb(old)->'room'
     or to_jsonb(new)->'slot_minutes' is distinct from to_jsonb(old)->'slot_minutes') and new.kind=old.kind
    and cfp_private.control_running(old.event_id,old.id) then
   raise exception 'Este partido ya tiene un cronómetro; conserva su horario o registra primero una incidencia.';
 end if;
 return new;
end;
$$;
revoke all on function cfp_private.keep_active_clock_schedule() from public,anon,authenticated;

create trigger keep_live_league_schedule before update of scheduled_at,room,slot_minutes on cfp_private.league_matches
for each row execute function cfp_private.keep_active_clock_schedule();

create trigger keep_live_knockout_schedule before update of scheduled_at on cfp_private.knockout_matches
for each row execute function cfp_private.keep_active_clock_schedule();
