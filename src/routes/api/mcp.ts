import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import {
  MCP_PROTOCOL_VERSION,
  MCP_RESOURCES,
  MCP_SERVER_INFO,
  MCP_TOOLS,
  handleMcpJsonRpc,
} from "../../lib/mcp-server.js";

const CORS_HEADERS: Record<string, string> = {
  "Content-Type": "application/json; charset=utf-8",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Mcp-Session-Id",
  "Cache-Control": "no-store",
};

export const Route = createFileRoute("/api/mcp")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: CORS_HEADERS }),
      GET: async ({ request }) => {
        const origin = new URL(request.url).origin;
        return new Response(
          JSON.stringify(
            {
              ok: true,
              transport: "streamable-http-jsonrpc",
              protocolVersion: MCP_PROTOCOL_VERSION,
              serverInfo: MCP_SERVER_INFO,
              endpoint: `${origin}/api/mcp`,
              http_open_api: {
                auth_mode: "public_zero_token",
                token_required: false,
                base_url: `${origin}/api/v1`,
                tools_catalog_url: `${origin}/api/v1/tools`,
                openapi_spec_url: `${origin}/api/openapi.json`,
                agent_kit_url: `${origin}/api/v1/agent-kit?format=openai`,
              },
              tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
              resources: MCP_RESOURCES,
              client_config_example: {
                mcpServers: {
                  shipfast_remote: {
                    type: "http",
                    url: `${origin}/api/mcp`,
                  },
                },
              },
            },
            null,
            2
          ),
          { status: 200, headers: CORS_HEADERS }
        );
      },
      POST: async ({ request }) => {
        try {
          const payload = await request.json();
          if (Array.isArray(payload)) {
            const out: any[] = [];
            for (const msg of payload) {
              const res = await handleMcpJsonRpc(msg, env);
              if (res !== null) out.push(res);
            }
            if (out.length === 0) {
              return new Response(null, { status: 202, headers: CORS_HEADERS });
            }
            return new Response(JSON.stringify(out), { status: 200, headers: CORS_HEADERS });
          }
          const res = await handleMcpJsonRpc(payload, env);
          if (res === null) {
            return new Response(null, { status: 202, headers: CORS_HEADERS });
          }
          return new Response(JSON.stringify(res), { status: 200, headers: CORS_HEADERS });
        } catch (err: any) {
          return new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id: null,
              error: {
                code: -32700,
                message: `Parse error: ${String(err?.message || err)}`,
              },
            }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
      },
    },
  },
});
