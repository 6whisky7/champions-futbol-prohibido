-- Neutral defaults preserve editions and require an explicit owner action to change visibility.
alter table public.cfp_events
  add column public_visibility text not null default 'listed' check (public_visibility in ('listed','unlisted','private')),
  add column management_bucket text not null default 'current' check (management_bucket in ('current','archived','trash')),
  add column archived_before_trash boolean not null default false;

alter policy published_events on public.cfp_events
  using (status in ('published','finished') and not coalesce(is_test,false)
    and public_visibility='listed' and management_bucket<>'trash');

create table cfp_private.event_management_history (
  event_id uuid not null references public.cfp_events(id),
  request_id uuid not null,
  actor uuid not null,
  action text not null,
  reason text not null,
  before_value jsonb not null,
  after_value jsonb not null,
  at timestamptz not null default clock_timestamp(),
  primary key(event_id,request_id)
);
alter table cfp_private.event_management_history enable row level security;
revoke all on cfp_private.event_management_history from public,anon,authenticated;

create function cfp_private.guard_event_management_fields() returns trigger
language plpgsql set search_path='' as $$
begin
 if current_user in ('anon','authenticated') then
   if tg_op='INSERT' then
     if new.public_visibility<>'listed' or new.management_bucket<>'current' or new.archived_before_trash then
       raise exception 'Crea primero la edición y usa las acciones de gestión.';
     end if;
   elsif (new.public_visibility,new.management_bucket,new.archived_before_trash) is distinct from
     (old.public_visibility,old.management_bucket,old.archived_before_trash) or old.management_bucket='trash' then
     raise exception 'Usa las acciones de gestión del evento.';
   end if;
 elsif tg_op='UPDATE' and old.management_bucket='trash' and new.management_bucket='trash'
   and (to_jsonb(new)-'updated_at') is distinct from (to_jsonb(old)-'updated_at') then
   raise exception 'Restaura el evento antes de editarlo.';
 end if;
 return new;
end;
$$;
create trigger cfp_guard_event_management before insert or update on public.cfp_events
for each row execute function cfp_private.guard_event_management_fields();
revoke all on function cfp_private.guard_event_management_fields() from public,anon,authenticated;

create function cfp_private.event_management_locked(ev public.cfp_events) returns boolean
language sql stable set search_path='' as $$
 select ev.status='published' and not coalesce(ev.is_test,false) and (
   ev.registration_status='open'
   or (ev.starts_at <= statement_timestamp()+interval '24 hours' and
       coalesce(ev.ends_at,ev.starts_at+interval '2 days') >= statement_timestamp())
   or exists(select 1 from cfp_private.leagues where event_id=ev.id and state='active')
   or exists(select 1 from cfp_private.knockouts where event_id=ev.id and state='active')
 );
$$;
revoke all on function cfp_private.event_management_locked(public.cfp_events) from public,anon,authenticated;

create function public.cfp_event_management_read(e uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare ev public.cfp_events;
begin
 if not cfp_private.is_owner() then raise exception 'Acceso denegado.'; end if;
 select * into ev from public.cfp_events where id=e;
 if not found then return null; end if;
 return jsonb_build_object('locked',cfp_private.event_management_locked(ev),'teams',
   (select count(*) from cfp_private.applications where event_id=e and state='approved'),
   'applications',(select count(*) from cfp_private.applications where event_id=e),
   'results',(select count(*) from cfp_private.league_matches where event_id=e and kind not in ('pending','postponed','replay'))
     +(select count(*) from cfp_private.knockout_matches where event_id=e and kind not in ('pending','postponed','replay','blocked')),
   'history',(select coalesce(jsonb_agg(jsonb_build_object('action',h.action,'reason',h.reason,'at',h.at,'actor',h.actor)
     order by h.at desc),'[]'::jsonb) from (select * from cfp_private.event_management_history where event_id=e order by at desc limit 25) h));
end;
$$;

create function public.cfp_manage_event(e uuid, operation text, reason text, expected timestamptz,
  request_key uuid, starts timestamptz default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare ev public.cfp_events; prior cfp_private.event_management_history;
 next_visibility text; next_bucket text; was_archived boolean; new_id uuid; answer jsonb;
begin
 if not cfp_private.is_owner() then raise exception 'Acceso denegado.'; end if;
 if request_key is null or expected is null or coalesce(length(btrim(reason)),0) not between 3 and 1000
   or coalesce(operation,'') not in ('unlist','privatize','list','archive','trash','restore','duplicate') then
   raise exception 'Revisa la acción y escribe un motivo de 3 a 1000 caracteres.';
 end if;
 select * into ev from public.cfp_events where id=e for update;
 if not found then raise exception 'Evento no disponible.'; end if;
 select * into prior from cfp_private.event_management_history where event_id=e and request_id=request_key;
 if found then
   if prior.action is distinct from operation or prior.reason is distinct from btrim(reason)
     or prior.before_value->>'new_start' is distinct from to_jsonb(starts)#>>'{}' then
     raise exception 'La referencia se usó para otra acción.';
   end if;
   return prior.after_value;
 end if;
 if ev.updated_at is distinct from expected then raise exception 'El evento cambió en otra pestaña. Recarga y revisa.'; end if;
 if operation<>'duplicate' and cfp_private.event_management_locked(ev) then
   raise exception 'La organización del evento se bloquea mientras está próximo, recibe solicitudes o sigue en competición.';
 end if;
 next_visibility:=ev.public_visibility; next_bucket:=ev.management_bucket; was_archived:=ev.archived_before_trash;
 if operation='duplicate' then
   if starts is null or starts<=statement_timestamp() then raise exception 'Indica una fecha de inicio futura para el borrador.'; end if;
   insert into public.cfp_events(name,description,starts_at,capacity,format,eliminate_after_league,review_hours,is_test,
     status,registration_status,competition_setup)
   values(left(ev.name,89)||' · copia',ev.description,starts,ev.capacity,ev.format,ev.eliminate_after_league,ev.review_hours,
     coalesce(ev.is_test,false),'draft','closed',
     case when ev.competition_setup is not null then jsonb_set(ev.competition_setup,'{first_match_at}','null'::jsonb) end)
   returning id into new_id;
 else
   if operation='restore' then
     if next_bucket='trash' then
       next_bucket:=case when was_archived then 'archived' else 'current' end; was_archived:=false;
     elsif next_bucket='archived' then next_bucket:='current';
     else raise exception 'Usa la acción de visibilidad para mostrar este evento.';
     end if;
   elsif next_bucket='trash' then raise exception 'Restaura primero la edición desde la papelera.';
   elsif operation='archive' then next_bucket:='archived';
   elsif operation='trash' then was_archived:=next_bucket='archived'; next_bucket:='trash';
   elsif operation='unlist' then next_visibility:='unlisted';
   elsif operation='privatize' then next_visibility:='private';
   else next_visibility:='listed';
   end if;
   if (next_visibility,next_bucket) is not distinct from (ev.public_visibility,ev.management_bucket) then
     raise exception 'El evento ya tiene este estado.';
   end if;
   update public.cfp_events set public_visibility=next_visibility,management_bucket=next_bucket,archived_before_trash=was_archived where id=e;
 end if;
 answer:=jsonb_build_object('id',coalesce(new_id,e),'visibility',next_visibility,'bucket',next_bucket);
 insert into cfp_private.event_management_history(event_id,request_id,actor,action,reason,before_value,after_value)
 values(e,request_key,auth.uid(),operation,btrim(reason),jsonb_build_object('visibility',ev.public_visibility,
   'bucket',ev.management_bucket,'new_start',starts),answer);
 return answer;
end;
$$;
revoke all on function public.cfp_event_management_read(uuid) from public,anon;
revoke all on function public.cfp_manage_event(uuid,text,text,timestamptz,uuid,timestamptz) from public,anon;
grant execute on function public.cfp_event_management_read(uuid),public.cfp_manage_event(uuid,text,text,timestamptz,uuid,timestamptz) to authenticated;

-- Unlisted editions can be opened by their exact link but are omitted from the public table listing.
create function public.cfp_public_event(e uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',ev.id,'name',ev.name,'description',ev.description,'starts_at',ev.starts_at,
   'ends_at',ev.ends_at,'capacity',ev.capacity,'format',ev.format,'eliminate_after_league',ev.eliminate_after_league,
   'status',ev.status,'registration_status',ev.registration_status,'review_hours',ev.review_hours,
   'updated_at',ev.updated_at,'is_test',ev.is_test,'finished_at',ev.finished_at,'cancelled_at',ev.cancelled_at,
   'competition_setup',ev.competition_setup,'public_visibility',ev.public_visibility,'management_bucket',ev.management_bucket)
 from public.cfp_events ev where ev.id=e and ev.status in ('published','finished') and not coalesce(ev.is_test,false)
 and ev.public_visibility<>'private' and ev.management_bucket<>'trash';
$$;
revoke all on function public.cfp_public_event(uuid) from public;
grant execute on function public.cfp_public_event(uuid) to anon,authenticated;

-- Existing public RPCs remain callable with their original arguments and result shapes.
create or replace function public.cfp_public_teams(e uuid) returns jsonb language sql stable security definer set search_path='' as $$
select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'name',a.payload->>'name','crest',a.payload->>'crest','number',a.payload->>'number','captain',a.payload->'captain','state',a.state,'members',(select jsonb_agg(jsonb_build_object('roblox',member->>'roblox','role', case when j <= coalesce((ev.competition_setup->>'starters')::int,3) then 'Titular' else 'Suplente' end) order by j) from jsonb_array_elements(a.payload->'members') with ordinality roster(member,j))) order by a.created_at),'[]'::jsonb)
from cfp_private.applications a join public.cfp_events ev on ev.id=a.event_id where a.event_id=e and ev.status in ('published','finished') and not coalesce(ev.is_test,false) and ev.public_visibility<>'private' and ev.management_bucket<>'trash' and (a.state='approved' or (a.state='pending' and a.expires_at>now())); $$;

create or replace function public.cfp_public_evidence(e uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('match_id',x.match_id,'url',x.url,'updated_at',x.updated_at)),'[]') from cfp_private.match_evidence x join public.cfp_events ev on ev.id=x.event_id and ev.status in ('published','finished') and not coalesce(ev.is_test,false) and ev.public_visibility<>'private' and ev.management_bucket<>'trash' where x.event_id=e and x.public_flag and exists(select 1 from jsonb_array_elements(cfp_private.live_matches(e))m where m->>'id'=x.match_id::text);
$$;

create or replace function public.cfp_league_read(e uuid, admin boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l cfp_private.leagues; event_row public.cfp_events;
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
  return jsonb_build_object('state',l.state,'revision',l.revision,'seed',l.seed,'rounds',l.rounds,
    'qualified',l.qualified,'format',l.format,'teams',l.teams,'matches',cfp_private.effective_matches(e),
    'live_count',case when l.state='active' then cfp_private.league_live_count(e) else 0 end,
    'draws',cfp_private.league_public_draws(e),'table',case when l.state='closed' then l.final_table else cfp_private.league_table(e) end)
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

create or replace function public.cfp_match_feed(e uuid, scope text default 'competition') returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if scope not in ('score','competition','bracket') then return null; end if;
 if not exists(select 1 from public.cfp_events where id=e and status in ('published','finished') and not coalesce(is_test,false) and public_visibility<>'private' and management_bucket<>'trash') then return null; end if;
 return jsonb_build_object('now',statement_timestamp(),'live',cfp_private.live_public_doc(e),'draws',cfp_private.league_public_draws(e))
 || case when scope='score' then '{}'::jsonb else jsonb_build_object('league',public.cfp_league_read(e,false)) end
 || case when scope='bracket' then jsonb_build_object('knockout',public.cfp_knockout_read(e,false)) else '{}'::jsonb end;
end;
$$;

create or replace function public.cfp_knockout_read(e uuid,admin boolean default false) returns jsonb language plpgsql security definer set search_path='' as $$
declare doc jsonb;
begin
 admin=coalesce(admin,false);
 if admin then if not cfp_private.is_owner() then raise exception 'Acceso denegado';end if;
 elsif not exists(select 1 from public.cfp_events where id=e and status in ('published','finished') and not coalesce(is_test,false) and public_visibility<>'private' and management_bucket<>'trash') then return null;end if;
 doc=cfp_private.knockout_snapshot(e);
 if doc is null or (not admin and doc->>'state'='preview') then return null;end if;
 if admin then doc=doc||jsonb_build_object('history',(select jsonb_agg(to_jsonb(h) order by at desc) from cfp_private.knockout_history h where event_id=e));end if;return doc;
end;$$;

create or replace function public.cfp_live_public(e uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.cfp_events where id=e and status='published' and not coalesce(is_test,false) and public_visibility<>'private' and management_bucket<>'trash') then return null;end if;
 return cfp_private.live_public_doc(e);
end;$$;

create or replace function cfp_private.live_actor(e uuid) returns text language sql stable security definer set search_path='' as $$
 select case when cfp_private.is_owner() and exists(select 1 from public.cfp_events where id=e and management_bucket<>'trash') then 'owner' when exists(select 1 from cfp_private.event_helpers h join auth.users u on u.id=h.user_id join public.cfp_events ev on ev.id=h.event_id where h.event_id=e and h.user_id=auth.uid() and h.active and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false) and ev.status='published' and ev.public_visibility<>'private' and ev.management_bucket<>'trash') then 'helper' end;
$$;

create or replace function public.cfp_submit_application(e uuid,p jsonb,k uuid,waiting boolean default false) returns jsonb language plpgsql security definer set search_path='' as $$
declare ev public.cfp_events; a cfp_private.applications; payload_size int;
begin
 select * into ev from public.cfp_events where id=e for update;
 if ev.id is not null and (ev.public_visibility='private' or ev.management_bucket='trash') then raise exception 'Las inscripciones están cerradas.'; end if;
 select * into a from cfp_private.applications where request_key=k;
 if found then
  if a.event_id<>e or a.payload<>p then raise exception 'Referencia de reintento inválida.'; end if;
  return jsonb_build_object('id',a.id,'state',a.state,'expires_at',a.expires_at);
 end if;
 if ev.id is null or ev.status<>'published' or ev.registration_status<>'open' or coalesce(ev.is_test,false) then raise exception 'Las inscripciones están cerradas.'; end if;
 if k is null or octet_length(p::text)>6000 then raise exception 'Solicitud inválida.'; end if;
 perform cfp_private.expire_applications(e);
 if exists(select 1 from cfp_private.applications where event_id=e and created_at>clock_timestamp()-interval '1 minute' and cfp_private.normal(payload->'members'->((payload->>'captain')::int)->>'tiktok')=cfp_private.normal(p->'members'->((p->>'captain')::int)->>'tiktok')) then raise exception 'Espera un minuto antes de enviar otra solicitud.'; end if;
 perform cfp_private.validate_application(e,p,null,not waiting);
 insert into cfp_private.applications(event_id,request_key,payload,state,expires_at) values(e,k,p,case when waiting then 'waiting' else 'pending' end,case when waiting then null else clock_timestamp()+make_interval(hours=>ev.review_hours) end) returning * into a;
 insert into cfp_private.application_history(application_id,action,reason) values(a.id,a.state,'Solicitud enviada');
 return jsonb_build_object('id',a.id,'state',a.state,'expires_at',a.expires_at);
end; $$;

create or replace function public.cfp_submit_application_secure(
 e uuid,k uuid,raw_payload text,waiting boolean,issued bigint,
 client_digest text,policy_version text,proof text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare secret text; expected text; message text; payload jsonb; existing cfp_private.applications;
 result jsonb; cfg cfp_private.privacy_config; seconds integer; count_hits integer;
 now_seconds bigint=floor(extract(epoch from clock_timestamp()))::bigint;
begin
 if e is null or k is null or raw_payload is null or octet_length(raw_payload)>6000 or waiting is null
    or issued is null or issued<now_seconds-300 or issued>now_seconds+30
    or client_digest is null or client_digest !~ '^[a-f0-9]{64}$'
    or policy_version is null or policy_version !~ '^[A-Za-z0-9._-]{1,64}$'
    or proof is null or proof !~ '^[a-f0-9]{64}$' then
  raise exception 'Envío inválido. Reintenta desde el formulario.';
 end if;
 select signing_key into secret from cfp_private.ingress_config where singleton;
 if secret is null then raise exception 'La recepción de solicitudes está pendiente de configuración.';end if;
 message=e::text||E'\n'||k::text||E'\n'||issued::text||E'\n'||client_digest||E'\n'||case when waiting then '1' else '0' end||E'\n'||raw_payload||E'\n'||policy_version;
 expected=encode(extensions.hmac(convert_to(message,'UTF8'),convert_to(secret,'UTF8'),'sha256'),'hex');
 -- Compare hashes of MACs rather than attacker-chosen MAC prefixes.
 if extensions.digest(proof,'sha256')<>extensions.digest(expected,'sha256') then raise exception 'Envío no autorizado.';end if;
 select * into cfg from cfp_private.privacy_config where singleton;
 if not cfg.active or cfg.version is distinct from policy_version then
  return jsonb_build_object('error','El aviso de privacidad no está confirmado o cambió. Conservamos tus datos; consulta al organizador.');
 end if;
 begin payload=raw_payload::jsonb;exception when others then return jsonb_build_object('error','Revisa los datos del formulario.');end;
 if not exists(select 1 from public.cfp_events where id=e and not coalesce(is_test,false) and public_visibility<>'private' and management_bucket<>'trash') then
  return jsonb_build_object('error','Las inscripciones están cerradas.');
 end if;
 -- A successful exact retry is not charged again and never creates duplicates.
 select * into existing from cfp_private.applications where request_key=k;
 if found then
  if existing.event_id<>e or existing.payload<>payload then return jsonb_build_object('error','Referencia de reintento inválida.');end if;
  return jsonb_build_object('result',jsonb_build_object('id',existing.id,'state',existing.state,'expires_at',existing.expires_at));
 end if;
 perform pg_advisory_xact_lock(hashtextextended(client_digest,71031));
 select * into existing from cfp_private.applications where request_key=k;
 if found and existing.event_id=e and existing.payload=payload then
  return jsonb_build_object('result',jsonb_build_object('id',existing.id,'state',existing.state,'expires_at',existing.expires_at));
 end if;
 delete from cfp_private.submission_limits where expires_at<clock_timestamp();
 foreach seconds in array array[60,3600] loop
  insert into cfp_private.submission_limits as limits(client_digest,window_seconds,bucket,hits,expires_at)
   values(client_digest,seconds,now_seconds/seconds,1,to_timestamp((now_seconds/seconds+1)*seconds))
   on conflict on constraint submission_limits_pkey do update set hits=limits.hits+1 returning hits into count_hits;
  if count_hits>(case when seconds=60 then 6 else 20 end) then
   return jsonb_build_object('error','Has realizado varios envíos desde esta conexión. Espera antes de reintentar; conservamos tus datos.');
  end if;
 end loop;
 -- Failed validation consumes an attempt; only the core mutation rolls back.
 begin
  result=public.cfp_submit_application(e,payload,k,waiting);
  update cfp_private.applications set accepted_privacy_version=policy_version,accepted_privacy_at=clock_timestamp()
   where id=(result->>'id')::uuid and accepted_privacy_version is null;
  return jsonb_build_object('result',result);
 exception when others then return jsonb_build_object('error',sqlerrm);
 end;
end;
$$;
