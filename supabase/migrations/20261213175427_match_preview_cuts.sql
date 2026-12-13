-- Index the edition snapshot at each actual kickoff. No schedules as a proxy for history.
create index period_cut on cfp_private.period_history(event_id,recorded desc) where scope='total';
create table cfp_private.score_versions(
 event_id uuid references cfp_private.four_events on delete cascade, mid uuid, stamp timestamptz default clock_timestamp(),
 seq bigint generated always as identity primary key, valid boolean not null);
create index score_at on cfp_private.score_versions(event_id,mid,stamp desc);
alter table cfp_private.score_versions enable row level security;
revoke all on cfp_private.score_versions from public,anon,authenticated;
create function cfp_private.track_score() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if cfp_private.four_enabled(new.event_id) and
 (new.kind='sport' or old.kind='sport') and
 (new.hg,new.ag,new.kind,new.home,new.away) is distinct from (old.hg,old.ag,old.kind,old.home,old.away) then
  insert into cfp_private.score_versions(event_id,mid,valid) values(new.event_id,new.id,new.kind='sport');
 end if;
 return null;
end $$;
create trigger track_liga after update on cfp_private.league_matches for each row execute function cfp_private.track_score();
create trigger track_ko after update on cfp_private.knockout_matches for each row execute function cfp_private.track_score();
create function cfp_private.track_activation() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.enabled and (tg_op='INSERT' or not old.enabled) then
  new.since_ts:=clock_timestamp();
 end if;
 return new;
end $$;
create trigger track_activation before insert or update on cfp_private.four_events for each row execute function cfp_private.track_activation();
revoke all on function cfp_private.track_score(),cfp_private.track_activation() from public,anon,authenticated;

create function public.cfp_match_preview(e uuid,mid uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare h text; a text; kind_now text; kickoff_time timestamptz; cut timestamptz; first_seen timestamptz;
 hist cfp_private.period_history; corrected boolean; home_team jsonb; away_team jsonb; unknown constant jsonb:='{"unavailable":true}';
begin
 if not cfp_private.pilot_public(e) then return null;end if;
 select since_ts into first_seen from cfp_private.four_events where event_id=e and enabled;
 if not found then return null;end if;
 with match_pair as (
 select m.home,m.away,m.kind from cfp_private.league_matches m join cfp_private.leagues l using(event_id)
 where m.id=mid and m.event_id=e and l.state<>'preview'
 union all select m.home,m.away,m.kind from cfp_private.knockout_matches m join cfp_private.knockouts k using(event_id)
 where m.event_id=e and m.id=mid and k.state<>'preview')
 select x->>'crest',y->>'crest',m.kind into h,a,kind_now from match_pair m,cfp_private.leagues l,
 lateral jsonb_array_elements(l.teams)x,lateral jsonb_array_elements(l.teams)y
 where l.event_id=e and x->>'id'=m.home::text and y->>'id'=m.away::text;
 if not found then return null;end if;
 select j.kickoff into kickoff_time from cfp_private.j00_attempts j where j.event_id=e and j.match_id=mid
 and j.outcome in ('open','finished') and j.roster#>>'{home,crest}'=h and j.roster#>>'{away,crest}'=a order by j.kickoff desc limit 1;
 if (kickoff_time is null and kind_now not in ('pending','postponed','replay')) or kickoff_time<first_seen then return unknown;end if;
 cut:=least(kickoff_time,statement_timestamp());
 select * into hist from cfp_private.period_history ph where ph.event_id=e and scope='total' and recorded<=cut order by recorded desc,rev desc limit 1;
 if not found or coalesce((select v.valid from cfp_private.score_versions v where v.event_id=e and v.mid=cfp_match_preview.mid and v.stamp<=cut order by seq desc limit 1),false)
 then return unknown;end if;
 select t into home_team from jsonb_array_elements(hist.doc->'teams') t where t->>'crest'=h;
 select t into away_team from jsonb_array_elements(hist.doc->'teams') t where t->>'crest'=a;
 if home_team is null or away_team is null then return unknown;end if;
 select exists(select from cfp_private.score_versions v where v.event_id=e and v.stamp>cut and v.mid<>cfp_match_preview.mid
 and (select p.valid from cfp_private.score_versions p where p.event_id=e and p.mid=v.mid and p.stamp<=cut order by p.stamp desc,p.seq desc limit 1)) into corrected;
 return jsonb_build_object('home',home_team,'away',away_team,'version',hist.rev,'corrected',corrected,
 'kickoff',case when kickoff_time<=statement_timestamp() then kickoff_time end);
end $$;
revoke all on function public.cfp_match_preview(uuid,uuid) from public;
grant execute on function public.cfp_match_preview(uuid,uuid) to anon,authenticated;
