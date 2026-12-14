-- Only the owner can obtain a quote or commit it. Keep the receipt private.
create table if not exists cfp_private.resolution_receipts (
 request_id uuid primary key,
 actor uuid not null,
 recorded_at timestamptz not null default clock_timestamp(),
 request jsonb not null,
 prior jsonb not null,
 result jsonb not null
);
alter table cfp_private.resolution_receipts enable row level security;
revoke all on cfp_private.resolution_receipts from public, anon, authenticated;

create or replace function public.cfp_resolve_match(
 e uuid, mid uuid, phase_name text, expected integer, clock_rev integer,
 decision text, ticket uuid, apply_now boolean
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor_id uuid := auth.uid();
 receipt cfp_private.resolution_receipts;
 req jsonb := jsonb_build_array(e,mid,phase_name,expected,clock_rev,decision);
 m jsonb; updated jsonb; body jsonb; summary jsonb;
 running boolean; ko boolean; final_game boolean := false; qualified text;
 clock_row cfp_private.live_control;
begin
 if actor_id is null or not cfp_private.is_owner() then raise exception 'Acceso denegado'; end if;
 if ticket is null or decision is null or apply_now is null then raise exception 'Falta confirmar la decisión'; end if;
 perform 1 from public.cfp_events where id=e and status='published' for update;
 if not found then raise exception 'Evento no disponible'; end if;
 select * into receipt from cfp_private.resolution_receipts where request_id=ticket;
 if found then
   if receipt.actor<>actor_id or receipt.request<>req then raise exception 'Solicitud diferente'; end if;
   return jsonb_build_object('saved',true);
 end if;
 select value into m from jsonb_array_elements(cfp_private.live_matches(e)) where value->>'id'=mid::text;
 if m is null or m->>'phase' is distinct from phase_name or not (m->>'active')::boolean
    or m->>'home' is null or m->>'away' is null or m->>'kind' not in ('pending','postponed','replay')
    or expected is distinct from (m->>'official_revision')::int then
   raise exception 'Cambió el partido. Actualiza el panel.';
 end if;
 ko := phase_name='knockout';
 select * into clock_row from cfp_private.live_control
 where event_id=e and match_id=mid and finished_at is null and source_key=m->>'source_key' for update;
 running := found;
 if clock_rev is distinct from clock_row.revision or (running and clock_row.kickoff_at>clock_timestamp()) then
   raise exception 'Cambió el reloj o sigue la cuenta regresiva.';
 end if;
 if running then
   if decision not in ('abandon_home','abandon_away','replay') then raise exception 'El partido ya empezó'; end if;
 elsif decision not in ('absence_home','absence_away','postponed','null','double_absence')
    or (ko and decision in ('null','postponed')) or (not ko and decision='double_absence')
    or (decision='postponed' and m->>'kind'='postponed') then
   raise exception 'Decisión no permitida en esta fase';
 end if;
 if ko then
   select not exists(select 1 from cfp_private.knockout_matches x where x.event_id=e and (x.home_source=mid or x.away_source=mid))
     into final_game;
   if decision='double_absence' and (m->>'attempt')::int=2 then
     select t->>'id' into qualified from cfp_private.knockouts k cross join lateral jsonb_array_elements(k.teams)t
     where k.event_id=e and t->>'id' in (m->>'home',m->>'away') and not (t->>'dq')::boolean
     order by (t->>'seed')::int limit 1;
     if qualified is null then raise exception 'Sin clasificado habilitado'; end if;
   end if;
 end if;
 summary:=jsonb_build_object('final',final_game,'qualified',qualified,'saved',false);
 if not apply_now then return summary; end if;
 body:=jsonb_build_object('id',mid,'kind',decision,'scheduled_at',m->'scheduled_at','reason',
 case decision
 when 'absence_home' then 'Ausencia del local'
 when 'absence_away' then 'Ausencia del visitante'
 when 'abandon_home' then 'Abandono total del local'
 when 'abandon_away' then 'Abandono total del visitante'
 when 'null' then 'Doble ausencia · partido nulo'
 when 'postponed' then 'Aplazado por doble ausencia'
 when 'replay' then 'Caída general · repetir desde cero'
 else 'Doble ausencia en eliminatorias' end);
 if ko then
   perform public.cfp_knockout_action(e,case when decision='double_absence' then 'double_absence' else 'match' end,body,expected);
 else
   perform public.cfp_league_action(e,'match',body,expected);
 end if;
 select value into updated from jsonb_array_elements(cfp_private.live_matches(e)) where value->>'id'=mid::text;
 if updated->>'kind' is distinct from (case when decision<>'double_absence' then decision
    when qualified is null then 'postponed' else 'classification' end)
    or (running and updated->>'source_key'=m->>'source_key') then
   raise exception 'No se confirmó el cambio de acta';
 end if;
 insert into cfp_private.resolution_receipts values(ticket,actor_id,clock_timestamp(),req,
    m||jsonb_build_object('control',to_jsonb(clock_row)),updated);
 return summary||jsonb_build_object('saved',true);
end;$$;
revoke all on function public.cfp_resolve_match(uuid,uuid,text,int,int,text,uuid,boolean) from public,anon;
grant execute on function public.cfp_resolve_match(uuid,uuid,text,int,int,text,uuid,boolean) to authenticated;
