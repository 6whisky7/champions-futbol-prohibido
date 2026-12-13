-- Require the Auth session behind the JWT, not just the user.
create function cfp_private.session_current() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.sessions s
   where s.id=(auth.jwt()->>'session_id')::uuid and s.user_id=auth.uid()
   and (s.not_after is null or s.not_after>statement_timestamp())
   and (auth.jwt()->>'exp')::bigint>extract(epoch from statement_timestamp()))
$$;
revoke all on function cfp_private.session_current() from public,anon,authenticated;
create or replace function cfp_private.is_owner() returns boolean language sql stable security definer
set search_path='' as $$
 select cfp_private.session_current() and exists (
  select 1 from auth.users u join cfp_private.owner_config o on lower(u.email)=o.email
  where u.id=auth.uid() and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false))
$$;
create or replace function cfp_private.live_actor(e uuid) returns text language sql stable security definer set search_path='' as $$
 select case when cfp_private.is_owner() and exists(select from public.cfp_events where id=e and management_bucket<>'trash') then 'owner'
 when cfp_private.session_current() and exists(select from cfp_private.event_helpers h join auth.users u on u.id=h.user_id
 join public.cfp_events ev on ev.id=h.event_id where h.event_id=e and h.user_id=auth.uid() and h.active and u.email_confirmed_at is not null
 and not coalesce(u.is_anonymous,false) and ev.status='published' and ev.public_visibility<>'private' and ev.management_bucket<>'trash') then 'helper' end
$$;

-- No invented time for a PJ-only confirmation. Historical on-field intervals stay unchanged.
alter table cfp_private.j00_attempts add column confirmed jsonb not null default '{"home":[],"away":[]}';
create table cfp_private.appearance_log (
 attempt uuid references cfp_private.j00_attempts, rev int, actor uuid not null,
 recorded timestamptz not null default clock_timestamp(), reason text not null,
 prior jsonb not null, subsequent jsonb not null, primary key(attempt,rev)
);
alter table cfp_private.appearance_log enable row level security;
revoke all on cfp_private.appearance_log from public,anon,authenticated;

create function cfp_private.appearance(j cfp_private.j00_attempts,p jsonb,s cfp_private.live_control)
returns void language plpgsql set search_path='' as $$
declare
 side text:=p->>'side'; who text:=p->>'player'; note text:=btrim(p->>'reason');
 t bigint:=(p->>'ms')::bigint; idx int; action jsonb; prior jsonb:=to_jsonb(j); facts jsonb;
begin
 if j.outcome<>'finished' or s.finished_at is null or not coalesce(cfp_private.stats_summary(j)?'official',false)
 or not exists(select from cfp_private.stats_events where event_id=j.event_id)
 or coalesce(length(note),0) not between 3 and 300 or coalesce(side,'') not in ('home','away') or who is null then
  raise exception 'Revisa el partido deportivo, el jugador y el motivo.';end if;
 action:=jsonb_build_object('op','late','side',side,'player',who);
 if t is null then
   if j.confirmed->side ? who then raise exception 'Ya consta su participación.';end if;
   -- Validate initial eligibility and capacity, including the absent starter covered by a substitute.
   perform cfp_private.j00_step(j.roster,j.timeline->0->'state',action);
   perform cfp_private.j00_step(j.roster,j.timeline->-1->'state',action);
   j.confirmed:=jsonb_set(j.confirmed,array[side],j.confirmed->side||jsonb_build_array(who));
 else
   select b.goals into facts from cfp_private.stats_books b where b.attempt=j.id for update;
   if t<=0 or j.end_ms is null or t>j.end_ms or exists(select from jsonb_array_elements(j.timeline||facts) x where (x->>'ms')::bigint=t)
    then raise exception 'Instante fuera de juego o ambiguo. Confirma solo la participación.';end if;
   select count(*) into idx from jsonb_array_elements(j.timeline) x where (x->>'ms')::bigint<t;
   j.timeline:=cfp_private.j00_rebuild(j.roster,jsonb_insert(j.timeline,array[idx::text],
     jsonb_build_object('action',action,'ms',t,'period',case when t>s.duration_ms then 2 else 1 end)));
   j.confirmed:=jsonb_set(j.confirmed,array[side],(j.confirmed->side)-who);
   -- Keep every earlier equal-time ordering, shift only facts after the new boundary.
   update cfp_private.stats_books b set rev=b.rev+1,goals=coalesce((select jsonb_agg(
     case when (g->>'ms')::bigint>t then jsonb_set(g,'{seq}',to_jsonb((g->>'seq')::int+1)) else g end order by n)
     from jsonb_array_elements(facts) with ordinality z(g,n)),'[]') where b.attempt=j.id;
 end if;
 update cfp_private.j00_attempts set timeline=j.timeline,confirmed=j.confirmed,rev=rev+1 where id=j.id returning * into j;
 insert into cfp_private.appearance_log(attempt,rev,actor,reason,prior,subsequent)
 values(j.id,j.rev,auth.uid(),note,prior,to_jsonb(j));
end $$;
revoke all on function cfp_private.appearance(cfp_private.j00_attempts,jsonb,cfp_private.live_control) from public,anon,authenticated;

create function cfp_private.appearance_state(j cfp_private.j00_attempts) returns jsonb language sql immutable set search_path='' as $$
 select jsonb_object_agg(k,j.timeline->-1->'state'->k||jsonb_build_object('played',(j.timeline->-1->'state'->k->'played')||(j.confirmed->k)))
 from unnest(array['home','away']) k
$$;
revoke all on function cfp_private.appearance_state(cfp_private.j00_attempts) from public,anon,authenticated;

-- Preserve the single receipt gateway and existing J00 rules.
do $migration$
declare src text; needle text; f regprocedure;
begin
 foreach f in array array['cfp_private.stats_view(cfp_private.j00_attempts,cfp_private.stats_books)'::regprocedure,
 'public.cfp_stats_command(uuid,uuid,integer,uuid,jsonb)'::regprocedure] loop
  src:=pg_get_functiondef(f);
  needle:=$played$(j.timeline->-1#>'{state,home,played}')||(j.timeline->-1#>'{state,away,played}')$played$;
  if strpos(src,needle)=0 then raise exception 'Cambió el contrato de participación';end if;
  execute replace(src,needle,needle||$extra$||(j.confirmed->'home')||(j.confirmed->'away')$extra$);
 end loop;
 src:=pg_get_functiondef('public.cfp_j00_command(uuid,uuid,integer,uuid,jsonb)'::regprocedure);
 needle:='if op=''correct'' then';
 if strpos(src,needle)=0 or strpos(src,'result:=jsonb_build_object(''control''')=0 then raise exception 'Revisar J00';end if;
 src:=replace(src,needle,$hook$if op='appearance' then
    perform cfp_private.appearance(j,p,s);
 else
   if op='correct' then$hook$);
 src:=replace(src,'update cfp_private.j00_attempts set timeline=j.timeline,rev=rev+1 where id=j.id;',
 $hook$
 if exists(select from jsonb_each(j.confirmed) team cross join lateral jsonb_array_elements_text(team.value) m
    where j.timeline->-1->'state'->team.key->'played' ? m.value or j.timeline->0->'state'->team.key->'covered' ? m.value)
 then raise exception 'Revisa las participaciones confirmadas.';end if;
 update cfp_private.j00_attempts set timeline=j.timeline,rev=rev+1 where id=j.id;
 end if;$hook$);
 execute src;
end $migration$;

create or replace function cfp_private.j00_card(j cfp_private.j00_attempts,detail boolean)
returns jsonb language sql stable set search_path='' as $$
 select cfp_private.j00_card_v1(j,detail)||jsonb_build_object('state',cfp_private.appearance_state(j),'confirmed',j.confirmed,'end',j.end_ms)
 ||case when extra is null then '{}'::jsonb else jsonb_build_object('stats',extra) end
 from (select cfp_private.stats_summary(j) extra) x
$$;
