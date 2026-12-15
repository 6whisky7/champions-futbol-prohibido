-- Opt-in before the first match only. Never infer participation from old scores.
create or replace function public.cfp_statistics_setup(e uuid, activate boolean)
returns text language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not cfp_private.is_owner() then raise exception 'Acceso denegado'; end if;
 if activate then
  perform 1 from public.cfp_events where id=e for update;
 end if;
 if exists(select from cfp_private.individual_events where event_id=e) then return 'enabled'; end if;
 if not exists(select from public.cfp_events where id=e and status='published' and registration_status='closed' and roster_locked)
 or not exists(select from jsonb_array_elements(cfp_private.live_matches(e)) m where m->>'phase'='league' and (m->>'active')::boolean)
 or exists(select from jsonb_array_elements(cfp_private.live_matches(e)) m where m->>'kind' is distinct from 'pending')
 or exists(select from cfp_private.live_control where event_id=e)
 or exists(select from cfp_private.j00_attempts where event_id=e)
 then return 'unavailable'; end if;
 if activate then
  perform cfp_private.individual_enable(e,true);
  return 'enabled';
 end if;
 return 'available';
end;
$$;
revoke all on function public.cfp_statistics_setup(uuid,boolean) from public,anon;
grant execute on function public.cfp_statistics_setup(uuid,boolean) to authenticated;
