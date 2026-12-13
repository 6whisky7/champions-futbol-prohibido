-- J01-J04. Activation pins the rule to the attempt, never to a running clock.
create table cfp_private.stats_events(event_id uuid primary key references public.cfp_events(id));
create table cfp_private.stats_books(
 attempt uuid primary key references cfp_private.j00_attempts(id),
 rev integer not null default 0, goals jsonb not null default '[]',
 totals jsonb not null default '{}', mvp uuid
);
create table cfp_private.stats_audit(
 attempt uuid references cfp_private.stats_books(attempt), rev integer not null,
 actor uuid not null, recorded timestamptz not null default clock_timestamp(),
 operation text not null, reason text, prior jsonb not null, primary key(attempt,rev)
);
alter table cfp_private.stats_events enable row level security;
alter table cfp_private.stats_books enable row level security;
alter table cfp_private.stats_audit enable row level security;
revoke all on cfp_private.stats_events,cfp_private.stats_books,cfp_private.stats_audit from public,anon,authenticated;

create function cfp_private.stats_enable(e uuid, enabled_now boolean) returns void
language plpgsql set search_path='' as $$
begin
 perform 1 from public.cfp_events where id=e for update;
 if exists(select from cfp_private.live_control where event_id=e and finished_at is null)
 or exists(select from cfp_private.j00_attempts where event_id=e and outcome='open') then
 raise exception 'Espera al cierre de los partidos.'; end if;
 if enabled_now then
  perform cfp_private.j00_enable(e,true);
  insert into cfp_private.stats_events values(e) on conflict do nothing;
 else delete from cfp_private.stats_events where event_id=e;
 end if;
end $$;
create function cfp_private.stats_begin() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select from cfp_private.stats_events where event_id=new.event_id) then
  insert into cfp_private.stats_books(attempt) values(new.id);
 end if;
 return new;
end $$;
create trigger stats_begin after insert on cfp_private.j00_attempts for each row execute function cfp_private.stats_begin();

-- Preserve legacy readers and the original replay engine. Gate only new commands.
do $migration$
declare src text:=pg_get_functiondef('public.cfp_j00_command(uuid,uuid,integer,uuid,jsonb)'::regprocedure);
 needle text:='if op=''start'' then';
begin
 if strpos(src,needle)=0 then raise exception 'Contrato J00 desconocido';end if;
 execute replace(src,needle,$hook$
 if (exists(select from cfp_private.stats_events where event_id=e)
     or exists(select from cfp_private.stats_books where attempt::text=p->>'attempt'))
 and (op='keeper' or p#>>'{replacement,op}'='keeper' or
   coalesce(p#>>'{home,keeper}',p#>>'{away,keeper}',p#>>'{replacement,home,keeper}',p#>>'{replacement,away,keeper}') is not null)
 then raise exception 'No se designan posiciones para este encuentro.';end if;
 if op='start' then$hook$);
end $migration$;

-- The assignment is only a feasibility proof. Never store or publish hypothetical passes.
-- An alternating path can relocate an earlier demand to a less constrained goal.
create function cfp_private.stats_fit(available jsonb, demand text[]) returns boolean
language plpgsql immutable set search_path='' as $$
declare seats int:=jsonb_array_length(available); used_by int[]:=array_fill(0,array[seats]);
 parent int[]; via int[]; queue int[]; i int; pos int; u int; k int; free_slot int;
begin
 if cardinality(demand)>seats then return false; end if;
 for i in 1..cardinality(demand) loop
  queue:=array[i]; pos:=1; parent:='{}'; via:='{}'; free_slot:=null;
  while pos<=cardinality(queue) and free_slot is null loop
   u:=queue[pos];pos:=pos+1;
   for k in 1..seats loop
    if parent[k] is null and (available->(k-1)) ? demand[u] then
     parent[k]:=u;
     if used_by[k]=0 then free_slot:=k; exit; end if;
     via[used_by[k]]:=k;queue:=array_append(queue,used_by[k]);
    end if;
   end loop;
  end loop;
  if free_slot is null then return false;end if;
  while free_slot is not null loop
   u:=parent[free_slot]; used_by[free_slot]:=u;free_slot:=via[u];
  end loop;
 end loop;
 return true;
end $$;

create function cfp_private.stats_view(j cfp_private.j00_attempts,b cfp_private.stats_books)
returns jsonb language plpgsql immutable set search_path='' as $$
declare g jsonb; eligible jsonb; entries jsonb:='[]'; side text; conflict boolean;
 h int:=0; a int:=0; slots jsonb:='[]'; demand text[]:='{}'; counts jsonb:='{}'; player text;
 v jsonb; linked int; total int; warning text; bad boolean:=false;
 played jsonb:=(j.timeline->-1#>'{state,home,played}')||(j.timeline->-1#>'{state,away,played}');
begin
 for g in select value from jsonb_array_elements(b.goals) loop
  side:=g->>'side';
  if side='home' then h:=h+1;else a:=a+1;end if;
  -- Corrections replay the original ordinal, including equal-time changes.
  eligible:=j.timeline->((g->>'seq')::int)->'state'->side->'on';
  conflict:=coalesce(not (eligible ? (g->>'author')),false)
         or coalesce(not (eligible ? (g->>'assist')),false);
  if conflict then bad:=true; end if;
  if g->>'assist' is not null and not conflict then
   player:=g->>'assist';
   counts:=counts||jsonb_build_object(player,coalesce((counts->>player)::int,0)+1);
  elsif not conflict and not (g->>'none')::boolean then
   slots:=slots||jsonb_build_array(eligible-coalesce(g->>'author',''));
  end if;
  entries:=entries||jsonb_build_array(g||jsonb_build_object('eligible',eligible,'conflict',conflict,'hg',h,'ag',a));
 end loop;
 for player,v in select * from jsonb_each(b.totals) loop
  if not (played ? player) then warning:='Cambió la participación. Revisa TAB.';exit;end if;
  linked:=coalesce((counts->>player)::int,0);
  total:=coalesce((v->>'assists')::int,linked);
  if total<linked then warning:='Un total es menor que sus asistencias vinculadas.';exit;end if;
  if total-linked>jsonb_array_length(slots) then warning:='Faltan goles disponibles para esas asistencias.';exit;end if;
  demand:=demand||array_fill(player,array[total-linked]);
 end loop;
 if warning is null and not cfp_private.stats_fit(slots,demand) then
  warning:='Revisa los totales. No hay goles compatibles para todos los pases.';
 end if;
 if b.mvp is not null and not (played ? b.mvp::text) then warning:='El MVP ya no figura entre los participantes.';end if;
 return jsonb_build_object('attempt',j.id,'rev',b.rev,'presence',j.rev,'goals',entries,'totals',b.totals,
 'mvp',b.mvp,'warning',warning,'conflict',bad,'hg',h,'ag',a);
end $$;

create function cfp_private.stats_goal(s cfp_private.live_control, op text, side text, at_time timestamptz, ms bigint, stage text)
returns void language plpgsql set search_path='' as $$
declare j cfp_private.j00_attempts;b cfp_private.stats_books;g jsonb;idx int; target text:=nullif(current_setting('cfp.stats_remove',true),'');
begin
 select * into j from cfp_private.j00_attempts where match_id=s.match_id and event_id=s.event_id and kickoff=s.kickoff_at;
 select * into b from cfp_private.stats_books where attempt=j.id for update;
 if not found then return;end if;
 if op='add' then
  g:=jsonb_build_object('id',gen_random_uuid(),'side',side,'team',j.roster->side->'id','period',case when stage in ('golden_goal','last_chance') then 2 else 1 end,
   'ms',case when stage='awaiting_finish' then s.duration_ms else ms end,'seq',jsonb_array_length(j.timeline)-1,
   'presence',j.rev,'at',at_time,'deadline',at_time+interval '30 seconds','author',null,'assist',null,'none',false);
  b.goals:=b.goals||jsonb_build_array(g);
 else
  select n-1,v into idx,g from jsonb_array_elements(b.goals) with ordinality q(v,n) where v->>'id'=target and v->>'side'=side;
  if not found then raise exception 'Selecciona el gol exacto en el historial.';end if;
  insert into cfp_private.stats_audit(attempt,rev,actor,operation,prior) values(j.id,b.rev,auth.uid(),'remove',to_jsonb(b));
  b.goals:=b.goals-idx;
  if g->>'assist' is not null and b.totals ? (g->>'assist') then
   b.totals:=jsonb_set(b.totals,array[g->>'assist','assists'],'null');
  end if;
 end if;
 update cfp_private.stats_books set goals=b.goals,totals=b.totals,rev=rev+1 where attempt=j.id;
end $$;

-- Change only the pause calculation and add a fact inside the existing event lock,
-- after the original validation and before the original receipt. Keep prior receipts.
do $migration$
declare src text:=pg_get_functiondef('public.cfp_control_match(uuid,uuid,text,integer,uuid,text)'::regprocedure);
 needle text:='s.running_since:=at_time+interval ''20 seconds'';';
 anchor text:='insert into cfp_private.live_history';
begin
 if strpos(src,needle)=0 or strpos(src,anchor)=0 then raise exception 'Contrato de reloj inesperado';end if;
 src:=replace(src,needle,$hook$
 if exists(select from cfp_private.j00_attempts j join cfp_private.stats_books b on b.attempt=j.id
   where j.event_id=e and j.match_id=mid and j.kickoff=s.kickoff_at) then
  s.running_since:=at_time+interval '30 seconds';
 else s.running_since:=at_time+interval '20 seconds';end if;$hook$);
 src:=replace(src,'''Gol registrado · Pausa de 20 segundos''','''Gol registrado · Pausa de ''||extract(epoch from s.running_since-at_time)::int||'' segundos''');
 execute replace(src,anchor,$hook$
 if op in ('add','subtract') then
  perform cfp_private.stats_goal(s,op,side,at_time,elapsed_now,stage);
 end if;
 $hook$||anchor);
end $migration$;

create function cfp_private.stats_summary(j cfp_private.j00_attempts)
returns jsonb language plpgsql stable set search_path='' as $$
declare b cfp_private.stats_books; doc jsonb; home_goals integer; away_goals integer;
begin
 select * into b from cfp_private.stats_books where attempt=j.id;
 if not found then return null; end if;
 doc:=cfp_private.stats_view(j,b);
 if j.outcome='open' then
  select hg,ag into home_goals,away_goals from cfp_private.live_control where event_id=j.event_id and match_id=j.match_id and kickoff_at=j.kickoff;
 else
  select hg,ag into home_goals,away_goals from (
   select hg,ag from cfp_private.league_matches where id=j.match_id and kind='sport'
   union all select hg,ag from cfp_private.knockout_matches where id=j.match_id and kind='sport') m;
 end if;
 return doc||jsonb_build_object('review',home_goals is distinct from (doc->>'hg')::int or away_goals is distinct from (doc->>'ag')::int or j.outcome not in ('open','finished'));
end $$;

-- The existing owner card already serves the individual panel and LIVE.
alter function cfp_private.j00_card(cfp_private.j00_attempts,boolean) rename to j00_card_v1;
create function cfp_private.j00_card(j cfp_private.j00_attempts,detail boolean)
returns jsonb language sql stable set search_path='' as $$
 select cfp_private.j00_card_v1(j,detail) || case when extra is null then '{}'::jsonb else jsonb_build_object('stats',extra) end
 from (select cfp_private.stats_summary(j) extra) x
$$;
create function cfp_private.stats_public(e uuid,mid uuid) returns jsonb
language plpgsql stable set search_path='' as $$
declare j cfp_private.j00_attempts;doc jsonb;
begin
 select * into j from cfp_private.j00_attempts where event_id=e and match_id=mid order by kickoff desc limit 1;
 if not found or j.outcome not in ('open','finished') or j.kickoff>statement_timestamp() then return '{}'::jsonb;end if;
 doc:=cfp_private.stats_summary(j);
 if doc is null or (doc->>'review')::boolean then return '{}'::jsonb;end if;
 return jsonb_build_object('goals',(
 select coalesce(jsonb_agg(jsonb_build_object('side',g->'side','ms',g->'ms','hg',g->'hg','ag',g->'ag',
 'author',case when not (g->>'conflict')::boolean then (select p->>'roblox' from jsonb_array_elements(j.roster->(g->>'side')->'members') p where p->>'id'=g->>'author') end,
 'assist',case when not (g->>'conflict')::boolean then (select p->>'roblox' from jsonb_array_elements(j.roster->(g->>'side')->'members') p where p->>'id'=g->>'assist') end,
 'none',not (g->>'conflict')::boolean and (g->>'none')::boolean) order by n),'[]')
 from jsonb_array_elements(doc->'goals') with ordinality q(g,n)));
end $$;
do $migration$
declare src text:=pg_get_functiondef('public.cfp_match_panel_snapshot(uuid,uuid,boolean)'::regprocedure);
 anchor text:='return jsonb_build_object(''competition'',feed,''lineups'',lineups);';
begin
 if strpos(src,anchor)=0 then raise exception 'Contrato de lectura inesperado';end if;
 execute replace(src,anchor,'if not admin then lineups:=lineups||cfp_private.stats_public(e,mid);end if; '||anchor);
end $migration$;

create function public.cfp_stats_command(e uuid,mid uuid,expected integer,request_id uuid,p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 j cfp_private.j00_attempts; b cfp_private.stats_books; s cfp_private.live_control;
 prior cfp_private.live_control_receipts; cmd jsonb; result jsonb; doc jsonb; op text:=p->>'op';
 idx int; g jsonb; author_id text:=p->>'author'; assist_id text:=p->>'assist'; no_pass boolean:=coalesce((p->>'none')::boolean,false);
 played jsonb; k text; v jsonb; field text; new_mvp uuid; note text:=trim(p->>'reason');
begin
 if not cfp_private.is_owner() then raise exception 'Acceso denegado';end if;
 if request_id is null or expected is null or mid is null or octet_length(p::text)>16000 or coalesce(op,'') not in ('credit','remove','tab','mvp')
 then raise exception 'Acción estadística inválida.';end if;
 perform 1 from public.cfp_events where id=e and status='published' for update;
 if not found then raise exception 'Edición no disponible.';end if;
 cmd:=jsonb_build_array(mid,'stats',expected,encode(extensions.digest(p::text,'sha256'),'hex'));
 select * into prior from cfp_private.live_control_receipts r where r.event_id=e and r.request_id=cfp_stats_command.request_id;
 if found then
  if prior.command is distinct from cmd then raise exception 'Esta referencia ya se usó para otra acción.';end if;
  return prior.result;
 end if;
 select * into j from cfp_private.j00_attempts where id=(p->>'attempt')::uuid and event_id=e and match_id=mid for update;
 select * into b from cfp_private.stats_books where attempt=j.id for update;
 if not found or j.outcome not in ('open','finished') or j.rev is distinct from (p->>'presence')::int
 or b.rev is distinct from (p->>'rev')::int or j.kickoff>clock_timestamp() then
 raise exception 'El acta cambió. Compara los datos y vuelve a confirmar.';end if;
 select * into s from cfp_private.live_control where event_id=e and match_id=mid;
 if s.revision is distinct from expected or s.kickoff_at is distinct from j.kickoff then raise exception 'Revisa el reloj actualizado.';end if;
 doc:=cfp_private.stats_summary(j);
 if (doc->>'review')::boolean then raise exception 'El marcador no coincide. Revisión oficial pendiente.';end if;
 played:=(j.timeline->-1#>'{state,home,played}')||(j.timeline->-1#>'{state,away,played}');
 if op in ('credit','remove') then
  select n-1,item into idx,g from jsonb_array_elements(doc->'goals') with ordinality q(item,n) where item->>'id'=p->>'goal';
  if not found then raise exception 'Selecciona un gol vigente.';end if;
  if op='remove' then
   if j.outcome<>'open' then raise exception 'Corrige el resultado por el flujo oficial.';end if;
   perform set_config('cfp.stats_remove',g->>'id',true);
   result:=public.cfp_control_match(e,mid,'subtract',expected,request_id,g->>'side');
   perform set_config('cfp.stats_remove','',true);
   if result ? 'error' then return result;end if;
   update cfp_private.live_control_receipts r set command=cmd where r.event_id=e and r.request_id=cfp_stats_command.request_id;
   return result;
  end if;
  if (author_id is not null and not (g->'eligible' ? author_id))
    or (assist_id is not null and (author_id is null or no_pass or assist_id=author_id or not (g->'eligible' ? assist_id))) then
    raise exception 'Revisa autor y asistencia entre los jugadores en cancha al anotar.';end if;
  if g->>'assist' is not null and g->>'assist' is distinct from assist_id and b.totals ? (g->>'assist') then
   b.totals:=jsonb_set(b.totals,array[g->>'assist','assists'],'null');
  end if;
  b.goals:=jsonb_set(b.goals,array[idx::text],(b.goals->idx)||jsonb_build_object('author',author_id,'assist',assist_id,'none',no_pass));
 else
  if j.outcome<>'finished' then raise exception 'Primero finaliza el partido.';end if;
  if op='mvp' then
   new_mvp:=(p->>'player')::uuid;
   if new_mvp is not null and not (played ? new_mvp::text) then raise exception 'El MVP debe haber jugado.';end if;
   if b.mvp is not null and new_mvp is distinct from b.mvp and coalesce(length(note),0)<3 then raise exception 'Indica el motivo del cambio de MVP.';end if;
   b.mvp:=new_mvp;
  else
   if jsonb_typeof(p->'totals') is distinct from 'object' or (doc->>'conflict')::boolean then raise exception 'Revisa las atribuciones y los datos de TAB.';end if;
   if (select count(*) from jsonb_object_keys(p->'totals'))<>jsonb_array_length(played) then raise exception 'Revisa todos los participantes.';end if;
   for k,v in select * from jsonb_each(p->'totals') loop
    if not (played ? k) or jsonb_typeof(v)<>'object' or v-'saves'-'assists'<>'{}'::jsonb then raise exception 'Jugador o dato no permitido.';end if;
    foreach field in array array['saves','assists'] loop
     if not (v ? field) or (v->field<>'null' and (jsonb_typeof(v->field)<>'number' or v->>field !~ '^[0-9]+$' or (v->>field)::numeric>2147483647)) then
      raise exception 'Introduce enteros no negativos o deja sin revisar.';end if;
    end loop;
   end loop;
   b.totals:=p->'totals';
  end if;
 end if;
 doc:=cfp_private.stats_view(j,b);
 if op='tab' and doc->>'warning' is not null then raise exception '%',doc->>'warning';end if;
 if op='credit' and doc->>'warning' is not null and not (doc->>'conflict')::boolean then
  -- A fact has priority over a stale aggregate. Retain the old totals in audit.
  b.totals:=(select coalesce(jsonb_object_agg(key,jsonb_set(value,'{assists}','null')),'{}') from jsonb_each(b.totals));
 end if;
 insert into cfp_private.stats_audit(attempt,rev,actor,operation,reason,prior)
 select attempt,rev,auth.uid(),op,case when op='mvp' then left(note,300) end,to_jsonb(old) from cfp_private.stats_books old where attempt=j.id;
 update cfp_private.stats_books set goals=b.goals,totals=b.totals,mvp=b.mvp,rev=rev+1 where attempt=j.id;
 result:=jsonb_build_object('control',cfp_private.control_public(s,clock_timestamp()),'now',clock_timestamp());
 insert into cfp_private.live_control_receipts(event_id,request_id,command,result) values(e,request_id,cmd,result);
 return result;
end $$;
revoke all on function cfp_private.stats_enable(uuid,boolean),cfp_private.stats_begin(),
 cfp_private.stats_fit(jsonb,text[]),cfp_private.stats_view(cfp_private.j00_attempts,cfp_private.stats_books),
 cfp_private.stats_goal(cfp_private.live_control,text,text,timestamptz,bigint,text),
 cfp_private.stats_summary(cfp_private.j00_attempts),cfp_private.stats_public(uuid,uuid),
 cfp_private.j00_card(cfp_private.j00_attempts,boolean) from public,anon,authenticated;
revoke all on function public.cfp_stats_command(uuid,uuid,integer,uuid,jsonb) from public,anon;
grant execute on function public.cfp_stats_command(uuid,uuid,integer,uuid,jsonb) to authenticated;

