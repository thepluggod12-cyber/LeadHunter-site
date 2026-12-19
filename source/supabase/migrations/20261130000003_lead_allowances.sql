alter table public.search_requests add column amount integer not null default 1 check (amount between 0 and 30);

drop function public.search_reserve(uuid, uuid);
drop function public.search_finish(uuid, uuid, boolean);

create function public.search_reserve(p_user_id uuid, p_request_id uuid, p_requested integer)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  created timestamptz;
  account public.billing_accounts;
  period_start timestamptz;
  period_end timestamptz;
  months integer;
  anchor timestamp;
  current_utc timestamp := now() at time zone 'UTC';
  allowance integer := 25;
  used integer;
  granted integer;
begin
  if p_requested is null or p_requested < 1 or p_requested > 30 then
    raise exception 'Invalid lead reservation';
  end if;
  select created_at into created from auth.users where id = p_user_id for update;
  if created is null then raise exception 'Unknown account'; end if;
  select * into account from public.billing_accounts where user_id = p_user_id for update;
  if account.plan <> 'free' and account.subscription_status = 'active' then
    if account.period_start is null or account.period_end is null or
       account.period_start > now() or account.period_end <= now() then
      raise exception 'BILLING_PERIOD_UNAVAILABLE';
    end if;
    period_start := account.period_start;
    period_end := account.period_end;
    allowance := case account.plan when 'starter' then 250 when 'pro' then 1500
      when 'pro_plus' then 2500 when 'agency' then 5000 else 0 end;
    if allowance = 0 then raise exception 'BILLING_PLAN_UNAVAILABLE'; end if;
  else
    anchor := created at time zone 'UTC';
    months := (extract(year from current_utc)::integer - extract(year from anchor)::integer) * 12
      + extract(month from current_utc)::integer - extract(month from anchor)::integer;
    if anchor + make_interval(months => months) > current_utc then months := months - 1; end if;
    period_start := (anchor + make_interval(months => months)) at time zone 'UTC';
    period_end := (anchor + make_interval(months => months + 1)) at time zone 'UTC';
  end if;
  update public.search_requests set state = 'released'
    where user_id = p_user_id and state = 'pending' and expires_at <= now();
  select coalesce(sum(amount), 0)::integer into used from public.search_requests
    where user_id = p_user_id and created_at >= period_start and created_at < period_end
      and state in ('pending', 'completed');
  granted := least(p_requested, greatest(allowance - used, 0));
  if granted = 0 then
    return jsonb_build_object('reserved', false, 'limit', allowance, 'used', used, 'reset_at', period_end);
  end if;
  insert into public.search_requests (id, user_id, amount) values (p_request_id, p_user_id, granted);
  return jsonb_build_object('reserved', true, 'granted', granted, 'limit', allowance, 'used', used + granted, 'reset_at', period_end);
end;
$$;

create function public.search_finish(p_user_id uuid, p_request_id uuid, p_success boolean, p_actual integer)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  finished uuid;
begin
  if p_success is null or p_actual is null or p_actual < 0 or p_actual > 30 then
    raise exception 'Invalid lead result count';
  end if;
  perform 1 from auth.users where id = p_user_id for update;
  update public.search_requests
  set state = case when p_success and expires_at > now() then 'completed' else 'released' end,
      amount = case when p_success and expires_at > now() then p_actual else amount end
  where id = p_request_id and user_id = p_user_id and state = 'pending'
    and (not p_success or p_actual <= amount)
  returning id into finished;
  return finished is not null and (not p_success or exists (
    select 1 from public.search_requests where id = finished and state = 'completed'
  ));
end;
$$;

revoke all on function public.search_reserve(uuid, uuid, integer) from public, anon, authenticated;
revoke all on function public.search_finish(uuid, uuid, boolean, integer) from public, anon, authenticated;
grant execute on function public.search_reserve(uuid, uuid, integer) to service_role;
grant execute on function public.search_finish(uuid, uuid, boolean, integer) to service_role;
