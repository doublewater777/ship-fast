import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import {
  getAcquisitionTargetsData,
  withRadarApiHandler,
} from "../../lib/radar-service.js";

export const Route = createFileRoute("/api/acquisitions")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const sp = url.searchParams;
        return withRadarApiHandler(
          env,
          (resolved) =>
            getAcquisitionTargetsData(resolved, {
              country: sp.get("country") || (resolved as any).DEFAULT_COUNTRY || "US",
              strategy: sp.get("strategy") || "ALL",
              category: sp.get("category") || "ALL",
              q: sp.get("q") || "",
              limit: Number(sp.get("limit") || 60),
            }),
          180
        );
      },
    },
  },
});
