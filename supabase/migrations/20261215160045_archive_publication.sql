-- Published archives contain only team scores and sporting credits. The
-- private import, evidence and account linkage stay outside the document.
create table astra.archive_revision (
  id bigint generated always as identity primary key,
  previous bigint references astra.archive_revision,
  request_id uuid unique not null,
  rationale text not null check (char_length(btrim(rationale)) between 5 and 300),
  created_at timestamptz not null default now(),
  actor name not null default session_user,
  games jsonb not null,
  credits jsonb not null
);
alter table astra.archive_revision enable row level security;
revoke all on astra.archive_revision from public, anon, authenticated, service_role;

create function astra.publish_archive(
  expected bigint, ticket uuid, reason text, fixtures jsonb, players jsonb
) returns bigint language plpgsql set search_path='' as $$
declare
  seen astra.archive_revision;
  current_revision astra.archive_revision;
  fixture record;
  side jsonb;
  reviewed record;
  facts_count integer;
  inserted bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended('astra.archive_revision', 0));
  select * into seen from astra.archive_revision where request_id=ticket;
  if found then
    if (coalesce(seen.previous,0),seen.rationale,seen.games,seen.credits)
       is distinct from (expected,reason,fixtures,players) then
      raise exception 'Recibo incompatible';
    end if;
    return seen.id;
  end if;
  select * into current_revision from astra.archive_revision order by id desc limit 1;
  if expected is distinct from coalesce(current_revision.id,0) then
    raise exception 'Revisión desactualizada';
  end if;
  if jsonb_typeof(fixtures) is distinct from 'object'
     or jsonb_typeof(players) is distinct from 'array'
     or char_length(fixtures::text)>20000 or char_length(players::text)>100000 then
    raise exception 'Actas fuera de formato';
  end if;

  -- The fixture identity and the two teams come from the approved initial
  -- publication. Later corrections can adjust sports data in one revision.
  if (select count(*) from jsonb_object_keys(fixtures)) <> 23 then
    raise exception 'Faltan actas de la primera edición';
  end if;
  for fixture in select key,value from jsonb_each(fixtures) loop
    if fixture.key !~ '^(E[1-7]|J[1-4]_[1-4])$'
       or jsonb_typeof(fixture.value) is distinct from 'array'
       or jsonb_array_length(fixture.value) <> 2 then
      raise exception 'Identidad de partido no válida';
    end if;
    for side in select value from jsonb_array_elements(fixture.value) loop
      if jsonb_typeof(side) is distinct from 'object'
         or (side - array['name','crest','goals']) <> '{}'::jsonb
         or coalesce(char_length(btrim(side->>'name')),0) not between 1 and 100
         or coalesce(side->>'crest','') !~ '^(0[1-9]|[1-3][0-9]|4[0-8])$'
         or jsonb_typeof(side->'goals') is distinct from 'number'
         or coalesce(side->>'goals','') !~ '^(0|[1-9][0-9]?)$' then
        raise exception 'Marcador fuera de formato';
      end if;
    end loop;
    if (fixture.value->0->>'crest') = (fixture.value->1->>'crest')
       or (current_revision.id is not null and
           ((fixture.value->0) - 'goals',(fixture.value->1) - 'goals') is distinct from
           ((current_revision.games->fixture.key->0) - 'goals',(current_revision.games->fixture.key->1) - 'goals')) then
      raise exception 'Los participantes de la primera edición están fijados';
    end if;
    if fixture.key like 'E%' and current_revision.id is not null and
       sign((fixture.value->0->>'goals')::int - (fixture.value->1->>'goals')::int)
       <> sign((current_revision.games->fixture.key->0->>'goals')::int -
               (current_revision.games->fixture.key->1->>'goals')::int) then
      raise exception 'El ganador histórico de la eliminatoria está fijado';
    end if;
  end loop;

  select count(*) into facts_count from astra.fact f join astra.history h using(context)
  where h.source='archive' and h.edition='Primera edición';
  if facts_count=0 or jsonb_array_length(players)<>facts_count then
    raise exception 'La revisión debe incluir todos los registros del archivo';
  end if;
  if exists (
    select 1 from jsonb_array_elements(players) p
    where jsonb_typeof(p) is distinct from 'object'
       or (p - array['context','game','pj','g','a','s','m','partial']) <> '{}'::jsonb
       or not (p ?& array['context','game','pj','g','a','s','m','partial'])
       or coalesce(p->>'context','') !~ '^[0-9a-f-]{36}$'
       or not coalesce(fixtures ? (p->>'game'),false)
       or coalesce(p->>'pj','') !~ '^[01]$'
       or coalesce(p->>'partial','') !~ '^[a-z]{0,10}$'
       or exists (
         select 1 from unnest(array['pj','g','a','s','m']) metric
         where p->metric <> 'null'::jsonb and
         (jsonb_typeof(p->metric)<>'number' or (p->>metric) !~ '^(0|[1-9][0-9]?)$')
       )
       or coalesce(p->>'m','0') !~ '^[01]$'
       or ((p->>'pj')::int=0 and (coalesce((p->>'g')::int,0)+coalesce((p->>'a')::int,0)
             +coalesce((p->>'m')::int,0)+coalesce((p->>'s')::int,0))>0)
  ) or exists (
    select 1 from jsonb_array_elements(players) p group by p->>'context',p->>'game' having count(*)>1
  ) then
    raise exception 'Créditos fuera de formato';
  end if;

  if exists (
    select 1 from jsonb_array_elements(players) p
    left join astra.fact f on f.context=(p->>'context')::uuid and f.game=p->>'game'
    left join astra.history h on h.context=f.context and h.source='archive' and h.edition='Primera edición'
    where h.context is null or not exists (
      select 1 from jsonb_array_elements(fixtures->f.game) side_data(team)
      where side_data.team->>'name'=f.team and side_data.team->>'crest'=f.crest
    )
  ) then
    raise exception 'Créditos incompatibles con los equipos del acta';
  end if;

  for reviewed in
    select f.game,f.crest,sum((p->>'g')::int) goals,sum((p->>'a')::int) assists,
      max((p->>'a')::int+coalesce((p->>'g')::int,0)) personal
    from jsonb_array_elements(players) p
    join astra.fact f on f.context=(p->>'context')::uuid and f.game=p->>'game'
    group by f.game,f.crest
  loop
    select value into side from jsonb_array_elements(fixtures->reviewed.game)
    where value->>'crest'=reviewed.crest;
    if reviewed.goals>(side->>'goals')::int
       or greatest(reviewed.assists,reviewed.personal)>(side->>'goals')::int then
      raise exception 'Los créditos exceden el marcador';
    end if;
  end loop;
  if exists (
    select 1 from jsonb_array_elements(players) p group by p->>'game'
    having sum((p->>'m')::int)>1
  ) then
    raise exception 'Más de un MVP oficial en un partido';
  end if;
  insert into astra.archive_revision(previous,request_id,rationale,games,credits)
  values(current_revision.id,ticket,reason,fixtures,players) returning id into inserted;
  return inserted;
end;
$$;
revoke all on function astra.publish_archive(bigint,uuid,text,jsonb,jsonb)
  from public,anon,authenticated,service_role;

create function astra.restore_archive(expected bigint,ticket uuid,reason text,restore_id bigint)
returns bigint language plpgsql set search_path='' as $$
declare prior astra.archive_revision;
begin
  select * into strict prior from astra.archive_revision where id=restore_id;
  return astra.publish_archive(expected,ticket,reason,prior.games,prior.credits);
end;
$$;
revoke all on function astra.restore_archive(bigint,uuid,text,bigint)
  from public,anon,authenticated,service_role;

do $$ begin
  if to_regprocedure('astra.board_base(uuid,text)') is null then
    alter function public.astra_board(uuid,text) set schema astra;
    alter function astra.astra_board(uuid,text) rename to board_base;
  end if;
end $$;
revoke all on function astra.board_base(uuid,text) from public,anon,authenticated,service_role;

create or replace function public.astra_board(k uuid default null,game_id text default null)
returns jsonb language sql stable security definer set search_path='' as $$
  with current_release as materialized (
    select id,games,credits from astra.archive_revision order by id desc limit 1
  ), board as materialized (
    select astra.board_base(k,game_id) doc
  ), public_rows as (
    select case when p is null then item else
      item || (p - 'context' - 'game') end row, n
    from board
    cross join lateral jsonb_array_elements(doc->'rows') with ordinality r(item,n)
    left join current_release on item->>'source'='archive' and item->>'edition'='Primera edición'
    left join lateral (
      select value p from jsonb_array_elements(credits)
      where value->>'game'=item->>'game' and value->>'context'=item->>'context'
    ) c on true
  )
  select case when doc is not null then
    doc || jsonb_build_object('rows',coalesce((select jsonb_agg(row order by n) from public_rows),'[]'),
      'archiveRevision',(select id from current_release),
      'archiveGames',(select case when game_id is null then games
        else jsonb_build_object(game_id,games->game_id) end from current_release))
    end
  from board
$$;
revoke all on function public.astra_board(uuid,text) from public;
grant execute on function public.astra_board(uuid,text) to anon,authenticated;
notify pgrst, 'reload schema';
