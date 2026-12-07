import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import {
  getOpportunityDetailData,
  jsonResponse,
  withRadarApiHandler,
} from "../../lib/radar-service.js";

export const Route = createFileRoute("/api/opportunity")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const kw = url.searchParams.get("keyword") || "";
        if (!kw.trim()) {
          return jsonResponse({ error: "Missing keyword" }, 400);
        }
        return withRadarApiHandler(
          env,
          async (resolved) => {
            const country = (
              url.searchParams.get("country") ||
              (resolved as any).DEFAULT_COUNTRY ||
              "US"
            ).toUpperCase();
            const detail = await getOpportunityDetailData(resolved, kw, country);
            if (!detail) {
              throw Object.assign(new Error(`Keyword not found: ${kw}`), {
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
