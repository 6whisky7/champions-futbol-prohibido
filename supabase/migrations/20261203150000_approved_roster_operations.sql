-- Administrative capacity is separate from the public and frozen competition configuration.
create function cfp_private.approved_roster_capacity(cfg jsonb) returns integer
language sql immutable set search_path='' as $$
  select greatest(least((r->>'roster_max')::int,(r->>'starters')::int+(r->>'substitutes')::int),
                  least(50,(r->>'starters')::int+4))
    from cfp_private.registration_roster(cfg) r;
$$;
revoke all on function cfp_private.approved_roster_capacity(jsonb) from public,anon,authenticated;

create function cfp_private.validate_application_capacity(e uuid,p jsonb,exclude_id uuid,reserve boolean,admin_limit integer) returns void language plpgsql set search_path='' as $$
declare member jsonb; n text; t text; seen_r text[]='{}'; seen_t text[]='{}'; count_members int;
 roster jsonb; starters int;
begin
 if p is null or jsonb_typeof(p)<>'object' or coalesce(char_length(p->>'name'),0) not between 3 and 60 or char_length(cfp_private.normal(p->>'name'))<3 then raise exception 'Nombre inválido (3–60 caracteres).'; end if;
 if (p->>'crest') !~ '^(0[1-9]|[1-3][0-9]|4[0-8])$' or p->>'crest' is null then raise exception 'Elige un escudo válido.'; end if;
 if coalesce(p->>'number','')<>'' and (p->>'number') !~ '^(0[1-9]|[1-9][0-9])$' then raise exception 'Número opcional del 01 al 99.'; end if;
 if coalesce(jsonb_typeof(p->'members'),'')<>'array' then raise exception 'Plantilla inválida.'; end if;
 count_members=jsonb_array_length(p->'members');
 select cfp_private.registration_roster(competition_setup) into roster from public.cfp_events where id=e;
 if not found then raise exception 'Las inscripciones están cerradas.'; end if;
 starters := (roster->>'starters')::int;
 if count_members < starters or count_members > coalesce(admin_limit, least((roster->>'roster_max')::int, starters + (roster->>'substitutes')::int)) then
   raise exception 'La plantilla no coincide con los titulares y suplentes de esta edición.';
 end if;
 if coalesce(p->>'captain','') !~ '^(0|[1-9][0-9]?)$' then raise exception 'Elige al capitán entre los titulares.'; end if;
 if (p->>'captain')::int >= starters then raise exception 'Elige al capitán entre los titulares.'; end if;
 for member in select value from jsonb_array_elements(p->'members') loop
  if member ? 'number' and (
    jsonb_typeof(member->'number') is distinct from 'string'
    or (member->>'number' <> '' and member->>'number' !~ '^(0[1-9]|[1-9][0-9])$')
  ) then raise exception 'El número del jugador debe ir del 01 al 99.'; end if;
  n=regexp_replace(lower(trim(member->>'roblox')),'^@|\s','','g'); t=regexp_replace(lower(trim(member->>'tiktok')),'^@|\s','','g');
  if n is null or t is null or n !~ '^[a-z0-9_]{3,20}$' or t !~ '^[a-z0-9_.]{2,24}$' then raise exception 'Revisa los usuarios de Roblox y TikTok.'; end if;
  if n=any(seen_r) or t=any(seen_t) then raise exception 'Hay un usuario repetido en la plantilla.'; end if;
  seen_r=array_append(seen_r,n);seen_t=array_append(seen_t,t);
 end loop;
 if not reserve then return; end if;
 if exists(select 1 from cfp_private.applications a where a.event_id=e and a.id is distinct from exclude_id
   and (a.state='approved' or (a.state='pending' and a.expires_at>clock_timestamp())) and a.payload->>'crest'=p->>'crest') then
   raise exception 'Este escudo ya tiene una reserva activa.';
 end if;
 if exists(select 1 from cfp_private.applications a where a.event_id=e and a.id is distinct from exclude_id
   and (a.state='approved' or (a.state='pending' and a.expires_at>clock_timestamp()))
   and (cfp_private.normal(a.payload->>'name')=cfp_private.normal(p->>'name') or cfp_private.team_key(a.payload->>'name')=cfp_private.team_key(p->>'name'))) then
   raise exception 'Escudo o nombre reservado. Elige otro sin perder tu plantilla.';
 end if;
 if exists(select 1 from cfp_private.applications a cross join lateral jsonb_array_elements(a.payload->'members') m where a.event_id=e and a.id is distinct from exclude_id and (a.state='approved' or (a.state='pending' and a.expires_at>clock_timestamp())) and (regexp_replace(lower(trim(m->>'roblox')),'^@|\s','','g')=any(seen_r) or regexp_replace(lower(trim(m->>'tiktok')),'^@|\s','','g')=any(seen_t))) then raise exception 'Un integrante ya tiene una reserva activa en este evento.'; end if;
 if (select count(*) from cfp_private.applications a where event_id=e and a.id is distinct from exclude_id and (state='approved' or (state='pending' and expires_at>clock_timestamp()))) >= (select capacity from public.cfp_events where id=e) then raise exception 'No quedan plazas. Puedes enviar a lista de espera.'; end if;
end; $$;
revoke all on function cfp_private.validate_application_capacity(uuid,jsonb,uuid,boolean,integer) from public,anon,authenticated;

create or replace function cfp_private.validate_application(e uuid,p jsonb,exclude_id uuid default null,reserve boolean default true)
returns void language sql set search_path='' as $$
  select cfp_private.validate_application_capacity(e,p,exclude_id,reserve,null);
$$;

alter table cfp_private.roster_edit_receipts add column review_pending boolean;

create function public.cfp_save_team_roster(e uuid, aid uuid, mid uuid, members jsonb,
  captain integer, origins jsonb, expected integer, request_id uuid, reason text, verified boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  a cfp_private.applications;
  ev public.cfp_events;
  fingerprint text;
  prior cfp_private.roster_edit_receipts;
  next_payload jsonb;
  next_members jsonb;
  next_checks jsonb='[]';
  incoming record;
  previous jsonb;
  old_checks jsonb;
  previous_captain integer;
  claim integer;
  used integer[]='{}';
  same_tiktok boolean;
  same_roblox boolean;
  confirmed boolean=false;
  complete boolean;
  captain_changed boolean;
  verified_captain boolean=false;
  verified_roblox boolean=false;
  verified_tiktok boolean=false;
  review_pending boolean;
  audit_note text;
  member_change boolean=false;
  replacement boolean=false;
  moved boolean=false;
  season_match record;
begin
  if not cfp_private.is_owner() then raise exception 'Acceso denegado'; end if;
  if verified is null or request_id is null or expected is null or expected<0 or captain is null
     or coalesce(jsonb_typeof(members),'')<>'array'
     or coalesce(jsonb_typeof(origins),'')<>'array'
     or jsonb_array_length(members)<>jsonb_array_length(origins)
     or octet_length(members::text)>6000 or char_length(coalesce(trim(reason),''))>1000 then
    raise exception 'Revisa los datos de la plantilla.';
  end if;
  select * into ev from public.cfp_events where id=e for update;
  if not found then raise exception 'Evento inexistente.'; end if;
  fingerprint=encode(extensions.digest((
    jsonb_build_array(aid,mid,members,captain,origins,expected,coalesce(trim(reason),''))
    || case when verified then '[true]'::jsonb else '[]'::jsonb end
  )::text,'sha256'),'hex');
  select * into prior from cfp_private.roster_edit_receipts r where r.event_id=e and r.request_id=cfp_save_team_roster.request_id;
  if found then
    if prior.actor is distinct from auth.uid() or prior.command_hash<>fingerprint then raise exception 'La referencia de guardado ya pertenece a otra edición.'; end if;
    -- Receipts written by the previous app do not contain a verification result.
    return jsonb_build_object('review_pending', coalesce(prior.review_pending, (
      select not (old.requirements_checked and old.captain_confirmed)
      from cfp_private.applications old where old.id=aid and old.event_id=e
    ),true));
  end if;
  if ev.status in ('finished','cancelled') or ev.management_bucket='trash' then
    raise exception 'La edición terminó. Sus plantillas históricas están protegidas.';
  end if;
  perform cfp_private.expire_applications(e);
  select * into a from cfp_private.applications where id=aid and event_id=e;
  if not found or a.state not in ('waiting','pending','approved') or a.anonymized_at is not null
     or (mid is not null and a.state<>'approved') then raise exception 'Esta plantilla no se puede editar.'; end if;
  if a.review_version<>expected then raise exception 'La plantilla cambió en otra ventana. Abre la versión actual antes de guardar.'; end if;
  if a.state='approved' then perform cfp_private.assert_roster_edit(e,aid,mid); end if;

  select coalesce(jsonb_agg(jsonb_build_object('roblox',trim(p->>'roblox'),'tiktok',trim(p->>'tiktok'))
    || case when p?'number' then jsonb_build_object('number',p->'number') else '{}'::jsonb end order by ord),'[]')
  into next_members from jsonb_array_elements(members) with ordinality m(p,ord);
  next_payload=a.payload||jsonb_build_object('members',next_members,'captain',captain::text);
  perform cfp_private.validate_application_capacity(e,next_payload,aid,a.state<>'waiting',
    case when a.state='approved' then cfp_private.approved_roster_capacity(ev.competition_setup) end);
  previous_captain=(a.payload->>'captain')::int;
  for incoming in select p,ord,origins->((ord-1)::int) as origin
                  from jsonb_array_elements(next_members) with ordinality m(p,ord) loop
    claim=null;
    if incoming.origin<>'null'::jsonb then
      if jsonb_typeof(incoming.origin)<>'number' or incoming.origin::text !~ '^(0|[1-9][0-9]?)$' then
        raise exception 'Revisa el origen de cada integrante.';
      end if;
      claim=incoming.origin::text::int;
      if claim>=jsonb_array_length(a.payload->'members') or claim=any(used) then raise exception 'Un integrante se asignó a dos puestos.'; end if;
      used=array_append(used,claim);
    end if;
    previous=a.payload->'members'->claim;
    old_checks=a.member_checks->claim;
    if old_checks is null and a.state='approved' and a.requirements_checked and previous is not null then
      old_checks='{"follow":true,"group":true,"friend":true}';
    end if;
    same_tiktok=coalesce(regexp_replace(lower(trim(previous->>'tiktok')),'^@|\s','','g')=regexp_replace(lower(trim(incoming.p->>'tiktok')),'^@|\s','','g'),false);
    same_roblox=coalesce(regexp_replace(lower(trim(previous->>'roblox')),'^@|\s','','g')=regexp_replace(lower(trim(incoming.p->>'roblox')),'^@|\s','','g'),false);
    next_checks=next_checks||jsonb_build_array(jsonb_build_object(
      'follow',case when same_tiktok then coalesce(old_checks->'follow'='true'::jsonb,false) else verified end,
      'group',case when same_tiktok then coalesce(old_checks->'group'='true'::jsonb,false) else verified end,
      'friend',case when same_roblox then coalesce(old_checks->'friend'='true'::jsonb,false) else verified end));
    verified_tiktok=verified_tiktok or (verified and not same_tiktok);
    verified_roblox=verified_roblox or (verified and not same_roblox);
    if (incoming.ord-1)=captain then
      captain_changed=claim is distinct from previous_captain or not same_tiktok;
      confirmed=case when captain_changed then verified else a.captain_confirmed end;
      verified_captain=verified and captain_changed;
    end if;
    member_change=member_change or not same_tiktok or not same_roblox;
    replacement=replacement or claim is null;
    moved=moved or (claim is not null and claim<>(incoming.ord-1));
  end loop;
  replacement=replacement or cardinality(used)<>jsonb_array_length(a.payload->'members');
  review_pending=not (a.requirements_checked and a.captain_confirmed);
  if next_payload is distinct from a.payload or replacement then
    -- Capture unresolved historical gaps before updating an official roster. The
    -- prior installation only has the then-current roster for these encounters.
    if a.state='approved' then
      for season_match in select g.* from cfp_private.match_lineup_games(e) g
        where aid in(g.home,g.away) and g.home is not null and g.away is not null
          and g.kind not in ('pending','postponed','replay','blocked')
          and not exists(select 1 from cfp_private.match_lineups l where l.event_id=e and l.match_id=g.id
                         and l.home=g.home and l.away=g.away) loop
        perform cfp_private.capture_match_lineup(e,season_match.id,season_match.home,season_match.away,clock_timestamp());
      end loop;
    end if;
    complete=cfp_private.checks_complete(next_checks,jsonb_array_length(next_members));
    review_pending=not complete or not confirmed;
    audit_note=concat_ws(' · ',nullif(trim(reason),''),
      case when verified_roblox then 'El propietario verificó la amistad en las cuentas Roblox editadas' end,
      case when verified_tiktok then 'El propietario verificó el seguimiento y La Chapizza en las cuentas editadas' end,
      case when verified_captain then 'El propietario verificó la confirmación del capitán' end);
    update cfp_private.applications set payload=next_payload,member_checks=next_checks,
      requirements_checked=complete,captain_confirmed=confirmed,
      roster_review_pending=state='approved' and review_pending
      where id=aid;
    insert into cfp_private.application_history(application_id,action,reason,actor,before_payload,after_payload,before_checks,after_checks)
    values(aid,case when replacement then 'replace_member' when moved then 'swap_roles'
                    when previous_captain<>captain then 'change_captain' when member_change then 'edit_member' else 'edit_team' end,
           audit_note,auth.uid(),a.payload,next_payload,a.member_checks,next_checks);
  end if;
  insert into cfp_private.roster_edit_receipts(event_id,request_id,actor,command_hash,review_pending)
  values(e,request_id,auth.uid(),fingerprint,review_pending);
  return jsonb_build_object('review_pending',review_pending);
end;
$$;
revoke all on function public.cfp_save_team_roster(uuid,uuid,uuid,jsonb,integer,jsonb,integer,uuid,text,boolean) from public,anon;
grant execute on function public.cfp_save_team_roster(uuid,uuid,uuid,jsonb,integer,jsonb,integer,uuid,text,boolean) to authenticated;

-- Preserve the previously deployed signature and its idempotency keys during rollout.
create or replace function public.cfp_save_team_roster(e uuid,aid uuid,mid uuid,members jsonb,
  captain integer,origins jsonb,expected integer,request_id uuid,reason text)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform public.cfp_save_team_roster(e,aid,mid,members,captain,origins,expected,request_id,reason,false);
end;
$$;

-- An approved roster that already exceeds registration capacity can still keep
-- its exact members while the owner corrects its name or crest before the draw.
create or replace function public.cfp_edit_team(e uuid, aid uuid, p jsonb, expected integer, reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  ev public.cfp_events;
  a cfp_private.applications;
  next_checks jsonb;
  next_confirmed boolean;
  verified boolean;
  same_team boolean;
  old_captain jsonb;
  new_captain jsonb;
  next_payload jsonb;
begin
  if not cfp_private.is_owner() then raise exception 'Acceso denegado'; end if;
  if coalesce(char_length(trim(reason)),0) not between 3 and 1000 then raise exception 'Indica un motivo de 3 a 1000 caracteres.'; end if;
  select * into ev from public.cfp_events where id=e for update;
  if not found or ev.status in ('finished','cancelled')
     or exists(select 1 from cfp_private.leagues where event_id=e and state<>'preview') then
    raise exception 'La competición ya fijó sus participantes. Conserva las plantillas y resultados históricos.';
  end if;
  perform cfp_private.expire_applications(e);
  select * into a from cfp_private.applications where id=aid and event_id=e;
  if not found or a.state not in ('waiting','pending','approved') or a.anonymized_at is not null then
    raise exception 'Esta solicitud no se puede editar en el evento seleccionado.';
  end if;
  if a.review_version is distinct from expected then
    raise exception 'El equipo cambió en otra pestaña. Vuelve a abrir la ficha antes de guardar.';
  end if;
  if p is null or octet_length(p::text)>6000 then raise exception 'Revisa los campos de la plantilla.'; end if;
  -- Keep the legacy team number. Only retain fields represented by the form.
  next_payload := jsonb_build_object('name',p->'name','crest',p->'crest','captain',p->'captain','members',p->'members');
  if a.payload ? 'number' then next_payload := next_payload || jsonb_build_object('number',a.payload->'number'); end if;
  perform cfp_private.validate_application_capacity(e,next_payload,aid,a.state<>'waiting',
    case when a.state='approved' and next_payload->'members'=a.payload->'members'
      then cfp_private.approved_roster_capacity(ev.competition_setup) end);
  if a.payload = next_payload then return; end if;

  old_captain := (a.payload->'members'->((a.payload->>'captain')::int)) - 'number'::text;
  new_captain := (next_payload->'members'->((next_payload->>'captain')::int)) - 'number'::text;
  next_confirmed := a.captain_confirmed and old_captain = new_captain;
  -- Match checks by the exact verified account pair. Numbers and team names are independent.
  select jsonb_agg(coalesce(
    (select a.member_checks->((old.ord-1)::int)
     from jsonb_array_elements(a.payload->'members') with ordinality old(member,ord)
     where old.member - 'number' = new.member - 'number' limit 1),
    '{"follow":false,"group":false,"friend":false}'::jsonb) order by new.ord)
  into next_checks from jsonb_array_elements(next_payload->'members') with ordinality new(member,ord);
  verified := cfp_private.checks_complete(next_checks,jsonb_array_length(next_payload->'members'));
  -- Older approved requests may have aggregate verification only.
  same_team := (
    select jsonb_agg(member - 'number' order by ord) from jsonb_array_elements(a.payload->'members') with ordinality t(member,ord)
  ) = (
    select jsonb_agg(member - 'number' order by ord) from jsonb_array_elements(next_payload->'members') with ordinality t(member,ord)
  ) and a.payload->>'captain'=next_payload->>'captain';
  if a.state='approved' and same_team then
    next_confirmed := a.captain_confirmed;
    verified := a.requirements_checked;
    next_checks := a.member_checks;
  end if;
  update cfp_private.applications
  set payload=next_payload, member_checks=next_checks, captain_confirmed=next_confirmed, requirements_checked=verified,
      state=case when a.state='approved' and not same_team and not (next_confirmed and verified) then 'pending' else a.state end,
      expires_at=case when a.state='approved' and not same_team and not (next_confirmed and verified)
                 then clock_timestamp()+make_interval(hours=>ev.review_hours) else a.expires_at end
  where id=aid;
  insert into cfp_private.application_history(application_id,action,reason,actor,before_payload,after_payload,before_checks,after_checks)
  values(aid,'edit_team',trim(reason),auth.uid(),a.payload,next_payload,a.member_checks,next_checks);
end;
$$;
