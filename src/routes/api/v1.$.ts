import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { handleOpenApiHttpRequest } from "../../lib/mcp-server.js";

export const Route = createFileRoute("/api/v1/$")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => handleOpenApiHttpRequest(request, env, ""),
      GET: async ({ request, params }) => {
        const splat = String((params as any)._splat || "");
        return handleOpenApiHttpRequest(request, env, splat);
      },
      POST: async ({ request, params }) => {
        const splat = String((params as any)._splat || "");
        return handleOpenApiHttpRequest(request, env, splat);
      },
    },
  },
});
