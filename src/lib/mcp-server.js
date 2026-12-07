/**
 * ShipFast Opportunity Radar — Shared Model Context Protocol (MCP) Server Core
 *
 * Implements standard JSON-RPC 2.0 MCP (`2024-11-05` / `2025-03-26`) with zero external deps,
 * shared cleanly between:
 *   1. Local stdio MCP server (`scripts/shipfast_mcp.mjs` -> `npm run mcp`)
 *   2. Remote Streamable HTTP MCP endpoint (`POST /api/mcp` on Cloudflare Worker)
 *
 * Every tool output includes explicit 3-tier provenance, confidence metadata, and direct
 * official Apple verification links so agents and reviewers can verify every single claim.
 */

import {
  buildMethodologyPayload,
  CONFIDENCE_LEVELS,
  PROVENANCE_TIERS,
} from "./methodology-spec.js";
import {
  getAcquisitionTargetsData,
  getAnomaliesData,
  getAppTrajectoryDetail,
  getMoversAndShakersData,
  getOpportunitiesData,
  getOpportunityDetailData,
  getStatsData,
  getWorkerHealthData,
  searchAppsData,
} from "./radar-service.js";

export const MCP_SERVER_INFO = {
  name: "shipfast-opportunity-radar",
  version: "2.1.0",
  title: "ShipFast iOS Venture Intelligence MCP",
  description:
    "Auditable iOS App Store opportunity radar with Official Apple Search/Lookup/RSS/L5/Apple Ads data, transparent scoring formulas, 3-engine time-series anomalies, and direct Apple verification URLs.",
};

export const MCP_PROTOCOL_VERSION = "2024-11-05";

export const MCP_TOOLS = [
  {
    name: "shipfast_stats",
    description:
      "Get macro telemetry of the ShipFast iOS opportunity warehouse (scanned tracks, official Apple Ads coverage, L5 IAP coverage, snapshot dates, active anomalies, and provenance contract).",
    inputSchema: {
      type: "object",
      properties: {
        country: {
          type: "string",
          description: "2-letter App Store storefront code (default: US).",
          default: "US",
        },
      },
    },
  },
  {
    name: "shipfast_search_tracks",
    description:
      "Search, filter, and rank iOS subscription opportunity tracks with transparent win score breakdown, S/A/B/D replicability grade, official Apple Ads Search Popularity (SP 1-100), and Top-5 MRR range + confidence.",
    inputSchema: {
      type: "object",
      properties: {
        q: { type: "string", description: "Optional keyword/app substring search." },
        category: {
          type: "string",
          description:
            "Optional App Store category (Utilities, Productivity, Photo & Video, Health & Fitness, Lifestyle, or ALL).",
        },
        grade: {
          type: "string",
          enum: ["ALL", "SA", "S", "A", "B", "D"],
          description: "Replicability traffic-light filter (SA = S+A green-light tracks).",
        },
        min_score: { type: "number", description: "Minimum win score (0-100)." },
        min_monthly_revenue: {
          type: "number",
          description: "Minimum estimated Top-5 total monthly revenue (subscription MRR + one-time monthly revenue, USD).",
        },
        min_mrr: {
          type: "number",
          description: "Legacy alias for min_monthly_revenue (USD).",
        },
        sort: {
          type: "string",
          enum: [
            "score_desc",
            "replicability_desc",
            "asa_desc",
            "total_revenue_desc",
            "subscription_mrr_desc",
            "mrr_desc",
            "downloads_desc",
            "pain_desc",
            "rising_desc",
            "median_ratings_asc",
          ],
          description: "Sort order (default: score_desc).",
        },
        limit: {
          type: "integer",
          description: "Max tracks to return (1-50, default: 15).",
          default: 15,
        },
        country: { type: "string", default: "US" },
      },
    },
  },
  {
    name: "shipfast_inspect_track",
    description:
      "Deep-dive audit of a single iOS keyword track: exact 4-dimension win score breakdown, replicability formula inputs, Top-5 competitors with official Apple Storefront + Lookup + RSS verification URLs, L5 IAP tiers, MRR confidence, and verbatim 1-2 star pain reviews.",
    inputSchema: {
      type: "object",
      required: ["keyword"],
      properties: {
        keyword: {
          type: "string",
          description: "Exact track keyword (e.g. 'time card calculator', 'guitar tuner', 'teleprompter').",
        },
        country: { type: "string", default: "US" },
      },
    },
  },
  {
    name: "shipfast_audit_methodology",
    description:
      "Return the complete glass-box methodology specification: L1-L5 + Official Apple Ads data lineage, confidence rubric, verbatim scoring/attribution/revenue formulas, and known blind spots so reviewers can audit and critique the pipeline.",
    inputSchema: {
      type: "object",
      properties: {
        country: { type: "string", default: "US" },
      },
    },
  },
  {
    name: "shipfast_anomalies",
    description:
      "Query the P2 3-Engine Time-Series Anomaly Ledger (DARK_HORSE_BREAKOUT, PRICE_CHANGE, REVIEW_CRASH_SPIKE) with real multi-day snapshot dates, before/after deltas, and Apple verification links.",
    inputSchema: {
      type: "object",
      properties: {
        anomaly_type: {
          type: "string",
          enum: ["ALL", "DARK_HORSE_BREAKOUT", "PRICE_CHANGE", "REVIEW_CRASH_SPIKE"],
          default: "ALL",
        },
        severity: {
          type: "string",
          enum: ["ALL", "CRITICAL", "HIGH", "MEDIUM"],
          default: "ALL",
        },
        days: { type: "integer", default: 30 },
        limit: { type: "integer", default: 25 },
        country: { type: "string", default: "US" },
      },
    },
  },
  {
    name: "shipfast_movers",
    description:
      "Get multi-day Movers & Shakers (rating surge velocity, category chart jumps, newcomer breakouts) computed from real app_snapshots history.",
    inputSchema: {
      type: "object",
      properties: {
        days: { type: "integer", enum: [7, 14, 30], default: 30 },
        alert_type: {
          type: "string",
          enum: ["ALL", "rating_surge", "chart_jump", "new_rocket", "aso_jump"],
          default: "ALL",
        },
        limit: { type: "integer", default: 20 },
        country: { type: "string", default: "US" },
      },
    },
  },
  {
    name: "shipfast_acquisitions",
    description:
      "Find distressed cash-cow iOS apps (stale >=150d or rating bleed <4.25 stars with proven monetization) for micro-PE buyout (1.8-2.9x ARR) or ASA brand-keyword conquest.",
    inputSchema: {
      type: "object",
      properties: {
        strategy: {
          type: "string",
          enum: ["all", "buyout", "snipe", "abandoned", "rating_bleed"],
          default: "all",
        },
        limit: { type: "integer", default: 20 },
        country: { type: "string", default: "US" },
      },
    },
  },
  {
    name: "shipfast_search_apps",
    description:
      "Search all 5,614+ indexed iOS apps in D1 by Name, Developer, App ID, Bundle ID, or App Store URL, with optional live Apple App Store fallback for unindexed apps. Returns L5 IAP tiers, strictly separated Subscription MRR vs One-Time Revenue, ranked tracks, and direct Apple verification URLs.",
    inputSchema: {
      type: "object",
      properties: {
        q: { type: "string", description: "App name, developer, numeric App ID, Bundle ID, or App Store URL." },
        category: { type: "string", default: "ALL" },
        monetization: {
          type: "string",
          enum: ["ALL", "l5_iap", "subscription", "paid", "free"],
          default: "ALL",
        },
        signal: {
          type: "string",
          enum: ["ALL", "rising_star", "vulnerable", "charted", "multi_studio"],
          default: "ALL",
        },
        sort: {
          type: "string",
          enum: ["relevance", "revenue_desc", "subscription_mrr_desc", "ratings_desc", "newest_desc", "stale_desc", "rating_asc"],
          default: "relevance",
        },
        live_fallback: { type: "boolean", default: true },
        limit: { type: "integer", default: 20 },
        country: { type: "string", default: "US" },
      },
    },
  },
  {
    name: "shipfast_app_trajectory",
    description:
      "Inspect a specific iOS app's 360° metadata, L5 IAP tiers, historical rating/rank snapshots, version milestones, 1-2 star pain reviews, and official Apple Lookup + RSS verification links (auto-hydrates unindexed App Store IDs live).",
    inputSchema: {
      type: "object",
      required: ["app_id"],
      properties: {
        app_id: { type: "string", description: "Numeric Apple App Store Track ID (e.g. '1468530190')." },
        days: { type: "integer", default: 30 },
        country: { type: "string", default: "US" },
      },
    },
  },
];

export const MCP_RESOURCES = [
  {
    uri: "shipfast://methodology",
    name: "ShipFast Methodology, Formulas & Known Blind Spots",
    description:
      "Complete auditable specification of data lineage (L1-L5 + Apple Ads API), confidence rubric, win score, replicability S/A/B/D, MRR funnel model, and known limitations.",
    mimeType: "application/json",
  },
  {
    uri: "shipfast://stats",
    name: "ShipFast Live Warehouse Telemetry",
    description:
      "Current counts of scanned tracks, official Apple Ads coverage, L5 IAP coverage, snapshot dates, and active anomalies.",
    mimeType: "application/json",
  },
];

function appVerifyLinks(appId, cc = "US") {
  const id = String(appId || "").trim();
  const lowCc = String(cc || "US").toLowerCase();
  if (!id) return {};
  return {
    apple_storefront: `https://apps.apple.com/${lowCc}/app/id${id}`,
    apple_itunes_lookup_api: `https://itunes.apple.com/lookup?id=${id}&country=${lowCc}`,
    apple_rss_reviews_json: `https://itunes.apple.com/${lowCc}/rss/customerreviews/id=${id}/sortBy=mostRecent/json`,
  };
}

function summarizeTrackConfidence(item) {
  const top5 = Array.isArray(item?.top_competitors)
    ? item.top_competitors.slice(0, 5)
    : Array.isArray(item?.competitors)
      ? item.competitors.slice(0, 5)
      : [];
  const l5Count = top5.filter(
    (c) =>
      c?.revenue_estimate?.price_source === "iap_tiers" ||
      c?.revenue_estimate?.price_source === "paid_upfront" ||
      (Array.isArray(c?.iap_tiers) && c.iap_tiers.length > 0)
  ).length;
  const benchCount = top5.filter(
    (c) => c?.revenue_estimate?.price_source === "category_benchmark"
  ).length;
  const revConfidence =
    l5Count >= 3 ? "high" : l5Count >= 1 || benchCount >= 2 ? "medium" : "low";
  return {
    official_asa_verified: item?.asa_popularity !== null && item?.asa_popularity !== undefined,
    top5_l5_real_iap_count: l5Count,
    top5_category_benchmark_count: benchCount,
    revenue_estimate_confidence: revConfidence,
    win_score_tier: "ai_rule_formula",
    replicability_tier: "ai_rule_formula",
  };
}

async function callMcpTool(name, args = {}, env) {
  const cc = String(args?.country || env?.DEFAULT_COUNTRY || "US").toUpperCase();

  if (name === "shipfast_stats") {
    const [stats, health] = await Promise.all([
      getStatsData(env, cc),
      getWorkerHealthData(env, cc),
    ]);
    return {
      provenance_contract: PROVENANCE_TIERS,
      country: cc,
      health,
      stats,
    };
  }

  if (name === "shipfast_audit_methodology") {
    const [stats, health] = await Promise.all([
      getStatsData(env, cc).catch(() => null),
      getWorkerHealthData(env, cc).catch(() => null),
    ]);
    return buildMethodologyPayload(stats, health);
  }

  if (name === "shipfast_search_tracks") {
    const limit = Math.max(1, Math.min(50, Number(args?.limit || 15)));
    const raw = await getOpportunitiesData(env, {
      country: cc,
      stage: "SCANNED",
      category: args?.category || "ALL",
      q: args?.q || "",
      min_score: Number(args?.min_score || 0),
      min_monthly_revenue: Number(args?.min_monthly_revenue ?? args?.min_mrr ?? 0),
      replicability: args?.grade || "ALL",
      sort: args?.sort || "score_desc",
    });
    const items = (raw.items || []).slice(0, limit).map((it) => ({
      keyword: it.keyword,
      category: it.category,
      depth: it.depth,
      official_asa_popularity: it.asa_popularity ?? null,
      official_asa_genre: it.asa_genre ?? null,
      win_score: it.opportunity_score,
      score_breakdown: it.score_breakdown,
      signals: it.signal_types,
      replicability: it.replicability
        ? {
            grade: it.replicability.grade,
            score: it.replicability.score,
            verdict: it.replicability.verdict_label,
            priority_disclaimer: it.replicability.priority_disclaimer,
            research_scorecard: it.replicability.research_scorecard,
            dominant_engine: it.replicability.dominant_engine,
            trap_warnings: it.replicability.trap_warnings,
          }
        : null,
      market_estimate: it.market_estimate,
      median_rating_count: it.median_rating_count,
      clone_stampede_count: it.clone_stampede_count,
      top5_missing_locale_avg: it.top5_missing_locale_avg,
      confidence_audit: summarizeTrackConfidence(it),
      top3_competitors: (it.top_competitors || []).slice(0, 3).map((c) => ({
        rank: c.search_rank,
        app_id: String(c.app_id),
        name: c.name,
        rating: c.rating,
        rating_count: c.rating_count,
        price_source: c.revenue_estimate?.price_source || null,
        total_monthly_revenue_mid: c.revenue_estimate?.total_monthly_revenue_mid || 0,
        subscription_mrr_mid: c.revenue_estimate?.subscription_mrr_mid || 0,
        onetime_monthly_revenue_mid: c.revenue_estimate?.onetime_monthly_revenue_mid || 0,
        verify_urls: appVerifyLinks(c.app_id, cc),
      })),
    }));
    return {
      provenance_tiers: Object.fromEntries(
        Object.entries(PROVENANCE_TIERS).map(([k, v]) => [k, v.summary])
      ),
      confidence_rubric: CONFIDENCE_LEVELS,
      total_matched: raw.count,
      returned: items.length,
      items,
    };
  }

  if (name === "shipfast_inspect_track") {
    const keyword = String(args?.keyword || "").trim();
    if (!keyword) throw new Error("Missing required parameter: keyword");
    const detail = await getOpportunityDetailData(env, keyword, cc);
    if (!detail) {
      throw new Error(`Track '${keyword}' not found in ${cc} database`);
    }
    const top10 = (detail.competitors || []).slice(0, 10).map((c) => ({
      search_rank: c.search_rank,
      app_id: String(c.app_id),
      name: c.name,
      subtitle: c.subtitle,
      seller_name: c.seller_name,
      rating: c.rating,
      rating_count: c.rating_count,
      current_version_rating: c.current_version_rating,
      age_days: c.age_days,
      days_since_update: c.days_since_update,
      missing_tier1_locales: c.missing_tier1_locales,
      iap_tiers: c.iap_tiers,
      revenue_estimate: c.revenue_estimate,
      growth_attribution: c.growth_attribution,
      verify_urls: appVerifyLinks(c.app_id, cc),
    }));
    return {
      provenance_contract: PROVENANCE_TIERS,
      keyword: detail.keyword,
      country: cc,
      category: detail.category,
      official_apple_metrics: {
        asa_popularity: detail.asa_popularity ?? null,
        asa_popularity_in_genre: detail.asa_popularity_in_genre ?? null,
        asa_rank_in_genre: detail.asa_rank_in_genre ?? null,
        asa_genre: detail.asa_genre ?? null,
        asa_fetched_at: detail.asa_fetched_at ?? null,
        median_rating_count: detail.median_rating_count,
        clone_stampede_count: detail.clone_stampede_count,
        pain_target_count: detail.pain_target_count,
        top5_missing_locale_avg: detail.top5_missing_locale_avg,
        max_monthly_reviews: detail.max_monthly_reviews,
        updated_at: detail.updated_at,
      },
      ai_inferred_conclusions: {
        opportunity_score: detail.opportunity_score,
        score_breakdown: detail.score_breakdown,
        signal_types: detail.signal_types,
        replicability: detail.replicability,
      },
      model_financial_estimate: {
        market_estimate: detail.market_estimate,
        confidence_audit: summarizeTrackConfidence(detail),
      },
      competitors: top10,
      sample_pain_reviews: (detail.all_pain_quotes || []).slice(0, 10),
      verify_links: {
        apple_search_api: `https://itunes.apple.com/search?term=${encodeURIComponent(detail.keyword)}&country=${cc.toLowerCase()}&entity=software&limit=20`,
        apple_hints_api: `https://search.itunes.apple.com/WebObjects/MZSearchHints.woa/wa/hints?clientApplication=Software&term=${encodeURIComponent(detail.keyword)}`,
      },
    };
  }

  if (name === "shipfast_anomalies") {
    const out = await getAnomaliesData(env, {
      country: cc,
      anomaly_type: args?.anomaly_type || "ALL",
      severity: args?.severity || "ALL",
      days: Number(args?.days || 30),
      limit: Math.max(1, Math.min(100, Number(args?.limit || 25))),
    });
    return {
      provenance: "official_apple_time_series_diff",
      ...out,
      items: (out.items || []).map((it) => ({
        ...it,
        verify_urls: appVerifyLinks(it.app_id, cc),
      })),
    };
  }

  if (name === "shipfast_movers") {
    const out = await getMoversAndShakersData(env, {
      country: cc,
      days: Number(args?.days || 30),
      alert_type: args?.alert_type || "ALL",
      limit: Math.max(1, Math.min(80, Number(args?.limit || 20))),
    });
    return {
      provenance: "official_apple_snapshots_velocity",
      ...out,
      items: (out.items || []).map((it) => ({
        ...it,
        verify_urls: appVerifyLinks(it.app_id, cc),
      })),
    };
  }

  if (name === "shipfast_acquisitions") {
    const out = await getAcquisitionTargetsData(env, {
      country: cc,
      strategy: args?.strategy || "all",
      limit: Math.max(1, Math.min(80, Number(args?.limit || 20))),
    });
    return {
      provenance: "official_apple_metadata_plus_model_valuation_multiples",
      ...out,
      items: (out.items || []).map((it) => ({
        ...it,
        verify_urls: appVerifyLinks(it.app_id, cc),
      })),
    };
  }

  if (name === "shipfast_search_apps") {
    const out = await searchAppsData(env, {
      country: cc,
      q: args?.q || "",
      category: args?.category || "ALL",
      monetization: args?.monetization || "ALL",
      signal: args?.signal || "ALL",
      sort: args?.sort || "relevance",
      limit: Math.max(1, Math.min(60, Number(args?.limit || 20))),
      live_fallback: args?.live_fallback !== false ? "auto" : false,
    });
    return {
      provenance: "official_apple_metadata_plus_cohort_revenue_model",
      ...out,
      items: (out.items || []).map((it) => ({
        ...it,
        verify_urls: appVerifyLinks(it.app_id, cc),
      })),
    };
  }

  if (name === "shipfast_app_trajectory") {
    const appId = String(args?.app_id || "").trim();
    if (!appId) throw new Error("Missing required parameter: app_id");
    const out = await getAppTrajectoryDetail(env, appId, {
      country: cc,
      days: Number(args?.days || 30),
    });
    if (!out) throw new Error(`App ${appId} not found in ${cc} App Store`);
    return {
      provenance: "official_apple_snapshots_and_version_history",
      verify_urls: appVerifyLinks(appId, cc),
      ...out,
    };
  }

  throw new Error(`Unknown MCP tool: ${name}`);
}

/**
 * Handle a single MCP JSON-RPC 2.0 request object and return a JSON-RPC response (or null for notifications).
 */
export async function handleMcpJsonRpc(message, env) {
  if (!message || typeof message !== "object" || message.jsonrpc !== "2.0") {
    return {
      jsonrpc: "2.0",
      id: message?.id ?? null,
      error: { code: -32600, message: "Invalid JSON-RPC 2.0 request" },
    };
  }

  const { id, method, params } = message;

  // Notifications have no `id` and expect no response body
  if (method === "notifications/initialized" || method === "notifications/cancelled") {
    return null;
  }

  try {
    if (method === "initialize") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: params?.protocolVersion || MCP_PROTOCOL_VERSION,
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
          },
          serverInfo: MCP_SERVER_INFO,
        },
      };
    }

    if (method === "ping") {
      return { jsonrpc: "2.0", id, result: {} };
    }

    if (method === "tools/list") {
      return {
        jsonrpc: "2.0",
        id,
        result: { tools: MCP_TOOLS },
      };
    }

    if (method === "tools/call") {
      const toolName = String(params?.name || "");
      const toolArgs = params?.arguments && typeof params.arguments === "object" ? params.arguments : {};
      const payload = await callMcpTool(toolName, toolArgs, env);
      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [
            {
              type: "text",
              text: JSON.stringify(payload, null, 2),
            },
          ],
          structuredContent: payload,
          isError: false,
        },
      };
    }

    if (method === "resources/list") {
      return {
        jsonrpc: "2.0",
        id,
        result: { resources: MCP_RESOURCES },
      };
    }

    if (method === "resources/read") {
      const uri = String(params?.uri || "");
      const cc = String(env?.DEFAULT_COUNTRY || "US").toUpperCase();
      let payload;
      if (uri === "shipfast://methodology") {
        const [stats, health] = await Promise.all([
          getStatsData(env, cc).catch(() => null),
          getWorkerHealthData(env, cc).catch(() => null),
        ]);
        payload = buildMethodologyPayload(stats, health);
      } else if (uri === "shipfast://stats") {
        const [stats, health] = await Promise.all([
          getStatsData(env, cc),
          getWorkerHealthData(env, cc),
        ]);
        payload = { country: cc, health, stats };
      } else {
        return {
          jsonrpc: "2.0",
          id,
          error: { code: -32002, message: `Resource not found: ${uri}` },
        };
      }
      return {
        jsonrpc: "2.0",
        id,
        result: {
          contents: [
            {
              uri,
              mimeType: "application/json",
              text: JSON.stringify(payload, null, 2),
            },
          ],
        },
      };
    }

    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    };
  } catch (err) {
    return {
      jsonrpc: "2.0",
      id,
      error: {
        code: -32603,
        message: String(err?.message || err || "Internal MCP error"),
      },
    };
  }
}
