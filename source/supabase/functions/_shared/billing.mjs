export const PLANS = Object.freeze({
  starter: { cents: 1900, searches: 100 },
  pro: { cents: 4900, searches: 250 },
  pro_plus: { cents: 7500, searches: 500 },
  agency: { cents: 9900, searches: 750 },
});

export function requireTestConfiguration(secret, prices, returnUrl) {
  if (!secret?.startsWith("sk_test_")) throw new Error("A Stripe test-mode secret key is required.");
  if (Object.keys(PLANS).some((plan) => !prices[plan]?.startsWith("price_")) ||
      new Set(Object.values(prices)).size !== 4) throw new Error("Configure distinct Stripe test price IDs for all paid plans.");
  const url = new URL(returnUrl);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new Error("BILLING_RETURN_URL must be an HTTPS app URL without a query or fragment.");
  }
  return url;
}

export function validatePrice(price, plan) {
  const expected = PLANS[plan];
  if (!expected || !price || price.livemode || !price.active || price.currency !== "usd" ||
      price.unit_amount !== expected.cents || price.type !== "recurring" ||
      price.recurring?.interval !== "month" || price.recurring?.interval_count !== 1 ||
      price.recurring?.trial_period_days !== null) {
    throw new Error("The Stripe price does not match the selected monthly plan.");
  }
}

export function eligibleForTrial(subscriptions) {
  for (const subscription of subscriptions) {
    if (subscription.trial_start !== null && !Number.isSafeInteger(subscription.trial_start)) {
      throw new Error("Cannot determine trial eligibility.");
    }
  }
  return subscriptions.every((subscription) => subscription.trial_start === null);
}

export function entitlement(subscriptions, priceIds) {
  const live = subscriptions.filter((subscription) => subscription.status === "active" || subscription.status === "trialing");
  if (live.length !== 1) {
    return { plan: "free", status: live.length ? "multiple_subscriptions" : "inactive", subscriptionId: null, start: null, end: null };
  }
  const subscription = live[0];
  const items = subscription.items?.data;
  const item = items?.length === 1 ? items[0] : null;
  const plan = Object.keys(PLANS).find((name) => priceIds[name] === item?.price?.id);
  const start = item?.current_period_start ?? subscription.current_period_start;
  const end = item?.current_period_end ?? subscription.current_period_end;
  if (!plan || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end <= start) {
    return { plan: "free", status: "unrecognized_subscription", subscriptionId: null, start: null, end: null };
  }
  return {
    plan, status: subscription.status, subscriptionId: subscription.id,
    start: new Date(start * 1000).toISOString(), end: new Date(end * 1000).toISOString(),
  };
}

export function customerId(event) {
  const customer = event?.data?.object?.customer;
  return typeof customer === "string" ? customer : typeof customer?.id === "string" ? customer.id : null;
}

export const RECONCILE_EVENTS = new Set([
  "checkout.session.completed",
  "customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted",
  "customer.subscription.paused", "customer.subscription.resumed",
  "invoice.paid", "invoice.payment_failed", "invoice.payment_action_required",
]);
