import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { getDeveloperEmpiresData, jsonResponse } from "../../lib/radar-service.js";

export const Route = createFileRoute("/api/empires")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const sp = url.searchParams;
        const data = await getDeveloperEmpiresData(env, {
          country: sp.get("country") || (env as any).DEFAULT_COUNTRY || "US",
          min_apps: Number(sp.get("min_apps") || 2),
          limit: Number(sp.get("limit") || 60),
          q: sp.get("q") || "",
        });
        return jsonResponse(data);
      },
    },
  },
});
