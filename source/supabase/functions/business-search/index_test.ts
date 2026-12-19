const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });

Deno.test({
  name: "unavailable local searches and rejected nationwide searches do not reserve quota",
  permissions: { env: true },
  async fn() {
    const originalFetch = globalThis.fetch;
    const originalServe = Deno.serve;
    const oldUrl = Deno.env.get("SUPABASE_URL");
    const oldKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    let handler: ((request: Request) => Promise<Response>) | undefined;
    const requests: string[] = [];
    Object.defineProperty(Deno, "serve", { configurable: true, value: (fn: typeof handler) => { handler = fn; } });
    Deno.env.set("SUPABASE_URL", "https://supabase.test");
    Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "test-service-key");
    globalThis.fetch = (input, init) => {
      const request = new Request(input, init);
      requests.push(new URL(request.url).pathname);
      if (new URL(request.url).pathname === "/auth/v1/user") return Promise.resolve(json({ id: "00000000-0000-0000-0000-000000000001" }));
      throw new Error("An unavailable search must not call a provider or reserve quota.");
    };
    try {
      await import("./index.ts");
      if (!handler) throw new Error("Search handler did not start.");
      const call = (coverage: "local" | "nationwide") => handler!(new Request("https://function.test", {
        method: "POST",
        headers: { authorization: "Bearer test-user-token", "content-type": "application/json" },
        body: JSON.stringify({ category: "Retail stores", profile: { coverage, country: "United States", origin: "Seattle", distance: 25, unit: "miles", resultLimit: 30 } }),
      }));
      const local = await call("local");
      if (local.status !== 503 || !(await local.json()).error.includes("currently unavailable")) throw new Error("Local search must report unavailability.");
      const national = await call("nationwide");
      if (national.status !== 400 || !(await national.json()).error.includes("Only local")) throw new Error("Nationwide search must be rejected.");
      if (requests.length !== 2 || requests.some((path) => path !== "/auth/v1/user")) throw new Error("Search used provider or quota.");
    } finally {
      globalThis.fetch = originalFetch;
      Object.defineProperty(Deno, "serve", { configurable: true, value: originalServe });
      if (oldUrl === undefined) Deno.env.delete("SUPABASE_URL"); else Deno.env.set("SUPABASE_URL", oldUrl);
      if (oldKey === undefined) Deno.env.delete("SUPABASE_SERVICE_ROLE_KEY"); else Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", oldKey);
    }
  },
});
