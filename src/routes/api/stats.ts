import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { getStatsData, withRadarApiHandler } from "../../lib/radar-service.js";

export const Route = createFileRoute("/api/stats")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        return withRadarApiHandler(
          env,
          (resolved) => {
            const country = (
              url.searchParams.get("country") ||
              (resolved as any).DEFAULT_COUNTRY ||
              "US"
            ).toUpperCase();
            return getStatsData(resolved, country);
          },
          300
        );
      },
    },
  },
});
