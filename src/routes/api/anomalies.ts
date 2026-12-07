import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import {
  classifyRadarError,
  getAnomaliesData,
  jsonResponse,
} from "../../lib/radar-service.js";

export const Route = createFileRoute("/api/anomalies")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const url = new URL(request.url);
          const sp = url.searchParams;
          const country = (
            sp.get("country") ||
            (env as any).DEFAULT_COUNTRY ||
            "US"
          ).toUpperCase();
          const data = await getAnomaliesData(env, {
            country,
            anomaly_type: sp.get("type") || sp.get("anomaly_type") || "ALL",
            severity: sp.get("severity") || "ALL",
            days: Number(sp.get("days") || 30),
            limit: Number(sp.get("limit") || 60),
          });
          return jsonResponse(data, 200, 120);
        } catch (err) {
          const diag = classifyRadarError(err);
          return jsonResponse(diag.body, diag.status, 0);
        }
      },
    },
  },
});
