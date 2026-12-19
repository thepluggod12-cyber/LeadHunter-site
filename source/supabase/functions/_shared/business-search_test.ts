import { findOSMBusinesses, parseSearch } from "./business-search.ts";

const profile = { coverage: "local", country: "United States", origin: "Seattle", distance: 25, unit: "miles", resultLimit: 5 };

Deno.test("search inputs are bounded and category tags cannot be supplied by callers", () => {
  if (!parseSearch({ category: "Retail stores", profile })) throw new Error("Valid search rejected.");
  if (parseSearch({ category: "shop&other=1", profile })) throw new Error("Unknown category accepted.");
  if (parseSearch({ category: "Retail stores", profile: { ...profile, resultLimit: 1000 } })) throw new Error("Invalid limit accepted.");
  if (parseSearch({ category: "Retail stores", profile: { ...profile, country: "x".repeat(101) } })) throw new Error("Oversized location accepted.");
});

Deno.test("search returns deduplicated same-country businesses and rejects provider failures", async () => {
  const search = parseSearch({ category: "Retail stores", profile });
  if (!search) throw new Error("Valid search rejected.");
  const originalFetch = globalThis.fetch;
  const seen: URL[] = [];
  globalThis.fetch = (input) => {
    const url = new URL(String(input));
    seen.push(url);
    const feature = (id: number, countrycode: string) => ({
      geometry: { coordinates: [-122.3, 47.6] },
      properties: { osm_type: "N", osm_id: id, osm_key: "shop", osm_value: "store", countrycode, name: "Shop", city: "Seattle" },
    });
    const features = url.pathname.endsWith("/reverse")
      ? [feature(1, "us"), feature(1, "us"), feature(2, "ca")]
      : [{ geometry: { coordinates: [-122.3, 47.6] }, properties: { countrycode: "us", name: "Seattle" } }];
    return Promise.resolve(new Response(JSON.stringify({ features }), { status: 200 }));
  };
  try {
    const result = await findOSMBusinesses(search.category, search.profile, AbortSignal.timeout(10000));
    if (result.businesses.length !== 1 || result.businesses[0].id !== "N/1") throw new Error("Unexpected business results.");
    if (seen.some((url) => url.hostname !== "photon.komoot.io")) throw new Error("Unexpected search provider.");
    globalThis.fetch = () => Promise.resolve(new Response("", { status: 503 }));
    try {
      await findOSMBusinesses(search.category, search.profile, AbortSignal.timeout(10000));
      throw new Error("Provider failure was not reported.");
    } catch (error) {
      if (!(error instanceof Error) || !error.message.includes("service is busy")) throw error;
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});
