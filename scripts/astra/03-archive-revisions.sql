-- Apply after the accounts schema. No public write API, fixtures or activation.
begin;
create table if not exists astra.credit_revision(
 seq bigint generated always as identity primary key,
 ticket uuid unique not null,
 context uuid not null,
 game text not null,
 before_a integer not null,
 after_a integer not null check(after_a>=0),
 reason text not null check(char_length(btrim(reason)) between 5 and 300),
 recorded_at timestamptz not null default now(),
 recorder name not null default session_user,
 foreign key(context,game) references astra.fact(context,game)
);
alter table astra.credit_revision enable row level security;
revoke all on astra.credit_revision from public,anon,authenticated;
create index if not exists revision_game on astra.credit_revision(game,context,seq desc);

-- A versioned overlay leaves the imported facts immutable. A compensating
-- revision restores a previous credit. Serialize writers for each acta.
create or replace function astra.correct_assist(
 player_id uuid, fixture text, prior bigint, amount int, note text, attempt uuid
) returns bigint language plpgsql set search_path='' as $$
declare
 previous astra.credit_revision; target astra.fact; current_version bigint;
 current_amount integer; allowed integer; awarded integer; own_goals integer;
begin
 perform pg_advisory_xact_lock(hashtext('astra.credit_revision'),hashtext(fixture));
 select * into previous from astra.credit_revision where ticket=attempt;
 if found then
   if (previous.context,previous.game,previous.after_a,previous.reason)
     is distinct from (player_id,fixture,amount,note) then raise exception 'Recibo incompatible'; end if;
   return previous.seq;
 end if;
 select f.* into strict target from astra.fact f join astra.history h using(context)
 where f.context=player_id and f.game=fixture and h.source='archive' and h.edition='Primera edición'
 and f.pj=1 and f.a is not null and coalesce(f.partial,'') not like '%a%';
 select coalesce(max(seq),0) into current_version from astra.credit_revision where game=fixture;
 if prior is distinct from current_version then raise exception 'Revisión desactualizada'; end if;
 with team as (
   select f.context, f.g, coalesce(r.after_a,f.a) a from astra.fact f join astra.history h using(context)
   left join lateral (select after_a from astra.credit_revision where context=f.context and game=f.game order by seq desc limit 1) r on true
   where f.game=fixture and f.team=target.team and h.source='archive' and h.edition='Primera edición'
 )
 select sum(g),sum(a),max(g) filter(where context=player_id),max(a) filter(where context=player_id)
 into allowed,awarded,own_goals,current_amount from team;
 if amount is null or amount<0 or amount>allowed-own_goals or awarded-current_amount+amount>allowed
   or amount=current_amount then raise exception 'Revisa autoría, asistencias y goles acreditados'; end if;
 insert into astra.credit_revision(ticket,context,game,before_a,after_a,reason)
 values(attempt,player_id,fixture,current_amount,amount,note) returning seq into current_version;
 return current_version;
end;$$;
revoke all on function astra.correct_assist(uuid,text,bigint,int,text,uuid) from public,anon,authenticated;

-- Keep the same projection for profiles, the match sheet, leaders and posters.
do $$ begin
 if to_regprocedure('astra.board_base(uuid,text)') is null then
   alter function public.astra_board(uuid,text) set schema astra;
   alter function astra.astra_board(uuid,text) rename to board_base;
 end if;
end;$$;
revoke all on function astra.board_base(uuid,text) from public,anon,authenticated;
create or replace function public.astra_board(k uuid default null,game_id text default null)
returns jsonb language sql stable security definer set search_path='' as $$
 with board as materialized(select astra.board_base(k,game_id) doc),
 items as (
  select i,ordinality,c.after_a,c.seq from board
  cross join lateral jsonb_array_elements(doc->'rows') with ordinality t(i,ordinality)
  left join lateral (
    select seq,after_a from astra.credit_revision
    where game=i->>'game' and context=(i->>'context')::uuid and i->>'source'='archive'
    order by seq desc limit 1
  ) c on true
 )
 select jsonb_set(doc,'{rows}',coalesce((select jsonb_agg(
   case when seq is null then i else i||jsonb_build_object('a',after_a,'baseAssist',i->'a','version',seq) end
   order by ordinality) from items),'[]')) from board
$$;
revoke all on function public.astra_board(uuid,text) from public;
grant execute on function public.astra_board(uuid,text) to anon,authenticated;
commit;
