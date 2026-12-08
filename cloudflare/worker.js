/**
 * Thin Worker facade delegating to shared `src/lib/radar-service.js`
 * (kept for direct standalone Worker testing & backwards compatibility).
 */
import {
  MCP_PROTOCOL_VERSION,
  MCP_RESOURCES,
  MCP_SERVER_INFO,
  MCP_TOOLS,
  buildLlmsTxtResponse,
  handleMcpJsonRpc,
  handleOpenApiHttpRequest,
} from "../src/lib/mcp-server.js";
import {
  captureSnapshotsAtEdge,
  checkWriteAuth,
  crossVerifyTrackAtEdge,
  enrichKeywordAtEdge,
  getAcquisitionTargetsData,
  getAnomaliesData,
  getAppTrajectoryDetail,
  getDeveloperEmpiresData,
  getMoversAndShakersData,
  getOpportunitiesData,
  getOpportunityDetailData,
  getStatsData,
  getTrackCompetitorArenaData,
  getWorkerHealthData,
  handleRawObject,
  handleSyncBatch,
  jsonResponse,
  patrolChartsAtEdge,
  refreshSingleAppSnapshotAtEdge,
  searchAppsData,
  syncAsaAtEdge,
} from "../src/lib/radar-service.js";

export default {
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") return jsonResponse({ ok: true });
    const url = new URL(request.url);
    const path = url.pathname;
    const country = (url.searchParams.get("country") || env.DEFAULT_COUNTRY || "US").toUpperCase();

    try {
      if (path === "/llms.txt" && request.method === "GET") {
        return buildLlmsTxtResponse(url.origin);
      }
      if (path === "/api/openapi.json") {
        return handleOpenApiHttpRequest(request, env, "openapi.json");
      }
      if (path === "/api/v1" || path === "/api/v1/") {
        return handleOpenApiHttpRequest(request, env, "tools");
      }
      if (path.startsWith("/api/v1/")) {
        return handleOpenApiHttpRequest(request, env, path.slice("/api/v1/".length));
      }
      if (path === "/api/mcp" && request.method === "GET") {
        return jsonResponse({
          ok: true,
          transport: "streamable-http-jsonrpc",
          protocolVersion: MCP_PROTOCOL_VERSION,
          serverInfo: MCP_SERVER_INFO,
          endpoint: `${url.origin}/api/mcp`,
          http_open_api: {
            auth_mode: "public_zero_token",
            token_required: false,
            base_url: `${url.origin}/api/v1`,
            tools_catalog_url: `${url.origin}/api/v1/tools`,
            openapi_spec_url: `${url.origin}/api/openapi.json`,
            agent_kit_url: `${url.origin}/api/v1/agent-kit?format=openai`,
          },
          tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
          resources: MCP_RESOURCES,
        });
      }
      if (path === "/api/mcp" && request.method === "POST") {
        const body = await request.json();
        const res = await handleMcpJsonRpc(body, env);
        if (res === null) return new Response(null, { status: 202 });
        return jsonResponse(res, 200);
      }
      if (path === "/api/health" && request.method === "GET") {
        const h = await getWorkerHealthData(env, country);
        return jsonResponse(h, h.ok ? 200 : 503);
      }
      if (path === "/api/stats" && request.method === "GET") {
        return jsonResponse(await getStatsData(env, country));
      }
      if (path === "/api/opportunities" && request.method === "GET") {
        const sp = url.searchParams;
        return jsonResponse(
          await getOpportunitiesData(env, {
            country,
            category: sp.get("category") || "ALL",
            signal_type: sp.get("signal_type") || "ALL",
            min_score: Number(sp.get("min_score") || 0),
            min_monthly_revenue: Number(
              sp.get("min_monthly_revenue") ?? sp.get("min_mrr") ?? 0
            ),
            min_subscription_mrr: Number(
              sp.get("min_subscription_mrr") || 0
            ),
            crowding: sp.get("crowding") || "all",
            replicability: sp.get("replicability") || "ALL",
            stage: sp.get("stage") || "SCANNED",
            cost_profile: sp.get("cost_profile") || "ALL",
            q: sp.get("q") || "",
            sort: sp.get("sort") || "score_desc",
          })
        );
      }
      if (path === "/api/opportunity" && request.method === "GET") {
        const kw = url.searchParams.get("keyword") || "";
        if (!kw.trim()) return jsonResponse({ error: "Missing keyword" }, 400);
        const detail = await getOpportunityDetailData(env, kw, country);
        if (!detail) return jsonResponse({ error: `Keyword not found: ${kw}` }, 404);
        return jsonResponse(detail);
      }
      if (path === "/api/movers" && request.method === "GET") {
        const sp = url.searchParams;
        return jsonResponse(
          await getMoversAndShakersData(env, {
            country,
            days: Number(sp.get("days") || 30),
            alert_type: sp.get("alert_type") || "ALL",
            category: sp.get("category") || "ALL",
            q: sp.get("q") || "",
            limit: Number(sp.get("limit") || 80),
          })
        );
      }
      if (path === "/api/anomalies" && request.method === "GET") {
        const sp = url.searchParams;
        return jsonResponse(
          await getAnomaliesData(env, {
            country,
            anomaly_type: sp.get("type") || sp.get("anomaly_type") || "ALL",
            severity: sp.get("severity") || "ALL",
            days: Number(sp.get("days") || 30),
            limit: Number(sp.get("limit") || 60),
          })
        );
      }
      if (path === "/api/empires" && request.method === "GET") {
        const sp = url.searchParams;
        return jsonResponse(
          await getDeveloperEmpiresData(env, {
            country,
            min_apps: Number(sp.get("min_apps") || 2),
            limit: Number(sp.get("limit") || 60),
            q: sp.get("q") || "",
          })
        );
      }
      if (path === "/api/apps" && request.method === "GET") {
        const sp = url.searchParams;
        const liveParam = (sp.get("live") || sp.get("live_fallback") || "").toLowerCase();
        const liveFallback =
          liveParam === "1" || liveParam === "true" || liveParam === "always"
            ? true
            : liveParam === "auto"
              ? "auto"
              : false;
        return jsonResponse(
          await searchAppsData(env, {
            country,
            q: sp.get("q") || "",
            category: sp.get("category") || "ALL",
            monetization: sp.get("monetization") || "ALL",
            signal: sp.get("signal") || "ALL",
            sort: sp.get("sort") || "relevance",
            limit: Number(sp.get("limit") || 30),
            live_fallback: liveFallback,
          })
        );
      }
      if (path === "/api/app-history" && request.method === "GET") {
        const aid = url.searchParams.get("app_id") || "";
        if (!aid.trim()) return jsonResponse({ error: "Missing app_id" }, 400);
        const detail = await getAppTrajectoryDetail(env, aid, {
          country,
          days: Number(url.searchParams.get("days") || 30),
        });
        if (!detail) return jsonResponse({ error: `App not found: ${aid}` }, 404);
        return jsonResponse(detail);
      }
      if (path === "/api/track-arena" && request.method === "GET") {
        const kw = url.searchParams.get("keyword") || "";
        if (!kw.trim()) return jsonResponse({ error: "Missing keyword" }, 400);
        const arena = await getTrackCompetitorArenaData(env, kw, {
          country,
          days: Number(url.searchParams.get("days") || 30),
        });
        if (!arena) return jsonResponse({ error: `Keyword not found: ${kw}` }, 404);
        return jsonResponse(arena);
      }
      if (path === "/api/acquisitions" && request.method === "GET") {
        const sp = url.searchParams;
        return jsonResponse(
          await getAcquisitionTargetsData(env, {
            country,
            strategy: sp.get("strategy") || "ALL",
            category: sp.get("category") || "ALL",
            q: sp.get("q") || "",
            limit: Number(sp.get("limit") || 60),
          })
        );
      }
      const rawMatch = path.match(/^\/api\/raw\/(app|keyword)\/([^/]+)\/([a-z0-9_]+)$/i);
      if (rawMatch && request.method === "GET") {
        return handleRawObject(env, rawMatch[1].toLowerCase(), rawMatch[2], rawMatch[3].toLowerCase(), country);
      }
      if (path === "/api/sync/batch" && request.method === "POST") {
        return handleSyncBatch(request, env);
      }
      if (path === "/api/scan/trigger" && request.method === "POST") {
        if (!checkWriteAuth(request, env)) {
          return jsonResponse({ started: false, message: "Unauthorized" }, 401);
        }
        const body = await request.json().catch(() => ({}));
        const mode = String(body.mode || "charts");
        let p;
        if (mode === "enrich_keyword" && body.keyword) {
          p = enrichKeywordAtEdge(env, body.keyword, country);
        } else if (mode === "cross_verify_track" && body.keyword) {
          const out = await crossVerifyTrackAtEdge(env, body.keyword, country);
          return jsonResponse({ started: true, is_running: false, result: out });
        } else if ((mode === "snapshot_app" || mode === "ingest_app") && body.app_id) {
          p = refreshSingleAppSnapshotAtEdge(env, String(body.app_id), country);
        } else if (mode === "asa_popularity") {
          const out = await syncAsaAtEdge(env, country, body.asa_credentials || {});
          return jsonResponse({ started: true, is_running: false, result: out });
        } else if (mode === "snapshots") {
          p = captureSnapshotsAtEdge(env, country, 800);
        } else {
          p = patrolChartsAtEdge(env, country);
        }
        if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(p);
        else await p;
        return jsonResponse({ started: true, is_running: false });
      }
      if (env.ASSETS && typeof env.ASSETS.fetch === "function") {
        return env.ASSETS.fetch(request);
      }
      return new Response("ShipFast TanStack Start Radar", { status: 200 });
    } catch (err) {
      return jsonResponse({ error: err instanceof Error ? err.message : String(err) }, 500);
    }
  },
  async scheduled(_event, env, ctx) {
    const p = captureSnapshotsAtEdge(env, env.DEFAULT_COUNTRY || "US", 800);
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(p);
    else await p;
  },
};
