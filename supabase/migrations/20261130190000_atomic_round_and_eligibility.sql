-- Scheduling and closing share the existing per-event lock with league actions.
alter table cfp_private.league_history add column request_id uuid;
create unique index league_history_event_request on cfp_private.league_history(event_id, request_id)
  where request_id is not null;

create function public.cfp_save_round_schedule(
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
begin
  if not cfp_private.is_owner() then raise exception 'Acceso denegado'; end if;
  if coalesce(length(trim(reason)), 0) not between 3 and 900 or expected is null or expected < 0
     or request_key is null or target_round is null or target_round < 1
     or jsonb_typeof(rows) is distinct from 'array' then
    raise exception 'Revisa jornada, fechas y motivo.';
  end if;
  if jsonb_array_length(rows) not between 1 and 48 then raise exception 'Revisa el número de partidos de la jornada.'; end if;
  select * into ev from public.cfp_events where id = e for update;
  if not found then raise exception 'Evento inexistente.'; end if;

  for entry in select value from jsonb_array_elements(rows) loop
    if coalesce(entry->>'id', '') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
       or coalesce(entry->>'date', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](\.[0-9]{1,3})?Z$' then
      raise exception 'Revisa las fechas y los partidos de la jornada.';
    end if;
    begin
      perform (entry->>'date')::timestamptz;
    exception when invalid_datetime_format or datetime_field_overflow then
      raise exception 'Hay un horario inválido. Revisa cada fecha de la jornada.';
    end;
  end loop;

  request := jsonb_build_object('round', target_round, 'revision', expected, 'reason', trim(reason), 'rows',
    (select jsonb_agg(value order by value->>'id') from jsonb_array_elements(rows)));
  select * into prior from cfp_private.league_history where event_id = e and request_id = request_key;
  if found then
    if prior.after_value->'request' is distinct from request then
      raise exception 'La referencia ya pertenece a otra revisión. Prepara una revisión nueva.';
    end if;
    return (prior.after_value->'result') || '{"replayed":true}'::jsonb;
  end if;

  select * into league from cfp_private.leagues where event_id = e;
  if not found or league.state <> 'active' or ev.status in ('cancelled', 'finished') then
    raise exception 'La liguilla no permite guardar fechas. Revisa su estado.';
  end if;
  if league.revision <> expected then
    raise exception 'La competición cambió en otra pestaña. Recarga y prepara otra revisión.';
  end if;

  select count(*) into editable
  from jsonb_array_elements(cfp_private.effective_matches(e)) m
  where (m->>'round')::int = target_round and m->>'kind' in ('pending', 'postponed', 'replay');
  select coalesce(jsonb_agg(to_jsonb(m) || jsonb_build_object('next_date', r.date::timestamptz)
    order by m.game_order), '[]') into changes
  from jsonb_to_recordset(rows) as r(id uuid, date text)
  join cfp_private.league_matches m on m.id = r.id and m.event_id = e and m.round = target_round
  where m.kind in ('pending', 'postponed', 'replay')
    and not exists (select 1 from jsonb_array_elements(league.teams) t
      where (t->>'dq')::boolean and t->>'id' in (m.home::text, m.away::text));
  if jsonb_array_length(rows) <> editable or jsonb_array_length(changes) <> editable
      or (select count(distinct m->>'id') from jsonb_array_elements(changes) m) <> editable then
    raise exception 'Incluye una sola vez cada partido sin resolver de esta jornada. Recarga y revisa.';
  end if;

  if exists (
    select 1 from jsonb_array_elements(changes) a join jsonb_array_elements(changes) b
      on a->>'id' < b->>'id' and a->'next_date' = b->'next_date'
    where a->'scheduled_at' <> a->'next_date' or b->'scheduled_at' <> b->'next_date'
  ) then raise exception 'Dos partidos de la jornada tienen la misma hora. Separa los inicios.'; end if;

  if exists (
    select 1 from jsonb_array_elements(changes) a
    join cfp_private.league_matches b on b.event_id = e and b.round <> target_round
      and b.scheduled_at = (a->>'next_date')::timestamptz
      and (b.home::text in (a->>'home', a->>'away') or b.away::text in (a->>'home', a->>'away'))
    where a->'scheduled_at' <> a->'next_date'
  ) then raise exception 'Un equipo ya tiene otro partido a esa hora. Revisa las jornadas.'; end if;

  select
    coalesce(jsonb_agg(m->'id') filter (where m->'scheduled_at' <> m->'next_date'), '[]'),
    coalesce(jsonb_agg(m->'id') filter (where m->'scheduled_at' = m->'next_date'), '[]'),
    coalesce(jsonb_agg(m - 'next_date') filter (where m->'scheduled_at' <> m->'next_date'), '[]')
  into saved, unchanged, before_rows from jsonb_array_elements(changes) m;

  if jsonb_array_length(saved) > 0 then
    with updated as (
      update cfp_private.league_matches m
      set scheduled_at = (r->>'next_date')::timestamptz, version = m.version + 1
      from jsonb_array_elements(changes) r
      where m.event_id = e and m.id = (r->>'id')::uuid
        and m.scheduled_at is distinct from (r->>'next_date')::timestamptz
      returning m.*
    )
    select jsonb_agg(to_jsonb(updated) order by game_order) into after_rows from updated;

    if jsonb_array_length(after_rows) is distinct from jsonb_array_length(saved) then
      raise exception 'No se pudo confirmar la jornada completa. Recarga y revisa.';
    end if;
    update cfp_private.leagues set revision = revision + 1 where event_id = e;
  end if;

  answer := jsonb_build_object('saved', saved, 'unchanged', unchanged, 'replayed', false);
  insert into cfp_private.league_history(event_id, actor, action, reason, request_id, before_value, after_value)
  values (e, auth.uid(), 'round_schedule', trim(reason), request_key,
          jsonb_build_object('round', target_round, 'matches', before_rows),
          jsonb_build_object('round', target_round, 'matches', coalesce(after_rows, '[]'), 'request', request, 'result', answer));
  return answer;
end;
$$;
revoke all on function public.cfp_save_round_schedule(uuid, integer, jsonb, integer, text, uuid) from public, anon;
grant execute on function public.cfp_save_round_schedule(uuid, integer, jsonb, integer, text, uuid) to authenticated;

create function cfp_private.league_eligibility(e uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'admitted', jsonb_array_length(l.teams),
    'approved', (select count(*) from cfp_private.applications a where a.event_id = e and a.state = 'approved'),
    'active', counts.active,
    'disqualified', jsonb_array_length(l.teams) - counts.active,
    'eligible', counts.eligible,
    'required', l.qualified,
    'missing', greatest(l.qualified - counts.eligible, 0)
  )
  from cfp_private.leagues l
  cross join lateral (
    select count(*) filter (where not (t->>'dq')::boolean) as active,
           count(*) filter (where not (t->>'dq')::boolean and (
             (l.state = 'closed' and exists (
               select 1 from jsonb_array_elements(l.final_table) f
               where f->>'id' = t->>'id' and not (f->>'dq')::boolean
             )) or (l.state <> 'closed' and exists (
               select 1 from cfp_private.applications a
               where a.event_id = e and a.id = (t->>'id')::uuid and a.state = 'approved'
             ))
           )) as eligible
    from jsonb_array_elements(l.teams) t
  ) counts
  where l.event_id = e;
$$;
revoke all on function cfp_private.league_eligibility(uuid) from public, anon, authenticated;

create function cfp_private.guard_league_close() returns trigger
language plpgsql security definer set search_path = '' as $$
declare eligibility jsonb;
begin
  eligibility := cfp_private.league_eligibility(old.event_id);
  if (eligibility->>'missing')::int > 0 then
    raise exception 'Faltan % equipos elegibles: hay % para % plazas. El reglamento vigente exige el cuadro completo.',
      eligibility->>'missing', eligibility->>'eligible', eligibility->>'required';
  end if;
  return new;
end;
$$;
revoke all on function cfp_private.guard_league_close() from public, anon, authenticated;
create trigger cfp_guard_league_close before update of state on cfp_private.leagues
  for each row when (new.state = 'closed' and old.state <> 'closed')
  execute function cfp_private.guard_league_close();

-- Keep all public projections unchanged. Eligibility includes private approval counts and is owner-only.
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
      'schedule_defaults',(select jsonb_build_object('first_match_at',ev.competition_setup->'first_match_at',
        'interval_minutes',coalesce((ev.competition_setup->>'interval_minutes')::int,15)) from public.cfp_events ev where ev.id=e),
      'history',(select jsonb_agg(to_jsonb(h) order by at desc) from cfp_private.league_history h where event_id=e)
    ) else '{}'::jsonb end;
end;
$$;
