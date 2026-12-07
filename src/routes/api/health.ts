import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import {
  getWorkerHealthData,
  jsonResponse,
} from "../../lib/radar-service.js";

export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const country = (
          url.searchParams.get("country") ||
          (env as any).DEFAULT_COUNTRY ||
          "US"
        ).toUpperCase();
        const health = await getWorkerHealthData(env, country);
        return jsonResponse(health, health.ok ? 200 : 503, 0);
      },
    },
  },
});
