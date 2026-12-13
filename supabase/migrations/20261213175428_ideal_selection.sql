-- Pilot v1. Four bits (s,m,g,a). At most (10+1)*16 states, never enumerate lineups.
create function cfp_private.ideal_v1(doc jsonb,period_seed text) returns jsonb
language plpgsql immutable set search_path='' as $$
declare
 people jsonb:=doc->'players'; slots int:=(doc->>'slots')::int;
 gs int; ms int; sa int; aa int; best_pj int; tied_pending boolean; pending boolean;
 dp jsonb[]; seed text; person record; n int; mask int; next_mask int; idx int; item jsonb; best jsonb;
 score numeric; prizes int; lots numeric; actual int:=0; required int:=0; coverage int:=-1; width int;
 reasons jsonb:='{}'; common numeric; old_value jsonb; roster jsonb;
begin
 if not coalesce((doc->>'closed')::boolean,false) or slots is null or slots not between 1 and 10 then return null;end if;
 select coalesce(max((p->>'g')::int),0),coalesce(max((p->>'m')::int),0),
 coalesce(max((p->>'s')::int),0),coalesce(max((p->>'a')::int),0),
 coalesce(bool_or(p->>'partial'<>'' or (p->>'pj')::int<1),false)
 into gs,ms,sa,aa,pending from jsonb_array_elements(people) p;
 pending:=pending or doc->>'games'<>doc->>'sports' or doc->>'credited'<>doc->>'goals';
 select min((p->>'pj')::int),coalesce(bool_or(strpos(p->>'partial','g')>0),false) into best_pj,tied_pending
 from jsonb_array_elements(people) p where (p->>'g')::int=gs;
 tied_pending:=tied_pending or doc->>'games'<>doc->>'sports';
 seed:=md5(period_seed||':'||coalesce((select string_agg(concat_ws('/',p->>'key',p->>'pj',p->>'m',p->>'g',p->>'a',p->>'s',p->>'partial'),',' order by p->>'key') from jsonb_array_elements(people)p),''));
 common:=greatest(ms,1)::numeric*greatest(gs,1)*greatest(aa,1)*greatest(sa,1);
 dp[1]:=jsonb_build_object('score',0,'mvp',0,'lot',0,'picks','[]'::jsonb);
 for person in
  with candidates as (
   select p->>'key' id,coalesce((p->>'m')::int,0) m,coalesce((p->>'g')::int,0) g,
    coalesce((p->>'s')::int,0) s,coalesce((p->>'a')::int,0) a,(p->>'pj')::int pj
   from jsonb_array_elements(people)p where (p->>'pj')::int>0
  ), valued as (
   select id,m,
    (case when s>0 and s=sa then 1 else 0 end)+(case when m>0 and m=ms then 2 else 0 end)+
    (case when g>0 and g=gs and (tied_pending or pj=best_pj) then 4 else 0 end)+
    (case when a>0 and a=aa then 8 else 0 end) bits,
    35*m*div(common,greatest(ms,1))+25*g*div(common,greatest(gs,1))+
    20*a*div(common,greatest(aa,1))+20*s*div(common,greatest(sa,1)) points,
    ('x'||left(md5(seed||id),15))::bit(60)::bigint ticket
   from candidates where m+g+s+a>0
  )
  select *,row_number() over(partition by bits order by points desc,m desc,ticket desc,id) pos from valued order by bits,pos
 loop
  if person.bits>0 then reasons:=reasons||jsonb_build_object(person.id,person.bits);end if;
  -- Lower-ranked candidates with identical leadership cannot improve a size-k solution.
  if person.pos>slots then continue;end if;
  for n in reverse least(slots-1,actual)..0 loop
   for mask in 0..15 loop
    item:=dp[1+n*16+mask];if item is null then continue;end if;
    next_mask:=mask|person.bits;idx:=1+(n+1)*16+next_mask;
    score:=(item->>'score')::numeric+person.points;prizes:=(item->>'mvp')::int+person.m;
    lots:=(item->>'lot')::numeric+person.ticket;
    old_value:=dp[idx];
    if old_value is null or (score,prizes,lots)>((old_value->>'score')::numeric,(old_value->>'mvp')::int,(old_value->>'lot')::numeric) then
     dp[idx]:=jsonb_build_object('score',score,'mvp',prizes,'lot',lots,'picks',(item->'picks')||jsonb_build_array(person.id));
    end if;
   end loop;
  end loop;
  actual:=least(slots,actual+1);
 end loop;
 if sa>0 then required:=1;end if;
 if ms>0 and (slots>1 or sa=0) then required:=required|2;end if;
 for mask in 0..15 loop
  item:=dp[1+actual*16+mask];if item is null or (mask&required)<>required then continue;end if;
  width:=bit_count(mask::bit(4));
  if best is null or (width,(item->>'score')::numeric,(item->>'mvp')::int,(item->>'lot')::numeric)>
       (coverage,(best->>'score')::numeric,(best->>'mvp')::int,(best->>'lot')::numeric) then
   best:=item;coverage:=width;
  end if;
 end loop;
 return jsonb_build_object('picks',coalesce(best->'picks','[]'),'leaders',reasons,'seed',seed,'pending',pending,'policy','A06-v1');
end $$;

create function cfp_private.attach_ideal() returns trigger language plpgsql set search_path='' as $$
declare award jsonb; previous jsonb;
begin
 if left(new.scope,1)='k' then return new;end if;
 award:=cfp_private.ideal_v1(new.doc,new.event_id::text||new.scope);
 select doc into previous from cfp_private.period_history where event_id=new.event_id and scope=new.scope and rev=new.rev-1;
 if award is not null then new.doc:=new.doc||jsonb_build_object('ideal',award);end if;
 if previous ? 'ideal' or previous->>'review'='true' then
   new.doc:=new.doc||jsonb_build_object('review',true);
 end if;
 return new;
end $$;
create trigger ideal_at_close before insert on cfp_private.period_history for each row execute function cfp_private.attach_ideal();
create or replace function cfp_private.snapshot_period(e uuid,k text) returns void language plpgsql set search_path='' as $$
declare current_doc jsonb; prior cfp_private.period_history;
begin
 current_doc:=cfp_private.period_doc(e,k);
 select * into prior from cfp_private.period_history where event_id=e and scope=k order by rev desc limit 1;
 if prior.doc-'ideal'-'review' is distinct from current_doc then
  insert into cfp_private.period_history(event_id,scope,rev,doc) values(e,k,coalesce(prior.rev,0)+1,current_doc);
 end if;
end $$;
revoke all on function cfp_private.ideal_v1(jsonb,text),cfp_private.attach_ideal() from public,anon,authenticated;
