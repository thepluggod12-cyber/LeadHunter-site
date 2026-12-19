create or replace function public.save_workspace(p_data jsonb, p_expected_version bigint)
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
     or (p_data ? 'territories' and jsonb_typeof(p_data->'territories') is distinct from 'array')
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
      and (not (data ? 'territories') or p_data ? 'territories')
    returning version into new_version;
  end if;
  if new_version is null then
    if not (p_data ? 'territories') and exists (
      select 1 from public.workspaces
      where owner_id = current_user_id and version = p_expected_version and data ? 'territories'
    ) then
      raise exception 'This app version cannot save territories. Update the app before saving.' using errcode = '22023';
    end if;
    raise exception 'WORKSPACE_CONFLICT' using errcode = 'P0001';
  end if;
  return new_version;
end;
$$;
