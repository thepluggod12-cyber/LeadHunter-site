import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import Stripe from "stripe";
import { customerId, eligibleForTrial, entitlement, requireTestConfiguration, validatePrice } from "../supabase/functions/_shared/billing.mjs";

const prices = { starter: "price_starter", pro: "price_pro", pro_plus: "price_pro_plus", agency: "price_agency" };

test("only correctly configured test-mode monthly USD prices are accepted", () => {
  requireTestConfiguration("sk_test_example", prices, "https://example.test/LeadHunter/");
  assert.throws(() => requireTestConfiguration("sk_live_example", prices, "https://example.test/"));
  assert.throws(() => requireTestConfiguration("sk_test_example", prices, "https://example.test/?next=evil"));
  const valid = { livemode: false, active: true, currency: "usd", unit_amount: 1900, type: "recurring", recurring: { interval: "month", interval_count: 1, trial_period_days: null } };
  assert.doesNotThrow(() => validatePrice(valid, "starter"));
  assert.throws(() => validatePrice({ ...valid, unit_amount: 1901 }, "starter"));
  assert.throws(() => validatePrice({ ...valid, livemode: true }, "starter"));
  assert.throws(() => validatePrice({ ...valid, recurring: { ...valid.recurring, trial_period_days: 7 } }, "starter"));
  assert.throws(() => validatePrice({ ...valid, recurring: { interval: "month", interval_count: 1 } }, "starter"));
  for (const [plan, cents] of [["pro", 4900], ["pro_plus", 7500], ["agency", 9900]]) {
    assert.doesNotThrow(() => validatePrice({ ...valid, unit_amount: cents }, plan));
    assert.throws(() => validatePrice({ ...valid, unit_amount: cents - 1 }, plan));
  }
});

test("only a single recognized active or trialing subscription grants a paid plan", () => {
  const subscription = {
    id: "sub_one", status: "active",
    items: { data: [{ price: { id: prices.pro }, current_period_start: 100, current_period_end: 200 }] },
  };
  assert.equal(entitlement([subscription], prices).plan, "pro");
  assert.equal(entitlement([{ ...subscription, status: "trialing" }], prices).status, "trialing");
  assert.equal(entitlement([{ ...subscription, status: "trialing" }], prices).plan, "pro");
  assert.equal(entitlement([{ ...subscription, status: "past_due" }], prices).plan, "free");
  assert.equal(entitlement([subscription, subscription], prices).plan, "free");
  assert.equal(entitlement([subscription, { ...subscription, status: "trialing" }], prices).plan, "free");
  assert.equal(entitlement([{ ...subscription, items: { data: [{ price: { id: "price_unknown" } }] } }], prices).plan, "free");
  assert.equal(customerId({ data: { object: { customer: { id: "cus_one" } } } }), "cus_one");
});

test("trial eligibility is retained across cancellation and fails closed on unknown history", () => {
  assert.equal(eligibleForTrial([]), true);
  assert.equal(eligibleForTrial([{ status: "canceled", trial_start: null }]), true);
  assert.equal(eligibleForTrial([{ status: "canceled", trial_start: 100 }]), false);
  assert.equal(eligibleForTrial([{ status: "canceled", trial_start: null }, { status: "canceled", trial_start: 100 }]), false);
  assert.throws(() => eligibleForTrial([{ status: "canceled" }]), /Cannot determine trial eligibility/);
});

test("Stripe rejects a forged webhook and accepts a valid raw-body signature", async () => {
  const stripe = new Stripe("sk_test_example");
  const secret = "whsec_example";
  const payload = JSON.stringify({ id: "evt_test", object: "event", livemode: false });
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest("hex");
  const header = `t=${timestamp},v1=${signature}`;
  assert.equal((await stripe.webhooks.constructEventAsync(payload, header, secret)).id, "evt_test");
  await assert.rejects(stripe.webhooks.constructEventAsync(`${payload} `, header, secret));
});

test("billing rows are private and webhook retries cannot overwrite a newer reconciliation", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema auth;
      grant usage on schema auth to anon, authenticated, service_role;
      create table auth.users (id uuid primary key, created_at timestamptz not null default now());
      create function auth.uid() returns uuid language sql stable
        as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      insert into auth.users (id) values ('00000000-0000-0000-0000-000000000001'),
        ('00000000-0000-0000-0000-000000000002');
    `);
    await db.exec(await readFile("supabase/migrations/20261130000002_billing.sql", "utf8"));
    await db.exec(`
      insert into public.billing_accounts (user_id, stripe_customer_id) values
        ('00000000-0000-0000-0000-000000000001', 'cus_first'),
        ('00000000-0000-0000-0000-000000000002', 'cus_second');
      set role authenticated;
      select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
    `);
    assert.deepEqual((await db.query("select stripe_customer_id from public.billing_accounts")).rows.map((row) => row.stripe_customer_id), ["cus_first"]);
    await assert.rejects(db.exec("update public.billing_accounts set plan = 'agency'"), /permission denied/);
    await assert.rejects(db.query("select public.billing_begin_sync('evt_fake', 'cus_first')"), /permission denied/);
    await db.exec("reset role; set role service_role");
    const first = (await db.query("select public.billing_begin_sync('evt_old', 'cus_first') as revision")).rows[0].revision;
    const second = (await db.query("select public.billing_begin_sync('evt_new', 'cus_first') as revision")).rows[0].revision;
    const finish = (event, revision, plan) => db.query(
      "select public.billing_finish_sync($1, 'cus_first', $2, $3, 'active', 'sub_one', '2026-01-01', '2026-02-01') as applied",
      [event, revision, plan],
    );
    assert.equal((await finish("evt_new", second, "pro")).rows[0].applied, true);
    assert.equal((await finish("evt_old", first, "starter")).rows[0].applied, false);
    assert.equal((await db.query("select public.billing_begin_sync('evt_new', 'cus_first') as revision")).rows[0].revision, 0);
    const retry = (await db.query("select public.billing_begin_sync('evt_old', 'cus_first') as revision")).rows[0].revision;
    assert.equal((await finish("evt_old", retry, "pro")).rows[0].applied, true);
    assert.equal((await db.query("select plan from public.billing_accounts where stripe_customer_id = 'cus_first'")).rows[0].plan, "pro");
    const claim = (plan, id) => db.query("select * from public.billing_claim_checkout('00000000-0000-0000-0000-000000000001', $1, $2)", [plan, id]);
    const one = (await claim("starter", "00000000-0000-0000-0000-000000000010")).rows[0];
    const two = (await claim("pro", "00000000-0000-0000-0000-000000000011")).rows[0];
    assert.equal(two.request_id, one.request_id);
    assert.equal(two.plan, "starter");
  } finally {
    await db.close();
  }
});

test("monthly search reservations preserve prior usage and enforce account limits", async () => {
  const db = new PGlite();
  const user = "00000000-0000-0000-0000-000000000001";
  const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth;
      create table auth.users (id uuid primary key, created_at timestamptz not null);
      create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
      insert into auth.users values ('${user}', now() - interval '1 month');
    `);
    await db.exec(await readFile("supabase/migrations/20261130000002_billing.sql", "utf8"));
    await db.exec(await readFile("supabase/migrations/20261130000003_lead_allowances.sql", "utf8"));
    const updatedLimits = await readFile("supabase/migrations/20261130000005_update_search_allowances.sql", "utf8");
    await assert.rejects(db.exec(updatedLimits), /Apply migration 20261130000004/);
    await db.exec(`
      insert into public.search_requests (id, user_id, state, amount, expires_at) values
        ('${id(1)}', '${user}', 'completed', 30, now() + interval '1 minute'),
        ('${id(2)}', '${user}', 'completed', 0, now() + interval '1 minute'),
        ('${id(3)}', '${user}', 'released', 12, now() + interval '1 minute'),
        ('${id(4)}', '${user}', 'pending', 20, now() + interval '1 minute'),
        ('${id(5)}', '${user}', 'pending', 1, now() - interval '1 second');
    `);
    await db.exec(await readFile("supabase/migrations/20261130000004_monthly_search_allowances.sql", "utf8"));
    await db.exec(updatedLimits);
    await db.exec(await readFile("supabase/migrations/20261130000006_trial_search_allowances.sql", "utf8"));
    assert.deepEqual((await db.query("select amount from public.search_requests where id in ($1, $2) order by id", [id(1), id(2)])).rows.map((row) => row.amount), [30, 0]);
    await db.exec("set role authenticated");
    await assert.rejects(db.query("select public.search_reserve($1, $2)", [user, id(100)]), /permission denied/);
    await assert.rejects(db.query("select public.search_finish($1, $2, true)", [user, id(100)]), /permission denied/);
    await db.exec("reset role; set role service_role");
    const reserve = async (n) => (await db.query("select public.search_reserve($1, $2) as result", [user, id(n)])).rows[0].result;
    const finish = async (n, success) => (await db.query("select public.search_finish($1, $2, $3) as result", [user, id(n), success])).rows[0].result;
    assert.equal((await reserve(6)).used, 4);
    assert.equal(await finish(6, false), true);
    assert.equal((await reserve(7)).used, 4);
    assert.equal(await finish(7, true), true);
    assert.equal(await finish(7, false), false);
    assert.equal((await reserve(8)).used, 5);
    await db.exec("reset role");
    await db.exec(`update public.search_requests set expires_at = now() - interval '1 second' where id = '${id(8)}'`);
    await db.exec("set role service_role");
    assert.equal(await finish(8, true), false);
    const reservations = await Promise.all(Array.from({ length: 22 }, (_, n) => reserve(n + 10)));
    assert.equal(reservations.filter((result) => result.reserved).length, 21);
    assert.equal(reservations.filter((result) => !result.reserved).length, 1);
    await db.exec("reset role");
    await db.exec(`insert into public.billing_accounts (user_id, stripe_customer_id, plan, subscription_status, period_start, period_end)
      values ('${user}', 'cus_test', 'pro_plus', 'active', now() - interval '1 day', now() + interval '1 month')`);
    await db.exec("set role service_role");
    for (const [index, [plan, limit]] of [["starter", 100], ["pro", 250], ["pro_plus", 500], ["agency", 750]].entries()) {
      await db.query("update public.billing_accounts set plan = $1 where user_id = $2", [plan, user]);
      const paid = await reserve(40 + index);
      assert.equal(paid.limit, limit);
      assert.equal(paid.reserved, true);
      assert.equal(await finish(40 + index, false), true);
    }
    await db.query("update public.billing_accounts set plan = 'starter', subscription_status = 'trialing' where user_id = $1", [user]);
    assert.equal((await reserve(44)).limit, 100);
    assert.equal(await finish(44, false), true);
    await db.query("update public.billing_accounts set period_end = now() - interval '1 second' where user_id = $1", [user]);
    await assert.rejects(reserve(45), /BILLING_PERIOD_UNAVAILABLE/);
    await db.query("update public.billing_accounts set subscription_status = 'active', period_end = now() + interval '1 month' where user_id = $1", [user]);
    await db.exec("reset role");
    await db.exec(`insert into public.search_requests (id, user_id, state)
      select md5('starter-used-' || n)::uuid, '${user}', 'completed' from generate_series(1, 75) as n;
      update public.billing_accounts set plan = 'starter'`);
    await db.exec("set role service_role");
    const capped = await reserve(50);
    assert.equal(capped.limit, 100);
    assert.equal(capped.used, 100);
    assert.equal(capped.reserved, false);
    await db.exec("reset role");
    await db.exec("update public.billing_accounts set period_end = now() - interval '1 second'");
    await db.exec("set role service_role");
    await assert.rejects(reserve(51), /BILLING_PERIOD_UNAVAILABLE/);
  } finally {
    await db.close();
  }
});
