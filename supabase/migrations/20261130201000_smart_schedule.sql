-- Scheduler metadata is additive. Existing dates stay unchanged and existing rooms remain unknown.
alter table cfp_private.league_matches
  add column room smallint check (room between 1 and 24),
  add column slot_minutes bigint check (slot_minutes > 0),
  add column reprogrammed boolean not null default false;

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
       or exists(select 1 from jsonb_each(cfg->'planned') p where p.value <> 'null'::jsonb) then
      raise exception 'Para publicar, usa diferencia máxima de 4 y deja los ajustes adicionales de sala sin definir.';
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

create or replace function public.cfp_league_read(e uuid, admin boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l cfp_private.leagues;
begin
  admin := coalesce(admin, false);
  if admin then
    if not cfp_private.is_owner() then raise exception 'Acceso denegado'; end if;
  elsif not exists(select 1 from public.cfp_events where id=e and status in ('published','finished') and not coalesce(is_test,false)) then return null;
  end if;
  select * into l from cfp_private.leagues where event_id=e;
  if not found or (not admin and l.state='preview') then
    return case when admin then jsonb_build_object('readiness',cfp_private.league_ready(e)) else null end;
  end if;
  return jsonb_build_object('state',l.state,'revision',l.revision,'seed',l.seed,'rounds',l.rounds,
    'qualified',l.qualified,'format',l.format,'teams',l.teams,'matches',cfp_private.effective_matches(e),
    'table',case when l.state='closed' then l.final_table else cfp_private.league_table(e) end)
    || case when admin then jsonb_build_object(
      'readiness',cfp_private.league_ready(e),
      'eligibility',cfp_private.league_eligibility(e),
      'source_stale',l.source_stale,
      'schedule_defaults',(select jsonb_build_object('first_match_at',ev.competition_setup->'first_match_at',
        'interval_minutes',coalesce((ev.competition_setup->>'interval_minutes')::int,15),
        'duration',coalesce((ev.competition_setup->>'duration')::int,5),
        'setup_minutes',coalesce((ev.competition_setup->>'setup_minutes')::int,0),
        'rooms',coalesce((ev.competition_setup->>'rooms')::int,1),
        'parallel_matches',coalesce((ev.competition_setup->>'parallel_matches')::int,1),
        'starts_at',ev.starts_at,'ends_at',ev.ends_at) from public.cfp_events ev where ev.id=e),
      'history',(select jsonb_agg(to_jsonb(h) order by at desc) from cfp_private.league_history h where event_id=e)
    ) else '{}'::jsonb end;
end;
$$;

create function cfp_private.guard_league_schedule_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('cfp.schedule_batch',true) is distinct from 'on'
     and exists(select 1 from public.cfp_events where id=old.event_id and competition_setup ? 'rooms') then
    raise exception 'Reprograma desde el calendario para revisar sala, hora y conflictos.';
  end if;
  return new;
end;
$$;
revoke all on function cfp_private.guard_league_schedule_change() from public,anon,authenticated;
create trigger cfp_guard_league_schedule_change before update of scheduled_at,room on cfp_private.league_matches
  for each row when (new.scheduled_at is distinct from old.scheduled_at or new.room is distinct from old.room)
  execute function cfp_private.guard_league_schedule_change();

create or replace function public.cfp_save_round_schedule(
  e uuid, target_round integer, rows jsonb, expected integer, reason text, request_key uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  ev public.cfp_events;
  league cfp_private.leagues;
  prior cfp_private.league_history;
  entry jsonb;
  changes jsonb;
  before_rows jsonb;
  after_rows jsonb;
  request jsonb;
  answer jsonb;
  saved jsonb;
  unchanged jsonb;
  editable integer;
  solo boolean := false;
  slot bigint;
  room_limit integer;
  simult integer;
  gap integer;
  clash record;
  previous_context text;
begin
  if not cfp_private.is_owner() then raise exception 'Acceso denegado'; end if;
  if jsonb_typeof(rows) = 'object' and rows->'single' = 'true'::jsonb then
    solo := true;
    rows := rows->'matches';
  end if;
  if coalesce(length(trim(reason)),0) not between 3 and 900 or expected is null or expected < 0
     or request_key is null or target_round is null or target_round < 1
     or jsonb_typeof(rows) is distinct from 'array' then
    raise exception 'Revisa jornada, fechas y motivo.';
  end if;
  if jsonb_array_length(rows) not between 1 and 48 or (solo and jsonb_array_length(rows) <> 1) then
    raise exception 'Revisa el número de partidos de la jornada.';
  end if;
  select * into ev from public.cfp_events where id = e for update;
  if not found then raise exception 'Evento inexistente.'; end if;
  slot := coalesce((ev.competition_setup->>'duration')::bigint,5) + coalesce((ev.competition_setup->>'setup_minutes')::bigint,0);
  room_limit := coalesce((ev.competition_setup->>'rooms')::int,1);
  simult := coalesce((ev.competition_setup->>'parallel_matches')::int,1);
  gap := coalesce((ev.competition_setup->>'interval_minutes')::int,15);

  for entry in select value from jsonb_array_elements(rows) loop
    if coalesce(entry->>'id','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
       or coalesce(entry->>'date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](\.[0-9]{1,3})?Z$'
       or (entry ? 'room' and (jsonb_typeof(entry->'room') is distinct from 'number' or (entry->>'room') !~ '^[0-9]{1,2}$')) then
      raise exception 'Revisa las fechas, salas y partidos de la jornada.';
    end if;
    begin
      perform (entry->>'date')::timestamptz;
    exception when invalid_datetime_format or datetime_field_overflow then
      raise exception 'Hay un horario inválido. Revisa cada fecha de la jornada.';
    end;
  end loop;

  request := jsonb_build_object('round',target_round,'revision',expected,'reason',trim(reason),'single',solo,'rows',
    (select jsonb_agg(value order by value->>'id') from jsonb_array_elements(rows)));
  select * into prior from cfp_private.league_history where event_id=e and request_id=request_key;
  if found then
    if prior.after_value->'request' is distinct from request
       and (solo or prior.after_value->'request' is distinct from (request - 'single')) then
      raise exception 'La referencia ya pertenece a otra revisión. Prepara una revisión nueva.';
    end if;
    return (prior.after_value->'result') || '{"replayed":true}'::jsonb;
  end if;

  select * into league from cfp_private.leagues where event_id=e;
  if not found or league.state<>'active' or ev.status in ('cancelled','finished') then
    raise exception 'La liguilla no permite guardar fechas. Revisa su estado.';
  end if;
  if league.revision<>expected then raise exception 'La competición cambió en otra pestaña. Recarga y prepara otra revisión.'; end if;

  select count(*) into editable from jsonb_array_elements(cfp_private.effective_matches(e)) m
  where (m->>'round')::int=target_round and m->>'kind' in ('pending','postponed','replay');
  select coalesce(jsonb_agg(to_jsonb(m) || jsonb_build_object(
      'next_date',r.date::timestamptz,'next_room',coalesce(r.room,m.room,1),
      'changed',m.scheduled_at is distinct from r.date::timestamptz or (r.room is not null and m.room is distinct from r.room))
    order by m.game_order),'[]') into changes
  from jsonb_to_recordset(rows) as r(id uuid,date text,room int)
  join cfp_private.league_matches m on m.id=r.id and m.event_id=e and m.round=target_round
  where m.kind in ('pending','postponed','replay')
    and not exists(select 1 from jsonb_array_elements(league.teams) t
      where (t->>'dq')::boolean and t->>'id' in (m.home::text,m.away::text));
  if (not solo and jsonb_array_length(rows)<>editable) or jsonb_array_length(changes)<>jsonb_array_length(rows)
     or (select count(distinct m->>'id') from jsonb_array_elements(changes) m)<>jsonb_array_length(rows) then
    raise exception 'Incluye una sola vez cada partido sin resolver de esta jornada. Recarga y revisa.';
  end if;

  if exists(select 1 from jsonb_array_elements(changes) a where (a->>'changed')::boolean and (
    (a->>'next_room')::int not between 1 and room_limit
    or (a->>'next_date')::timestamptz < ev.starts_at
    or (ev.ends_at is not null and (a->>'next_date')::timestamptz > ev.ends_at)
  )) then raise exception 'Elige una sala disponible y una hora dentro de las fechas del evento.'; end if;

  -- Inspect the proposed schedule against saved matches in the same event.
  -- Keep historical slots at their original lengths. Unassigned historical rooms use room 1 for collision checks.
  with proposed as (
    select (a->>'id')::uuid id,(a->>'round')::int round,(a->>'game_order')::int ord,
      (a->>'home')::uuid home,(a->>'away')::uuid away,(a->>'next_date')::timestamptz at,
      (a->>'next_room')::int room,
      case when (a->>'changed')::boolean then slot else coalesce((a->>'slot_minutes')::bigint,slot) end minutes,
      (a->>'changed')::boolean changed
    from jsonb_array_elements(changes) a
  ), schedule as materialized (
    select * from proposed
    union all
    select m.id,m.round,m.game_order,m.home,m.away,m.scheduled_at,coalesce(m.room,1),coalesce(m.slot_minutes,slot),false
    from cfp_private.league_matches m where m.event_id=e and m.scheduled_at is not null
      and not exists(select 1 from proposed p where p.id=m.id)
  ), overlap as (
    select a.id, b.id as other, a.round, b.round as other_round, b.ord, a.room,
      (a.home in (b.home,b.away) or a.away in (b.home,b.away)) same_team,
      a.room=b.room same_room
    from schedule a join schedule b on a.changed and a.id<>b.id
      and a.at < b.at + b.minutes * interval '1 minute' and b.at < a.at + a.minutes * interval '1 minute'
  ), collisions as (
    select 1 priority,case when same_team then
      format('Un equipo ya tiene el partido %s de la jornada %s a esa hora. Elige otra hora.',ord,other_round)
      else format('La sala %s está ocupada por el partido %s de la jornada %s. Elige otra hora o sala.',room,ord,other_round) end message
    from overlap where same_team or same_room
    union all
    select 2,format('El intervalo de la jornada %s debe ser de al menos %s minutos entre horas de inicio.',a.round,gap)
    from schedule a join schedule b on a.changed and a.round=b.round and a.id<>b.id and a.at<>b.at
      and abs(extract(epoch from (a.at-b.at))) < gap * 60
    union all
    select 3,format('Se superan los %s partidos simultáneos configurados. Escalona los inicios.',simult)
    from schedule tick
    where exists(select 1 from schedule a where a.changed and a.at<=tick.at and tick.at<a.at + a.minutes*interval '1 minute')
      and (select count(*) from schedule a where a.at<=tick.at and tick.at<a.at + a.minutes*interval '1 minute')>simult
  )
  select message into clash from collisions order by priority limit 1;
  if found then raise exception '%',clash.message; end if;

  select coalesce(jsonb_agg(m->'id') filter(where (m->>'changed')::boolean),'[]'),
    coalesce(jsonb_agg(m->'id') filter(where not (m->>'changed')::boolean),'[]'),
    coalesce(jsonb_agg(m - 'next_date' - 'next_room' - 'changed') filter(where (m->>'changed')::boolean),'[]')
  into saved,unchanged,before_rows from jsonb_array_elements(changes) m;

  if jsonb_array_length(saved)>0 then
    previous_context := current_setting('cfp.schedule_batch',true);
    perform set_config('cfp.schedule_batch','on',true);
    with updated as (
      update cfp_private.league_matches m
      set scheduled_at=(r->>'next_date')::timestamptz,room=(r->>'next_room')::int,slot_minutes=slot,
        reprogrammed=m.reprogrammed or (m.scheduled_at is not null and m.scheduled_at is distinct from (r->>'next_date')::timestamptz),
        version=m.version+1
      from jsonb_array_elements(changes) r
      where m.event_id=e and m.id=(r->>'id')::uuid and (r->>'changed')::boolean
      returning m.*
    )
    select jsonb_agg(to_jsonb(updated) order by game_order) into after_rows from updated;
    perform set_config('cfp.schedule_batch',coalesce(previous_context,''),true);
    if jsonb_array_length(after_rows) is distinct from jsonb_array_length(saved) then
      raise exception 'No se pudo confirmar la jornada completa. Recarga y revisa.';
    end if;
    update cfp_private.leagues set revision=revision+1 where event_id=e;
  end if;

  answer := jsonb_build_object('saved',saved,'unchanged',unchanged,'replayed',false);
  insert into cfp_private.league_history(event_id,actor,action,reason,request_id,before_value,after_value)
  values(e,auth.uid(),'round_schedule',trim(reason),request_key,jsonb_build_object('round',target_round,'matches',before_rows),
    jsonb_build_object('round',target_round,'matches',coalesce(after_rows,'[]'),'request',request,'result',answer));
  return answer;
end;
$$;


-- A proposal reviewed against previous dates or room settings needs a fresh revision.
create function cfp_private.track_schedule_settings() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.starts_at is distinct from old.starts_at or new.ends_at is distinct from old.ends_at or exists (
    select 1 from unnest(array['duration','interval_minutes','first_match_at','rooms','parallel_matches','setup_minutes']) as k
    where new.competition_setup->k is distinct from old.competition_setup->k
  ) then
    update cfp_private.leagues set revision=revision+1
    where event_id=new.id and state='active';
  end if;
  return new;
end;
$$;
revoke all on function cfp_private.track_schedule_settings() from public,anon,authenticated;
create trigger cfp_track_schedule_settings after update of starts_at,ends_at,competition_setup on public.cfp_events
  for each row execute function cfp_private.track_schedule_settings();
