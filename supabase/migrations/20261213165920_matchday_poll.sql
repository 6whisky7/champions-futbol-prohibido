-- J05. One version per opening. Previous choices are never copied.
create table cfp_private.day_polls(
 event_id uuid references public.cfp_events on delete cascade, jornada int, version int,
 candidates text[] not null, actor uuid not null, reason text, opened timestamptz not null,
 closes timestamptz not null, suspended timestamptz, primary key(event_id,jornada,version));
create table cfp_private.day_votes(
 event_id uuid, jornada int, version int, visitor text, choice text not null,
 primary key(event_id,jornada,version,visitor),
 foreign key(event_id,jornada,version) references cfp_private.day_polls on delete cascade);
alter table cfp_private.day_polls enable row level security;
alter table cfp_private.day_votes enable row level security;
revoke all on cfp_private.day_polls,cfp_private.day_votes from public,anon,authenticated;

create function cfp_private.pilot_public(e uuid) returns boolean language sql stable set search_path='' as $$
 select exists(select from public.cfp_events v join cfp_private.individual_events i on v.id=i.event_id
 where v.id=e and not coalesce(v.is_test,false) and v.status in ('published','finished')
 and v.management_bucket<>'trash' and v.public_visibility<>'private')
$$;
create function cfp_private.nominees(e uuid,r int) returns text[] language sql stable set search_path='' as $$
 select array(select distinct p->>'key' from cfp_private.individual_games i,jsonb_array_elements(data) p
 where i.event_id=e and i.jornada=r and p->>'m'='1' order by 1)
$$;
create function cfp_private.invalidate_day() returns trigger language plpgsql security definer set search_path='' as $$
declare e uuid:=coalesce(new.event_id,old.event_id); r int:=coalesce(new.jornada,old.jornada);
begin
 if r is not null then
  update cfp_private.day_polls set suspended=clock_timestamp() where event_id=e and jornada=r
   and suspended is null and candidates<>cfp_private.nominees(e,r);
 end if;
 return null;
end $$;
create trigger review_candidates after insert or update or delete on cfp_private.individual_games
for each row execute function cfp_private.invalidate_day();

-- No scheduler. Awards derive from the latest, unchanged, expired poll.
create function cfp_private.tally(d cfp_private.day_polls) returns jsonb language sql stable set search_path='' as $$
 with counts as (select choice,count(*) n from cfp_private.day_votes where event_id=d.event_id and jornada=d.jornada
  and version=d.version group by choice)
 select jsonb_build_object('total',coalesce(sum(n),0),'counts',coalesce(jsonb_object_agg(choice,n),'{}'),
 'leaders',array(select choice from counts where n=(select max(n) from counts) order by choice)) from counts
$$;
create function cfp_private.day_status(e uuid,r int,ts timestamptz) returns jsonb language plpgsql stable set search_path='' as $$
declare d cfp_private.day_polls; summary jsonb; results jsonb; phase text:='pending'; missing int; delayed int;
begin
 summary:=cfp_private.round_review(e,r);
 select count(*) filter(where g->>'kind'='postponed'),
  count(*) filter(where g->>'kind'='sport' and not exists(select from cfp_private.individual_games i
  where i.event_id=e and i.match_id=(g->>'id')::uuid and i.data @> '[{"m":1}]'))
 into delayed,missing from jsonb_array_elements(summary->'matches') g;
 select * into d from cfp_private.day_polls where event_id=e and jornada=r order by version desc limit 1;
 if found then
  if d.suspended is not null then phase:='review';
  elsif ts<d.closes then phase:='open';
  else
   results:=cfp_private.tally(d);
   phase:=case when results->>'total'='0' then 'empty' when jsonb_array_length(results->'leaders')>1 then 'tie' else 'closed' end;
  end if;
 end if;
 return jsonb_build_object('round',r,'closed',summary->>'closed_at' is not null,'pending',summary->'pending',
   'delayed',delayed,'missing',missing,'version',coalesce(d.version,0),'phase',phase,'closes',d.closes,'results',results);
end $$;

create function public.cfp_open_day(e uuid,r int,expected int,reason text) returns int language plpgsql security definer set search_path='' as $$
declare state jsonb; ids text[]; ts timestamptz; duration constant interval:='24 hours';
begin
 if not cfp_private.is_owner() then raise exception 'Acceso denegado.'; end if;
 perform from public.cfp_events where id=e and status='published' and management_bucket='current' for update;
 if not found or not cfp_private.pilot_public(e) then raise exception 'Edición no disponible.';end if;
 ts:=clock_timestamp();state:=cfp_private.day_status(e,r,ts);ids:=cfp_private.nominees(e,r);
 if not (state->>'closed')::boolean or state->>'pending'<>'0' or state->>'missing'<>'0' or cardinality(ids)=0 then
  raise exception 'Cierra la jornada y completa los MVP oficiales.';end if;
 if expected is distinct from (state->>'version')::int or state->>'phase' not in ('pending','review') then
  raise exception 'La versión cambió. Revisa la jornada.';end if;
 if expected>0 and coalesce(length(btrim(reason)),0) not between 3 and 300 then raise exception 'Indica el motivo de la reapertura.';end if;
 insert into cfp_private.day_polls values(e,r,expected+1,ids,auth.uid(),left(btrim(reason),300),ts,ts+duration,null);
 return expected+1;
end $$;
revoke all on function public.cfp_open_day(uuid,int,int,text) from public,anon;
grant execute on function public.cfp_open_day(uuid,int,int,text) to authenticated;

create function cfp_private.ballot(payload jsonb,who text,write_vote boolean) returns jsonb language plpgsql set search_path='' as $$
declare e uuid:=(payload->>'event')::uuid; r int:=(payload->>'round')::int; d cfp_private.day_polls; selected text;
begin
 if not cfp_private.pilot_public(e) then return '{"error":"Votación no disponible."}';end if;
 select * into d from cfp_private.day_polls where event_id=e and jornada=r order by version desc limit 1 for share;
 if not found or d.suspended is not null or d.version is distinct from (payload->>'version')::int or clock_timestamp()>=d.closes then
  return '{"error":"La votación cambió o terminó. Actualiza la jornada.","closed":true}';end if;
 if write_vote and not exists(select from public.cfp_events where id=e and management_bucket='current' and status='published') then return '{"error":"Edición cerrada."}';end if;
 if write_vote then
  if not coalesce(payload->>'choice'=any(d.candidates),false) then return '{"error":"Candidatura no disponible."}';end if;
  insert into cfp_private.day_votes values(e,r,d.version,who,payload->>'choice')
    on conflict(event_id,jornada,version,visitor) do update set choice=excluded.choice;
 end if;
 select choice into selected from cfp_private.day_votes where event_id=e and jornada=r and version=d.version and visitor=who;
 return jsonb_build_object('selected',selected,'results',case when selected is not null then cfp_private.tally(d) end);
end $$;
-- Keep the existing verification, receipts and throttles. Replays return current aggregate.
do $$
declare src text:=pg_get_functiondef('public.cfp_community_command(text,uuid,text,text,bigint,text,text)'::regprocedure);
begin
 if strpos(src,'if op=''predict'' then')=0 or strpos(src,'return replay.response;')=0 then raise exception 'Revisar Comunidad';end if;
 src:=replace(src,$s$('suggest','vote','report','predict')$s$,$s$('suggest','vote','report','predict','matchday','ballot')$s$);
 src:=replace(src,'return replay.response;', $s$if op='matchday' then return cfp_private.ballot(payload,browser,false);end if;return replay.response;$s$);
 src:=replace(src,'if op=''predict'' then',$s$if op='ballot' then return cfp_private.ballot(payload,browser,false);
 elsif op='matchday' then result:=cfp_private.ballot(payload,browser,true);
 elsif op='predict' then$s$);
 execute src;
end $$;

create function public.cfp_individual(e uuid,r int default null,admin boolean default false)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare ts timestamptz:=statement_timestamp(); doc jsonb; days int[]; games int; sports int;
begin
 if admin is true and not cfp_private.is_owner() then raise exception 'Acceso denegado.';end if;
 if not cfp_private.pilot_public(e) then return null;end if;
 select array_agg(distinct round order by round) into days from cfp_private.league_matches where event_id=e;
 if r is not null and not coalesce(r=any(days),false) then return null;end if;
 select count(*) into games from cfp_private.individual_games where event_id=e and (r is null or jornada=r);
 select count(*) into sports from jsonb_array_elements(cfp_private.effective_matches(e)) g where g->>'kind'='sport' and (r is null or (g->>'round')::int=r);
 if r is null then sports:=sports+(select count(*) from cfp_private.knockout_matches where event_id=e and kind='sport');end if;
 with latest as (select distinct on (jornada) * from cfp_private.day_polls where event_id=e and (r is null or jornada=r) order by jornada,version desc),
 awards as (select k,count(*) n from latest d cross join lateral jsonb_array_elements_text(cfp_private.tally(d)->'leaders') k
   where d.suspended is null and d.closes<=ts group by k)
 select coalesce(jsonb_agg(p||jsonb_build_object('c',coalesce(n,0)) order by p->>'key'),'[]') into doc
 from cfp_private.player_totals(e,r) p left join awards on k=p->>'key';
 return jsonb_build_object('players',doc,'days',coalesce(days,'{}'),'games',games,'sports',sports,'now',ts,
 'poll',case when r is not null then cfp_private.day_status(e,r,ts) end,
 'name',(select name from public.cfp_events where id=e));
end $$;
revoke all on function public.cfp_individual(uuid,int,boolean) from public;
grant execute on function public.cfp_individual(uuid,int,boolean) to anon,authenticated;
revoke all on function cfp_private.pilot_public(uuid),cfp_private.nominees(uuid,int),cfp_private.tally(cfp_private.day_polls),
 cfp_private.invalidate_day(),cfp_private.day_status(uuid,int,timestamptz),cfp_private.ballot(jsonb,text,boolean) from public,anon,authenticated;
