-- Local opt-in. The revision journal holds only sports projections, never a roster or a ballot.
create table cfp_private.four_events(event_id uuid primary key references public.cfp_events on delete cascade, enabled boolean not null, since_ts timestamptz not null default clock_timestamp());
create table cfp_private.period_history(
 event_id uuid references cfp_private.four_events on delete cascade, scope text, rev int,
 recorded timestamptz not null default clock_timestamp(), doc jsonb not null,
 primary key(event_id,scope,rev));
alter table cfp_private.four_events enable row level security;
alter table cfp_private.period_history enable row level security;
revoke all on cfp_private.four_events,cfp_private.period_history from public,anon,authenticated;

create function cfp_private.four_enabled(e uuid) returns boolean language sql stable set search_path='' as $$
 select exists(select from cfp_private.four_events where event_id=e and enabled)
$$;
-- The club key is the exclusive crest in this edition. Only official, effective scores.
create function cfp_private.sports(e uuid) returns table(mid uuid,period text,h text,a text,hg int,ag int)
language sql stable set search_path='' as $$
 with clubs as (select t->>'id' id,t->>'crest' crest from cfp_private.leagues l,jsonb_array_elements(l.teams)t where event_id=e),
 games as (
 select (m->>'id')::uuid id,'j'||(m->>'round') period,m->>'home' h,m->>'away' a,(m->>'hg')::int hg,(m->>'ag')::int ag
 from jsonb_array_elements(cfp_private.effective_matches(e)) m where m->>'kind'='sport'
 union all
 select m.id,'k'||m.round,m.home::text,m.away::text,m.hg,m.ag from cfp_private.knockout_matches m
 join cfp_private.knockouts k using(event_id) where m.event_id=e and k.state<>'preview' and m.kind='sport')
 select g.id,g.period,x.crest,y.crest,g.hg,g.ag from games g join clubs x on x.id=g.h join clubs y on y.id=g.a
 where g.hg is not null and g.ag is not null
$$;

create function cfp_private.period_doc(e uuid,scope_key text) returns jsonb language sql stable set search_path='' as $$
 with games as materialized (select s.*,i.data from cfp_private.sports(e) s
 left join cfp_private.individual_games i on i.event_id=e and i.match_id=s.mid
 where scope_key='total' or s.period=scope_key or (scope_key='liga' and left(s.period,1)='j')),
 teams as (select t->>'crest' crest,t->>'name' name from cfp_private.leagues l,jsonb_array_elements(l.teams)t where event_id=e),
 sides as (select h crest,hg gf,ag gc from games union all select a,ag,hg from games),
 club as (select t.crest,t.name,count(gf) pj,sum(gf) gf,sum(gc) gc from teams t left join sides using(crest) group by t.crest,t.name),
 people as (
 select x->>'key' key,max(x->>'name') name,max(x->>'crest') crest,max(x->>'team') team,count(*) pj,
 sum((x->>'g')::int) g,sum((x->>'a')::int) a,sum((x->>'s')::int) s,sum((x->>'m')::int) m,
 concat(case when bool_or((x->>'ga')::boolean) then 'g' end,case when bool_or((x->>'aa')::boolean) then 'a' end,
 case when bool_or(x->>'s' is null) then 's' end,case when bool_or(x->>'m' is null) then 'm' end) partial
 from games g,jsonb_array_elements(g.data)x group by x->>'key'),
 metrics as (select count(*) sports,count(data) games,coalesce(sum(hg+ag),0) goals,max(hg+ag) high from games)
 select jsonb_build_object('sports',sports,'games',games,'goals',goals,
 'credited',coalesce((select sum(g) from people),0),
 'players',coalesce((select jsonb_agg(to_jsonb(p) order by key) from people p),'[]'),
 'teams',coalesce((select jsonb_agg(to_jsonb(c) order by crest) from club c),'[]'),
 'best',coalesce((select jsonb_agg(jsonb_build_object('match',mid,'h',h,'a',a,'hg',hg,'ag',ag) order by mid) from games where hg+ag=high),'[]'),
 'slots',(select (competition_setup->>'starters')::int from public.cfp_events where id=e),
 'closed',case when scope_key='total' then exists(select from cfp_private.knockouts k join public.cfp_events v on k.event_id=v.id where k.event_id=e and k.state='finished' and k.champion is not null and v.status='finished')
 when scope_key='liga' then exists(select from cfp_private.leagues where event_id=e and state='closed')
 when left(scope_key,1)='j' then (cfp_private.round_review(e,substr(scope_key,2)::int)->>'closed_at') is not null else false end)
 from metrics
$$;

create function cfp_private.snapshot_period(e uuid,k text) returns void language plpgsql set search_path='' as $$
declare current_doc jsonb; prior cfp_private.period_history;
begin
 current_doc:=cfp_private.period_doc(e,k);
 select * into prior from cfp_private.period_history where event_id=e and scope=k order by rev desc limit 1;
 if prior.doc is distinct from current_doc then
  insert into cfp_private.period_history(event_id,scope,rev,doc) values(e,k,coalesce(prior.rev,0)+1,current_doc);
 end if;
end $$;
create function cfp_private.rebuild_periods(e uuid,mid uuid default null) returns void language plpgsql set search_path='' as $$
declare k text;
begin
 if not cfp_private.four_enabled(e) then return;end if;
 perform cfp_private.snapshot_period(e,'total');
 if mid is null or exists(select from cfp_private.league_matches where event_id=e and id=mid) then
   perform cfp_private.snapshot_period(e,'liga');
 end if;
 for k in select distinct 'j'||round from cfp_private.league_matches where event_id=e and (mid is null or id=mid)
 union select distinct 'k'||round from cfp_private.knockout_matches where event_id=e and (mid is null or id=mid) loop
   perform cfp_private.snapshot_period(e,k);
 end loop;
end $$;
create function cfp_private.four_enable(e uuid,on_now boolean) returns void language plpgsql set search_path='' as $$
begin
 perform 1 from public.cfp_events where id=e for update;
 if on_now and not exists(select from cfp_private.individual_events where event_id=e) then raise exception 'Activa primero J06.';end if;
 insert into cfp_private.four_events(event_id,enabled) values(e,on_now)
 on conflict(event_id) do update set enabled=excluded.enabled;
 if on_now then perform cfp_private.rebuild_periods(e);end if;
end $$;
create function cfp_private.period_change() returns trigger language plpgsql security definer set search_path='' as $$
declare e uuid; mid uuid;
begin
 if tg_table_name='cfp_events' then e:=new.id;
 else e:=coalesce(new.event_id,old.event_id);end if;
 if not cfp_private.four_enabled(e) then return null;end if;
 case tg_table_name
 when 'individual_games' then mid:=coalesce(new.match_id,old.match_id);
 when 'league_matches','knockout_matches' then
  if tg_op='UPDATE' and (old.kind,old.hg,old.ag,old.home,old.away,old.round) is not distinct from (new.kind,new.hg,new.ag,new.home,new.away,new.round) then return null; end if;
  if tg_op='UPDATE' and old.round=new.round then mid:=new.id;end if;
 when 'round_closures' then perform cfp_private.snapshot_period(e,'j'||new.round);return null;
 else null;
 end case;
 perform cfp_private.rebuild_periods(e,mid);return null;
end $$;
create trigger stats_period after insert or update or delete on cfp_private.individual_games for each row execute function cfp_private.period_change();
create trigger stats_round after insert on cfp_private.round_closures for each row execute function cfp_private.period_change();
create trigger stats_liga after insert or update or delete on cfp_private.league_matches for each row execute function cfp_private.period_change();
create trigger stats_ko after insert or update or delete on cfp_private.knockout_matches for each row execute function cfp_private.period_change();
create trigger stats_league after update of state,teams on cfp_private.leagues for each row when(old.state<>new.state or old.teams is distinct from new.teams) execute function cfp_private.period_change();
create trigger stats_final after update of state,champion on cfp_private.knockouts for each row when(old.state<>new.state or old.champion is distinct from new.champion) execute function cfp_private.period_change();
create trigger stats_event after update of status,competition_setup on public.cfp_events for each row when(old.status<>new.status or old.competition_setup is distinct from new.competition_setup) execute function cfp_private.period_change();
revoke all on function cfp_private.four_enabled(uuid),cfp_private.sports(uuid),cfp_private.period_doc(uuid,text),cfp_private.snapshot_period(uuid,text),cfp_private.rebuild_periods(uuid,uuid),cfp_private.four_enable(uuid,boolean),cfp_private.period_change() from public,anon,authenticated;

create function public.cfp_period(e uuid,period text,admin boolean) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare h cfp_private.period_history; days int[]; ko int[]; r int; ts timestamptz:=statement_timestamp(); awards jsonb;
begin
 if admin is true and not cfp_private.is_owner() then raise exception 'Acceso denegado.';end if;
 if not cfp_private.pilot_public(e) or period is null or period !~ '^(total|liga|j[1-9][0-9]{0,4}|k[0-9]{1,5})$' then return null;end if;
 if left(period,1)='j' then r:=substr(period,2)::int;end if;
 if not cfp_private.four_enabled(e) then
   if r is null and period<>'total' then return null;end if;
   return public.cfp_individual(e,r,admin);
 end if;
 select array_agg(distinct round order by round) into days from cfp_private.league_matches m join cfp_private.leagues l using(event_id)
 where m.event_id=e and l.state<>'preview';
 select array_agg(distinct round order by round) into ko from cfp_private.knockout_matches m join cfp_private.knockouts k using(event_id)
 where m.event_id=e and k.state<>'preview';
 if (r is not null or period='liga') and (days is null or (r is not null and not r=any(days))) then return null;end if;
 if left(period,1)='k' and not coalesce(substr(period,2)::int=any(ko),false) then return null;end if;
 select * into h from cfp_private.period_history where event_id=e and scope=period order by rev desc limit 1;
 if not found then return null;end if;
 if left(period,1)<>'k' then
  with latest as (select distinct on(jornada) * from cfp_private.day_polls where event_id=e and (r is null or jornada=r) order by jornada,version desc),
  winners as (select k,count(*) n from latest d cross join lateral jsonb_array_elements_text(cfp_private.tally(d)->'leaders') k
   where d.suspended is null and d.closes<=ts group by k)
  select jsonb_object_agg(k,n) into awards from winners;
 end if;
 return h.doc||jsonb_build_object('pilot',true,'rev',h.rev,'period',period,'days',coalesce(days,'{}'),'ko',coalesce(ko,'{}'),
 'awards',coalesce(awards,'{}'),'now',ts,'name',(select name from public.cfp_events where id=e),
 'poll',case when r is not null then cfp_private.day_status(e,r,ts) end);
end $$;
revoke all on function public.cfp_period(uuid,text,boolean) from public;
grant execute on function public.cfp_period(uuid,text,boolean) to anon,authenticated;
