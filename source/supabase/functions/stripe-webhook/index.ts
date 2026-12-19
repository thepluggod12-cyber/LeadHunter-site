import Stripe from "npm:stripe@23.2.0";
import { configuration, fail, listSubscriptions, response } from "../_shared/stripe-runtime.ts";
import { customerId, entitlement, RECONCILE_EVENTS, validatePrice } from "../_shared/billing.mjs";

Deno.serve(async (request) => {
  if (request.method !== "POST") return response({ error: "Method not allowed." }, 405);
  try {
    const { stripe, admin, prices } = configuration();
    const webhookSecret = Deno.env.get("STRIPE_WEBHOOK_SECRET");
    if (!webhookSecret?.startsWith("whsec_")) throw new Error("The Stripe webhook signing secret is missing.");
    let event: Stripe.Event;
    try {
      event = await stripe.webhooks.constructEventAsync(
        await request.text(), request.headers.get("stripe-signature") ?? "",
        webhookSecret, undefined, Stripe.createSubtleCryptoProvider(),
      );
    } catch (error) {
      console.error("Stripe webhook signature verification failed:", error instanceof Error ? error.message : "unknown error");
      return response({ error: "Invalid webhook signature." }, 400);
    }
    if (event.livemode) return response({ error: "Live Stripe events are not accepted." }, 400);
    if (!RECONCILE_EVENTS.has(event.type)) return response({ received: true });
    const customer = customerId(event);
    if (!customer) throw new Error("Stripe event has no customer.");
    const account = await admin.from("billing_accounts").select("user_id").eq("stripe_customer_id", customer).maybeSingle();
    if (account.error) throw account.error;
    if (!account.data) {
      console.warn("Ignoring Stripe event for an unknown customer:", event.id);
      return response({ received: true });
    }
    const started = await admin.rpc("billing_begin_sync", { p_event_id: event.id, p_customer_id: customer });
    if (started.error) throw started.error;
    if (started.data === 0) return response({ received: true });
    let current = entitlement(await listSubscriptions(stripe, customer), prices);
    if (current.plan !== "free") {
      const price = await stripe.prices.retrieve(prices[current.plan as keyof typeof prices]);
      try {
        validatePrice(price, current.plan);
      } catch {
        console.error("Active subscription has an invalid configured price.");
        current = { plan: "free", status: "invalid_price", subscriptionId: null, start: null, end: null };
      }
    }
    const finished = await admin.rpc("billing_finish_sync", {
      p_event_id: event.id, p_customer_id: customer, p_revision: started.data,
      p_plan: current.plan, p_status: current.status, p_subscription_id: current.subscriptionId,
      p_period_start: current.start, p_period_end: current.end,
    });
    if (finished.error) throw finished.error;
    if (!finished.data) return response({ error: "Concurrent billing update; retry." }, 503);
    return response({ received: true });
  } catch (error) {
    return fail(error);
  }
});
