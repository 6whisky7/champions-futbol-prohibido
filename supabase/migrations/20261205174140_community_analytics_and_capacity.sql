create or replace function public.cfp_admin_analytics(days int) returns jsonb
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
      select (created_at at time zone 'America/Costa_Rica')::date as day,
        count(*) as created,
        count(*) filter(where state<>'hidden' and expires_at>statement_timestamp()) as visible,
        count(*) filter(where state='approved' and expires_at>statement_timestamp()) as approved,
        count(*) filter(where state='done' and expires_at>statement_timestamp()) as done
      from cfp_private.community_ideas where created_at>=lower_bound and created_at<upper_bound
      group by 1
    ), period_votes as materialized (
      select idea,direction,(began_at at time zone 'America/Costa_Rica')::date as day
      from cfp_private.community_votes where began_at>=lower_bound and began_at<upper_bound
    ), votes as (
      select day,count(*) filter(where direction=1) as positive,count(*) filter(where direction=-1) as negative
      from period_votes group by day
    ), idea_votes as (
      select idea,count(*) filter(where direction=1) as positive,count(*) filter(where direction=-1) as negative
      from period_votes group by idea
    ), popular as materialized (
      select i.id,i.category,i.title,i.created_at,coalesce(v.positive,0) as positive,coalesce(v.negative,0) as negative
      from cfp_private.community_ideas i left join idea_votes v on v.idea=i.id
      where i.state<>'hidden' and i.expires_at>statement_timestamp()
        and (v.idea is not null or (i.created_at>=lower_bound and i.created_at<upper_bound))
    ), category_totals as (
      select p.category,count(*) filter(where p.created_at>=lower_bound and p.created_at<upper_bound) as ideas,
        sum(p.positive+p.negative) as votes
      from popular p group by p.category
    ), supported as (
      select p.* from popular p where positive>0 order by positive-negative desc,positive desc,id limit 8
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
        'date',c.day,'ideas',coalesce(i.visible,0),'created',coalesce(i.created,0),
        'approved',coalesce(i.approved,0),'done',coalesce(i.done,0),
        'positive',coalesce(v.positive,0),'negative',coalesce(v.negative,0),
        'predictions',coalesce(p.qty,0),'registrations',coalesce(s.qty,0)
      ) order by c.day) from calendar c left join ideas i using(day) left join votes v using(day)
        left join picks p using(day) left join submissions s using(day)),
      'categories',(select coalesce(jsonb_agg(jsonb_build_object(
        'category',category,'ideas',ideas,'votes',votes) order by votes desc,ideas desc,category),'[]') from category_totals),
      'supported',(select coalesce(jsonb_agg(jsonb_build_object(
        'id',id,'title',title,'positive',positive,'negative',negative) order by positive-negative desc,positive desc,id),'[]') from supported),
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

-- Read only when requested by the owner. The measurement describes stored objects, not billing or the disk/WAL.
create function public.cfp_admin_capacity() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  storage_bytes numeric;
  storage_incomplete boolean;
begin
  if not cfp_private.is_owner() then raise exception 'Acceso denegado' using errcode='42501'; end if;
  if to_regclass('storage.objects') is not null then
    execute $objects$
      select coalesce(sum(case when metadata->>'size' ~ '^[0-9]{1,18}$' then (metadata->>'size')::numeric end),0),
        count(*) <> count(case when metadata->>'size' ~ '^[0-9]{1,18}$' then 1 end)
      from storage.objects
    $objects$ into storage_bytes,storage_incomplete;
  end if;
  return jsonb_build_object('databaseBytes',pg_database_size(current_database()),
      'storageBytes',case when not storage_incomplete then storage_bytes end,'observedAt',statement_timestamp());
end;
$$;

revoke all on function public.cfp_admin_capacity() from public,anon,authenticated;
grant execute on function public.cfp_admin_capacity() to authenticated;
