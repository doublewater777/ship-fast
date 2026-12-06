import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { getStatsData, jsonResponse } from "../../lib/radar-service.js";

export const Route = createFileRoute("/api/stats")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const country = (
          url.searchParams.get("country") ||
          (env as any).DEFAULT_COUNTRY ||
          "US"
        ).toUpperCase();
        const data = await getStatsData(env, country);
        return jsonResponse(data);
      },
    },
  },
});
