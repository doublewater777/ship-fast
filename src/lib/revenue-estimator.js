/**
 * Transparent iOS App Monthly Downloads & MRR Range Estimator
 *
 * Synthesizes 4 real Apple signals into low / mid / high estimates:
 *  1. Lifetime rating_count & app age_days (baseline download velocity)
 *  2. L4 recent 30-day written review velocity (`est_monthly_written_reviews`)
 *  3. L2 US Category Chart rank (`best_chart_rank` / `best_chart_type`, incl. Top Grossing)
 *  4. L5 In-App Purchase / Subscription price tiers (`iap_tiers`, `has_iap_badge`, `download_price`)
 *
 * Shared cleanly between Cloudflare Workers SSR/API (`radar-service.js`) and
 * interactive shadcn/ui Base UI what-if sliders (`opportunity.$keyword.tsx`).
 */

export const DEFAULT_ESTIMATOR_PARAMS = {
  downloadsPerWrittenReview: 250, // ~0.4% of iOS downloaders leave a written review
  downloadsPerRating: 55,         // ~1.8% of iOS downloaders tap a star rating (calibrated vs public MRR set)
  conversionRatePct: 3.0,         // ~3.0% download-to-paid (RevenueCat utility median)
  renewalMultiplier: 8.0,         // Active recurring sub base / new monthly paid cohorts (60% annual + 40% monthly blended)
  appleFeeMode: "gross",          // "gross" (0%) | "net_15" (15% Small Business) | "net_30" (30%)
};

const CATEGORY_BENCHMARK_MONTHLY_USD = {
  Utilities: 4.99,
  Productivity: 6.49,
  "Photo & Video": 6.99,
  Lifestyle: 5.49,
  "Health & Fitness": 7.99,
};

export function parseUsdPrice(priceStr, priceNum) {
  if (typeof priceNum === "number" && Number.isFinite(priceNum) && priceNum > 0) {
    return priceNum;
  }
  if (!priceStr || typeof priceStr !== "string") return null;
  const cleaned = priceStr.replace(/,/g, "").trim();
  const m = cleaned.match(/(\d+(?:\.\d{1,2})?)/);
  if (!m) return null;
  const val = Number(m[1]);
  return Number.isFinite(val) && val > 0 ? val : null;
}

/**
 * Normalize an IAP tier into effective monthly USD value + billing cadence classification.
 */
export function normalizeIapTierMonthly(tier) {
  const title = String(tier?.title || "").toLowerCase();
  const period = String(tier?.period || "").toUpperCase();
  const usd = parseUsdPrice(tier?.price, tier?.price_num);
  if (!usd) return null;

  if (period === "P1W" || /\b(week|weekly|wk|7\s*day)\b/i.test(title)) {
    return { kind: "weekly", rawUsd: usd, monthlyUsd: usd * 4.33, isSubscription: true };
  }
  if (period === "P1Y" || /\b(year|yearly|annual|annually|12\s*month|yr)\b/i.test(title)) {
    return { kind: "annual", rawUsd: usd, monthlyUsd: usd / 12, isSubscription: true };
  }
  if (period === "P6M" || /\b(6\s*month|semi[-\s]?annual|half\s*year)\b/i.test(title)) {
    return { kind: "semiannual", rawUsd: usd, monthlyUsd: usd / 6, isSubscription: true };
  }
  if (period === "P3M" || /\b(3\s*month|quarter|quarterly)\b/i.test(title)) {
    return { kind: "quarterly", rawUsd: usd, monthlyUsd: usd / 3, isSubscription: true };
  }
  if (period === "P1M" || /\b(month|monthly|mo)\b/i.test(title)) {
    return { kind: "monthly", rawUsd: usd, monthlyUsd: usd, isSubscription: true };
  }
  if (/\b(lifetime|forever|one[-\s]?time|unlock|pro\s*pack|remove\s*ads|full\s*version)\b/i.test(title)) {
    // Amortize one-time / lifetime unlock across 18 months for monthly run-rate comparison
    return { kind: "onetime", rawUsd: usd, monthlyUsd: Math.max(usd / 12, 0.99), isSubscription: false };
  }
  // Heuristic fallback by price magnitude
  if (usd >= 24.99) {
    return { kind: "annual_or_lifetime", rawUsd: usd, monthlyUsd: usd / 12, isSubscription: true };
  }
  return { kind: "monthly_inferred", rawUsd: usd, monthlyUsd: usd, isSubscription: true };
}

export function deriveEffectivePricing(app) {
  const tiers = Array.isArray(app?.iap_tiers) ? app.iap_tiers : [];
  const normalized = tiers.map(normalizeIapTierMonthly).filter(Boolean);
  const upfront = Number(app?.download_price || 0);

  if (normalized.length > 0) {
    const subs = normalized.filter((x) => x.isSubscription);
    const pool = subs.length > 0 ? subs : normalized;
    const sortedMonthly = pool.map((x) => x.monthlyUsd).sort((a, b) => a - b);
    const medianMonthly = sortedMonthly[Math.floor(sortedMonthly.length / 2)];
    return {
      effectiveMonthlyUsd: Number(medianMonthly.toFixed(2)),
      hasSubscription: subs.length > 0,
      priceSource: "iap_tiers",
      parsedTierCount: normalized.length,
    };
  }

  if (upfront > 0) {
    return {
      effectiveMonthlyUsd: Number(upfront.toFixed(2)),
      hasSubscription: false,
      priceSource: "paid_upfront",
      parsedTierCount: 0,
    };
  }

  if (app?.has_iap_badge) {
    const bench =
      CATEGORY_BENCHMARK_MONTHLY_USD[app?.primary_genre] ||
      CATEGORY_BENCHMARK_MONTHLY_USD.Utilities;
    return {
      effectiveMonthlyUsd: bench,
      hasSubscription: true,
      priceSource: "category_benchmark",
      parsedTierCount: 0,
    };
  }

  // Free app with no detected IAP / paid upfront (may monetize via ads or unscraped IAP)
  return {
    effectiveMonthlyUsd: 0,
    hasSubscription: false,
    priceSource: "free_or_unverified",
    parsedTierCount: 0,
  };
}

/**
 * Estimate monthly downloads and MRR range for a single iOS app.
 */
export function estimateAppRevenue(app, overrides = {}) {
  const cfg = { ...DEFAULT_ESTIMATOR_PARAMS, ...overrides };
  const ratingCount = Math.max(0, Number(app?.rating_count || 0));
  const ageDays = app?.age_days !== null && app?.age_days !== undefined ? Math.max(7, Number(app.age_days)) : 365;
  const ageMonths = Math.max(1, ageDays / 30);
  const monthlyWritten = Number(app?.est_monthly_written_reviews || 0);
  const chartRank = app?.best_chart_rank ? Number(app.best_chart_rank) : null;
  const chartType = String(app?.best_chart_type || "").toLowerCase();

  const signalsUsed = [];
  let dlMid = 0;
  let dlSpread = 0.45; // +/- band

  // 1. L4 recent 30-day written review velocity (strongest fresh signal)
  const dlFromL4 =
    monthlyWritten > 0 ? monthlyWritten * cfg.downloadsPerWrittenReview : 0;
  if (dlFromL4 > 0) {
    signalsUsed.push("L4近30天评论增速");
  }

  // 2. L3 lifetime rating count velocity (decay ONLY for stale/abandoned apps, not actively growing 3+ yr apps)
  const staleDays =
    app?.days_since_update !== null && app?.days_since_update !== undefined
      ? Number(app.days_since_update)
      : 30;
  const staleDecay = staleDays >= 365 ? 0.55 : staleDays >= 180 ? 0.78 : 1.0;
  const dlFromRatings =
    ratingCount > 0 ? (ratingCount / ageMonths) * cfg.downloadsPerRating * staleDecay : 0;
  if (dlFromRatings > 0) {
    signalsUsed.push("L3评分数与上架天数");
  }

  if (dlFromL4 > 0 && dlFromRatings > 0) {
    // Weight fresh 30d review velocity 65% + lifetime baseline 35%
    dlMid = dlFromL4 * 0.65 + dlFromRatings * 0.35;
    dlSpread = 0.35;
  } else if (dlFromL4 > 0) {
    dlMid = dlFromL4;
    dlSpread = 0.4;
  } else if (dlFromRatings > 0) {
    dlMid = dlFromRatings;
    dlSpread = 0.48;
  }

  // 3. L2 US Category Chart Rank floor (Free / Paid / Grossing Top 100)
  let grossingMrrAnchor = 0;
  if (chartRank && chartRank > 0 && chartRank <= 100) {
    signalsUsed.push(`L2美区分类榜#${chartRank}`);
    if (chartType.includes("topfree")) {
      const freeChartDl = Math.round(95000 * Math.pow(chartRank, -0.82));
      dlMid = Math.max(dlMid, freeChartDl);
      dlSpread = Math.min(dlSpread, 0.32);
    } else if (chartType.includes("toppaid")) {
      const paidChartDl = Math.round(14000 * Math.pow(chartRank, -0.85));
      dlMid = Math.max(dlMid, paidChartDl);
    } else if (chartType.includes("topgrossing")) {
      // US Utility/Productivity/Health/Photo category Top Grossing monthly revenue curve
      grossingMrrAnchor = Math.round(165000 * Math.pow(chartRank, -0.88));
      dlSpread = Math.min(dlSpread, 0.32);
    }
  }

  const dlLow = Math.max(0, Math.round(dlMid * (1 - dlSpread)));
  const dlMidRounded = Math.max(0, Math.round(dlMid));
  const dlHigh = Math.max(0, Math.round(dlMid * (1 + dlSpread)));

  // 4. Monetization & MRR Calculation
  const pricing = deriveEffectivePricing(app);
  if (pricing.priceSource === "iap_tiers") {
    signalsUsed.push(`L5实测内购(${pricing.parsedTierCount}档)`);
  } else if (pricing.priceSource === "paid_upfront") {
    signalsUsed.push("L3付费买断价");
  }

  let grossMrrMid = 0;
  if (pricing.priceSource === "paid_upfront") {
    // Paid upfront apps collect upfront price on every download (no conversion funnel)
    grossMrrMid = dlMidRounded * pricing.effectiveMonthlyUsd;
  } else if (pricing.effectiveMonthlyUsd > 0) {
    const conv = Math.max(0.002, cfg.conversionRatePct / 100);
    const mult = pricing.hasSubscription ? cfg.renewalMultiplier : 1.0;
    grossMrrMid = dlMidRounded * conv * pricing.effectiveMonthlyUsd * mult;
  }

  if (grossingMrrAnchor > 0) {
    grossMrrMid =
      grossMrrMid > 0
        ? grossMrrMid * 0.45 + grossingMrrAnchor * 0.55
        : grossingMrrAnchor;
  }

  const feeFactor =
    cfg.appleFeeMode === "net_15"
      ? 0.85
      : cfg.appleFeeMode === "net_30"
        ? 0.7
        : 1.0;

  const adjMid = Math.round(grossMrrMid * feeFactor);
  const mrrSpread = pricing.priceSource === "iap_tiers" || grossingMrrAnchor > 0 ? 0.38 : 0.5;
  const mrrLow = Math.max(0, Math.round(adjMid * (1 - mrrSpread)));
  const mrrHigh = Math.max(0, Math.round(adjMid * (1 + mrrSpread)));

  const confidence =
    (dlFromL4 > 0 || grossingMrrAnchor > 0) &&
    (pricing.priceSource === "iap_tiers" || pricing.priceSource === "paid_upfront")
      ? "high"
      : dlMidRounded > 0 && pricing.effectiveMonthlyUsd > 0
        ? "medium"
        : "low";

  return {
    monthly_downloads_low: dlLow,
    monthly_downloads_mid: dlMidRounded,
    monthly_downloads_high: dlHigh,
    mrr_low: mrrLow,
    mrr_mid: adjMid,
    mrr_high: mrrHigh,
    effective_monthly_price_usd: pricing.effectiveMonthlyUsd,
    price_source: pricing.priceSource,
    has_subscription: pricing.hasSubscription,
    confidence,
    signals_used: signalsUsed,
  };
}

/**
 * Aggregate Top-5 competitor estimates into a track-level monthly market ceiling.
 */
export function aggregateMarketEstimate(competitors, overrides = {}) {
  const top5 = (competitors || []).slice(0, 5);
  let dlLow = 0;
  let dlMid = 0;
  let dlHigh = 0;
  let mrrLow = 0;
  let mrrMid = 0;
  let mrrHigh = 0;
  let pricedApps = 0;

  for (const c of top5) {
    const est = c.revenue_estimate && Object.keys(overrides).length === 0
      ? c.revenue_estimate
      : estimateAppRevenue(c, overrides);
    dlLow += est.monthly_downloads_low;
    dlMid += est.monthly_downloads_mid;
    dlHigh += est.monthly_downloads_high;
    mrrLow += est.mrr_low;
    mrrMid += est.mrr_mid;
    mrrHigh += est.mrr_high;
    if (est.mrr_mid > 0) pricedApps += 1;
  }

  return {
    sample_apps: top5.length,
    monetized_apps: pricedApps,
    monthly_downloads_low: dlLow,
    monthly_downloads_mid: dlMid,
    monthly_downloads_high: dlHigh,
    mrr_low: mrrLow,
    mrr_mid: mrrMid,
    mrr_high: mrrHigh,
  };
}

export function formatCompactUsd(amount) {
  const n = Number(amount || 0);
  if (n <= 0) return "$0";
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000) return `$${(n / 1_000).toFixed(1)}k`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(2)}k`;
  return `$${Math.round(n)}`;
}

export function formatCompactCount(num) {
  const n = Number(num || 0);
  if (n <= 0) return "0";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}k`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(2)}k`;
  return `${Math.round(n)}`;
}
