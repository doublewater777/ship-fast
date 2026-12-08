import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { handleOpenApiHttpRequest } from "../../lib/mcp-server.js";

export const Route = createFileRoute("/api/openapi.json")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => handleOpenApiHttpRequest(request, env, "openapi.json"),
      GET: async ({ request }) => handleOpenApiHttpRequest(request, env, "openapi.json"),
    },
  },
});
