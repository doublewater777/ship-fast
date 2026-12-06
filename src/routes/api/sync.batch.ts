import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { handleSyncBatch } from "../../lib/radar-service.js";

export const Route = createFileRoute("/api/sync/batch")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        return handleSyncBatch(request, env);
      },
    },
  },
});
