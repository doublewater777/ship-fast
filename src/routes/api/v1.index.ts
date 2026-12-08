import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { handleOpenApiHttpRequest } from "../../lib/mcp-server.js";

export const Route = createFileRoute("/api/v1/")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => handleOpenApiHttpRequest(request, env, "tools"),
      GET: async ({ request }) => handleOpenApiHttpRequest(request, env, "tools"),
    },
  },
});
