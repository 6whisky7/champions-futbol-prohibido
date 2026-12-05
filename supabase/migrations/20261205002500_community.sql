create table cfp_private.community_config (
  singleton boolean primary key default true check(singleton),
  suggestions boolean not null default false,
  votes boolean not null default false,
  predictions boolean not null default false
);
insert into cfp_private.community_config default values;

create table cfp_private.community_ideas (
  id uuid primary key default gen_random_uuid(),
  category text not null check(category in ('games','tournaments','web','other')),
  title text not null check(char_length(title) between 5 and 80),
  body text not null check(char_length(body) between 15 and 500),
  state text not null default 'voting' check(state in ('voting','approved','done','dismissed','hidden')),
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null default (clock_timestamp()+interval '90 days'),
  reviewed_at timestamptz,
  reviewed_by uuid,
  positive integer not null default 0 check(positive>=0),
  negative integer not null default 0 check(negative>=0)
);
create index community_ideas_expiry on cfp_private.community_ideas(expires_at);
create index community_ideas_public_order on cfp_private.community_ideas(created_at desc,id desc) where state<>'hidden';

create table cfp_private.community_votes (
  idea uuid not null references cfp_private.community_ideas(id) on delete cascade,
  visitor text not null,
  slot smallint not null check(slot between 1 and 5),
  direction smallint not null check(direction in (-1,1)),
  began_at timestamptz not null default clock_timestamp(),
  primary key(idea,visitor,slot)
);
create table cfp_private.community_reports (
  idea uuid not null references cfp_private.community_ideas(id) on delete cascade,
  visitor text not null,
  reason text not null check(reason in ('spam','harassment','privacy','other')),
  created_at timestamptz not null default clock_timestamp(),
  reviewed_at timestamptz,
  primary key(idea,visitor)
);
create table cfp_private.community_limits (
  digest text not null,
  scope text not null,
  period bigint not null,
  hits int not null default 1,
  expires_at timestamptz not null,
  primary key(digest,scope,period)
);
create index community_limits_expiry on cfp_private.community_limits(expires_at);
create table cfp_private.community_receipts (
  id uuid primary key,
  visitor text not null,
  signature text not null,
  response jsonb not null,
  expires_at timestamptz not null default (clock_timestamp()+interval '2 days')
);
create index community_receipts_expiry on cfp_private.community_receipts(expires_at);

create table cfp_private.community_predictions (
  event_id uuid not null references public.cfp_events(id),
  match_id uuid not null,
  home uuid not null,
  away uuid not null,
  home_votes int not null default 0 check(home_votes>=0),
  away_votes int not null default 0 check(away_votes>=0),
  primary key(event_id,match_id)
);
create table cfp_private.community_prediction_votes (
  event_id uuid not null,
  match_id uuid not null,
  visitor text not null,
  side text not null check(side in ('home','away')),
  updated_at timestamptz not null default clock_timestamp(),
  primary key(event_id,match_id,visitor),
  foreign key(event_id,match_id) references cfp_private.community_predictions(event_id,match_id) on delete cascade
);
alter table cfp_private.community_config enable row level security;
alter table cfp_private.community_ideas enable row level security;
alter table cfp_private.community_votes enable row level security;
alter table cfp_private.community_reports enable row level security;
alter table cfp_private.community_limits enable row level security;
alter table cfp_private.community_receipts enable row level security;
alter table cfp_private.community_predictions enable row level security;
alter table cfp_private.community_prediction_votes enable row level security;
revoke all on cfp_private.community_config,cfp_private.community_ideas,cfp_private.community_votes,cfp_private.community_reports,
 cfp_private.community_limits,cfp_private.community_receipts,cfp_private.community_predictions,cfp_private.community_prediction_votes
 from public,anon,authenticated;

create function public.cfp_community_list(order_by text, page integer) returns jsonb
language sql stable security definer set search_path='' as $$
 with items as (
   select id,category,title,body,state,created_at,positive,negative,row_number() over (
     order by case when order_by='oldest' then created_at end asc,
      case when order_by='support' then positive-negative when order_by='votes' then positive+negative end desc,
      created_at desc,id desc) as position
   from cfp_private.community_ideas where state<>'hidden' and expires_at>statement_timestamp()
    and (order_by is distinct from 'done' or state='done')
 ), bounds as (select greatest(0,least(coalesce(page,0),49))*12 as start_at)
 select jsonb_build_object('suggestions',c.suggestions,'votes',c.votes,'more',exists(
   select 1 from items,bounds where position=start_at+13),
   'ideas',(select coalesce(jsonb_agg(to_jsonb(i)-'position' order by position),'[]')
            from items i,bounds where position between start_at+1 and start_at+12))
 from cfp_private.community_config c where c.singleton;
$$;

create function cfp_private.prediction_context(e uuid,mid uuid)
returns table(home uuid,away uuid,accepting boolean) language sql stable set search_path='' as $$
 with event as (
   select status,management_bucket from public.cfp_events where id=e and status in ('published','finished')
     and not coalesce(is_test,false) and public_visibility<>'private' and management_bucket<>'trash'
 ), match as (
   select m.home,m.away,(l.state='active' and not exists(select 1 from jsonb_array_elements(l.teams) t
     where t->>'dq'='true' and t->>'id' in (m.home::text,m.away::text))) as active,m.kind
   from cfp_private.league_matches m join cfp_private.leagues l using(event_id)
   where m.event_id=e and m.id=mid and l.state in ('active','closed')
   union all
   select m.home,m.away,k.state='active',m.kind from cfp_private.knockout_matches m
   join cfp_private.knockouts k using(event_id)
   where m.event_id=e and m.id=mid and k.state in ('active','finished')
 )
 select match.home,match.away,event.status='published' and event.management_bucket='current'
   and match.active and match.kind in ('pending','postponed','replay')
   and not exists(select 1 from cfp_private.live_control where event_id=e and match_id=mid)
   and not exists(select 1 from cfp_private.match_lineups where event_id=e and match_id=mid)
   and exists(select 1 from cfp_private.community_config where singleton and predictions)
 from event,match where match.home is not null and match.away is not null;
$$;

create function public.cfp_community_prediction(e uuid,mid uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('open',ctx.accepting and
   (p.home is null or (p.home=ctx.home and p.away=ctx.away)),
   'home',coalesce(case when p.home=ctx.home and p.away=ctx.away then p.home_votes end,0),
   'away',coalesce(case when p.home=ctx.home and p.away=ctx.away then p.away_votes end,0))
 from cfp_private.prediction_context(e,mid) ctx left join cfp_private.community_predictions p
     on p.event_id=e and p.match_id=mid;
$$;

create function cfp_private.community_rate(digest text,scope text,seconds int,maximum int) returns boolean
language plpgsql set search_path='' as $$
declare period bigint := floor(extract(epoch from clock_timestamp())/seconds);
        count_hits int;
begin
 insert into cfp_private.community_limits as limits(digest,scope,period,expires_at)
 values(digest,scope,period,to_timestamp((period+1)*seconds))
 on conflict on constraint community_limits_pkey do update
 set hits=least(limits.hits+1,maximum+1) returning hits into count_hits;
 return count_hits<=maximum;
end;
$$;

create function cfp_private.community_prediction_vote(e uuid,mid uuid,visitor text,pick text) returns jsonb
language plpgsql set search_path='' as $$
declare context record; tally cfp_private.community_predictions; previous text;
begin
 if e is null or mid is null or pick is null or pick not in ('home','away') then
   return jsonb_build_object('error','Elige un equipo del partido.');
 end if;
 -- The clock and official result operations use this same event lock.
 -- Give precedence to an in-flight sporting operation and allow a safe retry.
 begin
   perform 1 from public.cfp_events where id=e and status='published' for update nowait;
 exception when lock_not_available then
   return jsonb_build_object('error','El partido se está actualizando. Reintenta.', 'retry',true);
 end;
 select * into context from cfp_private.prediction_context(e,mid);
 if not found or not context.accepting then
   return jsonb_build_object('error','Las predicciones de este partido están cerradas.', 'closed',true);
 end if;
 insert into cfp_private.community_predictions(event_id,match_id,home,away)
 values(e,mid,context.home,context.away) on conflict do nothing;
 select * into tally from cfp_private.community_predictions where event_id=e and match_id=mid;
 if tally.home<>context.home or tally.away<>context.away then
   return jsonb_build_object('error','Cambió el cruce. Las predicciones están cerradas.', 'closed',true);
 end if;
 select side into previous from cfp_private.community_prediction_votes v
 where v.event_id=e and v.match_id=mid and v.visitor=community_prediction_vote.visitor;
 if previous is distinct from pick then
   insert into cfp_private.community_prediction_votes(event_id,match_id,visitor,side) values(e,mid,visitor,pick)
   on conflict on constraint community_prediction_votes_pkey do update set side=excluded.side,updated_at=clock_timestamp();
   update cfp_private.community_predictions set
     home_votes=home_votes+(pick='home')::int-coalesce((previous='home')::int,0),
     away_votes=away_votes+(pick='away')::int-coalesce((previous='away')::int,0)
   where event_id=e and match_id=mid returning * into tally;
 end if;
 return jsonb_build_object('open',true,'home',tally.home_votes,'away',tally.away_votes);
end;
$$;

create function cfp_private.community_idea_command(op text,p jsonb,visitor text,cfg cfp_private.community_config)
returns jsonb language plpgsql set search_path='' as $$
declare idea cfp_private.community_ideas; previous cfp_private.community_votes;
 text_title text; text_body text; combined text; cast_vote smallint; last_direction smallint:=0;
 was_held boolean; new_id uuid;
begin
 if op='suggest' then
   if not cfg.suggestions then return jsonb_build_object('error','El envío de sugerencias está pausado.'); end if;
   text_title:=btrim(p->>'title'); text_body:=btrim(p->>'body');
   if coalesce(char_length(text_title),0) not between 5 and 80 or coalesce(char_length(text_body),0) not between 15 and 500
    or coalesce(p->>'category','') not in ('games','tournaments','web','other') then
     return jsonb_build_object('error','Revisa la categoría y la longitud de la propuesta.');
   end if;
   combined:=lower(text_title||' '||text_body);
   if combined ~ '[@]|[0-9][0-9 ()+.\-]{6,}[0-9]'
     or combined ~ '(tel[eé]fono|whatsapp|domicilio|direcci[oó]n|contrase[nñ]a|c[eé]dula)[[:space:]]*[:=]' then
     return jsonb_build_object('error','Retira los datos privados o de contacto antes de publicar.');
   end if;
   was_held:=combined ~ 'https?[:/]|www[.]|[[:alnum:]][.](com|net|org|app|gg|xyz|io|me|cr)([^[:alnum:]]|$)|[<>]'
     or combined ~ '\m(idiota|imb[eé]cil|est[uú]pido|est[uú]pida|imbecil|maric[oó]n|put[ao]s?|pendej[ao]s?)\M'
     or combined ~ '(te voy a matar|voy a doxear|tu direcci[oó]n es)';
   insert into cfp_private.community_ideas(category,title,body,state)
   values(p->>'category',text_title,text_body,case when was_held then 'hidden' else 'voting' end) returning id into new_id;
   return jsonb_build_object('id',new_id,'held',was_held);
 end if;
 if coalesce(p->>'id','') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' then
   return jsonb_build_object('error','Sugerencia no disponible.');
 end if;
 select * into idea from cfp_private.community_ideas where id=(p->>'id')::uuid
   and state<>'hidden' and expires_at>clock_timestamp() for update;
 if not found then return jsonb_build_object('error','Sugerencia no disponible.'); end if;
 if op='report' then
   if coalesce(p->>'reason','') not in ('spam','harassment','privacy','other') then
     return jsonb_build_object('error','Selecciona un motivo para el reporte.');
   end if;
   insert into cfp_private.community_reports(idea,visitor,reason) values(idea.id,visitor,p->>'reason') on conflict do nothing;
   return jsonb_build_object('reported',true);
 end if;
 if not cfg.votes or idea.state<>'voting' then
   return jsonb_build_object('error','La votación está cerrada.');
 end if;
 if coalesce(p->>'direction','') not in ('-1','1') then return jsonb_build_object('error','Elige un voto.'); end if;
 cast_vote:=(p->>'direction')::smallint;
 select * into previous from cfp_private.community_votes v
   where v.idea=idea.id and v.visitor=community_idea_command.visitor order by v.slot desc limit 1;
 if found and previous.began_at>clock_timestamp()-interval '24 hours' then
   last_direction:=previous.direction;
   if last_direction<>cast_vote then
     update cfp_private.community_votes v set direction=cast_vote
     where v.idea=idea.id and v.visitor=community_idea_command.visitor and v.slot=previous.slot;
   end if;
 else
   if previous.slot>=5 then return jsonb_build_object('error','Alcanzaste el límite de cinco votos en esta idea.'); end if;
   insert into cfp_private.community_votes(idea,visitor,slot,direction) values(idea.id,visitor,coalesce(previous.slot,0)+1,cast_vote);
 end if;
 if cast_vote<>last_direction then
   update cfp_private.community_ideas set
     positive=positive+(cast_vote=1)::int-(last_direction=1)::int,
     negative=negative+(cast_vote=-1)::int-(last_direction=-1)::int
   where id=idea.id returning * into idea;
 end if;
 return jsonb_build_object('positive',idea.positive,'negative',idea.negative);
end;
$$;

create function public.cfp_community_command(op text,k uuid,browser text,network text,issued bigint,raw text,proof text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare secret text; message text; expected text; payload jsonb; result jsonb;
 sig text; replay cfp_private.community_receipts; cfg cfp_private.community_config;
 now_seconds bigint:=floor(extract(epoch from clock_timestamp()));
begin
 if coalesce(op,'') not in ('suggest','vote','report','predict') or k is null
   or coalesce(browser,'') !~ '^[a-f0-9]{64}$' or coalesce(network,'') !~ '^[a-f0-9]{64}$'
   or issued is null or issued not between now_seconds-120 and now_seconds+15
   or raw is null or octet_length(raw)>2000 or coalesce(proof,'') !~ '^[a-f0-9]{64}$' then
   return jsonb_build_object('error','Solicitud de comunidad inválida.');
 end if;
 select signing_key into secret from cfp_private.ingress_config where singleton;
 if secret is null then return jsonb_build_object('error','La participación todavía no está habilitada.'); end if;
 message:=concat_ws(E'\n','community-v1',op,k::text,browser,network,issued::text,raw);
 expected:=encode(extensions.hmac(convert_to(message,'UTF8'),convert_to(secret,'UTF8'),'sha256'),'hex');
 if extensions.digest(proof,'sha256')<>extensions.digest(expected,'sha256') then
   return jsonb_build_object('error','Solicitud de comunidad no autorizada.');
 end if;
 payload:=raw::jsonb;
 sig:=encode(extensions.digest(convert_to(op||E'\n'||raw,'UTF8'),'sha256'),'hex');
 perform pg_advisory_xact_lock(hashtextextended(k::text,40121));
 select * into replay from cfp_private.community_receipts where id=k;
 if found then
   if replay.visitor=browser and replay.signature=sig then return replay.response; end if;
   return jsonb_build_object('error','Referencia de reintento inválida.');
 end if;
 select * into cfg from cfp_private.community_config where singleton;
 if (op='suggest' and not cfg.suggestions) or (op='vote' and not cfg.votes) or (op='predict' and not cfg.predictions) then
   return jsonb_build_object('error','Esta participación está pausada.');
 end if;
 if not cfp_private.community_rate(network,'net:'||op,3600,case op when 'suggest' then 8 when 'report' then 30 else 240 end)
    or not cfp_private.community_rate(browser,'browser:'||op,case op when 'suggest' then 86400 else 60 end,
      case op when 'suggest' then 2 when 'report' then 6 else 12 end) then
   return jsonb_build_object('error','Has alcanzado el límite temporal. Vuelve a intentarlo más tarde.', 'limited',true);
 end if;
 if op='predict' then
   result:=cfp_private.community_prediction_vote((payload->>'event')::uuid,(payload->>'match')::uuid,browser,payload->>'side');
 else
   result:=cfp_private.community_idea_command(op,payload,browser,cfg);
 end if;
 if not (result ? 'error') then
   insert into cfp_private.community_receipts(id,visitor,signature,response) values(k,browser,sig,result);
 end if;
 return result;
end;
$$;

create function public.cfp_community_admin(order_by text,page integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not cfp_private.is_owner() then raise exception 'Acceso denegado.'; end if;
 return (select jsonb_build_object('flags',to_jsonb(c)-'singleton','ideas',(
   select coalesce(jsonb_agg(to_jsonb(i)), '[]') from (
     select idea.*,coalesce((select jsonb_agg(jsonb_build_object('reason',r.reason,'reviewed',r.reviewed_at is not null)
       order by r.created_at desc) from (select * from cfp_private.community_reports
       where community_reports.idea=idea.id order by created_at desc limit 20) r),'[]') as reports,
       (select count(*) from cfp_private.community_reports r where r.idea=idea.id and r.reviewed_at is null) as pending_reports
     from cfp_private.community_ideas idea where idea.expires_at>statement_timestamp()
     order by case when order_by='votes' then positive+negative when order_by='reports' then
       (select count(*) from cfp_private.community_reports r where r.idea=idea.id and r.reviewed_at is null) end desc,
       created_at desc, id desc
     limit 13 offset greatest(0,least(coalesce(page,0),49))*12
   ) i)) from cfp_private.community_config c where singleton);
end;
$$;

create function public.cfp_community_moderate(id uuid,operation text,data jsonb) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not cfp_private.is_owner() then raise exception 'Acceso denegado.'; end if;
 if operation='flags' then
   update cfp_private.community_config set
     suggestions=coalesce((data->>'suggestions')::boolean,false),
     votes=coalesce((data->>'votes')::boolean,false),
     predictions=coalesce((data->>'predictions')::boolean,false) where singleton;
 elsif operation='review' then
   update cfp_private.community_ideas i set reviewed_at=clock_timestamp(),reviewed_by=auth.uid()
   where i.id=cfp_community_moderate.id and i.expires_at>clock_timestamp();
   update cfp_private.community_reports r set reviewed_at=clock_timestamp()
   where r.idea=cfp_community_moderate.id and r.reviewed_at is null;
 elsif operation in ('voting','approved','done','dismissed','hidden') then
   update cfp_private.community_ideas i set state=operation,reviewed_at=clock_timestamp(),reviewed_by=auth.uid()
   where i.id=cfp_community_moderate.id and i.expires_at>clock_timestamp();
 else raise exception 'Acción no disponible.';
 end if;
end;
$$;

create function cfp_private.prune_community() returns void language plpgsql set search_path='' as $$
begin
 delete from cfp_private.community_ideas where expires_at<=statement_timestamp();
 delete from cfp_private.community_limits where expires_at<=statement_timestamp();
 delete from cfp_private.community_receipts where expires_at<=statement_timestamp();
 -- Retain only totals after an edition has ended.
 delete from cfp_private.community_prediction_votes v using public.cfp_events e
 where v.event_id=e.id and v.updated_at<=statement_timestamp()-interval '90 days'
  and e.status in ('finished','cancelled');
end;
$$;
do $$
begin
 if exists(select 1 from pg_extension where extname='pg_cron') then
   execute 'select cron.schedule($1,$2,$3)' using 'cfp-prune-community','35 4 * * *','select cfp_private.prune_community()';
 end if;
end;
$$;
revoke all on function cfp_private.prediction_context(uuid,uuid),cfp_private.community_rate(text,text,int,int),
 cfp_private.community_prediction_vote(uuid,uuid,text,text),cfp_private.community_idea_command(text,jsonb,text,cfp_private.community_config),
 cfp_private.prune_community() from public,anon,authenticated;
revoke all on function public.cfp_community_list(text,int),public.cfp_community_prediction(uuid,uuid),
 public.cfp_community_command(text,uuid,text,text,bigint,text,text),public.cfp_community_admin(text,int),
 public.cfp_community_moderate(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.cfp_community_list(text,int),public.cfp_community_prediction(uuid,uuid),
 public.cfp_community_command(text,uuid,text,text,bigint,text,text) to anon,authenticated;
grant execute on function public.cfp_community_admin(text,int),public.cfp_community_moderate(uuid,text,jsonb) to authenticated;

create function public.cfp_community_notices() returns jsonb
language sql stable security definer set search_path='' as $$
 with visible as materialized (
   select id,name,created_at from public.cfp_events where status in ('published','finished')
     and not coalesce(is_test,false) and public_visibility='listed' and management_bucket<>'trash'
 ), candidates as (
   select id event_id,'event' kind,'' subject,created_at at,'Nuevo evento' title,'' location from visible
   union all
   select c.event_id,'round',c.round::text,c.closed_at,'Jornada '||c.round||' cerrada','/calendario?jornada='||c.round
     from cfp_private.round_closures c join visible v on v.id=c.event_id
     where c.closed_at>=statement_timestamp()-interval '7 days'
   union all
   select h.event_id,'bracket','',h.at,'Eliminatorias disponibles','/eliminatorias'
     from cfp_private.knockout_history h join visible v on v.id=h.event_id
     join cfp_private.knockouts k on k.event_id=h.event_id and k.state in ('active','finished')
     where h.action='confirm' and h.at>=statement_timestamp()-interval '7 days'
   union all
   select k.event_id,'champion','',(k.champion->>'closed_at')::timestamptz,'Campeón confirmado','/eliminatorias'
     from cfp_private.knockouts k join visible v on v.id=k.event_id
     where k.state='finished' and k.champion is not null
   union all
   select f.event_id,'result',f.match_id::text,f.finished_at,'Resultado confirmado','/partidos/'||f.match_id
     from cfp_private.match_public_finishes f join visible v on v.id=f.event_id
     where f.finished_at>=statement_timestamp()-interval '7 days'
   union all
   select h.event_id,'schedule',h.after_value->>'round',h.at,'Horarios de la jornada '||(h.after_value->>'round'),
     '/calendario?jornada='||(h.after_value->>'round')
     from cfp_private.league_history h join visible v on v.id=h.event_id
     join cfp_private.leagues l on l.event_id=h.event_id and l.state in ('active','closed')
     where h.action='round_schedule' and jsonb_array_length(coalesce(h.after_value->'matches','[]'))>0
       and h.at>=statement_timestamp()-interval '7 days'
   union all
   select h.event_id,'ko_schedule',h.after_value->>'round',h.at,'Horarios · '||
     case h.after_value->>'round' when '0' then 'Repesca' else 'Eliminatorias, ronda '||(h.after_value->>'round') end,
     '/calendario?fase=eliminatoria&ronda='||(h.after_value->>'round')
     from cfp_private.knockout_history h join visible v on v.id=h.event_id
     join cfp_private.knockouts k on k.event_id=h.event_id and k.state in ('active','finished')
     where h.action='schedule_round' and h.at>=statement_timestamp()-interval '7 days'
 ), latest as (
   select distinct on (event_id,kind,subject) * from candidates
   where at>=statement_timestamp()-interval '7 days'
   order by event_id,kind,subject,at desc
 ), page as (
   select md5(concat_ws(':',l.event_id,l.kind,l.subject,l.at)) id,
     l.title,v.name as event,l.at,'/eventos/'||l.event_id||l.location as href
   from latest l join visible v on v.id=l.event_id
   order by l.at desc,l.event_id,l.kind,l.subject limit 20
 )
 select coalesce(jsonb_agg(to_jsonb(p) order by p.at desc,p.id),'[]') from page p;
$$;
revoke all on function public.cfp_community_notices() from public,anon,authenticated;
grant execute on function public.cfp_community_notices() to anon,authenticated;
