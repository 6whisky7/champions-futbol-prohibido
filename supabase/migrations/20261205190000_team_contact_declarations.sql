create table cfp_private.team_contact_declarations (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references cfp_private.applications(id) on delete cascade,
  event_id uuid not null references public.cfp_events(id) on delete cascade,
  origin text not null check (origin in ('registration','captain')),
  privacy_version text not null,
  notice_version text not null,
  statement text not null,
  captain_slot text not null,
  members jsonb not null,
  accepted_at timestamptz not null default clock_timestamp(),
  invalidated_at timestamptz
);
create unique index team_contact_declaration_current
  on cfp_private.team_contact_declarations(application_id) where invalidated_at is null;

create table cfp_private.team_contact_invitations (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references cfp_private.applications(id) on delete cascade,
  declaration_id uuid references cfp_private.team_contact_declarations(id) on delete cascade,
  purpose text not null check (purpose in ('captain','adult')),
  member_index int,
  identity_digest bytea,
  roster jsonb not null,
  captain_slot text not null,
  token_digest bytea not null unique,
  issued_by uuid not null,
  issued_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  acted_at timestamptz,
  adult_statement text,
  cancelled_at timestamptz,
  check ((purpose='adult') = (member_index is not null and identity_digest is not null and declaration_id is not null))
);
create index team_contact_invite_application on cfp_private.team_contact_invitations(application_id);

create table cfp_private.team_contact_holds (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references cfp_private.applications(id) on delete cascade,
  identity_digest bytea not null,
  recorded_at timestamptz not null default clock_timestamp(),
  recorded_by uuid not null,
  cleared_at timestamptz,
  cleared_by uuid
);
create unique index team_contact_active_hold on cfp_private.team_contact_holds(application_id,identity_digest) where cleared_at is null;

alter table cfp_private.team_contact_declarations enable row level security;
alter table cfp_private.team_contact_invitations enable row level security;
alter table cfp_private.team_contact_holds enable row level security;
revoke all on cfp_private.team_contact_declarations, cfp_private.team_contact_invitations,
  cfp_private.team_contact_holds from public,anon,authenticated;

alter table cfp_private.team_contact_authorizations
  add column declaration_id uuid references cfp_private.team_contact_declarations(id) on delete cascade;

create function cfp_private.contact_notice_version() returns text
language sql immutable set search_path='' as $$ select 'contactos-2026-12-05-v2'::text $$;

create function cfp_private.contact_team_statement() returns text
language sql immutable set search_path='' as $$
  select 'Confirmo que he informado a todos los integrantes de mi equipo y que cuento con su autorización para que sus usuarios de TikTok puedan mostrarse públicamente en Champions Fútbol Prohibido, con el fin de facilitar el contacto y la organización de los partidos.'::text
$$;

create function cfp_private.contact_adult_statement() returns text
language sql immutable set search_path='' as $$
  select 'Soy mayor de edad, controlo la cuenta de TikTok indicada y autorizo que CFP publique un enlace a mi perfil en Equipos durante esta edición para facilitar el contacto y la organización de partidos.'::text
$$;

create function cfp_private.contact_roster(p jsonb) returns jsonb
language sql immutable set search_path='' as $$
  select coalesce(jsonb_agg(encode(cfp_private.team_contact_identity(m.member),'hex') order by m.j),'[]'::jsonb)
  from jsonb_array_elements(case when jsonb_typeof(p->'members')='array' then p->'members' else '[]'::jsonb end)
    with ordinality m(member,j)
$$;

create function cfp_private.active_contact_declaration(a cfp_private.applications) returns uuid
language sql stable set search_path='' as $$
  select d.id from cfp_private.team_contact_declarations d where d.application_id=a.id
    and d.invalidated_at is null and d.notice_version=cfp_private.contact_notice_version()
    and d.captain_slot=a.payload->>'captain' and d.members=cfp_private.contact_roster(a.payload)
$$;

create function cfp_private.record_contact_team(a cfp_private.applications, source text, policy text) returns void
language sql set search_path='' as $$
  insert into cfp_private.team_contact_declarations
    (application_id,event_id,origin,privacy_version,notice_version,statement,captain_slot,members)
  values (a.id,a.event_id,source,policy,cfp_private.contact_notice_version(),cfp_private.contact_team_statement(),
    a.payload->>'captain',cfp_private.contact_roster(a.payload))
  on conflict (application_id) where invalidated_at is null do nothing
$$;

create function cfp_private.collect_registration_contact_declaration() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if current_setting('cfp.contact_declaration',true)=cfp_private.contact_notice_version() then
    perform cfp_private.record_contact_team(new,'registration',new.accepted_privacy_version);
  end if;
  return new;
end;
$$;

-- This hook runs on the first accepted privacy update inside the existing signed submission.
create trigger cfp_contact_declaration_on_registration
  after update of accepted_privacy_version on cfp_private.applications
  for each row when (old.accepted_privacy_version is null and new.accepted_privacy_version is not null)
  execute function cfp_private.collect_registration_contact_declaration();

create function public.cfp_submit_application_contact(
  e uuid,k uuid,raw_payload text,waiting boolean,issued bigint,client_digest text,
  policy_version text,proof text,contact_version text,contact_proof text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare secret text; message text; expected text; response jsonb;
begin
  if contact_version is distinct from cfp_private.contact_notice_version() or
     coalesce(contact_proof,'') !~ '^[a-f0-9]{64}$' or coalesce(proof,'') !~ '^[a-f0-9]{64}$' then
    return jsonb_build_object('error','La autorización de contacto cambió. Revisa el aviso antes de enviar.');
  end if;
  select signing_key into secret from cfp_private.ingress_config where singleton;
  message=contact_version||E'\n'||proof;
  expected=encode(extensions.hmac(convert_to(message,'UTF8'),convert_to(secret,'UTF8'),'sha256'),'hex');
  if expected is null or extensions.digest(contact_proof,'sha256')<>extensions.digest(expected,'sha256') then
    raise exception 'Envío no autorizado.' using errcode='42501';
  end if;
  perform set_config('cfp.contact_declaration',contact_version,true);
  response=public.cfp_submit_application_secure(e,k,raw_payload,waiting,issued,client_digest,policy_version,proof);
  perform set_config('cfp.contact_declaration','',true);
  return response;
end;
$$;

create or replace function cfp_private.retire_changed_team_contacts() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.anonymized_at is not null then
    delete from cfp_private.team_contact_authorizations p where p.application_id=new.id;
    delete from cfp_private.team_contact_invitations i where i.application_id=new.id;
    delete from cfp_private.team_contact_declarations d where d.application_id=new.id;
    delete from cfp_private.team_contact_holds h where h.application_id=new.id;
    return new;
  end if;
  if new.payload->>'captain' is distinct from old.payload->>'captain'
     or cfp_private.contact_roster(new.payload) is distinct from cfp_private.contact_roster(old.payload)
     or (old.state in ('pending','waiting','approved') and new.state in ('rejected','expired'))
     or (old.state='approved' and new.state<>'approved') then
    update cfp_private.team_contact_declarations d set invalidated_at=clock_timestamp()
      where d.application_id=new.id and d.invalidated_at is null;
    update cfp_private.team_contact_invitations i set cancelled_at=clock_timestamp()
      where i.application_id=new.id and i.acted_at is null and i.cancelled_at is null;
  end if;
  update cfp_private.team_contact_authorizations p
     set revoked_at=clock_timestamp(), revoked_by=auth.uid()
   where p.application_id=new.id and p.revoked_at is null
     and (new.state <> 'approved' or p.identity_digest is distinct from
       cfp_private.team_contact_identity(new.payload->'members'->p.member_index)
       or (p.declaration_id is not null and p.declaration_id is distinct from cfp_private.active_contact_declaration(new)));
  return new;
end;
$$;

-- An explicit withdrawal follows the identity across slots. Automatic expiry is not a withdrawal.
alter table cfp_private.team_contact_authorizations add column withdrawn boolean not null default false;
create index team_contact_withdrawn_identity on cfp_private.team_contact_authorizations(application_id,identity_digest) where withdrawn;

create or replace function public.cfp_revoke_team_contact(e uuid, aid uuid, auth_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare target_digest bytea;
begin
  if not cfp_private.is_owner() then raise exception 'Acceso denegado' using errcode='42501'; end if;
  perform 1 from cfp_private.applications a where a.event_id=e and a.id=aid for update;
  if not found then return false; end if;
  update cfp_private.team_contact_authorizations p
    set revoked_at=clock_timestamp(), revoked_by=auth.uid(), withdrawn=true
    where p.id=auth_id and p.application_id=aid and p.revoked_at is null
    returning p.identity_digest into target_digest;
  if not found then return false; end if;
  update cfp_private.team_contact_invitations i set cancelled_at=clock_timestamp()
    where i.application_id=aid and i.identity_digest=target_digest and i.acted_at is null and i.cancelled_at is null;
  return true;
end;
$$;

create function cfp_private.contact_withdrawn(aid uuid, identity bytea) returns boolean
language sql stable set search_path='' as $$
  select exists(select 1 from cfp_private.team_contact_authorizations p
    where p.application_id=aid and p.identity_digest=identity and (p.withdrawn or (p.declaration_id is null and p.revoked_at is not null)))
$$;

create function cfp_private.contact_on_hold(aid uuid, identity bytea) returns boolean
language sql stable set search_path='' as $$
  select exists(select 1 from cfp_private.team_contact_holds h
    where h.application_id=aid and h.identity_digest=identity and h.cleared_at is null)
$$;

create function public.cfp_clear_contact_hold(e uuid, aid uuid, slot int, expected_handle text) returns boolean
language plpgsql security definer set search_path='' as $$
declare candidate record;
begin
  if not cfp_private.is_owner() then raise exception 'Acceso denegado' using errcode='42501'; end if;
  perform 1 from cfp_private.applications a where a.event_id=e and a.id=aid for update;
  select * into candidate from cfp_private.team_contact_candidates(e) c where c.application_id=aid and c.member_index=slot;
  if not found or lower(regexp_replace(btrim(expected_handle),'^@','')) is distinct from lower(candidate.handle) then return false; end if;
  update cfp_private.team_contact_holds h set cleared_at=clock_timestamp(),cleared_by=auth.uid()
    where h.application_id=aid and h.identity_digest=candidate.identity_digest and h.cleared_at is null;
  return found;
end;
$$;

create function public.cfp_admin_contact_overview(e uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not cfp_private.is_owner() then raise exception 'Acceso denegado' using errcode='42501'; end if;
  return (
    with candidates as materialized (select * from cfp_private.team_contact_candidates(e))
    select coalesce(jsonb_agg(jsonb_build_object('application',a.id,'team',a.payload->>'name',
      'captainConfirmed',a.captain_confirmed,'captainHandle',captain.handle,
      'declaration',case when d.id is not null then jsonb_build_object(
        'at',d.accepted_at,'origin',d.origin,'version',d.notice_version,'privacyVersion',d.privacy_version,'statement',d.statement,
        'members',jsonb_array_length(d.members),'current',d.invalidated_at is null) end,
      'captainInvitation',exists (select 1 from cfp_private.team_contact_invitations i where i.application_id=a.id
        and i.purpose='captain' and i.acted_at is null and i.cancelled_at is null and i.expires_at>now()),
      'people', coalesce((select jsonb_agg(jsonb_build_object(
        'slot',c.member_index,'name',c.roblox,'handle',c.handle,'captain',c.captain,
        'authorization',p.id,'on',p.confirmed_on,'reference',p.evidence_ref,'guardian',p.guardian_ref,
        'withdrawn',cfp_private.contact_withdrawn(a.id,c.identity_digest),
        'review',cfp_private.contact_on_hold(a.id,c.identity_digest),
        'invited',exists (select 1 from cfp_private.team_contact_invitations i where i.application_id=a.id
          and i.purpose='adult' and i.member_index=c.member_index
          and i.acted_at is null and i.cancelled_at is null and i.expires_at>now())
      ) order by c.member_index)
      from candidates c left join cfp_private.team_contact_authorizations p on p.application_id=a.id
       and p.member_index=c.member_index and p.identity_digest=c.identity_digest and p.revoked_at is null
      where c.application_id=a.id),'[]'::jsonb)
    ) order by a.payload->>'name',a.id),'[]'::jsonb)
    from cfp_private.applications a
    left join candidates captain on captain.application_id=a.id and captain.captain
    left join lateral (select record.* from cfp_private.team_contact_declarations record
      where record.application_id=a.id order by record.accepted_at desc,record.id desc limit 1) d on true
    where a.event_id=e and a.state='approved' and a.anonymized_at is null
  );
end;
$$;

create function public.cfp_issue_contact_links(e uuid, aid uuid, purpose text, exclude_slots int[] default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare a cfp_private.applications; person record; links jsonb='[]'; raw text; declaration uuid;
begin
  if not cfp_private.is_owner() then raise exception 'Acceso denegado' using errcode='42501'; end if;
  if coalesce(purpose,'') not in ('captain','adult') then return links; end if;
  select i.* into a from cfp_private.applications i join public.cfp_events v on v.id=i.event_id
    where i.id=aid and i.event_id=e and i.state='approved' and i.anonymized_at is null
      and i.captain_confirmed and not v.is_test and v.public_visibility<>'private'
      and v.management_bucket<>'trash' and v.status in ('published','finished') for update of i;
  if not found then return links; end if;
  declaration=cfp_private.active_contact_declaration(a);
  if (purpose='captain' and declaration is not null) or (purpose='adult' and declaration is null) then return links; end if;
  if purpose='adult' then
    insert into cfp_private.team_contact_holds (application_id,identity_digest,recorded_by)
      select aid,c.identity_digest,auth.uid() from cfp_private.team_contact_candidates(e) c
        where c.application_id=aid and c.member_index=any(exclude_slots)
      on conflict (application_id,identity_digest) where cleared_at is null do nothing;
    update cfp_private.team_contact_authorizations p set revoked_at=clock_timestamp(),revoked_by=auth.uid()
      where p.application_id=aid and p.revoked_at is null and p.guardian_ref is null
        and cfp_private.contact_on_hold(aid,p.identity_digest);
    update cfp_private.team_contact_invitations i set cancelled_at=clock_timestamp()
      where i.application_id=aid and i.purpose='adult' and cfp_private.contact_on_hold(aid,i.identity_digest)
        and i.cancelled_at is null and i.acted_at is null;
  end if;

  for person in select c.* from cfp_private.team_contact_candidates(e) c
    where c.application_id=aid and (purpose='captain' and c.captain or purpose='adult'
      and not cfp_private.contact_on_hold(aid,c.identity_digest)
      and not cfp_private.contact_withdrawn(aid,c.identity_digest)
      and not exists(select 1 from cfp_private.team_contact_authorizations p
        where p.application_id=aid and p.member_index=c.member_index and p.revoked_at is null))
    order by c.member_index
  loop
    update cfp_private.team_contact_invitations i set cancelled_at=clock_timestamp()
      where i.application_id=aid and i.purpose=cfp_issue_contact_links.purpose
        and (cfp_issue_contact_links.purpose='captain' or i.member_index=person.member_index)
        and i.cancelled_at is null and i.acted_at is null;
    raw=encode(extensions.gen_random_bytes(32),'hex');
    insert into cfp_private.team_contact_invitations
      (application_id,declaration_id,purpose,member_index,identity_digest,roster,captain_slot,token_digest,issued_by,expires_at)
    values(aid,declaration,purpose,case when purpose='adult' then person.member_index end,
      case when purpose='adult' then person.identity_digest end,cfp_private.contact_roster(a.payload),
      a.payload->>'captain',extensions.digest(raw,'sha256'),auth.uid(),clock_timestamp()+interval '7 days');
    links=links || jsonb_build_array(jsonb_build_object('name',person.roblox,'handle',person.handle,'token',raw));
  end loop;
  return links;
end;
$$;

create function public.cfp_contact_invitation(code text, confirmation text default null, account text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare invitation cfp_private.team_contact_invitations; a cfp_private.applications; ev public.cfp_events;
  person record; declaration uuid; policy text;
begin
  if coalesce(code,'') !~ '^[a-f0-9]{64}$' then return null; end if;
  select * into invitation from cfp_private.team_contact_invitations where token_digest=extensions.digest(code,'sha256');
  if not found or invitation.cancelled_at is not null or invitation.expires_at<=clock_timestamp() then return null; end if;
  select * into a from cfp_private.applications where id=invitation.application_id for update;
  select * into invitation from cfp_private.team_contact_invitations where id=invitation.id;
  select * into ev from public.cfp_events where id=a.event_id;
  if a.state is distinct from 'approved' or a.anonymized_at is not null or not a.captain_confirmed
     or ev.is_test or ev.public_visibility='private' or ev.management_bucket='trash'
     or ev.status not in ('published','finished') or invitation.id is null
     or invitation.cancelled_at is not null or invitation.expires_at<=clock_timestamp()
     or a.payload->>'captain' is distinct from invitation.captain_slot
     or cfp_private.contact_roster(a.payload) is distinct from invitation.roster then return null; end if;
  if invitation.acted_at is not null then return '{"done":true}'::jsonb; end if;

  declaration=cfp_private.active_contact_declaration(a);
  select * into person from cfp_private.team_contact_candidates(a.event_id) c where c.application_id=a.id
    and (invitation.purpose='captain' and c.captain or invitation.purpose='adult' and c.member_index=invitation.member_index);
  if not found or (invitation.purpose='captain' and declaration is not null)
    or (invitation.purpose='adult' and (declaration is distinct from invitation.declaration_id
      or person.identity_digest is distinct from invitation.identity_digest
      or cfp_private.contact_withdrawn(a.id,person.identity_digest)
      or cfp_private.contact_on_hold(a.id,person.identity_digest))) then return null; end if;

  if confirmation is null then
    return jsonb_build_object('purpose',invitation.purpose,'team',a.payload->>'name','event',ev.name,'name',person.roblox,
      'version',cfp_private.contact_notice_version(),'statement',case when invitation.purpose='captain'
        then cfp_private.contact_team_statement() else cfp_private.contact_adult_statement() end);
  end if;
  if confirmation<>cfp_private.contact_notice_version() then return null; end if;
  if lower(regexp_replace(btrim(coalesce(account,'')),'^@',''))<>lower(person.handle) then return '{"mismatch":true}'::jsonb; end if;

  if invitation.purpose='captain' then
    select version into policy from cfp_private.privacy_config where singleton and active;
    if policy is null then return null; end if;
    perform cfp_private.record_contact_team(a,'captain',policy);
  else
    insert into cfp_private.team_contact_authorizations
      (application_id,member_index,identity_digest,confirmed_on,evidence_ref,recorded_by,declaration_id)
    values(a.id,invitation.member_index,person.identity_digest,(clock_timestamp() at time zone 'America/Costa_Rica')::date,
      'digital/'||invitation.id::text,invitation.issued_by,declaration)
    on conflict (application_id,member_index) where revoked_at is null do nothing;
  end if;
  update cfp_private.team_contact_invitations
    set acted_at=clock_timestamp(), adult_statement=case when invitation.purpose='adult' then cfp_private.contact_adult_statement() end
    where id=invitation.id;
  return '{"done":true}'::jsonb;
end;
$$;

alter function public.cfp_authorize_team_contact(uuid,uuid,int,text,text,date,text,text,text) set schema cfp_private;
revoke all on function cfp_private.cfp_authorize_team_contact(uuid,uuid,int,text,text,date,text,text,text) from public,anon,authenticated;

create function public.cfp_authorize_team_contact(
  e uuid, aid uuid, slot int, expected_roblox text, confirmed_account text, confirmed_on date,
  evidence text, representation text, guardian text
) returns uuid language plpgsql security definer set search_path='' as $$
declare a cfp_private.applications; declaration uuid; person_digest bytea; result uuid;
begin
  if not cfp_private.is_owner() then raise exception 'Acceso denegado' using errcode='42501'; end if;
  if representation is distinct from 'guardian' then raise exception 'Esta revisión requiere un representante legal.'; end if;
  select * into a from cfp_private.applications where event_id=e and id=aid and captain_confirmed for update;
  if not found then return null; end if;
  declaration=cfp_private.active_contact_declaration(a);
  select c.identity_digest into person_digest from cfp_private.team_contact_candidates(e) c
    where c.application_id=aid and c.member_index=slot;
  if declaration is null or person_digest is null or cfp_private.contact_withdrawn(aid,person_digest) then return null; end if;
  result=cfp_private.cfp_authorize_team_contact(e,aid,slot,expected_roblox,confirmed_account,confirmed_on,evidence,representation,guardian);
  update cfp_private.team_contact_authorizations set declaration_id=declaration where id=result and declaration_id is null;
  update cfp_private.team_contact_invitations i set cancelled_at=clock_timestamp()
    where i.application_id=aid and i.identity_digest=person_digest and i.acted_at is null and i.cancelled_at is null;
  return result;
end;
$$;

revoke all on function cfp_private.contact_notice_version(),cfp_private.contact_team_statement(),
  cfp_private.contact_adult_statement(),cfp_private.contact_roster(jsonb),cfp_private.active_contact_declaration(cfp_private.applications),
  cfp_private.record_contact_team(cfp_private.applications,text,text),cfp_private.collect_registration_contact_declaration(),
  cfp_private.contact_withdrawn(uuid,bytea),cfp_private.contact_on_hold(uuid,bytea) from public,anon,authenticated;
revoke all on function public.cfp_submit_application_contact(uuid,uuid,text,boolean,bigint,text,text,text,text,text),
  public.cfp_contact_invitation(text,text,text),public.cfp_admin_contact_overview(uuid),public.cfp_issue_contact_links(uuid,uuid,text,int[]),
  public.cfp_clear_contact_hold(uuid,uuid,int,text),
  public.cfp_authorize_team_contact(uuid,uuid,int,text,text,date,text,text,text) from public,anon,authenticated;
grant execute on function public.cfp_submit_application_contact(uuid,uuid,text,boolean,bigint,text,text,text,text,text),
  public.cfp_contact_invitation(text,text,text) to anon,authenticated;
grant execute on function public.cfp_admin_contact_overview(uuid),public.cfp_issue_contact_links(uuid,uuid,text,int[]),
  public.cfp_clear_contact_hold(uuid,uuid,int,text),
  public.cfp_authorize_team_contact(uuid,uuid,int,text,text,date,text,text,text) to authenticated;
