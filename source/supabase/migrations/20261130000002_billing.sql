create table public.billing_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  stripe_customer_id text not null unique,
  stripe_subscription_id text,
  plan text not null default 'free' check (plan in ('free', 'starter', 'pro', 'pro_plus', 'agency')),
  subscription_status text not null default 'none',
  period_start timestamptz,
  period_end timestamptz,
  sync_revision bigint not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.billing_accounts enable row level security;
create policy "Users can read their own billing account"
  on public.billing_accounts for select to authenticated using ((select auth.uid()) = user_id);
revoke all on public.billing_accounts from anon, authenticated;
grant select on public.billing_accounts to authenticated;
grant select, insert, update on public.billing_accounts to service_role;

create table public.billing_webhook_events (
  event_id text primary key,
  user_id uuid not null references public.billing_accounts(user_id) on delete cascade,
  processed boolean not null default false
);
alter table public.billing_webhook_events enable row level security;
revoke all on public.billing_webhook_events from anon, authenticated;

create table public.billing_checkout_intents (
  user_id uuid primary key references public.billing_accounts(user_id) on delete cascade,
  plan text not null check (plan in ('starter', 'pro', 'pro_plus', 'agency')),
  request_id uuid not null,
  stripe_expires_at bigint not null,
  lease_until timestamptz not null
);
alter table public.billing_checkout_intents enable row level security;
revoke all on public.billing_checkout_intents from anon, authenticated;

create function public.billing_claim_checkout(p_user_id uuid, p_plan text, p_request_id uuid)
returns public.billing_checkout_intents
language plpgsql security definer set search_path = ''
as $$
declare
  intent public.billing_checkout_intents;
begin
  insert into public.billing_checkout_intents (user_id, plan, request_id, stripe_expires_at, lease_until)
  values (p_user_id, p_plan, p_request_id, floor(extract(epoch from now()))::bigint + 1900, now() + interval '33 minutes')
  on conflict (user_id) do update
  set plan = excluded.plan, request_id = excluded.request_id,
      stripe_expires_at = excluded.stripe_expires_at, lease_until = excluded.lease_until
  where public.billing_checkout_intents.lease_until <= now();
  select * into intent from public.billing_checkout_intents where user_id = p_user_id;
  return intent;
end;
$$;

create function public.billing_begin_sync(p_event_id text, p_customer_id text)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  account_id uuid;
  event_owner uuid;
  complete boolean;
  revision bigint;
begin
  select user_id into account_id from public.billing_accounts
  where stripe_customer_id = p_customer_id for update;
  if account_id is null then raise exception 'Unknown billing customer'; end if;
  insert into public.billing_webhook_events (event_id, user_id)
  values (p_event_id, account_id) on conflict (event_id) do nothing;
  select user_id, processed into event_owner, complete from public.billing_webhook_events
  where event_id = p_event_id;
  if event_owner <> account_id then raise exception 'Billing event customer mismatch'; end if;
  if complete then return 0; end if;
  update public.billing_accounts set sync_revision = sync_revision + 1
  where user_id = account_id returning sync_revision into revision;
  return revision;
end;
$$;

create function public.billing_finish_sync(
  p_event_id text, p_customer_id text, p_revision bigint,
  p_plan text, p_status text, p_subscription_id text,
  p_period_start timestamptz, p_period_end timestamptz
) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  account_id uuid;
  revision bigint;
  complete boolean;
begin
  if p_plan <> 'free' and (p_period_start is null or p_period_end is null or p_period_end <= p_period_start) then
    raise exception 'Invalid billing period';
  end if;
  select user_id, sync_revision into account_id, revision from public.billing_accounts
  where stripe_customer_id = p_customer_id for update;
  if account_id is null then raise exception 'Unknown billing customer'; end if;
  select processed into complete from public.billing_webhook_events
  where event_id = p_event_id and user_id = account_id;
  if complete is null then raise exception 'Unknown billing event'; end if;
  if complete then return true; end if;
  if revision <> p_revision then return false; end if;
  update public.billing_accounts
  set plan = p_plan, subscription_status = p_status,
      stripe_subscription_id = p_subscription_id, period_start = p_period_start,
      period_end = p_period_end, updated_at = now()
  where user_id = account_id;
  update public.billing_webhook_events set processed = true where event_id = p_event_id;
  return true;
end;
$$;

revoke all on function public.billing_claim_checkout(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.billing_begin_sync(text, text) from public, anon, authenticated;
revoke all on function public.billing_finish_sync(text, text, bigint, text, text, text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.billing_claim_checkout(uuid, text, uuid) to service_role;
grant execute on function public.billing_begin_sync(text, text) to service_role;
grant execute on function public.billing_finish_sync(text, text, bigint, text, text, text, timestamptz, timestamptz) to service_role;

create table public.search_requests (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '90 seconds'),
  state text not null default 'pending' check (state in ('pending', 'completed', 'released'))
);
create index search_requests_user_created on public.search_requests (user_id, created_at);
alter table public.search_requests enable row level security;
revoke all on public.search_requests from public, anon, authenticated;

create function public.search_reserve(p_user_id uuid, p_request_id uuid)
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
begin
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
  select count(*) into used from public.search_requests
    where user_id = p_user_id and created_at >= period_start and created_at < period_end
      and state in ('pending', 'completed');
  if used >= allowance then
    return jsonb_build_object('reserved', false, 'limit', allowance, 'used', used, 'reset_at', period_end);
  end if;
  insert into public.search_requests (id, user_id) values (p_request_id, p_user_id);
  return jsonb_build_object('reserved', true, 'limit', allowance, 'used', used + 1, 'reset_at', period_end);
end;
$$;

create function public.search_finish(p_user_id uuid, p_request_id uuid, p_success boolean)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  finished uuid;
begin
  perform 1 from auth.users where id = p_user_id for update;
  update public.search_requests
  set state = case when p_success and expires_at > now() then 'completed' else 'released' end
  where id = p_request_id and user_id = p_user_id and state = 'pending'
  returning id into finished;
  return finished is not null and (not p_success or exists (
    select 1 from public.search_requests where id = finished and state = 'completed'
  ));
end;
$$;

revoke all on function public.search_reserve(uuid, uuid) from public, anon, authenticated;
revoke all on function public.search_finish(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.search_reserve(uuid, uuid) to service_role;
grant execute on function public.search_finish(uuid, uuid, boolean) to service_role;
