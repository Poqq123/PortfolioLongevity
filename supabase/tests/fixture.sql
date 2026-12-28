-- Only run in an empty, disposable local PostgreSQL test database.
create schema auth;
create role authenticated;
create role anon;
create table auth.users(id uuid primary key);
insert into auth.users values ('11111111-1111-1111-1111-111111111111'),('22222222-2222-2222-2222-222222222222');
create function auth.uid() returns uuid language sql stable as $$
  select current_setting('request.jwt.claim.sub',true)::uuid
$$;
grant usage on schema auth to authenticated;
