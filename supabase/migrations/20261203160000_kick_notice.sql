-- Site announcement only. The notice is independent of events and match clocks.
create table cfp_private.kick_notice (
  id boolean primary key default true check (id),
  live_until timestamptz
);
alter table cfp_private.kick_notice enable row level security;
revoke all on table cfp_private.kick_notice from public, anon, authenticated;

create function public.cfp_kick_notice() returns timestamptz
language sql stable security definer set search_path='' as $$
  select live_until from cfp_private.kick_notice
  where id and live_until > statement_timestamp();
$$;
revoke all on function public.cfp_kick_notice() from public, anon, authenticated;
grant execute on function public.cfp_kick_notice() to anon, authenticated;

create function public.cfp_set_kick_notice(active boolean) returns timestamptz
language plpgsql security definer set search_path='' as $$
declare
  expiry timestamptz;
begin
  if not cfp_private.is_owner() then raise exception 'Acceso denegado'; end if;
  if active is null then raise exception 'Indica si empieza o termina el directo.'; end if;
  expiry := case when active then clock_timestamp()+interval '4 hours' end;
  insert into cfp_private.kick_notice(id, live_until) values (true, expiry)
  on conflict (id) do update set live_until=excluded.live_until;
  return expiry;
end;
$$;
revoke all on function public.cfp_set_kick_notice(boolean) from public, anon, authenticated;
grant execute on function public.cfp_set_kick_notice(boolean) to authenticated;
