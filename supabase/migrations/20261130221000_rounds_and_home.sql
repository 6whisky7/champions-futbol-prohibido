-- Keep finish timestamps outside score rows: existing live fingerprints must keep their original shape.
create table cfp_private.match_public_finishes (
  event_id uuid not null references public.cfp_events(id),
  match_id uuid not null,
  finished_at timestamptz not null,
  primary key(event_id,match_id)
);
create index match_public_finishes_by_time on cfp_private.match_public_finishes(finished_at desc);
alter table cfp_private.match_public_finishes enable row level security;
revoke all on cfp_private.match_public_finishes from public,anon,authenticated;

create function cfp_private.remember_public_finish() returns trigger
language plpgsql set search_path='' as $$
begin
 if new.kind in ('pending','postponed','replay','blocked') then
   if old.kind not in ('pending','postponed','replay','blocked') then
     delete from cfp_private.match_public_finishes where event_id=new.event_id and match_id=new.id;
   end if;
 elsif old.kind in ('pending','postponed','replay','blocked') then
   insert into cfp_private.match_public_finishes(event_id,match_id,finished_at)
   values(new.event_id,new.id,clock_timestamp())
   on conflict(event_id,match_id) do update set finished_at=excluded.finished_at;
 end if;
 return null;
end;
$$;
revoke all on function cfp_private.remember_public_finish() from public,anon,authenticated;
create trigger cfp_remember_league_finish after update of kind,hg,ag on cfp_private.league_matches
for each row execute function cfp_private.remember_public_finish();
create trigger cfp_remember_knockout_finish after update of kind,hg,ag on cfp_private.knockout_matches
for each row execute function cfp_private.remember_public_finish();

create function cfp_private.remember_disqualified_finishes() returns trigger
language plpgsql set search_path='' as $$
begin
 with newly_excluded as (
   select (t->>'id')::uuid id from jsonb_array_elements(new.teams) t
   where t->>'dq'='true' and not exists(
     select 1 from jsonb_array_elements(old.teams) o where o->>'id'=t->>'id' and o->>'dq'='true'
   )
 )
 insert into cfp_private.match_public_finishes(event_id,match_id,finished_at)
 select new.event_id,m.id,clock_timestamp() from cfp_private.league_matches m
 where m.event_id=new.event_id and m.kind in ('pending','postponed','replay')
 and exists(select 1 from newly_excluded x where x.id in (m.home,m.away))
 on conflict(event_id,match_id) do nothing;
 return null;
end;
$$;
revoke all on function cfp_private.remember_disqualified_finishes() from public,anon,authenticated;
create trigger cfp_remember_disqualified_finish after update of teams on cfp_private.leagues
for each row when (new.teams is distinct from old.teams)
execute function cfp_private.remember_disqualified_finishes();

create table cfp_private.round_closures (
  event_id uuid not null references public.cfp_events(id),
  round int not null check(round>0),
  signature text not null,
  actor uuid not null,
  reason text not null,
  results jsonb not null,
  closed_at timestamptz not null default clock_timestamp(),
  primary key(event_id,round,signature)
);
alter table cfp_private.round_closures enable row level security;
revoke all on cfp_private.round_closures from public,anon,authenticated;

create function cfp_private.round_results(e uuid, jornada int) returns jsonb
language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(m order by (m->>'game_order')::int),'[]'::jsonb)
 from jsonb_array_elements(cfp_private.effective_matches(e)) m where (m->>'round')::int=jornada;
$$;
revoke all on function cfp_private.round_results(uuid,int) from public,anon,authenticated;

create function cfp_private.round_review(e uuid, jornada int) returns jsonb
language sql stable set search_path='' as $$
 with results as (
  select cfp_private.round_results(e,jornada) games
 ), summary as (
  select games,(select count(*) from jsonb_array_elements(games) g where g->>'kind' in ('pending','postponed','replay')) pending,
    encode(extensions.digest(convert_to(games::text,'UTF8'),'sha256'),'hex') signature from results
 )
 select jsonb_build_object('round',jornada,'matches',games,'pending',pending,'signature',s.signature,
   'closed_at',c.closed_at,'history',(select coalesce(jsonb_agg(jsonb_build_object('at',h.closed_at,'reason',h.reason,'actor',h.actor) order by h.closed_at desc),'[]'::jsonb)
     from (select * from cfp_private.round_closures where event_id=e and round=jornada order by closed_at desc limit 10) h),
   'history_count',(select count(*) from cfp_private.round_closures where event_id=e and round=jornada),
   'historical',not exists(select 1 from jsonb_array_elements(games) m
    join cfp_private.match_public_finishes f on f.event_id=e and f.match_id=(m->>'id')::uuid))
 from summary s left join cfp_private.round_closures c on c.event_id=e and c.round=jornada and c.signature=s.signature;
$$;
revoke all on function cfp_private.round_review(uuid,int) from public,anon,authenticated;

create function public.cfp_round_reviews(e uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare rounds int;
begin
 if not cfp_private.is_owner() then raise exception 'Acceso denegado.'; end if;
 select l.rounds into rounds from cfp_private.leagues l where l.event_id=e and l.state in ('active','closed');
 return (select coalesce(jsonb_agg(cfp_private.round_review(e,jornada) order by jornada),'[]')
  from generate_series(1,rounds) jornada);
end;
$$;

create function public.cfp_close_round(e uuid, jornada int, expected text, reason text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare state text; current_review jsonb; closed timestamptz;
begin
 if not cfp_private.is_owner() then raise exception 'Acceso denegado.'; end if;
 if jornada is null or jornada<1 or expected is null or expected !~ '^[a-f0-9]{64}$'
  or coalesce(length(btrim(reason)),0) not between 3 and 1000 then
   raise exception 'Revisa la jornada e indica un motivo.';
 end if;
 perform 1 from public.cfp_events where id=e and management_bucket<>'trash' for update;
 if not found then raise exception 'Evento no disponible.'; end if;
 select l.state into state from cfp_private.leagues l where l.event_id=e and l.state in ('active','closed') and jornada<=l.rounds;
 if not found then raise exception 'La jornada no está disponible.'; end if;
 current_review:=cfp_private.round_review(e,jornada);
 if current_review->>'signature' is distinct from expected then
   raise exception 'Los resultados cambiaron. Revisa de nuevo la jornada.';
 end if;
 if jsonb_array_length(current_review->'matches')=0 or (current_review->>'pending')::int>0 then
   raise exception 'Resuelve todos los partidos antes de cerrar la jornada.';
 end if;
 select closed_at into closed from cfp_private.round_closures where event_id=e and round=jornada and signature=expected;
 if not found then
   insert into cfp_private.round_closures(event_id,round,signature,actor,reason,results)
   values(e,jornada,expected,auth.uid(),btrim(reason),current_review->'matches')
   returning closed_at into closed;
 end if;
 return jsonb_build_object('round',jornada,'closed_at',closed);
end;
$$;
revoke all on function public.cfp_round_reviews(uuid),public.cfp_close_round(uuid,int,text,text) from public,anon;
grant execute on function public.cfp_round_reviews(uuid),public.cfp_close_round(uuid,int,text,text) to authenticated;

create function public.cfp_home_spotlight() returns jsonb
language sql stable security definer set search_path='' as $$
 with eligible as materialized (
   select e.id,e.name,e.starts_at,e.ends_at,e.format,
     coalesce(e.competition_setup->>'timezone','America/Costa_Rica') zone
   from public.cfp_events e
   where e.status='published' and not coalesce(e.is_test,false)
     and e.public_visibility='listed' and e.management_bucket='current'
     and (e.starts_at>=statement_timestamp()
       or exists(select 1 from cfp_private.live_control c where c.event_id=e.id and c.finished_at is null)
       or exists(select 1 from cfp_private.match_public_finishes f where f.event_id=e.id)
       or exists(select 1 from cfp_private.league_matches m where m.event_id=e.id and m.scheduled_at>=statement_timestamp() and m.kind in ('pending','postponed','replay'))
       or exists(select 1 from cfp_private.knockout_matches m where m.event_id=e.id and m.scheduled_at>=statement_timestamp() and m.kind in ('pending','postponed','replay')))
 ), cards as materialized (
   select e.*,m, m->>'phase' phase, coalesce(lm.round,0) round_no, f.finished_at
   from eligible e
   cross join lateral jsonb_array_elements(cfp_private.live_public_doc(e.id)->'matches') m
   left join cfp_private.league_matches lm on lm.event_id=e.id and lm.id=(m->>'id')::uuid
   left join cfp_private.match_public_finishes f on f.event_id=e.id and f.match_id=(m->>'id')::uuid
   where m->>'home' is not null and m->>'away' is not null
 ), rounds as materialized (
   select id,round_no,max(zone) zone,max(finished_at) completed_at,
      jsonb_agg(m order by (select lm.game_order from cfp_private.league_matches lm where lm.id=(m->>'id')::uuid)) results
   from cards where phase='league'
   group by id,round_no
   having bool_and(m->>'kind' not in ('pending','postponed','replay','blocked'))
      and max(finished_at) is not null
 ), summaries as (
   select r.*, ((r.completed_at at time zone r.zone)::date+1+time '12:00') at time zone r.zone visible_until
   from rounds r
 ), choices as (
   select 1 priority,(m->'control'->>'kickoff_at')::timestamptz sort_at,id,m->>'id' tie,
     jsonb_build_object('kind','live','event',jsonb_build_object('id',id,'name',name),'match',m) card
   from cards where jsonb_typeof(m->'control')='object' and m->'control'->>'finished_at' is null
   union all
   select 2,'2000-01-01T00:00:00Z'::timestamptz-(s.completed_at-'2000-01-01T00:00:00Z'::timestamptz),e.id,lpad(s.round_no::text,6,'0'),
     jsonb_build_object('kind','summary','event',jsonb_build_object('id',e.id,'name',e.name),
      'round',s.round_no,'results',s.results,'until',s.visible_until)
   from summaries s join eligible e on e.id=s.id
   where s.visible_until>statement_timestamp()
   union all
   select 3,'2000-01-01T00:00:00Z'::timestamptz-(finished_at-'2000-01-01T00:00:00Z'::timestamptz),id,m->>'id',
     jsonb_build_object('kind','final','event',jsonb_build_object('id',id,'name',name),'match',m)
   from cards c where finished_at is not null and m->>'kind' not in ('pending','postponed','replay','blocked')
     and not exists(select 1 from summaries s where s.id=c.id and s.round_no=c.round_no and c.phase='league')
     and not exists(select 1 from cards n where n.id=c.id and n.finished_at>c.finished_at)
   union all
   select 4,(m->>'scheduled_at')::timestamptz,id,m->>'id',
     jsonb_build_object('kind','next','event',jsonb_build_object('id',id,'name',name),'match',m)
   from cards where m->>'kind' in ('pending','postponed','replay')
     and (m->>'scheduled_at')::timestamptz>=statement_timestamp()
   union all
   select 5,starts_at,id,'',jsonb_build_object('kind','event','event',
     jsonb_build_object('id',id,'name',name,'starts_at',starts_at,'format',format))
   from eligible where starts_at>=statement_timestamp()
 )
 select jsonb_build_object('now',statement_timestamp()) ||
   coalesce((select card from choices order by priority,sort_at,id,tie limit 1),'{"kind":"idle"}'::jsonb);
$$;
revoke all on function public.cfp_home_spotlight() from public;
grant execute on function public.cfp_home_spotlight() to anon,authenticated;
