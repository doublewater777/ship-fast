import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import {
  getOpportunityDetailData,
  jsonResponse,
} from "../../lib/radar-service.js";

export const Route = createFileRoute("/api/opportunity")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const kw = url.searchParams.get("keyword") || "";
        const country = (
          url.searchParams.get("country") ||
          (env as any).DEFAULT_COUNTRY ||
          "US"
        ).toUpperCase();
        if (!kw.trim()) {
          return jsonResponse({ error: "Missing keyword" }, 400);
        }
        const detail = await getOpportunityDetailData(env, kw, country);
        if (!detail) {
          return jsonResponse({ error: `Keyword not found: ${kw}` }, 404);
        }
        return jsonResponse(detail);
      },
    },
  },
});
