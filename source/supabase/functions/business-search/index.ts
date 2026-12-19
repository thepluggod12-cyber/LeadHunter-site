import { authenticatedUser, cors, response, supabaseAdmin } from "../_shared/stripe-runtime.ts";
import { findOSMBusinesses, parseSearch } from "../_shared/business-search.ts";

const localBusinessSearchAvailable = false;

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (request.method !== "POST") return response({ error: "Method not allowed." }, 405);
  try {
    const admin = supabaseAdmin();
    const user = await authenticatedUser(request, admin);
    if (!user) return response({ error: "Sign in to search." }, 401);
    let input: ReturnType<typeof parseSearch>;
    try { input = parseSearch(await request.json()); } catch { input = null; }
    if (!input) return response({ error: "Invalid search settings." }, 400);
    if (input.profile.coverage !== "local") return response({ error: "Only local business search is supported." }, 400);
    if (!localBusinessSearchAvailable) return response({ error: "Local business search is currently unavailable." }, 503);

    const requestId = crypto.randomUUID();
    const reservation = await admin.rpc("search_reserve", { p_user_id: user.id, p_request_id: requestId });
    if (reservation.error) throw reservation.error;
    if (!reservation.data?.reserved) {
      return response({ error: "Your monthly lead searches are used or reserved. Wait for in-progress searches or try again after the allowance resets.", quota: reservation.data }, 429);
    }

    let result: Awaited<ReturnType<typeof findOSMBusinesses>>;
    try {
      result = await findOSMBusinesses(input.category, input.profile, AbortSignal.timeout(25000));
    } catch (error) {
      const released = await admin.rpc("search_finish", { p_user_id: user.id, p_request_id: requestId, p_success: false });
      if (released.error || !released.data) console.error("Could not release search reservation:", released.error);
      console.error("Business search failed:", error instanceof Error ? error.message : "unknown error");
      return response({ error: "The public business search service is unavailable. Please try again later." }, 503);
    }
    const finished = await admin.rpc("search_finish", { p_user_id: user.id, p_request_id: requestId, p_success: true });
    if (finished.error || !finished.data) throw finished.error ?? new Error("Search reservation expired.");
    return response({ ...result, quota: reservation.data });
  } catch (error) {
    console.error("Search request failed:", error instanceof Error ? error.message : JSON.stringify(error));
    return response({ error: "Search is unavailable. Please try again later." }, 503);
  }
});
