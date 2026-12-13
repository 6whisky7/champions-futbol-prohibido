-- Repair individual facts only. The official score and clock stay read-only.
alter table cfp_private.stats_audit add column subsequent jsonb;

create or replace function cfp_private.stats_summary(j cfp_private.j00_attempts)
returns jsonb language plpgsql stable set search_path='' as $$
declare b cfp_private.stats_books; doc jsonb; h int; a int; v int;
begin
 select * into b from cfp_private.stats_books where attempt=j.id;
 if not found then return null; end if;
 doc:=cfp_private.stats_view(j,b);
 if j.outcome='open' then
   select hg,ag into h,a from cfp_private.live_control where event_id=j.event_id and match_id=j.match_id and kickoff_at=j.kickoff;
 elsif j.outcome='finished' then
   select hg,ag,revision into h,a,v from (
     select m.hg,m.ag,l.revision,m.home,m.away from cfp_private.league_matches m join cfp_private.leagues l using(event_id)
     where m.event_id=j.event_id and m.id=j.match_id and m.kind='sport'
     union all
     select m.hg,m.ag,k.revision,m.home,m.away from cfp_private.knockout_matches m join cfp_private.knockouts k using(event_id)
     where m.event_id=j.event_id and m.id=j.match_id and m.kind='sport'
   ) t where home::text=j.roster#>>'{home,id}' and away::text=j.roster#>>'{away,id}';
   if v is not null then
     doc:=doc||jsonb_build_object('official',jsonb_build_object('hg',h,'ag',a,'version',v));
   end if;
 end if;
 return doc||jsonb_build_object('review',h is distinct from (doc->>'hg')::int or a is distinct from (doc->>'ag')::int);
end $$;

-- Called after the existing owner, event lock, receipt, attempt, revision and clock checks.
create function cfp_private.repair_goal(j cfp_private.j00_attempts,b cfp_private.stats_books,
 s cfp_private.live_control,doc jsonb,p jsonb)
returns void language plpgsql set search_path='' as $$
declare
 current_score jsonb:=doc->'official'; mode text:=p->>'edit'; target text:=p->>'side';
 note text:=btrim(p->>'reason'); proof text:=btrim(p->>'evidence');
 old_book jsonb:=to_jsonb(b); g jsonb; idx int; pos int; t bigint;
 before_h int:=(doc->>'hg')::int; before_a int:=(doc->>'ag')::int;
 dh int:=(current_score->>'hg')::int-before_h; da int:=(current_score->>'ag')::int-before_a;
 after_doc jsonb; sid uuid:= (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'session_id')::uuid;
begin
 if to_regclass('auth.sessions') is not null then
   perform 1 from auth.sessions where id=sid and user_id=auth.uid();
   if not found then raise exception 'Sesión caducada. Vuelve a entrar.';end if;
 end if;
 if j.outcome<>'finished' or current_score is null or not (doc->>'review')::boolean
   or p->'official' is distinct from current_score or s.finished_at is null
   or exists(select 1 from cfp_private.j00_attempts where event_id=j.event_id and match_id=j.match_id and kickoff>j.kickoff)
 then raise exception 'Revisa el resultado oficial y el intento vigente.'; end if;
 if coalesce(length(note),0) not between 3 and 300 then raise exception 'Indica el motivo de la revisión.';end if;
 if mode in ('switch','delete') then
   select n-1,item into idx,g from jsonb_array_elements(b.goals) with ordinality q(item,n) where item->>'id'=p->>'goal';
   if not found or (case g->>'side' when 'home' then dh else da end)>=0 then
     raise exception 'Elige un gol del equipo con goles de más.';end if;
   if g->>'assist' is not null and b.totals ? (g->>'assist') then
     b.totals:=jsonb_set(b.totals,array[g->>'assist','assists'],'null');
   end if;
   if mode='delete' then b.goals:=b.goals-idx;
   else
     target:=case g->>'side' when 'home' then 'away' else 'home' end;
     if (case target when 'home' then dh else da end)<=0 then raise exception 'El otro equipo no necesita goles.';end if;
     b.goals:=jsonb_set(b.goals,array[idx::text],g||jsonb_build_object('side',target,
       'team',j.roster->target->'id','author',null,'assist',null,'none',false));
   end if;
 elsif mode='insert' then
   if coalesce(target,'') not in ('home','away') or (case target when 'home' then dh else da end)<=0
    or coalesce(length(proof),0) not between 3 and 300 or coalesce(p->>'ms','') !~ '^[0-9]{1,10}$'
   then raise exception 'Comprueba equipo, instante deportivo y evidencia.';end if;
   t:=(p->>'ms')::bigint;
   if j.end_ms is null or t>j.end_ms or t=s.duration_ms
     or exists(select from jsonb_array_elements(b.goals) x where (x->>'ms')::bigint=t)
     or exists(select from jsonb_array_elements(j.timeline) x where (x->>'ms')::bigint=t)
   then raise exception 'Instante ambiguo o fuera del partido. Verifica la secuencia y deja pendiente si falta evidencia.';end if;
   select n-1 into pos from jsonb_array_elements(j.timeline) with ordinality q(x,n)
     where (x->>'ms')::bigint<t order by n desc limit 1;
   if pos is null then raise exception 'Falta evidencia de participación.';end if;
   g:=jsonb_build_object('id',gen_random_uuid(),'side',target,'team',j.roster->target->'id',
      'period',case when t>s.duration_ms then 2 else 1 end,'ms',t,'seq',pos,'presence',j.rev,
      'at',null,'deadline',null,'author',null,'assist',null,'none',false);
   select count(*) into idx from jsonb_array_elements(b.goals) x where (x->>'ms')::bigint<t;
   b.goals:=jsonb_insert(b.goals,array[idx::text],g);
 else raise exception 'Corrección no disponible.';end if;
 b.rev:=b.rev+1;
 after_doc:=cfp_private.stats_view(j,b);
 -- Only progress toward the locked score. Any remaining difference keeps review active.
 if abs((after_doc->>'hg')::int-(current_score->>'hg')::int)+abs((after_doc->>'ag')::int-(current_score->>'ag')::int)>=abs(dh)+abs(da)
 then raise exception 'El cambio no concilia el acta.';end if;
 insert into cfp_private.stats_audit(attempt,rev,actor,operation,reason,prior,subsequent)
 values(j.id,b.rev-1,auth.uid(),'repair_'||mode,note,old_book,
    to_jsonb(b)||jsonb_build_object('official',current_score,'presence',j.rev,'goal',g->'id','evidence',case when mode='insert' then proof end));
 update cfp_private.stats_books set goals=b.goals,totals=b.totals,rev=b.rev where attempt=j.id;
end $$;
revoke all on function cfp_private.repair_goal(cfp_private.j00_attempts,cfp_private.stats_books,cfp_private.live_control,jsonb,jsonb) from public,anon,authenticated;

-- Reuse the only command gateway. Never call score-changing operations on repair.
do $migration$
declare src text:=pg_get_functiondef('public.cfp_stats_command(uuid,uuid,integer,uuid,jsonb)'::regprocedure);
 anchor text:='doc:=cfp_private.stats_summary(j);';
 ops text:='(''credit'',''remove'',''tab'',''mvp'')';
 final text:='result:=jsonb_build_object(''control'',cfp_private.control_public(s,clock_timestamp())';
begin
 if strpos(src,anchor)=0 or strpos(src,ops)=0 or strpos(src,final)=0 then raise exception 'Contrato estadístico inesperado';end if;
 src:=replace(src,ops,'(''credit'',''remove'',''tab'',''mvp'',''repair'')');
 src:=replace(src,anchor,anchor||$body$
 if op='repair' then
   perform cfp_private.repair_goal(j,b,s,doc,p);
 else
 $body$);
 execute replace(src,final,'end if; '||final);
end $migration$;

-- Only the public match page needs the short interval. Revalidate visibility before 304.
-- Expire validators for peripheral changes even if no sporting revision changed.
create function public.cfp_match_panel_poll(e uuid,mid uuid,seen text default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare token text; data jsonb;
begin
 select md5(jsonb_build_array(e,mid,ev.updated_at,ev.status,l.revision,k.revision,
   c.revision,c.kickoff_at,c.finished_at,c.running_since<=statement_timestamp(),
   w.revision,w.updated_at,j.id,j.rev,j.kickoff<=statement_timestamp(),b.rev,
   floor(extract(epoch from statement_timestamp())/45))::text)
 into token from public.cfp_events ev
 left join cfp_private.leagues l on l.event_id=ev.id
 left join cfp_private.knockouts k on k.event_id=ev.id
 left join cfp_private.live_control c on c.event_id=ev.id and c.match_id=mid
 left join cfp_private.live_working w on w.event_id=ev.id and w.match_id=mid
 left join lateral (select id,rev,kickoff from cfp_private.j00_attempts
    where event_id=ev.id and match_id=mid order by kickoff desc limit 1) j on true
 left join cfp_private.stats_books b on b.attempt=j.id
 where ev.id=e and ev.status in ('published','finished') and not coalesce(ev.is_test,false)
   and ev.public_visibility<>'private' and ev.management_bucket<>'trash';
 if not found then return null;end if;
 if seen=token then return jsonb_build_object('stamp',token,'unchanged',true);end if;
 data:=public.cfp_match_panel_snapshot(e,mid,false);
 if data is null then return null;end if;
 return jsonb_build_object('stamp',token,'panel',data);
end $$;
revoke all on function public.cfp_match_panel_poll(uuid,uuid,text) from public;
grant execute on function public.cfp_match_panel_poll(uuid,uuid,text) to anon,authenticated;


create or replace function cfp_private.stats_public(e uuid,mid uuid) returns jsonb
language plpgsql stable set search_path='' as $$
declare j cfp_private.j00_attempts;doc jsonb;
begin
 select * into j from cfp_private.j00_attempts where event_id=e and match_id=mid order by kickoff desc limit 1;
 if not found or j.outcome not in ('open','finished') or j.kickoff>statement_timestamp() then return '{}'::jsonb;end if;
 doc:=cfp_private.stats_summary(j);
 if doc is null then return '{}'::jsonb;end if;
 if (doc->>'review')::boolean then
   return case when doc ? 'official' then '{"historyReview":true}'::jsonb else '{}'::jsonb end;
 end if;
 return jsonb_build_object('goals',(
 select coalesce(jsonb_agg(jsonb_build_object('side',g->'side','ms',g->'ms','hg',g->'hg','ag',g->'ag',
 'author',case when not (g->>'conflict')::boolean then (select p->>'roblox' from jsonb_array_elements(j.roster->(g->>'side')->'members') p where p->>'id'=g->>'author') end,
 'assist',case when not (g->>'conflict')::boolean then (select p->>'roblox' from jsonb_array_elements(j.roster->(g->>'side')->'members') p where p->>'id'=g->>'assist') end,
 'none',not (g->>'conflict')::boolean and (g->>'none')::boolean) order by n),'[]')
 from jsonb_array_elements(doc->'goals') with ordinality q(g,n)));
end $$;
