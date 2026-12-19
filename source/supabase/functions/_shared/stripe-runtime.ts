import Stripe from "npm:stripe@23.2.0";
import { createClient } from "npm:@supabase/supabase-js@2.119.2";
import { requireTestConfiguration } from "./billing.mjs";

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

export function configuration() {
  const stripeSecret = Deno.env.get("STRIPE_SECRET_KEY") ?? "";
  const prices = {
    starter: Deno.env.get("STRIPE_STARTER_PRICE_ID") ?? "",
    pro: Deno.env.get("STRIPE_PRO_PRICE_ID") ?? "",
    pro_plus: Deno.env.get("STRIPE_PRO_PLUS_PRICE_ID") ?? "",
    agency: Deno.env.get("STRIPE_AGENCY_PRICE_ID") ?? "",
  };
  const returnUrl = requireTestConfiguration(stripeSecret, prices, Deno.env.get("BILLING_RETURN_URL") ?? "");
  return {
    stripe: new Stripe(stripeSecret, { timeout: 10000, maxNetworkRetries: 1 }),
    admin: supabaseAdmin(),
    prices,
    returnUrl,
  };
}

export function supabaseAdmin() {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) throw new Error("Supabase server configuration is missing.");
  return createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function authenticatedUser(request: Request, admin: ReturnType<typeof supabaseAdmin>) {
  const header = request.headers.get("Authorization");
  if (!header?.startsWith("Bearer ")) return null;
  const { data, error } = await admin.auth.getUser(header.slice(7));
  return error ? null : data.user;
}

export async function listSubscriptions(stripe: Stripe, customer: string) {
  const subscriptions: Stripe.Subscription[] = [];
  let startingAfter: string | undefined;
  do {
    const page = await stripe.subscriptions.list({ customer, status: "all", limit: 100, starting_after: startingAfter });
    subscriptions.push(...page.data);
    if (!page.has_more) break;
    if (!page.data.length || subscriptions.length >= 1000) throw new Error("Too many subscriptions to reconcile safely.");
    startingAfter = page.data[page.data.length - 1].id;
  } while (true);
  return subscriptions;
}

export function fail(error: unknown) {
  console.error("Billing request failed:", error instanceof Error ? error.message : "unknown error");
  return response({ error: "Billing is unavailable. Try again later or contact support." }, 503);
}
