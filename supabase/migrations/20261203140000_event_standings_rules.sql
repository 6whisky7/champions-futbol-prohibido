-- Version the rule per league. Installing this migration changes no active rule.
alter table cfp_private.leagues
 add column ranking_rule smallint not null default 1 check (ranking_rule in (1,2)),
 add column ranking_effective_on date,
 add constraint league_ranking_rule_date check ((ranking_rule=1 and ranking_effective_on is null) or (ranking_rule=2 and ranking_effective_on is not null));

-- A group is processed as a group at each criterion. This preserves subgroups and
-- makes missing samples neutral for every member of the affected group.
create function cfp_private.rank_ev09(rows jsonb, matches jsonb, lots jsonb, stage int default 0)
returns jsonb language plpgsql stable set search_path='' as $$
declare n int=jsonb_array_length(rows); ids text[]; pair jsonb; result jsonb='[]'; item record;
  scored jsonb; label text; opponents jsonb; key text; lot jsonb; divisor_missing boolean;
begin
 if n<=1 then return rows; end if;
 select array_agg(v->>'id' order by v->>'id') into ids from jsonb_array_elements(rows)v;
 select jsonb_agg(jsonb_build_object('id',v->>'id','name',v->>'name','dg',v->'dg','victories',v->'sport_wins',
   'played',v->'sport_played','gf',v->'sport_gf','gc',v->'sport_gc') order by v->>'id') into opponents from jsonb_array_elements(rows)v;
 if stage=0 then
  if n=2 then
   select m into pair from jsonb_array_elements(matches)m where m->>'home'=any(ids) and m->>'away'=any(ids)
    and m->>'kind' not in ('pending','postponed','replay','null') and (m->>'hg')::int<>(m->>'ag')::int limit 1;
   if pair is not null then
    return (select jsonb_agg(v||jsonb_build_object('tie_reason','Enfrentamiento directo',
      'tie_opponent',case when v->>'id'=pair->>'home' then pair->>'away' else pair->>'home' end,'tie_match',pair->>'id')
      order by (v->>'id'=case when (pair->>'hg')::int>(pair->>'ag')::int then pair->>'home' else pair->>'away' end) desc)
      from jsonb_array_elements(rows)v);
   end if;
  elsif (select count(*) from jsonb_array_elements(matches)m where m->>'home'=any(ids) and m->>'away'=any(ids)
    and m->>'kind' not in ('pending','postponed','replay'))=n*(n-1)/2 then
   select jsonb_agg(v||jsonb_build_object('tie_mini_wins',(select count(*) from jsonb_array_elements(matches)m
     where m->>'home'=any(ids) and m->>'away'=any(ids) and m->>'kind' not in ('pending','postponed','replay','null')
     and ((m->>'home'=v->>'id' and (m->>'hg')::int>(m->>'ag')::int) or (m->>'away'=v->>'id' and (m->>'ag')::int>(m->>'hg')::int)))))
    into scored from jsonb_array_elements(rows)v;
   if (select count(distinct v->>'tie_mini_wins') from jsonb_array_elements(scored)v)>1 then
    select jsonb_agg(member||jsonb_build_object('mini',v->'tie_mini_wins') order by member->>'id') into opponents
     from jsonb_array_elements(opponents)member join jsonb_array_elements(scored)v on v->>'id'=member->>'id';
    for item in select (v->>'tie_mini_wins')::int wins,jsonb_agg(v||jsonb_build_object(
      'tie_reason','Minitabla de victorias','tie_mini_teams',to_jsonb(ids),'tie_mini_group',opponents)) arr
      from jsonb_array_elements(scored)v group by 1 order by 1 desc loop
     result=result||cfp_private.rank_ev09(item.arr,matches,lots,0);
    end loop;
    return result;
   end if;
  end if;
  return cfp_private.rank_ev09(rows,matches,lots,1);
 elsif stage=4 then
  key=array_to_string(ids,',');lot=lots->key;
  return (select jsonb_agg(v||jsonb_build_object('tie_reason',case when lot is null then 'Sorteo pendiente' else 'Sorteo registrado' end,
   'tie_pending',lot is null,'tie_key',key,'tie_group',opponents)
   order by case when lot is not null then array_position(array(select jsonb_array_elements_text(lot)),v->>'id') end,v->>'id') from jsonb_array_elements(rows)v);
 end if;
 if stage=1 then label='Diferencia de goles';
 elsif stage=2 then
  label='Victorias deportivas';
  select bool_or((v->>'sport_played')::bigint=0) into divisor_missing from jsonb_array_elements(rows)v;
 elsif (rows->0->>'dg')::bigint>0 then
  label='Balance de goles';
  select bool_or((v->>'sport_gf')::bigint+(v->>'sport_gc')::bigint=0) into divisor_missing from jsonb_array_elements(rows)v;
 else
  label='Goles recibidos por partido';
  select min((v->>'sport_played')::bigint)=0 or count(distinct v->>'sport_played')<>1 into divisor_missing from jsonb_array_elements(rows)v;
 end if;
 if divisor_missing then return cfp_private.rank_ev09(rows,matches,lots,stage+1); end if;
 -- At most eight games per team, with int goal counts. Using 30 places distinguishes
 -- all distinct fractions in the supported range and puts equal fractions in one group.
 for item in select (
   case stage when 1 then (v->>'dg')::numeric
    when 2 then (v->>'sport_wins')::numeric(50,30)/nullif((v->>'sport_played')::numeric,0)
    else case when label='Balance de goles' then (v->>'sport_gf')::numeric(50,30)/nullif((v->>'sport_gf')::numeric+(v->>'sport_gc')::numeric,0)
     else -(v->>'sport_gc')::numeric(50,30)/nullif((v->>'sport_played')::numeric,0) end end
   )::numeric(50,30) criterion,jsonb_agg(v order by v->>'id') arr from jsonb_array_elements(rows)v group by 1 order by 1 desc loop
  if jsonb_array_length(item.arr)=1 then
   result=result||(item.arr->0||jsonb_build_object('tie_reason',label,'tie_group',opponents));
  elsif jsonb_array_length(item.arr)<n then
   select jsonb_agg(v||jsonb_build_object('tie_reason',label,'tie_group',opponents)) into scored from jsonb_array_elements(item.arr)v;
   result=result||cfp_private.rank_ev09(scored,matches,lots,stage+1);
  else
   result=result||cfp_private.rank_ev09(item.arr,matches,lots,stage+1);
  end if;
 end loop;
 return result;
end;$$;
revoke all on function cfp_private.rank_ev09(jsonb,jsonb,jsonb,int) from public,anon,authenticated;

create function cfp_private.league_sport_samples(official jsonb)
returns jsonb language sql immutable set search_path='' as $$
 with side as (
  select x.team,x.gf,x.gc from jsonb_to_recordset(official) as m(kind text,home text,away text,hg int,ag int)
  cross join lateral (values (m.home,m.hg,m.ag),(m.away,m.ag,m.hg))x(team,gf,gc) where m.kind='sport'
 ), totals as (
  select team,count(*) played,count(*) filter(where gf>gc) wins,sum(gf) gf,sum(gc) gc,count(*) filter(where gc=0) clean
  from side group by team
 )
 select coalesce(jsonb_object_agg(team,jsonb_build_object('sport_played',played,'sport_wins',wins,
  'sport_gf',gf,'sport_gc',gc,'sport_clean',clean)),'{}') from totals;
$$;
revoke all on function cfp_private.league_sport_samples(jsonb) from public,anon,authenticated;

create function cfp_private.rank_league(teams jsonb, board jsonb, official jsonb, lots jsonb, rule smallint)
returns jsonb language plpgsql stable set search_path='' as $$
declare samples jsonb=cfp_private.league_sport_samples(official); raw jsonb; r jsonb='[]'; result jsonb; g record;
 item jsonb; pos int=0; tie_start int; lastkey text='';
begin
 with side as (
   select x.team,x.gf,x.gc,m.kind from jsonb_to_recordset(board) as m(kind text,home text,away text,hg int,ag int)
   cross join lateral (values (m.home,m.hg,m.ag),(m.away,m.ag,m.hg))x(team,gf,gc)
   where m.kind not in ('pending','postponed','replay')
 ), totals as (
   select team,count(*) pj,count(*) filter(where kind='null') pn,
     count(*) filter(where kind<>'null' and gf>gc) pg,count(*) filter(where kind<>'null' and gc>gf) pp,
     coalesce(sum(gf) filter(where kind<>'null'),0) gf,coalesce(sum(gc) filter(where kind<>'null'),0) gc,
     count(*) filter(where kind not in ('null','sport','live')) administrative,
     count(*) filter(where kind='live') live_games
   from side group by team
 )
 select coalesce(jsonb_agg(t||jsonb_build_object('pj',coalesce(s.pj,0),'pn',coalesce(s.pn,0),'pg',coalesce(s.pg,0),
  'pp',coalesce(s.pp,0),'gf',coalesce(s.gf,0),'gc',coalesce(s.gc,0)+dq.extra,'administrative_gc',dq.extra,
  'dg',coalesce(s.gf,0)-coalesce(s.gc,0)-dq.extra,'administrative_games',coalesce(s.administrative,0),
  'live_games',coalesce(s.live_games,0),'points',case when dq.extra>0 then -12 else coalesce(s.pg,0)*3 end)
  ||coalesce(samples->(t->>'id'),'{"sport_played":0,"sport_wins":0,"sport_gf":0,"sport_gc":0,"sport_clean":0}')
  order by t->>'id'),'[]') into raw
 from jsonb_array_elements(teams)t left join totals s on s.team=t->>'id'
 cross join lateral (select case when (t->>'dq')::boolean then 100 else 0 end extra)dq;
 if not exists(select 1 from jsonb_array_elements(raw)v where (v->>'pj')::int>0) then
  return (select coalesce(jsonb_agg(v||jsonb_build_object('position',posn) order by posn),'[]')
    from (select v,row_number() over(order by lower(v->>'name'),v->>'name',v->>'id') posn from jsonb_array_elements(raw)v) roster);
 end if;
 for g in select (v->>'dq')::boolean dq,(v->>'points')::int pts,jsonb_agg(v order by ord) arr
  from jsonb_array_elements(raw) with ordinality t(v,ord) group by 1,2 order by 1,2 desc loop
  if g.dq then r=r||g.arr;
  elsif rule=2 then r=r||cfp_private.rank_ev09(g.arr,official,lots);
  else r=r||cfp_private.rank_ties(g.arr,official,lots,true);end if;
 end loop;
 result='[]';
 for item in select value from jsonb_array_elements(r) loop
  pos=pos+1;
  if not coalesce((item->>'tie_pending')::boolean,false) or lastkey<>coalesce(item->>'tie_key','') then tie_start=pos;end if;
  result=result||jsonb_build_array(item||jsonb_build_object('position',tie_start));lastkey=coalesce(item->>'tie_key','');
 end loop;
 return result;
end;$$;
revoke all on function cfp_private.rank_league(jsonb,jsonb,jsonb,jsonb,smallint) from public,anon,authenticated;

create function cfp_private.league_ranking(e uuid, include_live boolean, override_rule smallint default null)
returns jsonb language plpgsql stable set search_path='' as $$
declare l cfp_private.leagues; ms jsonb; official jsonb; teams jsonb;
begin
 select * into l from cfp_private.leagues where event_id=e;official=cfp_private.effective_matches(e);
 teams=case when l.state in ('active','closed') then l.teams else cfp_private.league_approved(e) end;
 ms=official;
 if include_live and l.state='active' then
  select coalesce(jsonb_agg(case when c.match_id is null then m else m||jsonb_build_object('kind','live','hg',c.hg,'ag',c.ag) end),'[]') into ms
  from jsonb_array_elements(official)m left join cfp_private.live_control c on c.event_id=e and c.match_id=(m->>'id')::uuid
   and c.phase='league' and c.source_key=md5(m::text) and c.finished_at is null and c.kickoff_at<=statement_timestamp()
   and m->>'kind' in ('pending','postponed','replay');
 end if;
 return cfp_private.rank_league(teams,ms,official,
  case when override_rule is not null and override_rule<>l.ranking_rule then '{}'::jsonb else coalesce(l.lots,'{}') end,
  coalesce(override_rule,l.ranking_rule,1::smallint));
end;$$;
revoke all on function cfp_private.league_ranking(uuid,boolean,smallint) from public,anon,authenticated;

create or replace function cfp_private.league_table(e uuid) returns jsonb
language sql stable set search_path='' as $$
 select cfp_private.league_ranking(e,true);
$$;


-- Keep historical snapshots in their stored order and add only the new read-time sample.
create function cfp_private.league_frozen_table(final_rows jsonb, official jsonb) returns jsonb
language sql stable set search_path='' as $$
 with samples as (select cfp_private.league_sport_samples(official) data)
 select coalesce(jsonb_agg(v||coalesce(data->(v->>'id'),'{"sport_played":0,"sport_wins":0,"sport_gf":0,"sport_gc":0,"sport_clean":0}') order by ord),'[]')
 from jsonb_array_elements(final_rows) with ordinality f(v,ord) cross join samples;
$$;
revoke all on function cfp_private.league_frozen_table(jsonb,jsonb) from public,anon,authenticated;

create or replace function public.cfp_league_read(e uuid, admin boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l cfp_private.leagues; event_row public.cfp_events; live_count bigint; official jsonb;
begin
  admin := coalesce(admin, false);
  if admin then
    if not cfp_private.is_owner() then raise exception 'Acceso denegado'; end if;
  elsif not exists(select 1 from public.cfp_events where id=e and status in ('published','finished') and not coalesce(is_test,false) and public_visibility<>'private' and management_bucket<>'trash') then return null;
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
  live_count=case when l.state='active' then cfp_private.league_live_count(e) else 0 end;
  official=cfp_private.effective_matches(e);
  return jsonb_build_object('state',l.state,'revision',l.revision,'seed',l.seed,'rounds',l.rounds,
    'qualified',l.qualified,'format',l.format,'teams',l.teams,'matches',official,'ranking_rule',l.ranking_rule,'ranking_effective_on',l.ranking_effective_on,'margin',case when coalesce((l.confirmed_setup->'setup'->>'mercy')::boolean,true) then coalesce((l.confirmed_setup->'setup'->>'mercy_margin')::int,4) end,
    'live_count',live_count,
    'draws',cfp_private.league_public_draws(e),'table',case when l.state='closed' then cfp_private.league_frozen_table(l.final_table,official) else cfp_private.league_ranking(e,live_count>0) end) || case when live_count>0 then jsonb_build_object('confirmed_table',cfp_private.league_ranking(e,false)) else '{}'::jsonb end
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



-- Return the ordinary table plus the confirmed base only while the live table differs.
-- No statistical or privacy fields are obtained from private application records.
create function public.cfp_simulate_league(e uuid, expected int, scenarios jsonb) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare ev public.cfp_events; l cfp_private.leagues; ms jsonb; changes jsonb; season jsonb; margin int;
begin
 select * into ev from public.cfp_events where id=e and status='published'
  and not coalesce(is_test,false) and public_visibility<>'private' and management_bucket<>'trash';
 if not found then return null; end if;
 select * into l from cfp_private.leagues where event_id=e and state='active';
 if not found then return jsonb_build_object('error','La simulación requiere una liguilla en curso.'); end if;
 if expected is distinct from l.revision then return jsonb_build_object('error','Cambió la competición. Actualiza la base de la simulación.','stale',true);end if;
 if jsonb_typeof(scenarios) is distinct from 'array' then return jsonb_build_object('error','Escenario inválido.');end if;
 if jsonb_array_length(scenarios)>8 then return jsonb_build_object('error','Puedes simular hasta ocho partidos a la vez.');end if;
 season=coalesce(l.confirmed_setup->'setup',ev.competition_setup);
 margin=case when coalesce((season->>'mercy')::boolean,true) then coalesce((season->>'mercy_margin')::int,4) end;
 ms=cfp_private.effective_matches(e);
 if exists(select 1 from jsonb_array_elements(scenarios)s
  where jsonb_typeof(s) is distinct from 'object' or coalesce(s->>'id','')!~'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
   or jsonb_typeof(s->'hg') is distinct from 'number' or jsonb_typeof(s->'ag') is distinct from 'number'
   or coalesce(s->>'hg','')!~'^[0-9]{1,10}$' or coalesce(s->>'ag','')!~'^[0-9]{1,10}$') then
  return jsonb_build_object('error','Introduce goles enteros no negativos.');end if;
 if exists(select 1 from jsonb_array_elements(scenarios)s
  where (s->>'hg')::bigint>2147483647 or (s->>'ag')::bigint>2147483647 or (s->>'hg')::bigint=(s->>'ag')::bigint
   or abs((s->>'hg')::bigint-(s->>'ag')::bigint)>margin) then
  return jsonb_build_object('error','Debe haber un ganador. Un empate exige gol de oro. Respeta la diferencia máxima de esta edición.');end if;
 if exists(select 1 from jsonb_array_elements(scenarios)s group by s->>'id' having count(*)>1) or
  exists(select 1 from jsonb_array_elements(scenarios)s where not exists(select 1 from jsonb_array_elements(ms)m
   where m->>'id'=s->>'id' and m->>'kind' in ('pending','postponed','replay'))) then
  return jsonb_build_object('error','Selecciona partidos pendientes distintos de esta liguilla.');end if;
 select coalesce(jsonb_object_agg(s->>'id',jsonb_build_object('kind','sport','hg',s->'hg','ag',s->'ag')),'{}')
  into changes from jsonb_array_elements(scenarios)s;
 select coalesce(jsonb_agg(m||coalesce(changes->(m->>'id'),'{}') order by ord),'[]') into ms
  from jsonb_array_elements(ms) with ordinality x(m,ord);
 return jsonb_build_object('revision',l.revision,'ranking_rule',l.ranking_rule,
  'table',cfp_private.rank_league(l.teams,ms,ms,case when changes='{}' then l.lots else '{}' end,l.ranking_rule));
end;$$;
revoke all on function public.cfp_simulate_league(uuid,int,jsonb) from public,anon,authenticated;
grant execute on function public.cfp_simulate_league(uuid,int,jsonb) to anon,authenticated;

create function public.cfp_preview_disqualification(e uuid, team uuid, expected int) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare l cfp_private.leagues; ts jsonb; official jsonb; updated jsonb; changes jsonb;
begin
 if not cfp_private.is_owner() then raise exception 'Acceso denegado';end if;
 select * into l from cfp_private.leagues where event_id=e and state='active';
 if not found or expected is distinct from l.revision then raise exception 'Cambió la competición. Recarga antes de revisar.';end if;
 if not exists(select 1 from jsonb_array_elements(l.teams)t where t->>'id'=team::text and not (t->>'dq')::boolean)
  then raise exception 'Equipo inexistente o ya descalificado';end if;
 select jsonb_agg(case when t->>'id'=team::text then t||'{"dq":true}' else t end order by ord) into ts
  from jsonb_array_elements(l.teams) with ordinality x(t,ord);
 official=cfp_private.effective_matches(e);
 with affected as (
  select m,case when exists(select 1 from jsonb_array_elements(ts)t where (t->>'dq')::boolean and t->>'id'<>team::text and t->>'id' in (m->>'home',m->>'away')) then 'null'
    when m->>'home'=team::text then 'absence_home' else 'absence_away' end kind
  from jsonb_array_elements(official)m where team::text in (m->>'home',m->>'away')
 ), replaced as (
  select m,m||jsonb_build_object('kind',kind,'hg',case when kind='absence_away' then 3 else 0 end,
    'ag',case when kind='absence_home' then 3 else 0 end) replacement from affected
 )
 select coalesce(jsonb_object_agg(m->>'id',replacement),'{}') into changes from replaced;
 select coalesce(jsonb_agg(coalesce(changes->(m->>'id'),m) order by ord),'[]') into updated
  from jsonb_array_elements(official) with ordinality x(m,ord);
 return jsonb_build_object('revision',l.revision,'before',cfp_private.league_ranking(e,false),
 'after',cfp_private.rank_league(ts,updated,updated,'{}',l.ranking_rule),
  'changes',(select coalesce(jsonb_agg(jsonb_build_object('before',m,'after',changes->(m->>'id'),
   'original',(select jsonb_build_object('id',lm.id,'kind',lm.kind,'hg',lm.hg,'ag',lm.ag) from cfp_private.league_matches lm
     where lm.event_id=e and lm.id=(m->>'id')::uuid))
 order by (m->>'round')::int,(m->>'game_order')::int),'[]') from jsonb_array_elements(official)m where changes ? (m->>'id')));
end;$$;
revoke all on function public.cfp_preview_disqualification(uuid,uuid,int) from public,anon,authenticated;
grant execute on function public.cfp_preview_disqualification(uuid,uuid,int) to authenticated;

create function cfp_private.ranking_rule_change(e uuid, expected int, effective date, apply boolean, actor uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare ev public.cfp_events; l cfp_private.leagues; before_rank jsonb; after_rank jsonb; current_day date=(statement_timestamp() at time zone 'America/Costa_Rica')::date;
begin
 if apply is null or effective is null or effective<>current_day then raise exception 'Selecciona la fecha vigente de Costa Rica.';end if;
 if apply then select * into ev from public.cfp_events where id=e for update;
 else select * into ev from public.cfp_events where id=e;end if;
 if ev.id is null or ev.status not in ('draft','published') then raise exception 'El evento no admite cambiar su reglamento.';end if;
 select * into l from cfp_private.leagues where event_id=e;
 if not found or l.state not in ('preview','active') or l.final_table is not null then raise exception 'La clasificación ya está fijada o la liguilla todavía no existe.';end if;
 if l.revision is distinct from expected then raise exception 'La competición cambió. Revisa la comparación antes de confirmar.';end if;
 if l.ranking_rule=2 then raise exception 'El reglamento EV09 ya está vigente.';end if;
 if l.lots<>'{}'::jsonb or exists(select 1 from cfp_private.knockouts k where k.event_id=e) then
  raise exception 'Hay un sorteo de desempate o un cuadro guardado. Se conserva su reglamento.';end if;
 if exists(select 1 from cfp_private.live_control c where c.event_id=e and c.finished_at is null) then
  raise exception 'Hay un reloj abierto. Espera a que termine el control del partido.';end if;
 if apply and exists(select 1 from cfp_private.league_matches m where m.event_id=e
   and m.kind in ('pending','postponed','replay') and m.scheduled_at between statement_timestamp()-interval '5 minutes' and statement_timestamp()+interval '12 minutes') then
  raise exception 'Hay un partido cerca de su inicio. Espera una pausa para aplicar el reglamento.';end if;
 before_rank=cfp_private.league_ranking(e,false);
 after_rank=cfp_private.league_ranking(e,false,2::smallint);
 if apply then
  update cfp_private.leagues set ranking_rule=2,ranking_effective_on=effective,revision=revision+1 where event_id=e;
  insert into cfp_private.league_history(event_id,actor,action,reason,before_value,after_value)
   values(e,actor,'ranking_rule','Reglamento EV09: nuevo desempate aplicado a toda la liguilla.',
    jsonb_build_object('rule',1,'table',before_rank,'revision',l.revision),
    jsonb_build_object('rule',2,'effective_on',effective,'table',after_rank,'revision',l.revision+1));
 end if;
 return jsonb_build_object('before',before_rank,'after',after_rank,'effective_on',effective,'revision',l.revision+case when apply then 1 else 0 end,'applied',apply);
end;$$;
revoke all on function cfp_private.ranking_rule_change(uuid,int,date,boolean,uuid) from public,anon,authenticated;

create function public.cfp_update_ranking_rule(e uuid, expected int, effective date, apply boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if not cfp_private.is_owner() then raise exception 'Acceso denegado';end if;
 return cfp_private.ranking_rule_change(e,expected,effective,apply,auth.uid());
end;$$;
revoke all on function public.cfp_update_ranking_rule(uuid,int,date,boolean) from public,anon,authenticated;
grant execute on function public.cfp_update_ranking_rule(uuid,int,date,boolean) to authenticated;




-- Keep the fast continuous feed for open clocks. During idle periods a revision
-- token lets clients skip ranking, bracket assembly and JSON transfer.
create function public.cfp_match_feed_idle(e uuid, scope text, seen text default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare ev public.cfp_events; l cfp_private.leagues; stamp text;
begin
 if scope not in ('competition','bracket') or scope is null then return null;end if;
 select * into ev from public.cfp_events where id=e and status in ('published','finished') and not coalesce(is_test,false)
  and public_visibility<>'private' and management_bucket<>'trash';
 if not found then return null;end if;
 select * into l from cfp_private.leagues where event_id=e;
 if l.state in ('active','closed') and not exists(select 1 from cfp_private.live_control c where c.event_id=e and c.finished_at is null) then
  select md5(jsonb_build_array(ev.updated_at,ev.status,ev.name,l.revision,l.ranking_rule,
    (select k.revision from cfp_private.knockouts k where k.event_id=e),
    (select jsonb_agg(jsonb_build_array(w.match_id,w.revision,w.updated_at) order by w.match_id) from cfp_private.live_working w where w.event_id=e),
    (select jsonb_agg(jsonb_build_array(c.match_id,c.revision,c.finished_at) order by c.match_id) from cfp_private.live_control c where c.event_id=e))::text)
  into stamp;
 end if;
 if stamp is not null and stamp=seen then return jsonb_build_object('stamp',stamp,'unchanged',true);end if;
 return jsonb_build_object('stamp',stamp,'feed',public.cfp_match_feed(e,scope));
end;$$;
revoke all on function public.cfp_match_feed_idle(uuid,text,text) from public,anon,authenticated;
grant execute on function public.cfp_match_feed_idle(uuid,text,text) to anon,authenticated;
