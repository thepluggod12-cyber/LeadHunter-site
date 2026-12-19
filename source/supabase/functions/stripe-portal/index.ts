import { configuration, authenticatedUser, cors, fail, response } from "../_shared/stripe-runtime.ts";

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (request.method !== "POST") return response({ error: "Method not allowed." }, 405);
  try {
    const { stripe, admin, returnUrl } = configuration();
    const user = await authenticatedUser(request, admin);
    if (!user) return response({ error: "Sign in to manage billing." }, 401);
    const { data, error } = await admin.from("billing_accounts").select("stripe_customer_id").eq("user_id", user.id).maybeSingle();
    if (error) throw error;
    if (!data) return response({ error: "No billing account exists yet." }, 404);
    const session = await stripe.billingPortal.sessions.create({ customer: data.stripe_customer_id, return_url: returnUrl.href });
    return response({ url: session.url });
  } catch (error) {
    return fail(error);
  }
});
