-- Keep the scheduled instant in knockout_matches. Store presentation flags separately
-- because the live score engine hashes the complete knockout_matches row.
create table cfp_private.knockout_schedule_flags (
  match_id uuid primary key references cfp_private.knockout_matches(id) on delete cascade,
  scheduled_at timestamptz not null,
  tentative boolean not null,
  reprogrammed boolean not null
);
alter table cfp_private.knockout_schedule_flags enable row level security;
revoke all on cfp_private.knockout_schedule_flags from public, anon, authenticated;

create or replace function cfp_private.knockout_snapshot(e uuid) returns jsonb
language sql stable set search_path='' as $$
 select to_jsonb(k)||jsonb_build_object('matches',(
   select coalesce(jsonb_agg(to_jsonb(m)||jsonb_build_object(
     'schedule_tentative',coalesce(f.tentative,false),
     'schedule_reprogrammed',coalesce(f.reprogrammed,false)) order by m.round,m.slot),'[]')
   from cfp_private.knockout_matches m
   left join cfp_private.knockout_schedule_flags f on f.match_id=m.id and f.scheduled_at=m.scheduled_at
   where m.event_id=e))
 from cfp_private.knockouts k where k.event_id=e;
$$;

create function public.cfp_save_knockout_schedule(e uuid, expected integer, changes jsonb, reason text, request_key uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 ev public.cfp_events;
 board cfp_private.knockouts;
 match cfp_private.knockout_matches;
 replay jsonb;
 entry record;
 slot_length interval;
 scheduled_round integer;
 prior jsonb := '[]';
begin
 if not cfp_private.is_owner() then raise exception 'Acceso denegado.'; end if;
 if request_key is null or jsonb_typeof(changes) is distinct from 'array' then
   raise exception 'Revisa los horarios.';
 end if;
 if jsonb_array_length(changes) not between 1 and 16 or octet_length(changes::text)>12000
    or coalesce(char_length(btrim(reason)),0) not between 3 and 1000 then
   raise exception 'Revisa los horarios e indica un motivo de 3 a 1000 caracteres.';
 end if;
 select * into ev from public.cfp_events where id=e and management_bucket<>'trash' for update;
 if not found then raise exception 'Evento no disponible.'; end if;
 select after_value into replay from cfp_private.knockout_history
 where event_id=e and action='schedule_round' and after_value->>'request_key'=request_key::text;
 if found then
   if replay->'changes' is distinct from changes or replay->>'reason' is distinct from btrim(reason) then
     raise exception 'Referencia de reintento inválida.';
   end if;
   return jsonb_build_object('revision',(replay->>'revision')::integer);
 end if;
 select * into board from cfp_private.knockouts where event_id=e;
 if not found or board.state not in ('preview','active') or ev.status='finished' then
   raise exception 'El cuadro no admite cambios de horario.';
 end if;
 if expected is distinct from board.revision then
   raise exception 'El cuadro cambió. Actualiza antes de guardar.';
 end if;
 if (select count(distinct id) from jsonb_to_recordset(changes) x(id uuid))<>jsonb_array_length(changes) then
   raise exception 'Cada partido debe aparecer una sola vez.';
 end if;
 slot_length := make_interval(mins=>coalesce((ev.competition_setup->>'duration')::integer,5)
                                   +coalesce((ev.competition_setup->>'setup_minutes')::integer,0));
 for entry in select * from jsonb_to_recordset(changes) x(id uuid, date timestamptz, tentative boolean) loop
   select * into match from cfp_private.knockout_matches where event_id=e and id=entry.id;
   if not found or match.winner is not null or match.kind not in ('pending','postponed','replay')
      or cfp_private.control_running(e,entry.id) then
     raise exception 'Solo puedes programar partidos pendientes sin un cronómetro activo.';
   end if;
   scheduled_round := coalesce(scheduled_round,match.round);
   if match.round<>scheduled_round or entry.tentative is null then raise exception 'Revisa los partidos de la ronda.'; end if;
   if entry.date is not null then
     if not isfinite(entry.date) or entry.date<ev.starts_at or (ev.ends_at is not null and entry.date>ev.ends_at) then
       raise exception 'El partido % debe quedar dentro de las fechas del evento.',match.number;
     end if;
     if not entry.tentative and (match.home is null or match.away is null) then
       raise exception 'El horario del partido % debe ser tentativo hasta conocer ambos equipos.',match.number;
     end if;
   end if;
   prior := prior||jsonb_build_array(jsonb_build_object(
     'id',match.id,'date',match.scheduled_at,'tentative',coalesce((
       select f.tentative from cfp_private.knockout_schedule_flags f
       where f.match_id=match.id and f.scheduled_at=match.scheduled_at),false)));
   update cfp_private.knockout_matches set scheduled_at=entry.date where id=match.id
     and scheduled_at is distinct from entry.date;
   if entry.date is null then
     delete from cfp_private.knockout_schedule_flags where match_id=match.id;
   else
     insert into cfp_private.knockout_schedule_flags(match_id,scheduled_at,tentative,reprogrammed)
     values(match.id,entry.date,entry.tentative,match.attempt>1 or
         (match.scheduled_at is not null and match.scheduled_at<>entry.date))
     on conflict(match_id) do update set scheduled_at=excluded.scheduled_at,tentative=excluded.tentative,
       reprogrammed=knockout_schedule_flags.reprogrammed or excluded.reprogrammed;
   end if;
 end loop;
 -- Knockout matches share one playing slot. Check the final batch, including undisputed dates.
 for entry in select id from jsonb_to_recordset(changes) x(id uuid) loop
   select * into match from cfp_private.knockout_matches where id=entry.id;
   if match.scheduled_at is null then continue; end if;
   if exists(select 1 from cfp_private.knockout_matches m where m.event_id=e and m.id<>match.id
      and m.scheduled_at is not null and m.kind in ('pending','postponed','replay')
      and ((m.scheduled_at<match.scheduled_at+slot_length and match.scheduled_at<m.scheduled_at+slot_length)
        or (m.id in (match.home_source,match.away_source) and m.scheduled_at+slot_length>match.scheduled_at)
        or (match.id in (m.home_source,m.away_source) and match.scheduled_at+slot_length>m.scheduled_at))) then
     raise exception 'El horario del partido % se cruza con otro encuentro o con el partido que define su participante.',match.number;
   end if;
 end loop;
 update cfp_private.knockouts set revision=revision+1 where event_id=e;
 insert into cfp_private.knockout_history(event_id,actor,action,reason,before_value,after_value)
 values(e,auth.uid(),'schedule_round',btrim(reason),prior,jsonb_build_object(
   'round',scheduled_round,'request_key',request_key,'reason',btrim(reason),
   'revision',board.revision+1,'changes',changes));
 return jsonb_build_object('revision',board.revision+1);
end;
$$;
revoke all on function public.cfp_save_knockout_schedule(uuid,integer,jsonb,text,uuid) from public, anon, authenticated;
grant execute on function public.cfp_save_knockout_schedule(uuid,integer,jsonb,text,uuid) to authenticated;

create or replace function public.cfp_knockout_action(e uuid,action text,p jsonb,expected int) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if not cfp_private.is_owner() then raise exception 'Acceso denegado'; end if;
 if action='schedule' then
   return public.cfp_save_knockout_schedule(e,expected,jsonb_build_array(jsonb_build_object(
     'id',p->>'id','date',nullif(p->>'scheduled_at',''),'tentative',false)),p->>'reason',gen_random_uuid());
 end if;
 perform 1 from public.cfp_events where id=e for update;
 if action='match' and p->>'kind'='sport' and cfp_private.control_running(e,(p->>'id')::uuid) then
   raise exception 'Finaliza este partido en su panel de control en vivo.';
 end if;
 return cfp_private.knockout_action_core(e,action,p,expected,auth.uid());
end;
$$;

create or replace function public.cfp_close_round(e uuid, jornada int, expected text, reason text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare state text; current_review jsonb; closed timestamptz;
begin
 if not cfp_private.is_owner() then raise exception 'Acceso denegado.'; end if;
 reason:=coalesce(nullif(btrim(reason),''),'Cierre ordinario de jornada');
 if jornada is null or jornada<1 or expected is null or expected !~ '^[0-9a-f]{64}$'
  or length(reason) not between 3 and 1000 then
   raise exception 'Revisa la jornada y el motivo opcional.';
 end if;
 perform 1 from public.cfp_events where id=e and management_bucket<>'trash' for update;
 if not found then raise exception 'Evento no disponible.'; end if;
 select l.state into state from cfp_private.leagues l where l.event_id=e and l.state in ('active','closed') and jornada<=l.rounds;
 if not found then raise exception 'La jornada no está disponible.'; end if;
 current_review:=cfp_private.round_review(e,jornada);
 if current_review->>'signature' is distinct from expected then
   raise exception 'Los resultados cambiaron. Revisa de nuevo la jornada.';
 end if;
 if jsonb_array_length(current_review->'matches')=0 or (current_review->>'pending')::int>0 then
   raise exception 'Resuelve todos los partidos antes de cerrar la jornada.';
 end if;
 select closed_at into closed from cfp_private.round_closures where event_id=e and round=jornada and signature=expected;
 if not found then
   insert into cfp_private.round_closures(event_id,round,signature,actor,reason,results)
   values(e,jornada,expected,auth.uid(),reason,current_review->'matches')
   returning closed_at into closed;
 end if;
 return jsonb_build_object('round',jornada,'closed_at',closed);
end;
$$;
