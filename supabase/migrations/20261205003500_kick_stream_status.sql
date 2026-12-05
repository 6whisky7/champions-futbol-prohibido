-- Automatic status and manual emergency controls remain independent of competition tables.
create table cfp_private.kick_stream_status (
  singleton boolean primary key default true check(singleton),
  enabled boolean not null default false,
  channel_id bigint check(channel_id>0),
  started_at timestamptz,
  result_at timestamptz,
  live_until timestamptz,
  synced_at timestamptz,
  attempted_at timestamptz,
  last_error text,
  source text check(source in ('webhook','api')),
  muted_session timestamptz,
  check(not enabled or channel_id is not null)
);
insert into cfp_private.kick_stream_status default values;
create table cfp_private.kick_delivery_ids (
  id text primary key,
  expires_at timestamptz not null default (clock_timestamp()+interval '2 days')
);
create index kick_delivery_expiry on cfp_private.kick_delivery_ids(expires_at);
alter table cfp_private.kick_stream_status enable row level security;
alter table cfp_private.kick_delivery_ids enable row level security;
revoke all on cfp_private.kick_stream_status,cfp_private.kick_delivery_ids from public,anon,authenticated;

create or replace function public.cfp_kick_notice() returns timestamptz
language sql stable security definer set search_path='' as $$
 select coalesce((select live_until from cfp_private.kick_notice where id and live_until>statement_timestamp()),
   (select live_until from cfp_private.kick_stream_status
    where singleton and enabled and live_until>statement_timestamp() and muted_session is distinct from started_at));
$$;

create or replace function public.cfp_set_kick_notice(active boolean) returns timestamptz
language plpgsql security definer set search_path='' as $$
declare expiry timestamptz;
begin
 if not cfp_private.is_owner() then raise exception 'Acceso denegado'; end if;
 if active is null then raise exception 'Indica si empieza o termina el directo.'; end if;
 expiry:=case when active then clock_timestamp()+interval '4 hours' end;
 update cfp_private.kick_stream_status set muted_session=case when not active then started_at end where singleton;
 insert into cfp_private.kick_notice(id,live_until) values(true,expiry)
 on conflict(id) do update set live_until=excluded.live_until;
 return expiry;
end;
$$;

create function public.cfp_kick_status_admin() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not cfp_private.is_owner() then raise exception 'Acceso denegado'; end if;
 return (select to_jsonb(s)-'singleton'||jsonb_build_object('online',coalesce(s.live_until>statement_timestamp(),false))
         from cfp_private.kick_stream_status s where singleton);
end;
$$;

create function public.cfp_kick_configure(enabled boolean,channel bigint) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not cfp_private.is_owner() then raise exception 'Acceso denegado'; end if;
 if enabled is null or (enabled and (channel is null or channel<=0)) then raise exception 'Canal no confirmado.'; end if;
 update cfp_private.kick_stream_status s set enabled=cfp_kick_configure.enabled,
   channel_id=case when cfp_kick_configure.enabled then channel else null end,
   started_at=null,result_at=null,live_until=null,synced_at=null,
   last_error=null,source=null,muted_session=null,attempted_at=null
 where singleton and (s.enabled is distinct from cfp_kick_configure.enabled or s.channel_id is distinct from channel);
end;
$$;

create function public.cfp_kick_reconcile(channel bigint,observed timestamptz,started timestamptz,outcome text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if not cfp_private.is_owner() then raise exception 'Acceso denegado'; end if;
 if observed is null or observed<clock_timestamp()-interval '2 minutes' or observed>clock_timestamp()+interval '15 seconds'
   or (started is not null and (not isfinite(started) or started>observed+interval '15 seconds'))
   or coalesce(outcome,'') not in ('ok','api_error','authorization') then return false; end if;
 update cfp_private.kick_stream_status set
   attempted_at=observed,last_error=case when outcome<>'ok' then outcome end,
   started_at=case when outcome='ok' then coalesce(started,started_at) else started_at end,
   result_at=case when outcome='ok' then observed else result_at end,
   live_until=case when outcome='ok' then started+interval '12 hours' else live_until end,
   synced_at=case when outcome='ok' then clock_timestamp() else synced_at end,
   source=case when outcome='ok' then 'api' else source end
 where singleton and enabled and channel_id=channel and (result_at is null or observed>result_at)
   and (attempted_at is null or observed>attempted_at);
 return found;
end;
$$;

create function public.cfp_kick_delivery(message_id text,issued bigint,raw text,proof text) returns text
language plpgsql security definer set search_path='' as $$
declare secret text; expected text; info jsonb; state cfp_private.kick_stream_status;
 start_time timestamptz; occurrence timestamptz; on_air boolean; broadcaster bigint;
 now_seconds bigint:=floor(extract(epoch from clock_timestamp()));
begin
 if coalesce(message_id,'') !~ '^[0-9A-HJKMNP-TV-Z]{26}$' or issued is null
   or issued not between now_seconds-120 and now_seconds+15 or raw is null or octet_length(raw)>1024
   or coalesce(proof,'') !~ '^[a-f0-9]{64}$' then return 'invalid'; end if;
 select signing_key into secret from cfp_private.ingress_config where singleton;
 if secret is null then return 'disabled'; end if;
 expected:=encode(extensions.hmac(convert_to(concat_ws(E'\n','kick-v1',message_id,issued::text,raw),'UTF8'),
   convert_to(secret,'UTF8'),'sha256'),'hex');
 if extensions.digest(proof,'sha256')<>extensions.digest(expected,'sha256') then return 'invalid'; end if;
 info:=raw::jsonb;
 broadcaster:=(info->>'channel')::bigint;
 start_time:=(info->>'started')::timestamptz;
 on_air:=(info->>'live')::boolean;
 occurrence:=case when on_air then start_time else (info->>'ended')::timestamptz end;
 if broadcaster is null or start_time is null or on_air is null or occurrence is null
   or not isfinite(start_time) or not isfinite(occurrence) or start_time>occurrence
   or occurrence>clock_timestamp()+interval '2 minutes' then return 'invalid'; end if;
 select * into state from cfp_private.kick_stream_status where singleton for update;
 if not state.enabled then return 'disabled'; end if;
 if state.channel_id<>broadcaster then return 'wrong_channel'; end if;
 delete from cfp_private.kick_delivery_ids where expires_at<=statement_timestamp();
 insert into cfp_private.kick_delivery_ids(id) values(message_id) on conflict do nothing;
 if not found then return 'duplicate'; end if;
 if start_time<state.started_at or occurrence<state.result_at or (on_air and occurrence=state.result_at) then
   return 'old';
 end if;
 update cfp_private.kick_stream_status set started_at=start_time,result_at=occurrence,
   live_until=case when on_air then start_time+interval '12 hours' end,
   source='webhook',synced_at=clock_timestamp(),last_error=null where singleton;
 -- A verified end event clears any manual announcement for that same stream.
 if not on_air then update cfp_private.kick_notice set live_until=null where id; end if;
 return 'applied';
end;
$$;
revoke all on function public.cfp_kick_status_admin(),public.cfp_kick_configure(boolean,bigint),
 public.cfp_kick_reconcile(bigint,timestamptz,timestamptz,text),public.cfp_kick_delivery(text,bigint,text,text)
 from public,anon,authenticated;
grant execute on function public.cfp_kick_status_admin(),public.cfp_kick_configure(boolean,bigint),
 public.cfp_kick_reconcile(bigint,timestamptz,timestamptz,text) to authenticated;
grant execute on function public.cfp_kick_delivery(text,bigint,text,text) to anon,authenticated;
