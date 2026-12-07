import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import {
  getMoversAndShakersData,
  withRadarApiHandler,
} from "../../lib/radar-service.js";

export const Route = createFileRoute("/api/movers")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const sp = url.searchParams;
        return withRadarApiHandler(
          env,
          (resolved) =>
            getMoversAndShakersData(resolved, {
              country: sp.get("country") || (resolved as any).DEFAULT_COUNTRY || "US",
              days: Number(sp.get("days") || 30),
              alert_type: sp.get("alert_type") || "ALL",
              category: sp.get("category") || "ALL",
              q: sp.get("q") || "",
              limit: Number(sp.get("limit") || 80),
            }),
          180
        );
      },
    },
  },
});
