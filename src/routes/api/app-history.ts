import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { getAppTrajectoryDetail, jsonResponse } from "../../lib/radar-service.js";

export const Route = createFileRoute("/api/app-history")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const sp = url.searchParams;
        const appId = sp.get("app_id") || "";
        if (!appId.trim()) {
          return jsonResponse({ error: "Missing app_id parameter" }, 400);
        }
        const detail = await getAppTrajectoryDetail(env, appId, {
          country: sp.get("country") || (env as any).DEFAULT_COUNTRY || "US",
          days: Number(sp.get("days") || 30),
        });
        if (!detail) {
          return jsonResponse({ error: `App not found: ${appId}` }, 404);
        }
        return jsonResponse(detail);
      },
    },
  },
});
