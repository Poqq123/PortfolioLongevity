-- Disposable CI database only, with the auth API stubbed by fixture.sql.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into public.longview_plans(plan_id,payload) values('a','{"version":2,"plan":{"id":"a","name":"Synthetic"}}');
set local request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
do $$ begin
  if exists (select 1 from public.longview_plans) then raise exception 'foreign read'; end if;
  update public.longview_plans set payload=null where plan_id='a';
  if found then raise exception 'foreign update'; end if;
  begin
    delete from public.longview_plans;
    raise exception 'hard delete allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.longview_plans(owner_id,plan_id) values('11111111-1111-1111-1111-111111111111','forged');
    raise exception 'owner spoofing';
  exception when insufficient_privilege then null;
  end;
end $$;
insert into public.longview_plans(plan_id) values('a');
set local request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
do $$ begin
  if (select count(*) from public.longview_plans where payload is not null) <> 1 then raise exception 'missing own record'; end if;
  update public.longview_plans set payload=null where plan_id='a' and revision=1;
  if not found then raise exception 'update failed'; end if;
  update public.longview_plans set payload=null where plan_id='a' and revision=1;
  if found then raise exception 'stale write'; end if;
  if not exists (select 1 from public.longview_plans where revision=2 and payload is null) then raise exception 'missing tombstone'; end if;
end $$;
rollback;
