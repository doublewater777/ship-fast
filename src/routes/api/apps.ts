import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import {
  searchAppsData,
  withRadarApiHandler,
} from "../../lib/radar-service.js";

export const Route = createFileRoute("/api/apps")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const sp = url.searchParams;
        const liveParam = (sp.get("live") || sp.get("live_fallback") || "").toLowerCase();
        const liveFallback =
          liveParam === "1" || liveParam === "true" || liveParam === "always"
            ? true
            : liveParam === "auto"
              ? "auto"
              : false;
        return withRadarApiHandler(
          env,
          async (resolved) =>
            searchAppsData(resolved, {
              country:
                sp.get("country") || (resolved as any).DEFAULT_COUNTRY || "US",
              q: sp.get("q") || "",
              category: sp.get("category") || "ALL",
              monetization: sp.get("monetization") || "ALL",
              signal: sp.get("signal") || "ALL",
              sort: sp.get("sort") || "relevance",
              limit: Number(sp.get("limit") || 30),
              live_fallback: liveFallback,
            }),
          liveFallback ? 30 : 120
        );
      },
    },
  },
});
