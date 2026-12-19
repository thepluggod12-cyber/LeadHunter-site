create table public.workspaces (
  owner_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  version bigint not null default 1 check (version > 0),
  updated_at timestamptz not null default now()
);

alter table public.workspaces enable row level security;

create policy "Users can read their own workspace"
  on public.workspaces for select to authenticated
  using ((select auth.uid()) = owner_id);

create policy "Users can insert their own workspace"
  on public.workspaces for insert to authenticated
  with check ((select auth.uid()) = owner_id);

create policy "Users can update their own workspace"
  on public.workspaces for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

revoke all on public.workspaces from anon, authenticated;
grant select on public.workspaces to authenticated;

create function public.save_workspace(p_data jsonb, p_expected_version bigint)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  new_version bigint;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object'
     or jsonb_typeof(p_data->'prospects') is distinct from 'array'
     or jsonb_typeof(p_data->'deletedSampleIds') is distinct from 'array'
     or not (p_data ? 'businessProfile')
     or pg_column_size(p_data) > 2097152
     or p_expected_version is null or p_expected_version < 0 then
    raise exception 'Invalid workspace data' using errcode = '22023';
  end if;
  if p_expected_version = 0 then
    insert into public.workspaces (owner_id, data)
    values (current_user_id, p_data)
    on conflict (owner_id) do nothing
    returning version into new_version;
  else
    update public.workspaces
    set data = p_data, version = version + 1, updated_at = now()
    where owner_id = current_user_id and version = p_expected_version
    returning version into new_version;
  end if;
  if new_version is null then
    raise exception 'WORKSPACE_CONFLICT' using errcode = 'P0001';
  end if;
  return new_version;
end;
$$;

revoke all on function public.save_workspace(jsonb, bigint) from public, anon;
grant execute on function public.save_workspace(jsonb, bigint) to authenticated;
