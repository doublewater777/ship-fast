/**
 * ShipFast Venture Intelligence & Institutional Unit Economics Engine
 *
 * Pure deterministic analytics layer running identically on Cloudflare Workers SSR
 * and in the browser with zero external API latency:
 *  1. 6-Bucket 1–2★ Pain Review Root-Cause Clustering & Product Wedge Prescriptions
 *  2. Hybrid Paywall Pricing & Apple Search Ads (ASA) Unit Economics (LTV, Max CPA, Max CPT)
 *  3. 12-Month Venture Capture Scenarios & Micro-PE / Acquire.com Exit Valuation (4.2x Net ARR)
 *  4. Tier-1 Multi-Locale Arbitrage Matrix (DE / JA / FR / ES / ZH)
 *  5. Institutional IC Investment Memo (.md) & UTF-8 CSV Data Room Exporter
 */

import { formatCompactCount, formatCompactUsd } from "./revenue-estimator.js";

const PAIN_TAXONOMY = [
  {
    id: "paywall_greed",
    label: "💸 付费墙激进 / 订阅愤怒",
    badgeVariant: "amber",
    keywords: [
      "subscription",
      "paywall",
      "expensive",
      "greedy",
      "charge",
      "charged",
      "refund",
      "trial",
      "scam",
      "money",
      "price",
      "overpriced",
      "weekly",
      "pay to",
      "paid",
      "cost",
    ],
    wedge:
      "采用透明混合变现（核心基础记录免费可用 + 年订低门槛锚点 + Lifetime 买断选项），首屏明确试用提醒，直接承接竞品因硬付费墙流失的愤怒用户。",
  },
  {
    id: "stability_bugs",
    label: "🐛 闪退卡顿 / 同步丢数据",
    badgeVariant: "rose",
    keywords: [
      "crash",
      "crashes",
      "crashing",
      "bug",
      "bugs",
      "glitch",
      "freeze",
      "freezes",
      "stuck",
      "lost",
      "deleted",
      "disappeared",
      "sync",
      "icloud",
      "backup",
      "slow",
      "broken",
      "doesn't work",
      "not working",
    ],
    wedge:
      "基于原生 SwiftData 本地优先存储 + CloudKit 静默增量同步 + 一键本地 JSON/CSV 备份恢复，把「零丢数据与毫秒级冷启动」打造成核心口碑护城河。",
  },
  {
    id: "export_accuracy",
    label: "📤 导出受限 / 识别计算失准",
    badgeVariant: "blue",
    keywords: [
      "export",
      "pdf",
      "csv",
      "excel",
      "print",
      "share",
      "widget",
      "watch",
      "accurate",
      "inaccurate",
      "wrong",
      "calculation",
      "scan",
      "ocr",
      "camera",
      "import",
    ],
    wedge:
      "补齐一键专业 PDF/CSV 报表导出、桌面交互式 Widget 与高精度计算校验，让导出成品具备直接发给客户/财务/医生的专业质感。",
  },
  {
    id: "account_privacy",
    label: "🔒 强制注册登录 / 广告骚扰",
    badgeVariant: "violet",
    keywords: [
      "account",
      "login",
      "log in",
      "sign up",
      "signup",
      "register",
      "email",
      "privacy",
      "ads",
      "ad ",
      "advertisement",
      "pop-up",
      "popup",
      "spam",
      "tracking",
    ],
    wedge:
      "零注册免登录即开即用（No-Account Onboarding），零第三方插屏广告，隐私营养标签做到「Data Not Collected」。",
  },
  {
    id: "ux_complexity",
    label: "🧩 交互臃肿 / 新手上手困难",
    badgeVariant: "secondary",
    keywords: [
      "confusing",
      "complicated",
      "cluttered",
      "hard to use",
      "unintuitive",
      "messy",
      "ui",
      "interface",
      "too many",
      "overwhelming",
      "simple",
    ],
    wedge:
      "砍掉 80% 低频冗余菜单，围绕单一高频动作做成「打开 App 10 秒内完成记录」的苹果原生极简交互。",
  },
  {
    id: "update_regression",
    label: "📉 改版负优化 / 背刺老用户",
    badgeVariant: "rose",
    keywords: [
      "update",
      "new version",
      "ruined",
      "used to",
      "worse",
      "removed",
      "bring back",
      "downgrade",
      "legacy",
    ],
    wedge:
      "在 ASO 副标题与冷启动对比页直接点名承接竞品老版本核心习惯，支持从老品 CSV/备份平滑迁移。",
  },
];

export function clusterPainReviews(painQuotes = []) {
  const buckets = new Map();
  for (const cat of PAIN_TAXONOMY) {
    buckets.set(cat.id, {
      ...cat,
      count: 0,
      share_pct: 0,
      samples: [],
    });
  }

  const total = Array.isArray(painQuotes) ? painQuotes.length : 0;
  if (total === 0) return [];

  for (const q of painQuotes) {
    const text = `${q?.title || ""} ${q?.body || ""}`.toLowerCase();
    let matchedAny = false;
    for (const cat of PAIN_TAXONOMY) {
      if (cat.keywords.some((kw) => text.includes(kw))) {
        const b = buckets.get(cat.id);
        b.count += 1;
        if (b.samples.length < 2) b.samples.push(q);
        matchedAny = true;
      }
    }
    if (!matchedAny) {
      const fallback = buckets.get("ux_complexity");
      fallback.count += 1;
      if (fallback.samples.length < 2) fallback.samples.push(q);
    }
  }

  return Array.from(buckets.values())
    .filter((b) => b.count > 0)
    .map((b) => ({
      ...b,
      share_pct: Math.min(100, Math.round((b.count / total) * 100)),
    }))
    .sort((a, b) => b.count - a.count);
}

const LOCALE_META = [
  { code: "DE", name: "德语区 (DACH)", purchasingPower: "极高" },
  { code: "JA", name: "日本市场 (JP)", purchasingPower: "极高" },
  { code: "FR", name: "法语区 (FR/CA)", purchasingPower: "高" },
  { code: "ES", name: "西语区 (ES/US/LATAM)", purchasingPower: "中高" },
  { code: "ZH", name: "繁简中文区 (TW/HK/SG)", purchasingPower: "高" },
];

export function analyzeLocaleArbitrage(competitors = []) {
  const top5 = competitors.slice(0, 5);
  const denom = Math.max(1, top5.length);
  return LOCALE_META.map((loc) => {
    const missingCount = top5.filter((c) =>
      Array.isArray(c?.missing_tier1_locales)
        ? c.missing_tier1_locales.includes(loc.code)
        : false
    ).length;
    return {
      ...loc,
      missing_in_top5: missingCount,
      sample_size: top5.length,
      gap_pct: Math.round((missingCount / denom) * 100),
    };
  });
}

export function buildVentureThesis(detail, liveMarket, estParams = {}) {
  const competitors = detail?.competitors || [];
  const top5 = competitors.slice(0, 5);
  const pricedMonthly = top5
    .map((c) => Number(c?.live_estimate?.effective_monthly_price_usd || c?.revenue_estimate?.effective_monthly_price_usd || 0))
    .filter((v) => v > 0)
    .sort((a, b) => a - b);

  const anchorMonthly =
    pricedMonthly.length > 0
      ? pricedMonthly[Math.floor(pricedMonthly.length / 2)]
      : 5.99;

  // Recommended hybrid paywall tiers calibrated to category/competitor median
  const recMonthly = Number(Math.max(3.99, Math.min(14.99, anchorMonthly)).toFixed(2));
  const recWeekly = Number(Math.max(2.99, Math.min(7.99, recMonthly * 0.68)).toFixed(2));
  const recAnnual = Number((Math.round(recMonthly * 7.2) - 0.01).toFixed(2));
  const recLifetime = Number((Math.round(recAnnual * 2.3) - 0.01).toFixed(2));

  const convPct = Number(estParams?.conversionRatePct || 3.0);
  const renewalMult = Number(estParams?.renewalMultiplier || 8.0);
  const appleNetFactor = 0.85; // Apple Small Business Program (<$1M/yr = 15% commission)

  // Blended 12-month Net LTV per newly acquired paying user
  const blendedGrossArppu = recAnnual * 0.6 + recMonthly * 4.2 * 0.25 + recLifetime * 0.15;
  const netLtvUsd = Number((blendedGrossArppu * appleNetFactor).toFixed(2));

  // ASA Bid Ceiling at 3.0x LTV:CAC target & 48% Tap-to-Redownload/Install (TTR->CR)
  const maxProfitableCpa = Number((netLtvUsd / 3.0).toFixed(2));
  const tapToInstallRate = 0.48;
  const installToPaidRate = Math.max(0.005, convPct / 100);
  const maxProfitableCpt = Number(
    Math.max(0.25, maxProfitableCpa * tapToInstallRate * installToPaidRate).toFixed(2)
  );

  const baseTop5Downloads = Math.max(1500, Number(liveMarket?.monthly_downloads_mid || 0));
  const exitMultiple = 4.2; // Acquire.com / Micro-PE profitable iOS utility ARR multiple

  const scenarios = [
    { key: "conservative", name: "保守切入 (3% 赛道份额)", share: 0.03 },
    { key: "base", name: "基准稳态 (8% 赛道份额)", share: 0.08 },
    { key: "breakout", name: "头部突围 (18% 赛道份额)", share: 0.18 },
  ].map((s) => {
    const monthlyDownloads = Math.round(baseTop5Downloads * s.share);
    const monthlyNewPaid = Math.max(1, Math.round(monthlyDownloads * installToPaidRate));
    const steadyNetMrr = Math.round(
      monthlyNewPaid * recMonthly * renewalMult * appleNetFactor
    );
    const steadyNetArr = steadyNetMrr * 12;
    const estExitValuation = Math.round(steadyNetArr * exitMultiple);
    return {
      ...s,
      monthly_downloads: monthlyDownloads,
      monthly_new_paid: monthlyNewPaid,
      net_mrr_usd: steadyNetMrr,
      net_arr_usd: steadyNetArr,
      exit_valuation_usd: estExitValuation,
    };
  });

  return {
    paywall: {
      weekly_usd: recWeekly,
      monthly_usd: recMonthly,
      annual_usd: recAnnual,
      lifetime_usd: recLifetime,
    },
    unit_economics: {
      net_ltv_usd: netLtvUsd,
      max_cpa_usd: maxProfitableCpa,
      max_asa_cpt_usd: maxProfitableCpt,
      apple_commission_pct: 15,
      exit_multiple_arr: exitMultiple,
    },
    locale_arbitrage: analyzeLocaleArbitrage(competitors),
    scenarios,
  };
}

export function buildInvestorMemoMarkdown(detail, liveMarket, thesis, painClusters) {
  const kw = detail?.keyword || "";
  const score = Number(detail?.opportunity_score || 0).toFixed(1);
  const baseScenario = thesis.scenarios[1];
  const breakoutScenario = thesis.scenarios[2];

  const rep = detail?.replicability;
  const lines = [
    `# Investment & Venture Memo: ${kw.toUpperCase()} (iOS Subscription Utility)`,
    "",
    "> **数据血统与审计口径声明 (Data Provenance Disclosure)**",
    "> - **🍏 苹果官方实测 (Apple Official Raw)**: 评分数、星级、五星分布、内购档位定价、上架与断更天数、支持语系、榜单/搜索排名、同厂牌应用数及真实用户评论原文。",
    "> - **🧠 AI 归因推演 (AI Synthesis)**: 机会总分、能不能跟红绿灯评级 (S/A/B/D)、五维起量渠道配比 (%)、差评痛点聚类及 ASO/StoreKit 蓝图。",
    "> - **📐 模型区间估算 (Model Estimate)**: 月下载量、MRR/ARR 流水盘子、LTV/最高 CPT 出价及 4.2x 并购退出估值（苹果官方不公开竞品后台账单，按实测评论斜率×品类付费转化基准测算）。",
    "",
    "## 1. Executive Thesis & Replicability Verdict",
    `- **Target Track**: \`${kw}\` (${detail?.category || "Utilities"} · [🧠AI推演] Opportunity Score **${score}/100**)`,
    rep
      ? `- **Can We Follow ([🧠AI推演] 跟进红绿灯评级)**: **${rep.verdict_label}** (Score **${rep.score}/100** · 主导引擎 **${rep.dominant_engine?.label || ""} ~${rep.dominant_engine?.pct || 0}%**)`
      : null,
    rep ? `- **Growth Attribution Truth ([🧠AI推演])**: ${rep.how_they_grew_summary}` : null,
    rep ? `- **Recommended Entry Playbook ([🧠AI推演])**: ${rep.follow_playbook}` : null,
    `- **Existing Top-5 Market Size ([📐模型估算])**: **${formatCompactCount(liveMarket?.monthly_downloads_low)}–${formatCompactCount(liveMarket?.monthly_downloads_high)} downloads/mo** | **${formatCompactUsd(liveMarket?.total_monthly_revenue_low)}–${formatCompactUsd(liveMarket?.total_monthly_revenue_high)} Total Monthly Revenue** (Subscription MRR ${formatCompactUsd(liveMarket?.subscription_mrr_mid || 0)} + One-Time ${formatCompactUsd(liveMarket?.onetime_monthly_revenue_mid || 0)} · ~${formatCompactUsd((liveMarket?.total_monthly_revenue_mid || 0) * 12)} Annualized)`,
    `- **Competitive Moat Fragility ([🍏官方实测])**: Median Top-20 review count is \`${detail?.median_rating_count || 0}\`; 90-day clone count is \`${detail?.clone_stampede_count || 0}\`; \`${detail?.pain_target_count || 0}\` incumbents exhibit <4.0★ ratings or >9-month update stagnation.`,
    "",
    "## 2. Quantified Incumbent Failure Taxonomy ([🧠AI聚类] 基于 [🍏官方实测] 1–2★ 差评)",
  ].filter((x) => x !== null);

  if (painClusters.length > 0) {
    lines.push("| Failure Mode | Verified Complaints | Share | Counter-Positioning Wedge |", "| :- | -: | -: | :- |");
    for (const c of painClusters) {
      lines.push(`| ${c.label} | ${c.count} | ${c.share_pct}% | ${c.wedge} |`);
    }
  } else {
    lines.push("- Deep review clustering pending L5 enrichment.");
  }

  lines.push(
    "",
    "## 3. Unit Economics, Paywall & Apple Search Ads (ASA) Bid Ceiling",
    `- **Recommended Hybrid Paywall**: Weekly \`$${thesis.paywall.weekly_usd}\` · Monthly \`$${thesis.paywall.monthly_usd}\` · Annual \`$${thesis.paywall.annual_usd}\` (3-day trial) · Lifetime \`$${thesis.paywall.lifetime_usd}\``,
    `- **Net Subscriber LTV (Apple 15% SBP)**: **$${thesis.unit_economics.net_ltv_usd}**`,
    `- **Max Profitable CPA (3.0x LTV:CAC)**: **$${thesis.unit_economics.max_cpa_usd}** | **Max ASA Tap Bid (CPT Ceiling)**: **$${thesis.unit_economics.max_asa_cpt_usd}**`,
    "",
    "## 4. 12-Month Net ARR & Micro-PE Exit Valuation (4.2x ARR Multiple)",
    "| Scenario | Monthly Downloads | New Paid/Mo | Steady Net MRR | Annualized Net ARR | Est. Exit Valuation (4.2x) |",
    "| :- | -: | -: | -: | -: | -: |"
  );

  for (const s of thesis.scenarios) {
    lines.push(
      `| ${s.name} | ${formatCompactCount(s.monthly_downloads)} | ${formatCompactCount(s.monthly_new_paid)} | ${formatCompactUsd(s.net_mrr_usd)} | ${formatCompactUsd(s.net_arr_usd)} | **${formatCompactUsd(s.exit_valuation_usd)}** |`
    );
  }

  lines.push(
    "",
    `> **IC Verdict**: Capturing an 8%–18% share via native SwiftData UX + missing Tier-1 locale ASO yields **${formatCompactUsd(baseScenario.net_arr_usd)}–${formatCompactUsd(breakoutScenario.net_arr_usd)} Net ARR**, representing a **${formatCompactUsd(baseScenario.exit_valuation_usd)}–${formatCompactUsd(breakoutScenario.exit_valuation_usd)}** standalone digital asset on Acquire.com / Micro-PE markets.`
  );

  return lines.join("\n") + "\n";
}

export function buildOpportunitiesCsv(items = []) {
  const headers = [
    "Rank",
    "Official_Keyword",
    "Official_ASA_Search_Popularity_1to100",
    "Official_Category",
    "Official_Depth",
    "AI_Win_Score",
    "AI_Replicability_Grade",
    "AI_Replicability_Score",
    "AI_Dominant_Growth_Engine",
    "AI_Follow_Playbook",
    "AI_Signals",
    "ModelEst_Top5_Total_Monthly_Revenue_Low_USD",
    "ModelEst_Top5_Total_Monthly_Revenue_Mid_USD",
    "ModelEst_Top5_Total_Monthly_Revenue_High_USD",
    "ModelEst_Top5_Subscription_MRR_Mid_USD",
    "ModelEst_Top5_Onetime_Monthly_Mid_USD",
    "ModelEst_Top5_Monthly_Downloads_Mid",
    "Official_Median_Rating_Count",
    "Official_Pain_Target_Apps",
    "Official_Rising_Star_Apps",
    "Official_Clone_90d_Count",
    "Official_Missing_Tier1_Locales",
    "Official_Top1_Competitor",
    "Official_Top1_Rating",
  ];

  const esc = (val) => {
    const s = val === null || val === undefined ? "" : String(val);
    if (/[",\n\r]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const rows = items.map((it, idx) => {
    const top1 = (it.top_competitors || [])[0] || {};
    const rep = it.replicability || {};
    return [
      idx + 1,
      it.keyword,
      it.asa_popularity ?? "",
      it.category,
      it.depth || 0,
      Number(it.opportunity_score || 0).toFixed(1),
      rep.grade || "",
      rep.score ?? "",
      rep.dominant_engine ? `${rep.dominant_engine.shortLabel}(${rep.dominant_engine.pct}%)` : "",
      rep.follow_playbook || "",
      (it.signal_types || []).join("|"),
      it.market_estimate?.total_monthly_revenue_low || 0,
      it.market_estimate?.total_monthly_revenue_mid || 0,
      it.market_estimate?.total_monthly_revenue_high || 0,
      it.market_estimate?.subscription_mrr_mid || 0,
      it.market_estimate?.onetime_monthly_revenue_mid || 0,
      it.market_estimate?.monthly_downloads_mid || 0,
      it.median_rating_count || 0,
      it.pain_target_count || 0,
      it.rising_star_count || 0,
      it.clone_stampede_count || 0,
      (it.missing_locales_hint || []).join("/"),
      top1.name || "",
      top1.rating ?? "",
    ].map(esc).join(",");
  });

  // Prefix UTF-8 BOM so Microsoft Excel / Numbers renders Chinese & symbols cleanly
  return "\uFEFF" + [headers.join(","), ...rows].join("\n");
}

function toTitleCase(str = "") {
  return String(str)
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
}

function clampChars(str, maxLen) {
  const clean = String(str || "").trim();
  if (clean.length <= maxLen) return clean;
  const cut = clean.slice(0, maxLen);
  const lastSpace = cut.lastIndexOf(" ");
  return lastSpace > maxLen * 0.55 ? cut.slice(0, lastSpace).trim() : cut.trim();
}

function buildDeduplicated100CharKeywords(keyword, searchHints = [], extraWords = []) {
  const titleWords = new Set(
    String(keyword || "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean)
  );
  const stopWords = new Set(["for", "and", "the", "app", "free", "with", "pro", "ios", "iphone", "best"]);
  const pool = [];
  const seen = new Set();

  const pushTokens = (phrase) => {
    const tokens = String(phrase || "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 2 && !stopWords.has(t) && !titleWords.has(t));
    for (const tok of tokens) {
      if (!seen.has(tok)) {
        seen.add(tok);
        pool.push(tok);
      }
    }
  };

  for (const h of searchHints) {
    pushTokens(typeof h === "string" ? h : h?.hint_term);
  }
  for (const w of extraWords) {
    pushTokens(w);
  }
  pushTokens("log,widget,offline,icloud,export,pdf,csv,sync,reminder,chart,history,simple");

  let result = "";
  for (const tok of pool) {
    const next = result ? `${result},${tok}` : tok;
    if (next.length > 100) break;
    result = next;
  }
  return result;
}

export function buildExecutionBlueprint(detail, thesis, painClusters = []) {
  const kw = String(detail?.keyword || "habit tracker").trim();
  const kwTitle = toTitleCase(kw);
  const slug = kw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 22) || "utilitypro";
  const bundleId = `com.shipfast.${slug}`;

  const topPainId = painClusters[0]?.id || "ux_complexity";
  const enSubByPain = {
    paywall_greed: "Fair Offline Log & Widgets",
    stability_bugs: "Fast iCloud Sync & CSV Backup",
    export_accuracy: "Instant PDF, CSV & Widgets",
    account_privacy: "Private, Offline, No Sign-Up",
    ux_complexity: "10-Second Log & Home Widgets",
    update_regression: "Clean Native Tracker & Export",
  };

  const enTitle = clampChars(`${kwTitle} - Pro Log`, 30);
  const enSub = clampChars(enSubByPain[topPainId] || "Fast Native Log & Widgets", 30);
  const enKeywords = buildDeduplicated100CharKeywords(kw, detail?.search_hints || []);

  const asoLocales = [
    {
      locale: "en-US",
      market: "美国 / 全球主包 (US)",
      gap_badge: "核心主阵地",
      app_name: enTitle,
      subtitle: enSub,
      keywords_100: enKeywords,
      promo_text: `Log ${kw} in under 10 seconds. 100% private on-device SwiftData storage, instant iCloud sync, interactive Lock Screen widgets, and 1-tap PDF/CSV export.`,
      screenshots: [
        `Log ${kwTitle} in 10 Seconds — Zero Clutter`,
        "Interactive Home & Lock Screen Widgets",
        "100% Private On-Device + 1-Tap PDF/CSV Export",
      ],
    },
    {
      locale: "de-DE",
      market: "德语区 (德国/瑞士/奥地利)",
      gap_badge: `Top5 缺口 ${thesis?.locale_arbitrage?.find((x) => x.code === "DE")?.gap_pct ?? 60}%`,
      app_name: clampChars(`${kwTitle} · Tagebuch`, 30),
      subtitle: clampChars("Privat, Offline & PDF Export", 30),
      keywords_100: clampChars(`protokoll,statistik,widget,export,pdf,csv,offline,ohne konto,erinnerung,${enKeywords}`, 100),
      promo_text: "Sofort einsatzbereit ohne Registrierung: Lokale Speicherung, iCloud-Sync, interaktive Widgets und sauberer PDF/CSV-Export.",
      screenshots: [
        "In 10 Sekunden erfassen — Ohne Registrierung",
        "Interaktive Sperrbildschirm-Widgets",
        "100% Datenschutz & PDF/CSV-Berichte",
      ],
    },
    {
      locale: "ja",
      market: "日本高 ARPU 市场 (JP)",
      gap_badge: `Top5 缺口 ${thesis?.locale_arbitrage?.find((x) => x.code === "JA")?.gap_pct ?? 80}%`,
      app_name: clampChars(`${kwTitle} - シンプル記録`, 30),
      subtitle: clampChars("登録不要・ウィジェット・PDF出力", 30),
      keywords_100: clampChars("記録,管理,ログ,ウィジェット,グラフ,バックアップ,オフライン,履歴,リマインダー,カレンダー,出力", 100),
      promo_text: "ログイン不要で開いてすぐ記録。iCloud自動同期、ホーム画面ウィジェット、PDF・CSVデータ出力に完全対応。",
      screenshots: [
        "アプリを開いて10秒でかんたん記録",
        "ロック画面＆ホーム画面ウィジェット対応",
        "ログイン不要・安心のiCloud同期とCSV出力",
      ],
    },
    {
      locale: "fr-FR",
      market: "法语区 (法国/加拿大)",
      gap_badge: `Top5 缺口 ${thesis?.locale_arbitrage?.find((x) => x.code === "FR")?.gap_pct ?? 60}%`,
      app_name: clampChars(`${kwTitle} · Suivi Pro`, 30),
      subtitle: clampChars("Suivi Hors-Ligne, Widgets, PDF", 30),
      keywords_100: clampChars(`suivi,journal,statistiques,widget,export,pdf,hors-ligne,sans compte,rappel,${enKeywords}`, 100),
      promo_text: "Suivi ultra-rapide sans création de compte. Synchronisation iCloud privée, widgets interactifs et export PDF/CSV.",
      screenshots: [
        "Notez tout en moins de 10 secondes",
        "Widgets interactifs sur l'écran d'accueil",
        "Zéro compte requis · Export PDF & CSV",
      ],
    },
    {
      locale: "es-ES",
      market: "西语区 (西班牙/北美西语)",
      gap_badge: `Top5 缺口 ${thesis?.locale_arbitrage?.find((x) => x.code === "ES")?.gap_pct ?? 60}%`,
      app_name: clampChars(`${kwTitle} · Registro`, 30),
      subtitle: clampChars("Privado, Widgets y Exportar", 30),
      keywords_100: clampChars(`registro,control,diario,estadisticas,widget,exportar,pdf,csv,sin cuenta,${enKeywords}`, 100),
      promo_text: "Registra en segundos sin crear cuenta. Sincronización privada en iCloud, widgets interactivos y reportes PDF/CSV.",
      screenshots: [
        "Registro rápido en menos de 10 segundos",
        "Widgets interactivos siempre a la vista",
        "100% Privado + Exportación PDF y CSV",
      ],
    },
    {
      locale: "zh-Hant",
      market: "繁中区 (台湾/香港/澳门)",
      gap_badge: `Top5 缺口 ${thesis?.locale_arbitrage?.find((x) => x.code === "ZH")?.gap_pct ?? 60}%`,
      app_name: clampChars(`${kwTitle} · 極簡追蹤日誌`, 30),
      subtitle: clampChars("免註冊・桌面小工具・PDF匯出", 30),
      keywords_100: clampChars("紀錄,追蹤,統計,小工具,桌面,備份,匯出,報表,提醒,離線,日誌,圖表", 100),
      promo_text: "免註冊登入，打開即記。支援 iCloud 隱私同步、iOS 桌面與鎖定畫面互動小工具，一鍵匯出專業 PDF/CSV 報表。",
      screenshots: [
        "打開 App 10 秒完成紀錄，零廣告干擾",
        "支援桌面與鎖定畫面互動 Widget",
        "免註冊本機優先儲存 · 一鍵匯出 PDF/CSV",
      ],
    },
  ];

  const pw = thesis?.paywall || {
    weekly_usd: 3.99,
    monthly_usd: 5.99,
    annual_usd: 39.99,
    lifetime_usd: 89.99,
  };

  const storekitConfig = {
    identifier: `${slug.toUpperCase()}_STOREKIT_V2`,
    type: "Configuration",
    appBundleId: bundleId,
    subscriptionGroups: [
      {
        id: "group_pro_access",
        localizations: [
          {
            locale: "en_US",
            name: `${kwTitle} Pro`,
            description: "Unlock unlimited logs, iCloud sync, widgets & PDF/CSV export",
          },
        ],
        subscriptions: [
          {
            productID: `${bundleId}.pro.annual`,
            referenceName: "Pro Annual (3-Day Free Trial)",
            type: "RecurringSubscription",
            subscriptionPeriod: "P1Y",
            displayPrice: String(pw.annual_usd),
            familyShareable: true,
            introductoryOffer: {
              paymentMode: "free",
              subscriptionPeriod: "P3D",
            },
          },
          {
            productID: `${bundleId}.pro.monthly`,
            referenceName: "Pro Monthly",
            type: "RecurringSubscription",
            subscriptionPeriod: "P1M",
            displayPrice: String(pw.monthly_usd),
            familyShareable: false,
          },
          {
            productID: `${bundleId}.pro.weekly`,
            referenceName: "Pro Weekly",
            type: "RecurringSubscription",
            subscriptionPeriod: "P1W",
            displayPrice: String(pw.weekly_usd),
            familyShareable: false,
          },
        ],
      },
    ],
    products: [
      {
        productID: `${bundleId}.pro.lifetime`,
        referenceName: "Lifetime Unlock (One-Time Purchase)",
        type: "NonConsumable",
        displayPrice: String(pw.lifetime_usd),
        familyShareable: true,
      },
    ],
  };

  const maxCpt = Number(thesis?.unit_economics?.max_asa_cpt_usd || 1.45);
  const topHintTerms = [
    kw,
    ...(detail?.search_hints || [])
      .slice(0, 5)
      .map((h) => String(h?.hint_term || "").trim())
      .filter(Boolean),
  ];
  const competitors = detail?.competitors || [];
  const conquestTargets = competitors
    .slice(0, 5)
    .filter(
      (c) =>
        (c.rating && Number(c.rating) < 4.35) ||
        (c.days_since_update && Number(c.days_since_update) >= 150) ||
        competitors.length <= 3
    )
    .slice(0, 4);

  const asaCampaigns = [
    {
      name: "01_US_Exact_HighIntent",
      match_type: "Exact Match (精准匹配)",
      daily_budget_usd: 35,
      recommended_cpt_usd: Number(maxCpt.toFixed(2)),
      target_cpa_usd: Number(thesis?.unit_economics?.max_cpa_usd || 14.5),
      keywords: topHintTerms.slice(0, 6),
      rationale: "锁定高转化精准长尾意图词，出价顶格至 3.0x LTV:CAC 盈亏红线抢占首屏展示。",
    },
    {
      name: "02_US_Competitor_Conquest",
      match_type: "Exact Match (竞品品牌词截胡)",
      daily_budget_usd: 25,
      recommended_cpt_usd: Number((maxCpt * 0.82).toFixed(2)),
      target_cpa_usd: Number(((thesis?.unit_economics?.max_cpa_usd || 14.5) * 0.9).toFixed(2)),
      keywords:
        conquestTargets.length > 0
          ? conquestTargets.map(
              (c) =>
                `${String(c.name || "").split(/[-:–·]/)[0].trim()} (${c.rating ?? "-"}★)`
            )
          : competitors.slice(0, 3).map((c) => String(c.name || "").split(/[-:–·]/)[0].trim()),
      rationale: "定向投放低分/断更老品品牌词，用首屏对比截图直接转化对老品付费墙或闪退不满的流失老客。",
    },
    {
      name: "03_Tier1_DE_JP_FR_Arbitrage",
      match_type: "Exact Match (跨语系低价洼地)",
      daily_budget_usd: 20,
      recommended_cpt_usd: Number((maxCpt * 0.58).toFixed(2)),
      target_cpa_usd: Number(((thesis?.unit_economics?.max_cpa_usd || 14.5) * 0.75).toFixed(2)),
      keywords: ["德语区 (DE/CH/AT)", "日本区 (JP)", "法语区 (FR/CA)"],
      rationale: "利用头部竞品未做本地化的真空期，以美区约 55%–60% 的点击成本拿走高净值市场首屏词位。",
    },
    {
      name: "04_Discovery_SearchMatch",
      match_type: "Search Match + Broad (拓词探索)",
      daily_budget_usd: 15,
      recommended_cpt_usd: Number((maxCpt * 0.45).toFixed(2)),
      target_cpa_usd: Number(((thesis?.unit_economics?.max_cpa_usd || 14.5) * 0.85).toFixed(2)),
      keywords: ["Search Match Auto-Discovery", "全部精准词设为 Exact Negative 防自竞价"],
      rationale: "低出价自动挖掘冷门高转化长尾词，跑出 ≥2 次付费转化的搜索词立即毕业移入 01 精准组。",
    },
  ];

  return {
    bundle_id: bundleId,
    aso_locales: asoLocales,
    storekit_config: storekitConfig,
    asa_campaigns: asaCampaigns,
  };
}

export function selectOptimalVentureBasket(items = [], maxCount = 5) {
  const candidates = (items || [])
    .filter(
      (it) =>
        it &&
        it.stage === "DONE" &&
        Number(it.opportunity_score || 0) >= 50 &&
        it.replicability?.grade !== "D"
    )
    .map((it) => {
      const score = Number(it.opportunity_score || 0);
      const repScore = Number(it.replicability?.score || 65);
      const totalRevMid = Number(it.market_estimate?.total_monthly_revenue_mid || 0);
      const clones = Number(it.clone_stampede_count || 0);
      const localeBonus = (it.missing_locales_hint || []).length * 2.5;
      const riskAdjustedAlpha =
        score * 0.45 +
        repScore * 0.35 +
        Math.min(35, Math.log10(totalRevMid + 100) * 7.0) +
        localeBonus -
        clones * 4.5;
      return { item: it, alpha: riskAdjustedAlpha };
    })
    .sort((a, b) => b.alpha - a.alpha);

  const picked = [];
  const usedCats = new Map();

  for (const cand of candidates) {
    if (picked.length >= maxCount) break;
    const cat = cand.item.category || "Utilities";
    const cnt = usedCats.get(cat) || 0;
    if (cnt >= 2) continue;
    picked.push(cand.item);
    usedCats.set(cat, cnt + 1);
  }

  if (picked.length < maxCount) {
    const pickedKws = new Set(picked.map((p) => p.keyword));
    for (const cand of candidates) {
      if (picked.length >= maxCount) break;
      if (!pickedKws.has(cand.item.keyword)) {
        picked.push(cand.item);
        pickedKws.add(cand.item.keyword);
      }
    }
  }

  return picked;
}

export function simulateVenturePortfolio(selectedItems = [], params = {}) {
  const horizonMonths = [12, 18, 24].includes(Number(params.horizonMonths))
    ? Number(params.horizonMonths)
    : 12;
  const devCostPerAppUsd = Math.max(500, Number(params.devCostPerAppUsd ?? 3500));
  const monthlyAsaBudgetUsd = Math.max(0, Number(params.monthlyAsaBudgetUsd ?? 4000));
  const targetOrganicSharePct = Math.max(1, Math.min(25, Number(params.targetSharePct ?? 8)));
  const exitMultipleArr = Math.max(2.0, Math.min(8.0, Number(params.exitMultipleArr ?? 4.2)));
  const convRate = Math.max(0.008, Math.min(0.1, Number(params.conversionRatePct ?? 2.8) / 100));
  const monthlyChurn = 0.095;
  const appleNet = params.appleFeeMode === "net_30" ? 0.7 : 0.85;

  const nApps = selectedItems.length;
  if (nApps === 0) {
    return {
      app_count: 0,
      horizon_months: horizonMonths,
      total_upfront_rd_usd: 0,
      total_asa_spend_usd: 0,
      peak_capital_at_risk_usd: 0,
      total_capital_deployed_usd: 0,
      ending_net_mrr_usd: 0,
      ending_net_arr_usd: 0,
      projected_exit_valuation_usd: 0,
      cumulative_net_cash_usd: 0,
      total_value_created_usd: 0,
      moic_multiple: 0,
      breakeven_month: null,
      timeline: [],
      track_allocations: [],
    };
  }

  const totalUpfrontRd = nApps * devCostPerAppUsd;
  const asaPerAppMonthly = monthlyAsaBudgetUsd / nApps;

  const trackModels = selectedItems.map((it, idx) => {
    const top5Dl = Math.max(1800, Number(it.market_estimate?.monthly_downloads_mid || 3200));
    const top5Rev = Number(it.market_estimate?.total_monthly_revenue_mid || 0);
    const estPriceMonthly =
      top5Rev > 0 && top5Dl > 0
        ? Math.max(4.49, Math.min(12.99, (top5Rev / (top5Dl * 0.055)) || 5.99))
        : 5.99;
    const estCpt = Number(Math.max(0.55, Math.min(2.6, estPriceMonthly * 0.21)).toFixed(2));
    const launchMonth = Math.min(horizonMonths - 1, Math.floor(idx / 2) + 1);
    const steadyOrganicDownloads = Math.round(top5Dl * (targetOrganicSharePct / 100));

    return {
      keyword: it.keyword,
      category: it.category,
      opportunity_score: Number(it.opportunity_score || 0),
      launch_month: launchMonth,
      arpu_monthly_usd: Number(estPriceMonthly.toFixed(2)),
      est_asa_cpt_usd: estCpt,
      steady_organic_downloads: steadyOrganicDownloads,
      active_subs: 0,
      ending_net_mrr_usd: 0,
    };
  });

  const timeline = [];
  let cumulativeCash = -totalUpfrontRd;
  let breakevenMonth = null;
  let totalAsaSpent = 0;

  for (let m = 1; m <= horizonMonths; m += 1) {
    let monthNetMrr = 0;
    let monthAsaSpend = 0;
    let monthNewPaid = 0;
    let monthDownloads = 0;

    const liveApps = trackModels.filter((tm) => m >= tm.launch_month);
    const perLiveAppAsa = liveApps.length > 0 ? monthlyAsaBudgetUsd / liveApps.length : 0;

    for (const tm of trackModels) {
      if (m < tm.launch_month) continue;
      const monthsLive = m - tm.launch_month + 1;
      const asoRamp = Math.min(1.0, 0.25 + monthsLive * 0.16);
      const organicDl = Math.round(tm.steady_organic_downloads * asoRamp);
      const paidTaps = perLiveAppAsa / tm.est_asa_cpt_usd;
      const paidDl = Math.round(paidTaps * 0.48);
      const totalDl = organicDl + paidDl;
      const newPaid = Math.max(1, Math.round(totalDl * convRate));

      tm.active_subs = Math.max(0, tm.active_subs * (1 - monthlyChurn) + newPaid);
      const appNetMrr = Math.round(tm.active_subs * tm.arpu_monthly_usd * appleNet);
      tm.ending_net_mrr_usd = appNetMrr;

      monthDownloads += totalDl;
      monthNewPaid += newPaid;
      monthNetMrr += appNetMrr;
      monthAsaSpend += perLiveAppAsa;
    }

    const roundedAsa = Math.round(monthAsaSpend);
    totalAsaSpent += roundedAsa;
    const monthNetCashflow = monthNetMrr - roundedAsa;
    cumulativeCash += monthNetCashflow;
    if (breakevenMonth === null && cumulativeCash >= 0) {
      breakevenMonth = m;
    }

    timeline.push({
      month: m,
      label: `M${m}`,
      live_apps: liveApps.length,
      monthly_downloads: monthDownloads,
      new_paid_subs: monthNewPaid,
      net_mrr_usd: monthNetMrr,
      asa_spend_usd: roundedAsa,
      net_operating_cf_usd: monthNetCashflow,
      cumulative_cash_usd: Math.round(cumulativeCash),
    });
  }

  const lastPt = timeline[timeline.length - 1] || { net_mrr_usd: 0 };
  const endingNetMrr = lastPt.net_mrr_usd;
  const endingNetArr = endingNetMrr * 12;
  const projectedExitVal = Math.round(endingNetArr * exitMultipleArr);
  const totalCapitalDeployed = totalUpfrontRd + totalAsaSpent;
  const minCumCash = Math.min(-totalUpfrontRd, ...timeline.map((t) => t.cumulative_cash_usd));
  const peakCapitalAtRisk = Math.max(1000, Math.abs(minCumCash));
  const totalValueCreated = Math.round(cumulativeCash + totalUpfrontRd + projectedExitVal);
  const moic = Number((totalValueCreated / peakCapitalAtRisk).toFixed(2));

  const allocations = trackModels.map((tm) => ({
    keyword: tm.keyword,
    category: tm.category,
    opportunity_score: tm.opportunity_score,
    launch_month: `M${tm.launch_month}`,
    arpu_monthly_usd: tm.arpu_monthly_usd,
    est_asa_cpt_usd: tm.est_asa_cpt_usd,
    monthly_asa_budget_usd: Math.round(asaPerAppMonthly),
    ending_net_mrr_usd: tm.ending_net_mrr_usd,
    ending_net_arr_usd: tm.ending_net_mrr_usd * 12,
    implied_exit_val_usd: Math.round(tm.ending_net_mrr_usd * 12 * exitMultipleArr),
  }));

  return {
    app_count: nApps,
    horizon_months: horizonMonths,
    total_upfront_rd_usd: totalUpfrontRd,
    total_asa_spend_usd: totalAsaSpent,
    peak_capital_at_risk_usd: peakCapitalAtRisk,
    total_capital_deployed_usd: totalCapitalDeployed,
    ending_net_mrr_usd: endingNetMrr,
    ending_net_arr_usd: endingNetArr,
    projected_exit_valuation_usd: projectedExitVal,
    cumulative_net_cash_usd: Math.round(cumulativeCash),
    total_value_created_usd: totalValueCreated,
    moic_multiple: moic,
    breakeven_month: breakevenMonth,
    timeline,
    track_allocations: allocations,
  };
}

export function buildPortfolioIcDeckMarkdown(sim, params = {}) {
  const lines = [
    `# ShipFast iOS Venture Studio — Portfolio Capital Allocation & IC Memo`,
    "",
    "## 1. Fund / Studio Portfolio Summary",
    `- **Portfolio Size**: **${sim.app_count} Utility Subscription Apps** (Staggered 2-app/month native SwiftUI build cadence)`,
    `- **Investment Horizon**: **${sim.horizon_months} Months** | **Target Exit Multiple**: **${params.exitMultipleArr || 4.2}x Net ARR** (Acquire.com / Micro-PE benchmark)`,
    `- **Upfront R&D Allocation**: **${formatCompactUsd(sim.total_upfront_rd_usd)}** | **Peak Capital at Risk**: **${formatCompactUsd(sim.peak_capital_at_risk_usd)}**`,
    `- **Cashflow Breakeven**: **${sim.breakeven_month ? `Month ${sim.breakeven_month} (M${sim.breakeven_month})` : "Beyond Horizon"}**`,
    `- **Ending Portfolio Net MRR / ARR (M${sim.horizon_months})**: **${formatCompactUsd(sim.ending_net_mrr_usd)}/mo** | **${formatCompactUsd(sim.ending_net_arr_usd)} Net ARR**`,
    `- **Projected Portfolio Exit Valuation**: **${formatCompactUsd(sim.projected_exit_valuation_usd)}** (**${sim.moic_multiple}x MOIC** on peak risk capital)`,
    "",
    "## 2. Track-Level Capital Allocation & Exit Contribution",
    "| Track Keyword | Category | Win Score | Launch | ASA Max CPT | Ending Net MRR | Ending Net ARR | Implied Exit Value |",
    "| :- | :- | -: | :-: | -: | -: | -: | -: |",
  ];

  for (const a of sim.track_allocations || []) {
    lines.push(
      `| \`${a.keyword}\` | ${a.category} | ${a.opportunity_score.toFixed(1)} | ${a.launch_month} | $${a.est_asa_cpt_usd} | ${formatCompactUsd(a.ending_net_mrr_usd)} | ${formatCompactUsd(a.ending_net_arr_usd)} | **${formatCompactUsd(a.implied_exit_val_usd)}** |`
    );
  }

  lines.push(
    "",
    "## 3. Monthly Cashflow & ARR Ramp Schedule",
    "| Month | Live Apps | Downloads | New Paid Subs | Net MRR | ASA Spend | Net Operating CF | Cumulative Cash |",
    "| :-: | -: | -: | -: | -: | -: | -: | -: |"
  );

  for (const pt of sim.timeline || []) {
    lines.push(
      `| ${pt.label} | ${pt.live_apps} | ${formatCompactCount(pt.monthly_downloads)} | ${formatCompactCount(pt.new_paid_subs)} | ${formatCompactUsd(pt.net_mrr_usd)} | ${formatCompactUsd(pt.asa_spend_usd)} | ${formatCompactUsd(pt.net_operating_cf_usd)} | ${formatCompactUsd(pt.cumulative_cash_usd)} |`
    );
  }

  return lines.join("\n") + "\n";
}

