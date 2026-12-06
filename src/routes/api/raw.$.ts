import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { handleRawObject, jsonResponse } from "../../lib/radar-service.js";

export const Route = createFileRoute("/api/raw/$")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const splat = String((params as any)._splat || "");
        const parts = splat.split("/").filter(Boolean);
        if (parts.length !== 3) {
          return jsonResponse({ error: `Invalid raw path: ${splat}` }, 400);
        }
        const [kindGroup, entityId, subKind] = parts;
        const url = new URL(request.url);
        const country = (
          url.searchParams.get("country") ||
          (env as any).DEFAULT_COUNTRY ||
          "US"
        ).toUpperCase();
        return handleRawObject(
          env,
          kindGroup.toLowerCase(),
          entityId,
          subKind.toLowerCase(),
          country
        );
      },
    },
  },
});
