-- A single standings calculation includes the provisional score only after kickoff.
create function cfp_private.league_approved(e uuid) returns jsonb
language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'name',a.payload->>'name','crest',a.payload->>'crest','dq',false)
 order by a.id),'[]') from cfp_private.applications a where a.event_id=e and a.state='approved';
$$;
revoke all on function cfp_private.league_approved(uuid) from public,anon,authenticated;

create function cfp_private.league_live_count(e uuid) returns bigint
language sql stable set search_path='' as $$
 select count(*) from jsonb_array_elements(cfp_private.effective_matches(e))m
 join cfp_private.live_control c on c.event_id=e and c.match_id=(m->>'id')::uuid and c.phase='league'
 and c.source_key=md5(m::text) and c.finished_at is null and c.kickoff_at<=statement_timestamp()
 where m->>'kind' in ('pending','postponed','replay');
$$;
revoke all on function cfp_private.league_live_count(uuid) from public,anon,authenticated;

create or replace function cfp_private.league_table(e uuid) returns jsonb language plpgsql stable set search_path='' as $$
declare l cfp_private.leagues; ms jsonb; official jsonb; teams jsonb; rows jsonb; r jsonb='[]'; g record; item jsonb; pos int=0; tie_start int; lastkey text='';
begin
 select * into l from cfp_private.leagues where event_id=e;official=cfp_private.effective_matches(e);
 teams=case when l.state in ('active','closed') then l.teams else cfp_private.league_approved(e) end;
 select coalesce(jsonb_agg(case when c.match_id is null then m else m||jsonb_build_object('kind','live','hg',c.hg,'ag',c.ag) end),'[]') into ms
 from jsonb_array_elements(official)m
 left join cfp_private.live_control c on c.event_id=e and c.match_id=(m->>'id')::uuid and c.phase='league'
 and c.source_key=md5(m::text) and c.finished_at is null and c.kickoff_at<=statement_timestamp()
 and l.state='active' and m->>'kind' in ('pending','postponed','replay');
 with stats as(select t,coalesce(sum(case when m->>'kind' not in ('pending','postponed','replay') then 1 else 0 end),0) pj,coalesce(sum(case when m->>'kind'='null' then 1 else 0 end),0) pn,
 count(*) filter(where m->>'kind'='live' and m->>'hg'=m->>'ag') live_draw,
 coalesce(sum(case when m->>'kind' not in ('pending','postponed','replay','null') and ((m->>'home'=t->>'id' and (m->>'hg')::int>(m->>'ag')::int) or (m->>'away'=t->>'id' and (m->>'ag')::int>(m->>'hg')::int)) then 1 else 0 end),0) pg,
 coalesce(sum(case when m->>'kind' not in ('pending','postponed','replay','null') then case when m->>'home'=t->>'id' then (m->>'hg')::int else (m->>'ag')::int end else 0 end),0) gf,
 coalesce(sum(case when m->>'kind' not in ('pending','postponed','replay','null') then case when m->>'home'=t->>'id' then (m->>'ag')::int else (m->>'hg')::int end else 0 end),0) gc from jsonb_array_elements(teams)t left join jsonb_array_elements(ms)m on m->>'home'=t->>'id' or m->>'away'=t->>'id' group by t)
 select jsonb_agg(t||jsonb_build_object('pj',pj,'pg',pg,'pp',pj-pg-pn-live_draw,'pn',pn,'gf',gf,'gc',gc+case when (t->>'dq')::boolean then 100 else 0 end,'administrative_gc',case when (t->>'dq')::boolean then 100 else 0 end,'dg',gf-gc-case when (t->>'dq')::boolean then 100 else 0 end,'points',case when (t->>'dq')::boolean then -12 else pg*3 end)) into rows from stats;
 if not exists(select 1 from jsonb_array_elements(ms)m where m->>'kind' not in ('pending','postponed','replay')) then
   return (select coalesce(jsonb_agg(v||jsonb_build_object('position',posn) order by posn),'[]') from
     (select v,row_number() over(order by lower(v->>'name'),v->>'name',v->>'id') posn from jsonb_array_elements(rows)v) roster);
 end if;
 for g in select (v->>'dq')::boolean dq,(v->>'points')::int pts,jsonb_agg(v) arr from jsonb_array_elements(rows)v group by 1,2 order by 1,2 desc loop
  if g.dq then r=r||g.arr;else r=r||cfp_private.rank_ties(g.arr,official,l.lots,true);end if;
 end loop;rows='[]';
 for item in select value from jsonb_array_elements(r) loop
  pos=pos+1;if coalesce((item->>'tie_pending')::boolean,false) and lastkey=coalesce(item->>'tie_key','') then null;else tie_start=pos;end if;
  rows=rows||jsonb_build_array(item||jsonb_build_object('position',tie_start));lastkey=coalesce(item->>'tie_key','');
 end loop;return rows;
end;$$;

-- Export only the current draw and official ordering, never the private audit actor or free-form reason.
create function cfp_private.league_public_draws(e uuid) returns jsonb
language sql stable set search_path='' as $$
 with resolutions as (
   select h.id,h.at,draw.key,draw.value,h.after_value->'teams' teams
   from cfp_private.league_history h join cfp_private.leagues l on l.event_id=h.event_id
   cross join lateral jsonb_each(h.after_value->'lots') draw
   where h.event_id=e and h.action='lot' and l.lots->draw.key=draw.value
    and h.before_value->'lots'->draw.key is distinct from draw.value
 ), latest as (
   select distinct on (key) * from resolutions order by key,id desc
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',id::text,'at',at,'teams',(
   select jsonb_agg(jsonb_build_object('id',t->>'id','name',t->>'name','crest',t->>'crest') order by pos)
   from jsonb_array_elements_text(value) with ordinality listed(team_id,pos)
   join lateral jsonb_array_elements(teams)t on t->>'id'=team_id
 )) order by id),'[]') from latest;
$$;
revoke all on function cfp_private.league_public_draws(uuid) from public,anon,authenticated;

create or replace function public.cfp_league_read(e uuid, admin boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l cfp_private.leagues; event_row public.cfp_events;
begin
  admin := coalesce(admin, false);
  if admin then
    if not cfp_private.is_owner() then raise exception 'Acceso denegado'; end if;
  elsif not exists(select 1 from public.cfp_events where id=e and status in ('published','finished') and not coalesce(is_test,false)) then return null;
  end if;
  select * into l from cfp_private.leagues where event_id=e;
  if not found or (not admin and l.state='preview') then
    select * into event_row from public.cfp_events where id=e;
    if not found then return null; end if;
    return jsonb_build_object('revision',0,'seed','','rounds',0,'qualified',
      case event_row.format when 'quarters' then 8 when 'round16' then 16 when 'round32' then 32 else 24 end,
      'format',event_row.format,'teams',cfp_private.league_approved(e),'matches','[]'::jsonb,
      'table',cfp_private.league_table(e),'live_count',0,'draws','[]'::jsonb)
      || case when admin then jsonb_build_object('readiness',cfp_private.league_ready(e)) else '{}'::jsonb end;
  end if;
  return jsonb_build_object('state',l.state,'revision',l.revision,'seed',l.seed,'rounds',l.rounds,
    'qualified',l.qualified,'format',l.format,'teams',l.teams,'matches',cfp_private.effective_matches(e),
    'live_count',case when l.state='active' then cfp_private.league_live_count(e) else 0 end,
    'draws',cfp_private.league_public_draws(e),'table',case when l.state='closed' then l.final_table else cfp_private.league_table(e) end)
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

create or replace function public.cfp_match_feed(e uuid, scope text default 'competition') returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if scope not in ('score','competition','bracket') then return null; end if;
 if not exists(select 1 from public.cfp_events where id=e and status in ('published','finished') and not coalesce(is_test,false)) then return null; end if;
 return jsonb_build_object('now',statement_timestamp(),'live',cfp_private.live_public_doc(e),'draws',cfp_private.league_public_draws(e))
 || case when scope='score' then '{}'::jsonb else jsonb_build_object('league',public.cfp_league_read(e,false)) end
 || case when scope='bracket' then jsonb_build_object('knockout',public.cfp_knockout_read(e,false)) else '{}'::jsonb end;
end;
$$;
revoke all on function public.cfp_match_feed(uuid,text) from public;
grant execute on function public.cfp_match_feed(uuid,text) to anon,authenticated;
