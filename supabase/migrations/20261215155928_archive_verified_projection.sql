-- Accounts and public sporting profiles. The switch remains empty until the
-- deployment and mail have passed verification. No users, facts or credentials.
create schema astra;
revoke all on schema astra from public,anon,authenticated;
create table astra.switch(enabled boolean primary key check(enabled));
create table astra.identity(id uuid primary key default gen_random_uuid());
create table astra.profile(
 uid uuid primary key references auth.users on delete cascade, person uuid not null unique references astra.identity,
 handle text unique check(handle ~ '^[a-z][a-z0-9_]{2,23}$'), display text check(length(display) between 1 and 45),
 roblox text check(roblox ~ '^[a-zA-Z0-9_]{3,20}$'), tiktok text check(tiktok ~ '^[a-zA-Z0-9_.]{2,24}$'),
 visible boolean not null default false, searchable boolean not null default false, photo uuid, retired boolean default false not null);
create table astra.ticket(token bytea primary key,uid uuid references astra.profile on delete cascade,kind text,until_at timestamptz);
create index on astra.ticket(uid,kind);
create table astra.rate(bucket bigint,who text, hits int, primary key(bucket,who));
create table astra.receipt(aid uuid primary key references cfp_private.applications on delete cascade, hash bytea unique, fingerprint bytea, until_at timestamptz);
create table astra.invitation(
 aid uuid references astra.receipt on delete cascade, slot int check(slot between 0 and 49),eid uuid not null,
 uid uuid not null references astra.profile, state text not null default 'pending' check(state in ('pending','accepted','declined','expired','released')),
 deadline timestamptz not null, decision timestamptz, frozen jsonb, primary key(aid,slot));
create unique index one_membership on astra.invitation(eid,uid) where state='accepted';
create index on astra.invitation(uid,state);
create table astra.history(
 context uuid primary key, edition text not null, person uuid references astra.identity,
 foreign_key text unique, source text not null check(source in ('archive','demo','season')),unique(edition,person));
create table astra.fact(
 context uuid references astra.history on delete cascade, game text, alias text not null,team text not null,crest text not null,
 pj integer check(pj in (0,1)), g integer,a integer,s integer,m integer,c integer, partial text,
 primary key(context,game));
create table astra.claim(
 id uuid primary key default gen_random_uuid(),context uuid references astra.history, person uuid references astra.identity,
 evidence text not null check(length(evidence) between 12 and 400), stage text default 'pending',at timestamptz default now());
create unique index open_claim on astra.claim(context,person) where stage='pending';
create table astra.audit(id bigint generated always as identity,actor uuid,at timestamptz default now(),action text,ref uuid,reason text);
do $$declare t text;begin
 for t in select tablename from pg_tables where schemaname='astra' loop
 execute format('alter table astra.%I enable row level security',t);
 end loop;
end$$;

create function astra.hash(v text) returns bytea language sql immutable strict set search_path='' as $$select extensions.digest(v,'sha256')$$;
create function astra.active() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from astra.switch) and exists(select from auth.sessions s join auth.users u on s.user_id=u.id where
 s.id=(auth.jwt()->>'session_id')::uuid and u.id=auth.uid() and u.email_confirmed_at is not null and (s.not_after is null or s.not_after>now()))
$$;
create function astra.allow_hit(w text,n int) returns boolean language plpgsql set search_path='' as $$
declare b bigint=floor(extract(epoch from now())/600); cnt int;
begin
 delete from astra.rate where bucket<b-1;
 insert into astra.rate values(b,w,1) on conflict (bucket,who) do update set hits=astra.rate.hits+1 returning hits into cnt;
 return cnt<=n;
end$$;
-- Prevent approval before consent, invalidate only the affected invitations.
create function astra.guard() returns trigger language plpgsql security definer set search_path='' as $$
declare i astra.invitation;
begin
 if not exists(select from astra.receipt where aid=new.id) then return new; end if;
 for i in select * from astra.invitation where aid=new.id loop
 if new.state in ('expired','rejected') or new.anonymized_at is not null then
 update astra.invitation set state='released',frozen=null where aid=i.aid and slot=i.slot;
 update astra.receipt set hash=null where aid=i.aid;
 elsif new.state='approved' and old.state<>'approved' and i.state<>'accepted' then
 raise exception 'Hay invitaciones sin aceptar.';
 elsif new.payload->'members'->i.slot is distinct from old.payload->'members'->i.slot
 or (old.payload->>'captain'=i.slot::text) is distinct from (new.payload->>'captain'=i.slot::text) then
 if current_setting('astra.edit',true) is distinct from new.id::text then
 if old.state='approved' then
 update astra.invitation set state='released',frozen=null where aid=i.aid and slot=i.slot;
 else raise exception 'Sustituye la plaza vinculada desde el comprobante.'; end if;
 end if;
 end if;
 end loop;
 return new;
end$$;
create trigger astra_consent before update of state,payload,anonymized_at on cfp_private.applications for each row execute function astra.guard();

create function astra.invite(app cfp_private.applications,idx int,token text) returns void language plpgsql set search_path='' as $$
declare target uuid;
begin
 delete from astra.ticket where kind='lookup' and astra.ticket.token=astra.hash($3) and until_at>now() returning uid into target;
 if target is null or not exists(select from astra.profile where uid=target and not retired)
 or app.payload->'members'->idx is null or exists(select from astra.invitation where aid=app.id and uid=target and state in ('pending','accepted') and slot<>idx)
 then raise exception 'Referencia no disponible';end if;
 if not astra.allow_hit('invite:'||target,10) then raise exception 'Límite de invitaciones';end if;
 insert into astra.invitation(aid,slot,eid,uid,deadline)
 values(app.id,idx,app.event_id,target,least(now()+(app.expires_at-now())/2,now()+interval '24 hours'))
 on conflict(aid,slot) do update set uid=excluded.uid,deadline=excluded.deadline,state='pending',decision=null,frozen=null;
end$$;
create function public.astra_gate(op text,body text,stamp bigint,mac text) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 d jsonb; sk text; p astra.profile; token text; result jsonb; app cfp_private.applications; i astra.invitation;
 rec astra.receipt; entry record; payload_new jsonb; newkey text; fp bytea;
begin
 select signing_key into sk from cfp_private.ingress_config where singleton;
 if not exists(select from astra.switch) or sk is null or abs(extract(epoch from now())-stamp)>90 or octet_length(body)>16000 or
 (encode(extensions.hmac(convert_to('A6'||chr(10)||op||chr(10)||stamp||chr(10)||body,'UTF8'),convert_to(sk,'UTF8'),'sha256'),'hex')=mac) is not true
 then raise exception 'Acceso denegado';end if;
 d=body::jsonb;
 if not astra.allow_hit((d->>'digest')||case when op='lookup' then ':lookup' else ':receipt' end,60) then return '{"error":"Espera unos minutos para volver a intentar."}';end if;
 delete from astra.ticket where until_at<=now();
 if op='lookup' then
 if d->>'query' ~ '^@[A-Za-z][A-Za-z0-9_]{2,23}$' then
 select * into p from astra.profile where searchable and not retired and handle=lower(substr(d->>'query',2));
 else
 with taken as (delete from astra.ticket where kind='code' and astra.ticket.token=astra.hash(d->>'query') returning uid)
 select x.* into p from astra.profile x join taken using(uid) where not retired;
 end if;
 if p.uid is null then return '{"error":"Jugador no disponible. Revisa el alias o pide otro código."}';end if;
 token=gen_random_uuid()::text;
 insert into astra.ticket values(astra.hash(token),p.uid,'lookup',now()+interval '30 minutes');
 return jsonb_build_object('ref',token,'label',case when p.visible then p.display when p.searchable then '@'||p.handle else 'Datos vinculados' end);
 elsif op='submit' then
 perform pg_advisory_xact_lock(hashtextextended(d->>'k',610));
 fp=astra.hash((d-'digest'-'issued'-'proof'-'client_digest'-'secret')::text);
 select * into app from cfp_private.applications where request_key=(d->>'k')::uuid;
 if found then
 if exists(select from astra.receipt r where r.aid=app.id and r.fingerprint=fp and r.hash=astra.hash(d->>'secret') and r.until_at>now()) then
 return jsonb_build_object('result',jsonb_build_object('id',app.id,'state',app.state,'expires_at',app.expires_at));
 end if;return '{"error":"Referencia de reintento inválida."}';end if;
 begin
 result=public.cfp_submit_application_secure((d->>'e')::uuid,(d->>'k')::uuid,d->>'raw_payload',(d->>'waiting')::boolean,(d->>'issued')::bigint,d->>'client_digest',d->>'policy_version',d->>'proof');
 if result?'error' then return result;end if;
 select * into strict app from cfp_private.applications where id=(result#>>'{result,id}')::uuid;
 insert into astra.receipt values(app.id,astra.hash(d->>'secret'),fp,least(now()+interval '7 days',app.expires_at));
 for entry in select * from jsonb_each_text(d->'bindings') loop
 perform astra.invite(app,entry.key::int,entry.value);
 end loop;
 return result;
 exception when others then return '{"invalid":true}';end;
 end if;
 select * into rec from astra.receipt where hash=astra.hash(d->>'secret') and until_at>now();
 if rec.aid is null then return '{"error":"Comprobante no disponible o vencido."}';end if;
 perform 1 from public.cfp_events where id=(select event_id from cfp_private.applications where id=rec.aid) for update;
 select * into app from cfp_private.applications where id=rec.aid for update;
 if not exists(select from astra.receipt where aid=rec.aid and hash=rec.hash and until_at>now()) then return '{"error":"Comprobante revocado."}';end if;
 if op in ('rotate','revoke') then
 if op='rotate' then newkey=gen_random_uuid()::text;end if;
 update astra.receipt set hash=astra.hash(newkey) where aid=rec.aid;return jsonb_build_object('secret',newkey);
 elsif op='replace' then
 select * into i from astra.invitation where aid=rec.aid and slot=(d->>'slot')::int;
 if app.state not in ('pending','waiting') or app.expires_at<=now() or i.uid is null or
 (i.state not in ('declined','expired') and not(i.state='pending' and i.deadline<=now())) then return '{"error":"Plaza no sustituible."}';end if;
 begin
 if d?'ref' then perform astra.invite(app,i.slot,d->>'ref');
 else
 payload_new=jsonb_set(app.payload,array['members',i.slot::text],(app.payload->'members'->i.slot)||jsonb_build_object('roblox',d->>'roblox','tiktok',d->>'tiktok'));
 perform cfp_private.validate_application(app.event_id,payload_new,app.id,app.state='pending');
 delete from astra.invitation where aid=app.id and slot=i.slot;
 update cfp_private.applications set payload=payload_new,requirements_checked=false,member_checks='[]',review_version=review_version+1 where id=app.id;
 end if;
 insert into astra.audit(action,ref,reason) values('replace',app.id,i.slot::text);
 exception when others then return '{"error":"Revisa los datos o renueva la búsqueda."}';end;
 elsif op<>'receipt' then raise exception 'Operación inválida';end if;
 return jsonb_build_object('team',app.payload->>'name','state',app.state,'until',rec.until_at,'slots',coalesce((select jsonb_agg(jsonb_build_object('slot',slot,'state',case when state='pending' and deadline<=now() then 'expired' else state end) order by slot) from astra.invitation where aid=app.id),'[]'));
end$$;

create function public.astra_me(op text,d jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
declare
 me uuid=auth.uid(); p astra.profile; i astra.invitation; app cfp_private.applications; target uuid; token text; changed jsonb; item astra.claim; ev uuid;
begin
 if not astra.active() or not cfp_private.session_current() then raise exception 'Sesión caducada';end if;
 if op in ('admin','resolve') then
 if public.cfp_is_owner() is not true then raise exception 'Solo administración';end if;
 if op='admin' then
 return jsonb_build_object('requests',(select jsonb_agg(jsonb_build_object('id',x.aid,'team',x.team,'accepted',x.n,'count',x.ct)) from
 (select aid,max(a.payload->>'name') team,count(*) filter(where v.state='accepted') n,count(*) ct from astra.invitation v join cfp_private.applications a on a.id=v.aid where eid=(d->>'event')::uuid group by aid)x),
 'claims',(select jsonb_agg(jsonb_build_object('id',c.id,'stage',c.stage,'alias',pr.handle,'context',c.context,'edition',h.edition,'proof',c.evidence)) from astra.claim c join astra.history h using(context) join astra.profile pr on pr.person=c.person where c.stage in ('pending','linked') and not pr.retired));end if;
 select * into strict item from astra.claim where id=(d->>'id')::uuid for update;
 if coalesce(length(trim(d->>'reason')),0)<10 or d->>'decision' is null then raise exception 'Motivo requerido';end if;
 if d->>'decision'='linked' and item.stage='pending' and d->>'checked'='true' then
 update astra.history set person=item.person where context=item.context and person is null and exists(select from astra.profile where person=item.person and not retired);
 if not found then raise exception 'Ficha ocupada';end if;
 elsif d->>'decision'='revoked' and item.stage='linked' then update astra.history set person=null where context=item.context and person=item.person;
 elsif (d->>'decision'='denied' and item.stage='pending') is not true then raise exception 'Transición no válida';end if;
 update astra.claim set stage=d->>'decision' where id=item.id;
 insert into astra.audit(actor,action,ref,reason) values(me,d->>'decision',item.id,left(d->>'reason',500));return '{"ok":true}';
 end if;
 select * into p from astra.profile where uid=me;
 if p.retired then raise exception 'Cuenta de baja';end if;
 if op='save' then
 if p.uid is null then insert into astra.identity default values returning id into target;
 insert into astra.profile(uid,person) values(me,target);end if;
 update astra.profile set handle=lower(regexp_replace(trim(coalesce(d->>'handle','')),'^@','')),display=trim(coalesce(d->>'display','')),
 roblox=nullif(regexp_replace(trim(d->>'roblox'),'^@',''),''),tiktok=nullif(regexp_replace(trim(d->>'tiktok'),'^@',''),''),
 visible=coalesce((d->>'visible')::boolean,false),searchable=coalesce((d->>'searchable')::boolean,false) where uid=me;
 delete from astra.ticket where uid=me;
 return '{"ok":true}';
 elsif op='read' then
 return jsonb_build_object('profile',to_jsonb(p)-'uid'-'person','sessions',(select jsonb_agg(jsonb_build_object('created',created_at,'current',id=(auth.jwt()->>'session_id')::uuid)) from auth.sessions where user_id=me and (not_after is null or not_after>now())),
 'claims',(select jsonb_agg(jsonb_build_object('context',c.context,'edition',h.edition,'stage',c.stage)) from astra.claim c join astra.history h using(context) where c.person=p.person),
 'invites',(select jsonb_agg(jsonb_build_object('id',v.aid,'slot',v.slot,'event',e.name,'team',a.payload->>'name','crest',a.payload->>'crest','deadline',least(v.deadline,a.expires_at),
 'role',case when a.payload->>'captain'=v.slot::text then 'Capitán' when v.slot<coalesce((e.competition_setup->>'starters')::int,3) then 'Titular' else 'Suplente' end,
 'state',case when a.state in ('rejected','expired') or (a.state='pending' and a.expires_at<=now()) or (v.state='pending' and v.deadline<=now()) then 'expired' when a.state='approved' and v.state='accepted' then 'approved' else v.state end) order by a.created_at desc)
 from astra.invitation v join cfp_private.applications a on a.id=v.aid join public.cfp_events e on e.id=v.eid where v.uid=me and v.state<>'released'));
 elsif p.uid is null then raise exception 'Completa tu perfil';end if;
 if op='code' then
 if not astra.allow_hit('code:'||me,12) then return '{"error":"Espera antes de generar otro código."}';end if;
 delete from astra.ticket where uid=me and kind='code';
 token=encode(extensions.gen_random_bytes(12),'hex');
 insert into astra.ticket values(astra.hash(token),me,'code',now()+interval '15 minutes');return jsonb_build_object('code',token);
 elsif op in ('accept','decline') then
 select event_id into strict ev from cfp_private.applications where id=(d->>'id')::uuid;
 perform 1 from public.cfp_events where id=ev for update;
 select * into strict app from cfp_private.applications where id=(d->>'id')::uuid for update;
 select * into strict i from astra.invitation where aid=app.id and uid=me and slot=(d->>'slot')::int for update;
 if i.state<>'pending' or i.deadline<=now() or app.state not in ('pending','waiting') or app.expires_at<=now() then return '{"error":"La invitación ya no está pendiente."}';end if;
 if op='decline' then update astra.invitation set state='declined',decision=now() where aid=app.id and slot=i.slot;
 else
 select * into p from astra.profile where uid=me and not retired for update;
 if p.roblox is null or p.tiktok is null or (d->>'consent') is distinct from 'true' then return '{"error":"Completa Roblox y TikTok y confirma el alcance."}';end if;
 update astra.invitation v set state='expired',frozen=null from cfp_private.applications a where v.aid=a.id and v.uid=me and v.eid=ev and a.state='pending' and a.expires_at<=now();
 changed=jsonb_set(app.payload,array['members',i.slot::text],(app.payload->'members'->i.slot)||jsonb_build_object('roblox',p.roblox,'tiktok',p.tiktok));
 begin
 perform cfp_private.validate_application(ev,changed,app.id,app.state='pending');
 update astra.invitation set state='accepted',decision=now(),frozen=changed->'members'->i.slot where aid=app.id and slot=i.slot;
 perform set_config('astra.edit',app.id::text,true);
 update cfp_private.applications set payload=changed,review_version=review_version+1,member_checks='[]',requirements_checked=false,captain_confirmed=false where id=app.id;
 perform set_config('astra.edit','',true);
 exception when unique_violation or raise_exception then
 update astra.invitation set state='declined',decision=now() where aid=app.id and slot=i.slot;
 return '{"error":"Plaza incompatible con otra reserva. Se puede sustituir."}';end;
 end if;
 insert into astra.audit(actor,action,ref,reason) values(me,op,app.id,'A05-v1 · plaza '||i.slot);
 elsif op='claim' then
 if not astra.allow_hit('claim:'||me,4) then return '{"error":"Demasiadas solicitudes."}';end if;
 if d?'event' then
 ev=(d->>'event')::uuid;
 if (d->>'context')::uuid is distinct from md5(ev::text||':'||(d->>'key'))::uuid or public.cfp_public_event(ev) is null or not exists(
 select from jsonb_array_elements(public.cfp_individual(ev,null,false)->'players') x where x->>'key'=d->>'key') then raise exception 'No publicable';end if;
 insert into astra.history(context,edition,foreign_key,source) values((d->>'context')::uuid,ev::text,ev::text||':'||(d->>'key'),'season') on conflict do nothing;
 end if;
 insert into astra.claim(context,person,evidence) values((d->>'context')::uuid,p.person,trim(d->>'proof'));
 elsif op in ('detach','retire') then
 update astra.history set person=null where person=p.person and (op='retire' or context=(d->>'context')::uuid);
 update astra.claim set stage='withdrawn' where person=p.person and stage in ('pending','linked') and (op='retire' or context=(d->>'context')::uuid);
 insert into astra.audit(actor,action,ref) values(me,op,coalesce((d->>'context')::uuid,p.person));
 if op='retire' then
 update astra.profile set handle=null,display=null,visible=false,searchable=false,roblox=null,tiktok=null,photo=null,retired=true where uid=me;
 delete from astra.ticket where uid=me;
 update astra.invitation set state='declined',decision=now() where uid=me and state='pending';
 end if;
 elsif op='remove' then update astra.profile set photo=null where uid=me;
 else raise exception 'Operación no disponible';end if;
 return '{"ok":true}';
end$$;

-- Private immutable thumbnails. Only an attested object UUID is readable outside the account.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('astra6','astra6',false,130000,array['image/webp']);
create function public.astra_visible(obj uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from astra.switch) and exists(select from astra.profile where photo=obj and visible and not retired)
$$;
create function public.astra_own(path text) returns boolean language sql stable security definer set search_path='' as $$
 select astra.active() and path=auth.uid()::text and exists(select from astra.profile where uid=auth.uid() and not retired)
$$;
create policy astra_upload on storage.objects for insert to authenticated with check(bucket_id='astra6' and public.astra_own(owner_id));
create policy astra_read on storage.objects for select to authenticated using(bucket_id='astra6' and public.astra_own(owner_id));
create policy astra_delete on storage.objects for delete to authenticated using(bucket_id='astra6' and public.astra_own(owner_id));
create function public.astra_photo(path text,signature text) returns void language plpgsql security definer set search_path='' as $$
declare obj uuid; sk text;
begin
 select signing_key into sk from cfp_private.ingress_config where singleton;
 select id into strict obj from storage.objects where bucket_id='astra6' and name=path and public.astra_own(owner_id);
 if (signature=encode(extensions.hmac('photo:'||obj,sk,'sha256'),'hex')) is not true then raise exception 'Firma inválida';end if;
 update astra.profile set photo=obj where uid=auth.uid();
end$$;

-- Public projection. Only sporting fields. Hidden profiles never join contexts.
create function public.astra_board(k uuid default null,game_id text default null) returns jsonb language sql stable security definer set search_path='' as $$
 with current_person as (
   select pr.*,h.source from astra.history h join astra.profile pr using(person)
   where h.context=k and visible and not retired
 ), scope as (
   select h.*,case when pr.visible then min(h.context::text) over(partition by h.person,h.source='demo') else h.context::text end as grouping_id
   from astra.history h left join astra.profile pr on pr.person=h.person
   where k is null or h.context=k or exists(select from current_person cp where cp.person=h.person and (cp.source='demo')=(h.source='demo'))
 ), archived as (
   select to_jsonb(f)||jsonb_build_object('edition',h.edition,'source',h.source,'group',h.grouping_id) as item
   from scope h join astra.fact f using(context) where game_id is null or f.game=game_id
 ), seasons as (
   select h.context,h.grouping_id,e.id,e.name,split_part(h.foreign_key,':',2) as player
   from scope h join public.cfp_events e on e.id::text=split_part(h.foreign_key,':',1)
   where h.source='season' and k is not null and cfp_private.pilot_public(e.id) and public.cfp_public_event(e.id) is not null
 ), games as (
   select s.*,i.match_id,p,row_number() over(partition by s.context order by i.match_id) pos
   from seasons s join cfp_private.individual_games i on s.id=i.event_id cross join lateral jsonb_array_elements(i.data)p
   where p->>'key'=s.player
 ), live as (
   select jsonb_build_object('context',context,'group',grouping_id,'edition',name,'event',id,'source','season','alias',p->>'name','crest',p->>'crest','team',p->>'team','game',match_id,
   'pj',1,'g',p->'g','a',p->'a','s',p->'s','m',p->'m','partial',concat(case when (p->>'ga')::boolean then 'g' end,case when (p->>'aa')::boolean then 'a' end),
   'c',case when pos=1 then (select (x->>'c')::integer from jsonb_array_elements(public.cfp_individual(id,null,false)->'players') x where x->>'key'=player) else 0 end) item
   from games
 )
 select case when exists(select from astra.switch) then jsonb_build_object(
 'profile',(select jsonb_build_object('display',display,'handle',handle,'photo',photo) from current_person),
 'rows',coalesce((select jsonb_agg(item order by item->>'edition',item->>'game') from (select * from archived union all select * from live) u),'[]')) end
$$;
create function public.astra_season(e uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select case when exists(select from astra.switch) and public.cfp_public_event(e) is not null then jsonb_build_object(
 'contexts',(select jsonb_object_agg(split_part(h.foreign_key,':',2),h.context) from astra.history h join astra.profile p using(person) where p.visible and h.source='season' and split_part(h.foreign_key,':',1)=e::text), 'teams',public.cfp_public_teams(e),'stats',public.cfp_individual(e,null,false),'rows',
 case when cfp_private.pilot_public(e) then (select jsonb_agg(jsonb_build_object(
 'key',p->>'key','game',i.match_id,'alias',p->>'name','team',p->>'team','crest',p->>'crest','pj',1,
 'g',p->'g','a',p->'a','s',p->'s','m',p->'m','partial',concat(case when (p->>'ga')::boolean then 'g' end,case when (p->>'aa')::boolean then 'a' end)))
 from cfp_private.individual_games i,jsonb_array_elements(i.data)p where i.event_id=e) end) end
$$;
revoke all on all functions in schema astra from public,anon,authenticated;
revoke all on function public.astra_gate(text,text,bigint,text),public.astra_me(text,jsonb),public.astra_own(text),public.astra_visible(uuid),public.astra_photo(text,text),public.astra_board(uuid,text),public.astra_season(uuid) from public,anon,authenticated;
grant execute on function public.astra_me(text,jsonb),public.astra_own(text),public.astra_photo(text,text) to authenticated;
grant execute on function public.astra_board(uuid,text),public.astra_season(uuid),public.astra_gate(text,text,bigint,text) to anon,authenticated;
-- Resolve an attested UUID to a random, owner-free object path. No directory listing.
create function public.astra_path(obj uuid) returns text language sql stable security definer set search_path='' as $$
 select name from storage.objects where bucket_id='astra6' and id=obj and public.astra_visible(id)
$$;
revoke all on function public.astra_path(uuid) from public;
grant execute on function public.astra_path(uuid),public.astra_visible(uuid) to anon,authenticated;
create policy astra_public on storage.objects for select to anon using(bucket_id='astra6' and public.astra_visible(id));
notify pgrst,'reload schema';
