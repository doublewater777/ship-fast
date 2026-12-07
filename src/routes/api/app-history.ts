import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import {
  getAppTrajectoryDetail,
  jsonResponse,
  withRadarApiHandler,
} from "../../lib/radar-service.js";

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
        return withRadarApiHandler(
          env,
          async (resolved) => {
            const detail = await getAppTrajectoryDetail(resolved, appId, {
              country:
                sp.get("country") || (resolved as any).DEFAULT_COUNTRY || "US",
              days: Number(sp.get("days") || 30),
            });
            if (!detail) {
              throw Object.assign(new Error(`App not found: ${appId}`), {
                httpStatus: 404,
              });
            }
            return detail;
          },
          180
        );
      },
    },
  },
});
