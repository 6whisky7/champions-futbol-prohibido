create table cfp_private.team_contact_authorizations (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references cfp_private.applications(id) on delete cascade,
  member_index integer not null check (member_index >= 0),
  identity_digest bytea not null,
  confirmed_on date not null,
  evidence_ref text not null check (evidence_ref ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{7,99}$'),
  guardian_ref text check (guardian_ref ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{7,99}$'),
  recorded_at timestamptz not null default clock_timestamp(),
  recorded_by uuid not null,
  revoked_at timestamptz,
  revoked_by uuid
);
alter table cfp_private.team_contact_authorizations enable row level security;
revoke all on cfp_private.team_contact_authorizations from public, anon, authenticated;
create unique index team_contact_authorizations_current
  on cfp_private.team_contact_authorizations(application_id, member_index) where revoked_at is null;

-- Bind the decision to the exact roster slot and accounts without storing extra copies of the handles.
create function cfp_private.team_contact_identity(member jsonb) returns bytea
language sql immutable set search_path='' as $$
  select extensions.digest(jsonb_build_array(member->>'roblox', member->>'tiktok')::text, 'sha256');
$$;

create function cfp_private.team_contact_candidates(e uuid)
returns table(application_id uuid, team text, member_index int, roblox text, handle text, captain boolean, identity_digest bytea)
language sql stable set search_path='' as $$
  select a.id, a.payload->>'name', (roster.j-1)::int, roster.member->>'roblox',
    regexp_replace(btrim(roster.member->>'tiktok'), '^@', ''),
    coalesce(a.payload->>'captain'= (roster.j-1)::text, false),
    cfp_private.team_contact_identity(roster.member)
  from cfp_private.applications a
  join public.cfp_events ev on ev.id=a.event_id
  cross join lateral jsonb_array_elements(a.payload->'members') with ordinality roster(member,j)
  where a.event_id=e and a.state='approved' and a.anonymized_at is null
    and roster.j <= coalesce((ev.competition_setup->>'starters')::int,3)
    and coalesce(btrim(roster.member->>'roblox'),'') <> ''
    and regexp_replace(btrim(roster.member->>'tiktok'), '^@', '') ~ '^[A-Za-z0-9_.]{1,24}$'
    and right(btrim(roster.member->>'tiktok'),1) <> '.';
$$;

-- Keep this record within the existing application privacy lifecycle.
create function cfp_private.retire_changed_team_contacts() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.anonymized_at is not null then
    delete from cfp_private.team_contact_authorizations p where p.application_id=new.id;
    return new;
  end if;
  update cfp_private.team_contact_authorizations p
     set revoked_at=clock_timestamp(), revoked_by=auth.uid()
   where p.application_id=new.id and p.revoked_at is null
     and (new.state <> 'approved' or p.identity_digest is distinct from
       cfp_private.team_contact_identity(new.payload->'members'->p.member_index));
  return new;
end;
$$;
create trigger retire_changed_team_contacts after update of payload,state,anonymized_at on cfp_private.applications
  for each row when (old.payload is distinct from new.payload or old.state is distinct from new.state
    or old.anonymized_at is distinct from new.anonymized_at)
  execute function cfp_private.retire_changed_team_contacts();

-- Public Teams uses the existing public projection; only an eligible, explicitly authorized handle is added.
create function public.cfp_public_event_rosters(e uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  with teams as (
    select t.team,t.j from jsonb_array_elements(public.cfp_public_teams(e)) with ordinality t(team,j)
  ), contacts as (
    select c.application_id,c.member_index,c.handle
    from cfp_private.team_contact_candidates(e) c
    join cfp_private.team_contact_authorizations p using(application_id,member_index,identity_digest)
    where p.revoked_at is null
  )
  select coalesce(jsonb_agg(t.team || jsonb_build_object('members',(
    select coalesce(jsonb_agg(m.member || case when c.handle is null then '{}'::jsonb
      else jsonb_build_object('contact',c.handle) end order by m.j),'[]')
    from jsonb_array_elements(coalesce(nullif(t.team->'members','null'),'[]')) with ordinality m(member,j)
    left join contacts c on c.application_id=(t.team->>'id')::uuid and c.member_index=m.j-1
  )) order by t.j),'[]')
  from teams t;
$$;

create function public.cfp_admin_team_contacts(e uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not cfp_private.is_owner() then raise exception 'Acceso denegado' using errcode='42501'; end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('application',c.application_id,'team',c.team,'member',c.member_index,
      'name',c.roblox,'handle',c.handle,'captain',c.captain,'authorization',p.id,'confirmedOn',p.confirmed_on,
      'reference',p.evidence_ref,'guardianReference',p.guardian_ref)
      order by c.team,c.application_id,c.member_index),'[]')
    from cfp_private.team_contact_candidates(e) c
    left join cfp_private.team_contact_authorizations p on p.application_id=c.application_id
      and p.member_index=c.member_index and p.identity_digest=c.identity_digest and p.revoked_at is null
  );
end;
$$;

create function public.cfp_authorize_team_contact(
  e uuid, aid uuid, slot int, expected_roblox text, confirmed_account text, confirmed_on date,
  evidence text, representation text, guardian text
) returns uuid
language plpgsql security definer set search_path='' as $$
declare person record; existing uuid; result uuid;
begin
  if not cfp_private.is_owner() then raise exception 'Acceso denegado' using errcode='42501'; end if;
  if confirmed_on is null or confirmed_on > (current_timestamp at time zone 'America/Costa_Rica')::date
     or coalesce(evidence,'') !~ '^[A-Za-z0-9][A-Za-z0-9._/-]{7,99}$'
     or coalesce(representation,'') not in ('adult','guardian')
     or (representation='guardian' and (coalesce(guardian,'') !~ '^[A-Za-z0-9][A-Za-z0-9._/-]{7,99}$' or guardian=evidence))
     or (representation='adult' and nullif(guardian,'') is not null) then
    raise exception 'Indica fecha válida, referencia verificable y representación según corresponda.';
  end if;
  -- Serialize authorization, withdrawal and roster edits using the same parent row.
  perform 1 from cfp_private.applications a where a.event_id=e and a.id=aid for update;
  select * into person from cfp_private.team_contact_candidates(e) c where c.application_id=aid and c.member_index=slot;
  if not found or person.roblox is distinct from expected_roblox
     or lower(person.handle) is distinct from lower(regexp_replace(btrim(confirmed_account),'^@','')) then
    raise exception 'La cuenta confirmada no coincide con este titular. Revisa la plantilla y la evidencia.';
  end if;
  select p.id into existing from cfp_private.team_contact_authorizations p where p.application_id=aid and p.member_index=slot
    and p.revoked_at is null and p.identity_digest=person.identity_digest;
  if existing is not null then return existing; end if;
  insert into cfp_private.team_contact_authorizations
    (application_id,member_index,identity_digest,confirmed_on,evidence_ref,guardian_ref,recorded_by)
    values (aid,slot,person.identity_digest,confirmed_on,evidence,nullif(guardian,''),auth.uid()) returning id into result;
  return result;
end;
$$;

create function public.cfp_revoke_team_contact(e uuid, aid uuid, auth_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  if not cfp_private.is_owner() then raise exception 'Acceso denegado' using errcode='42501'; end if;
  perform 1 from cfp_private.applications a where a.event_id=e and a.id=aid for update;
  if not found then return false; end if;
  update cfp_private.team_contact_authorizations p set revoked_at=clock_timestamp(), revoked_by=auth.uid()
    where p.id=auth_id and p.application_id=aid and p.revoked_at is null;
  return found;
end;
$$;

revoke all on function cfp_private.team_contact_identity(jsonb),cfp_private.team_contact_candidates(uuid),
 cfp_private.retire_changed_team_contacts() from public, anon, authenticated;
revoke all on function public.cfp_public_event_rosters(uuid),public.cfp_admin_team_contacts(uuid),
 public.cfp_authorize_team_contact(uuid,uuid,int,text,text,date,text,text,text),
 public.cfp_revoke_team_contact(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.cfp_public_event_rosters(uuid) to anon, authenticated;
grant execute on function public.cfp_admin_team_contacts(uuid),
 public.cfp_authorize_team_contact(uuid,uuid,int,text,text,date,text,text,text),
 public.cfp_revoke_team_contact(uuid,uuid,uuid) to authenticated;
