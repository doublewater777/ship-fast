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
  AI_PLAYBOOKS,
  buildInstallableSkillMarkdown,
  buildLlmsTxt,
  callExpandedAiTool,
  EXPANDED_AI_TOOL_NAMES,
  EXPANDED_AI_TOOLS,
} from "./ai-agent-tools.js";
import {
  buildMethodologyPayload,
  CONFIDENCE_LEVELS,
  PROVENANCE_TIERS,
} from "./methodology-spec.js";
import {
  simulateAsaAcquisitionEconomics,
} from "./market-precision.js";
import {
  checkWriteAuth,
  crossVerifyTrackAtEdge,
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
  version: "2.2.0",
  title: "ShipFast iOS Venture Intelligence MCP & Zero-Token AI Open API",
  description:
    "24-tool auditable iOS App Store venture intelligence engine (Decision Conclusions x 29.4k Official ASA Terms & Live Apple SERP/App Probes x 6-Locale ASO, StoreKit 2 & ASA Execution Blueprints).",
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
  {
    name: "shipfast_track_precision",
    description:
      "V5 Precision Decision Engine for a keyword track: returns 15-month Official Apple Ads popularity trend (accelerating/evergreen/seasonal/declining), US/GB/DE/JP 4-country official SP × missing-locale arbitrage matrix, 0-100 self-built Organic Ranking Difficulty (Top-10 exact title match + newcomer breakout rate), and interactive ASA Paid Acquisition / CPT / Paid CAC / ROAS simulation.",
    inputSchema: {
      type: "object",
      required: ["keyword"],
      properties: {
        keyword: { type: "string", description: "Track keyword (e.g. 'decibel meter', 'time card calculator')." },
        cpt_usd: { type: "number", description: "Optional ASA Tap Bid override (USD)." },
        tap_to_install_pct: { type: "number", description: "Optional Tap-to-Install conversion rate % (e.g. 52)." },
        download_to_paid_pct: { type: "number", description: "Optional Download-to-Paid conversion rate % (e.g. 3.0)." },
        net_ltv_usd: { type: "number", description: "Optional Net Subscriber LTV override (USD)." },
        country: { type: "string", default: "US" },
      },
    },
  },
  {
    name: "shipfast_cross_verify_track",
    description:
      "Orthogonal Ground-Truth Cross-Verification for a track's Top-5 competitors: checks Google Play official install brackets (10K+ / 50K+ / 100K+ / 1M+), public Reddit user discussion threads, Google Search Volume/CPC (if DataForSEO configured), and Meta Ad Library / TikTok Creative Center paid-UA signals.",
    inputSchema: {
      type: "object",
      required: ["keyword"],
      properties: {
        keyword: { type: "string", description: "Track keyword to cross-verify." },
        live_probe: {
          type: "boolean",
          default: false,
          description: "If true, actively probes Google Play + Reddit + Meta Ad Library live at the edge and updates D1.",
        },
        country: { type: "string", default: "US" },
      },
    },
  },
  ...EXPANDED_AI_TOOLS,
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
    uri: "shipfast://playbooks",
    name: "ShipFast Indie iOS Venture Playbooks & Multi-Tool AI Workflows",
    description:
      "Quantitative go/no-go thresholds, fake-blue-ocean trap detectors, 6-locale ASO rules, StoreKit 2 + $100 ASA validation SOPs, and 24-tool routing guides.",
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

export function resolveOpenApiTool(rawName) {
  const cleaned = String(rawName || "")
    .trim()
    .toLowerCase()
    .replace(/-/g, "_")
    .replace(/^\/+|\/+$/g, "");
  if (!cleaned) return null;
  const withPrefix = cleaned.startsWith("shipfast_") ? cleaned : `shipfast_${cleaned}`;
  return MCP_TOOLS.find((t) => t.name === cleaned || t.name === withPrefix) || null;
}

export async function callMcpTool(rawName, args = {}, env) {
  const resolved = resolveOpenApiTool(rawName);
  const name = resolved ? resolved.name : String(rawName || "");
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

  if (name === "shipfast_track_precision") {
    const keyword = String(args?.keyword || "").trim();
    if (!keyword) throw new Error("Missing required parameter: keyword");
    const detail = await getOpportunityDetailData(env, keyword, cc);
    if (!detail) throw new Error(`Track '${keyword}' not found in ${cc} database`);
    const simOverrides = {};
    if (args?.cpt_usd !== undefined) simOverrides.cptUsd = Number(args.cpt_usd);
    if (args?.tap_to_install_pct !== undefined) simOverrides.tapToInstallPct = Number(args.tap_to_install_pct);
    if (args?.download_to_paid_pct !== undefined) simOverrides.downloadToPaidPct = Number(args.download_to_paid_pct);
    if (args?.net_ltv_usd !== undefined) simOverrides.netLtvUsd = Number(args.net_ltv_usd);
    const asaEconomics = Object.keys(simOverrides).length > 0
      ? simulateAsaAcquisitionEconomics(detail, detail.competitors, simOverrides)
      : detail.asa_economics;
    return {
      provenance_contract: PROVENANCE_TIERS,
      keyword: detail.keyword,
      category: detail.category,
      official_asa_popularity: detail.asa_popularity ?? null,
      asa_15m_trend: detail.asa_trend || null,
      multi_country_official_arbitrage: detail.multi_country_arbitrage || [],
      organic_ranking_difficulty: detail.organic_difficulty,
      asa_acquisition_economics: asaEconomics,
      external_signals: detail.external_signals || null,
    };
  }

  if (name === "shipfast_cross_verify_track") {
    const keyword = String(args?.keyword || "").trim();
    if (!keyword) throw new Error("Missing required parameter: keyword");
    if (args?.live_probe === true) {
      await crossVerifyTrackAtEdge(env, keyword, cc);
    }
    const detail = await getOpportunityDetailData(env, keyword, cc);
    if (!detail) throw new Error(`Track '${keyword}' not found in ${cc} database`);
    return {
      provenance: "orthogonal_multi_platform_ground_truth",
      keyword: detail.keyword,
      external_signals: detail.external_signals || null,
      top5_cross_platform: (detail.competitors || []).slice(0, 5).map((c) => ({
        rank: c.rank,
        app_id: c.app_id,
        name: c.name,
        seller_name: c.seller_name,
        ios_rating_count: c.rating_count,
        ios_modeled_monthly_downloads_mid: c.revenue_estimate?.monthly_downloads_mid || 0,
        cross_platform: c.cross_platform || null,
        ad_verify_links: c.ad_verify_links || null,
      })),
    };
  }

  if (EXPANDED_AI_TOOL_NAMES.has(name)) {
    return callExpandedAiTool(name, args, env);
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
      } else if (uri === "shipfast://playbooks") {
        payload = { playbooks: AI_PLAYBOOKS };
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

const OPENAPI_CORS_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, X-Radar-Admin-Token",
  "Access-Control-Expose-Headers": "X-Request-Id, X-Auth-Mode, X-Credits-Charged",
};

const LEGACY_TOOL_CATEGORY = {
  shipfast_stats: "decision",
  shipfast_search_tracks: "decision",
  shipfast_inspect_track: "decision",
  shipfast_track_precision: "decision",
  shipfast_acquisitions: "decision",
  shipfast_search_apps: "raw_and_live",
  shipfast_app_trajectory: "raw_and_live",
  shipfast_cross_verify_track: "raw_and_live",
  shipfast_anomalies: "raw_and_live",
  shipfast_movers: "raw_and_live",
  shipfast_audit_methodology: "execution_and_knowledge",
};

export function getToolCategory(toolDef) {
  return toolDef?.category || LEGACY_TOOL_CATEGORY[toolDef?.name] || "decision";
}

function shortToolName(mcpName) {
  return String(mcpName || "").replace(/^shipfast_/, "");
}

function sampleQueryForTool(shortName) {
  const samples = {
    stats: "?country=US",
    search_tracks: "?grade=SA&sort=asa_desc&limit=5",
    find_golden_wedges: "?max_difficulty=45&min_breakeven_cpt=1.2&limit=10",
    inspect_track: "?keyword=time+card+calculator",
    track_precision: "?keyword=teleprompter+for+shorts&cpt_usd=1.05",
    track_arena: "?keyword=time+card+calculator&days=30",
    compare_tracks: "?keywords=estimate+maker+for+contractors,teleprompter+for+shorts,land+area+measure",
    pain_clusters: "?keyword=time+card+calculator",
    acquisitions: "?strategy=all&limit=10",
    developer_empires: "?min_apps=3&limit=10",
    asa_keywords: "?country=US&min_sp=45&exclude_brands=true&q=calculator&limit=20",
    live_apple_serp: "?keyword=lawn+care+estimator&country=US",
    live_app_probe: "?app=1468530190&country=US",
    search_apps: "?q=Work+Hours&limit=5",
    app_trajectory: "?app_id=1468530190&days=30",
    compare_apps: "?app_ids=1468530190,1043337259",
    cross_verify_track: "?keyword=time+card+calculator",
    anomalies: "?days=30&limit=10",
    movers: "?days=30&limit=10",
    execution_blueprint: "?keyword=teleprompter+for+shorts",
    venture_memo: "?keyword=estimate+maker+for+contractors",
    portfolio_simulator: "?auto_count=5&horizon_months=12",
    audit_methodology: "?country=US",
    decision_playbook: "?topic=all",
  };
  return samples[shortName] || "";
}

export function coerceToolArgsFromSearchParams(toolDef, searchParams) {
  const props = toolDef?.inputSchema?.properties || {};
  const out = {};
  for (const [k, rawVal] of searchParams.entries()) {
    if (k === "raw" || k === "unwrap" || k === "pretty") continue;
    const spec = props[k];
    if (!spec) {
      out[k] = rawVal;
      continue;
    }
    if (spec.type === "integer" || spec.type === "number") {
      const num = Number(rawVal);
      if (Number.isFinite(num)) out[k] = spec.type === "integer" ? Math.trunc(num) : num;
    } else if (spec.type === "boolean") {
      const low = String(rawVal).trim().toLowerCase();
      if (["1", "true", "yes", "on"].includes(low)) out[k] = true;
      else if (["0", "false", "no", "off"].includes(low)) out[k] = false;
    } else {
      out[k] = rawVal;
    }
  }
  return out;
}

export function buildOpenApiToolsCatalog(origin, categoryFilter = "") {
  const cleanOrigin = String(origin || "").replace(/\/+$/, "");
  const catNorm = String(categoryFilter || "").trim().toLowerCase();
  const taggedAll = MCP_TOOLS.map((t) => ({ ...t, category: getToolCategory(t) }));
  const activeTools =
    catNorm && catNorm !== "all"
      ? taggedAll.filter((t) => t.category === catNorm)
      : taggedAll;

  const categoriesSummary = {
    decision: taggedAll.filter((t) => t.category === "decision").length,
    raw_and_live: taggedAll.filter((t) => t.category === "raw_and_live").length,
    execution_and_knowledge: taggedAll.filter((t) => t.category === "execution_and_knowledge").length,
  };

  return {
    ok: true,
    api_version: "v1",
    architecture: "DECISION_CONCLUSIONS x RAW_AND_LIVE_PROBES x EXECUTION_AND_PLAYBOOKS",
    auth_mode: "public_zero_token",
    token_required: false,
    credits_charged: 0,
    server: MCP_SERVER_INFO,
    categories_summary: categoriesSummary,
    endpoints: {
      tools_catalog: `${cleanOrigin}/api/v1/tools`,
      llms_txt: `${cleanOrigin}/llms.txt`,
      installable_skill_md: `${cleanOrigin}/api/v1/skill.md`,
      batch_rpc: `${cleanOrigin}/api/v1/batch`,
      openapi_3_1_spec: `${cleanOrigin}/api/openapi.json`,
      agent_function_kit_openai: `${cleanOrigin}/api/v1/agent-kit?format=openai`,
      agent_function_kit_anthropic: `${cleanOrigin}/api/v1/agent-kit?format=anthropic`,
      mcp_jsonrpc: `${cleanOrigin}/api/mcp`,
    },
    total_tools: activeTools.length,
    tools: activeTools.map((t) => {
      const sName = shortToolName(t.name);
      const endpoint = `${cleanOrigin}/api/v1/${sName}`;
      const qs = sampleQueryForTool(sName);
      return {
        tool: sName,
        mcp_name: t.name,
        category: t.category,
        description: t.description,
        auth_required: false,
        methods: ["GET", "POST"],
        endpoint,
        alias_endpoint: `${cleanOrigin}/api/v1/${t.name}`,
        required_params: t.inputSchema?.required || [],
        input_schema: t.inputSchema,
        curl_get_example: `curl -s "${endpoint}${qs}&raw=1"`.replace("?&", "?"),
        curl_post_example: `curl -s -X POST "${endpoint}?raw=1" -H "Content-Type: application/json" -d '{}'`,
      };
    }),
  };
}

export function buildOpenApi31Spec(origin) {
  const cleanOrigin = String(origin || "").replace(/\/+$/, "");
  const paths = {};

  for (const t of MCP_TOOLS) {
    const sName = shortToolName(t.name);
    const cat = getToolCategory(t);
    const props = t.inputSchema?.properties || {};
    const reqSet = new Set(t.inputSchema?.required || []);
    const queryParams = Object.entries(props).map(([pName, pSpec]) => ({
      name: pName,
      in: "query",
      required: reqSet.has(pName),
      description: pSpec.description || pName,
      schema: {
        type: pSpec.type || "string",
        ...(pSpec.enum ? { enum: pSpec.enum } : {}),
        ...(pSpec.default !== undefined ? { default: pSpec.default } : {}),
      },
    }));

    paths[`/api/v1/${sName}`] = {
      get: {
        operationId: `get_${sName}`,
        tags: [cat],
        summary: `${sName} (Zero-Token HTTP GET)`,
        description: t.description,
        security: [],
        parameters: queryParams,
        responses: {
          "200": {
            description: "Structured JSON intelligence response with 3-tier provenance",
            content: { "application/json": { schema: { type: "object" } } },
          },
        },
      },
      post: {
        operationId: sName,
        tags: [cat],
        summary: `${sName} (Zero-Token HTTP POST JSON)`,
        description: t.description,
        security: [],
        requestBody: {
          required: false,
          content: {
            "application/json": {
              schema: t.inputSchema || { type: "object", properties: {} },
            },
          },
        },
        responses: {
          "200": {
            description: "Structured JSON intelligence response with 3-tier provenance",
            content: { "application/json": { schema: { type: "object" } } },
          },
        },
      },
    };
  }

  return {
    openapi: "3.1.0",
    info: {
      title: "ShipFast iOS Opportunity Radar — 24-Tool Zero-Token AI Open API",
      version: MCP_SERVER_INFO.version,
      description:
        "Direct JSON-in / JSON-out HTTP REST interface sharing the 24-tool registry (Decision Conclusions x 29.4k Official ASA Terms & Live Apple SERP/App Probes x 6-Locale ASO, StoreKit 2 & ASA Execution Blueprints) with ShipFast MCP. Zero Bearer token required.",
    },
    servers: [
      {
        url: cleanOrigin,
        description: "ShipFast Cloudflare Worker Edge (Zero-Token Public Access)",
      },
    ],
    security: [],
    paths,
  };
}

export function buildAgentFunctionKit(origin, format = "openai", categoryFilter = "") {
  const cleanOrigin = String(origin || "").replace(/\/+$/, "");
  const fmt = String(format || "openai").toLowerCase();
  const catNorm = String(categoryFilter || "").trim().toLowerCase();
  const taggedAll = MCP_TOOLS.map((t) => ({ ...t, category: getToolCategory(t) }));
  const active =
    catNorm && catNorm !== "all"
      ? taggedAll.filter((t) => t.category === catNorm)
      : taggedAll;

  const tools =
    fmt === "anthropic"
      ? active.map((t) => ({
          name: shortToolName(t.name),
          description: `[${t.category}] ${t.description}`,
          input_schema: t.inputSchema,
        }))
      : active.map((t) => ({
          type: "function",
          function: {
            name: shortToolName(t.name),
            description: `[${t.category}] ${t.description}`,
            parameters: t.inputSchema,
          },
        }));

  return {
    ok: true,
    format: fmt === "anthropic" ? "anthropic_tools" : "openai_function_calling",
    auth_mode: "public_zero_token",
    token_required: false,
    total_tools: tools.length,
    base_url: `${cleanOrigin}/api/v1`,
    tools,
    minimal_executor_js: [
      `async function callShipFastTool(toolName, args = {}) {`,
      `  const res = await fetch("${cleanOrigin}/api/v1/" + toolName + "?raw=1", {`,
      `    method: "POST",`,
      `    headers: { "Content-Type": "application/json" },`,
      `    body: JSON.stringify(args),`,
      `  });`,
      `  return res.json();`,
      `}`,
    ].join("\n"),
  };
}

export function buildLlmsTxtResponse(origin) {
  const taggedAll = MCP_TOOLS.map((t) => ({ ...t, category: getToolCategory(t) }));
  return new Response(buildLlmsTxt(origin, taggedAll), {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=300",
      "X-Auth-Mode": "public-zero-token",
    },
  });
}

export function buildSkillMarkdownResponse(origin) {
  const taggedAll = MCP_TOOLS.map((t) => ({ ...t, category: getToolCategory(t) }));
  return new Response(buildInstallableSkillMarkdown(origin, taggedAll), {
    status: 200,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=300",
      "X-Auth-Mode": "public-zero-token",
    },
  });
}

function makeRequestId() {
  return `sf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function openApiJsonResponse(payload, status = 200, requestId = makeRequestId(), pretty = false) {
  return new Response(JSON.stringify(payload, null, pretty ? 2 : 0), {
    status,
    headers: {
      ...OPENAPI_CORS_HEADERS,
      "Cache-Control": "no-store",
      "X-Request-Id": requestId,
      "X-Auth-Mode": "public-zero-token",
      "X-Credits-Charged": "0",
    },
  });
}

export async function handleOpenApiHttpRequest(request, env, rawSubPath = "") {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: OPENAPI_CORS_HEADERS });
  }
  const reqId = makeRequestId();
  const url = new URL(request.url);
  const origin = url.origin;
  const pretty = url.searchParams.get("pretty") === "1" || url.searchParams.get("pretty") === "true";
  const unwrap = url.searchParams.get("raw") === "1" || url.searchParams.get("unwrap") === "1";
  const subPath = String(rawSubPath || "")
    .trim()
    .replace(/^\/+|\/+$/g, "");

  if ((subPath === "" || subPath === "tools") && request.method === "GET") {
    const cat = url.searchParams.get("category") || "";
    return openApiJsonResponse(buildOpenApiToolsCatalog(origin, cat), 200, reqId, true);
  }

  if (subPath === "llms.txt" && request.method === "GET") {
    return buildLlmsTxtResponse(origin);
  }

  if ((subPath === "skill.md" || subPath === "SKILL.md") && request.method === "GET") {
    return buildSkillMarkdownResponse(origin);
  }

  if (subPath === "openapi.json" && request.method === "GET") {
    return openApiJsonResponse(buildOpenApi31Spec(origin), 200, reqId, true);
  }

  if ((subPath === "agent-kit" || subPath === "agent_kit") && request.method === "GET") {
    const fmt = url.searchParams.get("format") || "openai";
    const cat = url.searchParams.get("category") || "";
    return openApiJsonResponse(buildAgentFunctionKit(origin, fmt, cat), 200, reqId, true);
  }

  if (subPath === "batch" && request.method === "POST") {
    const startedAt = Date.now();
    const body = await request.json().catch(() => ({}));
    const calls = Array.isArray(body?.calls) ? body.calls.slice(0, 10) : [];
    if (calls.length === 0) {
      return openApiJsonResponse(
        { ok: false, request_id: reqId, error: "Provide { calls: [{ tool: 'search_tracks', args: {...} }] } (max 10)" },
        400,
        reqId,
        pretty
      );
    }
    const isAdmin = checkWriteAuth(request, env);
    const results = await Promise.all(
      calls.map(async (c) => {
        const tDef = resolveOpenApiTool(c?.tool || c?.name || "");
        if (!tDef) {
          return { ok: false, tool: c?.tool || null, error: `Unknown tool: ${c?.tool}` };
        }
        try {
          const safeArgs = { ...(c?.args || c?.arguments || {}) };
          if (tDef.name === "shipfast_cross_verify_track" && safeArgs.live_probe === true && !isAdmin) {
            safeArgs.live_probe = false;
          }
          const data = await callMcpTool(tDef.name, safeArgs, env);
          return { ok: true, tool: shortToolName(tDef.name), data };
        } catch (err) {
          return { ok: false, tool: shortToolName(tDef.name), error: String(err?.message || err) };
        }
      })
    );
    return openApiJsonResponse(
      {
        ok: true,
        auth: "public_zero_token",
        credits: { charged: 0 },
        request_id: reqId,
        duration_ms: Date.now() - startedAt,
        results,
      },
      200,
      reqId,
      pretty
    );
  }

  if (request.method !== "GET" && request.method !== "POST") {
    return openApiJsonResponse(
      { ok: false, request_id: reqId, error: `Method ${request.method} not allowed` },
      405,
      reqId,
      pretty
    );
  }

  const toolDef = resolveOpenApiTool(subPath === "methodology" ? "audit_methodology" : subPath);
  if (!toolDef) {
    return openApiJsonResponse(
      {
        ok: false,
        request_id: reqId,
        error: `Unknown tool '${subPath}'`,
        available_tools: MCP_TOOLS.map((t) => shortToolName(t.name)),
        catalog_url: `${origin}/api/v1/tools`,
      },
      404,
      reqId,
      true
    );
  }

  let bodyArgs = {};
  if (request.method === "POST") {
    const rawText = await request.text();
    if (rawText.trim()) {
      try {
        const parsed = JSON.parse(rawText);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          bodyArgs = parsed;
        }
      } catch (err) {
        return openApiJsonResponse(
          { ok: false, request_id: reqId, error: `Invalid JSON body: ${String(err?.message || err)}` },
          400,
          reqId,
          pretty
        );
      }
    }
  }

  const queryArgs = coerceToolArgsFromSearchParams(toolDef, url.searchParams);
  const mergedArgs = { ...queryArgs, ...bodyArgs };
  const metaNotes = {};
  if (toolDef.name === "shipfast_cross_verify_track" && mergedArgs.live_probe === true) {
    if (!checkWriteAuth(request, env)) {
      mergedArgs.live_probe = false;
      metaNotes.live_probe_mode = "cached_d1_read_only (pass Authorization: Bearer <RADAR_ADMIN_TOKEN> to trigger live D1 mutation)";
    }
  }

  const startedAt = Date.now();
  try {
    const data = await callMcpTool(toolDef.name, mergedArgs, env);
    if (unwrap) {
      return openApiJsonResponse(data, 200, reqId, pretty);
    }
    return openApiJsonResponse(
      {
        ok: true,
        tool: shortToolName(toolDef.name),
        mcp_tool: toolDef.name,
        auth: "public_zero_token",
        credits: { charged: 0 },
        request_id: reqId,
        duration_ms: Date.now() - startedAt,
        ...(Object.keys(metaNotes).length > 0 ? { meta: metaNotes } : {}),
        data,
      },
      200,
      reqId,
      pretty
    );
  } catch (err) {
    const msg = String(err?.message || err || "Tool execution failed");
    const isMissing = /missing required parameter/i.test(msg);
    const isNotFound = /not found/i.test(msg);
    const status = isMissing ? 400 : isNotFound ? 404 : 500;
    return openApiJsonResponse(
      {
        ok: false,
        tool: shortToolName(toolDef.name),
        request_id: reqId,
        error: msg,
      },
      status,
      reqId,
      pretty
    );
  }
}
