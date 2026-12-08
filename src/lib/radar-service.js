/**
 * ShipFast Opportunity Radar — Shared Cloudflare D1 + R2 Lossless Data Service
 *
 * Used directly by:
 *  - TanStack Start Server Functions (`src/routes/index.tsx` SSR loader)
 *  - TanStack Start Server Routes (`src/routes/api/*`)
 *  - Custom Cloudflare Worker Cron Entrypoint (`src/server.ts` `scheduled()`)
 *  - Offline Node.js D1/R2 integration tests (`scripts/test_cloudflare_worker.mjs`)
 */

import {
  ASA_CONSUMER_GENRES,
  ASA_TIER1_COUNTRIES,
  syncOfficialAsaPopularityToD1,
} from "./asa-client.js";
import {
  analyzeCompetitorGrowth,
  analyzeTrackReplicability,
} from "./growth-attribution.js";
import {
  analyzeMultiCountryDemandArbitrage,
  computeOrganicRankingDifficulty,
  simulateAsaAcquisitionEconomics,
} from "./market-precision.js";
import {
  buildCompetitorAdVerifyLinks,
  probeGooglePlayCounterpart,
  probeMetaAdLibraryOfficial,
  probeRedditPublicIntent,
} from "./orthogonal-signals.js";
import {
  aggregateMarketEstimate,
  estimateAppRevenue,
  formatCompactCount,
  formatCompactUsd,
  normalizeIapTierMonthly,
} from "./revenue-estimator.js";

export const SIGNAL_LABELS = {
  rising_velocity: "🚀 新秀黑马（上线≤120天快速起量）",
  pain_gap: "🔥 痛点缝隙（有量但评分<4.0或断更）",
  niche_keyword_gap: "🎯 长尾词红利（大词下拉且竞争骤降）",
  localization_arbitrage: "🌍 跨区套利（头部仅英语缺德日法西）",
};

const TARGET_GENRES = {
  6002: "Utilities",
  6007: "Productivity",
  6008: "Photo & Video",
  6012: "Lifestyle",
  6013: "Health & Fitness",
};

export function jsonResponse(payload, status = 200, cacheSeconds = 0) {
  const cacheHeader =
    status === 200 && cacheSeconds > 0
      ? `public, max-age=30, s-maxage=${Math.floor(cacheSeconds)}, stale-while-revalidate=${Math.floor(cacheSeconds * 3)}`
      : "no-store";
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cacheHeader,
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    },
  });
}

const IS_WORKERD_RUNTIME = typeof WebSocketPair !== "undefined";
const _isolateCache = new Map();
const MAX_ISOLATE_CACHE_KEYS = 80;
const R2_SNAPSHOT_PREFIX = "_snapshots/v1/";
const R2_SNAPSHOT_MAX_AGE_MS = 12 * 3600 * 1000;

export function invalidateRadarCache(rawEnv) {
  _isolateCache.clear();
  if (IS_WORKERD_RUNTIME && rawEnv) {
    const env = resolveRadarEnv(rawEnv);
    if (env.RAW_BUCKET && typeof env.RAW_BUCKET.delete === "function") {
      const cc = String(env.DEFAULT_COUNTRY || "US").toUpperCase();
      const keys = [
        `${R2_SNAPSHOT_PREFIX}stats_${cc}.json`,
        `${R2_SNAPSHOT_PREFIX}opps_master_${cc}.json`,
        `${R2_SNAPSHOT_PREFIX}movers_30_${cc}.json`,
        `${R2_SNAPSHOT_PREFIX}acquisitions_ALL_${cc}.json`,
        `${R2_SNAPSHOT_PREFIX}empires_2_${cc}.json`,
      ];
      Promise.all(keys.map((k) => env.RAW_BUCKET.delete(k).catch(() => {}))).catch(() => {});
    }
  }
}

async function readR2SnapshotWithMeta(rawEnv, snapName, maxAgeMs = R2_SNAPSHOT_MAX_AGE_MS) {
  if (!IS_WORKERD_RUNTIME) return undefined;
  const env = resolveRadarEnv(rawEnv);
  if (!env.RAW_BUCKET || typeof env.RAW_BUCKET.get !== "function") return undefined;
  try {
    const obj = await env.RAW_BUCKET.get(`${R2_SNAPSHOT_PREFIX}${snapName}.json`);
    if (!obj) return undefined;
    const parsed = JSON.parse(await obj.text());
    const ts = parsed?.generated_at ? Date.parse(parsed.generated_at) : 0;
    if (ts > 0 && Date.now() - ts > maxAgeMs) return undefined;
    return {
      data: parsed?.data,
      generated_at: parsed?.generated_at || null,
    };
  } catch {
    return undefined;
  }
}

async function readR2Snapshot(rawEnv, snapName, maxAgeMs = R2_SNAPSHOT_MAX_AGE_MS) {
  const res = await readR2SnapshotWithMeta(rawEnv, snapName, maxAgeMs);
  return res ? res.data : undefined;
}

function writeR2Snapshot(rawEnv, snapName, data) {
  if (!IS_WORKERD_RUNTIME) return;
  const env = resolveRadarEnv(rawEnv);
  if (!env.RAW_BUCKET || typeof env.RAW_BUCKET.put !== "function") return;
  const body = JSON.stringify({ generated_at: new Date().toISOString(), data });
  env.RAW_BUCKET.put(`${R2_SNAPSHOT_PREFIX}${snapName}.json`, body, {
    httpMetadata: { contentType: "application/json; charset=utf-8" },
  }).catch(() => {});
}

export function parseAppSearchQuery(rawInput) {
  const raw = String(rawInput || "").trim();
  if (!raw) {
    return {
      raw: "",
      clean: "",
      lower: "",
      exactAppId: null,
      isUrl: false,
      looksLikeBundleId: false,
    };
  }
  const urlIdMatch = raw.match(/(?:apps\.apple\.com|itunes\.apple\.com)\/[^\s]*?\/id(\d{5,14})/i);
  if (urlIdMatch) {
    return {
      raw,
      clean: urlIdMatch[1],
      lower: urlIdMatch[1],
      exactAppId: urlIdMatch[1],
      isUrl: true,
      looksLikeBundleId: false,
    };
  }
  const directIdMatch = raw.match(/^(?:id)?(\d{6,14})$/i);
  if (directIdMatch) {
    return {
      raw,
      clean: directIdMatch[1],
      lower: directIdMatch[1],
      exactAppId: directIdMatch[1],
      isUrl: false,
      looksLikeBundleId: false,
    };
  }
  const looksLikeBundleId = /^[a-z0-9_-]+(?:\.[a-z0-9_-]+){2,}$/i.test(raw);
  return {
    raw,
    clean: raw,
    lower: raw.toLowerCase(),
    exactAppId: null,
    isUrl: false,
    looksLikeBundleId,
  };
}

function filterMasterDoneItems(masterItems, opts = {}) {
  const category = String(opts.category || "ALL");
  const signalType = String(opts.signal_type || "ALL");
  const minScore = Number(opts.min_score || 0);
  const minRev = Number(opts.min_monthly_revenue ?? opts.min_mrr ?? 0);
  const crowding = String(opts.crowding || "all");
  const repFilter = String(opts.replicability || "ALL").toUpperCase();
  const costProfile = String(opts.cost_profile || "ALL");
  const qInfo = parseAppSearchQuery(opts.q || "");
  const q = qInfo.lower;
  const sortBy = String(opts.sort || "score_desc");

  let out = [];
  for (const it of masterItems) {
    if (category.toUpperCase() !== "ALL" && String(it.category || "").toLowerCase() !== category.toLowerCase()) {
      continue;
    }
    if (signalType.toUpperCase() !== "ALL" && !(it.signal_types || []).includes(signalType)) {
      continue;
    }
    if (minScore > 0 && Number(it.opportunity_score || 0) < minScore) continue;
    if (minRev > 0 && Number(it.market_estimate?.total_monthly_revenue_mid || 0) < minRev) continue;
    const clones = Number(it.clone_stampede_count || 0);
    if (crowding === "safe_only" && clones >= 3) continue;
    if (crowding === "warning" && (clones < 3 || clones > 4)) continue;
    if (crowding === "crowded" && clones < 5) continue;
    if (costProfile.toUpperCase() !== "ALL" && it.cost_profile !== costProfile) continue;
    if (repFilter !== "ALL") {
      const g = it.replicability?.grade || "B";
      if (repFilter === "SA" ? g !== "S" && g !== "A" : g !== repFilter) continue;
    }
    let matchedComp = null;
    if (q) {
      const kwHit = String(it.keyword || "").toLowerCase().includes(q) || String(it.category || "").toLowerCase().includes(q);
      matchedComp =
        (it.top_competitors || []).find((c) => {
          const cid = String(c.app_id || "");
          if (qInfo.exactAppId && cid === qInfo.exactAppId) return true;
          return (
            cid === q ||
            String(c.name || "").toLowerCase().includes(q) ||
            String(c.subtitle || "").toLowerCase().includes(q) ||
            String(c.seller_name || "").toLowerCase().includes(q)
          );
        }) || null;
      const quoteHit =
        it.featured_pain_quote &&
        (String(it.featured_pain_quote.title || "").toLowerCase().includes(q) ||
          String(it.featured_pain_quote.body || "").toLowerCase().includes(q));
      if (!kwHit && !matchedComp && !quoteHit) continue;
    }
    out.push(matchedComp ? { ...it, matched_competitor: matchedComp } : it);
  }

  out = [...out];
  if (sortBy === "asa_desc") {
    out.sort((a, b) => Number(b.asa_popularity ?? -1) - Number(a.asa_popularity ?? -1) || Number(b.opportunity_score || 0) - Number(a.opportunity_score || 0));
  } else if (sortBy === "asa_asc") {
    out.sort((a, b) => Number(a.asa_popularity ?? 999) - Number(b.asa_popularity ?? 999) || Number(b.opportunity_score || 0) - Number(a.opportunity_score || 0));
  } else if (sortBy === "score_asc") {
    out.sort((a, b) => Number(a.opportunity_score || 0) - Number(b.opportunity_score || 0) || Number(b.pain_target_count || 0) - Number(a.pain_target_count || 0));
  } else if (sortBy === "replicability_desc") {
    out.sort((a, b) => Number(b.replicability?.score || 0) - Number(a.replicability?.score || 0) || Number(b.opportunity_score || 0) - Number(a.opportunity_score || 0));
  } else if (sortBy === "replicability_asc") {
    out.sort((a, b) => Number(a.replicability?.score || 0) - Number(b.replicability?.score || 0) || Number(b.opportunity_score || 0) - Number(a.opportunity_score || 0));
  } else if (sortBy === "total_revenue_desc" || sortBy === "mrr_desc") {
    out.sort((a, b) => Number(b.market_estimate?.total_monthly_revenue_mid || 0) - Number(a.market_estimate?.total_monthly_revenue_mid || 0) || Number(b.opportunity_score || 0) - Number(a.opportunity_score || 0));
  } else if (sortBy === "total_revenue_asc") {
    out.sort((a, b) => Number(a.market_estimate?.total_monthly_revenue_mid || 0) - Number(b.market_estimate?.total_monthly_revenue_mid || 0) || Number(b.opportunity_score || 0) - Number(a.opportunity_score || 0));
  } else if (sortBy === "subscription_mrr_desc") {
    out.sort((a, b) => Number(b.market_estimate?.subscription_mrr_mid || 0) - Number(a.market_estimate?.subscription_mrr_mid || 0) || Number(b.opportunity_score || 0) - Number(a.opportunity_score || 0));
  } else if (sortBy === "downloads_desc") {
    out.sort((a, b) => Number(b.market_estimate?.monthly_downloads_mid || 0) - Number(a.market_estimate?.monthly_downloads_mid || 0) || Number(b.opportunity_score || 0) - Number(a.opportunity_score || 0));
  } else if (sortBy === "rising_desc") {
    out.sort((a, b) => Number(b.rising_star_count || 0) - Number(a.rising_star_count || 0) || Number(b.max_monthly_reviews || 0) - Number(a.max_monthly_reviews || 0) || Number(b.opportunity_score || 0) - Number(a.opportunity_score || 0));
  } else if (sortBy === "pain_desc") {
    out.sort((a, b) => Number(b.pain_target_count || 0) - Number(a.pain_target_count || 0) || Number(b.opportunity_score || 0) - Number(a.opportunity_score || 0));
  } else if (sortBy === "demand_desc") {
    out.sort((a, b) => Number(b.max_monthly_reviews || 0) - Number(a.max_monthly_reviews || 0) || Number(b.median_rating_count || 0) - Number(a.median_rating_count || 0));
  } else if (sortBy === "clones_asc") {
    out.sort((a, b) => Number(a.clone_stampede_count || 0) - Number(b.clone_stampede_count || 0) || Number(b.opportunity_score || 0) - Number(a.opportunity_score || 0));
  } else if (sortBy === "clones_desc") {
    out.sort((a, b) => Number(b.clone_stampede_count || 0) - Number(a.clone_stampede_count || 0) || Number(b.opportunity_score || 0) - Number(a.opportunity_score || 0));
  } else if (sortBy === "median_ratings_asc") {
    out.sort((a, b) => Number(a.median_rating_count || 0) - Number(b.median_rating_count || 0) || Number(b.opportunity_score || 0) - Number(a.opportunity_score || 0));
  } else if (sortBy === "median_ratings_desc") {
    out.sort((a, b) => Number(b.median_rating_count || 0) - Number(a.median_rating_count || 0) || Number(b.opportunity_score || 0) - Number(a.opportunity_score || 0));
  } else if (sortBy === "difficulty_asc") {
    out.sort((a, b) => Number(a.organic_difficulty?.score ?? 99) - Number(b.organic_difficulty?.score ?? 99) || Number(b.opportunity_score || 0) - Number(a.opportunity_score || 0));
  } else if (sortBy === "difficulty_desc") {
    out.sort((a, b) => Number(b.organic_difficulty?.score ?? 0) - Number(a.organic_difficulty?.score ?? 0) || Number(b.opportunity_score || 0) - Number(a.opportunity_score || 0));
  } else if (sortBy === "max_cpt_desc") {
    out.sort((a, b) => Number(b.asa_economics?.outputs?.breakeven_cpt_usd || 0) - Number(a.asa_economics?.outputs?.breakeven_cpt_usd || 0) || Number(b.opportunity_score || 0) - Number(a.opportunity_score || 0));
  } else {
    out.sort((a, b) => Number(b.opportunity_score || 0) - Number(a.opportunity_score || 0) || Number(b.pain_target_count || 0) - Number(a.pain_target_count || 0));
  }
  return { count: out.length, items: out };
}

function getIsolateCache(key) {
  if (!IS_WORKERD_RUNTIME) return undefined;
  const hit = _isolateCache.get(key);
  if (!hit) return undefined;
  if (Date.now() > hit.expiresAt) {
    _isolateCache.delete(key);
    return undefined;
  }
  return hit.value;
}

function setIsolateCache(key, value, ttlMs = 180_000) {
  if (!IS_WORKERD_RUNTIME) return value;
  if (_isolateCache.size >= MAX_ISOLATE_CACHE_KEYS) {
    const oldestKey = _isolateCache.keys().next().value;
    if (oldestKey !== undefined) _isolateCache.delete(oldestKey);
  }
  _isolateCache.set(key, { value, expiresAt: Date.now() + ttlMs });
  return value;
}

/**
 * Auto-discover D1 (`DB`) and R2 (`RAW_BUCKET`) bindings even if the user bound
 * them under a different variable name in Cloudflare Dashboard (e.g. `ship_fast_radar_db`, `D1`, `R2`).
 */
export function resolveRadarEnv(rawEnv) {
  const src = rawEnv && typeof rawEnv === "object" ? rawEnv : {};
  if (src.__radar_resolved) return src;

  let d1 = typeof src.DB?.prepare === "function" ? src.DB : null;
  let d1Name = d1 ? "DB" : null;
  let r2 = typeof src.RAW_BUCKET?.get === "function" && typeof src.RAW_BUCKET?.put === "function" ? src.RAW_BUCKET : null;
  let r2Name = r2 ? "RAW_BUCKET" : null;
  const envKeys = [];

  for (const [k, v] of Object.entries(src)) {
    envKeys.push(k);
    if (!v || typeof v !== "object") continue;
    if (!d1 && typeof v.prepare === "function" && typeof v.batch === "function") {
      d1 = v;
      d1Name = k;
    } else if (!r2 && typeof v.get === "function" && typeof v.put === "function" && typeof v.delete === "function") {
      r2 = v;
      r2Name = k;
    }
  }

  return {
    ...src,
    DB: d1,
    RAW_BUCKET: r2,
    __d1_binding_name: d1Name,
    __r2_binding_name: r2Name,
    __env_keys: envKeys,
    __radar_resolved: true,
  };
}

export function classifyRadarError(err, rawEnv) {
  if (err?.httpStatus) {
    return {
      status: Number(err.httpStatus),
      error_code: err.httpStatus === 404 ? "NOT_FOUND" : "HTTP_ERROR",
      error: String(err?.message || "Request error"),
    };
  }
  const resolved = resolveRadarEnv(rawEnv);
  const msg = String(err?.message || err || "Unknown Worker Error");
  const lower = msg.toLowerCase();

  if (err?.code === "MISSING_D1_BINDING" || !resolved.DB) {
    return {
      status: 503,
      error_code: "MISSING_D1_BINDING",
      error: "未检测到 Cloudflare D1 数据库绑定：请在 Cloudflare Dashboard -> Workers & Pages -> ship-fast-radar -> Settings -> Bindings 中添加 D1 绑定（Variable name 填 DB，数据库选 ship-fast-radar-db），或检查 wrangler.toml 中的 database_id 是否属于你自己的 Cloudflare 账号。",
      detected_bindings: resolved.__env_keys,
    };
  }

  if (
    lower.includes("exceeded") ||
    lower.includes("free tier") ||
    lower.includes("quota") ||
    lower.includes("rows read") ||
    lower.includes("daily limit")
  ) {
    return {
      status: 429,
      error_code: "D1_QUOTA_EXCEEDED",
      error: "Cloudflare D1 免费版当日 500 万行读取额度已用尽（将于 UTC 00:00 / 北京时间 08:00 自动重置；本次版本已将单页 D1 扫描行数从 ~231 万行压降至 <1,800 行并开启边缘缓存，重置后免费版每天可支撑数千次访问）。",
      raw_error: msg,
    };
  }

  return {
    status: 500,
    error_code: "D1_RUNTIME_ERROR",
    error: `D1 运行异常: ${msg}`,
    d1_binding_name: resolved.__d1_binding_name,
  };
}

export async function withRadarApiHandler(rawEnv, fn, cacheSeconds = 180) {
  const resolved = resolveRadarEnv(rawEnv);
  try {
    const data = await fn(resolved);
    return jsonResponse(data, 200, cacheSeconds);
  } catch (err) {
    const diag = classifyRadarError(err, resolved);
    return jsonResponse({ ok: false, ...diag }, diag.status, 0);
  }
}

function parseJsonCol(raw, fallback) {
  if (!raw || typeof raw !== "string") return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function formatMb(bytesVal) {
  if (bytesVal === null || bytesVal === undefined) return null;
  const n = Number(bytesVal);
  if (!Number.isFinite(n) || n <= 0) return null;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function safeLikePattern(input, maxInnerBytes = 42) {
  const clean = String(input || "").trim().toLowerCase();
  if (!clean) return "";
  const enc = new TextEncoder();
  let out = "";
  for (const ch of clean) {
    if (enc.encode(out + ch).length > maxInnerBytes) break;
    out += ch;
  }
  return `%${out}%`;
}

function slugifyKeyword(kw) {
  return encodeURIComponent(String(kw || "").trim().toLowerCase());
}

function isAppRisingStar(app) {
  const age = app.age_days !== null && app.age_days !== undefined ? Number(app.age_days) : null;
  const ratings = Number(app.rating_count || 0);
  if (age !== null && age <= 120) {
    const daily = ratings / Math.max(age, 7);
    if (ratings >= 15 || daily >= 0.4 || app.best_chart_rank) return true;
  }
  if (age !== null && age <= 180 && app.best_chart_rank && Number(app.best_chart_rank) <= 100) {
    return true;
  }
  return false;
}

export function buildCursorContextMarkdown(task, competitors, painQuotes) {
  const kw = task.keyword;
  const cat = task.category;
  const score = Number(task.opportunity_score || 0).toFixed(1);
  const bd = task.score_breakdown || {};
  const sigKeys = task.signal_types || parseJsonCol(task.signal_types_json, []);
  const sigSummary = sigKeys.length
    ? sigKeys.map((k) => SIGNAL_LABELS[k] || k).join(" · ")
    : "常规评估赛道";

  const costLabel =
    task.cost_profile === "on_device"
      ? "纯本地运算（SwiftData + CloudKit，零云端 API 边际成本）"
      : "单次轻量多模态 API 调用（仅在关键录入瞬间触发，严控 Token 成本）";

  const parentSuffix =
    task.parent_median_ratings !== null && task.parent_median_ratings !== undefined
      ? `（对比母词 \`${task.source_seed}\` 中位评分数 \`${task.parent_median_ratings}\`，竞争度比值 \`${task.niche_gap_ratio}\`）`
      : "";

  const lines = [
    `# 出海 iOS 订阅工具立项上下文：${kw}`,
    "",
    "## 1. 机会雷达选品快照（四大信号诊断）",
    `- **命中机会信号**：**${sigSummary}**`,
    `- **目标核心词**：\`${kw}\`（源种子词：\`${task.source_seed || kw}\`，层级：\`depth=${task.depth || 0}\`${task.asa_popularity ? ` · **🍏 Apple Ads 官方搜索热度 SP ${task.asa_popularity}/100**` : ""}）`,
    `- **App Store 分类**：${cat}（Genre ID: \`${task.genre_id}\`）`,
    `- **独立开发者胜率分**：**${score} / 100** （真实需求 \`${bd.demand_25 ?? 0}/25\` · 老品痛点 \`${bd.pain_gap_30 ?? 0}/30\` · 长尾与语系套利 \`${bd.competition_arbitrage_25 ?? 0}/25\` · 交付安全 \`${bd.execution_safety_20 ?? 0}/20\`）`,
    `- **前 20 名评分数中位数**：\`${task.median_rating_count || 0}\`${parentSuffix}`,
    `- **新秀黑马数（≤120天起量包）**：\`${task.rising_star_count || 0}\` 款 | **近90天低评跟风新包**：\`${task.clone_stampede_count || 0}\` 款`,
    `- **推荐技术与成本形态**：${costLabel}`,
    "",
    "## 2. 头部真实竞品全维软肋与定价基准",
  ];

  if (competitors && competitors.length > 0) {
    lines.push(
      "| 排名 | 竞品名称与副标题 | 角色与矩阵 | 总评分 / 当前版评分 | 估算月下载 / 总月收入 | 距上次更新 | 缺失高付费语系 | 已提取内购档位 |",
      "| :- | :- | :- | :- | :- | :- | :- | :- |"
    );
    for (const comp of competitors.slice(0, 6)) {
      const missing = (comp.missing_tier1_locales || []).join(", ") || "齐全";
      const tiers = comp.iap_tiers || [];
      const tierStr = tiers.length
        ? tiers.slice(0, 3).map((t) => `${t.title} ${t.price}`).join(" / ")
        : comp.has_iap_badge
          ? "含内购（待抓明细）"
          : "未提取/纯免";
      const staleDays = comp.days_since_update;
      const staleStr = staleDays !== null && staleDays !== undefined ? `${staleDays} 天前` : "未知";
      const rVal = comp.rating ?? "-";
      let rCell = `${rVal}★ (${comp.rating_count || 0})`;
      if (comp.current_version_rating && comp.current_version_rating !== comp.rating) {
        rCell += ` / 现版${comp.current_version_rating}★`;
      }
      let roleTag = comp.is_rising_star
        ? "🚀 新秀黑马"
        : (comp.rating !== null && Number(comp.rating) < 4.0) ||
            (staleDays !== null && Number(staleDays) >= 270)
          ? "🔥 低分/断更靶子"
          : "常规竞品";
      if ((comp.artist_app_count_in_db || 1) >= 2) {
        roleTag += ` · 同厂${comp.artist_app_count_in_db}包`;
      }
      const sub = comp.subtitle ? ` — *${comp.subtitle}*` : "";
      const est = comp.revenue_estimate || estimateAppRevenue(comp);
      const revCell =
        est.total_monthly_revenue_mid > 0
          ? `${formatCompactCount(est.monthly_downloads_low)}–${formatCompactCount(est.monthly_downloads_high)} / ${formatCompactUsd(est.total_monthly_revenue_low)}–${formatCompactUsd(est.total_monthly_revenue_high)}`
          : `${formatCompactCount(est.monthly_downloads_low)}–${formatCompactCount(est.monthly_downloads_high)} / 未抓内购`;
      lines.push(
        `| #${comp.rank} | ${comp.name} (\`id${comp.app_id}\`)${sub} | ${roleTag} | ${rCell} | ${revCell} | ${staleStr} | ${missing} | ${tierStr} |`
      );
    }

    const withDesc = competitors.slice(0, 3).filter((c) => c.description);
    if (withDesc.length > 0) {
      lines.push("", "### 头部竞品官方功能定位摘录（Apple 商店原文）");
      for (const c of withDesc) {
        const cleanDesc = String(c.description).replace(/\s+/g, " ").trim().slice(0, 220);
        const webNote = c.seller_url ? ` | 官网: ${c.seller_url}` : "";
        lines.push(`- **#${c.rank} ${c.name}**（v${c.version || "?"}${webNote}）：${cleanDesc}...`);
      }
    }
  } else {
    lines.push("- 当前关键词尚未执行竞品抓取。");
  }

  lines.push("", "## 3. 真实用户 1–2 星差评痛点证据（MVP 必须针对性解决）");
  if (painQuotes && painQuotes.length > 0) {
    painQuotes.slice(0, 6).forEach((q, idx) => {
      const bodyClean = String(q.body || "").replace(/\s+/g, " ").trim();
      lines.push(
        `${idx + 1}. **[${q.app_name || "竞品"} · ${q.rating}★ · ${q.days_ago ?? "?"}天前]** *${q.title || ""}* — "${bodyClean}"`
      );
    });
  } else {
    lines.push("- 暂无已入库的 1–2 星文字差评样本。");
  }

  lines.push(
    "",
    "## 4. 交付给 Coding Agent 的产品与架构约束",
    "- **差异化切入指令（The Wedge）**：直接针对上方命中的机会信号、竞品功能定位盲区与 1–2 星差评断层，设计 15 秒内跑通核心爽点的极简工作流。",
    "- **混合变现结构**：采用 StoreKit 2 / RevenueCat 混合付费墙（月订冲刺卡 + 主推年订含免费试用 + Lifetime 终身买断锚点），底部严格展示恢复购买、EULA 与隐私政策以符合 Apple Guideline 3.1.2。",
    "- **原生“苹果味”护城河（防 Guideline 4.2 / 4.3 拒审）**：免注册登录（SwiftData 本地优先 + iCloud 同步），提供至少 1 个高实用度桌面/锁屏 Widget、CoreSpotlight 系统搜索与克制的 Haptics 震动反馈。",
    "- **首发多语系套利**：基于上方竞品缺失的一线语系，通过 `Localizable.xcstrings` 与 `asc` CLI 同步准备美英及缺失语系（DE / JA / FR / ES）的本地化元数据。",
    "",
    "请先基于以上真实市场上下文，输出：",
    "1. 严格克制的 3–4 个核心页面信息架构与「本期不做（Non-goals）」清单；",
    "2. SwiftData 核心数据模型代码；",
    "3. 针对上述差评痛点改写的 3 屏 Onboarding 与混合付费墙英文文案。"
  );

  return lines.join("\n") + "\n";
}

function constantTimeEqual(aStr, bStr) {
  const enc = new TextEncoder();
  const a = enc.encode(String(aStr || ""));
  const b = enc.encode(String(bStr || ""));
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i += 1) {
    diff |= (a[i] || 0) ^ (b[i] || 0);
  }
  return diff === 0 && a.length > 0;
}

export function hasValidAdminToken(env) {
  const raw = String(env?.RADAR_ADMIN_TOKEN || "").trim();
  if (raw.length < 8) return false;
  const lower = raw.toLowerCase();
  if (
    lower.includes("xxxx") ||
    lower.includes("your-") ||
    lower.includes("change-me") ||
    lower.includes("placeholder")
  ) {
    return false;
  }
  return true;
}

/**
 * Production Fail-Closed Write Authorization:
 * - Public internet / Cloudflare Edge requests ALWAYS require a valid `RADAR_ADMIN_TOKEN`
 *   presented via `Authorization: Bearer <token>` or `X-Radar-Admin-Token: <token>`
 *   verified in constant time (never URL query strings).
 * - If `RADAR_ADMIN_TOKEN` is unconfigured, ONLY direct local loopback (`127.0.0.1` / `localhost`)
 *   with zero Cloudflare proxy headers (`cf-connecting-ip` / `cf-ray`) is allowed.
 */
export function checkWriteAuth(request, env) {
  if (!request || typeof request.headers?.get !== "function") return false;
  if (hasValidAdminToken(env)) {
    const expected = String(env.RADAR_ADMIN_TOKEN).trim();
    const auth = String(request.headers.get("Authorization") || "").trim();
    if (auth.toLowerCase().startsWith("bearer ")) {
      const provided = auth.slice(7).trim();
      if (constantTimeEqual(provided, expected)) return true;
    }
    const headerTok = String(request.headers.get("X-Radar-Admin-Token") || "").trim();
    if (headerTok && constantTimeEqual(headerTok, expected)) return true;
    return false;
  }

  // Fail-closed whenever Cloudflare edge headers exist or host is non-loopback
  if (request.headers.get("cf-connecting-ip") || request.headers.get("cf-ray")) {
    return false;
  }
  try {
    const url = new URL(request.url);
    const host = String(url.hostname || "").toLowerCase();
    return host === "127.0.0.1" || host === "localhost" || host === "[::1]";
  } catch {
    return false;
  }
}

let _schemaReady = false;

const SYSTEM_V4_TABLE_AND_INDEX_STMTS = [
  "CREATE TABLE IF NOT EXISTS app_price_snapshots (app_id TEXT NOT NULL, country TEXT NOT NULL, snapshot_date TEXT NOT NULL, download_price REAL DEFAULT 0.0, has_iap_badge INTEGER DEFAULT 0, effective_monthly_usd REAL DEFAULT 0.0, min_sub_usd REAL, max_sub_usd REAL, iap_count INTEGER DEFAULT 0, iap_fingerprint TEXT NOT NULL DEFAULT '', iap_tiers_json TEXT, version TEXT, rating REAL, rating_count INTEGER DEFAULT 0, low_star_30d INTEGER DEFAULT 0, captured_at TEXT NOT NULL, PRIMARY KEY (app_id, country, snapshot_date))",
  "CREATE TABLE IF NOT EXISTS radar_anomalies (anomaly_id TEXT NOT NULL, country TEXT NOT NULL, detected_date TEXT NOT NULL, anomaly_type TEXT NOT NULL, severity TEXT NOT NULL DEFAULT 'HIGH', app_id TEXT NOT NULL, app_name TEXT, primary_keyword TEXT, asa_popularity INTEGER, headline TEXT NOT NULL, detail_json TEXT, metric_before REAL, metric_after REAL, delta_value REAL, detected_at TEXT NOT NULL, PRIMARY KEY (anomaly_id, country))",
  "CREATE INDEX IF NOT EXISTS idx_rankings_app_rank ON keyword_app_rankings (country, app_id, search_rank ASC, keyword)",
  "CREATE INDEX IF NOT EXISTS idx_snapshots_country_date ON app_snapshots (country, snapshot_date DESC, app_id, rating_count, rating, best_search_rank, chart_rank, chart_type)",
  "CREATE INDEX IF NOT EXISTS idx_apps_country_ratings ON apps (country, rating_count DESC, app_id)",
  "CREATE INDEX IF NOT EXISTS idx_kt_updated_at ON keyword_tasks (country, updated_at)",
  "CREATE INDEX IF NOT EXISTS idx_apps_updated_at ON apps (country, updated_at)",
  "CREATE INDEX IF NOT EXISTS idx_price_snaps_app_date ON app_price_snapshots (country, app_id, snapshot_date DESC)",
  "CREATE INDEX IF NOT EXISTS idx_anomalies_date ON radar_anomalies (country, detected_date DESC, anomaly_type, severity)",
];

export async function ensureD1Schema(rawEnv) {
  const env = resolveRadarEnv(rawEnv);
  if (!env.DB) {
    const bindErr = new Error("Missing Cloudflare D1 database binding (DB)");
    bindErr.code = "MISSING_D1_BINDING";
    throw bindErr;
  }
  if (_schemaReady) return env;
  try {
    await env.DB.prepare(
      "SELECT asa_popularity, asa_trend_json, asa_multi_country_json, external_signals_json FROM keyword_tasks LIMIT 1"
    ).first();
    try {
      await env.DB.batch(SYSTEM_V4_TABLE_AND_INDEX_STMTS.map((s) => env.DB.prepare(s)));
    } catch (ddlErr) {
      const ddlMsg = String(ddlErr?.message || ddlErr || "").toLowerCase();
      if (
        ddlMsg.includes("write limit") ||
        ddlMsg.includes("exceeded") ||
        ddlMsg.includes("readonly") ||
        ddlMsg.includes("7500")
      ) {
        // Read queries must remain available even if D1 free-tier daily write quota is temporarily full.
      } else {
        throw ddlErr;
      }
    }
    _schemaReady = true;
    return env;
  } catch (err) {
    const msg = String(err?.message || err || "");
    if (msg.includes("no such column")) {
      for (const alterSql of [
        "ALTER TABLE keyword_tasks ADD COLUMN asa_popularity INTEGER",
        "ALTER TABLE keyword_tasks ADD COLUMN asa_popularity_in_genre INTEGER",
        "ALTER TABLE keyword_tasks ADD COLUMN asa_rank_in_genre INTEGER",
        "ALTER TABLE keyword_tasks ADD COLUMN asa_genre TEXT",
        "ALTER TABLE keyword_tasks ADD COLUMN asa_popularity_source TEXT",
        "ALTER TABLE keyword_tasks ADD COLUMN asa_fetched_at TEXT",
        "ALTER TABLE keyword_tasks ADD COLUMN asa_trend_json TEXT",
        "ALTER TABLE keyword_tasks ADD COLUMN asa_multi_country_json TEXT",
        "ALTER TABLE keyword_tasks ADD COLUMN external_signals_json TEXT",
        "ALTER TABLE keyword_hints ADD COLUMN asa_popularity INTEGER",
        "ALTER TABLE apps ADD COLUMN cross_platform_json TEXT",
      ]) {
        await env.DB.prepare(alterSql).run().catch(() => {});
      }
      await env.DB.batch([
        env.DB.prepare("CREATE TABLE IF NOT EXISTS asa_search_terms (country TEXT NOT NULL, genre TEXT NOT NULL, search_term TEXT NOT NULL, popularity_1_100 INTEGER NOT NULL, popularity_in_genre INTEGER, rank_in_genre INTEGER, popularity_1_5 INTEGER, period_start TEXT, raw_json TEXT, captured_at TEXT NOT NULL, PRIMARY KEY (country, genre, search_term))"),
        ...SYSTEM_V4_TABLE_AND_INDEX_STMTS.map((s) => env.DB.prepare(s)),
      ]).catch(() => {});
      _schemaReady = true;
      return env;
    }
    if (!msg.includes("no such table")) throw err;
    await env.DB.batch([
      env.DB.prepare("CREATE TABLE IF NOT EXISTS scan_runs (run_id INTEGER PRIMARY KEY AUTOINCREMENT, country TEXT NOT NULL, started_at TEXT NOT NULL, finished_at TEXT, status TEXT NOT NULL DEFAULT 'RUNNING', notes TEXT)"),
      env.DB.prepare("CREATE TABLE IF NOT EXISTS keyword_tasks (keyword TEXT NOT NULL, country TEXT NOT NULL, seed_order INTEGER NOT NULL DEFAULT 999, source_seed TEXT NOT NULL, category TEXT NOT NULL, genre_id INTEGER NOT NULL, intent_type TEXT DEFAULT 'tracker_log', cost_profile TEXT DEFAULT 'on_device', depth INTEGER NOT NULL DEFAULT 0, hint_rank INTEGER, stage TEXT NOT NULL DEFAULT 'PENDING', attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT, ranking_source TEXT, result_count INTEGER DEFAULT 0, median_rating_count INTEGER DEFAULT 0, parent_median_ratings INTEGER, niche_gap_ratio REAL, clone_stampede_count INTEGER DEFAULT 0, is_vibe_coding_crowded INTEGER DEFAULT 0, rising_star_count INTEGER DEFAULT 0, pain_target_count INTEGER DEFAULT 0, top5_missing_locale_avg REAL DEFAULT 0.0, max_monthly_reviews REAL DEFAULT 0.0, signal_types_json TEXT DEFAULT '[]', opportunity_score REAL DEFAULT 0.0, score_breakdown_json TEXT, asa_popularity INTEGER, asa_popularity_in_genre INTEGER, asa_rank_in_genre INTEGER, asa_genre TEXT, asa_popularity_source TEXT, asa_fetched_at TEXT, has_raw_hints INTEGER DEFAULT 0, has_raw_search INTEGER DEFAULT 0, r2_hints_key TEXT, r2_search_key TEXT, updated_at TEXT NOT NULL, completed_at TEXT, PRIMARY KEY (keyword, country))"),
      env.DB.prepare("CREATE TABLE IF NOT EXISTS keyword_hints (keyword TEXT NOT NULL, country TEXT NOT NULL, rank INTEGER NOT NULL, hint_term TEXT NOT NULL, priority INTEGER, is_enqueued INTEGER DEFAULT 0, asa_popularity INTEGER, raw_json TEXT, captured_at TEXT NOT NULL, PRIMARY KEY (keyword, country, rank))"),
      env.DB.prepare("CREATE TABLE IF NOT EXISTS asa_search_terms (country TEXT NOT NULL, genre TEXT NOT NULL, search_term TEXT NOT NULL, popularity_1_100 INTEGER NOT NULL, popularity_in_genre INTEGER, rank_in_genre INTEGER, popularity_1_5 INTEGER, period_start TEXT, raw_json TEXT, captured_at TEXT NOT NULL, PRIMARY KEY (country, genre, search_term))"),
      env.DB.prepare("CREATE TABLE IF NOT EXISTS apps (app_id TEXT NOT NULL, country TEXT NOT NULL, bundle_id TEXT, name TEXT, censored_name TEXT, subtitle TEXT, promotional_text TEXT, artist_id INTEGER, seller_name TEXT, artist_name TEXT, artist_view_url TEXT, seller_url TEXT, support_url TEXT, privacy_policy_url TEXT, primary_genre TEXT, primary_genre_id INTEGER, genres_json TEXT, genre_ids_json TEXT, download_price REAL DEFAULT 0.0, formatted_price TEXT, currency TEXT, rating REAL, rating_count INTEGER DEFAULT 0, current_version_rating REAL, current_version_rating_count INTEGER, release_date TEXT, age_days INTEGER, last_updated TEXT, days_since_update INTEGER, version TEXT, minimum_os_version TEXT, file_size_bytes INTEGER, content_advisory_rating TEXT, advisories_json TEXT, supported_devices_json TEXT, features_json TEXT, is_game_center_enabled INTEGER, is_vpp_licensed INTEGER, artwork_palette_json TEXT, icon_url_60 TEXT, icon_url_100 TEXT, icon_url_512 TEXT, screenshot_urls_json TEXT, ipad_screenshot_urls_json TEXT, appletv_screenshot_urls_json TEXT, video_previews_json TEXT, description TEXT, release_notes TEXT, chart_summary TEXT, languages_json TEXT, language_count INTEGER DEFAULT 0, missing_tier1_locales_json TEXT, store_url TEXT, has_iap_badge INTEGER DEFAULT 0, iap_tiers_json TEXT, chart_position_json TEXT, version_history_json TEXT, privacy_types_json TEXT, rating_histogram_json TEXT, similar_apps_json TEXT, more_by_developer_json TEXT, in_app_events_json TEXT, editorial_items_json TEXT, featured_reviews_json TEXT, capabilities_json TEXT, written_reviews_last_30d INTEGER, est_monthly_written_reviews REAL, low_star_sample_count INTEGER, best_chart_rank INTEGER, best_chart_type TEXT, has_raw_lookup INTEGER DEFAULT 0, has_raw_chart INTEGER DEFAULT 0, has_raw_web INTEGER DEFAULT 0, r2_lookup_key TEXT, r2_chart_key TEXT, r2_web_key TEXT, deep_fetched_at TEXT, web_fetched_at TEXT, updated_at TEXT NOT NULL, PRIMARY KEY (app_id, country))"),
      env.DB.prepare("CREATE TABLE IF NOT EXISTS keyword_app_rankings (keyword TEXT NOT NULL, country TEXT NOT NULL, search_rank INTEGER NOT NULL, app_id TEXT NOT NULL, ranking_source TEXT, captured_at TEXT NOT NULL, PRIMARY KEY (keyword, country, search_rank))"),
      env.DB.prepare("CREATE TABLE IF NOT EXISTS app_snapshots (app_id TEXT NOT NULL, country TEXT NOT NULL, snapshot_date TEXT NOT NULL, rating_count INTEGER DEFAULT 0, rating REAL, best_search_rank INTEGER, chart_rank INTEGER, chart_type TEXT, captured_at TEXT NOT NULL, PRIMARY KEY (app_id, country, snapshot_date))"),
      env.DB.prepare("CREATE TABLE IF NOT EXISTS app_reviews (app_id TEXT NOT NULL, country TEXT NOT NULL, review_id TEXT NOT NULL, author_name TEXT, author_uri TEXT, rating INTEGER NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, version TEXT, vote_sum INTEGER DEFAULT 0, vote_count INTEGER DEFAULT 0, review_updated TEXT NOT NULL, days_ago INTEGER, r2_raw_key TEXT, captured_at TEXT NOT NULL, PRIMARY KEY (app_id, country, review_id))"),
      env.DB.prepare("CREATE TABLE IF NOT EXISTS pain_reviews (app_id TEXT NOT NULL, country TEXT NOT NULL, rating INTEGER NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, version TEXT, review_updated TEXT NOT NULL, days_ago INTEGER, captured_at TEXT NOT NULL, PRIMARY KEY (app_id, country, review_updated, title))"),
      env.DB.prepare("CREATE TABLE IF NOT EXISTS app_relations (source_app_id TEXT NOT NULL, country TEXT NOT NULL, relation_type TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0, target_app_id TEXT NOT NULL, target_name TEXT, target_subtitle TEXT, target_icon_url TEXT, target_store_url TEXT, raw_json TEXT, captured_at TEXT NOT NULL, PRIMARY KEY (source_app_id, country, relation_type, target_app_id))"),
      ...SYSTEM_V4_TABLE_AND_INDEX_STMTS.map((s) => env.DB.prepare(s)),
    ]);
    _schemaReady = true;
    return env;
  }
}

export async function getStatsData(rawEnv, country = "US") {
  const preEnv = resolveRadarEnv(rawEnv);
  const cc = country.toUpperCase();
  const cacheKey = `stats:${cc}`;
  const cached = getIsolateCache(cacheKey);
  if (cached) return cached;
  const r2Meta = await readR2SnapshotWithMeta(preEnv, `stats_${cc}`);
  if (r2Meta?.data) {
    const hydrated = {
      ...r2Meta.data,
      storage_backend: preEnv.RAW_BUCKET ? "cloudflare-d1+r2" : "cloudflare-d1",
      db_file: `D1(${preEnv.__d1_binding_name || "DB"}) + R2(${preEnv.__r2_binding_name || "unbound"})`,
      binding_info: {
        d1_binding: preEnv.__d1_binding_name || "DB",
        r2_binding: preEnv.__r2_binding_name || null,
        r2_bound: Boolean(preEnv.RAW_BUCKET),
      },
      data_source: "r2_snapshot",
      generated_at: r2Meta.generated_at,
    };
    return setIsolateCache(cacheKey, hydrated, 300_000);
  }
  const env = await ensureD1Schema(preEnv);

  // Single pass over keyword_tasks (~280 rows instead of 4 separate queries) + single pass over apps
  const [ktRes, appAggRow, countsRow] = await Promise.all([
    env.DB.prepare(
      "SELECT stage, category, signal_types_json, asa_popularity FROM keyword_tasks WHERE country = ?"
    )
      .bind(cc)
      .all(),
    env.DB.prepare(
      `SELECT COUNT(*) AS total_apps,
              SUM(CASE WHEN has_raw_lookup = 1 THEN 1 ELSE 0 END) AS full_lookup_apps,
              SUM(CASE WHEN has_raw_chart = 1 THEN 1 ELSE 0 END) AS chart_raw_apps,
              SUM(CASE WHEN has_raw_web = 1 THEN 1 ELSE 0 END) AS web_raw_apps
       FROM apps
       WHERE country = ?`
    )
      .bind(cc)
      .first(),
    env.DB.prepare(
      `SELECT
         (SELECT COUNT(*) FROM (SELECT artist_id FROM apps WHERE country = ? AND artist_id IS NOT NULL GROUP BY artist_id HAVING COUNT(*) >= 2)) AS multi_dev_cnt,
         (SELECT COUNT(*) FROM pain_reviews WHERE country = ?) AS pain_cnt,
         (SELECT COUNT(*) FROM app_reviews WHERE country = ?) AS all_rev_cnt,
         (SELECT COUNT(*) FROM app_relations WHERE country = ?) AS rel_cnt`
    )
      .bind(cc, cc, cc, cc)
      .first(),
  ]);

  const taskStages = {};
  const catMap = new Map();
  const signalCounts = {
    rising_velocity: 0,
    pain_gap: 0,
    niche_keyword_gap: 0,
    localization_arbitrage: 0,
  };
  let asaTracksCnt = 0;

  for (const r of ktRes.results || []) {
    const st = r.stage || "PENDING";
    taskStages[st] = (taskStages[st] || 0) + 1;
    if (r.asa_popularity !== null && r.asa_popularity !== undefined) {
      asaTracksCnt += 1;
    }
    const catName = r.category || "Utilities";
    if (!catMap.has(catName)) {
      catMap.set(catName, { category: catName, total_cnt: 0, scanned_cnt: 0 });
    }
    const bucket = catMap.get(catName);
    bucket.total_cnt += 1;
    if (st === "DONE" || st === "SKIPPED_LOW_SIGNAL") bucket.scanned_cnt += 1;
    if (st === "DONE") {
      const arr = parseJsonCol(r.signal_types_json, []);
      for (const k of arr) {
        if (k in signalCounts) signalCounts[k] += 1;
      }
    }
  }

  const categories = Array.from(catMap.values()).sort((a, b) =>
    a.category.localeCompare(b.category)
  );

  const result = {
    country: cc,
    storage_backend: env.RAW_BUCKET ? "cloudflare-d1+r2" : "cloudflare-d1",
    db_file: `D1(${env.__d1_binding_name || "DB"}) + R2(${env.__r2_binding_name || "unbound"})`,
    binding_info: {
      d1_binding: env.__d1_binding_name || "DB",
      r2_binding: env.__r2_binding_name || null,
      r2_bound: Boolean(env.RAW_BUCKET),
    },
    data_source: "d1_live",
    generated_at: new Date().toISOString(),
    task_stages: taskStages,
    signal_counts: signalCounts,
    total_unique_apps: Number(appAggRow?.total_apps || 0),
    apps_with_full_lookup: Number(appAggRow?.full_lookup_apps || 0),
    apps_with_chart_raw: Number(appAggRow?.chart_raw_apps || 0),
    web_enriched_apps: Number(appAggRow?.web_raw_apps || 0),
    multi_app_developers: Number(countsRow?.multi_dev_cnt || 0),
    stored_pain_quotes: Number(countsRow?.pain_cnt || 0),
    stored_all_reviews: Number(countsRow?.all_rev_cnt || 0),
    stored_app_relations: Number(countsRow?.rel_cnt || 0),
    tracks_with_official_asa: asaTracksCnt,
    categories,
    scanner: { is_running: false, active_mode: "", last_error: null },
  };
  writeR2Snapshot(env, `stats_${cc}`, result);
  return setIsolateCache(cacheKey, result, 300_000);
}

export async function getOpportunitiesData(rawEnv, opts = {}) {
  const preEnv = resolveRadarEnv(rawEnv);
  const cc = (opts.country || preEnv.DEFAULT_COUNTRY || "US").toUpperCase();
  const oppCacheKey = `opps:${cc}:${JSON.stringify(opts)}`;
  const cachedOpp = getIsolateCache(oppCacheKey);
  if (cachedOpp) return cachedOpp;
  const category = opts.category || "ALL";
  const signalType = opts.signal_type || "ALL";
  const minScore = Number(opts.min_score || 0);
  const minRev = Number(opts.min_monthly_revenue ?? opts.min_mrr ?? 0);
  const crowding = opts.crowding || "all";
  const replicabilityFilter = String(opts.replicability || "ALL").toUpperCase();
  const stageMode = opts.stage || "SCANNED";
  const costProfile = opts.cost_profile || "ALL";
  const searchQ = opts.q || "";
  const sortBy = opts.sort || "score_desc";

  // Zero-D1-Read Fast Path: serve ALL DONE/SCANNED filter & sort views from master isolate/R2 snapshot!
  if (stageMode === "SCANNED" || stageMode === "DONE") {
    let masterDone = getIsolateCache(`opps:master:${cc}`);
    if (!masterDone) {
      const r2Master = await readR2Snapshot(preEnv, `opps_master_${cc}`);
      if (r2Master && Array.isArray(r2Master.items)) {
        masterDone = r2Master.items;
        setIsolateCache(`opps:master:${cc}`, masterDone, 300_000);
      }
    }
    if (masterDone) {
      return setIsolateCache(
        oppCacheKey,
        filterMasterDoneItems(masterDone, opts),
        180_000
      );
    }
  }
  const env = await ensureD1Schema(preEnv);

  const where = ["t.country = ?"];
  const params = [cc];

  if (stageMode === "SCANNED" || stageMode === "DONE") {
    where.push("t.stage = 'DONE'");
  } else if (stageMode === "SKIPPED") {
    where.push("t.stage = 'SKIPPED_LOW_SIGNAL'");
  } else if (stageMode === "PENDING") {
    where.push("t.stage NOT IN ('DONE', 'SKIPPED_LOW_SIGNAL')");
  }

  if (category && category.toUpperCase() !== "ALL") {
    where.push("LOWER(t.category) = LOWER(?)");
    params.push(category);
  }

  if (signalType && signalType.toUpperCase() !== "ALL") {
    where.push("COALESCE(t.signal_types_json, '[]') LIKE ?");
    params.push(`%${signalType.slice(0, 32)}%`);
  }

  if (minScore > 0 && stageMode !== "PENDING") {
    where.push("COALESCE(t.opportunity_score, 0) >= ?");
    params.push(minScore);
  }

  if (crowding === "safe_only") {
    where.push("COALESCE(t.clone_stampede_count, 0) < 3");
  } else if (crowding === "warning") {
    where.push("COALESCE(t.clone_stampede_count, 0) BETWEEN 3 AND 4");
  } else if (crowding === "crowded") {
    where.push("COALESCE(t.clone_stampede_count, 0) >= 5");
  }

  if (costProfile && costProfile.toUpperCase() !== "ALL") {
    where.push("t.cost_profile = ?");
    params.push(costProfile);
  }

  const qInfo = parseAppSearchQuery(searchQ);
  const qLike = safeLikePattern(qInfo.clean, 42);
  if (qInfo.exactAppId) {
    where.push(`EXISTS (
      SELECT 1 FROM keyword_app_rankings r
      WHERE r.keyword = t.keyword AND r.country = t.country AND r.app_id = ?
    )`);
    params.push(qInfo.exactAppId);
  } else if (qLike) {
    where.push(`(
      LOWER(t.keyword) LIKE ?
      OR LOWER(t.category) LIKE ?
      OR EXISTS (
        SELECT 1 FROM keyword_app_rankings r
        JOIN apps a ON a.app_id = r.app_id AND a.country = r.country
        WHERE r.keyword = t.keyword AND r.country = t.country
          AND (
            LOWER(COALESCE(a.name, '')) LIKE ?
            OR LOWER(COALESCE(a.subtitle, '')) LIKE ?
            OR LOWER(COALESCE(a.seller_name, '')) LIKE ?
            OR LOWER(COALESCE(a.bundle_id, '')) LIKE ?
          )
      )
      OR EXISTS (
        SELECT 1 FROM keyword_app_rankings r
        JOIN pain_reviews p ON p.app_id = r.app_id AND p.country = r.country
        WHERE r.keyword = t.keyword AND r.country = t.country
          AND (LOWER(p.title) LIKE ? OR LOWER(p.body) LIKE ?)
      )
    )`);
    params.push(qLike, qLike, qLike, qLike, qLike, qLike, qLike, qLike);
  }

  const orderMap = {
    score_desc: "t.opportunity_score DESC, t.pain_target_count DESC, t.seed_order ASC, t.depth ASC",
    score_asc: "t.opportunity_score ASC, t.pain_target_count DESC",
    asa_desc: "COALESCE(t.asa_popularity, -1) DESC, t.opportunity_score DESC",
    asa_asc: "COALESCE(t.asa_popularity, 999) ASC, t.opportunity_score DESC",
    rising_desc: "t.rising_star_count DESC, t.max_monthly_reviews DESC, t.opportunity_score DESC",
    pain_desc: "t.pain_target_count DESC, t.opportunity_score DESC",
    demand_desc: "t.max_monthly_reviews DESC, t.median_rating_count DESC",
    clones_asc: "t.clone_stampede_count ASC, t.opportunity_score DESC",
    clones_desc: "t.clone_stampede_count DESC, t.opportunity_score DESC",
    median_ratings_asc: "t.median_rating_count ASC, t.opportunity_score DESC",
    median_ratings_desc: "t.median_rating_count DESC, t.opportunity_score DESC",
    seed_order: "t.seed_order ASC, t.depth ASC, COALESCE(t.hint_rank, 0) ASC, t.keyword ASC",
  };
  const orderClause =
    stageMode === "PENDING"
      ? orderMap.seed_order
      : orderMap[sortBy] || orderMap.score_desc;

  const taskRes = await env.DB.prepare(
    `SELECT keyword, country, seed_order, source_seed, category, genre_id,
            intent_type, cost_profile, depth, hint_rank, stage,
            ranking_source, result_count, median_rating_count, parent_median_ratings,
            niche_gap_ratio, clone_stampede_count, is_vibe_coding_crowded,
            rising_star_count, pain_target_count, top5_missing_locale_avg,
            max_monthly_reviews, signal_types_json, opportunity_score,
            score_breakdown_json, asa_popularity, asa_popularity_in_genre,
            asa_rank_in_genre, asa_genre, asa_popularity_source, asa_fetched_at,
            asa_trend_json, asa_multi_country_json, external_signals_json,
            has_raw_hints, has_raw_search, updated_at
     FROM keyword_tasks t
     WHERE ${where.join(" AND ")}
     ORDER BY ${orderClause}
     LIMIT 250`
  )
    .bind(...params)
    .all();

  const tasks = taskRes.results || [];
  if (tasks.length === 0) {
    return { count: 0, items: [] };
  }

  // Pre-fetch multi-app studio counts via covering index idx_apps_artist (eliminates 1,350 correlated subqueries)
  let studioCountsMap = getIsolateCache(`studioCounts:${cc}`);
  if (!studioCountsMap) {
    const stRes = await env.DB.prepare(
      "SELECT artist_id, COUNT(*) AS cnt FROM apps WHERE country = ? AND artist_id IS NOT NULL GROUP BY artist_id HAVING COUNT(*) >= 2"
    )
      .bind(cc)
      .all();
    studioCountsMap = new Map();
    for (const sr of stRes.results || []) {
      studioCountsMap.set(Number(sr.artist_id), Number(sr.cnt));
    }
    setIsolateCache(`studioCounts:${cc}`, studioCountsMap, 600_000);
  }

  const kwFilterSql =
    tasks.length <= 45
      ? ` AND r.keyword IN (${tasks.map(() => "?").join(",")})`
      : "";
  const compBinds = tasks.length <= 45 ? [cc, ...tasks.map((t) => t.keyword)] : [cc];

  const compRes = await env.DB.prepare(
    `SELECT r.keyword, r.search_rank,
            a.app_id, a.artist_id, a.name, a.subtitle, a.seller_name, a.seller_url,
            a.primary_genre, a.download_price,
            COALESCE(a.icon_url_100, a.icon_url_60) AS icon_url_100,
            a.rating, a.rating_count, a.current_version_rating,
            a.age_days, a.days_since_update, a.version, a.minimum_os_version,
            a.file_size_bytes, SUBSTR(a.description, 1, 260) AS description_excerpt,
            a.best_chart_rank, a.best_chart_type, a.missing_tier1_locales_json,
            a.has_iap_badge, a.iap_tiers_json, a.est_monthly_written_reviews,
            a.editorial_items_json, a.store_url,
            CASE WHEN a.ipad_screenshot_urls_json IS NOT NULL AND a.ipad_screenshot_urls_json != '[]' THEN 1 ELSE 0 END AS has_ipad
     FROM keyword_app_rankings r
     JOIN apps a ON a.app_id = r.app_id AND a.country = r.country
     WHERE r.country = ? AND r.search_rank <= 6${kwFilterSql}
     ORDER BY r.keyword ASC, r.search_rank ASC`
  )
    .bind(...compBinds)
    .all();

  const compsByKw = new Map();
  const neededAppIds = new Set();
  const activeKwSet = new Set(tasks.map((t) => t.keyword));

  for (const row of compRes.results || []) {
    if (!activeKwSet.has(row.keyword)) continue;
    row.studio_app_count =
      row.artist_id !== null && row.artist_id !== undefined
        ? studioCountsMap.get(Number(row.artist_id)) || 1
        : 1;
    if (!compsByKw.has(row.keyword)) compsByKw.set(row.keyword, []);
    compsByKw.get(row.keyword).push(row);
    neededAppIds.add(String(row.app_id));
  }

  let quotesByApp = new Map();
  let revSignalsByApp = new Map();
  if (neededAppIds.size > 0) {
    const cachedRevBundle = getIsolateCache(`revBundle:${cc}`);
    if (cachedRevBundle) {
      quotesByApp = cachedRevBundle.quotesByApp;
      revSignalsByApp = cachedRevBundle.revSignalsByApp;
    } else {
      const [qRes, revChRes] = await Promise.all([
        env.DB.prepare(
          `SELECT app_id, rating, title, body, version, days_ago
           FROM (
             SELECT app_id, rating, title, body, version, days_ago,
                    ROW_NUMBER() OVER (PARTITION BY app_id ORDER BY COALESCE(days_ago, 9999) ASC) AS rn
             FROM pain_reviews
             WHERE country = ?
           )
           WHERE rn <= 2`
        )
          .bind(cc)
          .all(),
        env.DB.prepare(
          `SELECT app_id,
                  COUNT(*) AS total_checked,
                  SUM(CASE WHEN LOWER(body) LIKE '%tiktok%' OR LOWER(title) LIKE '%tiktok%' THEN 1 ELSE 0 END) AS tiktok,
                  SUM(CASE WHEN LOWER(body) LIKE '%reddit%' OR LOWER(title) LIKE '%reddit%' THEN 1 ELSE 0 END) AS reddit,
                  SUM(CASE WHEN LOWER(body) LIKE '%instagram%' OR LOWER(body) LIKE '%reels%' THEN 1 ELSE 0 END) AS instagram,
                  SUM(CASE WHEN LOWER(body) LIKE '%youtube%' THEN 1 ELSE 0 END) AS youtube,
                  SUM(CASE WHEN LOWER(body) LIKE '%saw an ad%' OR LOWER(body) LIKE '%from an ad%' OR LOWER(body) LIKE '%facebook ad%' OR LOWER(body) LIKE '%tiktok ad%' THEN 1 ELSE 0 END) AS ads
           FROM app_reviews
           WHERE country = ?
           GROUP BY app_id`
        )
          .bind(cc)
          .all(),
      ]);

      const allQuotesMap = new Map();
      for (const qr of qRes.results || []) {
        const aid = String(qr.app_id);
        if (!allQuotesMap.has(aid)) allQuotesMap.set(aid, []);
        allQuotesMap.get(aid).push(qr);
      }
      const allSignalsMap = new Map();
      for (const rc of revChRes.results || []) {
        const aid = String(rc.app_id);
        const tk = Number(rc.tiktok || 0);
        const rd = Number(rc.reddit || 0);
        const ig = Number(rc.instagram || 0);
        const yt = Number(rc.youtube || 0);
        const ad = Number(rc.ads || 0);
        allSignalsMap.set(aid, {
          total_checked: Number(rc.total_checked || 0),
          tiktok: tk,
          reddit: rd,
          instagram: ig,
          youtube: yt,
          ads: ad,
          social_total: tk + rd + ig + yt,
          quotes: [],
        });
      }
      setIsolateCache(
        `revBundle:${cc}`,
        { quotesByApp: allQuotesMap, revSignalsByApp: allSignalsMap },
        600_000
      );
      quotesByApp = allQuotesMap;
      revSignalsByApp = allSignalsMap;
    }
  }

  const items = tasks.map((t) => {
    const item = { ...t };
    item.score_breakdown = parseJsonCol(item.score_breakdown_json, {});
    item.signal_types = parseJsonCol(item.signal_types_json, []);

    const rawComps = compsByKw.get(item.keyword) || [];
    const compCards = [];
    const missingUnion = [];
    const cardQuotes = [];
    let featuredQuote = null;

    for (const a of rawComps) {
      const missingLocs = parseJsonCol(a.missing_tier1_locales_json, []);
      for (const loc of missingLocs) {
        if (!missingUnion.includes(loc)) missingUnion.push(loc);
      }
      const compEntry = {
        rank: a.search_rank,
        app_id: String(a.app_id),
        name: a.name,
        subtitle: a.subtitle,
        seller_name: a.seller_name,
        seller_url: a.seller_url,
        icon_url_100: a.icon_url_100,
        primary_genre: a.primary_genre,
        download_price: a.download_price,
        rating: a.rating,
        rating_count: a.rating_count,
        current_version_rating: a.current_version_rating,
        age_days: a.age_days,
        days_since_update: a.days_since_update,
        version: a.version,
        minimum_os_version: a.minimum_os_version,
        file_size_bytes: a.file_size_bytes,
        description: a.description_excerpt,
        ipad_screenshot_count: a.has_ipad ? 1 : 0,
        is_rising_star: isAppRisingStar(a),
        best_chart_rank: a.best_chart_rank,
        best_chart_type: a.best_chart_type,
        missing_tier1_locales: missingLocs,
        has_iap_badge: Boolean(a.has_iap_badge),
        iap_tiers: parseJsonCol(a.iap_tiers_json, []),
        editorial_items: parseJsonCol(a.editorial_items_json, []),
        studio_app_count: Number(a.studio_app_count || 1),
        est_monthly_written_reviews: a.est_monthly_written_reviews,
        store_url: a.store_url,
      };
      compEntry.revenue_estimate = estimateAppRevenue(compEntry);
      compEntry.growth_attribution = analyzeCompetitorGrowth(
        compEntry,
        item.keyword,
        [],
        revSignalsByApp.get(String(a.app_id)) || null
      );
      compCards.push(compEntry);

      const appQs = quotesByApp.get(String(a.app_id)) || [];
      for (const qr of appQs) {
        const qd = { ...qr, app_name: a.name, app_id: String(a.app_id) };
        cardQuotes.push(qd);
        if (!featuredQuote) featuredQuote = qd;
      }
    }

    item.top_competitors = compCards.slice(0, 5);
    if (qInfo.lower) {
      const matchedComp =
        item.top_competitors.find((c) => {
          const cid = String(c.app_id || "");
          if (qInfo.exactAppId && cid === qInfo.exactAppId) return true;
          return (
            cid === qInfo.lower ||
            String(c.name || "").toLowerCase().includes(qInfo.lower) ||
            String(c.subtitle || "").toLowerCase().includes(qInfo.lower) ||
            String(c.seller_name || "").toLowerCase().includes(qInfo.lower)
          );
        }) || null;
      if (matchedComp) item.matched_competitor = matchedComp;
    }
    item.asa_trend = parseJsonCol(item.asa_trend_json, null);
    item.asa_multi_country = parseJsonCol(item.asa_multi_country_json, null);
    item.external_signals = parseJsonCol(item.external_signals_json, null);
    item.market_estimate = aggregateMarketEstimate(item.top_competitors);
    item.replicability = analyzeTrackReplicability(
      item,
      item.top_competitors,
      revSignalsByApp
    );
    item.organic_difficulty = computeOrganicRankingDifficulty(item, item.top_competitors);
    item.asa_economics = simulateAsaAcquisitionEconomics(item, item.top_competitors);
    item.featured_pain_quote = featuredQuote;
    item.missing_locales_hint = missingUnion.slice(0, 5);
    item.cursor_brief_preview = buildCursorContextMarkdown(
      item,
      item.top_competitors,
      cardQuotes
    );
    return item;
  });

  let filteredItems = items;
  if (minRev > 0 && stageMode !== "PENDING") {
    filteredItems = filteredItems.filter(
      (it) => Number(it.market_estimate?.total_monthly_revenue_mid || 0) >= minRev
    );
  }
  if (replicabilityFilter !== "ALL" && stageMode !== "PENDING") {
    filteredItems = filteredItems.filter((it) => {
      const g = it.replicability?.grade || "B";
      if (replicabilityFilter === "SA") return g === "S" || g === "A";
      return g === replicabilityFilter;
    });
  }

  if (sortBy === "replicability_desc") {
    filteredItems.sort(
      (a, b) =>
        Number(b.replicability?.score || 0) -
          Number(a.replicability?.score || 0) ||
        Number(b.opportunity_score || 0) - Number(a.opportunity_score || 0)
    );
  } else if (sortBy === "replicability_asc") {
    filteredItems.sort(
      (a, b) =>
        Number(a.replicability?.score || 0) -
          Number(b.replicability?.score || 0) ||
        Number(b.opportunity_score || 0) - Number(a.opportunity_score || 0)
    );
  } else if (sortBy === "total_revenue_desc" || sortBy === "mrr_desc") {
    filteredItems.sort(
      (a, b) =>
        Number(b.market_estimate?.total_monthly_revenue_mid || 0) -
          Number(a.market_estimate?.total_monthly_revenue_mid || 0) ||
        Number(b.opportunity_score || 0) - Number(a.opportunity_score || 0)
    );
  } else if (sortBy === "total_revenue_asc") {
    filteredItems.sort(
      (a, b) =>
        Number(a.market_estimate?.total_monthly_revenue_mid || 0) -
          Number(b.market_estimate?.total_monthly_revenue_mid || 0) ||
        Number(b.opportunity_score || 0) - Number(a.opportunity_score || 0)
    );
  } else if (sortBy === "subscription_mrr_desc") {
    filteredItems.sort(
      (a, b) =>
        Number(b.market_estimate?.subscription_mrr_mid || 0) -
          Number(a.market_estimate?.subscription_mrr_mid || 0) ||
        Number(b.opportunity_score || 0) - Number(a.opportunity_score || 0)
    );
  } else if (sortBy === "downloads_desc") {
    filteredItems.sort(
      (a, b) =>
        Number(b.market_estimate?.monthly_downloads_mid || 0) -
          Number(a.market_estimate?.monthly_downloads_mid || 0) ||
        Number(b.opportunity_score || 0) - Number(a.opportunity_score || 0)
    );
  } else if (sortBy === "difficulty_asc") {
    filteredItems.sort(
      (a, b) =>
        Number(a.organic_difficulty?.score ?? 99) -
          Number(b.organic_difficulty?.score ?? 99) ||
        Number(b.opportunity_score || 0) - Number(a.opportunity_score || 0)
    );
  } else if (sortBy === "difficulty_desc") {
    filteredItems.sort(
      (a, b) =>
        Number(b.organic_difficulty?.score ?? 0) -
          Number(a.organic_difficulty?.score ?? 0) ||
        Number(b.opportunity_score || 0) - Number(a.opportunity_score || 0)
    );
  } else if (sortBy === "max_cpt_desc") {
    filteredItems.sort(
      (a, b) =>
        Number(b.asa_economics?.outputs?.breakeven_cpt_usd || 0) -
          Number(a.asa_economics?.outputs?.breakeven_cpt_usd || 0) ||
        Number(b.opportunity_score || 0) - Number(a.opportunity_score || 0)
    );
  }

  const isUnfilteredDone =
    (stageMode === "SCANNED" || stageMode === "DONE") &&
    (!category || category.toUpperCase() === "ALL") &&
    (!signalType || signalType.toUpperCase() === "ALL") &&
    minScore <= 0 &&
    minRev <= 0 &&
    crowding === "all" &&
    replicabilityFilter === "ALL" &&
    (!costProfile || costProfile.toUpperCase() === "ALL") &&
    !searchQ;
  if (isUnfilteredDone) {
    setIsolateCache(`opps:master:${cc}`, items, 300_000);
    writeR2Snapshot(env, `opps_master_${cc}`, { count: items.length, items });
  }
  return setIsolateCache(
    oppCacheKey,
    { count: filteredItems.length, items: filteredItems },
    180_000
  );
}

export async function getOpportunityDetailData(rawEnv, keyword, country = "US") {
  const env = await ensureD1Schema(rawEnv);
  const cc = country.toUpperCase();
  const kwClean = String(keyword || "").trim().toLowerCase();
  if (!kwClean) return null;

  const taskRow = await env.DB.prepare(
    "SELECT * FROM keyword_tasks WHERE keyword = ? AND country = ?"
  )
    .bind(kwClean, cc)
    .first();

  if (!taskRow) return null;

  const task = { ...taskRow };
  task.score_breakdown = parseJsonCol(task.score_breakdown_json, {});
  task.signal_types = parseJsonCol(task.signal_types_json, []);

  const [hintsRes, rankedRes] = await Promise.all([
    env.DB.prepare(
      `SELECT rank, hint_term, priority, is_enqueued, asa_popularity
       FROM keyword_hints
       WHERE keyword = ? AND country = ?
       ORDER BY rank ASC`
    )
      .bind(kwClean, cc)
      .all(),
    env.DB.prepare(
      `SELECT r.search_rank, a.*
       FROM keyword_app_rankings r
       JOIN apps a ON a.app_id = r.app_id AND a.country = r.country
       WHERE r.keyword = ? AND r.country = ?
       ORDER BY r.search_rank ASC`
    )
      .bind(kwClean, cc)
      .all(),
  ]);

  task.search_hints = hintsRes.results || [];
  const rankedApps = rankedRes.results || [];

  const appIds = rankedApps.map((a) => String(a.app_id)).slice(0, 25);
  const artistIds = [
    ...new Set(
      rankedApps
        .map((a) => (a.artist_id !== null && a.artist_id !== undefined ? Number(a.artist_id) : null))
        .filter((x) => x !== null && Number.isFinite(x))
    ),
  ].slice(0, 25);

  const artistPortfolios = new Map();
  if (artistIds.length > 0) {
    const ph = artistIds.map(() => "?").join(",");
    const portRes = await env.DB.prepare(
      `SELECT app_id, artist_id, name, subtitle, icon_url_100, rating, rating_count,
              primary_genre, store_url, download_price
       FROM apps
       WHERE country = ? AND artist_id IN (${ph})
       ORDER BY rating_count DESC`
    )
      .bind(cc, ...artistIds)
      .all();

    for (const ar of portRes.results || []) {
      const k = Number(ar.artist_id);
      if (!artistPortfolios.has(k)) artistPortfolios.set(k, []);
      artistPortfolios.get(k).push(ar);
    }
  }

  const painByApp = new Map();
  const allRevsByApp = new Map();
  if (appIds.length > 0) {
    const ph = appIds.map(() => "?").join(",");
    const [pRes, revRes] = await Promise.all([
      env.DB.prepare(
        `SELECT app_id, rating, title, body, version, review_updated, days_ago
         FROM pain_reviews
         WHERE country = ? AND app_id IN (${ph})
         ORDER BY COALESCE(days_ago, 9999) ASC`
      )
        .bind(cc, ...appIds)
        .all(),
      env.DB.prepare(
        `SELECT app_id, review_id, author_name, rating, title, body, version,
                vote_sum, vote_count, review_updated, days_ago
         FROM app_reviews
         WHERE country = ? AND app_id IN (${ph})
         ORDER BY vote_sum DESC, COALESCE(days_ago, 9999) ASC`
      )
        .bind(cc, ...appIds)
        .all(),
    ]);

    for (const pq of pRes.results || []) {
      const k = String(pq.app_id);
      if (!painByApp.has(k)) painByApp.set(k, []);
      if (painByApp.get(k).length < 10) painByApp.get(k).push(pq);
    }
    for (const rv of revRes.results || []) {
      const k = String(rv.app_id);
      if (!allRevsByApp.has(k)) allRevsByApp.set(k, []);
      if (allRevsByApp.get(k).length < 12) allRevsByApp.get(k).push(rv);
    }
  }

  const allQuotes = [];
  const competitors = rankedApps.map((a) => {
    const aid = String(a.app_id);
    const quotes = (painByApp.get(aid) || []).map((q) => ({
      ...q,
      app_name: a.name,
      app_id: aid,
    }));
    allQuotes.push(...quotes);

    const artId = a.artist_id !== null && a.artist_id !== undefined ? Number(a.artist_id) : null;
    const fullPort = artId !== null ? artistPortfolios.get(artId) || [] : [];
    const sibApps = fullPort.filter((s) => String(s.app_id) !== aid).slice(0, 12);
    const ssUrls = parseJsonCol(a.screenshot_urls_json, []);
    const ipadSsUrls = parseJsonCol(a.ipad_screenshot_urls_json, []);
    const hasLookup = Boolean(a.has_raw_lookup || a.r2_lookup_key);
    const hasChart = Boolean(a.has_raw_chart || a.r2_chart_key);
    const hasWeb = Boolean(a.has_raw_web || a.r2_web_key);

    return {
      rank: a.search_rank,
      app_id: aid,
      bundle_id: a.bundle_id,
      name: a.name,
      censored_name: a.censored_name,
      subtitle: a.subtitle,
      promotional_text: a.promotional_text,
      seller_name: a.seller_name,
      artist_name: a.artist_name,
      artist_id: artId,
      artist_view_url: a.artist_view_url,
      seller_url: a.seller_url,
      support_url: a.support_url,
      privacy_policy_url: a.privacy_policy_url,
      artist_app_count_in_db: fullPort.length || 1,
      developer_portfolio: sibApps,
      icon_url_100: a.icon_url_100 || a.icon_url_60,
      icon_url_512: a.icon_url_512,
      primary_genre: a.primary_genre,
      genres: parseJsonCol(a.genres_json, []),
      download_price: a.download_price,
      formatted_price: a.formatted_price,
      currency: a.currency,
      rating: a.rating,
      rating_count: Number(a.rating_count || 0),
      current_version_rating: a.current_version_rating,
      current_version_rating_count: a.current_version_rating_count,
      rating_histogram: parseJsonCol(a.rating_histogram_json, null),
      release_date: a.release_date,
      age_days: a.age_days,
      last_updated: a.last_updated,
      days_since_update: a.days_since_update,
      version: a.version,
      minimum_os_version: a.minimum_os_version,
      file_size_bytes: a.file_size_bytes,
      file_size_mb: formatMb(a.file_size_bytes),
      content_advisory_rating: a.content_advisory_rating,
      advisories: parseJsonCol(a.advisories_json, []),
      features: parseJsonCol(a.features_json, []),
      supported_devices_count: parseJsonCol(a.supported_devices_json, []).length,
      is_game_center_enabled: Boolean(a.is_game_center_enabled),
      is_vpp_licensed: Boolean(a.is_vpp_licensed),
      is_rising_star: isAppRisingStar(a),
      best_chart_rank: a.best_chart_rank,
      best_chart_type: a.best_chart_type,
      chart_summary: a.chart_summary,
      screenshot_urls: ssUrls,
      ipad_screenshot_urls: ipadSsUrls,
      ipad_screenshot_count: ipadSsUrls.length,
      video_previews: parseJsonCol(a.video_previews_json, []),
      description: a.description,
      release_notes: a.release_notes,
      version_history: parseJsonCol(a.version_history_json, []),
      privacy_types: parseJsonCol(a.privacy_types_json, []),
      similar_apps: parseJsonCol(a.similar_apps_json, []),
      more_by_developer: parseJsonCol(a.more_by_developer_json, []),
      editorial_items: parseJsonCol(a.editorial_items_json, []),
      featured_reviews: parseJsonCol(a.featured_reviews_json, []),
      capabilities: parseJsonCol(a.capabilities_json, {}),
      languages: parseJsonCol(a.languages_json, []),
      missing_tier1_locales: parseJsonCol(a.missing_tier1_locales_json, []),
      has_iap_badge: Boolean(a.has_iap_badge),
      iap_tiers: parseJsonCol(a.iap_tiers_json, []),
      est_monthly_written_reviews: a.est_monthly_written_reviews,
      written_reviews_last_30d: a.written_reviews_last_30d,
      store_url: a.store_url,
      has_raw_lookup: hasLookup,
      has_raw_chart: hasChart,
      has_raw_web: hasWeb,
      raw_urls: {
        lookup: hasLookup ? `/api/raw/app/${aid}/lookup?country=${cc}` : null,
        chart: hasChart ? `/api/raw/app/${aid}/chart?country=${cc}` : null,
        web: hasWeb ? `/api/raw/app/${aid}/web?country=${cc}` : null,
      },
      pain_quotes: quotes,
      all_reviews: allRevsByApp.get(aid) || [],
    };
  });

  for (let idx = 0; idx < competitors.length; idx += 1) {
    const c = competitors[idx];
    const rawRow = rankedApps[idx] || {};
    c.cross_platform = parseJsonCol(rawRow.cross_platform_json, null);
    c.ad_verify_links = buildCompetitorAdVerifyLinks(c.name, c.seller_name, cc);
    c.revenue_estimate = estimateAppRevenue(c);
    c.growth_attribution = analyzeCompetitorGrowth(
      c,
      kwClean,
      task.search_hints
    );
  }

  task.asa_trend = parseJsonCol(task.asa_trend_json, null);
  task.asa_multi_country = parseJsonCol(task.asa_multi_country_json, null);
  task.external_signals = parseJsonCol(task.external_signals_json, null);
  task.competitors = competitors;
  task.market_estimate = aggregateMarketEstimate(competitors);
  task.replicability = analyzeTrackReplicability(task, competitors);
  task.organic_difficulty = computeOrganicRankingDifficulty(task, competitors);
  task.asa_economics = simulateAsaAcquisitionEconomics(task, competitors);
  task.multi_country_arbitrage = analyzeMultiCountryDemandArbitrage(
    task,
    competitors,
    task.asa_multi_country
  );
  task.all_pain_quotes = allQuotes;
  const baseBrief = buildCursorContextMarkdown(task, competitors, allQuotes);
  task.cursor_context_markdown = `${baseBrief}\n\n## 竞品起量归因、自然排名难度与 ASA 买量红线 (Precision Intelligence V5)\n- **跟进红绿灯评级**: ${task.replicability.verdict_label}（可复制评分 ${task.replicability.score}/100）\n- **自然排名难度 (0-100)**: ${task.organic_difficulty.score}/100 (${task.organic_difficulty.label}) — ${task.organic_difficulty.summary}\n- **ASA 买量盈亏红线**: 盈亏平衡 CPT $${task.asa_economics.outputs.breakeven_cpt_usd} · 3x安全 CPT $${task.asa_economics.outputs.safe_3x_cpt_usd} · ${task.asa_economics.outputs.feasibility_label}\n- **赛道起量真相**: ${task.replicability.how_they_grew_summary}\n- **推荐跟进姿势**: ${task.replicability.follow_playbook}\n- **流量结构配比**: ${(task.replicability.channel_mix || []).map((m) => `${m.shortLabel} ${m.pct}%`).join(" · ")}\n`;
  return task;
}

export async function handleRawObject(rawEnv, kindGroup, entityId, subKind, country = "US") {
  const env = resolveRadarEnv(rawEnv);
  if (!env.RAW_BUCKET) {
    return jsonResponse({ error: "R2 RAW_BUCKET binding not configured" }, 501);
  }
  const cc = country.toUpperCase();
  let r2Key = null;

  if (kindGroup === "app") {
    const colMap = { lookup: "r2_lookup_key", chart: "r2_chart_key", web: "r2_web_key" };
    const col = colMap[subKind];
    if (col) {
      const row = await env.DB.prepare(
        `SELECT ${col} AS k FROM apps WHERE app_id = ? AND country = ?`
      )
        .bind(String(entityId), cc)
        .first();
      r2Key = row?.k || `apps/${cc}/${entityId}/${subKind}.json`;
    } else if (subKind === "reviews") {
      r2Key = `apps/${cc}/${entityId}/reviews.json`;
    }
  } else if (kindGroup === "keyword") {
    const slug = slugifyKeyword(decodeURIComponent(entityId));
    r2Key = `keywords/${cc}/${slug}/${subKind}.json`;
  }

  if (!r2Key) {
    return jsonResponse({ error: `Unsupported raw kind: ${subKind}` }, 400);
  }

  const obj = await env.RAW_BUCKET.get(r2Key);
  if (!obj) {
    return jsonResponse({ error: `Raw object not found in R2: ${r2Key}` }, 404);
  }

  const text = await obj.text();
  return new Response(text, {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-R2-Key": r2Key,
      "Cache-Control": "public, max-age=300",
    },
  });
}

export async function handleSyncBatch(request, rawEnv) {
  if (!checkWriteAuth(request, rawEnv)) {
    return jsonResponse({ error: "Unauthorized: missing or invalid RADAR_ADMIN_TOKEN" }, 401);
  }
  const env = await ensureD1Schema(rawEnv);
  invalidateRadarCache(env);
  const body = await request.json();
  const statements = [];
  let r2Written = 0;

  if (Array.isArray(body.r2_objects) && env.RAW_BUCKET) {
    for (const item of body.r2_objects) {
      if (item && item.key && item.payload !== undefined) {
        const content =
          typeof item.payload === "string" ? item.payload : JSON.stringify(item.payload);
        await env.RAW_BUCKET.put(item.key, content, {
          httpMetadata: { contentType: "application/json; charset=utf-8" },
        });
        r2Written += 1;
      }
    }
  }

  if (body.table && Array.isArray(body.rows) && body.rows.length > 0) {
    const allowedTables = new Set([
      "scan_runs",
      "keyword_tasks",
      "keyword_hints",
      "asa_search_terms",
      "apps",
      "keyword_app_rankings",
      "app_snapshots",
      "app_price_snapshots",
      "radar_anomalies",
      "app_reviews",
      "pain_reviews",
      "app_relations",
    ]);
    if (!allowedTables.has(body.table)) {
      return jsonResponse({ error: `Disallowed table: ${body.table}` }, 400);
    }
    for (const row of body.rows) {
      const cols = Object.keys(row).filter((c) => /^[a-z0-9_]+$/i.test(c));
      if (cols.length === 0 || cols.length > 90) continue;
      const placeholders = cols.map(() => "?").join(", ");
      const vals = cols.map((c) => (row[c] === undefined ? null : row[c]));
      statements.push(
        env.DB.prepare(
          `INSERT OR REPLACE INTO ${body.table} (${cols.join(", ")}) VALUES (${placeholders})`
        ).bind(...vals)
      );
    }
  }

  if (statements.length > 0) {
    await env.DB.batch(statements);
  }

  return jsonResponse({
    ok: true,
    d1_rows_upserted: statements.length,
    r2_objects_written: r2Written,
  });
}

export async function syncAsaAtEdge(rawEnv, country = "US", bodyCreds = {}) {
  const env = await ensureD1Schema(rawEnv);
  invalidateRadarCache();
  const creds = {
    clientId: bodyCreds.clientId || env.ASA_CLIENT_ID || "",
    teamId: bodyCreds.teamId || env.ASA_TEAM_ID || "",
    keyId: bodyCreds.keyId || env.ASA_KEY_ID || "",
    orgId: bodyCreds.orgId || env.ASA_ORG_ID || "",
    privateKeyPem: bodyCreds.privateKeyPem || env.ASA_PRIVATE_KEY || "",
  };
  return syncOfficialAsaPopularityToD1(env, creds, {
    country,
    genres: ASA_CONSUMER_GENRES,
    fetchSuggestionsForSeeds: true,
  });
}

export async function enrichKeywordAtEdge(rawEnv, keyword, country = "US") {
  const env = await ensureD1Schema(rawEnv);
  invalidateRadarCache();
  const cc = country.toUpperCase();
  const kw = String(keyword || "").trim().toLowerCase();
  const itunesHost = ["itunes", "apple", "com"].join(".");
  const appsHost = ["apps", "apple", "com"].join(".");

  const rankedRes = await env.DB.prepare(
    `SELECT r.search_rank, a.app_id, a.artist_id
     FROM keyword_app_rankings r
     JOIN apps a ON a.app_id = r.app_id AND a.country = r.country
     WHERE r.keyword = ? AND r.country = ?
     ORDER BY r.search_rank ASC
     LIMIT 5`
  )
    .bind(kw, cc)
    .all();

  const targets = rankedRes.results || [];
  const nowIso = new Date().toISOString();
  let enrichedCount = 0;

  for (const t of targets) {
    const aid = String(t.app_id);

    try {
      const revUrl = `https://${itunesHost}/${cc.toLowerCase()}/rss/customerreviews/page=1/id=${aid}/sortBy=mostRecent/json`;
      const revResp = await fetch(revUrl, {
        headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Safari/605.1.15" },
      });
      if (revResp.ok) {
        const revRawText = await revResp.text();
        if (env.RAW_BUCKET) {
          await env.RAW_BUCKET.put(`apps/${cc}/${aid}/reviews.json`, revRawText, {
            httpMetadata: { contentType: "application/json; charset=utf-8" },
          });
        }
        const revJson = JSON.parse(revRawText);
        const entries = Array.isArray(revJson?.feed?.entry) ? revJson.feed.entry : [];
        const stmts = [];
        for (const entry of entries) {
          if (!entry?.["im:rating"]) continue;
          const rating = Number(entry["im:rating"]?.label || 0);
          const revId = String(entry.id?.label || "");
          const title = String(entry.title?.label || "").trim();
          const body = String(entry.content?.label || "").trim();
          const ver = String(entry["im:version"]?.label || "");
          const updated = String(entry.updated?.label || nowIso);
          const voteSum = Number(entry["im:voteSum"]?.label || 0);
          const voteCnt = Number(entry["im:voteCount"]?.label || 0);
          const authorName = String(entry.author?.name?.label || "");
          const daysAgo = Math.max(
            0,
            Math.floor((Date.now() - Date.parse(updated)) / 86400000) || 0
          );
          if (revId) {
            stmts.push(
              env.DB.prepare(
                `INSERT OR REPLACE INTO app_reviews (
                  app_id, country, review_id, author_name, rating, title, body,
                  version, vote_sum, vote_count, review_updated, days_ago, r2_raw_key, captured_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
              ).bind(
                aid, cc, revId, authorName, rating, title, body, ver,
                voteSum, voteCnt, updated, daysAgo, `apps/${cc}/${aid}/reviews.json`, nowIso
              )
            );
          }
          if (rating <= 2 && title) {
            stmts.push(
              env.DB.prepare(
                `INSERT OR IGNORE INTO pain_reviews (
                  app_id, country, rating, title, body, version, review_updated, days_ago, captured_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
              ).bind(aid, cc, rating, title, body, ver, updated, daysAgo, nowIso)
            );
          }
        }
        if (stmts.length > 0) await env.DB.batch(stmts.slice(0, 80));
      }
    } catch {
      // Continue cleanly
    }

    try {
      const storeResp = await fetch(`https://${appsHost}/${cc.toLowerCase()}/app/id${aid}`, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Safari/605.1.15",
          "Accept-Language": "en-US,en;q=0.9",
        },
      });
      if (storeResp.ok) {
        const html = await storeResp.text();
        const m = html.match(/<script[^>]*id="serialized-server-data"[^>]*>([\s\S]*?)<\/script>/i);
        if (m && m[1]) {
          const parsed = JSON.parse(m[1].trim());
          const pageData = parsed?.data?.[0]?.data || parsed;
          const canonical = String(pageData?.canonicalURL || "");
          if (!canonical.endsWith("/today")) {
            const r2WebKey = `apps/${cc}/${aid}/web.json`;
            if (env.RAW_BUCKET) {
              await env.RAW_BUCKET.put(r2WebKey, JSON.stringify(pageData), {
                httpMetadata: { contentType: "application/json; charset=utf-8" },
              });
            }
            await env.DB.prepare(
              `UPDATE apps SET has_raw_web = 1, r2_web_key = ?, web_fetched_at = ?, updated_at = ?
               WHERE app_id = ? AND country = ?`
            )
              .bind(r2WebKey, nowIso, nowIso, aid, cc)
              .run();
            enrichedCount += 1;
          }
        }
      }
    } catch {
      // Continue cleanly
    }
  }

  return { keyword: kw, enriched_apps: enrichedCount };
}

export async function patrolChartsAtEdge(rawEnv, country = "US") {
  const env = await ensureD1Schema(rawEnv);
  invalidateRadarCache();
  const cc = country.toUpperCase();
  const itunesHost = ["itunes", "apple", "com"].join(".");
  const nowIso = new Date().toISOString();
  const todayStr = nowIso.slice(0, 10);
  let updatedCharts = 0;

  for (const [genreId, genreName] of Object.entries(TARGET_GENRES)) {
    for (const chartFeed of ["topgrossingapplications", "topfreeapplications"]) {
      try {
        const rssUrl = `https://${itunesHost}/${cc.toLowerCase()}/rss/${chartFeed}/limit=50/genre=${genreId}/json`;
        const resp = await fetch(rssUrl);
        if (!resp.ok) continue;
        const data = await resp.json();
        const entries = Array.isArray(data?.feed?.entry) ? data.feed.entry : [];
        const stmts = [];
        const chartLabel = `${genreName}:${chartFeed}`;
        for (let i = 0; i < entries.length; i += 1) {
          const entry = entries[i];
          const aid = String(entry?.id?.attributes?.["im:id"] || "");
          if (!aid) continue;
          const rankNum = i + 1;
          const r2ChartKey = `apps/${cc}/${aid}/chart.json`;
          if (env.RAW_BUCKET && i < 10 && chartFeed === "topgrossingapplications") {
            await env.RAW_BUCKET.put(r2ChartKey, JSON.stringify(entry), {
              httpMetadata: { contentType: "application/json; charset=utf-8" },
            });
          }
          stmts.push(
            env.DB.prepare(
              `UPDATE apps SET
                 best_chart_rank = CASE WHEN best_chart_rank IS NULL THEN ? ELSE MIN(best_chart_rank, ?) END,
                 best_chart_type = COALESCE(best_chart_type, ?),
                 has_raw_chart = 1,
                 r2_chart_key = COALESCE(r2_chart_key, ?),
                 updated_at = ?
               WHERE app_id = ? AND country = ?`
            ).bind(rankNum, rankNum, chartLabel, r2ChartKey, nowIso, aid, cc),
            env.DB.prepare(
              `INSERT INTO app_snapshots (
                 app_id, country, snapshot_date, rating_count, rating,
                 best_search_rank, chart_rank, chart_type, captured_at
               ) VALUES (
                 ?, ?, ?,
                 (SELECT CASE WHEN rating_count IS NOT NULL AND (rating_count > 0 OR rating IS NOT NULL) THEN rating_count ELSE NULL END FROM apps WHERE app_id = ? AND country = ?),
                 (SELECT rating FROM apps WHERE app_id = ? AND country = ?),
                 (SELECT MIN(search_rank) FROM keyword_app_rankings WHERE app_id = ? AND country = ?),
                 ?, ?, ?
               )
               ON CONFLICT(app_id, country, snapshot_date) DO UPDATE SET
                 rating_count = CASE
                   WHEN excluded.rating_count IS NULL THEN app_snapshots.rating_count
                   WHEN app_snapshots.rating_count IS NULL THEN excluded.rating_count
                   ELSE MAX(app_snapshots.rating_count, excluded.rating_count)
                 END,
                 rating = COALESCE(excluded.rating, app_snapshots.rating),
                 chart_rank = CASE
                   WHEN app_snapshots.chart_rank IS NULL THEN excluded.chart_rank
                   ELSE MIN(app_snapshots.chart_rank, excluded.chart_rank)
                 END,
                 chart_type = COALESCE(excluded.chart_type, app_snapshots.chart_type),
                 captured_at = excluded.captured_at`
            ).bind(aid, cc, todayStr, aid, cc, aid, cc, aid, cc, rankNum, chartLabel, nowIso)
          );
        }
        if (stmts.length > 0) {
          await env.DB.batch(stmts);
          updatedCharts += entries.length;
        }
      } catch {
        // Continue next genre/feed
      }
    }
  }
  return { updated_chart_rows: updatedCharts, snapshot_date: todayStr };
}

export async function captureSnapshotsAtEdge(rawEnv, country = "US", maxApps = 800) {
  const env = await ensureD1Schema(rawEnv);
  invalidateRadarCache();
  const cc = country.toUpperCase();
  const itunesHost = ["itunes", "apple", "com"].join(".");
  const nowIso = new Date().toISOString();
  const todayStr = nowIso.slice(0, 10);

  const chartRes = await patrolChartsAtEdge(env, cc);

  const targetRows = (
    await env.DB.prepare(
      `SELECT a.app_id,
              MIN(r.search_rank) AS best_srank,
              a.best_chart_rank,
              a.best_chart_type
       FROM apps a
       LEFT JOIN keyword_app_rankings r ON r.app_id = a.app_id AND r.country = a.country
       WHERE a.country = ?
       GROUP BY a.app_id
       ORDER BY CASE WHEN MIN(r.search_rank) IS NOT NULL AND MIN(r.search_rank) <= 5 THEN 0 ELSE 1 END ASC,
                COALESCE(a.best_chart_rank, 999) ASC,
                COALESCE(a.rating_count, 0) DESC
       LIMIT ?`
    )
      .bind(cc, Math.min(1200, Math.max(50, Number(maxApps || 800))))
      .all()
  ).results || [];

  // Also hydrate ALL chart-RSS snapshot rows on todayStr with NULL rating_count so valid multi-day rating coverage stays near 100%
  const nullSnapRows = (
    await env.DB.prepare(
      `SELECT s.app_id,
              (SELECT MIN(r.search_rank) FROM keyword_app_rankings r WHERE r.app_id = s.app_id AND r.country = s.country) AS best_srank,
              s.chart_rank AS best_chart_rank,
              s.chart_type AS best_chart_type
       FROM app_snapshots s
       WHERE s.country = ? AND s.snapshot_date = ? AND s.rating_count IS NULL`
    )
      .bind(cc, todayStr)
      .all()
  ).results || [];

  const metaByApp = new Map();
  for (const row of targetRows) {
    metaByApp.set(String(row.app_id), row);
  }
  for (const nr of nullSnapRows) {
    const aid = String(nr.app_id);
    if (!metaByApp.has(aid)) metaByApp.set(aid, nr);
  }
  const allIds = Array.from(metaByApp.keys()).filter((x) => /^\d+$/.test(x));

  let snapshotsWritten = 0;
  for (let idx = 0; idx < allIds.length; idx += 200) {
    const chunk = allIds.slice(idx, idx + 200);
    try {
      const luUrl = `https://${itunesHost}/lookup?id=${chunk.join(",")}&country=${cc.toLowerCase()}`;
      const resp = await fetch(luUrl, {
        headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Safari/605.1.15" },
      });
      if (!resp.ok) continue;
      const payload = await resp.json();
      const results = Array.isArray(payload?.results) ? payload.results : [];
      const stmts = [];
      for (const raw of results) {
        if (raw?.wrapperType !== "software" && raw?.kind !== "software") continue;
        const aid = String(raw.trackId || "");
        if (!aid) continue;
        const ratingCount = Number(raw.userRatingCount || 0);
        const rating =
          raw.averageUserRating !== undefined && raw.averageUserRating !== null
            ? Number(Number(raw.averageUserRating).toFixed(2))
            : null;
        const currVerRating =
          raw.averageUserRatingForCurrentVersion !== undefined &&
          raw.averageUserRatingForCurrentVersion !== null
            ? Number(Number(raw.averageUserRatingForCurrentVersion).toFixed(2))
            : null;
        const ver = raw.version ? String(raw.version) : null;
        const meta = metaByApp.get(aid) || {};

        stmts.push(
          env.DB.prepare(
            `UPDATE apps SET
               rating_count = ?,
               rating = COALESCE(?, rating),
               current_version_rating = COALESCE(?, current_version_rating),
               version = COALESCE(?, version),
               updated_at = ?
             WHERE app_id = ? AND country = ?`
          ).bind(ratingCount, rating, currVerRating, ver, nowIso, aid, cc),
          env.DB.prepare(
            `INSERT INTO app_snapshots (
               app_id, country, snapshot_date, rating_count, rating,
               best_search_rank, chart_rank, chart_type, captured_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(app_id, country, snapshot_date) DO UPDATE SET
               rating_count = MAX(app_snapshots.rating_count, excluded.rating_count),
               rating = COALESCE(excluded.rating, app_snapshots.rating),
               best_search_rank = COALESCE(excluded.best_search_rank, app_snapshots.best_search_rank),
               chart_rank = COALESCE(app_snapshots.chart_rank, excluded.chart_rank),
               chart_type = COALESCE(app_snapshots.chart_type, excluded.chart_type),
               captured_at = excluded.captured_at`
          ).bind(
            aid,
            cc,
            todayStr,
            ratingCount,
            rating,
            meta.best_srank ?? null,
            meta.best_chart_rank ?? null,
            meta.best_chart_type ?? null,
            nowIso
          )
        );
      }
      // D1 batch cap safe chunking
      for (let s = 0; s < stmts.length; s += 80) {
        await env.DB.batch(stmts.slice(s, s + 80));
      }
      snapshotsWritten += Math.floor(stmts.length / 2);
    } catch {
      // Continue next chunk
    }
  }

  return {
    snapshot_date: todayStr,
    snapshots_written: snapshotsWritten,
    updated_chart_rows: chartRes.updated_chart_rows,
  };
}

export async function getMoversAndShakersData(rawEnv, opts = {}) {
  const preEnv = resolveRadarEnv(rawEnv);
  const cc = String(opts.country || preEnv.DEFAULT_COUNTRY || "US").toUpperCase();
  const windowDays = [7, 14, 30].includes(Number(opts.days)) ? Number(opts.days) : 30;
  const alertFilter = String(opts.alert_type || "ALL");
  const category = String(opts.category || "ALL");
  const qLike = safeLikePattern(opts.q || "", 40);
  const limit = Math.max(10, Math.min(150, Number(opts.limit || 80)));

  const movCacheKey = `movers:${cc}:${windowDays}:${alertFilter}:${category}:${qLike}:${limit}`;
  const cachedMov = getIsolateCache(movCacheKey);
  if (cachedMov) return cachedMov;

  if (alertFilter === "ALL" && category === "ALL" && !qLike && windowDays <= 30) {
    const r2MovMeta = await readR2SnapshotWithMeta(preEnv, `movers_30_${cc}`);
    if (r2MovMeta?.data && Array.isArray(r2MovMeta.data.items)) {
      const r2Mov = r2MovMeta.data;
      const sliced = {
        ...r2Mov,
        window_days: windowDays,
        data_source: "r2_snapshot",
        generated_at: r2MovMeta.generated_at,
        items: limit < r2Mov.items.length ? r2Mov.items.slice(0, limit) : r2Mov.items,
      };
      return setIsolateCache(movCacheKey, sliced, 180_000);
    }
  }
  const env = await ensureD1Schema(preEnv);

  const cutoffMs = Date.now() - windowDays * 86400 * 1000;
  const cutoffDate = new Date(cutoffMs).toISOString().slice(0, 10);

  // 1. Single covering-index query on app_snapshots (replaces 3 full table scans; telemetry computed in JS)
  const snapRows = (
    await env.DB.prepare(
      `SELECT app_id, snapshot_date, rating_count, rating, best_search_rank, chart_rank, chart_type
       FROM app_snapshots
       WHERE country = ? AND snapshot_date >= ?`
    )
      .bind(cc, cutoffDate)
      .all()
  ).results || [];

  const snapsByApp = new Map();
  const distinctDatesSet = new Set();
  let earliestDate = null;
  let latestDate = null;

  for (const sr of snapRows) {
    const aid = String(sr.app_id);
    const dStr = sr.snapshot_date;
    if (dStr) {
      distinctDatesSet.add(dStr);
      if (!earliestDate || dStr < earliestDate) earliestDate = dStr;
      if (!latestDate || dStr > latestDate) latestDate = dStr;
    }
    const parsedRating =
      sr.rating !== null && sr.rating !== undefined ? Number(sr.rating) : null;
    // Hard invariant: never coerce NULL or chart-only placeholder (rating_count=0 & rating=NULL) into 0!
    const rawRc =
      sr.rating_count !== null && sr.rating_count !== undefined
        ? Number(sr.rating_count)
        : null;
    const validRatingCount =
      rawRc === null || (rawRc === 0 && parsedRating === null) ? null : rawRc;

    if (!snapsByApp.has(aid)) snapsByApp.set(aid, []);
    snapsByApp.get(aid).push({
      date: dStr,
      rating_count: validRatingCount,
      rating: parsedRating,
      search_rank: sr.best_search_rank !== null && sr.best_search_rank !== undefined ? Number(sr.best_search_rank) : null,
      chart_rank: sr.chart_rank !== null && sr.chart_rank !== undefined ? Number(sr.chart_rank) : null,
      chart_type: sr.chart_type || null,
    });
  }

  let multiPointApps = 0;
  let multiPointValidRatingApps = 0;
  const multiSnapDeltaCandidates = [];
  for (const [aid, pts] of snapsByApp.entries()) {
    pts.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    if (pts.length >= 2 && pts[0].date !== pts[pts.length - 1].date) {
      multiPointApps += 1;
      const validRatingPts = pts.filter((p) => p.rating_count !== null);
      let ratingGain = 0;
      if (
        validRatingPts.length >= 2 &&
        validRatingPts[0].date !== validRatingPts[validRatingPts.length - 1].date
      ) {
        multiPointValidRatingApps += 1;
        ratingGain = Math.max(
          0,
          validRatingPts[validRatingPts.length - 1].rating_count -
            validRatingPts[0].rating_count
        );
      }
      const lastChart = pts[pts.length - 1].chart_rank;
      const firstChart = pts[0].chart_rank;
      const chartGain = lastChart
        ? firstChart
          ? Math.max(0, firstChart - lastChart)
          : Math.max(0, 101 - lastChart)
        : 0;
      const lastSrank = pts[pts.length - 1].search_rank;
      const firstSrank = pts[0].search_rank;
      const srankGain =
        firstSrank && lastSrank ? Math.max(0, firstSrank - lastSrank) : 0;
      if (ratingGain > 0 || chartGain > 0 || srankGain > 0) {
        multiSnapDeltaCandidates.push({
          aid,
          priority: ratingGain * 2 + chartGain * 5 + srankGain * 8,
        });
      }
    }
  }
  multiSnapDeltaCandidates.sort((a, b) => b.priority - a.priority);
  const multiSnapDeltaIds = multiSnapDeltaCandidates.map((x) => x.aid);

  // 2. Pull bounded active candidate apps WITHOUT any correlated subqueries (eliminates 2.26M-row scan!)
  const where = ["a.country = ?"];
  const bindParams = [cc];
  if (category && category.toUpperCase() !== "ALL") {
    where.push("LOWER(COALESCE(a.primary_genre, '')) = LOWER(?)");
    bindParams.push(category);
  }
  if (qLike) {
    where.push(
      "(LOWER(COALESCE(a.name, '')) LIKE ? OR LOWER(COALESCE(a.subtitle, '')) LIKE ? OR LOWER(COALESCE(a.seller_name, '')) LIKE ?)"
    );
    bindParams.push(qLike, qLike, qLike);
  }

  const candidateLimit = Math.min(280, Math.max(80, limit * 3));
  const maxDeltaBinds = Math.max(10, 92 - bindParams.length);
  const deltaSample = multiSnapDeltaIds.slice(0, Math.min(80, maxDeltaBinds));
  const deltaInClause =
    deltaSample.length > 0
      ? ` OR a.app_id IN (${deltaSample.map(() => "?").join(",")})`
      : "";

  const appRows = (
    await env.DB.prepare(
      `SELECT a.app_id, a.name, a.subtitle, a.seller_name, a.seller_url,
              a.primary_genre, COALESCE(a.icon_url_100, a.icon_url_60) AS icon_url_100,
              a.download_price, a.rating, a.rating_count, a.current_version_rating,
              a.age_days, a.days_since_update, a.best_chart_rank, a.best_chart_type,
              a.has_iap_badge, a.iap_tiers_json, a.est_monthly_written_reviews,
              a.written_reviews_last_30d, a.store_url
       FROM apps a
       WHERE ${where.join(" AND ")}
         AND (
           COALESCE(a.est_monthly_written_reviews, 0) > 0
           OR a.best_chart_rank IS NOT NULL
           OR (a.age_days IS NOT NULL AND a.age_days <= 150 AND COALESCE(a.rating_count, 0) >= 10)${deltaInClause}
         )
       ORDER BY COALESCE(a.est_monthly_written_reviews, 0) DESC,
                CASE WHEN a.best_chart_rank IS NOT NULL THEN 0 ELSE 1 END ASC,
                COALESCE(a.best_chart_rank, 999) ASC,
                COALESCE(a.rating_count, 0) DESC
       LIMIT ?`
    )
      .bind(...bindParams, ...deltaSample, candidateLimit)
      .all()
  ).results || [];

  const movers = [];
  const todayIsoDate = new Date().toISOString().slice(0, 10);

  for (const a of appRows) {
    const aid = String(a.app_id);
    // Hard invariant: NEVER synthesize fake virtual points; use ONLY real recorded app_snapshots!
    const pts = snapsByApp.get(aid) ? [...snapsByApp.get(aid)] : [];
    const curRatings =
      a.rating_count !== null && a.rating_count !== undefined
        ? Number(a.rating_count)
        : null;
    const curChart = a.best_chart_rank !== null && a.best_chart_rank !== undefined ? Number(a.best_chart_rank) : null;
    const curSrank = pts.length > 0 ? pts[pts.length - 1].search_rank ?? null : null;

    const firstPt = pts[0] || null;
    const lastPt = pts.length > 0 ? pts[pts.length - 1] : null;
    const hasMultiSnap = Boolean(
      firstPt && lastPt && pts.length >= 2 && lastPt.date !== firstPt.date
    );
    const spanDays = hasMultiSnap
      ? Math.max(
          1,
          Math.round((Date.parse(lastPt.date) - Date.parse(firstPt.date)) / 86400000) || 1
        )
      : 0;

    // Hard invariant: rating delta & daily velocity require >= 2 distinct dates with VALID non-null rating_count!
    const validRatingPts = pts.filter((p) => p.rating_count !== null);
    const hasValidRatingMultiSnap =
      validRatingPts.length >= 2 &&
      validRatingPts[0].date !== validRatingPts[validRatingPts.length - 1].date;
    const firstValidRcPt = hasValidRatingMultiSnap ? validRatingPts[0] : null;
    const lastValidRcPt = hasValidRatingMultiSnap
      ? validRatingPts[validRatingPts.length - 1]
      : null;
    const ratingSpanDays = hasValidRatingMultiSnap
      ? Math.max(
          1,
          Math.round(
            (Date.parse(lastValidRcPt.date) - Date.parse(firstValidRcPt.date)) / 86400000
          ) || 1
        )
      : 0;

    const ratingDelta = hasValidRatingMultiSnap
      ? lastValidRcPt.rating_count - firstValidRcPt.rating_count
      : null;
    const ratingGrowthPct =
      hasValidRatingMultiSnap && firstValidRcPt.rating_count > 0 && ratingDelta !== null
        ? Number(((ratingDelta / firstValidRcPt.rating_count) * 100).toFixed(1))
        : null;

    // Hard invariant: NEVER fall back daily_rating_velocity to L4 review estimates!
    const dailyRatingVelocity =
      hasValidRatingMultiSnap && ratingDelta !== null
        ? Number((ratingDelta / ratingSpanDays).toFixed(1))
        : null;
    const estMonthlyReviews = Number(a.est_monthly_written_reviews || 0);
    const estDailyRatingsFromL4 =
      estMonthlyReviews > 0 ? Number(((estMonthlyReviews * 6.5) / 30).toFixed(1)) : null;

    let chartRankDelta = 0;
    let isNewChartEntry = false;
    const effectiveChartRank = lastPt?.chart_rank ?? curChart;
    if (hasMultiSnap) {
      if (firstPt.chart_rank && lastPt.chart_rank) {
        chartRankDelta = firstPt.chart_rank - lastPt.chart_rank;
      } else if (!firstPt.chart_rank && lastPt.chart_rank && lastPt.chart_rank <= 100) {
        isNewChartEntry = true;
        chartRankDelta = 101 - lastPt.chart_rank;
      }
    }

    let searchRankDelta = 0;
    if (hasMultiSnap && firstPt.search_rank && lastPt.search_rank) {
      searchRankDelta = firstPt.search_rank - lastPt.search_rank;
    }

    const ageDays = a.age_days !== null && a.age_days !== undefined ? Number(a.age_days) : null;
    const isNewRocket =
      ageDays !== null &&
      ageDays <= 120 &&
      ((curRatings !== null && curRatings >= 15) ||
        (dailyRatingVelocity !== null && dailyRatingVelocity >= 0.5) ||
        Boolean(effectiveChartRank));

    const alerts = [];
    // rating_surge ONLY fires on real positive multi-day rating delta!
    if (
      hasValidRatingMultiSnap &&
      ratingDelta !== null &&
      ratingDelta >= 5 &&
      dailyRatingVelocity !== null &&
      dailyRatingVelocity >= 2.5
    ) {
      alerts.push("rating_surge");
    }
    if (chartRankDelta >= 3 || isNewChartEntry) {
      alerts.push("chart_jump");
    }
    if (isNewRocket) {
      alerts.push("new_rocket");
    }
    if (searchRankDelta >= 2) {
      alerts.push("aso_jump");
    }

    if (alerts.length === 0) continue;
    if (alertFilter !== "ALL" && !alerts.includes(alertFilter)) continue;

    // Composite Anomaly Surge Score (0 - 100)
    const posRatingDelta = ratingDelta !== null && ratingDelta > 0 ? ratingDelta : 0;
    const posVelocity = dailyRatingVelocity !== null && dailyRatingVelocity > 0 ? dailyRatingVelocity : 0;
    let surgeScore = 0;
    surgeScore += Math.min(42, posRatingDelta * 1.1 + posVelocity * 3.8);
    surgeScore += Math.min(28, chartRankDelta > 0 ? 10 + chartRankDelta * 0.9 : effectiveChartRank ? Math.max(4, (100 - effectiveChartRank) * 0.22) : 0);
    surgeScore += isNewRocket ? 22 : 0;
    surgeScore += Math.min(12, searchRankDelta > 0 ? searchRankDelta * 2.5 : 0);
    surgeScore = Number(Math.min(99.5, Math.max(12, surgeScore)).toFixed(1));

    const parsedApp = {
      app_id: aid,
      name: a.name,
      subtitle: a.subtitle,
      seller_name: a.seller_name,
      seller_url: a.seller_url,
      primary_genre: a.primary_genre,
      icon_url_100: a.icon_url_100,
      download_price: a.download_price,
      rating: a.rating,
      rating_count: curRatings ?? 0,
      current_version_rating: a.current_version_rating,
      age_days: ageDays,
      days_since_update: a.days_since_update,
      best_chart_rank: effectiveChartRank,
      best_chart_type: a.best_chart_type || lastPt?.chart_type || null,
      has_iap_badge: Boolean(a.has_iap_badge),
      iap_tiers: parseJsonCol(a.iap_tiers_json, []),
      est_monthly_written_reviews: estMonthlyReviews,
      store_url: a.store_url,
      top_keyword: a.top_keyword || null,
      best_search_rank: lastPt?.search_rank ?? curSrank,
    };
    const revEst = estimateAppRevenue(parsedApp);

    movers.push({
      ...parsedApp,
      revenue_estimate: revEst,
      surge_score: surgeScore,
      alerts,
      has_multi_snapshot: hasMultiSnap,
      has_valid_rating_multi_snapshot: hasValidRatingMultiSnap,
      span_days: hasMultiSnap ? spanDays : 0,
      rating_delta: ratingDelta,
      rating_growth_pct: ratingGrowthPct,
      daily_rating_velocity: dailyRatingVelocity,
      est_daily_ratings_from_l4: estDailyRatingsFromL4,
      chart_rank_delta: chartRankDelta,
      is_new_chart_entry: isNewChartEntry,
      search_rank_delta: searchRankDelta,
      sparkline: pts,
    });
  }

  movers.sort(
    (a, b) =>
      b.surge_score - a.surge_score ||
      (b.rating_delta ?? -1) - (a.rating_delta ?? -1) ||
      (b.daily_rating_velocity ?? -1) - (a.daily_rating_velocity ?? -1)
  );

  const topMovers = movers.slice(0, limit);
  // 3. Batch-resolve top_keyword & best_search_rank ONLY for the final `limit` items via idx_rankings_app_rank!
  if (topMovers.length > 0) {
    const winIds = topMovers.map((m) => m.app_id);
    const ph = winIds.map(() => "?").join(",");
    const rankRows = (
      await env.DB.prepare(
        `SELECT r.app_id, r.keyword, r.search_rank, t.stage, COALESCE(t.opportunity_score, 0) AS opp_score
         FROM keyword_app_rankings r
         LEFT JOIN keyword_tasks t ON t.keyword = r.keyword AND t.country = r.country
         WHERE r.country = ? AND r.app_id IN (${ph})
         ORDER BY r.search_rank ASC`
      )
        .bind(cc, ...winIds)
        .all()
    ).results || [];

    const bestSrankMap = new Map();
    const topKwMap = new Map();
    for (const rr of rankRows) {
      const aid = String(rr.app_id);
      const sr = Number(rr.search_rank || 999);
      if (!bestSrankMap.has(aid) || sr < bestSrankMap.get(aid)) {
        bestSrankMap.set(aid, sr);
      }
      if (rr.stage === "DONE") {
        const cur = topKwMap.get(aid);
        const sc = Number(rr.opp_score || 0);
        if (!cur || sc > cur.score || (sc === cur.score && sr < cur.rank)) {
          topKwMap.set(aid, { keyword: rr.keyword, score: sc, rank: sr });
        }
      }
    }
    for (const m of topMovers) {
      if (topKwMap.has(m.app_id)) m.top_keyword = topKwMap.get(m.app_id).keyword;
      if (bestSrankMap.has(m.app_id) && !m.best_search_rank) {
        m.best_search_rank = bestSrankMap.get(m.app_id);
      }
    }
  }

  const maturity = buildTimeSeriesMaturity(
    earliestDate,
    latestDate,
    distinctDatesSet.size,
    multiPointApps,
    multiPointValidRatingApps
  );

  return setIsolateCache(
    movCacheKey,
    {
      window_days: windowDays,
      cutoff_date: cutoffDate,
      telemetry: {
        earliest_date: earliestDate,
        latest_date: latestDate,
        distinct_dates: distinctDatesSet.size,
        observation_span_days: maturity.observation_span_days,
        total_snapshot_rows: snapRows.length,
        multi_day_snapshot_apps: multiPointApps,
        multi_day_valid_rating_apps: multiPointValidRatingApps,
        valid_rating_coverage_pct: maturity.valid_rating_coverage_pct,
        time_series_maturity: maturity,
        // Backward-compatible aliases
        multi_point_apps: multiPointApps,
        multi_point_valid_rating_apps: multiPointValidRatingApps,
      },
      count: topMovers.length,
      items: topMovers,
    },
    180_000
  );
}

export function buildTimeSeriesMaturity(
  earliestDate,
  latestDate,
  distinctDates,
  multiDaySnapshotApps,
  multiDayValidRatingApps
) {
  const spanDays =
    earliestDate && latestDate && latestDate > earliestDate
      ? Math.max(
          1,
          Math.round((Date.parse(latestDate) - Date.parse(earliestDate)) / 86400000) || 1
        )
      : 0;
  const snapApps = Number(multiDaySnapshotApps || 0);
  const validApps = Number(multiDayValidRatingApps || 0);
  const covPct =
    snapApps > 0 ? Number(((validApps / snapApps) * 100).toFixed(1)) : 0;
  const datesCnt = Number(distinctDates || 0);

  let stage = "accumulating";
  let label = "早期时序累积阶段 (<7天)";
  let isMature = false;
  if (spanDays >= 14 && datesCnt >= 7 && validApps >= 500) {
    stage = "mature_14d_plus";
    label = "成熟多日时序 (≥14天)";
    isMature = true;
  } else if (spanDays >= 7 && datesCnt >= 4 && validApps >= 300) {
    stage = "preliminary_7d";
    label = "初步周级时序 (7–13天)";
    isMature = false;
  }

  const note = isMature
    ? `已覆盖 ${datesCnt} 个快照日（跨度 ${spanDays} 天），${validApps.toLocaleString()} / ${snapApps.toLocaleString()} 款多日快照 App 具备有效多日评分（覆盖率 ${covPct}%），可支撑稳定趋势判断。`
    : `当前观测跨度 ${spanDays} 天（${datesCnt} 个快照日），${snapApps.toLocaleString()} 款多日快照 App 中有 ${validApps.toLocaleString()} 款具备有效多日评分（覆盖率 ${covPct}%）；时序样本仍在持续每日累积，短期斜率仅作早期异动线索，不宜外推为 30 天稳态增速。`;

  return {
    stage,
    label,
    is_mature: isMature,
    observation_span_days: spanDays,
    distinct_dates: datesCnt,
    multi_day_snapshot_apps: snapApps,
    multi_day_valid_rating_apps: validApps,
    valid_rating_coverage_pct: covPct,
    note,
  };
}

export async function getDeveloperEmpiresData(rawEnv, opts = {}) {
  const env = await ensureD1Schema(rawEnv);
  const cc = String(opts.country || env.DEFAULT_COUNTRY || "US").toUpperCase();
  const minApps = Math.max(2, Number(opts.min_apps || 2));
  const limit = Math.max(5, Math.min(120, Number(opts.limit || 50)));
  const qLike = safeLikePattern(opts.q || "", 40);

  const artistSql = qLike
    ? `SELECT artist_id,
              MAX(COALESCE(seller_name, artist_name)) AS studio_name,
              MAX(seller_url) AS seller_url,
              MAX(artist_view_url) AS artist_view_url,
              COUNT(*) AS app_count,
              SUM(COALESCE(rating_count, 0)) AS total_ratings,
              AVG(CASE WHEN rating IS NOT NULL AND rating > 0 THEN rating END) AS avg_rating
       FROM apps
       WHERE country = ? AND artist_id IS NOT NULL
         AND (
           LOWER(COALESCE(seller_name, '')) LIKE ?
           OR LOWER(COALESCE(name, '')) LIKE ?
           OR LOWER(COALESCE(primary_genre, '')) LIKE ?
         )
       GROUP BY artist_id
       HAVING COUNT(*) >= ?
       ORDER BY total_ratings DESC, app_count DESC
       LIMIT ?`
    : `SELECT artist_id,
              MAX(COALESCE(seller_name, artist_name)) AS studio_name,
              MAX(seller_url) AS seller_url,
              MAX(artist_view_url) AS artist_view_url,
              COUNT(*) AS app_count,
              SUM(COALESCE(rating_count, 0)) AS total_ratings,
              AVG(CASE WHEN rating IS NOT NULL AND rating > 0 THEN rating END) AS avg_rating
       FROM apps
       WHERE country = ? AND artist_id IS NOT NULL
       GROUP BY artist_id
       HAVING COUNT(*) >= ?
       ORDER BY app_count DESC, total_ratings DESC
       LIMIT ?`;

  const bindArgs = qLike
    ? [cc, qLike, qLike, qLike, minApps, limit]
    : [cc, minApps, limit];

  const studioRows = (await env.DB.prepare(artistSql).bind(...bindArgs).all()).results || [];
  if (studioRows.length === 0) {
    return { count: 0, empires: [] };
  }

  const artistIds = studioRows.map((r) => Number(r.artist_id)).filter(Number.isFinite);
  const ph = artistIds.map(() => "?").join(",");
  const appRows = (
    await env.DB.prepare(
      `SELECT app_id, artist_id, name, subtitle, primary_genre,
              COALESCE(icon_url_100, icon_url_60) AS icon_url_100,
              download_price, rating, rating_count, age_days, days_since_update,
              best_chart_rank, best_chart_type, has_iap_badge, iap_tiers_json,
              est_monthly_written_reviews, store_url, seller_url
       FROM apps
       WHERE country = ? AND artist_id IN (${ph})
       ORDER BY rating_count DESC`
    )
      .bind(cc, ...artistIds)
      .all()
  ).results || [];

  const appsByArtist = new Map();
  for (const ar of appRows) {
    const k = Number(ar.artist_id);
    if (!appsByArtist.has(k)) appsByArtist.set(k, []);
    const parsedApp = {
      ...ar,
      app_id: String(ar.app_id),
      has_iap_badge: Boolean(ar.has_iap_badge),
      iap_tiers: parseJsonCol(ar.iap_tiers_json, []),
      is_rising_star: isAppRisingStar(ar),
    };
    parsedApp.revenue_estimate = estimateAppRevenue(parsedApp);
    appsByArtist.get(k).push(parsedApp);
  }

  const empires = studioRows.map((sr) => {
    const k = Number(sr.artist_id);
    const portfolio = appsByArtist.get(k) || [];
    let revLow = 0;
    let revMid = 0;
    let revHigh = 0;
    let subMrrMid = 0;
    let onetimeMid = 0;
    let dlMid = 0;
    let vulnerableCount = 0;
    let chartedCount = 0;
    const genreSet = new Set();

    for (const app of portfolio) {
      const est = app.revenue_estimate;
      revLow += Number(est.total_monthly_revenue_low || 0);
      revMid += Number(est.total_monthly_revenue_mid || 0);
      revHigh += Number(est.total_monthly_revenue_high || 0);
      subMrrMid += Number(est.subscription_mrr_mid || 0);
      onetimeMid += Number(est.onetime_monthly_revenue_mid || 0);
      dlMid += Number(est.monthly_downloads_mid || 0);
      if (app.primary_genre) genreSet.add(app.primary_genre);
      if (app.best_chart_rank) chartedCount += 1;
      if (
        (app.rating !== null && Number(app.rating) > 0 && Number(app.rating) < 4.1) ||
        (app.days_since_update !== null && Number(app.days_since_update) >= 270)
      ) {
        vulnerableCount += 1;
      }
    }

    return {
      artist_id: k,
      studio_name: sr.studio_name || `Publisher #${k}`,
      seller_url: sr.seller_url,
      artist_view_url: sr.artist_view_url,
      app_count: Number(sr.app_count || portfolio.length),
      total_ratings: Number(sr.total_ratings || 0),
      avg_rating: sr.avg_rating ? Number(Number(sr.avg_rating).toFixed(2)) : null,
      genres: Array.from(genreSet),
      vulnerable_app_count: vulnerableCount,
      charted_app_count: chartedCount,
      studio_total_monthly_revenue_low: revLow,
      studio_total_monthly_revenue_mid: revMid,
      studio_total_monthly_revenue_high: revHigh,
      studio_subscription_mrr_mid: subMrrMid,
      studio_onetime_monthly_revenue_mid: onetimeMid,
      studio_annualized_revenue_mid: revMid * 12,
      studio_monthly_downloads_mid: dlMid,
      apps: portfolio.slice(0, 12),
    };
  });

  empires.sort(
    (a, b) =>
      b.studio_total_monthly_revenue_mid - a.studio_total_monthly_revenue_mid ||
      b.app_count - a.app_count ||
      b.total_ratings - a.total_ratings
  );

  return { count: empires.length, empires };
}

function normalizeIsoDateOnly(rawDate) {
  if (!rawDate) return null;
  const s = String(rawDate).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const ms = Date.parse(s);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString().slice(0, 10);
}

function extractVersionHistoryFromSsrTree(root) {
  const found = [];
  const seen = new Set();
  function walk(node) {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const el of node) walk(el);
      return;
    }
    const verRaw =
      node.versionDisplay ||
      node.versionString ||
      (node.releaseNotes && node.releaseDate ? node.version : null);
    const dateRaw = node.releaseDate || node.releaseTimestamp;
    if (typeof verRaw === "string" && verRaw.trim() && dateRaw) {
      const cleanV = verRaw.trim().replace(/^v/i, "");
      const isoD = normalizeIsoDateOnly(dateRaw);
      const dedupKey = `${cleanV}@${isoD || ""}`;
      if (isoD && !seen.has(dedupKey)) {
        seen.add(dedupKey);
        found.push({
          version: cleanV,
          release_date: String(dateRaw),
          release_notes:
            typeof node.releaseNotes === "string"
              ? node.releaseNotes.trim()
              : typeof node.text === "string"
                ? node.text.trim()
                : "",
        });
      }
    }
    for (const val of Object.values(node)) {
      if (val && typeof val === "object") walk(val);
    }
  }
  walk(root);
  return found.slice(0, 30);
}

const STOREFRONT_HEADERS_JS = {
  US: "143441-1,29",
  GB: "143444,29",
  DE: "143443-4,29",
  FR: "143442-3,29",
  JP: "143462-9,29",
};

const TIER1_LOCALES_JS = ["DE", "JA", "FR", "ES", "ZH"];

const IAP_PRICE_RE_JS =
  /^(?:[A-Z]{1,3}[\s\u00a0]*)?[$€£¥₩₹][\s\u00a0]*\d[\d\s\u00a0,.]*$|^\d[\d\s\u00a0,.]*[\s\u00a0]*(?:USD|EUR|GBP|JPY|CNY|CAD|AUD|TWD|HKD)$/;
const IAP_BUTTON_WORDS_JS = new Set([
  "buy",
  "get",
  "view",
  "open",
  "price",
  "free",
  "yes",
  "learn more",
  "购买",
  "購買",
  "取得",
  "获取",
]);

function parseDaysAgoJs(isoStr) {
  if (!isoStr) return null;
  const ms = Date.parse(String(isoStr).trim());
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, Math.floor((Date.now() - ms) / 86400000));
}

export function normalizeAppleLookupRecordJs(raw, country = "US") {
  if (!raw || (raw.wrapperType !== "software" && raw.kind !== "software")) return null;
  const aid = String(raw.trackId || "").trim();
  if (!aid) return null;
  const langs = Array.from(
    new Set((raw.languageCodesISO2A || []).map((c) => String(c || "").toUpperCase()).filter(Boolean))
  ).sort();
  const missingLocales = TIER1_LOCALES_JS.filter((loc) => !langs.includes(loc));
  const releaseDate = raw.releaseDate ? String(raw.releaseDate) : null;
  const lastUpdated = raw.currentVersionReleaseDate ? String(raw.currentVersionReleaseDate) : null;
  const fsNum = raw.fileSizeBytes !== undefined && raw.fileSizeBytes !== null ? Number(raw.fileSizeBytes) : null;
  const fileSizeBytes = Number.isFinite(fsNum) && fsNum > 0 ? Math.round(fsNum) : null;
  const rating =
    raw.averageUserRating !== undefined && raw.averageUserRating !== null
      ? Number(Number(raw.averageUserRating).toFixed(2))
      : null;
  const currVerRating =
    raw.averageUserRatingForCurrentVersion !== undefined && raw.averageUserRatingForCurrentVersion !== null
      ? Number(Number(raw.averageUserRatingForCurrentVersion).toFixed(2))
      : null;

  return {
    app_id: aid,
    country: String(country || "US").toUpperCase(),
    bundle_id: raw.bundleId || null,
    name: raw.trackName || `App #${aid}`,
    censored_name: raw.trackCensoredName || raw.trackName || null,
    artist_id: raw.artistId !== undefined && raw.artistId !== null ? Number(raw.artistId) : null,
    seller_name: raw.sellerName || raw.artistName || null,
    artist_name: raw.artistName || null,
    artist_view_url: raw.artistViewUrl || null,
    seller_url: raw.sellerUrl || null,
    primary_genre: raw.primaryGenreName || null,
    primary_genre_id: raw.primaryGenreId !== undefined && raw.primaryGenreId !== null ? Number(raw.primaryGenreId) : null,
    genres: Array.isArray(raw.genres) ? raw.genres : [],
    genre_ids: Array.isArray(raw.genreIds) ? raw.genreIds.map(String) : [],
    download_price: Number(raw.price || 0),
    formatted_price: raw.formattedPrice || (Number(raw.price || 0) > 0 ? `$${raw.price}` : "Free"),
    currency: raw.currency || "USD",
    rating,
    rating_count: Number(raw.userRatingCount || 0),
    current_version_rating: currVerRating,
    current_version_rating_count:
      raw.userRatingCountForCurrentVersion !== undefined && raw.userRatingCountForCurrentVersion !== null
        ? Number(raw.userRatingCountForCurrentVersion)
        : null,
    release_date: releaseDate,
    age_days: parseDaysAgoJs(releaseDate),
    last_updated: lastUpdated,
    days_since_update: parseDaysAgoJs(lastUpdated),
    version: raw.version ? String(raw.version) : null,
    minimum_os_version: raw.minimumOsVersion ? String(raw.minimumOsVersion) : null,
    file_size_bytes: fileSizeBytes,
    file_size_mb: formatMb(fileSizeBytes),
    content_advisory_rating: raw.contentAdvisoryRating || raw.trackContentRating || null,
    advisories: Array.isArray(raw.advisories) ? raw.advisories : [],
    supported_devices: Array.isArray(raw.supportedDevices) ? raw.supportedDevices : [],
    features: Array.isArray(raw.features) ? raw.features : [],
    is_game_center_enabled: Boolean(raw.isGameCenterEnabled),
    is_vpp_licensed: Boolean(raw.isVppDeviceBasedLicensingEnabled),
    icon_url_60: raw.artworkUrl60 || null,
    icon_url_100: raw.artworkUrl100 || raw.artworkUrl60 || null,
    icon_url_512: raw.artworkUrl512 || raw.artworkUrl100 || null,
    screenshot_urls: Array.isArray(raw.screenshotUrls) ? raw.screenshotUrls : [],
    ipad_screenshot_urls: Array.isArray(raw.ipadScreenshotUrls) ? raw.ipadScreenshotUrls : [],
    appletv_screenshot_urls: Array.isArray(raw.appletvScreenshotUrls) ? raw.appletvScreenshotUrls : [],
    description: raw.description || null,
    release_notes: raw.releaseNotes || null,
    languages: langs,
    language_count: langs.length,
    missing_tier1_locales: missingLocales,
    store_url: raw.trackViewUrl || `https://apps.apple.com/${String(country || "us").toLowerCase()}/app/id${aid}`,
    raw_lookup: raw,
  };
}

function buildClassifiedIapTierJs(title, price, sku = "") {
  const tClean = String(title || "").trim();
  const pClean = String(price || "").trim();
  const sClean = String(sku || "").trim();
  const norm = normalizeIapTierMonthly({ title: tClean, price: pClean, sku: sClean });
  const out = {
    title: tClean,
    price: pClean,
    is_subscription: Boolean(norm?.isSubscription),
    period: norm?.period || "one_time",
  };
  if (norm?.rawUsd) out.price_num = norm.rawUsd;
  if (sClean) out.sku = sClean;
  return out;
}

function walkIapNodesJs(node, collected, inIapSection = false) {
  let sawIap = false;
  if (!node || typeof node !== "object") return false;
  if (Array.isArray(node)) {
    for (const el of node) {
      if (walkIapNodesJs(el, collected, inIapSection)) sawIap = true;
    }
    return sawIap;
  }
  if (node.hasInAppPurchases === true) sawIap = true;
  const ownTitle = String(node.title || node.heading || node.term || node.label || "");
  let localIap = inIapSection;
  if (/in[-‑\s\u00a0]*app[\s\u00a0]+purchases|app\s*[內内][購购][買买]/i.test(ownTitle)) {
    localIap = true;
    sawIap = true;
  }
  if (node.$kind === "textPair") {
    const lead = String(node.leadingText || "").trim();
    const trail = String(node.trailingText || "").trim();
    if (lead && trail && !IAP_BUTTON_WORDS_JS.has(lead.toLowerCase()) && IAP_PRICE_RE_JS.test(trail)) {
      collected.push([lead, trail]);
      return true;
    }
    return false;
  }
  if (Array.isArray(node.textPairs)) {
    for (const pair of node.textPairs) {
      if (Array.isArray(pair) && pair.length >= 2 && typeof pair[0] === "string" && typeof pair[1] === "string") {
        const nm = pair[0].trim();
        const pr = pair[1].trim();
        if (nm && !IAP_BUTTON_WORDS_JS.has(nm.toLowerCase()) && IAP_PRICE_RE_JS.test(pr)) {
          collected.push([nm, pr]);
          sawIap = true;
        }
      }
    }
  }
  for (const val of Object.values(node)) {
    if (val && typeof val === "object") {
      if (walkIapNodesJs(val, collected, localIap)) sawIap = true;
    }
  }
  return sawIap;
}

function normalizeHistogramJs(countsRaw, avgVal, totalRaw) {
  if (!Array.isArray(countsRaw) || countsRaw.length !== 5) return null;
  const nums = countsRaw.map((x) => Number(x));
  if (nums.some((x) => !Number.isFinite(x))) return null;
  let totalCnt = totalRaw !== undefined && totalRaw !== null ? Number(String(totalRaw).replace(/,/g, "")) : null;
  if (!Number.isFinite(totalCnt)) totalCnt = null;
  const sum = nums.reduce((a, b) => a + b, 0);
  const isRatio = nums.every((x) => x >= 0 && x <= 1) && sum >= 0.85 && sum <= 1.15 && nums.some((x) => x > 0 && x < 1);
  let intCounts;
  let pcts;
  if (isRatio) {
    pcts = nums.map((x) => (sum > 0 ? Number((x / sum).toFixed(4)) : 0));
    intCounts = totalCnt && totalCnt > 0 ? pcts.map((p) => Math.round(p * totalCnt)) : pcts.map((p) => Math.round(p * 100));
  } else {
    intCounts = nums.map((x) => Math.max(0, Math.round(x)));
    const calcTotal = intCounts.reduce((a, b) => a + b, 0);
    if (!totalCnt) totalCnt = calcTotal;
    pcts = intCounts.map((c) => (calcTotal > 0 ? Number((c / calcTotal).toFixed(4)) : 0));
  }
  return {
    value: avgVal !== undefined && avgVal !== null && Number.isFinite(Number(avgVal)) ? Number(Number(avgVal).toFixed(2)) : null,
    ratingCount: totalCnt,
    ratingCountList: intCounts,
    percentages: pcts,
  };
}

export async function fetchAppleMzStoreL5Data(appId, country = "US") {
  const aid = String(appId || "").trim();
  if (!/^\d+$/.test(aid)) return null;
  const cc = String(country || "US").toUpperCase();
  const itunesHost = ["itunes", "apple", "com"].join(".");
  const appsHost = ["apps", "apple", "com"].join(".");
  const sf = STOREFRONT_HEADERS_JS[cc] || STOREFRONT_HEADERS_JS.US;

  // 1. Primary fast geo-immune MZStore JSON endpoint (`apps.apple.com` avoids Cloudflare ASN 403 on `itunes.apple.com`)
  try {
    let mzResp = null;
    for (const host of [appsHost, itunesHost]) {
      const r = await fetch(
        `https://${host}/WebObjects/MZStore.woa/wa/viewSoftware?id=${aid}&mt=8`,
        {
          headers: {
            "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Safari/605.1.15",
            "X-Apple-Store-Front": sf,
            "Accept-Language": "en-US,en;q=0.9",
          },
        }
      );
      if (r.ok) {
        mzResp = r;
        break;
      }
    }
    if (mzResp && mzResp.ok) {
      const mzText = await mzResp.text();
      if (mzText.trim().startsWith("{")) {
        const payload = JSON.parse(mzText);
        const item = payload?.storePlatformData?.["product-dv"]?.results?.[aid] || {};
        const pData = payload?.pageData || {};
        const swInfo = item?.softwareInfo || {};
        const seen = new Set();
        const iapTiers = [];
        let sawIap = Boolean(item?.hasInAppPurchases || swInfo?.hasInAppPurchases);
        for (const candList of [pData.addOns, item.topInAppPurchases, pData.topInAppPurchases]) {
          if (!Array.isArray(candList)) continue;
          for (const entry of candList) {
            if (!entry || typeof entry !== "object") continue;
            const nm = String(entry.name || entry.title || "").trim();
            const pr = String(entry.priceFormatted || entry.price || "").trim();
            if (!nm || !pr) continue;
            sawIap = true;
            const key = `${nm}|${pr}`;
            if (seen.has(key)) continue;
            seen.add(key);
            const buyParams = String(entry.buyParams || "");
            const mOffer = buyParams.match(/offerName=([^&]+)/);
            const offerSku = mOffer ? decodeURIComponent(mOffer[1]) : "";
            iapTiers.push(buildClassifiedIapTierJs(nm, pr, offerSku));
          }
        }
        if (iapTiers.length === 0) {
          const pairs = [];
          if (walkIapNodesJs(payload, pairs)) sawIap = true;
          for (const [nm, pr] of pairs) {
            const key = `${nm}|${pr}`;
            if (!seen.has(key)) {
              seen.add(key);
              iapTiers.push(buildClassifiedIapTierJs(nm, pr));
            }
          }
        }
        const ur = item?.userRating || {};
        const ratingHistogram = Array.isArray(ur.ratingCountList)
          ? normalizeHistogramJs(ur.ratingCountList, ur.value, ur.ratingCount)
          : null;
        const vhRaw = Array.isArray(pData.versionHistory)
          ? pData.versionHistory
          : Array.isArray(item.versionHistory)
            ? item.versionHistory
            : [];
        const versionHistory = vhRaw
          .filter((v) => v && typeof v === "object")
          .map((v) => ({
            version: String(v.versionString || v.versionDisplay || v.version || "").replace(/^v/i, ""),
            release_date: v.releaseDate || v.releaseTimestamp || null,
            release_notes: v.releaseNotes || "",
          }))
          .filter((v) => v.version && v.release_date)
          .slice(0, 30);
        return {
          subtitle: item.subtitle || pData.subtitle || null,
          promotional_text: item.promotionalText || null,
          has_iap_badge: Boolean(sawIap || iapTiers.length > 0),
          iap_tiers: iapTiers,
          rating_histogram: ratingHistogram,
          version_history: versionHistory,
          website_url: swInfo.websiteUrl || item.sellerUrl || null,
          support_url: swInfo.supportUrl || item.supportUrl || null,
          privacy_policy_url: swInfo.privacyPolicyUrl || item.privacyPolicyUrl || null,
          raw_web: payload,
        };
      }
    }
  } catch {
    // Fall through to HTML SSR
  }

  // 2. Fallback to apps.apple.com HTML serialized-server-data
  try {
    const storeResp = await fetch(`https://${appsHost}/${cc.toLowerCase()}/app/id${aid}`, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Safari/605.1.15",
        "Accept-Language": "en-US,en;q=0.9",
      },
    });
    if (storeResp.ok) {
      const html = await storeResp.text();
      const m = html.match(/<script[^>]*id="serialized-server-data"[^>]*>([\s\S]*?)<\/script>/i);
      if (m && m[1]) {
        const ssrParsed = JSON.parse(m[1].trim());
        const pairs = [];
        const sawIap = walkIapNodesJs(ssrParsed, pairs);
        const seen = new Set();
        const iapTiers = [];
        for (const [nm, pr] of pairs) {
          const key = `${nm}|${pr}`;
          if (!seen.has(key)) {
            seen.add(key);
            iapTiers.push(buildClassifiedIapTierJs(nm, pr));
          }
        }
        const versionHistory = extractVersionHistoryFromSsrTree(ssrParsed);
        return {
          subtitle: null,
          promotional_text: null,
          has_iap_badge: Boolean(sawIap || iapTiers.length > 0),
          iap_tiers: iapTiers,
          rating_histogram: null,
          version_history: versionHistory,
          website_url: null,
          support_url: null,
          privacy_policy_url: null,
          raw_web: ssrParsed,
        };
      }
    }
  } catch {
    // Ignore
  }
  return null;
}

export async function fetchAppleCustomerReviewsPageJs(appId, country = "US") {
  const aid = String(appId || "").trim();
  const cc = String(country || "US").toLowerCase();
  const itunesHost = ["itunes", "apple", "com"].join(".");
  try {
    const resp = await fetch(
      `https://${itunesHost}/${cc}/rss/customerreviews/page=1/id=${aid}/sortBy=mostRecent/json`,
      {
        headers: {
          "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Safari/605.1.15",
        },
      }
    );
    if (!resp.ok) return null;
    const rawText = await resp.text();
    const json = JSON.parse(rawText);
    const rawEntries = json?.feed?.entry;
    const entries = Array.isArray(rawEntries) ? rawEntries : rawEntries ? [rawEntries] : [];
    const reviews = [];
    for (const entry of entries) {
      if (!entry?.["im:rating"]) continue;
      const rating = Number(entry["im:rating"]?.label || 0);
      const revId = String(entry.id?.label || "");
      const title = String(entry.title?.label || "").trim();
      const body = String(entry.content?.label || "").trim();
      const ver = String(entry["im:version"]?.label || "");
      const updated = String(entry.updated?.label || new Date().toISOString());
      const voteSum = Number(entry["im:voteSum"]?.label || 0);
      const voteCnt = Number(entry["im:voteCount"]?.label || 0);
      const authorName = String(entry.author?.name?.label || "");
      const daysAgo = parseDaysAgoJs(updated) ?? 0;
      reviews.push({
        review_id: revId,
        author_name: authorName,
        rating,
        title,
        body,
        version: ver,
        vote_sum: voteSum,
        vote_count: voteCnt,
        review_updated: updated,
        days_ago: daysAgo,
      });
    }
    const last30d = reviews.filter((r) => r.days_ago <= 30);
    let estMonthly = last30d.length;
    if (reviews.length >= 45) {
      const oldestDays = Math.max(1, ...reviews.map((r) => r.days_ago || 1));
      if (oldestDays < 30) {
        estMonthly = Number(((reviews.length / oldestDays) * 30).toFixed(1));
      }
    }
    return {
      rawText,
      reviews,
      pain_quotes: reviews.filter((r) => r.rating <= 2),
      written_reviews_last_30d: last30d.length,
      est_monthly_written_reviews: estMonthly,
    };
  } catch {
    return null;
  }
}

export async function refreshSingleAppSnapshotAtEdge(rawEnv, appId, country = "US") {
  const env = await ensureD1Schema(rawEnv);
  invalidateRadarCache(env);
  const cc = String(country || env.DEFAULT_COUNTRY || "US").toUpperCase();
  const aid = String(appId || "").trim();
  if (!/^\d+$/.test(aid)) {
    throw new Error(`Invalid app_id: ${appId}`);
  }
  const itunesHost = ["itunes", "apple", "com"].join(".");
  const nowIso = new Date().toISOString();
  const todayStr = nowIso.slice(0, 10);

  const existing = await env.DB.prepare(
    `SELECT a.app_id, a.best_chart_rank, a.best_chart_type,
            (SELECT MIN(r.search_rank) FROM keyword_app_rankings r WHERE r.app_id = a.app_id AND r.country = a.country) AS best_srank
     FROM apps a
     WHERE a.app_id = ? AND a.country = ?`
  )
    .bind(aid, cc)
    .first();

  const [luNorm, l5Data, revBundle] = await Promise.all([
    (async () => {
      try {
        const luResp = await fetch(
          `https://${itunesHost}/lookup?id=${aid}&country=${cc.toLowerCase()}`,
          {
            headers: {
              "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Safari/605.1.15",
            },
          }
        );
        if (!luResp.ok) return null;
        const luJson = await luResp.json();
        const raw = (luJson?.results || []).find(
          (x) => x?.wrapperType === "software" || x?.kind === "software"
        );
        if (raw && env.RAW_BUCKET) {
          await env.RAW_BUCKET.put(`apps/${cc}/${aid}/lookup.json`, JSON.stringify(raw), {
            httpMetadata: { contentType: "application/json; charset=utf-8" },
          }).catch(() => {});
        }
        return normalizeAppleLookupRecordJs(raw, cc);
      } catch {
        return null;
      }
    })(),
    fetchAppleMzStoreL5Data(aid, cc),
    fetchAppleCustomerReviewsPageJs(aid, cc),
  ]);

  if (l5Data?.raw_web && env.RAW_BUCKET) {
    await env.RAW_BUCKET.put(`apps/${cc}/${aid}/web.json`, JSON.stringify(l5Data.raw_web), {
      httpMetadata: { contentType: "application/json; charset=utf-8" },
    }).catch(() => {});
  }
  if (revBundle?.rawText && env.RAW_BUCKET) {
    await env.RAW_BUCKET.put(`apps/${cc}/${aid}/reviews.json`, revBundle.rawText, {
      httpMetadata: { contentType: "application/json; charset=utf-8" },
    }).catch(() => {});
  }

  const versionHistory = l5Data?.version_history || [];
  const iapTiers = l5Data?.iap_tiers || [];
  const stmts = [];

  if (luNorm) {
    if (!existing) {
      // Brand-new App Store app ingested directly into D1!
      stmts.push(
        env.DB.prepare(
          `INSERT INTO apps (
             app_id, country, bundle_id, name, censored_name, subtitle, promotional_text,
             artist_id, seller_name, artist_name, artist_view_url, seller_url, support_url, privacy_policy_url,
             primary_genre, primary_genre_id, genres_json, genre_ids_json,
             download_price, formatted_price, currency, rating, rating_count,
             current_version_rating, current_version_rating_count,
             release_date, age_days, last_updated, days_since_update, version, minimum_os_version,
             file_size_bytes, content_advisory_rating, advisories_json, supported_devices_json, features_json,
             is_game_center_enabled, is_vpp_licensed, icon_url_60, icon_url_100, icon_url_512,
             screenshot_urls_json, ipad_screenshot_urls_json, appletv_screenshot_urls_json,
             description, release_notes, languages_json, language_count, missing_tier1_locales_json,
             store_url, has_iap_badge, iap_tiers_json, version_history_json, rating_histogram_json,
             written_reviews_last_30d, est_monthly_written_reviews, low_star_sample_count,
             has_raw_lookup, has_raw_web, r2_lookup_key, r2_web_key, deep_fetched_at, web_fetched_at, updated_at
           ) VALUES (
             ?, ?, ?, ?, ?, ?, ?,
             ?, ?, ?, ?, ?, ?, ?,
             ?, ?, ?, ?,
             ?, ?, ?, ?, ?,
             ?, ?,
             ?, ?, ?, ?, ?, ?,
             ?, ?, ?, ?, ?,
             ?, ?, ?, ?, ?,
             ?, ?, ?,
             ?, ?, ?, ?, ?,
             ?, ?, ?, ?, ?,
             ?, ?, ?,
             1, ?, ?, ?, ?, ?, ?
           )
           ON CONFLICT(app_id, country) DO UPDATE SET
             rating_count = excluded.rating_count,
             rating = COALESCE(excluded.rating, apps.rating),
             current_version_rating = COALESCE(excluded.current_version_rating, apps.current_version_rating),
             subtitle = COALESCE(excluded.subtitle, apps.subtitle),
             has_iap_badge = MAX(apps.has_iap_badge, excluded.has_iap_badge),
             iap_tiers_json = COALESCE(excluded.iap_tiers_json, apps.iap_tiers_json),
             version_history_json = COALESCE(excluded.version_history_json, apps.version_history_json),
             rating_histogram_json = COALESCE(excluded.rating_histogram_json, apps.rating_histogram_json),
             written_reviews_last_30d = COALESCE(excluded.written_reviews_last_30d, apps.written_reviews_last_30d),
             est_monthly_written_reviews = COALESCE(excluded.est_monthly_written_reviews, apps.est_monthly_written_reviews),
             updated_at = excluded.updated_at`
        ).bind(
          aid,
          cc,
          luNorm.bundle_id,
          luNorm.name,
          luNorm.censored_name,
          l5Data?.subtitle || null,
          l5Data?.promotional_text || null,
          luNorm.artist_id,
          luNorm.seller_name,
          luNorm.artist_name,
          luNorm.artist_view_url,
          luNorm.seller_url || l5Data?.website_url || null,
          l5Data?.support_url || null,
          l5Data?.privacy_policy_url || null,
          luNorm.primary_genre,
          luNorm.primary_genre_id,
          JSON.stringify(luNorm.genres),
          JSON.stringify(luNorm.genre_ids),
          luNorm.download_price,
          luNorm.formatted_price,
          luNorm.currency,
          luNorm.rating,
          luNorm.rating_count,
          luNorm.current_version_rating,
          luNorm.current_version_rating_count,
          luNorm.release_date,
          luNorm.age_days,
          luNorm.last_updated,
          luNorm.days_since_update,
          luNorm.version,
          luNorm.minimum_os_version,
          luNorm.file_size_bytes,
          luNorm.content_advisory_rating,
          JSON.stringify(luNorm.advisories),
          JSON.stringify(luNorm.supported_devices),
          JSON.stringify(luNorm.features),
          luNorm.is_game_center_enabled ? 1 : 0,
          luNorm.is_vpp_licensed ? 1 : 0,
          luNorm.icon_url_60,
          luNorm.icon_url_100,
          luNorm.icon_url_512,
          JSON.stringify(luNorm.screenshot_urls),
          JSON.stringify(luNorm.ipad_screenshot_urls),
          JSON.stringify(luNorm.appletv_screenshot_urls),
          luNorm.description,
          luNorm.release_notes,
          JSON.stringify(luNorm.languages),
          luNorm.language_count,
          JSON.stringify(luNorm.missing_tier1_locales),
          luNorm.store_url,
          l5Data?.has_iap_badge ? 1 : 0,
          iapTiers.length > 0 ? JSON.stringify(iapTiers) : null,
          versionHistory.length > 0 ? JSON.stringify(versionHistory) : null,
          l5Data?.rating_histogram ? JSON.stringify(l5Data.rating_histogram) : null,
          revBundle?.written_reviews_last_30d ?? null,
          revBundle?.est_monthly_written_reviews ?? null,
          revBundle ? revBundle.pain_quotes.length : null,
          l5Data ? 1 : 0,
          `apps/${cc}/${aid}/lookup.json`,
          l5Data ? `apps/${cc}/${aid}/web.json` : null,
          nowIso,
          l5Data ? nowIso : null,
          nowIso
        )
      );
    } else {
      stmts.push(
        env.DB.prepare(
          `UPDATE apps SET
             rating_count = ?,
             rating = COALESCE(?, rating),
             current_version_rating = COALESCE(?, current_version_rating),
             version = COALESCE(?, version),
             last_updated = COALESCE(?, last_updated),
             days_since_update = COALESCE(?, days_since_update),
             release_notes = COALESCE(?, release_notes),
             subtitle = COALESCE(?, subtitle),
             has_iap_badge = CASE WHEN ? = 1 THEN 1 ELSE has_iap_badge END,
             iap_tiers_json = CASE WHEN ? IS NOT NULL THEN ? ELSE iap_tiers_json END,
             rating_histogram_json = CASE WHEN ? IS NOT NULL THEN ? ELSE rating_histogram_json END,
             version_history_json = CASE WHEN ? IS NOT NULL THEN ? ELSE version_history_json END,
             written_reviews_last_30d = COALESCE(?, written_reviews_last_30d),
             est_monthly_written_reviews = COALESCE(?, est_monthly_written_reviews),
             has_raw_web = CASE WHEN ? IS NOT NULL THEN 1 ELSE has_raw_web END,
             updated_at = ?
           WHERE app_id = ? AND country = ?`
        ).bind(
          luNorm.rating_count,
          luNorm.rating,
          luNorm.current_version_rating,
          luNorm.version,
          luNorm.last_updated,
          luNorm.days_since_update,
          luNorm.release_notes,
          l5Data?.subtitle || null,
          l5Data?.has_iap_badge ? 1 : 0,
          iapTiers.length > 0 ? "1" : null,
          iapTiers.length > 0 ? JSON.stringify(iapTiers) : null,
          l5Data?.rating_histogram ? "1" : null,
          l5Data?.rating_histogram ? JSON.stringify(l5Data.rating_histogram) : null,
          versionHistory.length > 0 ? "1" : null,
          versionHistory.length > 0 ? JSON.stringify(versionHistory) : null,
          revBundle?.written_reviews_last_30d ?? null,
          revBundle?.est_monthly_written_reviews ?? null,
          l5Data ? "1" : null,
          nowIso,
          aid,
          cc
        )
      );
    }
    stmts.push(
      env.DB.prepare(
        `INSERT INTO app_snapshots (
           app_id, country, snapshot_date, rating_count, rating,
           best_search_rank, chart_rank, chart_type, captured_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(app_id, country, snapshot_date) DO UPDATE SET
           rating_count = MAX(app_snapshots.rating_count, excluded.rating_count),
           rating = COALESCE(excluded.rating, app_snapshots.rating),
           best_search_rank = COALESCE(excluded.best_search_rank, app_snapshots.best_search_rank),
           chart_rank = COALESCE(app_snapshots.chart_rank, excluded.chart_rank),
           chart_type = COALESCE(app_snapshots.chart_type, excluded.chart_type),
           captured_at = excluded.captured_at`
      ).bind(
        aid,
        cc,
        todayStr,
        luNorm.rating_count,
        luNorm.rating,
        existing?.best_srank ?? null,
        existing?.best_chart_rank ?? null,
        existing?.best_chart_type ?? null,
        nowIso
      )
    );
  } else if (existing && (versionHistory.length > 0 || iapTiers.length > 0)) {
    stmts.push(
      env.DB.prepare(
        `UPDATE apps SET
           has_iap_badge = CASE WHEN ? = 1 THEN 1 ELSE has_iap_badge END,
           iap_tiers_json = CASE WHEN ? IS NOT NULL THEN ? ELSE iap_tiers_json END,
           version_history_json = CASE WHEN ? IS NOT NULL THEN ? ELSE version_history_json END,
           has_raw_web = 1,
           updated_at = ?
         WHERE app_id = ? AND country = ?`
      ).bind(
        l5Data?.has_iap_badge ? 1 : 0,
        iapTiers.length > 0 ? "1" : null,
        iapTiers.length > 0 ? JSON.stringify(iapTiers) : null,
        versionHistory.length > 0 ? "1" : null,
        versionHistory.length > 0 ? JSON.stringify(versionHistory) : null,
        nowIso,
        aid,
        cc
      )
    );
  }

  if (revBundle?.reviews?.length) {
    for (const rv of revBundle.reviews.slice(0, 50)) {
      if (rv.review_id) {
        stmts.push(
          env.DB.prepare(
            `INSERT OR REPLACE INTO app_reviews (
               app_id, country, review_id, author_name, rating, title, body,
               version, vote_sum, vote_count, review_updated, days_ago, r2_raw_key, captured_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            aid,
            cc,
            rv.review_id,
            rv.author_name,
            rv.rating,
            rv.title,
            rv.body,
            rv.version,
            rv.vote_sum,
            rv.vote_count,
            rv.review_updated,
            rv.days_ago,
            `apps/${cc}/${aid}/reviews.json`,
            nowIso
          )
        );
      }
      if (rv.rating <= 2 && rv.title) {
        stmts.push(
          env.DB.prepare(
            `INSERT OR IGNORE INTO pain_reviews (
               app_id, country, rating, title, body, version, review_updated, days_ago, captured_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            aid,
            cc,
            rv.rating,
            rv.title,
            rv.body,
            rv.version,
            rv.review_updated,
            rv.days_ago,
            nowIso
          )
        );
      }
    }
  }

  for (let i = 0; i < stmts.length; i += 60) {
    await env.DB.batch(stmts.slice(i, i + 60));
  }

  return {
    app_id: aid,
    name: luNorm?.name || null,
    ingested_new: !existing && Boolean(luNorm),
    snapshot_date: todayStr,
    rating_count: luNorm ? luNorm.rating_count : null,
    iap_count: iapTiers.length,
    version_count: versionHistory.length,
  };
}

export async function getAppTrajectoryDetail(rawEnv, appId, opts = {}) {
  const env = await ensureD1Schema(rawEnv);
  const cc = String(opts.country || env.DEFAULT_COUNTRY || "US").toUpperCase();
  const aid = String(appId || "").trim();
  if (!aid) return null;

  const windowDays = [7, 14, 30, 60, 90].includes(Number(opts.days))
    ? Number(opts.days)
    : 30;
  const nowMs = Date.now();
  const todayStr = new Date(nowMs).toISOString().slice(0, 10);
  const cutoffDate = new Date(nowMs - windowDays * 86400 * 1000)
    .toISOString()
    .slice(0, 10);

  let [appRow, snapRes, revRes, kwRes] = await Promise.all([
    env.DB.prepare("SELECT * FROM apps WHERE app_id = ? AND country = ?")
      .bind(aid, cc)
      .first(),
    env.DB.prepare(
      `SELECT snapshot_date, rating_count, rating, best_search_rank, chart_rank, chart_type, captured_at
       FROM app_snapshots
       WHERE app_id = ? AND country = ? AND snapshot_date >= ?
       ORDER BY snapshot_date ASC`
    )
      .bind(aid, cc, cutoffDate)
      .all(),
    env.DB.prepare(
      `SELECT version, rating, title, body, review_updated
       FROM (
         SELECT version, rating, title, body, review_updated FROM app_reviews WHERE app_id = ? AND country = ?
         UNION ALL
         SELECT version, rating, title, body, review_updated FROM pain_reviews WHERE app_id = ? AND country = ?
       )
       ORDER BY review_updated DESC
       LIMIT 240`
    )
      .bind(aid, cc, aid, cc)
      .all(),
    env.DB.prepare(
      `SELECT r.keyword, r.search_rank, t.category, t.opportunity_score, t.stage, t.asa_popularity
       FROM keyword_app_rankings r
       LEFT JOIN keyword_tasks t ON t.keyword = r.keyword AND t.country = r.country
       WHERE r.app_id = ? AND r.country = ?
       ORDER BY COALESCE(t.opportunity_score, 0) DESC, r.search_rank ASC
       LIMIT 16`
    )
      .bind(aid, cc)
      .all(),
  ]);

  let isLiveHydrated = false;
  if (!appRow && /^\d+$/.test(aid) && opts.allow_live_apple !== false) {
    const itunesHost = ["itunes", "apple", "com"].join(".");
    const [luNorm, l5Live, revLive] = await Promise.all([
      (async () => {
        try {
          const luResp = await fetch(
            `https://${itunesHost}/lookup?id=${aid}&country=${cc.toLowerCase()}`,
            {
              headers: {
                "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Safari/605.1.15",
              },
            }
          );
          if (!luResp.ok) return null;
          const luJson = await luResp.json();
          const raw = (luJson?.results || []).find(
            (x) => x?.wrapperType === "software" || x?.kind === "software"
          );
          return normalizeAppleLookupRecordJs(raw, cc);
        } catch {
          return null;
        }
      })(),
      fetchAppleMzStoreL5Data(aid, cc),
      fetchAppleCustomerReviewsPageJs(aid, cc),
    ]);
    if (luNorm) {
      isLiveHydrated = true;
      appRow = {
        ...luNorm,
        subtitle: l5Live?.subtitle || null,
        promotional_text: l5Live?.promotional_text || null,
        support_url: l5Live?.support_url || null,
        privacy_policy_url: l5Live?.privacy_policy_url || null,
        seller_url: luNorm.seller_url || l5Live?.website_url || null,
        has_iap_badge: l5Live?.has_iap_badge ? 1 : 0,
        iap_tiers_json: JSON.stringify(l5Live?.iap_tiers || []),
        rating_histogram_json: l5Live?.rating_histogram
          ? JSON.stringify(l5Live.rating_histogram)
          : null,
        version_history_json: JSON.stringify(l5Live?.version_history || []),
        screenshot_urls_json: JSON.stringify(luNorm.screenshot_urls || []),
        ipad_screenshot_urls_json: JSON.stringify(luNorm.ipad_screenshot_urls || []),
        languages_json: JSON.stringify(luNorm.languages || []),
        missing_tier1_locales_json: JSON.stringify(luNorm.missing_tier1_locales || []),
        written_reviews_last_30d: revLive?.written_reviews_last_30d ?? 0,
        est_monthly_written_reviews: revLive?.est_monthly_written_reviews ?? 0,
        updated_at: new Date().toISOString(),
      };
      if (revLive?.reviews?.length) {
        revRes = { results: revLive.reviews };
      }
    }
  }

  if (!appRow) return null;

  const rankedKeywords = (kwRes.results || []).map((k) => ({
    keyword: k.keyword,
    search_rank: Number(k.search_rank || 0),
    category: k.category || appRow.primary_genre || "",
    opportunity_score:
      k.opportunity_score !== null && k.opportunity_score !== undefined
        ? Number(Number(k.opportunity_score).toFixed(1))
        : null,
    stage: k.stage || "PENDING",
  }));

  const currentBestSrank =
    rankedKeywords.length > 0
      ? Math.min(
          ...rankedKeywords.map((k) => k.search_rank).filter((n) => n > 0)
        )
      : null;

  const rawSnaps = (snapRes.results || []).map((s) => {
    const parsedRating =
      s.rating !== null && s.rating !== undefined ? Number(s.rating) : null;
    const rawRc =
      s.rating_count !== null && s.rating_count !== undefined
        ? Number(s.rating_count)
        : null;
    return {
      date: s.snapshot_date,
      rating_count:
        rawRc === null || (rawRc === 0 && parsedRating === null) ? null : rawRc,
      rating: parsedRating,
      search_rank:
        s.best_search_rank !== null && s.best_search_rank !== undefined
          ? Number(s.best_search_rank)
          : null,
      chart_rank:
        s.chart_rank !== null && s.chart_rank !== undefined
          ? Number(s.chart_rank)
          : null,
      chart_type: s.chart_type || null,
      captured_at: s.captured_at || null,
      is_live_head: false,
    };
  });

  const curRatings = Number(appRow.rating_count || 0);
  const curChart =
    appRow.best_chart_rank !== null && appRow.best_chart_rank !== undefined
      ? Number(appRow.best_chart_rank)
      : null;

  if (rawSnaps.length === 0) {
    rawSnaps.push({
      date: normalizeIsoDateOnly(appRow.updated_at) || todayStr,
      rating_count: curRatings,
      rating: appRow.rating !== null ? Number(appRow.rating) : null,
      search_rank: Number.isFinite(currentBestSrank) ? currentBestSrank : null,
      chart_rank: curChart,
      chart_type: appRow.best_chart_type || null,
      captured_at: appRow.updated_at || null,
      is_live_head: true,
    });
  } else {
    const last = rawSnaps[rawSnaps.length - 1];
    if (
      last.date < todayStr &&
      (curRatings !== last.rating_count || curChart !== last.chart_rank)
    ) {
      rawSnaps.push({
        date: todayStr,
        rating_count: curRatings,
        rating: appRow.rating !== null ? Number(appRow.rating) : last.rating,
        search_rank: Number.isFinite(currentBestSrank)
          ? currentBestSrank
          : last.search_rank,
        chart_rank: curChart ?? last.chart_rank,
        chart_type: appRow.best_chart_type || last.chart_type,
        captured_at: appRow.updated_at || null,
        is_live_head: true,
      });
    }
  }

  const snapshots = rawSnaps.map((pt, idx) => {
    const prev = idx > 0 ? rawSnaps[idx - 1] : null;
    const ratingStepDelta = prev ? pt.rating_count - prev.rating_count : 0;
    let chartStepDelta = 0;
    if (prev && prev.chart_rank && pt.chart_rank) {
      chartStepDelta = prev.chart_rank - pt.chart_rank;
    }
    return {
      ...pt,
      rating_step_delta: ratingStepDelta,
      chart_step_delta: chartStepDelta,
    };
  });

  const dailyRevMap = new Map();
  const observedVerMap = new Map();
  const seenRevFingerprints = new Set();

  for (const rv of revRes.results || []) {
    const dStr = normalizeIsoDateOnly(rv.review_updated);
    const titleStr = String(rv.title || "").trim();
    const fp = `${dStr || ""}|${rv.rating}|${titleStr}`;
    if (seenRevFingerprints.has(fp)) continue;
    seenRevFingerprints.add(fp);

    if (dStr && dStr >= cutoffDate) {
      if (!dailyRevMap.has(dStr)) {
        dailyRevMap.set(dStr, {
          date: dStr,
          total_reviews: 0,
          low_star_reviews: 0,
          positive_reviews: 0,
        });
      }
      const bucket = dailyRevMap.get(dStr);
      bucket.total_reviews += 1;
      if (Number(rv.rating) <= 2) bucket.low_star_reviews += 1;
      if (Number(rv.rating) >= 4) bucket.positive_reviews += 1;
    }

    const verStr = String(rv.version || "").trim().replace(/^v/i, "");
    if (verStr && dStr) {
      const prevObs = observedVerMap.get(verStr);
      if (!prevObs || dStr < prevObs.earliest_date) {
        observedVerMap.set(verStr, {
          version: verStr,
          earliest_date: dStr,
          sample_title: titleStr,
        });
      }
    }
  }

  const reviewDaily = Array.from(dailyRevMap.values()).sort((a, b) =>
    a.date.localeCompare(b.date)
  );

  const versionMap = new Map();
  const storedVh = parseJsonCol(appRow.version_history_json, []);
  for (const v of storedVh) {
    if (!v || typeof v !== "object") continue;
    const verClean = String(v.version || v.versionDisplay || "")
      .trim()
      .replace(/^v/i, "");
    const dStr = normalizeIsoDateOnly(v.release_date || v.releaseDate);
    if (!verClean || !dStr) continue;
    versionMap.set(verClean, {
      version: verClean,
      date: dStr,
      release_timestamp: v.release_date || v.releaseDate || dStr,
      release_notes: String(v.release_notes || v.releaseNotes || "").trim(),
      source: "app_store_history",
    });
  }

  const curVerClean = String(appRow.version || "").trim().replace(/^v/i, "");
  const curUpdDate = normalizeIsoDateOnly(appRow.last_updated);
  if (curVerClean && curUpdDate && !versionMap.has(curVerClean)) {
    versionMap.set(curVerClean, {
      version: curVerClean,
      date: curUpdDate,
      release_timestamp: appRow.last_updated,
      release_notes: String(appRow.release_notes || "").trim(),
      source: "current_release",
    });
  } else if (
    curVerClean &&
    versionMap.has(curVerClean) &&
    appRow.release_notes
  ) {
    const existingV = versionMap.get(curVerClean);
    if (!existingV.release_notes) {
      existingV.release_notes = String(appRow.release_notes).trim();
    }
  }

  for (const [verClean, obs] of observedVerMap.entries()) {
    if (!versionMap.has(verClean)) {
      versionMap.set(verClean, {
        version: verClean,
        date: obs.earliest_date,
        release_timestamp: obs.earliest_date,
        release_notes: obs.sample_title
          ? `由历史评论版本标签识别（首条评论：“${obs.sample_title}”）`
          : "由历史评论版本号自动识别节点",
        source: "review_observed",
      });
    }
  }

  const initRelDate = normalizeIsoDateOnly(appRow.release_date);
  if (initRelDate && initRelDate >= cutoffDate) {
    const alreadyOnLaunchDate = Array.from(versionMap.values()).some(
      (v) => v.date === initRelDate
    );
    if (!alreadyOnLaunchDate) {
      versionMap.set("initial_launch", {
        version: "1.0 首发",
        date: initRelDate,
        release_timestamp: appRow.release_date,
        release_notes: "App Store 首次上架发布节点",
        source: "initial_launch",
      });
    }
  }

  const allVersionsSorted = Array.from(versionMap.values()).sort((a, b) =>
    a.date.localeCompare(b.date)
  );

  const versionEvents = allVersionsSorted.map((ev, idx) => {
    const prev = idx > 0 ? allVersionsSorted[idx - 1] : null;
    const daysSincePrev = prev
      ? Math.max(
          0,
          Math.round((Date.parse(ev.date) - Date.parse(prev.date)) / 86400000) ||
            0
        )
      : null;
    return {
      ...ev,
      in_window: ev.date >= cutoffDate,
      days_since_prev: daysSincePrev,
    };
  });

  const firstSnap = snapshots[0];
  const lastSnap = snapshots[snapshots.length - 1];
  const hasMultiSnap = snapshots.length >= 2 && firstSnap.date !== lastSnap.date;
  const spanDays = hasMultiSnap
    ? Math.max(
        1,
        Math.round(
          (Date.parse(lastSnap.date) - Date.parse(firstSnap.date)) / 86400000
        ) || 1
      )
    : 0;
  const ratingDelta = hasMultiSnap
    ? Math.max(0, lastSnap.rating_count - firstSnap.rating_count)
    : 0;
  const ratingGrowthPct =
    hasMultiSnap && firstSnap.rating_count > 0
      ? Number(((ratingDelta / firstSnap.rating_count) * 100).toFixed(1))
      : 0;

  const estMonthlyReviews = Number(appRow.est_monthly_written_reviews || 0);
  const dailyVelocity =
    hasMultiSnap && ratingDelta > 0
      ? Number((ratingDelta / spanDays).toFixed(1))
      : Number(((estMonthlyReviews * 6.5) / 30).toFixed(1));

  const chartRanksInWin = snapshots
    .map((s) => s.chart_rank)
    .filter((r) => r !== null && r > 0);
  const peakChartRank =
    chartRanksInWin.length > 0 ? Math.min(...chartRanksInWin) : curChart;
  const chartRankDelta =
    hasMultiSnap && firstSnap.chart_rank && lastSnap.chart_rank
      ? firstSnap.chart_rank - lastSnap.chart_rank
      : 0;

  const releasesInWindow = versionEvents.filter((v) => v.in_window).length;

  // Fetch sibling apps from the same developer studio in D1 if artist_id is known
  let studioSiblings = [];
  if (appRow.artist_id !== null && appRow.artist_id !== undefined) {
    const sibRows = (
      await env.DB.prepare(
        `SELECT app_id, name, subtitle, COALESCE(icon_url_100, icon_url_60) AS icon_url_100,
                primary_genre, rating, rating_count, download_price, has_iap_badge, store_url
         FROM apps
         WHERE country = ? AND artist_id = ? AND app_id != ?
         ORDER BY COALESCE(rating_count, 0) DESC
         LIMIT 10`
      )
        .bind(cc, Number(appRow.artist_id), aid)
        .all()
    ).results || [];
    studioSiblings = sibRows.map((s) => ({
      app_id: String(s.app_id),
      name: s.name,
      subtitle: s.subtitle,
      icon_url_100: s.icon_url_100,
      primary_genre: s.primary_genre,
      rating: s.rating !== null ? Number(s.rating) : null,
      rating_count: Number(s.rating_count || 0),
      store_url: s.store_url,
    }));
  }

  // Deduplicate pain quotes & recent reviews for 360° App Dossier inspection
  const dedupReviews = [];
  const seenRevKeys = new Set();
  for (const rv of revRes.results || []) {
    const dStr = normalizeIsoDateOnly(rv.review_updated) || "";
    const tStr = String(rv.title || "").trim();
    const bStr = String(rv.body || "").trim();
    if (!tStr && !bStr) continue;
    const key = `${dStr}|${rv.rating}|${tStr}`;
    if (seenRevKeys.has(key)) continue;
    seenRevKeys.add(key);
    dedupReviews.push({
      version: rv.version ? String(rv.version).replace(/^v/i, "") : null,
      rating: Number(rv.rating || 0),
      title: tStr,
      body: bStr,
      date: dStr || null,
      days_ago: parseDaysAgoJs(rv.review_updated),
    });
  }
  const painQuotes = dedupReviews.filter((r) => r.rating <= 2).slice(0, 16);
  const recentReviews = dedupReviews.slice(0, 16);

  const parsedApp = {
    app_id: aid,
    is_in_d1: !isLiveHydrated,
    is_live_apple_lookup: isLiveHydrated,
    bundle_id: appRow.bundle_id || null,
    name: appRow.name,
    subtitle: appRow.subtitle,
    promotional_text: appRow.promotional_text || null,
    artist_id: appRow.artist_id !== null && appRow.artist_id !== undefined ? Number(appRow.artist_id) : null,
    artist_view_url: appRow.artist_view_url || null,
    seller_name: appRow.seller_name,
    seller_url: appRow.seller_url,
    support_url: appRow.support_url || null,
    privacy_policy_url: appRow.privacy_policy_url || null,
    primary_genre: appRow.primary_genre,
    icon_url_100: appRow.icon_url_100 || appRow.icon_url_60,
    icon_url_512: appRow.icon_url_512,
    store_url: appRow.store_url || `https://apps.apple.com/${cc.toLowerCase()}/app/id${aid}`,
    download_price: appRow.download_price,
    formatted_price: appRow.formatted_price,
    rating: appRow.rating !== null && appRow.rating !== undefined ? Number(appRow.rating) : null,
    rating_count: curRatings,
    current_version_rating:
      appRow.current_version_rating !== null && appRow.current_version_rating !== undefined
        ? Number(appRow.current_version_rating)
        : null,
    version: appRow.version,
    minimum_os_version: appRow.minimum_os_version || null,
    file_size_bytes: appRow.file_size_bytes || null,
    file_size_mb: formatMb(appRow.file_size_bytes),
    last_updated: appRow.last_updated,
    days_since_update: appRow.days_since_update,
    release_date: appRow.release_date,
    age_days: appRow.age_days,
    best_chart_rank: curChart,
    best_chart_type: appRow.best_chart_type,
    screenshot_urls: parseJsonCol(appRow.screenshot_urls_json, appRow.screenshot_urls || []),
    ipad_screenshot_urls: parseJsonCol(appRow.ipad_screenshot_urls_json, appRow.ipad_screenshot_urls || []),
    description: appRow.description || null,
    release_notes: appRow.release_notes || null,
    languages: parseJsonCol(appRow.languages_json, appRow.languages || []),
    missing_tier1_locales: parseJsonCol(appRow.missing_tier1_locales_json, appRow.missing_tier1_locales || []),
    has_iap_badge: Boolean(appRow.has_iap_badge),
    iap_tiers: parseJsonCol(appRow.iap_tiers_json, []),
    rating_histogram: parseJsonCol(appRow.rating_histogram_json, null),
    est_monthly_written_reviews: estMonthlyReviews,
    has_l5_version_history: storedVh.length > 0,
    is_rising_star: isAppRisingStar(appRow),
    studio_app_count: studioSiblings.length + 1,
  };
  parsedApp.revenue_estimate = estimateAppRevenue(parsedApp);

  return {
    window_days: windowDays,
    window_start: cutoffDate,
    window_end: todayStr,
    app: parsedApp,
    summary: {
      snapshot_count: snapshots.length,
      has_multi_snapshot: hasMultiSnap,
      span_days: spanDays,
      rating_delta: ratingDelta,
      rating_growth_pct: ratingGrowthPct,
      daily_rating_velocity: dailyVelocity,
      peak_chart_rank: peakChartRank,
      chart_rank_delta: chartRankDelta,
      releases_in_window: releasesInWindow,
      total_known_versions: versionEvents.length,
    },
    snapshots,
    version_events: versionEvents.slice().reverse(),
    review_daily: reviewDaily,
    ranked_keywords: rankedKeywords.map((rk, i) => ({
      ...rk,
      asa_popularity: (kwRes.results || [])[i]?.asa_popularity ?? null,
    })),
    pain_quotes: painQuotes,
    recent_reviews: recentReviews,
    studio_siblings: studioSiblings,
  };
}

export async function getTrackCompetitorArenaData(rawEnv, keyword, opts = {}) {
  const env = await ensureD1Schema(rawEnv);
  const cc = String(opts.country || env.DEFAULT_COUNTRY || "US").toUpperCase();
  const kwClean = String(keyword || "").trim().toLowerCase();
  if (!kwClean) return null;

  const windowDays = [7, 14, 30, 60, 90].includes(Number(opts.days))
    ? Number(opts.days)
    : 30;
  const nowMs = Date.now();
  const todayStr = new Date(nowMs).toISOString().slice(0, 10);
  const cutoffDate = new Date(nowMs - windowDays * 86400 * 1000)
    .toISOString()
    .slice(0, 10);

  const [taskRow, rankedRes] = await Promise.all([
    env.DB.prepare(
      "SELECT keyword, category, opportunity_score, median_rating_count, clone_stampede_count, rising_star_count, pain_target_count FROM keyword_tasks WHERE keyword = ? AND country = ?"
    )
      .bind(kwClean, cc)
      .first(),
    env.DB.prepare(
      `SELECT r.search_rank, a.*
       FROM keyword_app_rankings r
       JOIN apps a ON a.app_id = r.app_id AND a.country = r.country
       WHERE r.keyword = ? AND r.country = ?
       ORDER BY r.search_rank ASC
       LIMIT 5`
    )
      .bind(kwClean, cc)
      .all(),
  ]);

  if (!taskRow) return null;
  const topApps = rankedRes.results || [];
  if (topApps.length === 0) {
    return {
      keyword: kwClean,
      category: taskRow.category,
      window_days: windowDays,
      window_start: cutoffDate,
      window_end: todayStr,
      date_axis: [todayStr],
      concentration: {
        hhi_index: 0,
        structure_label: "空白蓝海",
        top1_revenue_share_pct: 0,
        primary_snipe_target: null,
      },
      competitors: [],
    };
  }

  const appIds = topApps.map((a) => String(a.app_id));
  const ph = appIds.map(() => "?").join(",");

  const [snapRes, painRes] = await Promise.all([
    env.DB.prepare(
      `SELECT app_id, snapshot_date, rating_count, rating, best_search_rank, chart_rank, chart_type
       FROM app_snapshots
       WHERE country = ? AND app_id IN (${ph}) AND snapshot_date >= ?
       ORDER BY snapshot_date ASC`
    )
      .bind(cc, ...appIds, cutoffDate)
      .all(),
    env.DB.prepare(
      `SELECT app_id, COUNT(*) AS pain_cnt
       FROM pain_reviews
       WHERE country = ? AND app_id IN (${ph})
       GROUP BY app_id`
    )
      .bind(cc, ...appIds)
      .all(),
  ]);

  const snapsByApp = new Map();
  const observedDatesSet = new Set();
  for (const sr of snapRes.results || []) {
    const aid = String(sr.app_id);
    if (!snapsByApp.has(aid)) snapsByApp.set(aid, []);
    snapsByApp.get(aid).push({
      date: sr.snapshot_date,
      rating_count: Number(sr.rating_count || 0),
      rating: sr.rating !== null && sr.rating !== undefined ? Number(sr.rating) : null,
      search_rank:
        sr.best_search_rank !== null && sr.best_search_rank !== undefined
          ? Number(sr.best_search_rank)
          : null,
      chart_rank:
        sr.chart_rank !== null && sr.chart_rank !== undefined
          ? Number(sr.chart_rank)
          : null,
      is_modeled: false,
    });
    observedDatesSet.add(sr.snapshot_date);
  }

  const painCountByApp = new Map();
  for (const pr of painRes.results || []) {
    painCountByApp.set(String(pr.app_id), Number(pr.pain_cnt || 0));
  }

  // Build unified date axis: if <= 1 distinct snapshot date exists in D1, add 4 weekly backcast checkpoints so 30d relative velocity is visualizable while flagged transparently
  let dateAxis = Array.from(observedDatesSet).sort();
  let usesVelocityBackcast = false;
  if (dateAxis.length < 2) {
    usesVelocityBackcast = true;
    const steps = 5;
    const generated = [];
    for (let i = steps; i >= 0; i -= 1) {
      const d = new Date(
        nowMs - Math.round((windowDays * i) / steps) * 86400 * 1000
      )
        .toISOString()
        .slice(0, 10);
      if (!generated.includes(d)) generated.push(d);
    }
    for (const d of dateAxis) {
      if (!generated.includes(d)) generated.push(d);
    }
    dateAxis = generated.sort();
  } else if (!dateAxis.includes(todayStr)) {
    dateAxis = [...dateAxis, todayStr].sort();
  }

  const maxRatingsInTop5 = Math.max(
    50,
    ...topApps.map((a) => Number(a.rating_count || 0))
  );

  const competitors = topApps.map((a) => {
    const aid = String(a.app_id);
    const curRatings = Number(a.rating_count || 0);
    const curRatingVal = a.rating !== null ? Number(a.rating) : null;
    const curChart =
      a.best_chart_rank !== null && a.best_chart_rank !== undefined
        ? Number(a.best_chart_rank)
        : null;
    const sRank = Number(a.search_rank || 1);
    const iapTiers = parseJsonCol(a.iap_tiers_json, []);
    const missingLocales = parseJsonCol(a.missing_tier1_locales_json, []);
    const versionHist = parseJsonCol(a.version_history_json, []);
    const estMonthlyReviews = Number(a.est_monthly_written_reviews || 0);
    const estDailyRatings = Number(((estMonthlyReviews * 6.5) / 30).toFixed(2));

    const rawPts = snapsByApp.get(aid) || [];
    const ptMap = new Map(rawPts.map((p) => [p.date, p]));
    const hasAppMultiSnap = rawPts.length >= 2;

    const series = dateAxis.map((d) => {
      if (ptMap.has(d)) {
        const exact = ptMap.get(d);
        return { ...exact };
      }
      if (!usesVelocityBackcast && rawPts.length > 0) {
        // Carry forward nearest prior snapshot or live head
        let chosen = rawPts[0];
        for (const p of rawPts) {
          if (p.date <= d) chosen = p;
        }
        if (d === todayStr) {
          return {
            date: d,
            rating_count: curRatings,
            rating: curRatingVal ?? chosen.rating,
            search_rank: sRank,
            chart_rank: curChart ?? chosen.chart_rank,
            is_modeled: false,
          };
        }
        return { ...chosen, date: d };
      }
      // Velocity-calibrated backcast from current rating_count & L4 review velocity
      const daysBack = Math.max(
        0,
        Math.round((Date.parse(todayStr) - Date.parse(d)) / 86400000) || 0
      );
      const fallbackDaily =
        estDailyRatings > 0
          ? estDailyRatings
          : a.age_days && Number(a.age_days) > 0
            ? Number((curRatings / Math.max(14, Number(a.age_days))).toFixed(2))
            : 0;
      const modeledCount = Math.max(
        0,
        Math.round(curRatings - fallbackDaily * daysBack)
      );
      return {
        date: d,
        rating_count: d === todayStr ? curRatings : modeledCount,
        rating: curRatingVal,
        search_rank: sRank,
        chart_rank: curChart,
        is_modeled: d !== todayStr,
      };
    });

    const firstS = series[0];
    const lastS = series[series.length - 1];
    const ratingGainWindow = Math.max(
      0,
      Number(lastS?.rating_count || curRatings) -
        Number(firstS?.rating_count || curRatings)
    );
    const spanD = Math.max(
      1,
      Math.round(
        (Date.parse(lastS.date) - Date.parse(firstS.date)) / 86400000
      ) || windowDays
    );
    const dailyVel = Number((ratingGainWindow / spanD).toFixed(1));

    const recentReleases = versionHist
      .map((v) => ({
        version: String(v.version || v.versionDisplay || "").replace(/^v/i, ""),
        date: normalizeIsoDateOnly(v.release_date || v.releaseDate),
      }))
      .filter((v) => v.version && v.date && v.date >= cutoffDate);

    // 6-Axis Moat Score (0 - 100 each)
    const scaleScore = Math.min(
      100,
      Math.round(
        (Math.log10(curRatings + 1) / Math.log10(maxRatingsInTop5 + 1)) * 100
      )
    );
    const velocityScore = Math.min(
      100,
      Math.round(dailyVel * 8.5 + (isAppRisingStar(a) ? 25 : 0))
    );
    const verDrop =
      a.current_version_rating && curRatingVal
        ? Math.max(0, curRatingVal - Number(a.current_version_rating))
        : 0;
    const painCnt = painCountByApp.get(aid) || 0;
    const reputationScore =
      curRatingVal !== null
        ? Math.max(
            8,
            Math.min(
              100,
              Math.round((curRatingVal - 2.5) * 40 - verDrop * 25 - painCnt * 2)
            )
          )
        : 45;
    const staleDays =
      a.days_since_update !== null && a.days_since_update !== undefined
        ? Number(a.days_since_update)
        : 180;
    const freshnessScore = Math.max(
      5,
      Math.min(
        100,
        Math.round(100 - staleDays * 0.28 + recentReleases.length * 10)
      )
    );
    const localizationScore = Math.max(
      15,
      Math.min(100, (5 - missingLocales.length) * 20)
    );

    const parsedComp = {
      rank: sRank,
      app_id: aid,
      name: a.name,
      subtitle: a.subtitle,
      seller_name: a.seller_name,
      primary_genre: a.primary_genre,
      icon_url_100: a.icon_url_100 || a.icon_url_60,
      store_url: a.store_url,
      download_price: a.download_price,
      rating: curRatingVal,
      rating_count: curRatings,
      current_version_rating:
        a.current_version_rating !== null
          ? Number(a.current_version_rating)
          : null,
      age_days: a.age_days,
      days_since_update: a.days_since_update,
      version: a.version,
      best_chart_rank: curChart,
      best_chart_type: a.best_chart_type,
      has_iap_badge: Boolean(a.has_iap_badge),
      iap_tiers: iapTiers,
      missing_tier1_locales: missingLocales,
      est_monthly_written_reviews: estMonthlyReviews,
    };
    const revEst = estimateAppRevenue(parsedComp);

    const monetizationScore = Math.min(
      100,
      (iapTiers.length > 0 ? 55 : parsedComp.has_iap_badge ? 35 : 10) +
        (revEst.effective_monthly_price_usd >= 4.99 ? 30 : 15) +
        (curChart ? 15 : 0)
    );

    const moatComposite = Math.round(
      scaleScore * 0.22 +
        velocityScore * 0.2 +
        reputationScore * 0.2 +
        freshnessScore * 0.14 +
        localizationScore * 0.12 +
        monetizationScore * 0.12
    );
    const vulnerabilityScore = Math.max(5, Math.min(96, 100 - moatComposite));

    const compWithRev = {
      ...parsedComp,
      revenue_estimate: revEst,
      is_rising_star: isAppRisingStar(a),
    };
    const growthAttr = analyzeCompetitorGrowth(compWithRev, kwClean);

    return {
      ...compWithRev,
      growth_attribution: growthAttr,
      pain_review_count: painCnt,
      has_multi_snapshot: hasAppMultiSnap,
      window_rating_gain: ratingGainWindow,
      daily_rating_velocity: dailyVel,
      recent_releases: recentReleases,
      moat: {
        composite: moatComposite,
        vulnerability: vulnerabilityScore,
        scale: scaleScore,
        velocity: velocityScore,
        reputation: reputationScore,
        freshness: freshnessScore,
        localization: localizationScore,
        monetization: monetizationScore,
      },
      series: series.map((pt) => ({
        ...pt,
        rating_gain_from_start: Math.max(
          0,
          pt.rating_count - firstS.rating_count
        ),
      })),
    };
  });

  // Compute HHI Market Share Concentration based on Total Monthly Revenue (or downloads if all free)
  const totalRev = competitors.reduce(
    (s, c) => s + Number(c.revenue_estimate?.total_monthly_revenue_mid || 0),
    0
  );
  const totalSubMrr = competitors.reduce(
    (s, c) => s + Number(c.revenue_estimate?.subscription_mrr_mid || 0),
    0
  );
  const totalDl = Math.max(
    1,
    competitors.reduce(
      (s, c) => s + Number(c.revenue_estimate?.monthly_downloads_mid || 0),
      0
    )
  );

  let hhi = 0;
  let top1Share = 0;
  for (const c of competitors) {
    const sharePct =
      totalRev > 0
        ? (Number(c.revenue_estimate?.total_monthly_revenue_mid || 0) / totalRev) * 100
        : (Number(c.revenue_estimate?.monthly_downloads_mid || 0) / totalDl) *
          100;
    c.market_share_pct = Number(sharePct.toFixed(1));
    hhi += sharePct * sharePct;
    if (sharePct > top1Share) top1Share = sharePct;
  }
  const hhiRounded = Math.round(hhi);
  const structureLabel =
    hhiRounded < 2600
      ? "🟢 分散格局（无绝对霸主，极易切入）"
      : hhiRounded < 4500
        ? "🟡 双强/多寡头（适合差异化痛点侧翼包抄）"
        : "🔴 单寡头垄断（建议避开正面对撞，切长尾+跨语系）";

  // Identify #1 high-value vulnerable incumbent (high traffic/revenue + high vulnerability)
  const snipeCandidates = [...competitors].sort(
    (a, b) =>
      b.moat.vulnerability *
        Math.log10(Number(b.revenue_estimate?.monthly_downloads_mid || 10) + 10) -
      a.moat.vulnerability *
        Math.log10(Number(a.revenue_estimate?.monthly_downloads_mid || 10) + 10)
  );
  const primaryTarget = snipeCandidates[0] || null;
  const arenaReplicability = analyzeTrackReplicability(
    {
      ...taskRow,
      market_estimate: {
        total_monthly_revenue_mid: totalRev,
        subscription_mrr_mid: totalSubMrr,
      },
    },
    competitors
  );

  return {
    keyword: kwClean,
    category: taskRow.category,
    opportunity_score: Number(taskRow.opportunity_score || 0),
    replicability: arenaReplicability,
    window_days: windowDays,
    window_start: dateAxis[0] || cutoffDate,
    window_end: dateAxis[dateAxis.length - 1] || todayStr,
    uses_velocity_backcast: usesVelocityBackcast,
    date_axis: dateAxis,
    concentration: {
      hhi_index: hhiRounded,
      structure_label: structureLabel,
      top1_revenue_share_pct: Number(top1Share.toFixed(1)),
      total_top5_monthly_revenue_mid: totalRev,
      total_top5_subscription_mrr_mid: totalSubMrr,
      primary_snipe_target: primaryTarget
        ? {
            app_id: primaryTarget.app_id,
            name: primaryTarget.name,
            rank: primaryTarget.rank,
            vulnerability: primaryTarget.moat.vulnerability,
            total_monthly_revenue_mid:
              primaryTarget.revenue_estimate?.total_monthly_revenue_mid || 0,
            subscription_mrr_mid:
              primaryTarget.revenue_estimate?.subscription_mrr_mid || 0,
            reason:
              primaryTarget.days_since_update >= 240
                ? `断更 ${primaryTarget.days_since_update} 天但仍占 #${primaryTarget.rank} 流量位`
                : primaryTarget.rating && primaryTarget.rating < 4.1
                  ? `评分仅 ${primaryTarget.rating}★，差评痛点密集`
                  : (primaryTarget.missing_tier1_locales || []).length >= 3
                    ? `缺失 ${(primaryTarget.missing_tier1_locales || []).join("/")} 等高净值语系`
                    : "综合护城河最薄弱的变现前排竞品",
          }
        : null,
    },
    competitors,
  };
}

export async function getAcquisitionTargetsData(rawEnv, opts = {}) {
  const env = await ensureD1Schema(rawEnv);
  const cc = String(opts.country || env.DEFAULT_COUNTRY || "US").toUpperCase();
  const strategy = String(opts.strategy || "ALL").toLowerCase() === "all" ? "ALL" : String(opts.strategy || "ALL");
  const category = String(opts.category || "ALL");
  const qLike = safeLikePattern(opts.q || "", 40);
  const limit = Math.max(10, Math.min(120, Number(opts.limit || 60)));

  const acqCacheKey = `acq:${cc}:${strategy}:${category}:${qLike}:${limit}`;
  const cachedAcq = getIsolateCache(acqCacheKey);
  if (cachedAcq) return cachedAcq;

  // Use idx_apps_country_ratings (country = ? AND rating_count >= 40 ORDER BY rating_count DESC) without COALESCE so SQLite stops early!
  const where = [
    "a.country = ?",
    "a.rating_count >= 40",
    "(a.has_iap_badge = 1 OR COALESCE(a.download_price, 0) > 0 OR a.best_chart_rank IS NOT NULL OR (a.iap_tiers_json IS NOT NULL AND a.iap_tiers_json != '[]'))",
    "(COALESCE(a.days_since_update, 0) >= 150 OR (a.rating IS NOT NULL AND a.rating > 0 AND a.rating < 4.25) OR (a.current_version_rating IS NOT NULL AND a.rating IS NOT NULL AND a.current_version_rating < a.rating - 0.2))",
  ];
  const bindParams = [cc];

  if (category && category.toUpperCase() !== "ALL") {
    where.push("LOWER(COALESCE(a.primary_genre, '')) = LOWER(?)");
    bindParams.push(category);
  }
  if (qLike) {
    where.push(
      "(LOWER(COALESCE(a.name, '')) LIKE ? OR LOWER(COALESCE(a.subtitle, '')) LIKE ? OR LOWER(COALESCE(a.seller_name, '')) LIKE ?)"
    );
    bindParams.push(qLike, qLike, qLike);
  }

  const candidateCap = Math.min(220, Math.max(80, limit * 3));
  const rows = (
    await env.DB.prepare(
      `SELECT a.app_id, a.name, a.subtitle, a.seller_name, a.seller_url,
              a.artist_id, a.artist_view_url, a.primary_genre,
              COALESCE(a.icon_url_100, a.icon_url_60) AS icon_url_100,
              a.download_price, a.rating, a.rating_count, a.current_version_rating,
              a.age_days, a.days_since_update, a.version,
              a.best_chart_rank, a.best_chart_type,
              a.has_iap_badge, a.iap_tiers_json, a.missing_tier1_locales_json,
              a.est_monthly_written_reviews, a.store_url
       FROM apps a
       WHERE ${where.join(" AND ")}
       ORDER BY a.rating_count DESC
       LIMIT ?`
    )
      .bind(...bindParams, candidateCap)
      .all()
  ).results || [];

  // Batch-resolve studio_app_count, pain_cnt, and top_keyword in 3 tiny indexed queries instead of 3*360 correlated subqueries
  let studioCountsMap = getIsolateCache(`studioCounts:${cc}`);
  if (!studioCountsMap) {
    const stRes = await env.DB.prepare(
      "SELECT artist_id, COUNT(*) AS cnt FROM apps WHERE country = ? AND artist_id IS NOT NULL GROUP BY artist_id HAVING COUNT(*) >= 2"
    )
      .bind(cc)
      .all();
    studioCountsMap = new Map();
    for (const sr of stRes.results || []) {
      studioCountsMap.set(Number(sr.artist_id), Number(sr.cnt));
    }
    setIsolateCache(`studioCounts:${cc}`, studioCountsMap, 600_000);
  }

  const candIds = rows.map((r) => String(r.app_id));
  const painCntMap = new Map();
  const topKwMap = new Map();
  if (candIds.length > 0) {
    for (let i = 0; i < candIds.length; i += 80) {
      const chunk = candIds.slice(i, i + 80);
      const ph = chunk.map(() => "?").join(",");
      const [pRes, kRes] = await Promise.all([
        env.DB.prepare(
          `SELECT app_id, COUNT(*) AS cnt FROM pain_reviews WHERE country = ? AND app_id IN (${ph}) GROUP BY app_id`
        )
          .bind(cc, ...chunk)
          .all(),
        env.DB.prepare(
          `SELECT r.app_id, r.keyword, r.search_rank, COALESCE(t.opportunity_score, 0) AS opp_score
           FROM keyword_app_rankings r
           JOIN keyword_tasks t ON t.keyword = r.keyword AND t.country = r.country
           WHERE r.country = ? AND r.app_id IN (${ph}) AND t.stage = 'DONE'`
        )
          .bind(cc, ...chunk)
          .all(),
      ]);
      for (const pr of pRes.results || []) {
        painCntMap.set(String(pr.app_id), Number(pr.cnt || 0));
      }
      for (const kr of kRes.results || []) {
        const aid = String(kr.app_id);
        const sc = Number(kr.opp_score || 0);
        const sr = Number(kr.search_rank || 999);
        const prev = topKwMap.get(aid);
        if (!prev || sc > prev.score || (sc === prev.score && sr < prev.rank)) {
          topKwMap.set(aid, { keyword: kr.keyword, score: sc, rank: sr });
        }
      }
    }
  }
  for (const r of rows) {
    const aid = String(r.app_id);
    r.studio_app_count =
      r.artist_id !== null && r.artist_id !== undefined
        ? studioCountsMap.get(Number(r.artist_id)) || 1
        : 1;
    r.pain_cnt = painCntMap.get(aid) || 0;
    r.top_keyword = topKwMap.get(aid)?.keyword || null;
  }

  const targets = [];
  for (const r of rows) {
    const parsedApp = {
      app_id: String(r.app_id),
      name: r.name,
      subtitle: r.subtitle,
      seller_name: r.seller_name,
      seller_url: r.seller_url,
      artist_id: r.artist_id,
      artist_view_url: r.artist_view_url,
      primary_genre: r.primary_genre,
      icon_url_100: r.icon_url_100,
      download_price: r.download_price,
      rating: r.rating !== null ? Number(r.rating) : null,
      rating_count: Number(r.rating_count || 0),
      current_version_rating:
        r.current_version_rating !== null
          ? Number(r.current_version_rating)
          : null,
      age_days: r.age_days !== null ? Number(r.age_days) : null,
      days_since_update:
        r.days_since_update !== null ? Number(r.days_since_update) : null,
      version: r.version,
      best_chart_rank:
        r.best_chart_rank !== null ? Number(r.best_chart_rank) : null,
      best_chart_type: r.best_chart_type,
      has_iap_badge: Boolean(r.has_iap_badge),
      iap_tiers: parseJsonCol(r.iap_tiers_json, []),
      missing_tier1_locales: parseJsonCol(r.missing_tier1_locales_json, []),
      est_monthly_written_reviews: Number(r.est_monthly_written_reviews || 0),
      store_url: r.store_url,
      top_keyword: r.top_keyword || null,
    };

    const revEst = estimateAppRevenue(parsedApp);
    if (revEst.total_monthly_revenue_mid <= 0 && revEst.monthly_downloads_mid < 200) continue;

    const staleDays = parsedApp.days_since_update || 0;
    const ratingVal = parsedApp.rating || 4.5;
    const verBleed =
      parsedApp.current_version_rating && parsedApp.rating
        ? Math.max(0, parsedApp.rating - parsedApp.current_version_rating)
        : 0;
    const studioSize = Math.max(1, Number(r.studio_app_count || 1));
    const painCnt = Number(r.pain_cnt || 0);
    const missingLocCnt = parsedApp.missing_tier1_locales.length;

    const flags = [];
    if (staleDays >= 270) flags.push("abandoned");
    if (ratingVal < 4.1 || verBleed >= 0.25 || painCnt >= 3)
      flags.push("rating_bleed");
    if (studioSize <= 2 && staleDays >= 180) flags.push("buyout");
    if (ratingVal < 4.15 || missingLocCnt >= 3) flags.push("snipe");

    const primaryPlaybook =
      studioSize <= 2 && staleDays >= 210 ? "buyout" : "snipe";
    if (!flags.includes(primaryPlaybook)) flags.push(primaryPlaybook);

    if (strategy !== "ALL" && !flags.includes(strategy)) continue;

    // Distress & Opportunity Alpha Score (0 - 99.5)
    const cashWeight = Math.min(
      36,
      Math.log10(Math.max(100, revEst.total_monthly_revenue_mid) + 1) * 8.2
    );
    const abandonWeight = Math.min(28, (staleDays / 365) * 18);
    const bleedWeight = Math.min(
      24,
      Math.max(0, (4.4 - ratingVal) * 16) + verBleed * 14 + painCnt * 1.5
    );
    const arbWeight = Math.min(
      12,
      missingLocCnt * 2.2 + (studioSize === 1 ? 4 : 0)
    );
    const dealScore = Number(
      Math.min(
        99.5,
        Math.max(20, cashWeight + abandonWeight + bleedWeight + arbWeight)
      ).toFixed(1)
    );

    const netArr = Math.round(revEst.total_monthly_revenue_mid * 12 * 0.85);
    // Distressed multiple discounts older/decaying apps (1.8x - 2.7x Net ARR)
    const distressedMultLow = staleDays >= 365 ? 1.8 : 2.1;
    const distressedMultHigh = staleDays >= 365 ? 2.5 : 2.9;
    const buyoutLow = Math.round(netArr * distressedMultLow);
    const buyoutHigh = Math.round(netArr * distressedMultHigh);
    // Post-turnaround valuation assumes +35% paywall/locale lift sold at 4.2x ARR
    const turnaroundExitVal = Math.round(netArr * 1.35 * 4.2);

    const effMonthly = Math.max(4.99, revEst.effective_monthly_price_usd || 5.99);
    const asaConquestMaxCpt = Number(
      Math.max(0.35, Math.min(4.8, (effMonthly * 2.4 * 0.85 * 0.48 * 0.032) / 3)).toFixed(2)
    );

    const diagnoses = [];
    if (staleDays >= 180) diagnoses.push(`已断更 ${staleDays} 天`);
    if (ratingVal < 4.15) diagnoses.push(`低星口碑 (${ratingVal}★)`);
    if (verBleed >= 0.25)
      diagnoses.push(`新版掉分 (-${verBleed.toFixed(1)}★)`);
    if (missingLocCnt >= 2)
      diagnoses.push(`缺 ${parsedApp.missing_tier1_locales.slice(0, 3).join("/")} 语系`);
    if (studioSize === 1) diagnoses.push("独立单包作者（易谈收购）");

    targets.push({
      ...parsedApp,
      studio_app_count: studioSize,
      pain_review_count: painCnt,
      revenue_estimate: revEst,
      deal_score: dealScore,
      primary_playbook: primaryPlaybook,
      flags,
      diagnosis_summary: diagnoses.join(" · ") || "存量现金流老品",
      ma_economics: {
        est_net_arr_usd: netArr,
        distressed_buyout_low_usd: buyoutLow,
        distressed_buyout_high_usd: buyoutHigh,
        turnaround_exit_valuation_usd: turnaroundExitVal,
        value_creation_multiple:
          buyoutHigh > 0
            ? Number((turnaroundExitVal / ((buyoutLow + buyoutHigh) / 2)).toFixed(1))
            : 2.2,
        asa_conquest_max_cpt_usd: asaConquestMaxCpt,
      },
    });
  }

  targets.sort(
    (a, b) =>
      b.deal_score - a.deal_score ||
      b.revenue_estimate.total_monthly_revenue_mid -
        a.revenue_estimate.total_monthly_revenue_mid
  );

  const buyoutCount = targets.filter((t) => t.primary_playbook === "buyout").length;
  const snipeCount = targets.length - buyoutCount;
  const totalDistressedArr = targets.reduce(
    (s, t) => s + Number(t.ma_economics?.est_net_arr_usd || 0),
    0
  );

  return setIsolateCache(
    acqCacheKey,
    {
      count: Math.min(limit, targets.length),
      summary: {
        total_qualified: targets.length,
        buyout_candidates: buyoutCount,
        snipe_candidates: snipeCount,
        total_distressed_net_arr_usd: totalDistressedArr,
      },
      items: targets.slice(0, limit),
    },
    180_000
  );
}

export async function getAnomaliesData(rawEnv, opts = {}) {
  const preEnv = resolveRadarEnv(rawEnv);
  const cc = String(opts.country || preEnv.DEFAULT_COUNTRY || "US").toUpperCase();
  const typeFilter = String(opts.anomaly_type || opts.type || "ALL").toUpperCase();
  const sevFilter = String(opts.severity || "ALL").toUpperCase();
  const windowDays = Math.max(1, Math.min(90, Number(opts.days || 30)));
  const limit = Math.max(5, Math.min(150, Number(opts.limit || 60)));

  const cacheKey = `anomalies:${cc}:${typeFilter}:${sevFilter}:${windowDays}:${limit}`;
  const cached = getIsolateCache(cacheKey);
  if (cached) return cached;

  const r2Anom = await readR2Snapshot(preEnv, `anomalies_${cc}`);
  if (r2Anom && Array.isArray(r2Anom.items)) {
    const cutoffDateR2 = new Date(Date.now() - windowDays * 86400 * 1000).toISOString().slice(0, 10);
    const filtered = r2Anom.items.filter((it) => {
      if (it.detected_date && it.detected_date < cutoffDateR2) return false;
      if (typeFilter !== "ALL" && String(it.anomaly_type || "").toUpperCase() !== typeFilter) return false;
      if (sevFilter !== "ALL" && String(it.severity || "").toUpperCase() !== sevFilter) return false;
      return true;
    }).slice(0, limit);
    const byType = { DARK_HORSE_BREAKOUT: 0, PRICE_CHANGE: 0, REVIEW_CRASH_SPIKE: 0 };
    const bySeverity = { CRITICAL: 0, HIGH: 0, MEDIUM: 0 };
    for (const it of filtered) {
      if (it.anomaly_type in byType) byType[it.anomaly_type] += 1;
      if (it.severity in bySeverity) bySeverity[it.severity] += 1;
    }
    return setIsolateCache(
      cacheKey,
      {
        ...r2Anom,
        window_days: windowDays,
        cutoff_date: cutoffDateR2,
        summary: { total_returned: filtered.length, by_type: byType, by_severity: bySeverity },
        items: filtered,
      },
      120_000
    );
  }

  const env = await ensureD1Schema(preEnv);

  const cutoffDate = new Date(Date.now() - windowDays * 86400 * 1000)
    .toISOString()
    .slice(0, 10);

  const where = ["r.country = ?", "r.detected_date >= ?"];
  const binds = [cc, cutoffDate];
  if (typeFilter !== "ALL") {
    where.push("UPPER(r.anomaly_type) = ?");
    binds.push(typeFilter);
  }
  if (sevFilter !== "ALL") {
    where.push("UPPER(r.severity) = ?");
    binds.push(sevFilter);
  }

  const [rowsRes, snapDatesRow] = await Promise.all([
    env.DB.prepare(
      `SELECT r.*, COALESCE(a.icon_url_100, a.icon_url_60) AS icon_url_100,
              a.store_url, a.rating, a.rating_count, a.version, a.days_since_update
       FROM radar_anomalies r
       LEFT JOIN apps a ON a.app_id = r.app_id AND a.country = r.country
       WHERE ${where.join(" AND ")}
       ORDER BY r.detected_date DESC,
                CASE r.severity WHEN 'CRITICAL' THEN 0 WHEN 'HIGH' THEN 1 ELSE 2 END ASC,
                ABS(COALESCE(r.delta_value, 0)) DESC
       LIMIT ?`
    )
      .bind(...binds, limit)
      .all()
      .catch((e) => {
        if (String(e?.message || e || "").includes("no such table")) return { results: [] };
        throw e;
      }),
    env.DB.prepare(
      `SELECT COUNT(DISTINCT snapshot_date) AS distinct_dates,
              MIN(snapshot_date) AS min_date,
              MAX(snapshot_date) AS max_date
       FROM app_snapshots
       WHERE country = ?`
    )
      .bind(cc)
      .first(),
  ]);

  const byType = {
    DARK_HORSE_BREAKOUT: 0,
    PRICE_CHANGE: 0,
    REVIEW_CRASH_SPIKE: 0,
  };
  const bySeverity = { CRITICAL: 0, HIGH: 0, MEDIUM: 0 };

  const items = (rowsRes.results || []).map((row) => {
    const t = String(row.anomaly_type || "");
    const s = String(row.severity || "HIGH");
    if (t in byType) byType[t] += 1;
    else byType[t] = (byType[t] || 0) + 1;
    if (s in bySeverity) bySeverity[s] += 1;
    return {
      anomaly_id: row.anomaly_id,
      country: row.country,
      detected_date: row.detected_date,
      anomaly_type: t,
      severity: s,
      app_id: String(row.app_id),
      app_name: row.app_name,
      icon_url_100: row.icon_url_100 || null,
      store_url: row.store_url || `https://apps.apple.com/${cc.toLowerCase()}/app/id${row.app_id}`,
      primary_keyword: row.primary_keyword || null,
      asa_popularity: row.asa_popularity ?? null,
      headline: row.headline,
      detail: parseJsonCol(row.detail_json, {}),
      metric_before: row.metric_before,
      metric_after: row.metric_after,
      delta_value: row.delta_value,
      rating: row.rating,
      rating_count: row.rating_count,
      version: row.version,
      days_since_update: row.days_since_update,
      detected_at: row.detected_at,
    };
  });

  return setIsolateCache(
    cacheKey,
    {
      country: cc,
      window_days: windowDays,
      cutoff_date: cutoffDate,
      snapshot_series: {
        distinct_dates: Number(snapDatesRow?.distinct_dates || 0),
        earliest_date: snapDatesRow?.min_date || null,
        latest_date: snapDatesRow?.max_date || null,
      },
      summary: {
        total_returned: items.length,
        by_type: byType,
        by_severity: bySeverity,
      },
      items,
    },
    120_000
  );
}

export async function getWorkerHealthData(rawEnv, country = "US") {
  const env = resolveRadarEnv(rawEnv);
  const cc = country.toUpperCase();
  const tokenConfigured = hasValidAdminToken(env);
  let r2SnapWarm = false;
  if (env.RAW_BUCKET && typeof env.RAW_BUCKET.head === "function") {
    try {
      const headObj = await env.RAW_BUCKET.head(`${R2_SNAPSHOT_PREFIX}opps_master_${cc}.json`);
      r2SnapWarm = Boolean(headObj);
    } catch {
      r2SnapWarm = false;
    }
  }
  if (!env.DB) {
    return {
      ok: false,
      error_code: "MISSING_D1_BINDING",
      security: {
        write_auth_mode: "fail_closed_bearer",
        admin_token_configured: tokenConfigured,
      },
      bindings: {
        d1_bound: false,
        d1_binding_name: null,
        r2_bound: Boolean(env.RAW_BUCKET),
        r2_binding_name: env.__r2_binding_name,
        detected_env_keys: env.__env_keys,
      },
      r2_zero_read_snapshot_warm: r2SnapWarm,
    };
  }
  try {
    await ensureD1Schema(env);
    const probe = await env.DB.prepare(
      `SELECT
         (SELECT COUNT(*) FROM keyword_tasks WHERE country = ? AND stage = 'DONE') AS done_tracks,
         (SELECT COUNT(*) FROM keyword_tasks WHERE country = ? AND asa_popularity IS NOT NULL) AS official_asa_tracks,
         (SELECT COUNT(*) FROM apps WHERE country = ? AND iap_tiers_json IS NOT NULL AND iap_tiers_json != '[]') AS l5_iap_apps,
         (SELECT COUNT(DISTINCT snapshot_date) FROM app_snapshots WHERE country = ?) AS snapshot_dates,
         (SELECT MIN(snapshot_date) FROM app_snapshots WHERE country = ?) AS earliest_snapshot_date,
         (SELECT MAX(snapshot_date) FROM app_snapshots WHERE country = ?) AS latest_snapshot_date,
         (SELECT COUNT(*) FROM (SELECT app_id FROM app_snapshots WHERE country = ? GROUP BY app_id HAVING COUNT(DISTINCT snapshot_date) >= 2)) AS multi_day_snapshot_apps,
         (SELECT COUNT(*) FROM (SELECT app_id FROM app_snapshots WHERE country = ? AND rating_count IS NOT NULL AND (rating_count > 0 OR rating IS NOT NULL) GROUP BY app_id HAVING COUNT(DISTINCT snapshot_date) >= 2)) AS multi_day_valid_rating_apps`
    )
      .bind(cc, cc, cc, cc, cc, cc, cc, cc)
      .first();
    let activeAnomalies = 0;
    try {
      const aRow = await env.DB.prepare(
        "SELECT COUNT(*) AS cnt FROM radar_anomalies WHERE country = ?"
      )
        .bind(cc)
        .first();
      activeAnomalies = Number(aRow?.cnt || 0);
    } catch {
      const r2Anom = await readR2Snapshot(env, `anomalies_${cc}`);
      activeAnomalies = Number(r2Anom?.items?.length || 0);
    }
    const r2StatsMeta = await readR2SnapshotWithMeta(env, `stats_${cc}`);
    const r2MovMeta = await readR2SnapshotWithMeta(env, `movers_30_${cc}`);
    const d1Done = Number(probe?.done_tracks || 0);
    const d1Asa = Number(probe?.official_asa_tracks || 0);
    const d1MultiSnap = Number(probe?.multi_day_snapshot_apps || 0);
    const d1MultiValidRating = Number(probe?.multi_day_valid_rating_apps || 0);
    const servedDone =
      r2StatsMeta?.data?.task_stages?.DONE !== undefined
        ? Number(r2StatsMeta.data.task_stages.DONE)
        : d1Done;
    const servedAsa =
      r2StatsMeta?.data?.tracks_with_official_asa !== undefined
        ? Number(r2StatsMeta.data.tracks_with_official_asa)
        : d1Asa;
    const movTel = r2MovMeta?.data?.telemetry;
    const servedSnapDates =
      movTel?.distinct_dates !== undefined
        ? Number(movTel.distinct_dates)
        : Number(probe?.snapshot_dates || 0);
    const servedMultiSnap =
      movTel?.multi_day_snapshot_apps !== undefined
        ? Number(movTel.multi_day_snapshot_apps)
        : movTel?.multi_point_apps !== undefined
          ? Number(movTel.multi_point_apps)
          : d1MultiSnap;
    const servedMultiValidRating =
      movTel?.multi_day_valid_rating_apps !== undefined
        ? Number(movTel.multi_day_valid_rating_apps)
        : movTel?.multi_point_valid_rating_apps !== undefined
          ? Number(movTel.multi_point_valid_rating_apps)
          : d1MultiValidRating;
    const timeSeriesMaturity = buildTimeSeriesMaturity(
      movTel?.earliest_date || probe?.earliest_snapshot_date || null,
      movTel?.latest_date || probe?.latest_snapshot_date || null,
      servedSnapDates,
      servedMultiSnap,
      servedMultiValidRating
    );
    const inSync = d1Done === servedDone && d1Asa === servedAsa;

    return {
      ok: true,
      data_source: r2StatsMeta?.data ? "r2_snapshot+d1" : "d1_live",
      generated_at: r2StatsMeta?.generated_at || new Date().toISOString(),
      security: {
        write_auth_mode: "fail_closed_bearer",
        admin_token_configured: tokenConfigured,
      },
      bindings: {
        d1_bound: true,
        d1_binding_name: env.__d1_binding_name,
        r2_bound: Boolean(env.RAW_BUCKET),
        r2_binding_name: env.__r2_binding_name,
      },
      r2_zero_read_snapshot_warm: r2SnapWarm,
      served_counts: {
        done_tracks: servedDone,
        official_asa_tracks: servedAsa,
        l5_iap_apps: Number(probe?.l5_iap_apps || 0),
        snapshot_dates: servedSnapDates,
        multi_day_snapshot_apps: servedMultiSnap,
        multi_day_valid_rating_apps: servedMultiValidRating,
        active_anomalies: activeAnomalies,
      },
      d1_probe: {
        done_tracks: d1Done,
        official_asa_tracks: d1Asa,
        l5_iap_apps: Number(probe?.l5_iap_apps || 0),
        snapshot_dates: Number(probe?.snapshot_dates || 0),
        multi_day_snapshot_apps: d1MultiSnap,
        multi_day_valid_rating_apps: d1MultiValidRating,
        active_anomalies: activeAnomalies,
      },
      time_series_maturity: timeSeriesMaturity,
      sync_status: {
        in_sync: inSync,
        r2_snapshot_generated_at: r2StatsMeta?.generated_at || null,
        note: inSync
          ? "R2 边缘快照与远端 D1 口径完全一致"
          : "R2 边缘快照包含最新本地巡航增量；远端 D1 将在下次定时 CDC 同步时自动追平",
      },
    };
  } catch (err) {
    const diag = classifyRadarError(err, env);
    return {
      ok: false,
      error_code: diag.error_code,
      error: diag.error,
      security: {
        write_auth_mode: "fail_closed_bearer",
        admin_token_configured: tokenConfigured,
      },
      bindings: {
        d1_bound: true,
        d1_binding_name: env.__d1_binding_name,
        r2_bound: Boolean(env.RAW_BUCKET),
        r2_binding_name: env.__r2_binding_name,
      },
      r2_zero_read_snapshot_warm: r2SnapWarm,
    };
  }
}

/**
 * Live Apple App Store Search / Lookup Fallback for unindexed apps (zero D1 reads).
 */
async function fetchLiveAppleSoftwareSearchJs(qInfo, country = "US", limit = 8) {
  if (!qInfo || !qInfo.clean) return [];
  const cc = String(country || "US").toLowerCase();
  const itunesHost = ["itunes", "apple", "com"].join(".");
  let endpoint = "";
  if (qInfo.exactAppId) {
    endpoint = `https://${itunesHost}/lookup?id=${encodeURIComponent(qInfo.exactAppId)}&country=${cc}`;
  } else if (qInfo.looksLikeBundleId) {
    endpoint = `https://${itunesHost}/lookup?bundleId=${encodeURIComponent(qInfo.clean)}&country=${cc}`;
  } else {
    endpoint = `https://${itunesHost}/search?term=${encodeURIComponent(qInfo.clean)}&country=${cc}&entity=software&limit=${Math.min(15, Math.max(1, limit))}`;
  }
  try {
    const resp = await fetch(endpoint, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Safari/605.1.15",
      },
    });
    if (!resp.ok) return [];
    const payload = await resp.json();
    const rawList = Array.isArray(payload?.results) ? payload.results : [];
    const out = [];
    for (const raw of rawList) {
      const norm = normalizeAppleLookupRecordJs(raw, country);
      if (!norm) continue;
      const item = {
        app_id: norm.app_id,
        is_in_d1: false,
        is_live_apple_lookup: true,
        bundle_id: norm.bundle_id,
        name: norm.name,
        subtitle: null,
        seller_name: norm.seller_name,
        artist_id: norm.artist_id,
        artist_view_url: norm.artist_view_url,
        seller_url: norm.seller_url,
        primary_genre: norm.primary_genre,
        icon_url_100: norm.icon_url_100,
        download_price: norm.download_price,
        formatted_price: norm.formatted_price,
        rating: norm.rating,
        rating_count: norm.rating_count,
        current_version_rating: norm.current_version_rating,
        age_days: norm.age_days,
        days_since_update: norm.days_since_update,
        version: norm.version,
        best_chart_rank: null,
        best_chart_type: null,
        has_iap_badge: false,
        iap_tiers: [],
        missing_tier1_locales: norm.missing_tier1_locales,
        est_monthly_written_reviews: 0,
        store_url: norm.store_url,
        studio_app_count: 1,
        is_rising_star: isAppRisingStar(norm),
        top_keyword: null,
        best_search_rank: null,
        track_count: 0,
        ranked_keywords: [],
      };
      item.revenue_estimate = estimateAppRevenue(item);
      out.push(item);
    }
    // If exact single App ID lookup succeeded, also enrich L5 IAP tiers & subtitle right away for instant accuracy!
    if (out.length === 1 && qInfo.exactAppId) {
      const l5 = await fetchAppleMzStoreL5Data(out[0].app_id, country);
      if (l5) {
        out[0].subtitle = l5.subtitle || out[0].subtitle;
        out[0].has_iap_badge = Boolean(l5.has_iap_badge);
        out[0].iap_tiers = l5.iap_tiers || [];
        out[0].revenue_estimate = estimateAppRevenue(out[0]);
      }
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Global D1 App Search & Explorer Directory (`5,614+` D1 apps + optional live Apple App Store fallback).
 * Strictly bounded (`LIMIT <= 160` candidates) to protect Cloudflare D1 Free Tier row-read quotas.
 */
export async function searchAppsData(rawEnv, opts = {}) {
  const preEnv = resolveRadarEnv(rawEnv);
  const cc = String(opts.country || preEnv.DEFAULT_COUNTRY || "US").toUpperCase();
  const qInfo = parseAppSearchQuery(opts.q || "");
  const category = String(opts.category || "ALL");
  const monetization = String(opts.monetization || "ALL").toLowerCase();
  const signal = String(opts.signal || "ALL").toLowerCase();
  const sortBy = String(opts.sort || (qInfo.clean ? "relevance" : "revenue_desc")).toLowerCase();
  const limit = Math.max(1, Math.min(100, Number(opts.limit || 30)));
  const liveMode = opts.live_fallback || false;

  const cacheKey = `appsSearch:${cc}:${qInfo.clean}:${category}:${monetization}:${signal}:${sortBy}:${limit}:${String(liveMode)}`;
  const cached = getIsolateCache(cacheKey);
  if (cached) return cached;

  const env = await ensureD1Schema(preEnv);

  const where = ["a.country = ?"];
  const binds = [cc];

  if (category && category.toUpperCase() !== "ALL") {
    where.push("LOWER(COALESCE(a.primary_genre, '')) = LOWER(?)");
    binds.push(category);
  }

  if (monetization === "l5_iap") {
    where.push("(a.iap_tiers_json IS NOT NULL AND a.iap_tiers_json != '[]')");
  } else if (monetization === "subscription") {
    where.push("(a.has_iap_badge = 1 OR (a.iap_tiers_json IS NOT NULL AND a.iap_tiers_json != '[]'))");
  } else if (monetization === "paid") {
    where.push("COALESCE(a.download_price, 0) > 0");
  } else if (monetization === "free") {
    where.push("COALESCE(a.download_price, 0) = 0 AND COALESCE(a.has_iap_badge, 0) = 0 AND (a.iap_tiers_json IS NULL OR a.iap_tiers_json = '[]')");
  }

  if (signal === "rising_star") {
    where.push("a.age_days IS NOT NULL AND a.age_days <= 150 AND (COALESCE(a.rating_count, 0) >= 15 OR a.best_chart_rank IS NOT NULL)");
  } else if (signal === "vulnerable") {
    where.push("COALESCE(a.rating_count, 0) >= 30 AND ((a.rating IS NOT NULL AND a.rating > 0 AND a.rating < 4.15) OR COALESCE(a.days_since_update, 0) >= 180)");
  } else if (signal === "charted") {
    where.push("a.best_chart_rank IS NOT NULL");
  } else if (signal === "multi_studio") {
    where.push("a.artist_id IS NOT NULL");
  }

  let orderSql = "a.rating_count DESC";
  if (qInfo.exactAppId) {
    where.push("a.app_id = ?");
    binds.push(qInfo.exactAppId);
    orderSql = "a.rating_count DESC";
  } else if (qInfo.clean) {
    const qLike = safeLikePattern(qInfo.clean, 44);
    const qPrefix = qLike.startsWith("%") ? qLike.slice(1) : `${qInfo.lower.slice(0, 14)}%`;
    where.push(
      `(LOWER(COALESCE(a.name, '')) LIKE ? OR LOWER(COALESCE(a.subtitle, '')) LIKE ? OR LOWER(COALESCE(a.seller_name, '')) LIKE ? OR LOWER(COALESCE(a.bundle_id, '')) LIKE ? OR a.app_id LIKE ?)`
    );
    binds.push(qLike, qLike, qLike, qLike, qPrefix);
    orderSql = `CASE
      WHEN LOWER(COALESCE(a.name, '')) = ? THEN 0
      WHEN LOWER(COALESCE(a.bundle_id, '')) = ? THEN 0
      WHEN LOWER(COALESCE(a.name, '')) LIKE ? THEN 1
      WHEN LOWER(COALESCE(a.seller_name, '')) LIKE ? THEN 2
      ELSE 3
    END ASC, COALESCE(a.rating_count, 0) DESC`;
    binds.push(qInfo.lower, qInfo.lower, qPrefix, qPrefix);
  } else if (sortBy === "newest_desc") {
    where.push("a.age_days IS NOT NULL");
    orderSql = "a.age_days ASC, COALESCE(a.rating_count, 0) DESC";
  } else if (sortBy === "stale_desc") {
    where.push("a.days_since_update IS NOT NULL AND COALESCE(a.rating_count, 0) >= 20");
    orderSql = "a.days_since_update DESC, COALESCE(a.rating_count, 0) DESC";
  } else if (sortBy === "rating_asc") {
    where.push("a.rating IS NOT NULL AND a.rating > 0 AND COALESCE(a.rating_count, 0) >= 20");
    orderSql = "a.rating ASC, COALESCE(a.rating_count, 0) DESC";
  } else if (sortBy === "revenue_desc" || sortBy === "subscription_mrr_desc") {
    orderSql = "CASE WHEN a.iap_tiers_json IS NOT NULL AND a.iap_tiers_json != '[]' THEN 0 WHEN a.best_chart_rank IS NOT NULL THEN 1 ELSE 2 END ASC, a.rating_count DESC";
  }

  const candidateCap = qInfo.exactAppId
    ? 5
    : Math.min(160, Math.max(limit * 2, 60));

  const rows = (
    await env.DB.prepare(
      `SELECT a.app_id, a.bundle_id, a.name, a.subtitle, a.seller_name, a.seller_url,
              a.artist_id, a.artist_view_url, a.primary_genre,
              COALESCE(a.icon_url_100, a.icon_url_60) AS icon_url_100,
              a.download_price, a.formatted_price, a.rating, a.rating_count, a.current_version_rating,
              a.age_days, a.days_since_update, a.version,
              a.best_chart_rank, a.best_chart_type,
              a.has_iap_badge, a.iap_tiers_json, a.missing_tier1_locales_json,
              a.est_monthly_written_reviews, a.store_url
       FROM apps a
       WHERE ${where.join(" AND ")}
       ORDER BY ${orderSql}
       LIMIT ?`
    )
      .bind(...binds, candidateCap)
      .all()
  ).results || [];

  let studioCountsMap = getIsolateCache(`studioCounts:${cc}`);
  if (!studioCountsMap) {
    const stRes = await env.DB.prepare(
      "SELECT artist_id, COUNT(*) AS cnt FROM apps WHERE country = ? AND artist_id IS NOT NULL GROUP BY artist_id HAVING COUNT(*) >= 2"
    )
      .bind(cc)
      .all();
    studioCountsMap = new Map();
    for (const sr of stRes.results || []) {
      studioCountsMap.set(Number(sr.artist_id), Number(sr.cnt));
    }
    setIsolateCache(`studioCounts:${cc}`, studioCountsMap, 600_000);
  }

  let parsed = rows.map((r) => {
    const aid = String(r.app_id);
    const studioCnt =
      r.artist_id !== null && r.artist_id !== undefined
        ? studioCountsMap.get(Number(r.artist_id)) || 1
        : 1;
    const item = {
      app_id: aid,
      is_in_d1: true,
      is_live_apple_lookup: false,
      bundle_id: r.bundle_id || null,
      name: r.name,
      subtitle: r.subtitle,
      seller_name: r.seller_name,
      seller_url: r.seller_url,
      artist_id: r.artist_id !== null && r.artist_id !== undefined ? Number(r.artist_id) : null,
      artist_view_url: r.artist_view_url,
      primary_genre: r.primary_genre,
      icon_url_100: r.icon_url_100,
      download_price: Number(r.download_price || 0),
      formatted_price: r.formatted_price,
      rating: r.rating !== null && r.rating !== undefined ? Number(r.rating) : null,
      rating_count: Number(r.rating_count || 0),
      current_version_rating:
        r.current_version_rating !== null && r.current_version_rating !== undefined
          ? Number(r.current_version_rating)
          : null,
      age_days: r.age_days !== null && r.age_days !== undefined ? Number(r.age_days) : null,
      days_since_update:
        r.days_since_update !== null && r.days_since_update !== undefined
          ? Number(r.days_since_update)
          : null,
      version: r.version,
      best_chart_rank:
        r.best_chart_rank !== null && r.best_chart_rank !== undefined
          ? Number(r.best_chart_rank)
          : null,
      best_chart_type: r.best_chart_type,
      has_iap_badge: Boolean(r.has_iap_badge),
      iap_tiers: parseJsonCol(r.iap_tiers_json, []),
      missing_tier1_locales: parseJsonCol(r.missing_tier1_locales_json, []),
      est_monthly_written_reviews: Number(r.est_monthly_written_reviews || 0),
      store_url: r.store_url || `https://apps.apple.com/${cc.toLowerCase()}/app/id${aid}`,
      studio_app_count: studioCnt,
      is_rising_star: isAppRisingStar(r),
      top_keyword: null,
      best_search_rank: null,
      track_count: 0,
      ranked_keywords: [],
    };
    item.revenue_estimate = estimateAppRevenue(item);
    return item;
  });

  if (monetization === "subscription") {
    parsed = parsed.filter((x) => Boolean(x.revenue_estimate?.has_subscription));
  }
  if (signal === "multi_studio") {
    parsed = parsed.filter((x) => x.studio_app_count >= 2);
  }

  if (sortBy === "revenue_desc") {
    parsed.sort(
      (a, b) =>
        Number(b.revenue_estimate?.total_monthly_revenue_mid || 0) -
          Number(a.revenue_estimate?.total_monthly_revenue_mid || 0) ||
        b.rating_count - a.rating_count
    );
  } else if (sortBy === "subscription_mrr_desc") {
    parsed.sort(
      (a, b) =>
        Number(b.revenue_estimate?.subscription_mrr_mid || 0) -
          Number(a.revenue_estimate?.subscription_mrr_mid || 0) ||
        b.rating_count - a.rating_count
    );
  } else if (sortBy === "ratings_desc") {
    parsed.sort((a, b) => b.rating_count - a.rating_count);
  } else if (sortBy === "newest_desc") {
    parsed.sort((a, b) => (a.age_days ?? 99999) - (b.age_days ?? 99999) || b.rating_count - a.rating_count);
  } else if (sortBy === "stale_desc") {
    parsed.sort((a, b) => (b.days_since_update ?? -1) - (a.days_since_update ?? -1) || b.rating_count - a.rating_count);
  } else if (sortBy === "rating_asc") {
    parsed.sort((a, b) => (a.rating ?? 99) - (b.rating ?? 99) || b.rating_count - a.rating_count);
  }

  const d1Final = parsed.slice(0, limit);

  // Batch-resolve ranked_keywords ONLY for the final returned D1 apps via idx_rankings_app_rank!
  if (d1Final.length > 0) {
    const winIds = d1Final.map((a) => a.app_id);
    const ph = winIds.map(() => "?").join(",");
    const rankRows = (
      await env.DB.prepare(
        `SELECT r.app_id, r.keyword, r.search_rank, t.stage,
                COALESCE(t.opportunity_score, 0) AS opp_score, t.asa_popularity
         FROM keyword_app_rankings r
         LEFT JOIN keyword_tasks t ON t.keyword = r.keyword AND t.country = r.country
         WHERE r.country = ? AND r.app_id IN (${ph})
         ORDER BY r.search_rank ASC`
      )
        .bind(cc, ...winIds)
        .all()
    ).results || [];

    const kwsByApp = new Map();
    for (const rr of rankRows) {
      const aid = String(rr.app_id);
      if (!kwsByApp.has(aid)) kwsByApp.set(aid, []);
      kwsByApp.get(aid).push({
        keyword: rr.keyword,
        search_rank: Number(rr.search_rank || 99),
        stage: rr.stage || "PENDING",
        opportunity_score: Number(Number(rr.opp_score || 0).toFixed(1)),
        asa_popularity: rr.asa_popularity ?? null,
      });
    }

    for (const item of d1Final) {
      const list = kwsByApp.get(item.app_id) || [];
      item.track_count = list.length;
      item.ranked_keywords = list.slice(0, 5);
      if (list.length > 0) {
        item.best_search_rank = Math.min(...list.map((k) => k.search_rank));
        const doneSorted = [...list].sort(
          (a, b) =>
            (b.stage === "DONE" ? 1 : 0) - (a.stage === "DONE" ? 1 : 0) ||
            b.opportunity_score - a.opportunity_score ||
            a.search_rank - b.search_rank
        );
        item.top_keyword = doneSorted[0]?.keyword || null;
      }
    }
  }

  // Live Apple App Store Lookup Fallback when requested or when an exact App ID / URL / Bundle ID isn't in D1
  let liveItems = [];
  const shouldFetchLive =
    qInfo.clean &&
    (liveMode === true ||
      (liveMode === "auto" && d1Final.length === 0) ||
      ((qInfo.exactAppId || qInfo.looksLikeBundleId) && d1Final.length === 0));

  if (shouldFetchLive) {
    const rawLive = await fetchLiveAppleSoftwareSearchJs(qInfo, cc, Math.min(10, limit));
    const seenD1 = new Set(d1Final.map((x) => x.app_id));
    liveItems = rawLive.filter((x) => !seenD1.has(x.app_id));
  }

  const combined = [...d1Final, ...liveItems].slice(0, limit);
  const out = {
    country: cc,
    query: qInfo.raw,
    parsed_query: qInfo,
    d1_matched_count: d1Final.length,
    live_apple_count: liveItems.length,
    count: combined.length,
    items: combined,
  };
  return setIsolateCache(cacheKey, out, shouldFetchLive ? 60_000 : 180_000);
}

/**
 * Live On-Demand Orthogonal Cross-Verification for a Track (Google Play Official Install Brackets
 * + Public Reddit Pain/Intent Threads + Optional Meta Ad Library Graph API).
 */
export async function crossVerifyTrackAtEdge(rawEnv, keyword, country = "US") {
  const env = await ensureD1Schema(rawEnv);
  invalidateRadarCache(env);
  const cc = String(country || env.DEFAULT_COUNTRY || "US").toUpperCase();
  const kwClean = String(keyword || "").trim().toLowerCase();
  if (!kwClean) throw new Error("Missing keyword");
  const nowIso = new Date().toISOString();

  const [taskRow, rankedRes] = await Promise.all([
    env.DB.prepare("SELECT keyword, external_signals_json FROM keyword_tasks WHERE keyword = ? AND country = ?")
      .bind(kwClean, cc)
      .first(),
    env.DB.prepare(
      `SELECT r.search_rank, a.app_id, a.bundle_id, a.name, a.seller_name, a.rating_count, a.age_days,
              a.download_price, a.has_iap_badge, a.iap_tiers_json, a.est_monthly_written_reviews, a.best_chart_rank, a.best_chart_type
       FROM keyword_app_rankings r
       JOIN apps a ON a.app_id = r.app_id AND a.country = r.country
       WHERE r.keyword = ? AND r.country = ?
       ORDER BY r.search_rank ASC
       LIMIT 5`
    )
      .bind(kwClean, cc)
      .all(),
  ]);

  if (!taskRow) {
    const notFound = new Error(`Track not found: ${kwClean}`);
    notFound.httpStatus = 404;
    throw notFound;
  }

  const topApps = (rankedRes.results || []).map((a) => {
    const parsed = {
      ...a,
      app_id: String(a.app_id),
      has_iap_badge: Boolean(a.has_iap_badge),
      iap_tiers: parseJsonCol(a.iap_tiers_json, []),
    };
    parsed.revenue_estimate = estimateAppRevenue(parsed);
    return parsed;
  });

  const [redditSignal, appVerifications] = await Promise.all([
    probeRedditPublicIntent(
      kwClean,
      env.REDDIT_USER_AGENT || "ShipFastOpportunityRadar/2.0"
    ),
    Promise.all(
      topApps.map(async (app) => {
        const [gp, meta] = await Promise.all([
          probeGooglePlayCounterpart(app),
          probeMetaAdLibraryOfficial(
            app.name,
            env.META_AD_LIBRARY_ACCESS_TOKEN || "",
            cc
          ),
        ]);
        const crossPayload = {
          ...gp,
          meta_ads:
            meta.configured && !meta.error
              ? {
                  active_ads_count: meta.active_ads_count,
                  oldest_active_days: meta.oldest_active_days,
                  top_page_name: meta.top_page_name,
                  paid_ua_verdict: meta.paid_ua_verdict,
                }
              : null,
          ad_verify_links: {
            meta_ad_library_url: meta.meta_ad_library_url,
            tiktok_creative_center_url: meta.tiktok_creative_center_url,
            google_play_search_url: meta.google_play_search_url,
          },
          checked_at: nowIso,
        };
        return { app_id: app.app_id, name: app.name, rank: app.search_rank, cross_platform: crossPayload };
      })
    ),
  ]);

  const prevExt = parseJsonCol(taskRow.external_signals_json, {}) || {};
  const mergedExt = {
    ...prevExt,
    ...(redditSignal
      ? {
          reddit_threads_12m: redditSignal.threads_found_12m,
          reddit_comments_sample: redditSignal.total_comments_sample,
          reddit_top_thread: redditSignal.top_thread,
          reddit_checked_at: redditSignal.checked_at,
        }
      : {}),
    cross_verified_at: nowIso,
  };

  const stmts = [
    env.DB.prepare(
      "UPDATE keyword_tasks SET external_signals_json = ?, updated_at = ? WHERE keyword = ? AND country = ?"
    ).bind(JSON.stringify(mergedExt), nowIso, kwClean, cc),
  ];
  for (const v of appVerifications) {
    stmts.push(
      env.DB.prepare(
        "UPDATE apps SET cross_platform_json = ?, updated_at = ? WHERE app_id = ? AND country = ?"
      ).bind(JSON.stringify(v.cross_platform), nowIso, v.app_id, cc)
    );
  }
  await env.DB.batch(stmts);

  return {
    ok: true,
    keyword: kwClean,
    country: cc,
    external_signals: mergedExt,
    competitors_verified: appVerifications,
    google_play_matched_count: appVerifications.filter((x) => x.cross_platform?.matched).length,
    verified_at: nowIso,
  };
}

export { ASA_TIER1_COUNTRIES };

