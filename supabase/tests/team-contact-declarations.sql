-- Run against an isolated test database after the contact migration.
begin;
update cfp_private.privacy_config set active=true,version='fixture-v1';
update cfp_private.ingress_config set signing_key='fixture-only-contact-key-2026-not-for-production';

do $test$
declare
  e uuid=gen_random_uuid(); sized uuid=gen_random_uuid(); owner_id uuid=gen_random_uuid();
  outsider uuid=gen_random_uuid(); n int; k uuid; issued bigint; client text;
  payload jsonb; raw text; proof text; contact_key text; res jsonb; res_retry jsonb;
  version text=cfp_private.contact_notice_version();
  secret text='fixture-only-contact-key-2026-not-for-production';
  a3 uuid; a4 uuid; a5 uuid; old_team uuid; author uuid; captain_link text; old_link text; link text;
  result jsonb; summary jsonb; approved_count int; audit_n int;
begin
  insert into auth.users(id,email,email_confirmed_at,is_anonymous)
  values (owner_id,owner_id||'@example.invalid',now(),false), (outsider,outsider||'@example.invalid',now(),false);
  update cfp_private.owner_config set email=owner_id||'@example.invalid';
  insert into public.cfp_events(id,name,starts_at,capacity,format,status,registration_status,competition_setup)
  values(e,'Fixture de contactos',now(),8,'quarters','published','open',null),
    (sized,'Fixture plantilla configurable',now(),8,'quarters','published','open',
      '{"version":1,"starters":4,"substitutes":1,"min_start":2,"roster_max":5,"duration":5,
        "interval_minutes":10,"mercy":true,"mercy_margin":4,"extra_time":true,"golden_goal":true,
        "planned":{"last_chance":null,"friendly_fire":null,"own_goals":null,"goalkeeper_damage":null,"items":null},
        "league_mode":"reduced","rivals":null,"first_match_at":null,"timezone":"America/Costa_Rica"}');

  for n in 3..6 loop
    k=gen_random_uuid(); issued=floor(extract(epoch from clock_timestamp())); client=repeat(n::text,64);
    select jsonb_build_object('name','Equipo fixture '||chr(65+n),'crest',lpad(n::text,2,'0'),'captain','0',
      'members',jsonb_agg(jsonb_build_object('roblox','rbx_team'||n||'player'||i,'tiktok','private.'||n||'.'||i) order by i))
      into payload from generate_series(1,case when n=6 then 3 else n end) i;
    raw=payload::text;
    proof=encode(extensions.hmac(convert_to((case when n=5 then sized else e end)::text||E'\n'||k::text||E'\n'||
      issued::text||E'\n'||client||E'\n0\n'||raw||E'\nfixture-v1','UTF8'),convert_to(secret,'UTF8'),'sha256'),'hex');
    contact_key=encode(extensions.hmac(convert_to(version||E'\n'||proof,'UTF8'),convert_to(secret,'UTF8'),'sha256'),'hex');
    set local role anon;
    if n=6 then
      res=public.cfp_submit_application_secure(e,k,raw,false,issued,client,'fixture-v1',proof);
      old_team=(res->'result'->>'id')::uuid;
    else
      if n=3 then
        begin
          perform public.cfp_submit_application_contact(e,k,raw,false,issued,client,'fixture-v1',proof,version,repeat('0',64));
          raise exception 'Se aceptó una firma de declaración falsa';
        exception when insufficient_privilege then null; end;
      end if;
      res=public.cfp_submit_application_contact(case when n=5 then sized else e end,k,raw,false,issued,
        client,'fixture-v1',proof,version,contact_key);
      if n=3 then a3=(res->'result'->>'id')::uuid;
      elsif n=4 then a4=(res->'result'->>'id')::uuid;
      else a5=(res->'result'->>'id')::uuid; end if;
    end if;
    if res->'result'->>'state' is distinct from 'pending' then raise exception 'Ingreso falló para %: %',n,res; end if;
    res_retry=public.cfp_submit_application_contact(case when n=5 then sized else e end,k,raw,false,issued,
      client,'fixture-v1',proof,version,contact_key);
    if res_retry is distinct from res then raise exception 'Reintento no idempotente'; end if;
    reset role;
  end loop;
  if (select count(*) from cfp_private.team_contact_declarations where event_id in (e,sized))<>3
    or (select jsonb_array_length(members) from cfp_private.team_contact_declarations where application_id=a3) is distinct from 3
    or (select jsonb_array_length(members) from cfp_private.team_contact_declarations where application_id=a4) is distinct from 4
    or (select jsonb_array_length(members) from cfp_private.team_contact_declarations where application_id=a5) is distinct from 5
    or exists(select 1 from cfp_private.team_contact_declarations where application_id=old_team)
    or exists(select 1 from cfp_private.team_contact_declarations where event_id in (e,sized)
      and (notice_version<>version or privacy_version<>'fixture-v1' or statement<>cfp_private.contact_team_statement()))
    then raise exception 'Declara la plantilla errónea, duplicada o retroactiva'; end if;
  update cfp_private.applications set state='approved',captain_confirmed=true where id in (a3,a4,a5,old_team);
  update public.cfp_events set registration_status='closed' where id in (e,sized);
  select count(*) into approved_count from cfp_private.applications where id in (a3,a4,a5,old_team) and state='approved';

  set local role anon;
  begin
    perform public.cfp_admin_contact_overview(e); raise exception 'Acceso anónimo al panel';
  exception when insufficient_privilege then null; end;
  begin
    perform public.cfp_issue_contact_links(e,old_team,'captain'); raise exception 'Emisión anónima';
  exception when insufficient_privilege then null; end;
  begin
    perform count(*) from cfp_private.team_contact_declarations; raise exception 'SELECT privado anónimo';
  exception when insufficient_privilege then null; end;
  if public.cfp_contact_invitation(repeat('9',64),version,'private.6.1') is not null then raise exception 'Invitación inventada'; end if;
  if public.cfp_public_event_rosters(e)::text ~ 'private[.]|evidence|guardian|notice_version|tiktok' then
    raise exception 'Exposición previa a la autorización';
  end if;

  set local role authenticated;
  perform set_config('request.jwt.claim.sub',outsider::text,true);
  begin
    perform public.cfp_admin_contact_overview(e); raise exception 'Acceso de usuario ajeno al panel';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  summary=public.cfp_admin_contact_overview(e);
  if jsonb_array_length(summary)<>3 or summary::text !~ 'fixture-v1' then raise exception 'Panel sin declaración real'; end if;
  if public.cfp_issue_contact_links(e,old_team,'adult')<>'[]'::jsonb then raise exception 'Vínculos antiguos anticipados'; end if;
  captain_link=public.cfp_issue_contact_links(e,old_team,'captain')->0->>'token';
  set local role anon;
  if public.cfp_contact_invitation(captain_link)->>'purpose' is distinct from 'captain' then raise exception 'Falta enlace del capitán'; end if;
  if public.cfp_contact_invitation(captain_link,version,'private.6.2')->>'mismatch' is distinct from 'true' then raise exception 'Cuenta errónea aceptada'; end if;
  if public.cfp_contact_invitation(captain_link,version,'@private.6.1')->>'done' is distinct from 'true' then raise exception 'No confirmó el capitán'; end if;
  if public.cfp_public_event_rosters(e)::text ~ 'private[.]' then raise exception 'Declaración del capitán publicó contactos'; end if;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  result=public.cfp_issue_contact_links(e,a4,'adult',array[1]);
  if jsonb_array_length(result)<>2 or result::text ~ 'private[.]4[.]2|private[.]4[.]4' then raise exception 'Se invitó al caso de menor o al suplente'; end if;
  old_link=result->0->>'token';
  result=public.cfp_issue_contact_links(e,a4,'adult');
  if result::text ~ 'private[.]4[.]2' then raise exception 'La revisión pendiente desapareció al volver a invitar'; end if;
  link=result->0->>'token';
  if link is null or link=old_link then raise exception 'No se rotó la invitación'; end if;
  begin
    perform public.cfp_authorize_team_contact(e,a4,1,'rbx_team4player2','private.4.2',current_date,'evidence-1','guardian',null);
    raise exception 'Se aceptó menor sin respaldo';
  exception when raise_exception then if sqlerrm='Se aceptó menor sin respaldo' then raise; end if; end;
  set local role anon;
  if public.cfp_contact_invitation(old_link) is not null then raise exception 'Se aceptó invitación reemplazada'; end if;
  if public.cfp_contact_invitation(link)::text ~ 'private[.]|token' then raise exception 'La invitación expuso handles'; end if;
  if public.cfp_contact_invitation(link,'aviso-obsoleto','private.4.1') is not null then raise exception 'Se aceptó aviso obsoleto'; end if;
  if public.cfp_contact_invitation(link,version,'private.4.1')->>'done' is distinct from 'true'
    or public.cfp_contact_invitation(link,version,'private.4.1')->>'done' is distinct from 'true' then raise exception 'La confirmación no es idempotente'; end if;
  if public.cfp_contact_invitation(result->1->>'token',version,'private.4.3')->>'done' is distinct from 'true' then raise exception 'El titular no confirmó'; end if;
  if public.cfp_public_event_rosters(e)::text ~ 'private[.]4[.][24]' or public.cfp_public_event_rosters(e)::text !~ 'private[.]4[.]1' then
    raise exception 'La proyección expuso un perfil sin apoyo o no publicó el autorizado';
  end if;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  summary=public.cfp_admin_contact_overview(e);
  select (p->>'authorization')::uuid into author
    from jsonb_array_elements(summary) t cross join lateral jsonb_array_elements(t->'people') p where p->>'handle'='private.4.1';
  if not public.cfp_revoke_team_contact(e,a4,author) then raise exception 'No retiró'; end if;
  if public.cfp_public_event_rosters(e)::text ~ 'private[.]4[.]1' or public.cfp_public_event_rosters(e)::text !~ 'private[.]4[.]3' then
    raise exception 'La retirada no fue individual e inmediata';
  end if;
  if public.cfp_issue_contact_links(e,a4,'adult',array[1])::text ~ 'private[.]4[.]1' then raise exception 'Reapareció invitación retirada'; end if;
  perform public.cfp_authorize_team_contact(e,a4,1,'rbx_team4player2','private.4.2',(now() at time zone 'America/Costa_Rica')::date,
    'evidence-verified-account','guardian','evidence-legal-guardian');
  if public.cfp_public_event_rosters(e)::text !~ 'private[.]4[.]2' then raise exception 'No publicó el caso respaldado'; end if;
  if public.cfp_issue_contact_links(e,a3,'adult',array[0])::text ~ 'private[.]3[.]1'
     or public.cfp_clear_contact_hold(e,a3,0,'private.3.2')
     or not public.cfp_clear_contact_hold(e,a3,0,'@private.3.1')
     or public.cfp_issue_contact_links(e,a3,'adult')::text !~ 'private[.]3[.]1'
     or public.cfp_public_event_rosters(e)::text ~ 'private[.]3[.]1'
     then raise exception 'La revisión no respetó la identidad o publicó al levantarse'; end if;
  reset role;

  update cfp_private.applications a set payload=jsonb_set(a.payload,'{captain}','"1"') where id=a4;
  update cfp_private.applications a set payload=jsonb_set(a.payload,'{members,1,tiktok}','"new.account"') where id=a3;
  update cfp_private.applications a set payload=jsonb_set(a.payload,'{members}',(a.payload->'members')||'[{"roblox":"new_sub","tiktok":"new.sub"}]') where id=a5;
  if exists(select 1 from cfp_private.team_contact_declarations where application_id in (a3,a4,a5) and invalidated_at is null)
    or public.cfp_public_event_rosters(e)::text ~ 'private[.]4[.]' then raise exception 'El cambio de identidad reutilizó permisos antiguos'; end if;
  if public.cfp_contact_invitation(link) is not null then raise exception 'El enlace siguió válido tras cambio de capitán'; end if;
  select count(*) into audit_n from cfp_private.team_contact_authorizations where application_id=a4;
  if audit_n<>3 or (select count(*) from cfp_private.applications where id in (a3,a4,a5,old_team) and state='approved')<>approved_count then
    raise exception 'Se alteró la auditoría o el estado deportivo';
  end if;
end
$test$;

select 'PASS: declaración opcional, enlace histórico, acreditación individual, excepciones, revocación y proyección pública' as result;
rollback;
