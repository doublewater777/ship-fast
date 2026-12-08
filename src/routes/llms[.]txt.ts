import { createFileRoute } from "@tanstack/react-router";
import { buildLlmsTxtResponse } from "../lib/mcp-server.js";

export const Route = createFileRoute("/llms.txt")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const origin = new URL(request.url).origin;
        return buildLlmsTxtResponse(origin);
      },
    },
  },
});
