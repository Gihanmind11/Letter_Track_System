// The service-role key stays inside the Edge Function; app authorization is
// enforced by handler.mjs before it accesses database rows.
const unavailable = () => Response.json({ error: "database_runtime_unavailable" }, { status: 503, headers: { "cache-control": "no-store" } });

// Returns a Web Request handler for Deno.serve. Database requests are restricted
// to this project and to its REST and Storage APIs.
export function serveSite(handler, { createClient, env, fetch: transport = globalThis.fetch }) {
  return async (request) => {
    try {
      const origin = new URL(env("SUPABASE_URL"));
      const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY");
      if (!["http:", "https:"].includes(origin.protocol) || origin.username || origin.password || origin.search || origin.hash || origin.pathname !== "/" || typeof serviceKey !== "string" || !serviceKey.trim()) return unavailable();
      const routedFetch = async (input, init) => {
        const outgoing = new Request(input, init);
        const url = new URL(outgoing.url);
        if (url.origin !== origin.origin || url.username || url.password || url.hash || /[%\\]/.test(url.pathname) ||
            !(url.pathname === "/rest/v1" || url.pathname.startsWith("/rest/v1/") ||
              url.pathname === "/storage/v1" || url.pathname.startsWith("/storage/v1/"))) throw Error("database_runtime_unavailable");
        const headers = new Headers(outgoing.headers);
        headers.delete("x-qsites-origin");
        headers.delete("cookie");
        headers.set("apikey", serviceKey);
        headers.set("authorization", `Bearer ${serviceKey}`);
        const result = await transport(new Request(outgoing, { headers, redirect: "manual", credentials: "omit" }));
        if (result.status >= 300 && result.status < 400) {
          await result.body?.cancel();
          throw Error("database_runtime_unavailable");
        }
        return result;
      };
      const supabase = createClient(origin.origin, serviceKey, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        global: { fetch: routedFetch },
      });
      const headers = new Headers(request.headers);
      for (const name of ["x-qsites-origin", "authorization", "cookie", "apikey"]) headers.delete(name);
      return await handler({ request: new Request(request, { headers }), supabase });
    } catch {
      // Never log raw provider errors, request URLs or credentials.
      return unavailable();
    }
  };
}
