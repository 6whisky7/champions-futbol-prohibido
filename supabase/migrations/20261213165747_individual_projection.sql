-- Opt in per edition. Only projections of settled attempts survive here.
create table cfp_private.individual_events(event_id uuid primary key references public.cfp_events on delete cascade);
create table cfp_private.individual_games(
 event_id uuid references cfp_private.individual_events on delete cascade,
 match_id uuid, jornada int, data jsonb not null, primary key(event_id,match_id)
);
alter table cfp_private.individual_events enable row level security;
alter table cfp_private.individual_games enable row level security;
revoke all on cfp_private.individual_events,cfp_private.individual_games from public,anon,authenticated;

create function cfp_private.refresh_individual(e uuid,mid uuid) returns void language plpgsql set search_path='' as $$
declare j cfp_private.j00_attempts; doc jsonb; r int; team text; player jsonb; who text; state jsonb;
 rows_out jsonb:='[]'; goals int; links int; assists int; incomplete boolean; goals_pending boolean;
begin
 if not exists(select from cfp_private.individual_events where event_id=e) then return; end if;
 select * into j from cfp_private.j00_attempts where event_id=e and match_id=mid order by kickoff desc limit 1;
 select round into r from cfp_private.league_matches where event_id=e and id=mid;
 if j.outcome='finished' and (r is null or not exists(
   select from cfp_private.leagues l,jsonb_array_elements(l.teams) t where l.event_id=e and (t->>'dq')::boolean
    and t->>'id' in (j.roster#>>'{home,id}',j.roster#>>'{away,id}'))) then
   doc:=cfp_private.stats_summary(j);
 end if;
 if doc->'official' is null or coalesce((doc->>'review')::boolean,true) then
   delete from cfp_private.individual_games where event_id=e and match_id=mid;return;
 end if;
 state:=cfp_private.appearance_state(j);
 foreach team in array array['home','away'] loop
   select exists(select from jsonb_array_elements(doc->'goals') g where g->>'side'=team
     and (g->>'author' is null or (g->>'conflict')::boolean)) into goals_pending;
   for player in select value from jsonb_array_elements(j.roster->team->'members') loop
     who:=player->>'id';
     if not (state->team->'played' ? who) then continue;end if;
     select count(*) filter(where g->>'author'=who),count(*) filter(where g->>'assist'=who)
       into goals,links from jsonb_array_elements(doc->'goals') g where not (g->>'conflict')::boolean;
     assists:=case when doc->>'warning' is null and not (doc->>'conflict')::boolean
        then (doc#>>array['totals',who,'assists'])::int end;
     incomplete:=assists is null;
     rows_out:=rows_out||jsonb_build_array(jsonb_build_object(
       'key',md5(e::text||who),'name',player->>'roblox','team',j.roster->team->>'name','crest',j.roster->team->>'crest',
       'g',goals,'a',coalesce(assists,nullif(links,0)),'s',(doc#>>array['totals',who,'saves'])::int,
       'm',case when doc->>'mvp' is null then null else (doc->>'mvp'=who)::int end,
       'ga',goals_pending,'aa',incomplete));
   end loop;
 end loop;
 insert into cfp_private.individual_games values(e,mid,r,rows_out)
 on conflict(event_id,match_id) do update set data=excluded.data,jornada=excluded.jornada
 where (individual_games.data,individual_games.jornada) is distinct from (excluded.data,excluded.jornada);
end $$;

create function cfp_private.individual_enable(e uuid,enabled_now boolean) returns void language plpgsql set search_path='' as $$
declare mid uuid;
begin
 perform from public.cfp_events where id=e for update;
 if enabled_now then
  if not exists(select from cfp_private.stats_events where event_id=e) then perform cfp_private.stats_enable(e,true);end if;
  insert into cfp_private.individual_events values(e) on conflict do nothing;
  for mid in select distinct match_id from cfp_private.j00_attempts where event_id=e loop
    perform cfp_private.refresh_individual(e,mid);
  end loop;
 else
  delete from cfp_private.individual_events where event_id=e;
 end if;
end $$;

create function cfp_private.individual_changed() returns trigger language plpgsql security definer set search_path='' as $$
declare e uuid; mid uuid;
begin
 if tg_table_name='stats_books' then
   select event_id,match_id into e,mid from cfp_private.j00_attempts where id=coalesce(new.attempt,old.attempt);
 elsif tg_table_name='j00_attempts' then
   e:=coalesce(new.event_id,old.event_id); mid:=coalesce(new.match_id,old.match_id);
 elsif tg_table_name='leagues' then
   e:=new.event_id;
   if exists(select from cfp_private.individual_events where event_id=e) then
    for mid in select id from cfp_private.league_matches where event_id=e loop perform cfp_private.refresh_individual(e,mid);end loop;
   end if;
   return null;
 else e:=coalesce(new.event_id,old.event_id);mid:=coalesce(new.id,old.id);
 end if;
 perform cfp_private.refresh_individual(e,mid);return null;
end $$;
create trigger individual_book after insert or update or delete on cfp_private.stats_books for each row execute function cfp_private.individual_changed();
create trigger individual_attempt after insert or update or delete on cfp_private.j00_attempts for each row execute function cfp_private.individual_changed();
create trigger individual_league after update or delete on cfp_private.league_matches for each row execute function cfp_private.individual_changed();
create trigger individual_knockout after update or delete on cfp_private.knockout_matches for each row execute function cfp_private.individual_changed();
create trigger individual_dq after update of teams on cfp_private.leagues for each row when(old.teams is distinct from new.teams) execute function cfp_private.individual_changed();

create function cfp_private.player_totals(e uuid,r int) returns setof jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('key',p->>'key','name',max(p->>'name'),'crest',max(p->>'crest'),'team',max(p->>'team'),
   'pj',count(*),'g',sum((p->>'g')::int),'a',sum((p->>'a')::int),'s',sum((p->>'s')::int),'m',sum((p->>'m')::int),
   'partial',concat(case when bool_or((p->>'ga')::boolean) then 'g' end,
    case when bool_or((p->>'aa')::boolean) then 'a' end,case when bool_or(p->>'s' is null) then 's' end,
    case when bool_or(p->>'m' is null) then 'm' end))
 from cfp_private.individual_games i,jsonb_array_elements(data) p
 where event_id=e and (r is null or i.jornada=r) group by p->>'key'
$$;
revoke all on function cfp_private.individual_enable(uuid,boolean),cfp_private.individual_changed(),
 cfp_private.refresh_individual(uuid,uuid),cfp_private.player_totals(uuid,int) from public,anon,authenticated;
