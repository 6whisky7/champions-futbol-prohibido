-- A deployment must not change the rule while clocks can still run.
-- The same event-row lock is taken by the official clock operations.
do $no_active_goal_pause$
begin
  perform 1 from public.cfp_events e join cfp_private.goal_pause_events gp on gp.event_id=e.id
    order by e.id for update of e;
  if exists(select 1 from cfp_private.live_control c join cfp_private.goal_pause_events gp using(event_id)
            where c.finished_at is null) then
    raise exception 'Hay un reloj activo. Aplaza la publicación de la pausa de 20 segundos.';
  end if;
end;
$no_active_goal_pause$;

-- Only newly recorded goals use the new interval. Existing timestamps and
-- idempotency receipts continue to determine earlier operations.
create or replace function public.cfp_control_match(e uuid, mid uuid, op text, expected integer, key uuid, side text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 ev public.cfp_events;
 m jsonb;
 s cfp_private.live_control;
 prior cfp_private.live_control;
 receipt cfp_private.live_control_receipts;
 command jsonb;
 result jsonb;
 at_time timestamptz;
 stage text;
 elapsed_now bigint;
 why text;
begin
 if not cfp_private.is_owner() then raise exception 'Acceso denegado'; end if;
 if e is null or mid is null or key is null or expected is null or expected<0 or
    coalesce(op,'') not in ('start','pause','resume','add','subtract','finish') or
    (op in ('add','subtract') and coalesce(side,'') not in ('home','away')) then
   raise exception 'Revisa partido, versión y acción.';
 end if;
 select * into ev from public.cfp_events where id=e and status='published' for update;
 if not found then raise exception 'Publica el evento y selecciona un partido confirmado.'; end if;
 command:=jsonb_build_array(mid,op,expected,side);
 select * into receipt from cfp_private.live_control_receipts where event_id=e and request_id=key;
 if found then
  if receipt.command is distinct from command then raise exception 'Esta referencia ya se usó para otra acción.'; end if;
  return receipt.result;
 end if;
 -- A request near the deadline must observe the same determinate outcome as the worker.
 perform cfp_private.complete_match_clocks(e);
 at_time:=clock_timestamp();
 select value into m from jsonb_array_elements(cfp_private.live_matches(e)) where value->>'id'=mid::text;
 if m is null or not (m->>'active')::boolean or m->>'home' is null or m->>'away' is null or
    m->>'kind' not in ('pending','postponed','replay') then
   return jsonb_build_object('error','Este encuentro ya se resolvió o no está habilitado.');
 end if;
 select * into s from cfp_private.live_control where event_id=e and match_id=mid;
 prior:=s;
 if coalesce(s.revision,0)<>expected and not (op='start' and expected=0 and s.source_key is distinct from m->>'source_key') then
   return jsonb_build_object('error','El partido cambió en otra pantalla. Actualiza antes de continuar.');
 end if;
 if op='start' then
   if s.finished_at is null and s.source_key=m->>'source_key' then raise exception 'Este partido ya tiene un cronómetro.'; end if;
   if exists(select 1 from cfp_private.live_control w join lateral jsonb_array_elements(cfp_private.live_matches(e)) other
       on other->>'id'=w.match_id::text and other->>'source_key'=w.source_key
       where w.event_id=e and w.match_id<>mid and w.finished_at is null
       and (w.home::text in (m->>'home',m->>'away') or w.away::text in (m->>'home',m->>'away'))) then
     raise exception 'Uno de los equipos ya está jugando en este evento.';
   end if;
   insert into cfp_private.live_control(event_id,match_id,source_key,phase,home,away,kickoff_at,running_since,duration_ms,last_chance,revision,started_by)
   values(e,mid,m->>'source_key',m->>'phase',(m->>'home')::uuid,(m->>'away')::uuid,at_time+interval '10 seconds',
       at_time+interval '10 seconds',coalesce((ev.competition_setup->>'duration')::bigint,5)*60000,
       coalesce((ev.competition_setup->'planned'->>'last_chance')::boolean,false),coalesce(s.revision,0)+1,auth.uid())
   on conflict(event_id,match_id) do update set source_key=excluded.source_key,phase=excluded.phase,home=excluded.home,away=excluded.away,
    kickoff_at=excluded.kickoff_at,running_since=excluded.running_since,elapsed_ms=0,paused=false,hg=0,ag=0,duration_ms=excluded.duration_ms,
    last_chance=excluded.last_chance,revision=excluded.revision,started_by=excluded.started_by,finished_at=null,finish_reason=null
   returning * into s;
   why:='Inicio y cuenta regresiva';
 else
   if s.match_id is null or s.finished_at is not null or s.source_key is distinct from m->>'source_key' then
     raise exception 'Abre el cronómetro vigente del partido.';
   end if;
   stage:=cfp_private.control_state(s,at_time);
   elapsed_now:=cfp_private.control_elapsed(s,at_time);
   if stage='countdown' then raise exception 'Espera a que empiece el partido.'; end if;
   if op='pause' and stage in ('playing','golden_goal','last_chance','goal_pause') then
     s.elapsed_ms:=elapsed_now; s.paused:=true; why:='Pausa';
   elsif op='resume' and stage in ('paused','goal_pause') then
     s.running_since:=at_time; s.paused:=false;
     why:=case when stage='goal_pause' then 'Reanudación anticipada tras gol' else 'Reanudación' end;
   elsif op='subtract' or (op='add' and stage not in ('paused','goal_pause')) then
     if op='subtract' and (case when side='home' then s.hg else s.ag end)=0 then raise exception 'El marcador no puede quedar en negativo.'; end if;
     if side='home' then s.hg:=s.hg+case when op='add' then 1 else -1 end;
     else s.ag:=s.ag+case when op='add' then 1 else -1 end; end if;
     why:=case when op='add' then 'Gol registrado' else 'Corrección de un gol' end;
     if abs(s.hg::bigint-s.ag)>=4 then
       s:=cfp_private.control_finish(s,m,at_time,'Misericordia · diferencia de cuatro goles',auth.uid());
     elsif stage='golden_goal' and op='add' then
       s:=cfp_private.control_finish(s,m,at_time,'Gol de oro',auth.uid());
     elsif op='add' and exists(select 1 from cfp_private.goal_pause_events where event_id=e) then
       s.elapsed_ms:=case when stage='awaiting_finish' then s.duration_ms else elapsed_now end;
       s.running_since:=at_time+interval '20 seconds';
       why:='Gol registrado · Pausa de 20 segundos';
     elsif stage<>'goal_pause' and elapsed_now>=s.duration_ms then
       s.elapsed_ms:=case when stage='awaiting_finish' then s.duration_ms else elapsed_now end;
       s.running_since:=at_time;
     end if;
   elsif op='finish' and stage in ('awaiting_finish','last_chance','paused') and elapsed_now>=s.duration_ms and s.hg<>s.ag then
     if stage='awaiting_finish' and elapsed_now>s.duration_ms then
       s.elapsed_ms:=greatest(s.elapsed_ms,s.duration_ms); s.running_since:=at_time;
     end if;
     why:='Finalización confirmada por el propietario';
     s:=cfp_private.control_finish(s,m,at_time,why,auth.uid());
   else
     raise exception 'La acción no está disponible en este momento. Un empate exige gol de oro.';
   end if;
   s.revision:=s.revision+1;
   update cfp_private.live_control w set hg=s.hg,ag=s.ag,revision=s.revision,elapsed_ms=s.elapsed_ms,
    running_since=s.running_since,paused=s.paused,finished_at=s.finished_at,finish_reason=s.finish_reason
   where w.event_id=e and w.match_id=mid;
 end if;
 insert into cfp_private.live_history(event_id,match_id,actor,action,reason,before_value,after_value)
 values(e,mid,auth.uid(),'clock_'||op,coalesce(s.finish_reason,why),to_jsonb(prior),to_jsonb(s));
 result:=jsonb_build_object('control',cfp_private.control_public(s,at_time),'now',at_time);
 insert into cfp_private.live_control_receipts(event_id,request_id,command,result) values(e,key,command,result);
 return result;
end;
$$;
