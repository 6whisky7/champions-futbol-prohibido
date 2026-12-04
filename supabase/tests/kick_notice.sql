begin;
set local role anon;
do $$
begin
  if public.cfp_kick_notice() is not null then raise exception 'El aviso debe comenzar apagado'; end if;
  begin
    perform public.cfp_set_kick_notice(true);
    raise exception 'Anon pudo activar el aviso';
  exception when insufficient_privilege then null;
  end;
end;
$$;

reset role;
insert into auth.users(id,email,email_confirmed_at,is_anonymous)
values('a1a11111-1111-4111-8111-111111111111','kick-test@example.invalid',now(),false);
update cfp_private.owner_config set email='kick-test@example.invalid' where singleton;
set local role authenticated;
select set_config('request.jwt.claim.sub','a1a11111-1111-4111-8111-111111111111',true);
do $$
declare expiry timestamptz;
begin
  expiry := public.cfp_set_kick_notice(true);
  if expiry is null or expiry < clock_timestamp()+interval '3 hours 59 minutes'
     or expiry > clock_timestamp()+interval '4 hours'
     or public.cfp_kick_notice() is distinct from expiry
  then raise exception 'El aviso activo o su caducidad no coinciden'; end if;
end;
$$;

select set_config('request.jwt.claim.sub','a1a22222-2222-4222-8222-222222222222',true);
do $$
begin
  begin
    perform public.cfp_set_kick_notice(false);
    raise exception 'Una cuenta ajena pudo apagar el aviso';
  exception when raise_exception then
    if sqlerrm <> 'Acceso denegado' then raise; end if;
  end;
  if public.cfp_kick_notice() is null then raise exception 'El aviso cambió con acceso ajeno'; end if;
end;
$$;

reset role;
update cfp_private.kick_notice set live_until=now()-interval '1 second';
set local role anon;
do $$
begin
  if public.cfp_kick_notice() is not null then raise exception 'Se publicó un aviso vencido'; end if;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub','a1a11111-1111-4111-8111-111111111111',true);
do $$
begin
  perform public.cfp_set_kick_notice(true);
  if public.cfp_kick_notice() is null then raise exception 'No se pudo reactivar'; end if;
  perform public.cfp_set_kick_notice(false);
  if public.cfp_kick_notice() is not null then raise exception 'No se pudo apagar'; end if;
end;
$$;
rollback;
