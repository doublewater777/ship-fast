import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import {
  getTrackCompetitorArenaData,
  jsonResponse,
  withRadarApiHandler,
} from "../../lib/radar-service.js";

export const Route = createFileRoute("/api/track-arena")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const sp = url.searchParams;
        const keyword = sp.get("keyword") || "";
        if (!keyword.trim()) {
          return jsonResponse({ error: "Missing keyword parameter" }, 400);
        }
        return withRadarApiHandler(
          env,
          async (resolved) => {
            const data = await getTrackCompetitorArenaData(resolved, keyword, {
              country:
                sp.get("country") || (resolved as any).DEFAULT_COUNTRY || "US",
              days: Number(sp.get("days") || 30),
            });
            if (!data) {
              throw Object.assign(new Error(`Keyword not found: ${keyword}`), {
                httpStatus: 404,
              });
            }
            return data;
          },
          180
        );
      },
    },
  },
});
