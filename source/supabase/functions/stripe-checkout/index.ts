import { configuration, authenticatedUser, cors, fail, listSubscriptions, response } from "../_shared/stripe-runtime.ts";
import { eligibleForTrial, PLANS, validatePrice } from "../_shared/billing.mjs";

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (request.method !== "POST") return response({ error: "Method not allowed." }, 405);
  try {
    const { stripe, admin, prices, returnUrl } = configuration();
    const user = await authenticatedUser(request, admin);
    if (!user) return response({ error: "Sign in to manage billing." }, 401);
    const body = await request.json();
    const plan = typeof body?.plan === "string" && Object.hasOwn(PLANS, body.plan) ? body.plan as keyof typeof prices : null;
    if (!plan) return response({ error: "Choose an available paid plan." }, 400);
    validatePrice(await stripe.prices.retrieve(prices[plan]), plan);

    const { data: existingAccount, error } = await admin.from("billing_accounts").select("stripe_customer_id").eq("user_id", user.id).maybeSingle();
    if (error) throw error;
    let account = existingAccount;
    if (!account) {
      const customer = await stripe.customers.create(
        { email: user.email, metadata: { supabase_user_id: user.id } },
        { idempotencyKey: `leadhunter-customer-${user.id}` },
      );
      const inserted = await admin.from("billing_accounts").insert({ user_id: user.id, stripe_customer_id: customer.id });
      if (inserted.error && inserted.error.code !== "23505") throw inserted.error;
      const result = await admin.from("billing_accounts").select("stripe_customer_id").eq("user_id", user.id).single();
      if (result.error) throw result.error;
      account = result.data;
    }
    const subscriptions = await listSubscriptions(stripe, account.stripe_customer_id);
    if (subscriptions.some((subscription) => !["canceled", "incomplete_expired"].includes(subscription.status))) {
      return response({ error: "A subscription already exists. Use Manage billing to change it." }, 409);
    }
    const trialEligible = eligibleForTrial(subscriptions);
    const claimed = await admin.rpc("billing_claim_checkout", {
      p_user_id: user.id, p_plan: plan, p_request_id: crypto.randomUUID(),
    });
    if (claimed.error) throw claimed.error;
    const intent = claimed.data;
    if (!intent || intent.plan !== plan) {
      return response({ error: "Another checkout is already open. Complete it or wait for it to expire." }, 409);
    }
    const success = new URL(returnUrl);
    success.searchParams.set("billing", "complete");
    const cancel = new URL(returnUrl);
    cancel.searchParams.set("billing", "cancelled");
    const session = await stripe.checkout.sessions.create({
      mode: "subscription", customer: account.stripe_customer_id,
      allowed_payment_method_types: ["card"], payment_method_collection: "always",
      line_items: [{ price: prices[plan], quantity: 1 }],
      ...(trialEligible ? { subscription_data: { trial_period_days: 7 } } : {}),
      success_url: success.href, cancel_url: cancel.href,
      client_reference_id: user.id,
      expires_at: Number(intent.stripe_expires_at),
    }, { idempotencyKey: `leadhunter-checkout-${intent.request_id}` });
    if (!session.url || session.livemode) throw new Error("Stripe returned an invalid test checkout.");
    return response({ url: session.url });
  } catch (error) {
    return fail(error);
  }
});
