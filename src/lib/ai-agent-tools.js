/**
 * ShipFast V5.2 — Expanded AI-Agent Tool Suite (13 High-Leverage Decision, Live-Probe & Execution Tools)
 *
 * Categorized on the "Decision Conclusions × Raw/Live Data × Execution & Methodology Playbooks" model
 * so external AI Agents (Claude Code, Cursor, Codex, GPTs, Dify, Coze, LangChain, Python/JS scripts)
 * can autonomously discover, cross-verify, price, and generate ready-to-ship iOS apps with ZERO tokens.
 */

import { analyzeCompetitorGrowth, analyzeTrackReplicability } from "./growth-attribution.js";
import {
  computeOrganicRankingDifficulty,
  simulateAsaAcquisitionEconomics,
} from "./market-precision.js";
import { PROVENANCE_TIERS } from "./methodology-spec.js";
import {
  buildCompetitorAdVerifyLinks,
  probeGooglePlayCounterpart,
} from "./orthogonal-signals.js";
import {
  ensureD1Schema,
  fetchAppleCustomerReviewsPageJs,
  fetchAppleMzStoreL5Data,
  getAppTrajectoryDetail,
  getDeveloperEmpiresData,
  getOpportunitiesData,
  getOpportunityDetailData,
  getTrackCompetitorArenaData,
  normalizeAppleLookupRecordJs,
  parseAppSearchQuery,
  safeLikePattern,
} from "./radar-service.js";
import {
  aggregateMarketEstimate,
  estimateAppRevenue,
  normalizeIapTierMonthly,
} from "./revenue-estimator.js";
import {
  buildExecutionBlueprint,
  buildInvestorMemoMarkdown,
  buildPortfolioIcDeckMarkdown,
  buildVentureThesis,
  clusterPainReviews,
  selectOptimalVentureBasket,
  simulateVenturePortfolio,
} from "./venture-intelligence.js";

const ITUNES_HOST = ["itunes", "apple", "com"].join(".");
const HINTS_HOST = ["search", "itunes", "apple", "com"].join(".");
const APPS_HOST = ["apps", "apple", "com"].join(".");

const MEGA_BRAND_STOPWORDS = [
  "youtube",
  "instagram",
  "tiktok",
  "tik tok",
  "whatsapp",
  "facebook",
  "messenger",
  "snapchat",
  "netflix",
  "spotify",
  "amazon",
  "google",
  "gmail",
  "chrome",
  "chatgpt",
  "openai",
  "capcut",
  "canva",
  "pinterest",
  "telegram",
  "discord",
  "roblox",
  "minecraft",
  "fortnite",
  "brawl stars",
  "clash royale",
  "tinder",
  "bumble",
  "disney",
  "uber",
  "lyft",
  "paypal",
  "venmo",
  "cash app",
  "klarna",
  "ebay",
  "vinted",
  "twitch",
  "zoom",
  "microsoft",
  "adobe",
  "duolingo",
  "shein",
  "temu",
  "threads",
  "linkedin",
  "reddit",
  "x ",
  "twitter",
  "インスタ",
  "ユーチューブ",
  "ティックトック",
  "アマゾン",
  "メルカリ",
  "paypay",
];

function parseStringListArg(val) {
  if (Array.isArray(val)) {
    return val.map((x) => String(x || "").trim()).filter(Boolean);
  }
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[")) {
      try {
        const arr = JSON.parse(trimmed);
        if (Array.isArray(arr)) return arr.map((x) => String(x || "").trim()).filter(Boolean);
      } catch {}
    }
    return trimmed
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

function makeVerifyUrls(appId, cc = "US") {
  const id = String(appId || "").trim();
  const lowCc = String(cc || "US").toLowerCase();
  if (!id) return {};
  return {
    apple_storefront: `https://${APPS_HOST}/${lowCc}/app/id${id}`,
    apple_itunes_lookup_api: `https://${ITUNES_HOST}/lookup?id=${id}&country=${lowCc}`,
    apple_rss_reviews_json: `https://${ITUNES_HOST}/${lowCc}/rss/customerreviews/id=${id}/sortBy=mostRecent/json`,
  };
}

export const AI_PLAYBOOKS = {
  niche_selection: {
    title: "iOS 独立订阅工具选品红绿灯铁律 (Niche Selection Thresholds)",
    core_principles: [
      "大词看生态天花板，切入用低难度场景长尾词（Wedge Keyword）：品类 Top 500 大词（SP 55-75）自然难度通常在 58-85 分，正面对撞极难进前 5；应在已验证高 LTV 的母词生态下寻找『自然难度 <= 45 且 ASA 盈亏红线 CPT >= $1.20』的精准场景词（如用 estimate maker for contractors 切 invoice maker，用 teleprompter for shorts 切 teleprompter）。",
      "新秀破局信号优先于静态评分数：前 10 名中若存在上线 <= 180 天或评分数 < 150 却稳居前排的产品，说明苹果搜索算法在该词上对新包标题精确匹配和近期转化率赋予极高权重。",
      "严格区分『订阅 MRR』与『一次性买断流水』：Remove Ads $1.99 或一次性买断工具无法复利累积 ARR，优先选择 Top-5 具备真实年订 ($29.99-$59.99/yr) + 周/月订的经常性收入赛道。",
    ],
    decision_thresholds: {
      green_light_aso_difficulty_max: 45,
      controllable_aso_difficulty_max: 58,
      asa_profitable_roas_min: 1.0,
      asa_viable_longtail_breakeven_cpt_min_usd: 1.15,
      healthy_top5_subscription_mrr_min_usd: 8000,
    },
  },
  fake_blue_ocean_traps: {
    title: "防『假自然蓝海』排雷指南 (Paid-UA & Web-to-App Trap Detection)",
    core_principles: [
      "排雷 1 — 重度信息流买量盘：若竞品评分暴涨但 ASO 关键词覆盖一般，务必检查 cross_verify_track 中的 Meta 广告资料库与 TikTok Creative Center。在投素材 >= 40 条且存活 >= 60 天代表其靠重度买量 + 强付费墙驱动，纯靠自然 ASO 跟进极易踩空。",
      "排雷 2 — Web-to-App 网页 SEO 巨鳄：部分竞品官网月访问量 > 20 万、Ahrefs DR > 60，在网页完成问卷与 Stripe 扣款后再引导下载 App，App Store 评论推算会严重低估其获客壁垒。",
      "排雷 3 — Google Play 跨端量级交叉核验：利用 Google Play 强制公开的官方安装量级（10K+ / 100K+ / 1M+）校验需求真伪。若安卓同名工具达 500K+ / 1M+ 而 iOS 对应长尾词前排中位评分 < 100（如 land area measure），属于已被跨平台硬事实验证的真刚需空白。",
    ],
  },
  aso_and_locale_arbitrage: {
    title: "六国一线语系套利与 ASO 元数据卡位公式 (6-Locale Arbitrage SOP)",
    core_principles: [
      "标题 30 字符黄金结构：`核心长尾精准词 - 差异化结果承诺`（严格 <= 30 字符，确保核心词完整无截断匹配，提升算法精确匹配权重）。",
      "副标题 30 字符直击竞品第一差评簇：若 pain_clusters 第一痛点是强制登录/隐私，副标题写 `Private, Offline, No Sign-Up`；若是导出弱，写 `Instant PDF, CSV & Widgets`。",
      "100 字符关键词域铁律：绝对不重复标题和副标题已出现的词、不加空格（纯英文逗号分隔 `word1,word2`）、剔除 `app,free,iphone` 等苹果免费赠送词。",
      "首发同步上线 DE / JA / FR / ES / ZH-Hant：大量美区月入 $30k+ 的老牌工具仅支持英语，首发配齐德语、日语、法语本地化元数据与截图，可以美区 40%-60% 的竞争成本拿到高 ARPU 付费用户。",
    ],
  },
  hybrid_paywall_and_asa: {
    title: "StoreKit 2 混合付费墙与小额 ASA 实测验证 SOP",
    core_principles: [
      "三档混合付费墙标准结构：主推『年订 + 3 天免费试用』（占总营收 ~60%，明确展示到期前提醒消除订阅恐惧）+ 『月订/周订短期冲刺卡』（锚定年订性价比）+ 『Lifetime 终身买断』（年订 2.2-2.5 倍定价，回收厌恶订阅的高净值工具用户）。",
      "ASA $100 小额真金验证法：上线首周无需盲猜转化率，直接拿 execution_blueprint 生成的 `01_US_Exact_HighIntent` 组开启 Exact Match（精确匹配），初始 CPT 设为 `breakeven_cpt_usd * 0.75`，跑满 100-150 次点击即可测出真实 TTR、CR 与真实下载 CPA。",
      "买量红线纪律：当实测 CPT 高于 `breakeven_cpt_usd`（ROAS < 1.0x，如泛分贝仪词 decibel meter）时立即关停泛词买量，仅保留纯自然 ASO 与低价竞品怨念品牌词截胡。",
    ],
  },
  agent_tool_routing: {
    title: "外部 AI Agent 24 工具黄金串联工作流 (Recommended Multi-Tool Workflows)",
    workflows: [
      {
        goal: "从零自主找一个最适合独立开发者本周立项的 iOS 订阅赛道",
        steps: [
          "1. 调 `find_golden_wedges`（筛出 S/A 绿灯、低自然难度、高盈亏红线 CPT 的候选词）或调 `asa_keywords`（在 29,421 条四国苹果官方热词库中按 exclude_brands=true 挖新词）。",
          "2. 若脑暴出库外新长尾词，调 `live_apple_serp` 实时抓取苹果线上 SERP 与下拉词，当场算出 0-100 自然难度与盈亏 CPT。",
          "3. 挑 2-4 个候选词调 `compare_tracks` 做并排 PK，锁定综合胜出词。",
          "4. 对胜出词调 `track_arena`（找最脆弱的高流量老品狙击靶子）+ `pain_clusters`（提取 1-2 星差评前三大死穴）+ `cross_verify_track`（核验安卓官方量级与买量情况）。",
          "5. 调 `execution_blueprint` + `venture_memo` 一键生成 6 国 ASO 包、StoreKit 2 配置、4 组 ASA 出价矩阵与 Coding Agent 开发规格书。",
        ],
      },
      {
        goal: "评估用户发来的任意一款竞品 App 或 App Store 链接能不能跟进/超越",
        steps: [
          "1. 调 `live_app_probe`（实时拆解其 L5 真实内购档位、订阅 MRR vs 买断收入、1-5 星分布、最新差评聚类及 Google Play 官方安装量级）。",
          "2. 调 `app_trajectory` 查看其所占排名的核心关键词与版本更新轨迹，再找同赛道前排竞品调 `compare_apps` 横向对比短板。",
          "3. 对其流量主词调 `track_precision` 判断该走纯自然 ASO 还是可以正毛利投 ASA 截胡。",
        ],
      },
    ],
  },
};

export const EXPANDED_AI_TOOLS = [
  // ======================== TIER A: DECISION & CONCLUSIONS ========================
  {
    name: "shipfast_find_golden_wedges",
    category: "decision",
    description:
      "AI Wedge Hunter: automatically screens all S/A green-light tracks to find 'Side-Door Golden Wedges' with low Organic Ranking Difficulty (default <= 48/100) AND high ASA Breakeven CPT tolerance (default >= $1.15), enriched with parent-ecosystem difficulty drop and Google Play official install bracket verification.",
    inputSchema: {
      type: "object",
      properties: {
        grade: {
          type: "string",
          enum: ["SA", "S", "A", "ALL"],
          default: "SA",
          description: "Replicability filter (default: SA = S+A green-light tracks).",
        },
        max_difficulty: {
          type: "number",
          default: 48,
          description: "Maximum allowed Organic Ranking Difficulty score (0-100, default: 48).",
        },
        min_breakeven_cpt: {
          type: "number",
          default: 1.15,
          description: "Minimum ASA Breakeven Tap Bid CPT in USD (default: 1.15).",
        },
        min_monthly_revenue: {
          type: "number",
          default: 0,
          description: "Minimum Top-5 total monthly revenue midpoint (USD).",
        },
        limit: {
          type: "integer",
          default: 12,
          description: "Max golden wedges to return (1-30).",
        },
        country: { type: "string", default: "US" },
      },
    },
  },
  {
    name: "shipfast_track_arena",
    category: "decision",
    description:
      "Competitive Structure & Snipe Target Analyzer for a keyword track: computes HHI monopoly concentration index, Top-1 revenue share %, 6-axis moat scores (scale, velocity, reputation, freshness, localization, monetization) for Top-5 apps, and pinpoints the #1 most vulnerable high-traffic incumbent to snipe.",
    inputSchema: {
      type: "object",
      required: ["keyword"],
      properties: {
        keyword: { type: "string", description: "Target track keyword." },
        days: { type: "integer", default: 30, description: "Trajectory lookback window (7, 14, 30, 60, 90)." },
        country: { type: "string", default: "US" },
      },
    },
  },
  {
    name: "shipfast_compare_tracks",
    category: "decision",
    description:
      "Side-by-Side Multi-Track PK Comparator: pass 2 to 5 candidate keywords to get a unified comparison matrix across Official ASA SP, 15m Trend, Win Score, S/A/B/D Replicability, 0-100 Organic Difficulty, ASA Breakeven CPT & ROAS, Top-5 Subscription MRR, Google Play official install brackets, plus an algorithmic recommended_winner and trade-off verdict.",
    inputSchema: {
      type: "object",
      required: ["keywords"],
      properties: {
        keywords: {
          type: "string",
          description: "Comma-separated list (or JSON array) of 2-5 track keywords to compare (e.g. 'estimate maker for contractors, teleprompter for shorts, land area measure').",
        },
        cpt_usd: {
          type: "number",
          description: "Optional uniform ASA CPT tap bid (USD) to stress-test all candidate tracks under identical ad cost.",
        },
        country: { type: "string", default: "US" },
      },
    },
  },
  {
    name: "shipfast_pain_clusters",
    category: "decision",
    description:
      "1-2 Star User Pain Root-Cause Clustering & MVP Wedge Engine: clusters real Apple user complaints (for a track `keyword`, a specific `app_id`, or a global pain search `q`) into 6 actionable failure modes (Paywall Greed, Crashes/Sync Loss, Export/OCR Accuracy, Forced Account/Ads, UX Bloat, Bad Update Regression) with complaint share %, verbatim quotes, and product counter-positioning prescriptions.",
    inputSchema: {
      type: "object",
      properties: {
        keyword: { type: "string", description: "Optional track keyword to cluster all Top-10 competitors' 1-2 star pain reviews." },
        app_id: { type: "string", description: "Optional numeric Apple App ID to cluster a single competitor's 1-2 star pain reviews." },
        q: { type: "string", description: "Optional pain keyword search across all 2,665+ stored 1-2 star pain reviews in D1 (e.g. 'subscription', 'lost data', 'pdf export')." },
        limit: { type: "integer", default: 20 },
        country: { type: "string", default: "US" },
      },
    },
  },
  {
    name: "shipfast_developer_empires",
    category: "decision",
    description:
      "Indie Studio & Multi-App Publisher Portfolio Deconstructor: discovers developers running 2+ iOS apps in D1, ranking them by combined Subscription MRR and total monthly revenue, exposing their repeatable app-matrix playbooks and neglected cash-cow apps.",
    inputSchema: {
      type: "object",
      properties: {
        q: { type: "string", description: "Optional studio name, app keyword, or genre filter." },
        min_apps: { type: "integer", default: 2, description: "Minimum apps per publisher in D1 (default: 2)." },
        limit: { type: "integer", default: 20 },
        country: { type: "string", default: "US" },
      },
    },
  },

  // ======================== TIER B: RAW WAREHOUSE & LIVE EDGE PROBES ========================
  {
    name: "shipfast_asa_keywords",
    category: "raw_and_live",
    description:
      "Official Apple Ads 29,421-Term Search Popularity Explorer: directly search and filter official Apple Search Popularity (SP 1-100) across 4 Tier-1 countries (US, GB, DE, JP) and consumer genres, with optional mega-brand filtering (`exclude_brands: true`) to uncover pure high-intent utility search terms.",
    inputSchema: {
      type: "object",
      properties: {
        q: { type: "string", description: "Optional keyword substring search (e.g. 'calculator', 'scanner', 'timer', 'tracker')." },
        country: {
          type: "string",
          enum: ["US", "GB", "DE", "JP", "ALL"],
          default: "US",
          description: "Storefront country or ALL for cross-country comparison.",
        },
        genre: {
          type: "string",
          description: "Optional Apple Ads genre (e.g. PRODUCTIVITY_UTILITIES, PHOTOGRAPHY, HEALTH_FITNESS, LIFESTYLE).",
        },
        min_sp: { type: "integer", default: 25, description: "Minimum official Apple Search Popularity (1-100)." },
        max_sp: { type: "integer", default: 100, description: "Maximum official Apple Search Popularity (1-100)." },
        exclude_brands: {
          type: "boolean",
          default: true,
          description: "If true, filters out mega-platform brand searches (YouTube, TikTok, Netflix, etc.) to surface buildable utility demand.",
        },
        limit: { type: "integer", default: 30, description: "Max terms to return (1-100)." },
      },
    },
  },
  {
    name: "shipfast_live_apple_serp",
    category: "raw_and_live",
    description:
      "Real-Time Live Apple App Store Keyword SERP & Autocomplete Probe (works for ANY keyword on Earth, even unindexed ideas, with ZERO D1 quota cost!): live-fetches official Apple MZSearchHints dropdown suggestions + live iTunes Search Top-N apps + live L5 IAP price tiers for Top-3 leaders, computing instant 0-100 Organic Ranking Difficulty, S/A/B/D Replicability, Top-5 Monthly Revenue, and ASA Breakeven CPT on the fly.",
    inputSchema: {
      type: "object",
      required: ["keyword"],
      properties: {
        keyword: {
          type: "string",
          description: "ANY App Store search term in any language to probe live right now (e.g. 'lawn mowing estimator', 'fasting timer widget', 'baby poop tracker').",
        },
        country: { type: "string", default: "US", description: "2-letter App Store storefront (US, GB, DE, JP, FR, CA, AU, etc.)." },
        enrich_top_l5: {
          type: "boolean",
          default: true,
          description: "If true, also fetches live Apple MZStore L5 real In-App Purchase subscription tiers for the Top-3 ranked apps.",
        },
        limit: { type: "integer", default: 10, description: "Number of live ranked competitors to analyze (5-15)." },
      },
    },
  },
  {
    name: "shipfast_live_app_probe",
    category: "raw_and_live",
    description:
      "Real-Time Live iOS App 360° Teardown (works for ANY App ID, Bundle ID, or App Store URL on Earth, even unindexed apps!): live-fetches Apple Lookup metadata, MZStore L5 In-App Purchase subscription tiers, 1-5 star histogram, version history, latest RSS customer reviews + 1-2 star pain clusters, modeled Subscription MRR, and live Google Play official Android install bracket (`10K+ / 100K+ / 1M+`).",
    inputSchema: {
      type: "object",
      required: ["app"],
      properties: {
        app: {
          type: "string",
          description: "Numeric Apple App ID (e.g. '1468530190'), Bundle ID, or full App Store URL.",
        },
        probe_google_play: {
          type: "boolean",
          default: true,
          description: "If true, also cross-verifies the official Android counterpart install bracket on Google Play live.",
        },
        country: { type: "string", default: "US" },
      },
    },
  },
  {
    name: "shipfast_compare_apps",
    category: "raw_and_live",
    description:
      "Side-by-Side 2-5 Competitor Apps PK Matrix: compares 2 to 5 iOS apps (by App ID or App Store URL, auto-hydrating unindexed apps live) across L5 IAP subscription pricing, Subscription MRR vs One-Time Revenue, rating count & 30d velocity, update staleness, missing Tier-1 locales, and #1 user pain cluster.",
    inputSchema: {
      type: "object",
      required: ["app_ids"],
      properties: {
        app_ids: {
          type: "string",
          description: "Comma-separated list (or JSON array) of 2-5 Apple App IDs or App Store URLs.",
        },
        country: { type: "string", default: "US" },
      },
    },
  },

  // ======================== TIER C: EXECUTION DELIVERABLES & PLAYBOOKS ========================
  {
    name: "shipfast_execution_blueprint",
    category: "execution_and_knowledge",
    description:
      "Ready-to-Ship App Execution Pack Generator: produces 6-locale App Store Connect ASO metadata (en-US, de-DE, ja, fr-FR, es-ES, zh-Hant strictly obeying <=30 title, <=30 subtitle, <=100 deduplicated keyword char limits), a complete Xcode StoreKit 2 `Configuration.storekit` hybrid paywall JSON, a 4-campaign Apple Search Ads CPT bid matrix, and a Cursor/Claude Code SwiftUI + SwiftData build specification.",
    inputSchema: {
      type: "object",
      required: ["keyword"],
      properties: {
        keyword: { type: "string", description: "Target track keyword (works for indexed tracks or live-probed keywords!)." },
        conversion_rate_pct: { type: "number", default: 3.0, description: "Assumed Install-to-Paid conversion rate % (default: 3.0)." },
        country: { type: "string", default: "US" },
      },
    },
  },
  {
    name: "shipfast_venture_memo",
    category: "execution_and_knowledge",
    description:
      "Institutional Venture & Valuation IC Memo Generator: models hybrid paywall pricing (weekly/monthly/annual/lifetime), Apple 15% Small Business Net LTV, Conservative (3%) / Base (8%) / Breakout (18%) 12-month Net ARR & Acquire.com 4.2x Exit Valuations, Tier-1 locale gap matrix, and a full Markdown investment memorandum.",
    inputSchema: {
      type: "object",
      required: ["keyword"],
      properties: {
        keyword: { type: "string", description: "Target track keyword." },
        conversion_rate_pct: { type: "number", default: 3.0 },
        renewal_multiplier: { type: "number", default: 8.0 },
        country: { type: "string", default: "US" },
      },
    },
  },
  {
    name: "shipfast_portfolio_simulator",
    category: "execution_and_knowledge",
    description:
      "Multi-App Venture Studio Capital Allocator & Cashflow Waterfall Simulator: auto-selects an optimal risk-hedged basket of S/A green-light apps (or simulates caller-specified `keywords`) over 12/18/24 months, computing upfront R&D, monthly ASA budget allocation, cashflow breakeven month, peak capital at risk, ending Net ARR, exit valuation, and MOIC.",
    inputSchema: {
      type: "object",
      properties: {
        keywords: {
          type: "string",
          description: "Optional comma-separated keywords (if omitted, automatically picks optimal risk-hedged S/A basket).",
        },
        auto_count: { type: "integer", default: 5, description: "Number of tracks to auto-select when `keywords` is omitted (1-10)." },
        horizon_months: { type: "integer", enum: [12, 18, 24], default: 12 },
        dev_cost_per_app_usd: { type: "number", default: 3500 },
        monthly_asa_budget_usd: { type: "number", default: 3000 },
        target_share_pct: { type: "number", default: 8 },
        exit_multiple_arr: { type: "number", default: 4.2 },
        country: { type: "string", default: "US" },
      },
    },
  },
  {
    name: "shipfast_decision_playbook",
    category: "execution_and_knowledge",
    description:
      "ShipFast AI Venture Methodology & SOP Knowledge Base: returns structured indie iOS decision playbooks, quantitative go/no-go thresholds, fake-blue-ocean trap detectors (Paid-UA & Web-to-App), 6-locale ASO formulas, StoreKit 2 + $100 ASA validation SOPs, and recommended multi-tool AI agent workflows.",
    inputSchema: {
      type: "object",
      properties: {
        topic: {
          type: "string",
          enum: [
            "all",
            "niche_selection",
            "fake_blue_ocean_traps",
            "aso_and_locale_arbitrage",
            "hybrid_paywall_and_asa",
            "agent_tool_routing",
          ],
          default: "all",
          description: "Playbook topic to retrieve (default: all).",
        },
      },
    },
  },
];

export const EXPANDED_AI_TOOL_NAMES = new Set(EXPANDED_AI_TOOLS.map((t) => t.name));

const STOREFRONT_HEADERS = {
  US: "143441-1,29",
  GB: "143444,29",
  DE: "143443-4,29",
  FR: "143442-3,29",
  JP: "143462-9,29",
  CA: "143455-6,29",
  AU: "143460-27,29",
};

const TIER1_LOCALE_PATTERNS = [
  ["DE", /\b(german|deutsch)\b/i],
  ["JA", /\b(japanese)\b|日本語/i],
  ["FR", /\b(french|français|francais)\b/i],
  ["ES", /\b(spanish|español|espanol)\b/i],
  ["ZH", /\b(chinese)\b|中文/i],
  ["EN", /\b(english)\b/i],
];

const HTTPS_PROTO = ["https", "://"].join("");

function parseDaysAgoIsoLocal(isoStr) {
  if (!isoStr) return null;
  const ms = Date.parse(String(isoStr));
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, Math.floor((Date.now() - ms) / 86400000));
}

function parseLanguagesDisplayString(langStr) {
  if (!langStr || typeof langStr !== "string") {
    return { languages: [], missing_tier1_locales: [] };
  }
  const detected = [];
  for (const [code, rx] of TIER1_LOCALE_PATTERNS) {
    if (rx.test(langStr)) detected.push(code);
  }
  const missing = ["DE", "JA", "FR", "ES", "ZH"].filter((loc) => !detected.includes(loc));
  return { languages: detected, missing_tier1_locales: missing };
}

function normalizeMzStoreLockupJs(lockup, country = "US", pageData = null) {
  if (!lockup || typeof lockup !== "object") return null;
  const aid = String(lockup.id || "").trim();
  if (!/^\d+$/.test(aid)) return null;
  const cc = String(country || "US").toUpperCase();
  const offer0 = Array.isArray(lockup.offers)
    ? lockup.offers[0]
    : lockup.offers && typeof lockup.offers === "object"
      ? lockup.offers
      : null;
  const priceNum = Number(offer0?.price || 0);
  const priceFmt =
    offer0?.priceFormatted && priceNum > 0
      ? String(offer0.priceFormatted)
      : priceNum > 0
        ? `$${priceNum}`
        : "Free";
  const sizeBytes = Number(offer0?.assets?.[0]?.size || 0) || null;
  const sizeMb = sizeBytes ? Number((sizeBytes / (1024 * 1024)).toFixed(1)) : null;

  const vhRaw = Array.isArray(pageData?.versionHistory)
    ? pageData.versionHistory
    : Array.isArray(lockup.versionHistory)
      ? lockup.versionHistory
      : [];
  const latestVh = vhRaw[0] || null;
  const lastUpdated = latestVh?.releaseDate || latestVh?.releaseTimestamp || null;
  const versionStr =
    offer0?.version?.display ||
    latestVh?.versionString ||
    latestVh?.versionDisplay ||
    null;

  const ur = lockup.userRating || {};
  const ratingVal =
    ur.value !== undefined && ur.value !== null
      ? Number(Number(ur.value).toFixed(2))
      : null;
  const ratingCnt = Number(ur.ratingCount || 0);

  const genreList = Array.isArray(lockup.genreNames)
    ? lockup.genreNames
    : Array.isArray(lockup.genres)
      ? lockup.genres.map((g) => g?.name).filter(Boolean)
      : [];
  // Prefer primary non-Games utility/business genre when secondary genre is listed, or genreList[0]
  const primaryGenre = genreList[0] || "Utilities";

  const swInfo = lockup.softwareInfo || {};
  const langParsed = parseLanguagesDisplayString(swInfo.languagesDisplayString);

  return {
    app_id: aid,
    country: cc,
    bundle_id: lockup.bundleId || null,
    name: lockup.name || lockup.nameRaw || `App #${aid}`,
    subtitle: lockup.subtitle || pageData?.subtitle || null,
    promotional_text: lockup.promotionalText || null,
    artist_id: lockup.artistId ? Number(lockup.artistId) : null,
    seller_name: swInfo.seller || lockup.artistName || null,
    seller_url: swInfo.websiteUrl || lockup.sellerUrl || null,
    primary_genre: primaryGenre,
    genres: genreList,
    download_price: priceNum,
    formatted_price: priceFmt,
    rating: ratingVal,
    rating_count: ratingCnt,
    current_version_rating: ratingVal,
    release_date: lockup.releaseDate || null,
    age_days: parseDaysAgoIsoLocal(lockup.releaseDate),
    last_updated: lastUpdated,
    days_since_update: parseDaysAgoIsoLocal(lastUpdated),
    version: versionStr ? String(versionStr).replace(/^v/i, "") : null,
    minimum_os_version: lockup.minimumOSVersion || null,
    file_size_mb: sizeMb,
    languages: langParsed.languages,
    missing_tier1_locales: langParsed.missing_tier1_locales,
    has_iap_badge: Boolean(lockup.hasInAppPurchases || swInfo.hasInAppPurchases),
    store_url:
      lockup.url ||
      `${HTTPS_PROTO}${APPS_HOST}/${cc.toLowerCase()}/app/id${aid}`,
  };
}

/**
 * 100% Cloudflare-Edge-Immune App Store Keyword SERP Fetcher:
 * Uses Apple's native `MZStore.woa/wa/search` endpoint which returns both exact search rank order
 * (`pageData.bubbles[0].results`) AND full app metadata (`storePlatformData['native-search-lockup'].results`)
 * in a SINGLE HTTP 200 JSON response — zero `itunes.apple.com/search` or `/lookup` 403/429 throttling!
 */
function parseAppleCatalogItemJs(item, country = "US") {
  if (!item || typeof item !== "object" || !item.id) return null;
  const aid = String(item.id).trim();
  const cc = String(country || "US").toUpperCase();
  const attrs = item.attributes || {};
  const ios = attrs.platformAttributes?.ios || {};
  const rels = item.relationships || {};

  const offer0 = Array.isArray(ios.offers) ? ios.offers[0] : null;
  const priceNum = Number(offer0?.price || 0);
  const priceFmt =
    offer0?.priceFormatted && priceNum > 0
      ? String(offer0.priceFormatted)
      : priceNum > 0
        ? `$${priceNum}`
        : "Free";

  const fSizeObj = ios.fileSizeByDevice || attrs.fileSizeByDevice || {};
  const firstSize = Object.values(fSizeObj).find((v) => Number(v) > 0);
  const sizeMb = firstSize ? Number((Number(firstSize) / 1048576).toFixed(1)) : null;

  const ur = attrs.userRating || {};
  const ratingVal =
    ur.value !== undefined && ur.value !== null
      ? Number(Number(ur.value).toFixed(2))
      : null;
  const ratingCnt = Number(ur.ratingCount || 0);
  const ratingHistogram = Array.isArray(ur.ratingCountList)
    ? {
        value: ratingVal,
        ratingCount: ratingCnt,
        ratingCountList: ur.ratingCountList.map((n) => Number(n || 0)),
      }
    : null;

  const vhRaw = Array.isArray(ios.versionHistory) ? ios.versionHistory : [];
  const versionHistory = vhRaw
    .filter((v) => v && typeof v === "object")
    .map((v) => ({
      version: String(v.versionDisplay || v.versionString || v.version || "").replace(/^v/i, ""),
      release_date: v.releaseTimestamp || v.releaseDate || null,
      release_notes: v.releaseNotes || "",
    }))
    .filter((v) => v.version)
    .slice(0, 15);
  const latestVh = versionHistory[0] || null;
  const releaseDate = ios.releaseDate || attrs.releaseDate || null;

  const langListStr = Array.isArray(ios.languageList)
    ? ios.languageList.join(", ")
    : "";
  const langParsed = parseLanguagesDisplayString(langListStr);

  const iapTiers = [];
  const seenIap = new Set();
  for (const relKey of ["top-in-apps", "merchandised-in-apps"]) {
    const arr = rels?.[relKey]?.data;
    if (!Array.isArray(arr)) continue;
    for (const iap of arr) {
      const ia = iap?.attributes || {};
      const nm = String(ia.name || ia.offerName || "").trim();
      const io0 = Array.isArray(ia.offers) ? ia.offers[0] : null;
      const pr = String(io0?.priceFormatted || ia.priceFormatted || "").trim();
      const sku = String(ia.offerName || io0?.offerName || "").trim();
      const subPer = String(ia.subscriptionPeriod || io0?.subscriptionPeriod || "").trim();
      if (!nm || !pr) continue;
      const k = `${nm}|${pr}`;
      if (seenIap.has(k)) continue;
      seenIap.add(k);
      const norm = normalizeIapTierMonthly({
        title: nm,
        price: pr,
        sku,
        period: subPer || undefined,
        is_subscription: typeof ia.isSubscription === "boolean" ? ia.isSubscription : undefined,
      });
      const tier = {
        title: nm,
        price: pr,
        is_subscription: Boolean(
          typeof ia.isSubscription === "boolean" ? ia.isSubscription : norm?.isSubscription
        ),
        period:
          subPer ||
          norm?.period ||
          (ia.isSubscription === true ? "P1M" : "one_time"),
      };
      if (io0?.price !== undefined) tier.price_num = Number(io0.price);
      else if (norm?.rawUsd) tier.price_num = norm.rawUsd;
      if (sku) tier.sku = sku;
      iapTiers.push(tier);
    }
  }

  const featuredPainQuotes = [];
  for (const rv of rels?.reviews?.data || []) {
    const rva = rv?.attributes || {};
    const rNum = Number(rva.rating || 0);
    if (rNum >= 1 && rNum <= 2 && (rva.title || rva.contents)) {
      featuredPainQuotes.push({
        rating: rNum,
        title: rva.title || "",
        body: rva.contents || "",
        days_ago: parseDaysAgoIsoLocal(rva.date),
      });
    }
  }

  return {
    app_id: aid,
    country: cc,
    bundle_id: ios.bundleId || null,
    name: attrs.name || `App #${aid}`,
    subtitle: ios.subtitle || attrs.subtitle || null,
    promotional_text: ios.customPromotionalText || null,
    seller_name: ios.seller || attrs.artistName || null,
    seller_url: ios.websiteUrl || null,
    primary_genre: attrs.genreDisplayName || "Utilities",
    download_price: priceNum,
    formatted_price: priceFmt,
    rating: ratingVal,
    rating_count: ratingCnt,
    current_version_rating: ratingVal,
    release_date: releaseDate,
    age_days: parseDaysAgoIsoLocal(releaseDate),
    last_updated: latestVh?.release_date || null,
    days_since_update: parseDaysAgoIsoLocal(latestVh?.release_date),
    version: latestVh?.version || null,
    minimum_os_version: ios.minimumOSVersion || null,
    file_size_mb: sizeMb,
    languages: langParsed.languages,
    missing_tier1_locales: langParsed.missing_tier1_locales,
    has_iap_badge: Boolean(ios.hasInAppPurchases || iapTiers.length > 0),
    iap_tiers: iapTiers,
    rating_histogram: ratingHistogram,
    version_history: versionHistory,
    featured_pain_quotes: featuredPainQuotes,
    store_url: attrs.url || `${HTTPS_PROTO}${APPS_HOST}/${cc.toLowerCase()}/app/id${aid}`,
  };
}

function parseShelfBasedProductPageJs(aid, cc, l5) {
  if (!l5 || !l5.raw_web || typeof l5.raw_web !== "object") return null;
  const pdvRaw = l5.raw_web?.storePlatformData?.["product-dv"]?.results?.[aid];
  if (pdvRaw) {
    return {
      ...normalizeMzStoreLockupJs(pdvRaw, cc, l5.raw_web?.pageData),
      iap_tiers: l5.iap_tiers || [],
      rating_histogram: l5.rating_histogram || null,
      version_history: l5.version_history || [],
      featured_pain_quotes: [],
    };
  }

  const root = l5.raw_web;
  const entry0 = Array.isArray(root?.data) ? root.data[0] : root;
  const page = entry0?.data || root;
  const kind = String(page?.$kind || entry0?.intent?.$kind || "");
  if (!page || typeof page !== "object" || kind.toLowerCase().includes("today")) {
    return null;
  }

  const lk = page.lockup && typeof page.lockup === "object" ? page.lockup : {};
  const name = String(lk.title || page.title || "").trim();
  if (!name) return null;

  const sm = page.shelfMapping && typeof page.shelfMapping === "object" ? page.shelfMapping : {};
  const pr0 = sm?.productRatings?.items?.[0] || {};
  const ratingVal =
    pr0.ratingAverage !== undefined && pr0.ratingAverage !== null
      ? Number(Number(pr0.ratingAverage).toFixed(2))
      : lk.rating !== undefined && lk.rating !== null
        ? Number(Number(lk.rating).toFixed(2))
        : null;
  const ratingCnt = Number(pr0.totalNumberOfRatings || 0);
  const ratingHistogram = Array.isArray(pr0.ratingCounts)
    ? {
        value: ratingVal,
        ratingCount: ratingCnt,
        ratingCountList: pr0.ratingCounts.map((n) => Number(n || 0)),
      }
    : l5.rating_histogram || null;

  let primaryGenre = "Utilities";
  let langSummary = "";
  let sizeMb = null;
  let priceNum = 0;
  let priceFmt = "Free";
  let infoSeller = "";

  for (const ann of sm?.information?.items || []) {
    const t = String(ann?.title || "").toLowerCase();
    const s = String(ann?.summary || "").trim();
    const expandedTxt = (ann?.items || [])
      .map((it) => it?.linkableText?.styledText?.rawText || it?.text || "")
      .filter(Boolean)
      .join(", ");
    const valTxt = expandedTxt || s;
    if (!valTxt) continue;
    if (t.includes("category") || t.includes("类别") || t.includes("類別")) {
      primaryGenre = s || valTxt;
    } else if (t.includes("language") || t.includes("语言") || t.includes("語言")) {
      langSummary = valTxt;
    } else if (t.includes("seller") || t.includes("provider") || t.includes("销售") || t.includes("供應")) {
      infoSeller = s;
    } else if (t.includes("size") || t.includes("大小")) {
      const mSize = s.match(/([\d.]+)\s*(gb|mb|kb)/i);
      if (mSize) {
        const num = Number(mSize[1]);
        const unit = mSize[2].toUpperCase();
        sizeMb =
          unit === "GB"
            ? Number((num * 1024).toFixed(1))
            : unit === "KB"
              ? Number((num / 1024).toFixed(2))
              : Number(num.toFixed(1));
      }
    } else if (t.includes("price") || t.includes("价格") || t.includes("價格")) {
      const mPrice = s.match(/\$\s*([\d.]+)/);
      if (mPrice) {
        priceNum = Number(mPrice[1]);
        priceFmt = s;
      }
    }
  }

  const langParsed = parseLanguagesDisplayString(langSummary);
  const vh = Array.isArray(l5.version_history) ? l5.version_history : [];
  const latestVh = vh[0] || null;
  const oldestVh = vh.length > 1 ? vh[vh.length - 1] : latestVh;

  const featuredPainQuotes = [];
  for (const it of sm?.allProductReviews?.items || []) {
    const rv = it?.review || it;
    const rNum = Number(rv?.rating || 0);
    if (rNum >= 1 && rNum <= 2 && (rv?.title || rv?.contents)) {
      featuredPainQuotes.push({
        rating: rNum,
        title: String(rv.title || "").trim(),
        body: String(rv.contents || "").trim(),
        days_ago: parseDaysAgoIsoLocal(rv.date),
      });
    }
  }

  return {
    app_id: aid,
    country: cc,
    bundle_id: lk.bundleId || null,
    name,
    subtitle: lk.subtitle || l5.subtitle || null,
    promotional_text: l5.promotional_text || null,
    seller_name: page?.developerAction?.title || infoSeller || null,
    seller_url: l5.website_url || null,
    primary_genre: primaryGenre,
    download_price: priceNum,
    formatted_price: priceFmt,
    rating: ratingVal,
    rating_count: ratingCnt,
    current_version_rating: ratingVal,
    release_date: oldestVh?.release_date || null,
    age_days: parseDaysAgoIsoLocal(oldestVh?.release_date),
    last_updated: latestVh?.release_date || null,
    days_since_update: parseDaysAgoIsoLocal(latestVh?.release_date),
    version: latestVh?.version || null,
    minimum_os_version: null,
    file_size_mb: sizeMb,
    languages: langParsed.languages,
    missing_tier1_locales: langParsed.missing_tier1_locales,
    has_iap_badge: Boolean(l5.has_iap_badge || (l5.iap_tiers || []).length > 0),
    iap_tiers: l5.iap_tiers || [],
    rating_histogram: ratingHistogram,
    version_history: vh,
    featured_pain_quotes: featuredPainQuotes,
    store_url: page.canonicalURL || `${HTTPS_PROTO}${APPS_HOST}/${cc.toLowerCase()}/app/id${aid}`,
  };
}

async function fetchSingleAppleCatalogAppJs(appId, country = "US") {
  const aid = String(appId || "").trim();
  if (!/^\d+$/.test(aid)) return null;
  const cc = String(country || "US").toUpperCase();
  try {
    const url = `${HTTPS_PROTO}${APPS_HOST}/api/apps/v1/catalog/${cc.toLowerCase()}/apps?ids=${aid}&platform=iphone&l=en-US&include=top-in-apps,merchandised-in-apps,reviews&extend=versionHistory,websiteUrl`;
    const resp = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
        Accept: "application/json",
        Referer: `${HTTPS_PROTO}${APPS_HOST}/${cc.toLowerCase()}/iphone/today`,
      },
    });
    if (resp.ok) {
      const json = await resp.json();
      const item = Array.isArray(json?.data) ? json.data[0] : null;
      const parsed = parseAppleCatalogItemJs(item, cc);
      if (parsed) return parsed;
    }
  } catch {
    // Fall through to ShelfBasedProductPage SSR parser
  }

  // Edge-immune fallback: ProductPage SSR (`serialized-server-data`) succeeds on Cloudflare Workers!
  try {
    const l5 = await fetchAppleMzStoreL5Data(aid, cc);
    const parsedSsr = parseShelfBasedProductPageJs(aid, cc, l5);
    if (parsedSsr) return parsedSsr;
  } catch {
    // Ignore
  }
  return null;
}

async function fetchAppleCatalogBatchJs(appIds, country = "US") {
  const cleanIds = Array.from(
    new Set((appIds || []).map((x) => String(x || "").trim()).filter((x) => /^\d+$/.test(x)))
  ).slice(0, 10);
  if (cleanIds.length === 0) return [];
  const cc = String(country || "US").toUpperCase();
  const results = await Promise.all(
    cleanIds.map((id) => fetchSingleAppleCatalogAppJs(id, cc))
  );
  return results.filter(Boolean);
}

function extractRankedAppIdsFromSearchHtml(html, maxIds = 15, cc = "US") {
  if (!html || typeof html !== "string") return { ids: [], ssrLockups: new Map(), ssrKind: "no_html" };
  const mSsr = html.match(/<script[^>]*id="serialized-server-data"[^>]*>([\s\S]*?)<\/script>/i);
  const ranked = [];
  const seen = new Set();
  const ssrLockups = new Map();
  const pushId = (val, meta = null) => {
    const s = String(val || "").trim();
    if (/^\d{8,11}$/.test(s) && Number(s) >= 280000000) {
      if (!seen.has(s)) {
        seen.add(s);
        ranked.push(s);
      }
      if (meta && (meta.title || meta.name) && !ssrLockups.has(s)) {
        ssrLockups.set(s, {
          app_id: s,
          country: cc,
          bundle_id: null,
          name: String(meta.title || meta.name).trim(),
          subtitle: meta.subtitle ? String(meta.subtitle).trim() : null,
          seller_name: null,
          seller_url: null,
          primary_genre: "Utilities",
          download_price: 0,
          formatted_price: "Free",
          rating: null,
          rating_count: 0,
          current_version_rating: null,
          age_days: null,
          days_since_update: null,
          version: null,
          missing_tier1_locales: [],
          has_iap_badge: true,
          iap_tiers: [],
          store_url: `${HTTPS_PROTO}${APPS_HOST}/${cc.toLowerCase()}/app/id${s}`,
        });
      }
    }
  };

  let ssrKind = "no_ssr";
  if (mSsr && mSsr[1]) {
    try {
      const root = JSON.parse(mSsr[1].trim());
      const entry0 = Array.isArray(root?.data) ? root.data[0] : root;
      ssrKind = String(entry0?.data?.$kind || entry0?.intent?.$kind || "unknown_kind");
      if (ssrKind.toLowerCase().includes("today")) {
        return { ids: [], ssrLockups, ssrKind };
      }
      const walk = (node) => {
        if (!node || typeof node !== "object" || ranked.length >= maxIds) return;
        if (Array.isArray(node)) {
          for (const el of node) walk(el);
          return;
        }
        if (node.adamId) pushId(node.adamId, node);
        const nodeKind = String(node.$kind || "").toLowerCase();
        const isDev =
          nodeKind.includes("artist") ||
          nodeKind.includes("developer") ||
          nodeKind.includes("shelf") ||
          String(node.url || node.pageUrl || "").includes("/developer/");
        if (
          !isDev &&
          node.id &&
          (nodeKind.includes("lockup") ||
            node.subtitle ||
            node.icon ||
            node.artwork)
        ) {
          pushId(node.id, node);
        }
        const candUrl =
          node.url ||
          node.pageUrl ||
          node.clickAction?.pageUrl ||
          node.clickAction?.destination?.url ||
          "";
        if (typeof candUrl === "string" && candUrl.includes("/app/")) {
          const mId = candUrl.match(/\/app\/(?:[^"'\s<>]*\/)?id(\d{8,11})/i);
          if (mId) pushId(mId[1], node);
        }
        if (node.clickAction?.destination?.adamId) {
          pushId(node.clickAction.destination.adamId, node);
        }
        if (node.clickAction?.destination?.id && !isDev) {
          pushId(node.clickAction.destination.id, node);
        }
        for (const v of Object.values(node)) {
          if (v && typeof v === "object") walk(v);
        }
      };
      walk(entry0?.data || root);
    } catch {
      ssrKind = "json_parse_err";
    }
  }

  if (ranked.length === 0 && !ssrKind.toLowerCase().includes("today")) {
    for (const m of html.matchAll(/\/app\/(?:[^"'\s<>\\]+\/)?id(\d{8,11})/gi)) {
      pushId(m[1]);
      if (ranked.length >= maxIds) break;
    }
  }
  return { ids: ranked, ssrLockups, ssrKind };
}

async function fetchMzStoreSearchCompetitorsJs(keyword, country = "US", limit = 15, rawEnv = null) {
  const kw = String(keyword || "").trim();
  if (!kw) return [];
  const cc = String(country || "US").toUpperCase();
  const cap = Math.max(1, Math.min(25, Number(limit || 15)));
  const sf = STOREFRONT_HEADERS[cc] || STOREFRONT_HEADERS.US;
  let debugSsr = "";

  // Path 1: Web Storefront Search SSR + Parallel Single-ID Tokenless Catalog Hydration
  try {
    const webResp = await fetch(
      `${HTTPS_PROTO}${APPS_HOST}/${cc.toLowerCase()}/iphone/search?term=${encodeURIComponent(kw)}`,
      {
        headers: {
          "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
          "Accept-Language": "en-US,en;q=0.9",
        },
      }
    );
    debugSsr = `web:${webResp.status}`;
    if (webResp.ok) {
      const html = await webResp.text();
      const { ids: ssrIds, ssrLockups, ssrKind } = extractRankedAppIdsFromSearchHtml(html, cap, cc);
      debugSsr += `(${ssrKind},ids=${ssrIds.length})`;
      if (ssrIds.length > 0) {
        const catalogApps = await fetchAppleCatalogBatchJs(ssrIds, cc);
        if (catalogApps.length > 0) {
          return catalogApps.slice(0, cap);
        }
        const fallbackApps = ssrIds.map((id) => ssrLockups.get(id)).filter(Boolean);
        if (fallbackApps.length > 0) {
          return fallbackApps.slice(0, cap);
        }
      }
    }
  } catch (e) {
    debugSsr = `web_err:${e?.message || "err"}`;
  }

  // Path 2: Native Storefront JSON Search + Tokenless Catalog Batch
  try {
    const mzResp = await fetch(
      `${HTTPS_PROTO}${HINTS_HOST}/WebObjects/MZStore.woa/wa/search?clientApplication=Software&term=${encodeURIComponent(kw)}`,
      {
        headers: {
          "X-Apple-Store-Front": sf,
          "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Safari/605.1.15",
          Accept: "application/json",
        },
      }
    );
    if (mzResp.ok) {
      const mzData = await mzResp.json();
      const bubbles = Array.isArray(mzData?.pageData?.bubbles)
        ? mzData.pageData.bubbles
        : Array.isArray(mzData?.bubbles)
          ? mzData.bubbles
          : [];
      const lockups =
        mzData?.storePlatformData?.["native-search-lockup"]?.results ||
        mzData?.storePlatformData?.lockup?.results ||
        {};
      const rankedIds = [];
      const seen = new Set();
      for (const b of bubbles) {
        for (const entry of b?.results || []) {
          const idStr = String(entry?.id || "").trim();
          if (/^\d+$/.test(idStr) && !seen.has(idStr)) {
            seen.add(idStr);
            rankedIds.push(idStr);
            if (rankedIds.length >= cap) break;
          }
        }
        if (rankedIds.length >= cap) break;
      }
      if (rankedIds.length > 0) {
        const catalogApps = await fetchAppleCatalogBatchJs(rankedIds, cc);
        if (catalogApps.length > 0) return catalogApps.slice(0, cap);
        return rankedIds
          .map((id) => normalizeMzStoreLockupJs(lockups[id], cc))
          .filter(Boolean)
          .slice(0, cap);
      }
    }
  } catch {}

  // Path 3: D1 Warehouse Resilience Fallback + Live Tokenless Catalog Hydration
  if (rawEnv?.DB) {
    const env = await ensureD1Schema(rawEnv);
    const tokens = kw
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 3)
      .slice(0, 3);
    if (tokens.length > 0) {
      const conds = tokens.map(
        () => "(LOWER(a.name) LIKE ? OR LOWER(COALESCE(a.subtitle, '')) LIKE ?)"
      );
      const binds = [cc];
      for (const tk of tokens) {
        binds.push(`%${tk}%`, `%${tk}%`);
      }
      let rows =
        (
          await env.DB.prepare(
            `SELECT a.app_id FROM apps a WHERE a.country = ? AND ${conds.join(" AND ")} ORDER BY a.rating_count DESC LIMIT ?`
          )
            .bind(...binds, cap)
            .all()
        ).results || [];
      if (rows.length < 3 && tokens.length > 1) {
        const orBinds = [cc];
        const orConds = tokens.map((tk) => {
          orBinds.push(`%${tk}%`, `%${tk}%`);
          return "(LOWER(a.name) LIKE ? OR LOWER(COALESCE(a.subtitle, '')) LIKE ?)";
        });
        rows =
          (
            await env.DB.prepare(
              `SELECT a.app_id FROM apps a WHERE a.country = ? AND (${orConds.join(" OR ")}) ORDER BY a.rating_count DESC LIMIT ?`
            )
              .bind(...orBinds, cap)
              .all()
          ).results || [];
      }
      const d1Ids = rows.map((r) => String(r.app_id));
      if (d1Ids.length > 0) {
        const catalogApps = await fetchAppleCatalogBatchJs(d1Ids, cc);
        if (catalogApps.length > 0) return catalogApps.slice(0, cap);
      }
    }
  }

  throw new Error(`No App Store competitors found for '${kw}' (${cc}) [${debugSsr}]`);
}

async function fetchLiveAppleHintsJs(keyword, country = "US", rawEnv = null) {
  const rawKw = String(keyword || "").trim();
  const term = encodeURIComponent(rawKw);
  const cc = String(country || "US").toUpperCase();
  const sf = STOREFRONT_HEADERS[cc] || STOREFRONT_HEADERS.US;
  try {
    const resp = await fetch(
      `${HTTPS_PROTO}${HINTS_HOST}/WebObjects/MZSearchHints.woa/wa/hints?clientApplication=Software&term=${term}`,
      {
        headers: {
          "X-Apple-Store-Front": sf,
          "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Safari/605.1.15",
        },
      }
    );
    if (resp.ok) {
      const txt = await resp.text();
      if (txt.trim().startsWith("{")) {
        const j = JSON.parse(txt);
        const arr = (j?.hints || []).slice(0, 15).map((h, i) => ({
          rank: i + 1,
          hint_term: String(h?.term || h || "").trim(),
          priority: Number(h?.priority || 0) || null,
        }));
        if (arr.length > 0) return arr;
      }
      const dicts = [...txt.matchAll(/<dict>([\s\S]*?)<\/dict>/gi)].map((m) => m[1]);
      const out = [];
      for (const d of dicts) {
        const tMatch = d.match(/<key>\s*term\s*<\/key>\s*<string>([\s\S]*?)<\/string>/i);
        if (!tMatch) continue;
        const pMatch = d.match(/<key>\s*priority\s*<\/key>\s*<integer>\s*(\d+)\s*<\/integer>/i);
        const cleanTerm = tMatch[1]
          .replace(/&amp;/g, "&")
          .replace(/&lt;/g, "<")
          .replace(/&gt;/g, ">")
          .trim();
        if (cleanTerm) {
          out.push({
            rank: out.length + 1,
            hint_term: cleanTerm,
            priority: pMatch ? Number(pMatch[1]) : null,
          });
        }
      }
      if (out.length > 0) return out.slice(0, 15);
    }
  } catch {}

  if (rawEnv?.DB && rawKw) {
    try {
      const env = await ensureD1Schema(rawEnv);
      const firstWord = rawKw.toLowerCase().split(/\s+/)[0];
      const rows =
        (
          await env.DB.prepare(
            `SELECT search_term, popularity_1_100 FROM asa_search_terms
             WHERE country = ? AND (LOWER(search_term) LIKE ? OR LOWER(search_term) LIKE ?)
             ORDER BY popularity_1_100 DESC LIMIT 12`
          )
            .bind(cc, `%${rawKw.toLowerCase()}%`, `%${firstWord}%`)
            .all()
        ).results || [];
      return rows.map((r, idx) => ({
        rank: idx + 1,
        hint_term: r.search_term,
        official_asa_sp: Number(r.popularity_1_100),
      }));
    } catch {}
  }
  return [];
}

async function runLiveAppleSerpProbe(
  keyword,
  { country = "US", enrichTopL5 = true, limit = 10, rawEnv = null } = {}
) {
  const kw = String(keyword || "").trim();
  if (!kw) throw new Error("Missing required parameter: keyword");
  const cc = String(country || "US").toUpperCase();
  const cap = Math.max(5, Math.min(15, Number(limit || 10)));

  const [hints, normResults] = await Promise.all([
    fetchLiveAppleHintsJs(kw, cc, rawEnv),
    fetchMzStoreSearchCompetitorsJs(kw, cc, cap, rawEnv),
  ]);

  const competitors = normResults.slice(0, cap).map((norm, idx) => ({
    rank: idx + 1,
    search_rank: idx + 1,
    app_id: norm.app_id,
    bundle_id: norm.bundle_id,
    name: norm.name,
    subtitle: norm.subtitle,
    seller_name: norm.seller_name,
    seller_url: norm.seller_url,
    primary_genre: norm.primary_genre,
    download_price: norm.download_price,
    formatted_price: norm.formatted_price,
    rating: norm.rating,
    rating_count: norm.rating_count,
    current_version_rating: norm.current_version_rating,
    age_days: norm.age_days,
    days_since_update: norm.days_since_update,
    version: norm.version,
    missing_tier1_locales: norm.missing_tier1_locales,
    has_iap_badge: Boolean(norm.has_iap_badge),
    iap_tiers: Array.isArray(norm.iap_tiers) ? norm.iap_tiers : [],
    store_url: norm.store_url,
    verify_urls: makeVerifyUrls(norm.app_id, cc),
  }));

  if (enrichTopL5 && competitors.length > 0) {
    const needL5 = competitors
      .slice(0, Math.min(5, competitors.length))
      .filter((c) => c.has_iap_badge && (!c.iap_tiers || c.iap_tiers.length === 0));
    if (needL5.length > 0) {
      await Promise.all(
        needL5.map(async (comp) => {
          const l5 = await fetchAppleMzStoreL5Data(comp.app_id, cc);
          if (l5) {
            comp.subtitle = l5.subtitle || comp.subtitle;
            comp.has_iap_badge = Boolean(l5.has_iap_badge || comp.has_iap_badge);
            comp.iap_tiers = l5.iap_tiers || [];
            comp.seller_url = comp.seller_url || l5.website_url || null;
          }
        })
      );
    }
  }

  for (const c of competitors) {
    c.revenue_estimate = estimateAppRevenue(c);
    c.growth_attribution = analyzeCompetitorGrowth(c, kw.toLowerCase(), hints);
  }

  const ratingsSorted = competitors
    .map((c) => Number(c.rating_count || 0))
    .sort((a, b) => a - b);
  const medianRatings =
    ratingsSorted.length > 0
      ? ratingsSorted[Math.floor(ratingsSorted.length / 2)]
      : 0;
  const dominantCategory = competitors[0]?.primary_genre || "Utilities";
  const cloneCount = competitors.filter(
    (c) => c.age_days !== null && c.age_days <= 90 && c.rating_count < 30
  ).length;
  const painTargets = competitors
    .slice(0, 5)
    .filter(
      (c) =>
        (c.rating !== null && c.rating < 4.1) ||
        (c.days_since_update !== null && c.days_since_update >= 240)
    ).length;
  const missingAvg =
    competitors.slice(0, 5).reduce((s, c) => s + (c.missing_tier1_locales?.length || 0), 0) /
    Math.max(1, Math.min(5, competitors.length));

  const virtualTask = {
    keyword: kw.toLowerCase(),
    category: dominantCategory,
    median_rating_count: medianRatings,
    clone_stampede_count: cloneCount,
    pain_target_count: painTargets,
    top5_missing_locale_avg: Number(missingAvg.toFixed(1)),
    cost_profile: "on_device",
    search_hints: hints,
  };

  const top5 = competitors.slice(0, 5);
  const marketEstimate = aggregateMarketEstimate(top5);
  virtualTask.market_estimate = marketEstimate;
  const organicDifficulty = computeOrganicRankingDifficulty(virtualTask, competitors);
  const asaEconomics = simulateAsaAcquisitionEconomics(virtualTask, top5);
  const replicability = analyzeTrackReplicability(virtualTask, top5);

  return {
    provenance: "live_apple_official_catalog_serp_and_l5_probe_zero_d1_cost",
    probed_at: new Date().toISOString(),
    keyword: kw.toLowerCase(),
    country: cc,
    inferred_category: dominantCategory,
    autocomplete_hints: hints,
    serp_summary: {
      total_returned: competitors.length,
      median_rating_count: medianRatings,
      pain_or_stale_in_top5: painTargets,
      clones_90d_count: cloneCount,
      top5_missing_tier1_locales_avg: virtualTask.top5_missing_locale_avg,
    },
    organic_ranking_difficulty: organicDifficulty,
    replicability: {
      grade: replicability.grade,
      score: replicability.score,
      verdict_label: replicability.verdict_label,
      how_they_grew_summary: replicability.how_they_grew_summary,
      follow_playbook: replicability.follow_playbook,
      dominant_engine: replicability.dominant_engine,
    },
    market_estimate: marketEstimate,
    asa_acquisition_economics: asaEconomics,
    competitors,
  };
}

export async function callExpandedAiTool(name, args = {}, rawEnv) {
  const cc = String(args?.country || rawEnv?.DEFAULT_COUNTRY || "US").toUpperCase();

  if (name === "shipfast_decision_playbook") {
    const topic = String(args?.topic || "all").trim().toLowerCase();
    if (topic !== "all" && AI_PLAYBOOKS[topic]) {
      return {
        ok: true,
        topic,
        playbook: AI_PLAYBOOKS[topic],
      };
    }
    return {
      ok: true,
      topic: "all",
      playbooks: AI_PLAYBOOKS,
    };
  }

  if (name === "shipfast_live_apple_serp") {
    return runLiveAppleSerpProbe(args?.keyword, {
      country: cc,
      enrichTopL5: args?.enrich_top_l5 !== false,
      limit: Number(args?.limit || 10),
      rawEnv,
    });
  }

  if (name === "shipfast_live_app_probe") {
    const rawTarget = String(args?.app || args?.app_id || "").trim();
    if (!rawTarget) throw new Error("Missing required parameter: app");
    const qInfo = parseAppSearchQuery(rawTarget);
    let targetAppId = qInfo.exactAppId || "";
    let preFetchedCatalog = null;

    if (!targetAppId) {
      const candidates = await fetchMzStoreSearchCompetitorsJs(qInfo.clean, cc, 6, rawEnv);
      const exactBundle = qInfo.looksLikeBundleId
        ? candidates.find((c) => String(c.bundle_id || "").toLowerCase() === qInfo.clean.toLowerCase())
        : null;
      const chosen = exactBundle || candidates[0] || null;
      if (!chosen) {
        throw new Error(`App '${rawTarget}' not found on ${cc} App Store`);
      }
      targetAppId = chosen.app_id;
      preFetchedCatalog = chosen;
    }

    const [catBatch, revBundle] = await Promise.all([
      preFetchedCatalog ? Promise.resolve([preFetchedCatalog]) : fetchAppleCatalogBatchJs([targetAppId], cc),
      fetchAppleCustomerReviewsPageJs(targetAppId, cc),
    ]);

    let catApp = catBatch[0] || null;
    if (!catApp && rawEnv?.DB) {
      const env = await ensureD1Schema(rawEnv);
      const d1Row = await env.DB.prepare("SELECT * FROM apps WHERE app_id = ? AND country = ?")
        .bind(targetAppId, cc)
        .first();
      if (d1Row) {
        const parseJsonCol = (v, fb) => {
          if (!v) return fb;
          try {
            return typeof v === "string" ? JSON.parse(v) : v;
          } catch {
            return fb;
          }
        };
        catApp = {
          app_id: String(d1Row.app_id),
          bundle_id: d1Row.bundle_id,
          name: d1Row.name,
          subtitle: d1Row.subtitle,
          promotional_text: d1Row.promotional_text,
          seller_name: d1Row.seller_name,
          seller_url: d1Row.seller_url,
          primary_genre: d1Row.primary_genre || "Utilities",
          download_price: Number(d1Row.download_price || 0),
          formatted_price: d1Row.formatted_price || "Free",
          rating: d1Row.rating !== null ? Number(d1Row.rating) : null,
          rating_count: Number(d1Row.rating_count || 0),
          current_version_rating: d1Row.current_version_rating,
          release_date: d1Row.release_date,
          age_days: d1Row.age_days,
          last_updated: d1Row.last_updated,
          days_since_update: d1Row.days_since_update,
          version: d1Row.version,
          minimum_os_version: d1Row.minimum_os_version,
          file_size_mb: d1Row.file_size_bytes
            ? Number((Number(d1Row.file_size_bytes) / 1048576).toFixed(1))
            : null,
          languages: parseJsonCol(d1Row.languages_json, []),
          missing_tier1_locales: parseJsonCol(d1Row.missing_tier1_locales_json, []),
          has_iap_badge: Boolean(d1Row.has_iap_badge),
          iap_tiers: parseJsonCol(d1Row.iap_tiers_json, []),
          rating_histogram: parseJsonCol(d1Row.rating_histogram_json, null),
          version_history: parseJsonCol(d1Row.version_history_json, []),
          featured_pain_quotes: [],
          store_url:
            d1Row.store_url ||
            `${HTTPS_PROTO}${APPS_HOST}/${cc.toLowerCase()}/app/id${d1Row.app_id}`,
        };
      }
    }

    if (!catApp) {
      throw new Error(`App '${rawTarget}' not found on ${cc} App Store`);
    }

    const fullApp = {
      app_id: catApp.app_id,
      bundle_id: catApp.bundle_id,
      name: catApp.name,
      subtitle: catApp.subtitle,
      promotional_text: catApp.promotional_text,
      seller_name: catApp.seller_name,
      seller_url: catApp.seller_url,
      primary_genre: catApp.primary_genre,
      download_price: catApp.download_price,
      formatted_price: catApp.formatted_price,
      rating: catApp.rating,
      rating_count: catApp.rating_count,
      current_version_rating: catApp.current_version_rating,
      release_date: catApp.release_date,
      age_days: catApp.age_days,
      last_updated: catApp.last_updated,
      days_since_update: catApp.days_since_update,
      version: catApp.version,
      minimum_os_version: catApp.minimum_os_version,
      file_size_mb: catApp.file_size_mb,
      languages: catApp.languages,
      missing_tier1_locales: catApp.missing_tier1_locales,
      has_iap_badge: Boolean(catApp.has_iap_badge),
      iap_tiers: catApp.iap_tiers || [],
      rating_histogram: catApp.rating_histogram || null,
      version_history: (catApp.version_history || []).slice(0, 10),
      written_reviews_last_30d: revBundle?.written_reviews_last_30d ?? 0,
      est_monthly_written_reviews: revBundle?.est_monthly_written_reviews ?? 0,
      store_url: catApp.store_url,
    };
    fullApp.revenue_estimate = estimateAppRevenue(fullApp);

    let painQuotes = [...(revBundle?.pain_quotes || []), ...(catApp.featured_pain_quotes || [])];
    if (painQuotes.length === 0 && rawEnv?.DB) {
      try {
        const env = await ensureD1Schema(rawEnv);
        painQuotes =
          (
            await env.DB.prepare(
              `SELECT rating, title, body, version, days_ago
               FROM pain_reviews
               WHERE app_id = ? AND country = ?
               ORDER BY COALESCE(days_ago, 9999) ASC
               LIMIT 30`
            )
              .bind(fullApp.app_id, cc)
              .all()
          ).results || [];
      } catch {}
    }

    const painClusters = clusterPainReviews(painQuotes);
    const gplay =
      args?.probe_google_play !== false
        ? await probeGooglePlayCounterpart(fullApp)
        : null;

    return {
      provenance: "live_apple_official_catalog_l3_l4_l5_and_google_play_teardown",
      probed_at: new Date().toISOString(),
      country: cc,
      app: fullApp,
      pain_clusters: painClusters,
      sample_pain_reviews: painQuotes.slice(0, 8),
      google_play_counterpart: gplay,
      ad_verify_links: buildCompetitorAdVerifyLinks(fullApp.name, fullApp.seller_name, cc),
      verify_urls: makeVerifyUrls(fullApp.app_id, cc),
    };
  }

  if (name === "shipfast_find_golden_wedges") {
    const grade = String(args?.grade || "SA").toUpperCase();
    const maxDiff = Number(args?.max_difficulty ?? 48);
    const minCpt = Number(args?.min_breakeven_cpt ?? 1.15);
    const minRev = Number(args?.min_monthly_revenue ?? 0);
    const limit = Math.max(1, Math.min(30, Number(args?.limit || 12)));

    const listOut = await getOpportunitiesData(rawEnv, {
      country: cc,
      stage: "SCANNED",
      replicability: grade,
      min_monthly_revenue: minRev,
      sort: "score_desc",
    });

    const byKw = new Map((listOut.items || []).map((it) => [String(it.keyword).toLowerCase(), it]));
    const preFiltered = (listOut.items || []).filter((it) => {
      const listDiff = it.organic_difficulty?.score ?? 99;
      const listCpt = it.asa_economics?.outputs?.breakeven_cpt_usd ?? 0;
      return listDiff <= maxDiff + 10 && listCpt >= minCpt - 0.15;
    });

    const enriched = await Promise.all(
      preFiltered.slice(0, 40).map(async (it) => {
        const det = await getOpportunityDetailData(rawEnv, it.keyword, cc);
        if (!det) return null;
        const diff = det.organic_difficulty?.score ?? 99;
        const maxCpt = det.asa_economics?.outputs?.breakeven_cpt_usd ?? 0;
        if (diff > maxDiff || maxCpt < minCpt) return null;

        const parentKey = String(det.source_seed || "").toLowerCase();
        const parentItem = parentKey && parentKey !== det.keyword ? byKw.get(parentKey) : null;
        const parentDiff = parentItem?.organic_difficulty?.score ?? null;
        const gpMatched = (det.competitors || [])
          .slice(0, 5)
          .filter((c) => c.cross_platform?.matched);

        return {
          keyword: det.keyword,
          category: det.category,
          source_seed: det.source_seed,
          replicability_grade: det.replicability?.grade,
          replicability_score: det.replicability?.score,
          win_score: det.opportunity_score,
          official_asa_sp: det.asa_popularity ?? parentItem?.asa_popularity ?? null,
          asa_sp_note:
            det.asa_popularity !== null && det.asa_popularity !== undefined
              ? "exact_track_sp"
              : parentItem?.asa_popularity
                ? `inherited_parent_seed_sp (${parentKey}: ${parentItem.asa_popularity})`
                : "long_tail_outside_top500",
          asa_15m_trend: det.asa_trend?.label || parentItem?.asa_trend?.label || null,
          organic_difficulty_score: diff,
          organic_difficulty_label: det.organic_difficulty?.label,
          parent_seed_difficulty_score: parentDiff,
          difficulty_drop_vs_parent:
            parentDiff !== null ? Number((parentDiff - diff).toFixed(1)) : null,
          median_rating_count: det.median_rating_count,
          asa_breakeven_cpt_usd: maxCpt,
          asa_safe_3x_cpt_usd: det.asa_economics?.outputs?.safe_3x_cpt_usd,
          category_benchmark_cpt_usd: det.asa_economics?.inputs?.cpt_usd,
          roas_at_benchmark_cpt: det.asa_economics?.outputs?.roas_multiple,
          net_ltv_usd: det.asa_economics?.inputs?.net_ltv_usd,
          top5_total_monthly_revenue_mid_usd: det.market_estimate?.total_monthly_revenue_mid || 0,
          top5_subscription_mrr_mid_usd: det.market_estimate?.subscription_mrr_mid || 0,
          google_play_top5_verified: `${gpMatched.length}/5`,
          google_play_highest_bracket:
            gpMatched[0]?.cross_platform?.gplay_installs_text || "iOS-only",
          follow_playbook: det.replicability?.follow_playbook || "",
        };
      })
    );

    const winners = enriched
      .filter(Boolean)
      .sort(
        (a, b) =>
          b.roas_at_benchmark_cpt * 35 +
          (100 - b.organic_difficulty_score) * 0.4 +
          b.win_score * 0.35 -
          (a.roas_at_benchmark_cpt * 35 +
            (100 - a.organic_difficulty_score) * 0.4 +
            a.win_score * 0.35)
      )
      .slice(0, limit);

    return {
      provenance_contract: PROVENANCE_TIERS,
      criteria: {
        grade,
        max_difficulty: maxDiff,
        min_breakeven_cpt_usd: minCpt,
        min_monthly_revenue_usd: minRev,
      },
      total_qualified: winners.length,
      items: winners,
    };
  }

  if (name === "shipfast_track_arena") {
    const kw = String(args?.keyword || "").trim();
    if (!kw) throw new Error("Missing required parameter: keyword");
    const arena = await getTrackCompetitorArenaData(rawEnv, kw, {
      country: cc,
      days: Number(args?.days || 30),
    });
    if (!arena) throw new Error(`Track '${kw}' not found in ${cc} database`);
    return {
      provenance: "official_apple_metadata_plus_hhi_and_6axis_moat_model",
      ...arena,
    };
  }

  if (name === "shipfast_compare_tracks") {
    const kws = parseStringListArg(args?.keywords).slice(0, 5);
    if (kws.length < 2) {
      throw new Error("Provide 2 to 5 comma-separated keywords in `keywords`");
    }
    const cptOverride =
      args?.cpt_usd !== undefined && Number.isFinite(Number(args.cpt_usd))
        ? { cptUsd: Number(args.cpt_usd) }
        : {};

    const rows = await Promise.all(
      kws.map(async (kw) => {
        const det = await getOpportunityDetailData(rawEnv, kw, cc);
        if (!det) {
          // Live fallback for unindexed keywords!
          const live = await runLiveAppleSerpProbe(kw, { country: cc, enrichTopL5: true, limit: 10, rawEnv });
          const econ =
            Object.keys(cptOverride).length > 0
              ? simulateAsaAcquisitionEconomics(
                  { category: live.inferred_category },
                  live.competitors.slice(0, 5),
                  cptOverride
                )
              : live.asa_acquisition_economics;
          return {
            keyword: live.keyword,
            source: "live_apple_serp",
            category: live.inferred_category,
            replicability_grade: live.replicability.grade,
            replicability_score: live.replicability.score,
            win_score: null,
            official_asa_sp: null,
            asa_15m_trend: null,
            organic_difficulty_score: live.organic_ranking_difficulty.score,
            organic_difficulty_label: live.organic_ranking_difficulty.label,
            median_rating_count: live.serp_summary.median_rating_count,
            asa_breakeven_cpt_usd: econ.outputs.breakeven_cpt_usd,
            roas_multiple: econ.outputs.roas_multiple,
            paid_user_cac_usd: econ.outputs.paid_user_cac_usd,
            net_ltv_usd: econ.inputs.net_ltv_usd,
            top5_total_monthly_revenue_mid_usd: live.market_estimate.total_monthly_revenue_mid,
            top5_subscription_mrr_mid_usd: live.market_estimate.subscription_mrr_mid,
            google_play_verified_in_top5: null,
          };
        }

        const econ =
          Object.keys(cptOverride).length > 0
            ? simulateAsaAcquisitionEconomics(det, det.competitors, cptOverride)
            : det.asa_economics;
        const gpCnt = (det.competitors || []).slice(0, 5).filter((c) => c.cross_platform?.matched).length;
        return {
          keyword: det.keyword,
          source: "d1_warehouse",
          category: det.category,
          replicability_grade: det.replicability?.grade,
          replicability_score: det.replicability?.score,
          win_score: det.opportunity_score,
          official_asa_sp: det.asa_popularity ?? null,
          asa_15m_trend: det.asa_trend?.label || null,
          organic_difficulty_score: det.organic_difficulty?.score,
          organic_difficulty_label: det.organic_difficulty?.label,
          median_rating_count: det.median_rating_count,
          asa_breakeven_cpt_usd: econ?.outputs?.breakeven_cpt_usd,
          roas_multiple: econ?.outputs?.roas_multiple,
          paid_user_cac_usd: econ?.outputs?.paid_user_cac_usd,
          net_ltv_usd: econ?.inputs?.net_ltv_usd,
          top5_total_monthly_revenue_mid_usd: det.market_estimate?.total_monthly_revenue_mid || 0,
          top5_subscription_mrr_mid_usd: det.market_estimate?.subscription_mrr_mid || 0,
          google_play_verified_in_top5: `${gpCnt}/5`,
        };
      })
    );

    const scored = rows.map((r) => {
      const gradeBonus = r.replicability_grade === "S" ? 25 : r.replicability_grade === "A" ? 15 : r.replicability_grade === "D" ? -30 : 0;
      const diffEase = 100 - Number(r.organic_difficulty_score ?? 60);
      const revScore = Math.min(25, Math.log10(Number(r.top5_subscription_mrr_mid_usd || r.top5_total_monthly_revenue_mid_usd || 0) + 100) * 5);
      const roasScore = Math.min(25, Number(r.roas_multiple || 0) * 18);
      const composite = Number((gradeBonus + diffEase * 0.38 + revScore + roasScore).toFixed(1));
      return { ...r, pk_composite_index: composite };
    });
    scored.sort((a, b) => b.pk_composite_index - a.pk_composite_index);
    const best = scored[0];

    return {
      compared_count: scored.length,
      recommended_winner: {
        keyword: best.keyword,
        pk_composite_index: best.pk_composite_index,
        rationale: `综合最优：可复制评级 ${best.replicability_grade}，自然排名难度 ${best.organic_difficulty_score}/100，ASA 盈亏红线 CPT $${best.asa_breakeven_cpt_usd}（ROAS ${best.roas_multiple}x），Top-5 订阅 MRR 中位数 $${best.top5_subscription_mrr_mid_usd}/月。`,
      },
      matrix: scored,
    };
  }

  if (name === "shipfast_pain_clusters") {
    const env = await ensureD1Schema(rawEnv);
    const kw = String(args?.keyword || "").trim().toLowerCase();
    const aid = String(args?.app_id || "").trim();
    const q = String(args?.q || "").trim();
    const limit = Math.max(5, Math.min(50, Number(args?.limit || 20)));

    let quotes = [];
    let scopeLabel = "";

    if (kw) {
      const det = await getOpportunityDetailData(env, kw, cc);
      if (!det) throw new Error(`Track '${kw}' not found in ${cc} database`);
      quotes = det.all_pain_quotes || [];
      scopeLabel = `track:${kw}`;
    } else if (aid) {
      const traj = await getAppTrajectoryDetail(env, aid, { country: cc, days: 30 });
      if (!traj) throw new Error(`App '${aid}' not found`);
      quotes = traj.pain_quotes || [];
      scopeLabel = `app:${traj.app?.name || aid}`;
    } else {
      const qLike = q ? safeLikePattern(q, 42) : "";
      const sql = qLike
        ? `SELECT p.app_id, a.name AS app_name, p.rating, p.title, p.body, p.version, p.days_ago
           FROM pain_reviews p
           LEFT JOIN apps a ON a.app_id = p.app_id AND a.country = p.country
           WHERE p.country = ? AND (LOWER(p.title) LIKE ? OR LOWER(p.body) LIKE ?)
           ORDER BY COALESCE(p.days_ago, 9999) ASC
           LIMIT 120`
        : `SELECT p.app_id, a.name AS app_name, p.rating, p.title, p.body, p.version, p.days_ago
           FROM pain_reviews p
           LEFT JOIN apps a ON a.app_id = p.app_id AND a.country = p.country
           WHERE p.country = ?
           ORDER BY COALESCE(p.days_ago, 9999) ASC
           LIMIT 150`;
      const binds = qLike ? [cc, qLike, qLike] : [cc];
      quotes = (await env.DB.prepare(sql).bind(...binds).all()).results || [];
      scopeLabel = q ? `global_pain_search:${q}` : "global_recent_pain";
    }

    const clusters = clusterPainReviews(quotes);
    return {
      provenance: "official_apple_1_2_star_reviews_plus_6bucket_taxonomy",
      scope: scopeLabel,
      total_complaints_analyzed: quotes.length,
      clusters,
      verbatim_quotes: quotes.slice(0, limit),
    };
  }

  if (name === "shipfast_developer_empires") {
    return {
      provenance: "official_apple_publisher_grouping_plus_cohort_revenue_model",
      ...(await getDeveloperEmpiresData(rawEnv, {
        country: cc,
        min_apps: Number(args?.min_apps || 2),
        limit: Math.max(1, Math.min(60, Number(args?.limit || 20))),
        q: args?.q || "",
      })),
    };
  }

  if (name === "shipfast_asa_keywords") {
    const env = await ensureD1Schema(rawEnv);
    const countryFilter = String(args?.country || "US").toUpperCase();
    const genreFilter = String(args?.genre || "").trim().toUpperCase();
    const minSp = Math.max(1, Math.min(100, Number(args?.min_sp ?? 25)));
    const maxSp = Math.max(minSp, Math.min(100, Number(args?.max_sp ?? 100)));
    const excludeBrands = args?.exclude_brands !== false;
    const limit = Math.max(1, Math.min(100, Number(args?.limit || 30)));
    const qLike = safeLikePattern(args?.q || "", 42);

    const where = ["a.popularity_1_100 >= ?", "a.popularity_1_100 <= ?"];
    const binds = [minSp, maxSp];
    if (countryFilter !== "ALL") {
      where.unshift("a.country = ?");
      binds.unshift(countryFilter);
    }
    if (genreFilter && genreFilter !== "ALL") {
      where.push("UPPER(a.genre) = ?");
      binds.push(genreFilter);
    }
    if (qLike) {
      where.push("LOWER(a.search_term) LIKE ?");
      binds.push(qLike);
    }

    const fetchCap = Math.min(240, limit * (excludeBrands ? 3 : 1) + 20);
    const rows =
      (
        await env.DB.prepare(
          `SELECT a.country, a.genre, a.search_term, a.popularity_1_100,
                  a.popularity_in_genre, a.rank_in_genre, a.period_start,
                  t.stage AS radar_stage, t.opportunity_score AS radar_win_score
           FROM asa_search_terms a
           LEFT JOIN keyword_tasks t ON LOWER(t.keyword) = LOWER(a.search_term) AND t.country = a.country
           WHERE ${where.join(" AND ")}
           ORDER BY a.popularity_1_100 DESC, COALESCE(a.rank_in_genre, 9999) ASC
           LIMIT ?`
        )
          .bind(...binds, fetchCap)
          .all()
      ).results || [];

    const filtered = [];
    for (const r of rows) {
      const termLow = String(r.search_term || "").toLowerCase();
      if (
        excludeBrands &&
        MEGA_BRAND_STOPWORDS.some((b) => termLow === b.trim() || termLow.startsWith(b) || termLow.includes(` ${b.trim()}`))
      ) {
        continue;
      }
      filtered.push({
        country: r.country,
        genre: r.genre,
        search_term: r.search_term,
        official_sp_1_100: Number(r.popularity_1_100),
        popularity_in_genre: r.popularity_in_genre !== null ? Number(r.popularity_in_genre) : null,
        rank_in_genre: r.rank_in_genre !== null ? Number(r.rank_in_genre) : null,
        period_start: r.period_start || null,
        is_scanned_in_radar: r.radar_stage === "DONE",
        radar_win_score: r.radar_win_score !== null && r.radar_win_score !== undefined ? Number(r.radar_win_score) : null,
      });
      if (filtered.length >= limit) break;
    }

    return {
      provenance: "100_pct_official_apple_ads_search_term_popularity_api",
      filters: {
        country: countryFilter,
        genre: genreFilter || "ALL",
        q: args?.q || "",
        min_sp: minSp,
        max_sp: maxSp,
        exclude_brands: excludeBrands,
      },
      returned: filtered.length,
      items: filtered,
    };
  }

  if (name === "shipfast_compare_apps") {
    const rawList = parseStringListArg(args?.app_ids).slice(0, 5);
    if (rawList.length < 2) {
      throw new Error("Provide 2 to 5 comma-separated App IDs or App Store URLs in `app_ids`");
    }
    const ids = rawList
      .map((item) => parseAppSearchQuery(item).exactAppId || item.trim())
      .filter(Boolean);

    const dossiers = await Promise.all(
      ids.map(async (id) => {
        const d = await getAppTrajectoryDetail(rawEnv, id, { country: cc, days: 30 });
        if (!d) return { app_id: id, found: false };
        const app = d.app;
        const clusters = clusterPainReviews(d.pain_quotes || []);
        return {
          found: true,
          app_id: app.app_id,
          name: app.name,
          subtitle: app.subtitle,
          seller_name: app.seller_name,
          primary_genre: app.primary_genre,
          rating: app.rating,
          rating_count: app.rating_count,
          rating_delta_30d: d.summary?.rating_delta ?? 0,
          daily_rating_velocity: d.summary?.daily_rating_velocity ?? 0,
          age_days: app.age_days,
          days_since_update: app.days_since_update,
          missing_tier1_locales: app.missing_tier1_locales,
          iap_tiers: (app.iap_tiers || []).slice(0, 5),
          has_subscription: app.revenue_estimate?.has_subscription,
          effective_monthly_price_usd: app.revenue_estimate?.effective_monthly_price_usd,
          subscription_mrr_mid_usd: app.revenue_estimate?.subscription_mrr_mid || 0,
          total_monthly_revenue_mid_usd: app.revenue_estimate?.total_monthly_revenue_mid || 0,
          top_ranked_keywords: (d.ranked_keywords || []).slice(0, 4),
          top_pain_cluster: clusters[0]
            ? { label: clusters[0].label, share_pct: clusters[0].share_pct, wedge: clusters[0].wedge }
            : null,
          verify_urls: makeVerifyUrls(app.app_id, cc),
        };
      })
    );

    return {
      provenance: "official_apple_metadata_and_l5_iap_plus_cohort_revenue_model",
      compared_count: dossiers.length,
      apps: dossiers,
    };
  }

  if (name === "shipfast_execution_blueprint" || name === "shipfast_venture_memo") {
    const kw = String(args?.keyword || "").trim();
    if (!kw) throw new Error("Missing required parameter: keyword");
    let detail = await getOpportunityDetailData(rawEnv, kw, cc);
    let sourceMode = "d1_warehouse";

    if (!detail) {
      // Seamlessly support unindexed keywords via live Apple SERP probe!
      const live = await runLiveAppleSerpProbe(kw, { country: cc, enrichTopL5: true, limit: 10, rawEnv });
      sourceMode = "live_apple_serp";
      detail = {
        keyword: live.keyword,
        category: live.inferred_category,
        opportunity_score: live.replicability.score,
        median_rating_count: live.serp_summary.median_rating_count,
        clone_stampede_count: live.serp_summary.clones_90d_count,
        pain_target_count: live.serp_summary.pain_or_stale_in_top5,
        search_hints: live.autocomplete_hints,
        competitors: live.competitors,
        market_estimate: live.market_estimate,
        replicability: live.replicability,
        all_pain_quotes: [],
      };
    }

    const painClusters = clusterPainReviews(detail.all_pain_quotes || []);
    const thesis = buildVentureThesis(detail, detail.market_estimate, {
      conversionRatePct: Number(args?.conversion_rate_pct || 3.0),
      renewalMultiplier: Number(args?.renewal_multiplier || 8.0),
    });

    if (name === "shipfast_venture_memo") {
      return {
        provenance: "ai_venture_synthesis_and_4_2x_arr_exit_model",
        source_mode: sourceMode,
        keyword: detail.keyword,
        category: detail.category,
        thesis,
        pain_clusters: painClusters,
        investor_memo_markdown: buildInvestorMemoMarkdown(
          detail,
          detail.market_estimate,
          thesis,
          painClusters
        ),
      };
    }

    const bp = buildExecutionBlueprint(detail, thesis, painClusters);
    return {
      provenance: "ai_6locale_aso_storekit2_and_asa_execution_pack",
      source_mode: sourceMode,
      keyword: detail.keyword,
      category: detail.category,
      recommended_paywall: thesis.paywall,
      unit_economics: thesis.unit_economics,
      ...bp,
      cursor_spec_markdown: detail.cursor_context_markdown || null,
    };
  }

  if (name === "shipfast_portfolio_simulator") {
    const opps = await getOpportunitiesData(rawEnv, { country: cc, stage: "SCANNED" });
    const kwList = parseStringListArg(args?.keywords).map((s) => s.toLowerCase());
    let picked = [];
    if (kwList.length > 0) {
      const kwSet = new Set(kwList);
      picked = (opps.items || []).filter((it) => kwSet.has(String(it.keyword).toLowerCase()));
    } else {
      picked = selectOptimalVentureBasket(
        opps.items || [],
        Math.max(1, Math.min(10, Number(args?.auto_count || 5)))
      );
    }
    const simParams = {
      horizonMonths: Number(args?.horizon_months || 12),
      devCostPerAppUsd: Number(args?.dev_cost_per_app_usd ?? 3500),
      monthlyAsaBudgetUsd: Number(args?.monthly_asa_budget_usd ?? 3000),
      targetSharePct: Number(args?.target_share_pct ?? 8),
      exitMultipleArr: Number(args?.exit_multiple_arr ?? 4.2),
    };
    const sim = simulateVenturePortfolio(picked, simParams);
    return {
      provenance: "multi_app_venture_studio_cashflow_simulation",
      selected_keywords: picked.map((p) => p.keyword),
      simulation: sim,
      ic_deck_markdown: buildPortfolioIcDeckMarkdown(sim, simParams),
    };
  }

  throw new Error(`Unknown expanded AI tool: ${name}`);
}

export function buildLlmsTxt(origin, allTools = []) {
  const cleanOrigin = String(origin || "").replace(/\/+$/, "");
  const byCat = {
    decision: [],
    raw_and_live: [],
    execution_and_knowledge: [],
  };
  for (const t of allTools) {
    const cat = t.category || "decision";
    if (!byCat[cat]) byCat[cat] = [];
    byCat[cat].push(t);
  }

  const fmtTool = (t) => {
    const short = t.name.replace(/^shipfast_/, "");
    const req = (t.inputSchema?.required || []).join(", ");
    return `- \`GET/POST ${cleanOrigin}/api/v1/${short}\`${req ? ` (required: \`${req}\`)` : ""}: ${t.description}`;
  };

  return [
    "# ShipFast Global iOS Subscription Opportunity Radar — Zero-Token AI Open API",
    "",
    "> Auditable iOS App Store venture intelligence warehouse (5,614+ apps, 242+ deep-scanned tracks, 29,421 official US/GB/DE/JP Apple Ads terms, 15-month official ASA trends, L5 real IAP subscription tiers, and Google Play official install brackets) + real-time live Apple SERP/App probes.",
    "",
    "## Zero-Token Authentication & Endpoints",
    "- **Auth Required**: NONE (`public_zero_token`, zero API key, zero credit deduction, CORS `*`).",
    `- **Tools Catalog (JSON)**: ${cleanOrigin}/api/v1/tools`,
    `- **OpenAPI 3.1.0 Spec (GPTs / Dify / Coze)**: ${cleanOrigin}/api/openapi.json`,
    `- **OpenAI Function Calling Kit**: ${cleanOrigin}/api/v1/agent-kit?format=openai`,
    `- **Anthropic Tool Use Kit**: ${cleanOrigin}/api/v1/agent-kit?format=anthropic`,
    `- **Installable Claude/Cursor SKILL.md**: ${cleanOrigin}/api/v1/skill.md`,
    `- **Parallel Batch RPC (up to 10 calls)**: POST ${cleanOrigin}/api/v1/batch`,
    `- **Remote Streamable HTTP MCP**: POST ${cleanOrigin}/api/mcp`,
    "- **Tip**: Append `?raw=1` to any `/api/v1/<tool>` request to unwrap and receive the pure data payload directly.",
    "",
    `## 1. Decision & Conclusion Tools (${byCat.decision.length} tools — get instant verdicts)`,
    ...byCat.decision.map(fmtTool),
    "",
    `## 2. Raw Warehouse & Real-Time Live Probe Tools (${byCat.raw_and_live.length} tools — query 29.4k ASA terms or probe ANY live App Store keyword/app)`,
    ...byCat.raw_and_live.map(fmtTool),
    "",
    `## 3. Execution Deliverables & Methodology Playbooks (${byCat.execution_and_knowledge.length} tools — 6-locale ASO, StoreKit 2, ASA bids, IC Memos & SOPs)`,
    ...byCat.execution_and_knowledge.map(fmtTool),
    "",
  ].join("\n");
}

export function buildInstallableSkillMarkdown(origin, allTools = []) {
  const cleanOrigin = String(origin || "").replace(/\/+$/, "");
  return [
    "---",
    "name: shipfast-ios-venture-api",
    "description: Query the live zero-token ShipFast iOS Subscription Opportunity Radar HTTP Open API (24 tools: golden wedge hunter, 29,421 official US/GB/DE/JP Apple Ads terms, real-time live Apple App Store SERP & L5 IAP teardown for any keyword/app, 0-100 organic difficulty, ASA CPT/ROAS simulator, Google Play install bracket cross-verifier, 6-locale ASO + StoreKit 2 + ASA execution blueprint generator, and indie iOS playbooks).",
    "---",
    "",
    "# ShipFast iOS Venture Intelligence — Zero-Token Remote Skill",
    "",
    `Call \`${cleanOrigin}/api/v1/<tool>?raw=1\` via \`curl\` or \`fetch\` with **ZERO API key / ZERO Bearer token** (\`GET\` query params or \`POST\` JSON).`,
    "",
    "## Recommended AI Agent Workflow",
    `1. **Load Playbook & Thresholds**: \`curl -s "${cleanOrigin}/api/v1/decision_playbook?topic=all&raw=1"\``,
    `2. **Hunt Low-Difficulty + Profitable-ASA Wedges**: \`curl -s "${cleanOrigin}/api/v1/find_golden_wedges?max_difficulty=45&min_breakeven_cpt=1.2&raw=1"\``,
    `3. **Mine 29,421 Official Apple Ads Terms (US/GB/DE/JP)**: \`curl -s "${cleanOrigin}/api/v1/asa_keywords?country=US&min_sp=45&exclude_brands=true&q=calculator&raw=1"\``,
    `4. **Probe ANY Brand-New Unindexed Keyword Live on Apple**: \`curl -s "${cleanOrigin}/api/v1/live_apple_serp?keyword=lawn+care+estimator&country=US&raw=1"\``,
    `5. **Teardown ANY Competitor App ID or URL Live (L5 IAP + Google Play)**: \`curl -s "${cleanOrigin}/api/v1/live_app_probe?app=1468530190&raw=1"\``,
    `6. **PK Compare 2-5 Candidate Tracks**: \`curl -s "${cleanOrigin}/api/v1/compare_tracks?keywords=estimate+maker+for+contractors,teleprompter+for+shorts&raw=1"\``,
    `7. **Generate 6-Locale ASO + StoreKit 2 + 4 ASA Campaigns Blueprint**: \`curl -s "${cleanOrigin}/api/v1/execution_blueprint?keyword=teleprompter+for+shorts&raw=1"\``,
    "",
    `## Complete ${allTools.length}-Tool Reference`,
    `- Full JSON Schema Catalog: \`${cleanOrigin}/api/v1/tools\``,
    `- OpenAPI 3.1 Spec: \`${cleanOrigin}/api/openapi.json\``,
    "",
  ].join("\n");
}
