
-- Pending matches resolve the official roster on read. Only started or resolved
-- encounters keep a snapshot, so there is no rewrite of existing tournaments.
alter table cfp_private.applications add column roster_review_pending boolean not null default false;

create table cfp_private.match_lineups (
  event_id uuid not null references public.cfp_events(id),
  match_id uuid not null,
  captured_at timestamptz not null,
  home uuid not null,
  away uuid not null,
  home_members jsonb not null,
  away_members jsonb not null,
  primary key (event_id, match_id, captured_at)
);
create index match_lineups_home on cfp_private.match_lineups(event_id,home);
create index match_lineups_away on cfp_private.match_lineups(event_id,away);
alter table cfp_private.match_lineups enable row level security;
revoke all on cfp_private.match_lineups from public,anon,authenticated;

create table cfp_private.roster_edit_receipts (
  event_id uuid not null references public.cfp_events(id),
  request_id uuid not null,
  actor uuid not null,
  command_hash text not null,
  primary key (event_id, request_id)
);
alter table cfp_private.roster_edit_receipts enable row level security;
revoke all on cfp_private.roster_edit_receipts from public,anon,authenticated;

create function cfp_private.match_lineup_members(e uuid, team uuid, private_fields boolean)
returns jsonb language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(
    jsonb_build_object('roblox',m->>'roblox','role',case when ord<=(r->>'starters')::int then 'Titular' else 'Suplente' end,
                       'captain',(ord-1)::text=a.payload->>'captain')
    || case when private_fields then jsonb_build_object('tiktok',m->>'tiktok','number',m->>'number') else '{}'::jsonb end
    order by ord),'[]'::jsonb)
  from cfp_private.applications a join public.cfp_events ev on ev.id=a.event_id
  cross join lateral cfp_private.registration_roster(ev.competition_setup) r
  cross join lateral jsonb_array_elements(a.payload->'members') with ordinality p(m,ord)
  where a.event_id=e and a.id=team and a.state='approved' and a.anonymized_at is null;
$$;
revoke all on function cfp_private.match_lineup_members(uuid,uuid,boolean) from public,anon,authenticated;

create function cfp_private.match_lineup_games(e uuid)
returns table(id uuid,home uuid,away uuid,kind text,active boolean)
language sql stable set search_path='' as $$
  select (m->>'id')::uuid,(m->>'home')::uuid,(m->>'away')::uuid,m->>'kind',l.state='active'
  from cfp_private.leagues l cross join lateral jsonb_array_elements(cfp_private.effective_matches(e)) m
  where l.event_id=e and l.state in ('active','closed')
  union all
  select m.id,m.home,m.away,m.kind,k.state='active'
  from cfp_private.knockout_matches m join cfp_private.knockouts k on k.event_id=m.event_id
  where m.event_id=e and k.state in ('active','finished');
$$;
revoke all on function cfp_private.match_lineup_games(uuid) from public,anon,authenticated;

create function cfp_private.capture_match_lineup(e uuid, mid uuid, h uuid, a uuid, captured timestamptz)
returns void language sql set search_path='' as $$
  insert into cfp_private.match_lineups(event_id,match_id,captured_at,home,away,home_members,away_members)
  values(e,mid,captured,h,a,cfp_private.match_lineup_members(e,h,false),cfp_private.match_lineup_members(e,a,false))
  on conflict do nothing;
$$;
revoke all on function cfp_private.capture_match_lineup(uuid,uuid,uuid,uuid,timestamptz) from public,anon,authenticated;

create function cfp_private.capture_started_lineup() returns trigger
language plpgsql security definer set search_path='' as $$
declare minimum integer; team cfp_private.applications; required_team uuid;
begin
  if tg_op='UPDATE' and new.kickoff_at is not distinct from old.kickoff_at then return new; end if;
  select (cfp_private.registration_roster(competition_setup)->>'min_start')::int
    into minimum from public.cfp_events where id=new.event_id;
  foreach required_team in array array[new.home,new.away] loop
    select * into team from cfp_private.applications
      where id=required_team and event_id=new.event_id and state='approved' and anonymized_at is null;
    if not found or jsonb_array_length(team.payload->'members')<minimum then
      raise exception 'Faltan jugadores habilitados en una de las alineaciones.';
    end if;
    if team.roster_review_pending then
      raise exception 'Revisa las cuentas pendientes de % en Inscripciones y equipos antes de iniciar.',team.payload->>'name';
    end if;
  end loop;
  perform cfp_private.capture_match_lineup(new.event_id,new.match_id,new.home,new.away,new.kickoff_at);
  return new;
end;
$$;
revoke all on function cfp_private.capture_started_lineup() from public,anon,authenticated;
create trigger cfp_capture_started_lineup before insert or update of kickoff_at on cfp_private.live_control
for each row execute function cfp_private.capture_started_lineup();

create function cfp_private.capture_resolved_lineup() returns trigger
language plpgsql security definer set search_path='' as $$
declare kickoff timestamptz;
begin
  if old.kind not in ('pending','postponed','replay','blocked')
    or new.kind in ('pending','postponed','replay','blocked')
    or new.home is null or new.away is null then return new; end if;
  select kickoff_at into kickoff from cfp_private.live_control
  where event_id=new.event_id and match_id=new.id and finished_at is null
    and home=new.home and away=new.away and source_key=md5(to_jsonb(old)::text);
  perform cfp_private.capture_match_lineup(new.event_id,new.id,new.home,new.away,coalesce(kickoff,clock_timestamp()));
  return new;
end;
$$;
revoke all on function cfp_private.capture_resolved_lineup() from public,anon,authenticated;
create trigger cfp_capture_resolved_league_lineup after update of kind on cfp_private.league_matches
for each row execute function cfp_private.capture_resolved_lineup();
create trigger cfp_capture_resolved_knockout_lineup after update of kind on cfp_private.knockout_matches
for each row execute function cfp_private.capture_resolved_lineup();

create function cfp_private.assert_roster_edit(e uuid, team uuid, mid uuid)
returns void language plpgsql stable set search_path='' as $$
begin
  if exists (
    select 1 from cfp_private.live_control w
    where w.event_id=e and team in(w.home,w.away) and w.finished_at is null
      and cfp_private.control_running(e,w.match_id)
  ) then raise exception 'El equipo tiene un partido iniciado. Espera a que termine antes de editar la plantilla.'; end if;
  if (mid is not null or exists(select 1 from cfp_private.leagues where event_id=e and state in ('active','closed')))
    and not exists (
      select 1 from cfp_private.match_lineup_games(e) g
      where (mid is null or g.id=mid) and team in(g.home,g.away)
        and g.active and g.kind in ('pending','postponed','replay')
        and (mid is null or (g.home is not null and g.away is not null))
    ) then raise exception 'La plantilla requiere un próximo partido pendiente y habilitado.'; end if;
  if exists(select 1 from cfp_private.leagues l cross join lateral jsonb_array_elements(l.teams) t
            where l.event_id=e and t->>'id'=team::text and t->>'dq'='true') then
    raise exception 'La plantilla de un equipo descalificado está protegida.';
  end if;
end;
$$;
revoke all on function cfp_private.assert_roster_edit(uuid,uuid,uuid) from public,anon,authenticated;

create or replace function cfp_private.freeze_league_team() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.cfp_events where id=old.event_id for update;
  if old.state='approved' and exists(select 1 from cfp_private.leagues where event_id=old.event_id and state<>'preview')
     and (new.state<>old.state or new.payload<>old.payload) then
    if current_setting('cfp.retention_maintenance',true)='on'
       and new.state=old.state and new.anonymized_at is not null
       and new.payload=cfp_private.scrub_application_payload(old.payload) then return new; end if;
    if new.state<>old.state or (new.payload-array['members','captain'])<>(old.payload-array['members','captain']) then
      raise exception 'Participante fijado. Usa la decisión de descalificación de la liguilla.';
    end if;
    perform cfp_private.assert_roster_edit(old.event_id,old.id,null);
  end if;
  return new;
end;
$$;

create function cfp_private.scrub_match_lineups() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update cfp_private.match_lineups set home_members='[]' where event_id=new.event_id and home=new.id;
  update cfp_private.match_lineups set away_members='[]' where event_id=new.event_id and away=new.id;
  return new;
end;
$$;
revoke all on function cfp_private.scrub_match_lineups() from public,anon,authenticated;
create trigger cfp_scrub_match_lineups after update of anonymized_at on cfp_private.applications
for each row when (old.anonymized_at is null and new.anonymized_at is not null)
execute function cfp_private.scrub_match_lineups();

create function public.cfp_save_team_roster(e uuid, aid uuid, mid uuid, members jsonb,
  captain integer, origins jsonb, expected integer, request_id uuid, reason text)
returns void language plpgsql security definer set search_path='' as $$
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
  member_change boolean=false;
  replacement boolean=false;
  moved boolean=false;
  season_match record;
begin
  if not cfp_private.is_owner() then raise exception 'Acceso denegado'; end if;
  if request_id is null or expected is null or expected<0 or captain is null
     or coalesce(jsonb_typeof(members),'')<>'array'
     or coalesce(jsonb_typeof(origins),'')<>'array'
     or jsonb_array_length(members)<>jsonb_array_length(origins)
     or octet_length(members::text)>6000 or char_length(coalesce(trim(reason),''))>1000 then
    raise exception 'Revisa los datos de la plantilla.';
  end if;
  select * into ev from public.cfp_events where id=e for update;
  if not found then raise exception 'Evento inexistente.'; end if;
  fingerprint=encode(extensions.digest(jsonb_build_array(aid,mid,members,captain,origins,expected,coalesce(trim(reason),''))::text,'sha256'),'hex');
  select * into prior from cfp_private.roster_edit_receipts r where r.event_id=e and r.request_id=cfp_save_team_roster.request_id;
  if found then
    if prior.actor is distinct from auth.uid() or prior.command_hash<>fingerprint then raise exception 'La referencia de guardado ya pertenece a otra edición.'; end if;
    return;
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
  perform cfp_private.validate_application(e,next_payload,aid,a.state<>'waiting');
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
    same_tiktok=coalesce(cfp_private.normal(previous->>'tiktok')=cfp_private.normal(incoming.p->>'tiktok'),false);
    same_roblox=coalesce(cfp_private.normal(previous->>'roblox')=cfp_private.normal(incoming.p->>'roblox'),false);
    next_checks=next_checks||jsonb_build_array(jsonb_build_object(
      'follow',same_tiktok and coalesce(old_checks->'follow'='true'::jsonb,false),
      'group',same_tiktok and coalesce(old_checks->'group'='true'::jsonb,false),
      'friend',same_roblox and coalesce(old_checks->'friend'='true'::jsonb,false)));
    if (incoming.ord-1)=captain then confirmed=claim is not distinct from previous_captain and same_tiktok and a.captain_confirmed; end if;
    member_change=member_change or not same_tiktok or not same_roblox;
    replacement=replacement or claim is null;
    moved=moved or (claim is not null and claim<>(incoming.ord-1));
  end loop;
  replacement=replacement or cardinality(used)<>jsonb_array_length(a.payload->'members');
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
    update cfp_private.applications set payload=next_payload,member_checks=next_checks,
      requirements_checked=complete,captain_confirmed=confirmed,
      roster_review_pending=state='approved' and (not complete or not confirmed)
      where id=aid;
    insert into cfp_private.application_history(application_id,action,reason,actor,before_payload,after_payload,before_checks,after_checks)
    values(aid,case when replacement then 'replace_member' when moved then 'swap_roles'
                    when previous_captain<>captain then 'change_captain' when member_change then 'edit_member' else 'edit_team' end,
           coalesce(trim(reason),''),auth.uid(),a.payload,next_payload,a.member_checks,next_checks);
  end if;
  insert into cfp_private.roster_edit_receipts values(e,request_id,auth.uid(),fingerprint);
end;
$$;
revoke all on function public.cfp_save_team_roster(uuid,uuid,uuid,jsonb,integer,jsonb,integer,uuid,text) from public,anon;
grant execute on function public.cfp_save_team_roster(uuid,uuid,uuid,jsonb,integer,jsonb,integer,uuid,text) to authenticated;

create function public.cfp_save_roster_checks(aid uuid, expected integer, checks jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a cfp_private.applications; saved cfp_private.applications; n integer; complete boolean;
begin
  if not cfp_private.is_owner() then raise exception 'Acceso denegado'; end if;
  select * into a from cfp_private.applications where id=aid;
  if not found then raise exception 'Solicitud inexistente.'; end if;
  perform 1 from public.cfp_events where id=a.event_id and status not in ('finished','cancelled') and management_bucket<>'trash' for update;
  if not found then raise exception 'La edición ya terminó.'; end if;
  perform cfp_private.expire_applications(a.event_id);
  select * into a from cfp_private.applications where id=aid;
  if a.state not in ('pending','approved') or a.anonymized_at is not null then raise exception 'La revisión ya no está disponible.'; end if;
  n=jsonb_array_length(a.payload->'members');
  if coalesce(jsonb_typeof(checks),'')<>'array' or jsonb_array_length(checks)<>n or exists(
    select 1 from jsonb_array_elements(checks) c
    where jsonb_typeof(c->'follow') is distinct from 'boolean'
       or jsonb_typeof(c->'group') is distinct from 'boolean'
       or jsonb_typeof(c->'friend') is distinct from 'boolean' or c-array['follow','group','friend']<>'{}'
  ) then raise exception 'Revisa las comprobaciones de cada integrante.'; end if;
  if a.member_checks=checks and a.review_version::bigint in (expected::bigint,expected::bigint+1) then
    saved=a;
  else
    if a.review_version is distinct from expected then raise exception 'La solicitud cambió. Abre la versión actual antes de marcar requisitos.'; end if;
    complete=cfp_private.checks_complete(checks,n);
    update cfp_private.applications set member_checks=checks,requirements_checked=complete,
      roster_review_pending=state='approved' and (not complete or not captain_confirmed) where id=aid
    returning * into saved;
    insert into cfp_private.application_history(application_id,action,reason,actor,before_payload,after_payload,before_checks,after_checks)
    values(aid,'requirements','Comprobación manual de requisitos',auth.uid(),a.payload,a.payload,a.member_checks,checks);
  end if;
  return jsonb_build_object('id',saved.id,'review_version',saved.review_version,'member_checks',saved.member_checks,
    'requirements_checked',saved.requirements_checked,'roster_review_pending',saved.roster_review_pending);
end;
$$;
revoke all on function public.cfp_save_roster_checks(uuid,integer,jsonb) from public,anon;
grant execute on function public.cfp_save_roster_checks(uuid,integer,jsonb) to authenticated;

create function public.cfp_review_application_versioned(aid uuid, decision text, expected integer, reason text)
returns void language plpgsql security definer set search_path='' as $$
declare a cfp_private.applications; note text=trim(coalesce(reason,''));
begin
  if not cfp_private.is_owner() then raise exception 'Acceso denegado'; end if;
  select * into a from cfp_private.applications where id=aid;
  if not found then raise exception 'Solicitud inexistente.'; end if;
  perform 1 from public.cfp_events where id=a.event_id and status not in ('cancelled','finished') and management_bucket<>'trash' for update;
  if not found then raise exception 'La edición ya terminó.'; end if;
  perform cfp_private.expire_applications(a.event_id);
  select * into a from cfp_private.applications where id=aid;
  if a.review_version is distinct from expected or a.anonymized_at is not null then
    raise exception 'La solicitud cambió. Abre la versión actual antes de decidir.';
  end if;
  if decision='confirm' and a.state='approved' and a.roster_review_pending and not a.captain_confirmed then
    update cfp_private.applications set captain_confirmed=true,roster_review_pending=not requirements_checked where id=aid;
    insert into cfp_private.application_history(application_id,action,reason,actor)
    values(aid,'confirm','Capitán confirmado desde su cuenta declarada',auth.uid());
    return;
  end if;
  if decision not in ('approve','reject','promote','confirm') or decision is null
     or (decision='reject' and a.state not in ('pending','waiting')) then raise exception 'Acción no disponible para este estado.'; end if;
  if decision='approve' then perform cfp_private.validate_application(a.event_id,a.payload,aid,true); end if;
  if note='' and decision in ('approve','confirm') then
    note=case decision when 'approve' then 'Solicitud revisada y aprobada' else 'Capitán confirmado desde su cuenta declarada' end;
  end if;
  perform public.cfp_review_application(aid,decision,note,null);
end;
$$;
revoke all on function public.cfp_review_application_versioned(uuid,text,integer,text) from public,anon;
grant execute on function public.cfp_review_application_versioned(uuid,text,integer,text) to authenticated;

create function cfp_private.public_lineup(members jsonb) returns jsonb
language sql immutable set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('roblox',m->>'roblox','role',m->>'role') order by ord),'[]')
  from jsonb_array_elements(members) with ordinality t(m,ord);
$$;
revoke all on function cfp_private.public_lineup(jsonb) from public,anon,authenticated;

create function cfp_private.match_detail_lineups(e uuid, mid uuid, private_fields boolean)
returns jsonb language plpgsql stable set search_path='' as $$
declare
  g record;
  frozen cfp_private.match_lineups;
  h jsonb;
  a jsonb;
  fixed boolean;
  running boolean;
  current_roster jsonb;
  requirements_pending boolean=false;
  may_edit boolean;
begin
  select * into g from cfp_private.match_lineup_games(e) m where m.id=mid;
  if not found then return null; end if;
  running=cfp_private.control_running(e,mid);
  fixed=g.kind not in ('pending','postponed','replay','blocked') or running;
  if fixed then
    select * into frozen from cfp_private.match_lineups
    where event_id=e and match_id=mid and home=g.home and away=g.away order by captured_at desc limit 1;
  end if;
  -- Active lineups are protected from edits. The owner can see the current
  -- contacts during play without storing private contact data in snapshots.
  h=case when private_fields and running then cfp_private.match_lineup_members(e,g.home,true)
    else coalesce(frozen.home_members,cfp_private.match_lineup_members(e,g.home,private_fields and not fixed)) end;
  a=case when private_fields and running then cfp_private.match_lineup_members(e,g.away,true)
    else coalesce(frozen.away_members,cfp_private.match_lineup_members(e,g.away,private_fields and not fixed)) end;
  if not private_fields then
    return jsonb_build_object('home',cfp_private.public_lineup(h),'away',cfp_private.public_lineup(a),
      'historic',fixed,'recorded',frozen.match_id is not null);
  end if;

  may_edit=g.active and not fixed and g.kind<>'blocked' and g.home is not null and g.away is not null;
  if may_edit then
    select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'payload',p.payload,'review_version',p.review_version,
      'roster_review_pending',p.roster_review_pending)),'[]'),coalesce(bool_or(p.roster_review_pending),false)
    into current_roster,requirements_pending
    from cfp_private.applications p where p.event_id=e and p.id in(g.home,g.away)
      and p.state='approved' and p.anonymized_at is null;
  end if;
  return jsonb_build_object('home',h,'away',a,'historic',fixed,'recorded',frozen.match_id is not null,
    'editors',coalesce(current_roster,'[]'),'review_pending',requirements_pending);
end;
$$;
revoke all on function cfp_private.match_detail_lineups(uuid,uuid,boolean) from public,anon,authenticated;

create function public.cfp_match_detail(e uuid, mid uuid, admin boolean default false)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare feed jsonb; lineups jsonb; live jsonb; matches jsonb; has_live boolean;
begin
  admin=coalesce(admin,false);
  if admin and not cfp_private.is_owner() then raise exception 'Acceso denegado'; end if;
  feed=public.cfp_match_feed(e,'competition');
  if feed is null then return null; end if;
  lineups=cfp_private.match_detail_lineups(e,mid,admin);
  if lineups is null then return null; end if;
  live=feed->'live';
  if jsonb_typeof(live)='object' then
    select coalesce(bool_or(jsonb_typeof(m->'control')='object' and m->'control'->>'finished_at' is null),false),
           coalesce(jsonb_agg(m) filter (where m->>'id'=mid::text),'[]')
      into has_live,matches from jsonb_array_elements(live->'matches') m;
    live=jsonb_set(live,'{matches}',matches);
  end if;
  return (feed-array['league','live'])||jsonb_build_object('standings',coalesce(feed->'league'->'table','[]'),
    'lineups',lineups,'live',live,'live_active',coalesce(has_live,false));
end;
$$;
revoke all on function public.cfp_match_detail(uuid,uuid,boolean) from public;
grant execute on function public.cfp_match_detail(uuid,uuid,boolean) to authenticated,anon;
