import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import {
  getTrackCompetitorArenaData,
  jsonResponse,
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
        const data = await getTrackCompetitorArenaData(env, keyword, {
          country: sp.get("country") || (env as any).DEFAULT_COUNTRY || "US",
          days: Number(sp.get("days") || 30),
        });
        if (!data) {
          return jsonResponse({ error: `Keyword not found: ${keyword}` }, 404);
        }
        return jsonResponse(data);
      },
    },
  },
});
