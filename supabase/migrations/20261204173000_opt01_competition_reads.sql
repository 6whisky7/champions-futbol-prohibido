-- Keep the existing public projections and ranker. Group overlapping reads
-- into one PostgREST request and skip ranking on unchanged standings.
create function public.cfp_match_panel_snapshot(e uuid, mid uuid, admin boolean default false)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare feed jsonb; lineups jsonb;
begin
  admin:=coalesce(admin,false);
  if admin and not cfp_private.is_owner() then raise exception 'Acceso denegado'; end if;
  feed:=public.cfp_match_feed(e,'bracket');
  if feed is null then return null; end if;
  lineups:=cfp_private.match_detail_lineups(e,mid,admin);
  if lineups is null then return null; end if;
  return jsonb_build_object('competition',feed,'lineups',lineups);
end;
$$;
revoke all on function public.cfp_match_panel_snapshot(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.cfp_match_panel_snapshot(uuid,uuid,boolean) to anon,authenticated;

create function public.cfp_standings_poll(e uuid, seen text default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare ev public.cfp_events; l cfp_private.leagues; stamp text; league jsonb;
begin
  select * into ev from public.cfp_events where id=e and status in ('published','finished')
    and not coalesce(is_test,false) and public_visibility<>'private' and management_bucket<>'trash';
  if not found then return null; end if;
  select * into l from cfp_private.leagues where event_id=e;
  if l.state in ('active','closed') then
    -- Score changes matter to the provisional table. Pausing and resuming the
    -- clock do not affect it. Kickoff and the end of a clock change membership.
    stamp:=md5(jsonb_build_array(ev.id,ev.updated_at,ev.status,l.state,l.revision,l.ranking_rule,
      (select jsonb_agg(jsonb_build_array(c.match_id,c.source_key,c.hg,c.ag) order by c.match_id)
        from cfp_private.live_control c where l.state='active' and c.event_id=e and c.phase='league'
          and c.finished_at is null and c.kickoff_at<=statement_timestamp()))::text);
    if stamp=seen then return jsonb_build_object('stamp',stamp,'unchanged',true); end if;
  end if;
  league:=public.cfp_league_read(e,false);
  return jsonb_build_object('stamp',stamp,'feed',jsonb_build_object('now',statement_timestamp(),
    'league',league,'draws',league->'draws','live',null));
end;
$$;
revoke all on function public.cfp_standings_poll(uuid,text) from public,anon,authenticated;
grant execute on function public.cfp_standings_poll(uuid,text) to anon,authenticated;

create function public.cfp_home_panel_poll(seen text default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  spotlight jsonb:=public.cfp_home_spotlight();
  ev public.cfp_events;
  focus_stamp text;
  competition jsonb;
  next_time timestamptz;
  stamp text;
begin
  if spotlight->>'kind'<>'idle' then
    select * into ev from public.cfp_events where id=(spotlight->'event'->>'id')::uuid;
  else
    -- Same public fallback as the original route: latest started published
    -- edition, then nearest future published edition, then latest finished.
    select * into ev from public.cfp_events
    where status in ('published','finished') and not coalesce(is_test,false)
      and public_visibility='listed' and management_bucket<>'trash'
    order by case when status='published' and starts_at<=statement_timestamp() then 0
      when status='published' then 1 else 2 end,
      case when status='published' and starts_at>statement_timestamp() then starts_at end asc,
      starts_at desc,
      case when status='published' and starts_at>statement_timestamp() then id end desc, id
    limit 1;
  end if;
  if ev.id is null then
    stamp:=md5('home-idle');
    return jsonb_build_object('stamp',stamp,'unchanged',coalesce(stamp=seen,false),'now',statement_timestamp(),'spotlight',spotlight);
  end if;
  -- A schedule can cross "now" even when stored revisions have not changed.
  select min(scheduled_at) into next_time from (
    select scheduled_at from cfp_private.league_matches
      where event_id=ev.id and kind in ('pending','postponed','replay') and scheduled_at>=statement_timestamp()
    union all
    select scheduled_at from cfp_private.knockout_matches
      where event_id=ev.id and kind in ('pending','postponed','replay') and scheduled_at>=statement_timestamp()
  ) upcoming;
  focus_stamp:=md5(jsonb_build_array(spotlight-'now',ev.id,ev.name,ev.status,ev.starts_at,next_time)::text);
  competition:=public.cfp_match_feed_idle(ev.id,'bracket',
    case when split_part(seen,'.',1)=focus_stamp then split_part(seen,'.',2) end);
  if competition is null then return null; end if;
  stamp:=focus_stamp||'.'||(competition->>'stamp');
  return jsonb_build_object('stamp',stamp,'unchanged',coalesce((competition->>'unchanged')::boolean,false),
    'now',statement_timestamp(),'spotlight',spotlight,
    'event',jsonb_build_object('id',ev.id,'name',ev.name,'status',ev.status,'starts_at',ev.starts_at),
    'feed',competition->'feed');
end;
$$;
revoke all on function public.cfp_home_panel_poll(text) from public,anon,authenticated;
grant execute on function public.cfp_home_panel_poll(text) to anon,authenticated;
