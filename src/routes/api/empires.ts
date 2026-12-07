import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import {
  getDeveloperEmpiresData,
  withRadarApiHandler,
} from "../../lib/radar-service.js";

export const Route = createFileRoute("/api/empires")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const sp = url.searchParams;
        return withRadarApiHandler(
          env,
          (resolved) =>
            getDeveloperEmpiresData(resolved, {
              country: sp.get("country") || (resolved as any).DEFAULT_COUNTRY || "US",
              min_apps: Number(sp.get("min_apps") || 2),
              limit: Number(sp.get("limit") || 60),
              q: sp.get("q") || "",
            }),
          300
        );
      },
    },
  },
});
