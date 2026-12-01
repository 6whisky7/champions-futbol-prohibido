-- Nullable by design: existing events retain the exact rules and source rows they already use.
alter table public.cfp_events add column competition_setup jsonb;
alter table cfp_private.leagues add column confirmed_setup jsonb;
comment on column public.cfp_events.competition_setup is 'Versioned competition setup. Null means the original rules.';
comment on column cfp_private.leagues.confirmed_setup is 'Immutable configuration snapshot for editions confirmed after this migration.';

create function cfp_private.setup_rounds(ev public.cfp_events, participants integer) returns integer
language sql immutable set search_path = '' as $$
  select case when ev.competition_setup->>'league_mode' = 'round_robin' then participants - 1
    else coalesce((ev.competition_setup->>'rivals')::integer,
      case ev.format when 'quarters' then 4 when 'round16' then 6 else 8 end)
  end;
$$;
revoke all on function cfp_private.setup_rounds(public.cfp_events, integer) from public, anon, authenticated;

create function cfp_private.guard_competition_setup() returns trigger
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
    if cfg->'starters' <> '3'::jsonb or cfg->'substitutes' <> '1'::jsonb or cfg->'min_start' <> '2'::jsonb or cfg->'roster_max' <> '4'::jsonb then
      raise exception 'La inscripción actual solo admite 3 titulares, 1 suplente opcional, mínimo 2 y máximo 4.';
    end if;
    if cfg->'duration' <> '5'::jsonb or cfg->'mercy' <> 'true'::jsonb or cfg->'mercy_margin' <> '4'::jsonb
       or exists(select 1 from jsonb_each(cfg->'planned') p where p.value <> 'null'::jsonb) then
      raise exception 'Para publicar, usa 5 minutos, diferencia máxima de 4 y los ajustes adicionales de sala sin definir.';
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
revoke all on function cfp_private.guard_competition_setup() from public, anon, authenticated;
create trigger competition_setup_guard before insert or update on public.cfp_events
  for each row execute function cfp_private.guard_competition_setup();

create or replace function cfp_private.league_ready(e uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare ev public.cfp_events; n int; q int; d int; reasons jsonb := '[]';
begin
  select * into ev from public.cfp_events where id = e;
  if not found then raise exception 'Evento inexistente'; end if;
  q := case ev.format when 'quarters' then 8 when 'round16' then 16 when 'round32' then 32 else 24 end;
  select count(*) into n from cfp_private.applications where event_id = e and state = 'approved';
  d := cfp_private.setup_rounds(ev, n);
  if ev.registration_status <> 'closed' then reasons := reasons || '"Cierra las inscripciones."'::jsonb; end if;
  if not ev.roster_locked then reasons := reasons || '"Fija las plantillas cerrando las inscripciones tras su apertura."'::jsonb; end if;
  if exists(select 1 from cfp_private.applications where event_id = e and state = 'pending' and expires_at > clock_timestamp()) then
    reasons := reasons || '"Resuelve las solicitudes pendientes dentro de plazo."'::jsonb;
  end if;
  if n % 2 <> 0 then reasons := reasons || '"Se necesita un número par de aprobados; no se excluye a nadie automáticamente."'::jsonb; end if;
  if n < q or (not ev.eliminate_after_league and n <> q) then
    reasons := reasons || jsonb_build_array('Participantes incompatibles: se necesitan al menos ' || q || ' y, sin eliminación, exactamente ' || q || '.');
  end if;
  if n >= q and (d < 1 or d >= n) then
    reasons := reasons || jsonb_build_array('Con ' || n || ' equipos aprobados se pueden sortear hasta ' || (n - 1) || ' rivales por equipo. Ajusta la liguilla y prepara otra revisión.');
  end if;
  if ev.status in ('cancelled', 'finished') or (ev.competition_setup is not null and ev.status <> 'published') then
    reasons := reasons || '"Publica el evento antes de preparar el calendario."'::jsonb;
  end if;
  return jsonb_build_object('ready', jsonb_array_length(reasons) = 0, 'reasons', reasons, 'participants', n, 'qualified', q,
    'capacity', ev.capacity, 'rounds', d);
end;
$$;

-- Both initial draw and regeneration use the existing round-robin factorization.
create or replace function cfp_private.regenerate_preview(e uuid) returns void
language plpgsql set search_path = '' as $$
declare ev public.cfp_events; ring uuid[]; team_snapshot jsonb; n int; d int; r int; j int;
begin
  select * into ev from public.cfp_events where id = e;
  select array_agg(id order by random()) into ring from cfp_private.applications where event_id = e and state = 'approved';
  n := cardinality(ring);
  d := cfp_private.setup_rounds(ev, n);
  select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.payload->>'name', 'crest', a.payload->>'crest', 'dq', false)
    order by a.id) into team_snapshot from cfp_private.applications a where a.id = any(ring);
  update cfp_private.leagues set teams = team_snapshot, format = ev.format, rounds = d,
    qualified = case ev.format when 'quarters' then 8 when 'round16' then 16 when 'round32' then 32 else 24 end,
    seed = gen_random_uuid(), lots = '{}' where event_id = e;
  for r in 1..d loop
    for j in 1..n/2 loop
      insert into cfp_private.league_matches(event_id, round, game_order, home, away)
      values(e, r, j, ring[j], ring[n + 1 - j]);
    end loop;
    ring := array[ring[1], ring[n]] || ring[2:n - 1];
  end loop;
end;
$$;

create or replace function public.cfp_league_preview(e uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ev public.cfp_events; ready jsonb;
begin
  if not cfp_private.is_owner() then raise exception 'Acceso denegado'; end if;
  select * into ev from public.cfp_events where id = e for update;
  if not found then raise exception 'Evento inexistente'; end if;
  if exists(select 1 from cfp_private.leagues where event_id = e) then return '{"existing":true}'::jsonb; end if;
  ready := cfp_private.league_ready(e);
  if not (ready->>'ready')::boolean then raise exception '%', ready->'reasons'; end if;
  insert into cfp_private.leagues(event_id, teams, format, rounds, qualified)
  values(e, '[]', ev.format, (ready->>'rounds')::int, (ready->>'qualified')::int);
  perform cfp_private.regenerate_preview(e);
  insert into cfp_private.league_history(event_id, actor, action, reason, after_value)
  values(e, auth.uid(), 'preview', 'Sorteo conjunto de rivales y jornadas',
    jsonb_build_object('permutation', (select jsonb_agg(m.home order by m.game_order) ||
      jsonb_agg(m.away order by m.game_order desc) from cfp_private.league_matches m where m.event_id = e and m.round = 1)));
  return '{"created":true}'::jsonb;
end;
$$;

create function cfp_private.snapshot_competition_setup() returns trigger
language plpgsql security definer set search_path = '' as $$
declare ev public.cfp_events;
begin
  select * into ev from public.cfp_events where id = new.event_id;
  if new.rounds <> cfp_private.setup_rounds(ev, jsonb_array_length(new.teams)) then
    raise exception 'Cambió la cantidad de jornadas. Regenera y revisa el calendario antes de confirmarlo.';
  end if;
  new.confirmed_setup := jsonb_build_object('version', 1, 'capacity', ev.capacity, 'format', ev.format,
    'qualified', new.qualified, 'eliminate_after_league', ev.eliminate_after_league, 'rounds', new.rounds,
    'setup', ev.competition_setup, 'legacy', ev.competition_setup is null);
  return new;
end;
$$;
revoke all on function cfp_private.snapshot_competition_setup() from public, anon, authenticated;
create trigger cfp_snapshot_competition_setup before update of state on cfp_private.leagues
  for each row when (old.state = 'preview' and new.state = 'active')
  execute function cfp_private.snapshot_competition_setup();
