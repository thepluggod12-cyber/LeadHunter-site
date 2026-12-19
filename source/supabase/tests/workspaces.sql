begin;

create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(8);

insert into auth.users (id, aud, role, email)
values
  ('00000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 'first@example.test'),
  ('00000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 'second@example.test');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', true);

select is(
  public.save_workspace('{"prospects":[],"deletedSampleIds":[],"businessProfile":null}'::jsonb, 0),
  1::bigint,
  'an authenticated user can create a workspace'
);
select is((select count(*) from public.workspaces), 1::bigint, 'the owner can read their workspace');
select throws_ok(
  $$select public.save_workspace('{"prospects":[],"deletedSampleIds":[],"businessProfile":null}'::jsonb, 0)$$,
  'P0001', 'WORKSPACE_CONFLICT', 'a stale creation cannot overwrite a workspace'
);
select throws_ok(
  $$update public.workspaces set data = '{}'::jsonb$$,
  '42501', null, 'direct table updates are denied'
);

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', true);
select is((select count(*) from public.workspaces), 0::bigint, 'another account cannot read the first workspace');
select is(
  public.save_workspace('{"prospects":[],"deletedSampleIds":[],"businessProfile":null}'::jsonb, 0),
  1::bigint,
  'another account creates a separate workspace'
);
select is((select count(*) from public.workspaces), 1::bigint, 'the second account sees only its own workspace');

reset role;
set local role anon;
select throws_ok(
  $$select public.save_workspace('{"prospects":[],"deletedSampleIds":[],"businessProfile":null}'::jsonb, 0)$$,
  '42501', null, 'anonymous users cannot save workspaces'
);

select * from finish();
rollback;
