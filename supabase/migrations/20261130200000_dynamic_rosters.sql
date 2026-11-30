-- Preserve the ordered roster and snapshots. Store no new public contact data.
create function cfp_private.registration_roster(cfg jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('starters',coalesce((cfg->>'starters')::int,3),
    'substitutes',coalesce((cfg->>'substitutes')::int,1),
    'min_start',coalesce((cfg->>'min_start')::int,2),
    'roster_max',coalesce((cfg->>'roster_max')::int,4));
$$;
revoke all on function cfp_private.registration_roster(jsonb) from public,anon,authenticated;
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
    if coalesce(new.competition_setup - 'first_match_at' - 'interval_minutes', legacy)
       is distinct from coalesce(old.competition_setup - 'first_match_at' - 'interval_minutes', legacy)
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
    'roster_max', 'duration', 'interval_minutes', 'mercy', 'mercy_margin', 'extra_time', 'golden_goal', 'rivals', 'first_match_at'] <> '{}'::jsonb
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
       or exists(select 1 from jsonb_each(cfg->'planned') p where p.value <> 'null'::jsonb) then
      raise exception 'Para publicar, usa diferencia máxima de 4 y deja los ajustes adicionales de sala sin definir.';
    end if;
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

create or replace function cfp_private.validate_application(e uuid,p jsonb,exclude_id uuid default null, reserve boolean default true) returns void language plpgsql set search_path='' as $$
declare member jsonb; n text; t text; seen_r text[]='{}'; seen_t text[]='{}'; count_members int;
 roster jsonb; starters int;
begin
 if p is null or jsonb_typeof(p)<>'object' or coalesce(char_length(p->>'name'),0) not between 3 and 60 or char_length(cfp_private.normal(p->>'name'))<3 then raise exception 'Nombre inválido (3–60 caracteres).'; end if;
 if (p->>'crest') !~ '^(0[1-9]|[1-3][0-9]|4[0-8])$' or p->>'crest' is null then raise exception 'Elige un escudo válido.'; end if;
 if coalesce(p->>'number','')<>'' and (p->>'number') !~ '^(0[1-9]|[1-9][0-9])$' then raise exception 'Número opcional del 01 al 99.'; end if;
 if coalesce(jsonb_typeof(p->'members'),'')<>'array' then raise exception 'Plantilla inválida.'; end if;
 count_members=jsonb_array_length(p->'members');
 select cfp_private.registration_roster(competition_setup) into roster from public.cfp_events where id=e;
 if not found then raise exception 'Las inscripciones están cerradas.'; end if;
 starters := (roster->>'starters')::int;
 if count_members < starters or count_members > least((roster->>'roster_max')::int, starters + (roster->>'substitutes')::int) then
   raise exception 'La plantilla no coincide con los titulares y suplentes de esta edición.';
 end if;
 if coalesce(p->>'captain','') !~ '^(0|[1-9][0-9]?)$' then raise exception 'Elige al capitán entre los titulares.'; end if;
 if (p->>'captain')::int >= starters then raise exception 'Elige al capitán entre los titulares.'; end if;
 for member in select value from jsonb_array_elements(p->'members') loop
  if member ? 'number' and (
    jsonb_typeof(member->'number') is distinct from 'string'
    or (member->>'number' <> '' and member->>'number' !~ '^(0[1-9]|[1-9][0-9])$')
  ) then raise exception 'El número del jugador debe ir del 01 al 99.'; end if;
  n=regexp_replace(lower(trim(member->>'roblox')),'^@|\s','','g'); t=regexp_replace(lower(trim(member->>'tiktok')),'^@|\s','','g');
  if n is null or t is null or n !~ '^[a-z0-9_]{3,20}$' or t !~ '^[a-z0-9_.]{2,24}$' then raise exception 'Revisa los usuarios de Roblox y TikTok.'; end if;
  if n=any(seen_r) or t=any(seen_t) then raise exception 'Hay un usuario repetido en la plantilla.'; end if;
  seen_r=array_append(seen_r,n);seen_t=array_append(seen_t,t);
 end loop;
 if not reserve then return; end if;
 if exists(select 1 from cfp_private.applications a where a.event_id=e and a.id is distinct from exclude_id
   and (a.state='approved' or (a.state='pending' and a.expires_at>clock_timestamp())) and a.payload->>'crest'=p->>'crest') then
   raise exception 'Este escudo ya tiene una reserva activa.';
 end if;
 if exists(select 1 from cfp_private.applications a where a.event_id=e and a.id is distinct from exclude_id
   and (a.state='approved' or (a.state='pending' and a.expires_at>clock_timestamp()))
   and (cfp_private.normal(a.payload->>'name')=cfp_private.normal(p->>'name') or cfp_private.team_key(a.payload->>'name')=cfp_private.team_key(p->>'name'))) then
   raise exception 'Escudo o nombre reservado. Elige otro sin perder tu plantilla.';
 end if;
 if exists(select 1 from cfp_private.applications a cross join lateral jsonb_array_elements(a.payload->'members') m where a.event_id=e and a.id is distinct from exclude_id and (a.state='approved' or (a.state='pending' and a.expires_at>clock_timestamp())) and (regexp_replace(lower(trim(m->>'roblox')),'^@|\s','','g')=any(seen_r) or regexp_replace(lower(trim(m->>'tiktok')),'^@|\s','','g')=any(seen_t))) then raise exception 'Un integrante ya tiene una reserva activa en este evento.'; end if;
 if (select count(*) from cfp_private.applications a where event_id=e and a.id is distinct from exclude_id and (state='approved' or (state='pending' and expires_at>clock_timestamp()))) >= (select capacity from public.cfp_events where id=e) then raise exception 'No quedan plazas. Puedes enviar a lista de espera.'; end if;
end; $$;

create or replace function cfp_private.checks_complete(checks jsonb,n integer) returns boolean language sql immutable set search_path='' as $$
 select coalesce(jsonb_typeof(checks)='array' and jsonb_array_length(checks)=n and n between 1 and 50 and not exists(select 1 from jsonb_array_elements(checks)v where v->'follow' is distinct from 'true'::jsonb or v->'group' is distinct from 'true'::jsonb or v->'friend' is distinct from 'true'::jsonb),false);
$$;

create or replace function public.cfp_public_teams(e uuid) returns jsonb language sql stable security definer set search_path='' as $$
select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'name',a.payload->>'name','crest',a.payload->>'crest','number',a.payload->>'number','captain',a.payload->'captain','state',a.state,'members',(select jsonb_agg(jsonb_build_object('roblox',member->>'roblox','role', case when j <= coalesce((ev.competition_setup->>'starters')::int,3) then 'Titular' else 'Suplente' end) order by j) from jsonb_array_elements(a.payload->'members') with ordinality roster(member,j))) order by a.created_at),'[]'::jsonb)
from cfp_private.applications a join public.cfp_events ev on ev.id=a.event_id where a.event_id=e and ev.status in ('published','finished') and not coalesce(ev.is_test,false) and (a.state='approved' or (a.state='pending' and a.expires_at>now())); $$;

create or replace function public.cfp_knockout_preview(e uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare l cfp_private.leagues;n int;order_seeds int[];next_order int[];s int;r int;i int;num int=0;h uuid;aid uuid;prev uuid[];curr uuid[];rep uuid[];tm jsonb;
begin
 if not cfp_private.is_owner() then raise exception 'Acceso denegado';end if;
 perform 1 from public.cfp_events where id=e for update;
 if exists(select 1 from cfp_private.knockouts where event_id=e) then return jsonb_build_object('existing',true);end if;
 select * into l from cfp_private.leagues where event_id=e;
 if not found or l.state<>'closed' or l.final_table is null or exists(select 1 from jsonb_array_elements(l.final_table)t where coalesce((t->>'tie_pending')::boolean,false)) then raise exception 'Cierra primero la liguilla y resuelve sus desempates.';end if;
 n=case l.format when 'quarters' then 8 when 'round16' then 16 when 'round32' then 32 else 24 end;
 if (select count(*) from jsonb_array_elements(l.final_table)t where not (t->>'dq')::boolean)<n then raise exception 'Faltan equipos habilitados para completar el formato. No se generan sustitutos ni pases libres.';end if;
 select jsonb_agg(t||jsonb_build_object('seed',pos,'members',(select jsonb_agg(jsonb_build_object('roblox',p->>'roblox','role',case when j>coalesce((ev.competition_setup->>'starters')::int,3) then 'Suplente' else 'Titular' end,'captain',(j-1)::text=a.payload->>'captain') order by j) from jsonb_array_elements(a.payload->'members') with ordinality mm(p,j)))) into tm from (select v t,row_number() over(order by ord) pos from jsonb_array_elements(l.final_table) with ordinality src(v,ord) where not (v->>'dq')::boolean order by ord limit n) ranked join cfp_private.applications a on a.id=(t->>'id')::uuid and a.event_id=e and a.state='approved' join public.cfp_events ev on ev.id=a.event_id;
 if jsonb_array_length(tm)<>n then raise exception 'La plantilla de origen está incompleta';end if;
 insert into cfp_private.knockouts(event_id,origin_table,teams,format) values(e,l.final_table,tm,l.format);
 if l.format='repechage' then
  rep='{}';for i in 9..16 loop num=num+1;insert into cfp_private.knockout_matches(event_id,number,round,slot,home_seed,away_seed) values(e,num,0,i-8,i,33-i) returning id into aid;rep=array_append(rep,aid);end loop;
  order_seeds=array[1,8,3,6,2,7,4,5];n=16;
 else order_seeds=array[1,3,2,4];if n>=16 then order_seeds=array[1,8,3,6,2,7,4,5];end if;
  if n=32 then next_order='{}';foreach s in array order_seeds loop next_order=next_order||array[s,17-s];end loop;order_seeds=next_order;end if;
 end if;
 curr='{}';for i in 1..cardinality(order_seeds) loop num=num+1;s=order_seeds[i];
  if l.format='repechage' then insert into cfp_private.knockout_matches(event_id,number,round,slot,home_seed,away_source) values(e,num,1,i,s,rep[9-s]) returning id into aid;
  else insert into cfp_private.knockout_matches(event_id,number,round,slot,home_seed,away_seed) values(e,num,1,i,s,n+1-s) returning id into aid;end if;curr=array_append(curr,aid);
 end loop;
 r=2;while cardinality(curr)>1 loop prev=curr;curr='{}';for i in 1..cardinality(prev)/2 loop num=num+1;insert into cfp_private.knockout_matches(event_id,number,round,slot,home_source,away_source) values(e,num,r,i,prev[2*i-1],prev[2*i]) returning id into aid;curr=array_append(curr,aid);end loop;r=r+1;end loop;
 perform cfp_private.knockout_refresh(e);
 insert into cfp_private.knockout_history(event_id,actor,action,reason,after_value) values(e,auth.uid(),'preview','Cuadro fijo desde clasificación final',cfp_private.knockout_snapshot(e));
 return jsonb_build_object('created',true);
end;$$;

create or replace function public.cfp_test_seed_applications(p_event uuid,p_count integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare ev public.cfp_events; i int; cap int; st text; cr text; nm text; newid uuid; members jsonb;
begin
 if not cfp_private.is_owner() then raise exception 'Acceso denegado';end if;
 if p_count is null or p_count<1 or p_count>64 then raise exception 'Indica entre 1 y 64 equipos ficticios.';end if;
 select * into ev from public.cfp_events where id=p_event for update;
 if not found then raise exception 'Evento inexistente';end if;
 if ev.is_test is distinct from true then raise exception 'Solo un evento clasificado como prueba puede generar equipos ficticios.';end if;
 if ev.registration_status<>'closed' or ev.roster_locked then raise exception 'Cierra las inscripciones antes de cargar equipos ficticios.';end if;
 if exists(select 1 from cfp_private.applications where event_id=p_event) then raise exception 'Este evento de prueba ya tiene solicitudes; no se duplican los datos ficticios.';end if;
 cap=ev.capacity;
 for i in 1..p_count loop
  nm='Prueba '||chr(65+((i-1)/26)%26)||chr(65+((i-1)%26));
  cr=lpad((((i-1)%48)+1)::text,2,'0');
  select jsonb_agg(jsonb_build_object('roblox','prueba'||i||'_'||j,'tiktok','prueba'||i||'_'||j) order by j) into members
  from generate_series(1, coalesce((ev.competition_setup->>'starters')::int,3)) j;
  st=case when i<=cap then 'pending' else 'waiting' end;
  insert into cfp_private.applications(event_id,request_key,payload,state,expires_at)
   values(p_event,gen_random_uuid(),jsonb_build_object('name',nm,'crest',cr,'number','','captain','0','members',members),st,case when st='pending' then clock_timestamp()+make_interval(hours=>ev.review_hours) else null end)
   returning id into newid;
  insert into cfp_private.application_history(application_id,action,reason) values(newid,st,'Solicitud ficticia de prueba');
 end loop;
 return jsonb_build_object('created',p_count,'pending',least(p_count,cap),'waiting',greatest(0,p_count-cap));
end;$$;

alter table cfp_private.applications add column review_version integer not null default 0;
alter table cfp_private.leagues add column source_stale boolean not null default false;

create function cfp_private.track_roster_edit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.review_version := old.review_version + 1;
  if new.payload is distinct from old.payload and new.anonymized_at is not distinct from old.anonymized_at
     and (old.state = 'approved' or new.state = 'approved') then
    update cfp_private.leagues set source_stale=true, revision=revision+1
    where event_id=old.event_id and state='preview';
  end if;
  return new;
end;
$$;
revoke all on function cfp_private.track_roster_edit() from public,anon,authenticated;
create trigger cfp_track_roster_edit before update on cfp_private.applications
  for each row execute function cfp_private.track_roster_edit();

create function cfp_private.guard_league_source() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.source_stale and new.state='active' then
    raise exception 'Cambió una plantilla después del sorteo. Regenera y revisa el calendario.';
  end if;
  if new.seed is distinct from old.seed then new.source_stale := false; end if;
  return new;
end;
$$;
revoke all on function cfp_private.guard_league_source() from public,anon,authenticated;
create trigger cfp_guard_league_source before update of state,seed on cfp_private.leagues
  for each row when (old.state = 'preview') execute function cfp_private.guard_league_source();

create function public.cfp_edit_team(e uuid, aid uuid, p jsonb, expected integer, reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  ev public.cfp_events;
  a cfp_private.applications;
  next_checks jsonb;
  next_confirmed boolean;
  verified boolean;
  same_team boolean;
  old_captain jsonb;
  new_captain jsonb;
  next_payload jsonb;
begin
  if not cfp_private.is_owner() then raise exception 'Acceso denegado'; end if;
  if coalesce(char_length(trim(reason)),0) not between 3 and 1000 then raise exception 'Indica un motivo de 3 a 1000 caracteres.'; end if;
  select * into ev from public.cfp_events where id=e for update;
  if not found or ev.status in ('finished','cancelled')
     or exists(select 1 from cfp_private.leagues where event_id=e and state<>'preview') then
    raise exception 'La competición ya fijó sus participantes. Conserva las plantillas y resultados históricos.';
  end if;
  perform cfp_private.expire_applications(e);
  select * into a from cfp_private.applications where id=aid and event_id=e;
  if not found or a.state not in ('waiting','pending','approved') or a.anonymized_at is not null then
    raise exception 'Esta solicitud no se puede editar en el evento seleccionado.';
  end if;
  if a.review_version is distinct from expected then
    raise exception 'El equipo cambió en otra pestaña. Vuelve a abrir la ficha antes de guardar.';
  end if;
  if p is null or octet_length(p::text)>6000 then raise exception 'Revisa los campos de la plantilla.'; end if;
  -- Keep the legacy team number. Only retain fields represented by the form.
  next_payload := jsonb_build_object('name',p->'name','crest',p->'crest','captain',p->'captain','members',p->'members');
  if a.payload ? 'number' then next_payload := next_payload || jsonb_build_object('number',a.payload->'number'); end if;
  perform cfp_private.validate_application(e,next_payload,aid,a.state<>'waiting');
  if a.payload = next_payload then return; end if;

  old_captain := (a.payload->'members'->((a.payload->>'captain')::int)) - 'number'::text;
  new_captain := (next_payload->'members'->((next_payload->>'captain')::int)) - 'number'::text;
  next_confirmed := a.captain_confirmed and old_captain = new_captain;
  -- Match checks by the exact verified account pair. Numbers and team names are independent.
  select jsonb_agg(coalesce(
    (select a.member_checks->((old.ord-1)::int)
     from jsonb_array_elements(a.payload->'members') with ordinality old(member,ord)
     where old.member - 'number' = new.member - 'number' limit 1),
    '{"follow":false,"group":false,"friend":false}'::jsonb) order by new.ord)
  into next_checks from jsonb_array_elements(next_payload->'members') with ordinality new(member,ord);
  verified := cfp_private.checks_complete(next_checks,jsonb_array_length(next_payload->'members'));
  -- Older approved requests may have aggregate verification only.
  same_team := (
    select jsonb_agg(member - 'number' order by ord) from jsonb_array_elements(a.payload->'members') with ordinality t(member,ord)
  ) = (
    select jsonb_agg(member - 'number' order by ord) from jsonb_array_elements(next_payload->'members') with ordinality t(member,ord)
  ) and a.payload->>'captain'=next_payload->>'captain';
  if a.state='approved' and same_team then
    next_confirmed := a.captain_confirmed;
    verified := a.requirements_checked;
    next_checks := a.member_checks;
  end if;
  update cfp_private.applications
  set payload=next_payload, member_checks=next_checks, captain_confirmed=next_confirmed, requirements_checked=verified,
      state=case when a.state='approved' and not same_team and not (next_confirmed and verified) then 'pending' else a.state end,
      expires_at=case when a.state='approved' and not same_team and not (next_confirmed and verified)
                 then clock_timestamp()+make_interval(hours=>ev.review_hours) else a.expires_at end
  where id=aid;
  insert into cfp_private.application_history(application_id,action,reason,actor,before_payload,after_payload,before_checks,after_checks)
  values(aid,'edit_team',trim(reason),auth.uid(),a.payload,next_payload,a.member_checks,next_checks);
end;
$$;
revoke all on function public.cfp_edit_team(uuid,uuid,jsonb,integer,text) from public,anon;
grant execute on function public.cfp_edit_team(uuid,uuid,jsonb,integer,text) to authenticated;
