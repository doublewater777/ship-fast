import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { getOpportunitiesData, jsonResponse } from "../../lib/radar-service.js";

export const Route = createFileRoute("/api/opportunities")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const sp = url.searchParams;
        const data = await getOpportunitiesData(env, {
          country: sp.get("country") || (env as any).DEFAULT_COUNTRY || "US",
          category: sp.get("category") || "ALL",
          signal_type: sp.get("signal_type") || "ALL",
          min_score: Number(sp.get("min_score") || 0),
          min_mrr: Number(sp.get("min_mrr") || 0),
          crowding: sp.get("crowding") || "all",
          replicability: sp.get("replicability") || "ALL",
          stage: sp.get("stage") || "SCANNED",
          cost_profile: sp.get("cost_profile") || "ALL",
          q: sp.get("q") || "",
          sort: sp.get("sort") || "score_desc",
        });
        return jsonResponse(data);
      },
    },
  },
});
