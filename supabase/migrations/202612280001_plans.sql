begin;
create table public.longview_plans (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  plan_id text not null check (length(plan_id) between 1 and 128),
  revision integer not null default 1 check (revision > 0),
  updated_at timestamptz not null default now(),
  payload jsonb,
  primary key(owner_id,plan_id),
  constraint valid_plan check (payload is null or (
    jsonb_typeof(payload)='object' and payload ?& array['version','plan']
    and payload->>'version'='2' and payload->'plan'->>'id' is not distinct from plan_id
    and octet_length(payload::text) <= 100000
  ))
);
alter table public.longview_plans enable row level security;
revoke all on public.longview_plans from public, anon, authenticated;
grant select, insert(plan_id,payload), update(payload) on public.longview_plans to authenticated;
create policy read_own on public.longview_plans for select to authenticated
  using ((select auth.uid()) = owner_id);
create policy create_own on public.longview_plans for insert to authenticated
  with check ((select auth.uid()) = owner_id);
create policy change_own on public.longview_plans for update to authenticated
  using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);

-- A deleted plan retains only its opaque ID, owner, timestamp and revision.
create function public.longview_increment() returns trigger language plpgsql
security invoker set search_path = '' as $$
begin
  new.revision := old.revision + 1;
  new.updated_at := clock_timestamp();
  return new;
end
$$;
revoke execute on function public.longview_increment() from public, anon, authenticated;
create trigger increment_revision before update on public.longview_plans
  for each row execute function public.longview_increment();
commit;
