-- Read-only privilege assertions. Run in the isolated database as its bootstrap role.
begin;
do $$
declare r record;
begin
 if to_regclass('astra.fact') is null then raise exception 'No está instalado el piloto'; end if;
 for r in select oid,relrowsecurity from pg_class where relnamespace='astra'::regnamespace and relkind='r' loop
   if not r.relrowsecurity or has_table_privilege('authenticated',r.oid,'select,insert,update,delete')
     or has_table_privilege('anon',r.oid,'select,insert,update,delete') then raise exception 'Acceso directo al piloto'; end if;
 end loop;
 if has_function_privilege('anon','public.astra_me(text,jsonb)','execute') or
    has_function_privilege('anon','public.astra_photo(text,text)','execute') then raise exception 'RPC privada'; end if;
 if exists(select from storage.buckets where id='astra6' and public) then raise exception 'Bucket abierto';end if;
 if exists(select from astra.invitation i join cfp_private.applications a on i.aid=a.id
    where a.event_id<>i.eid or (i.state='accepted' and a.payload->'members'->i.slot is distinct from i.frozen)) then
    raise exception 'La identidad y la plaza no coinciden';end if;
 if exists(select from astra.invitation where state='accepted' group by uid,eid having count(*)>1) then raise exception 'Doble alta';end if;
end$$;
-- Check reversible deactivation without committing it.
delete from astra.switch;
do $$begin
 if public.astra_board() is not null or astra.active() then raise exception 'Apagado incompleto';end if;
end$$;
rollback;
