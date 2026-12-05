create index community_votes_activity on cfp_private.community_votes(began_at);
create index community_prediction_votes_activity on cfp_private.community_prediction_votes(updated_at);
create index applications_activity on cfp_private.applications(created_at);

create function public.cfp_admin_analytics(days int) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  today date := (statement_timestamp() at time zone 'America/Costa_Rica')::date;
  first_day date;
  lower_bound timestamptz;
  upper_bound timestamptz;
begin
  if not cfp_private.is_owner() then raise exception 'Acceso denegado' using errcode='42501'; end if;
  if days is null or days not in (1,7,30) then raise exception 'Periodo no disponible' using errcode='22023'; end if;
  first_day := today - (days-1);
  lower_bound := first_day::timestamp at time zone 'America/Costa_Rica';
  upper_bound := (today+1)::timestamp at time zone 'America/Costa_Rica';

  return (
    with calendar as (
      select first_day+i as day from generate_series(0,days-1) i
    ), ideas as (
      select (created_at at time zone 'America/Costa_Rica')::date as day,count(*) as qty
      from cfp_private.community_ideas
      where created_at>=lower_bound and created_at<upper_bound and state<>'hidden'
        and expires_at>statement_timestamp() group by 1
    ), votes as (
      select (began_at at time zone 'America/Costa_Rica')::date as day,
        count(*) filter(where direction=1) as positive,count(*) filter(where direction=-1) as negative
      from cfp_private.community_votes where began_at>=lower_bound and began_at<upper_bound group by 1
    ), predictions as materialized (
      select (p.updated_at at time zone 'America/Costa_Rica')::date as day,p.event_id,p.match_id
      from cfp_private.community_prediction_votes p join public.cfp_events ev on ev.id=p.event_id
      where p.updated_at>=lower_bound and p.updated_at<upper_bound and not coalesce(ev.is_test,false)
    ), picks as (select day,count(*) as qty from predictions group by day),
    submissions as (
      select (a.created_at at time zone 'America/Costa_Rica')::date as day,count(*) as qty
      from cfp_private.applications a join public.cfp_events ev on ev.id=a.event_id
      where a.created_at>=lower_bound and a.created_at<upper_bound and not coalesce(ev.is_test,false)
      group by 1
    ), top_matches as (
      select p.event_id,p.match_id,count(*) as qty from predictions p
      group by p.event_id,p.match_id order by qty desc,p.event_id,p.match_id limit 8
    )
    select jsonb_build_object(
      'daily',(select jsonb_agg(jsonb_build_object(
        'date',c.day,'ideas',coalesce(i.qty,0),'positive',coalesce(v.positive,0),
        'negative',coalesce(v.negative,0),'predictions',coalesce(p.qty,0),'registrations',coalesce(s.qty,0)
      ) order by c.day) from calendar c left join ideas i using(day) left join votes v using(day)
        left join picks p using(day) left join submissions s using(day)),
      'matches',(select coalesce(jsonb_agg(jsonb_build_object(
        'id',p.match_id,'event',ev.name,'home',a.payload->>'name','away',b.payload->>'name','count',p.qty
      ) order by p.qty desc,p.event_id,p.match_id),'[]')
      from top_matches p join public.cfp_events ev on ev.id=p.event_id
      left join cfp_private.community_predictions t on t.event_id=p.event_id and t.match_id=p.match_id
      left join cfp_private.applications a on a.event_id=t.event_id and a.id=t.home
      left join cfp_private.applications b on b.event_id=t.event_id and b.id=t.away)
    )
  );
end;
$$;

revoke all on function public.cfp_admin_analytics(int) from public,anon,authenticated;
grant execute on function public.cfp_admin_analytics(int) to authenticated;
