-- Serialize competing score/act changes within one pilot, before reading a projection.
create or replace function cfp_private.snapshot_period(e uuid,k text) returns void language plpgsql set search_path='' as $$
declare current_doc jsonb; prior cfp_private.period_history;
begin
 perform 1 from cfp_private.four_events where event_id=e and enabled for update;
 if not found then return; end if;
 current_doc:=cfp_private.period_doc(e,k);
 select * into prior from cfp_private.period_history where event_id=e and scope=k order by rev desc limit 1;
 if prior.doc-'ideal'-'review' is distinct from current_doc then
  insert into cfp_private.period_history(event_id,scope,rev,doc) values(e,k,coalesce(prior.rev,0)+1,current_doc);
 end if;
end $$;

-- A pilot may start with historical scores. Only establish their state now.
-- Do not backdate the snapshot or claim knowledge of older kickoffs.
create function cfp_private.seed_scores() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.enabled and (tg_op='INSERT' or not old.enabled) then
   insert into cfp_private.score_versions(event_id,mid,valid)
   select new.event_id,mid,true from cfp_private.sports(new.event_id);
 end if;
 return null;
end $$;
create trigger baseline_scores after insert or update of enabled on cfp_private.four_events
 for each row execute function cfp_private.seed_scores();
insert into cfp_private.score_versions(event_id,mid,valid)
 select e.event_id,s.mid,true from cfp_private.four_events e cross join lateral cfp_private.sports(e.event_id) s
 where e.enabled and not exists(select from cfp_private.score_versions v where v.event_id=e.event_id and v.mid=s.mid);
revoke all on function cfp_private.seed_scores() from public,anon,authenticated;

