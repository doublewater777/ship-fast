/**
 * Transparent iOS App Monthly Downloads & Per-Period Cohort Revenue Estimator (v1.3)
 *
 * Synthesizes 4 real Apple signals into auditable low / mid / high ranges while
 * STRICTLY separating:
 *   - Total Monthly Revenue (`total_monthly_revenue_low / mid / high`) — combined monthly
 *     gross/net run-rate across recurring subscriptions + one-time monthly purchases.
 *   - Recurring Subscription MRR (`subscription_mrr_low / mid / high`) — modeled per billing
 *     period cohort (annual / semiannual / quarterly / monthly / weekly) with period-specific
 *     active-subscriber retention multipliers and subscriber share weights.
 *   - One-Time / Lifetime IAP Monthly Sales (`onetime_monthly_revenue_mid`) — NEVER
 *     counted as recurring subscription MRR and NEVER multiplied by a renewal factor.
 *   - Paid Upfront Download Revenue (`revenue_model_type = "paid_upfront"`).
 *
 * Shared cleanly between Cloudflare Workers SSR/API (`radar-service.js`), MCP server,
 * CLI, calibration script, and interactive what-if sliders (`opportunity.$keyword.tsx`).
 */

export const DEFAULT_ESTIMATOR_PARAMS = {
  downloadsPerWrittenReview: 250, // ~0.4% of iOS downloaders leave a written review
  downloadsPerRating: 55,         // ~1.8% of iOS downloaders tap a star rating (calibrated vs public MRR set)
  conversionRatePct: 3.0,         // ~3.0% download-to-paid (RevenueCat utility median)
  renewalMultiplier: 8.0,         // Baseline scale anchor for interactive slider (1.0x = scale 1/8, 8.0x = cohort default)
  appleFeeMode: "gross",          // "gross" (0%) | "net_15" (15% Small Business) | "net_30" (30%)
};

/**
 * Period-specific RevenueCat-grounded subscription cohort parameters:
 * - `weight`: relative share of paying subscribers choosing this billing cadence when multiple tiers coexist
 * - `activeCohortMult`: ratio of active paying subscriber base to new monthly paid cohort for that period
 *   (e.g., weekly subs churn quickly ~7.8 weeks = 1.8x monthly equiv; annual subs remain active ~10.5 cohort-months)
 */
export const SUBSCRIPTION_COHORT_BENCHMARKS = {
  annual: { weight: 0.60, activeCohortMult: 10.5 },
  semiannual: { weight: 0.12, activeCohortMult: 5.5 },
  quarterly: { weight: 0.12, activeCohortMult: 4.0 },
  monthly: { weight: 0.25, activeCohortMult: 3.8 },
  weekly: { weight: 0.15, activeCohortMult: 1.8 },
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

function stripTrialAndNormIapText(rawText, isSku = false) {
  let out = String(rawText || "");
  if (isSku) {
    // Strip free-trial SKU suffixes such as `1m_t20_1w` or `trial7d` so trial length never overrides billing cadence
    out = out.replace(/(?:_t\d+_\d+[dwmy]\b|trial[_-]?\d*[dwmy]?\b)/gi, " ");
  }
  out = out.replace(/([a-z])([A-Z])/g, "$1 $2");
  out = out.replace(/[_.\/\-()]+/g, " ").toLowerCase();
  out = out.replace(
    /\b(?:\d+\s*(?:day|days|d|week|weeks|w|month|months)\s*(?:free\s*)?trial|free\s*trial\s*\d*\s*(?:day|days|d|week|weeks|w)?|trial\s*\d+\s*(?:day|days|d|week|weeks|w))\b/g,
    " trial "
  );
  return out;
}

function detectIapCadenceTokens(normTxt, allowShortMo = false) {
  if (
    /\b(week|weekly|weeks|1\s*week|1week|1w|p1w|wk|7\s*day|7\s*days|7day|7days|7d)\b/.test(normTxt) ||
    /(每周|每週|包周|\/周)/.test(normTxt)
  ) {
    return "P1W";
  }
  if (
    /\b(year|yearly|annual|annually|1\s*year|1year|12\s*month|12\s*months|12month|12months|12m|1y|1yr|p1y|yr)\b/.test(
      normTxt
    ) ||
    /(每年|年费|年付|包年|\/年)/.test(normTxt)
  ) {
    return "P1Y";
  }
  if (
    /\b(6\s*month|6\s*months|6month|6months|6m|p6m|semi\s*annual|semiannual|half\s*year)\b/.test(
      normTxt
    ) ||
    normTxt.includes("半年")
  ) {
    return "P6M";
  }
  if (
    /\b(quarter|quarterly|3\s*month|3\s*months|3month|3months|3m|p3m)\b/.test(normTxt) ||
    /(每季|季度|包季|\/季)/.test(normTxt)
  ) {
    return "P3M";
  }
  if (
    /\b(month|monthly|months|1\s*month|1month|1m|p1m|per\s*month)\b/.test(normTxt) ||
    (allowShortMo && /\bmo\b/.test(normTxt)) ||
    /(每月|月费|月付|包月|\/月|1个月)/.test(normTxt)
  ) {
    return "P1M";
  }
  return null;
}

const ONE_TIME_IAP_TOKEN_RE =
  /\b(one\s*time|onetime|single\s*purchase|remove\s*ads?|no\s*ads?|noads|ad\s*free|adfree|full\s*version|unlock|unlocks|unlockall|upgrade|buy|purchase|tip\s*jar|tip|tips|donate|donation|coffee|coins?|credits?|tokens?|gems?|minutes?|content\s*pack|contentpack|pack|export\s*credit)\b/;

const SUBSCRIPTION_FALLBACK_TOKEN_RE =
  /\b(subscription|subscriptions|subscribe|sub|autorenew|auto\s*renew|autorec|recurring|trial|plan)\b/;

function buildCadenceTierResult(cadenceIso, usd, rawTitle) {
  if (cadenceIso === "P1W") {
    return {
      kind: "weekly",
      period: "P1W",
      rawUsd: usd,
      monthlyUsd: Number((usd * 4.33).toFixed(2)),
      isSubscription: true,
      title: String(rawTitle || "Weekly Subscription"),
    };
  }
  if (cadenceIso === "P1Y") {
    return {
      kind: "annual",
      period: "P1Y",
      rawUsd: usd,
      monthlyUsd: Number((usd / 12).toFixed(2)),
      isSubscription: true,
      title: String(rawTitle || "Annual Subscription"),
    };
  }
  if (cadenceIso === "P6M") {
    return {
      kind: "semiannual",
      period: "P6M",
      rawUsd: usd,
      monthlyUsd: Number((usd / 6).toFixed(2)),
      isSubscription: true,
      title: String(rawTitle || "Semi-Annual Subscription"),
    };
  }
  if (cadenceIso === "P3M") {
    return {
      kind: "quarterly",
      period: "P3M",
      rawUsd: usd,
      monthlyUsd: Number((usd / 3).toFixed(2)),
      isSubscription: true,
      title: String(rawTitle || "Quarterly Subscription"),
    };
  }
  return {
    kind: "monthly",
    period: "P1M",
    rawUsd: usd,
    monthlyUsd: usd,
    isSubscription: true,
    title: String(rawTitle || "Monthly Subscription"),
  };
}

/**
 * Normalize an IAP tier into its billing cadence & strict subscription vs one-time classification.
 * 100% parity with `radar/sources.py::_enrich_iap_tier`:
 *   - Non-temporal tier words (`pro`, `plus`, `premium`, `unlimited`, `vip`) NEVER imply `P1M`.
 *   - Both `title` and `sku` (`offerName`) are inspected with free-trial suffixes stripped first.
 *   - Explicit `is_subscription === false` or one-time / ad-removal / consumable tokens without
 *     any recurring cadence ALWAYS classify as `onetime` (`isSubscription: false`).
 */
export function normalizeIapTierMonthly(tier) {
  const rawTitle = String(tier?.title || "").trim();
  const rawPrice = String(tier?.price || "").trim();
  const rawSku = String(tier?.sku || "").trim();
  const periodRaw = String(tier?.period || "").trim().toUpperCase();
  const usd = parseUsdPrice(rawPrice, tier?.price_num);
  if (!usd) return null;

  const tpNorm = stripTrialAndNormIapText(`${rawTitle} ${rawPrice}`, false);
  const skuNorm = stripTrialAndNormIapText(rawSku, true);
  const allNorm = `${tpNorm} ${skuNorm}`.trim();

  // 1. Explicit Lifetime ALWAYS wins
  if (
    periodRaw === "LIFETIME" ||
    /\b(lifetime|forever|life\s*time)\b/.test(allNorm) ||
    /(终身|永久|买断)/.test(allNorm)
  ) {
    return {
      kind: "onetime",
      period: "lifetime",
      rawUsd: usd,
      monthlyUsd: usd,
      isSubscription: false,
      title: rawTitle || "Lifetime IAP",
    };
  }

  // 2. Explicit non-subscription flag when no temporal cadence token exists in title/SKU
  const detectedCadence =
    detectIapCadenceTokens(tpNorm, true) || detectIapCadenceTokens(skuNorm, false);

  if (tier?.is_subscription === false && !detectedCadence) {
    return {
      kind: "onetime",
      period: "one_time",
      rawUsd: usd,
      monthlyUsd: usd,
      isSubscription: false,
      title: rawTitle || "One-Time IAP",
    };
  }

  // 3. Explicit temporal cadence in title/price or trial-stripped SKU
  if (detectedCadence) {
    return buildCadenceTierResult(detectedCadence, usd, rawTitle);
  }

  // 4. Explicit one-time / ad-removal / unlock / consumable tokens (overrides legacy false `P1M` stamps!)
  if (
    periodRaw === "ONE_TIME" ||
    periodRaw === "ONETIME" ||
    periodRaw === "NON_CONSUMABLE" ||
    periodRaw === "CONSUMABLE" ||
    ONE_TIME_IAP_TOKEN_RE.test(allNorm)
  ) {
    return {
      kind: "onetime",
      period: "one_time",
      rawUsd: usd,
      monthlyUsd: usd,
      isSubscription: false,
      title: rawTitle || "One-Time IAP",
    };
  }

  // 5. Explicit subscription / auto-renew / trial / plan token without cadence
  if (SUBSCRIPTION_FALLBACK_TOKEN_RE.test(allNorm)) {
    return buildCadenceTierResult(usd >= 24.99 ? "P1Y" : "P1M", usd, rawTitle);
  }

  // 6. Trusted ISO period from upstream (e.g. amp-api subscriptionPeriod) when no contradiction
  if (["P1W", "P1M", "P3M", "P6M", "P1Y"].includes(periodRaw) && tier?.is_subscription !== false) {
    return buildCadenceTierResult(periodRaw, usd, rawTitle);
  }

  if (tier?.is_subscription === true) {
    return buildCadenceTierResult(usd >= 24.99 ? "P1Y" : "P1M", usd, rawTitle);
  }

  // 7. Conservative default: unverified non-temporal IAP is one-time
  return {
    kind: "onetime",
    period: "one_time",
    rawUsd: usd,
    monthlyUsd: usd,
    isSubscription: false,
    title: rawTitle || "One-Time IAP",
  };
}

function medianOf(nums) {
  if (!nums.length) return 0;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/**
 * Derive structured per-period cohort pricing from an app's IAP tiers / upfront price.
 */
export function deriveEffectivePricing(app) {
  const tiers = Array.isArray(app?.iap_tiers) ? app.iap_tiers : [];
  const normalized = tiers.map(normalizeIapTierMonthly).filter(Boolean);
  const upfront = Number(app?.download_price || 0);

  if (normalized.length > 0) {
    const subs = normalized.filter((x) => x.isSubscription);
    const onetimes = normalized.filter((x) => !x.isSubscription);

    // Group subscription tiers by billing period and take true arithmetic median within each period
    const subByPeriod = new Map();
    for (const s of subs) {
      if (!subByPeriod.has(s.kind)) subByPeriod.set(s.kind, []);
      subByPeriod.get(s.kind).push(s);
    }

    const repOneTime =
      onetimes.length > 0
        ? Number(medianOf(onetimes.map((x) => x.rawUsd)).toFixed(2))
        : 0;
    const oneTimeShareWhenHybrid =
      repOneTime >= 200 ? 0.03 : repOneTime >= 100 ? 0.06 : 0.1;

    const cohorts = [];
    if (subByPeriod.size > 0) {
      const presentPeriods = [...subByPeriod.keys()];
      const weightSum = presentPeriods.reduce(
        (acc, p) => acc + (SUBSCRIPTION_COHORT_BENCHMARKS[p]?.weight || 0.2),
        0
      );
      const subPoolShare = onetimes.length > 0 ? 1 - oneTimeShareWhenHybrid : 1.0;

      for (const p of presentPeriods) {
        const list = subByPeriod.get(p);
        const repMonthly = Number(medianOf(list.map((x) => x.monthlyUsd)).toFixed(2));
        const repRaw = Number(medianOf(list.map((x) => x.rawUsd)).toFixed(2));
        const bench = SUBSCRIPTION_COHORT_BENCHMARKS[p] || {
          weight: 0.2,
          activeCohortMult: 4.0,
        };
        const share = (bench.weight / Math.max(0.001, weightSum)) * subPoolShare;
        cohorts.push({
          period: p,
          raw_usd: repRaw,
          monthly_equiv_usd: repMonthly,
          share: Number(share.toFixed(4)),
          active_cohort_mult: bench.activeCohortMult,
          is_subscription: true,
        });
      }
    }

    if (onetimes.length > 0) {
      const share = subByPeriod.size > 0 ? oneTimeShareWhenHybrid : 1.0;
      cohorts.push({
        period: "onetime",
        raw_usd: repOneTime,
        monthly_equiv_usd: repOneTime,
        share: Number(share.toFixed(4)),
        active_cohort_mult: 1.0,
        is_subscription: false,
      });
    }

    const hasSub = subByPeriod.size > 0;
    const hasOneTime = onetimes.length > 0;
    const subCohorts = cohorts.filter((c) => c.is_subscription);
    const subShareTotal = subCohorts.reduce((s, c) => s + c.share, 0);
    // Keep effectiveMonthlyUsd strictly on subscription monthly equivalents when subscriptions exist,
    // so a $399 lifetime option never distorts the displayed monthly subscription price.
    const weightedMonthly =
      hasSub && subShareTotal > 0
        ? subCohorts.reduce((s, c) => s + c.monthly_equiv_usd * (c.share / subShareTotal), 0)
        : repOneTime;

    return {
      effectiveMonthlyUsd: Number(weightedMonthly.toFixed(2)),
      hasSubscription: hasSub,
      hasOneTimeIap: hasOneTime,
      revenueModelType:
        hasSub && hasOneTime
          ? "hybrid"
          : hasSub
            ? "subscription"
            : "one_time_iap",
      priceSource: "iap_tiers",
      parsedTierCount: normalized.length,
      cohorts,
    };
  }

  if (upfront > 0) {
    return {
      effectiveMonthlyUsd: Number(upfront.toFixed(2)),
      hasSubscription: false,
      hasOneTimeIap: false,
      revenueModelType: "paid_upfront",
      priceSource: "paid_upfront",
      parsedTierCount: 0,
      cohorts: [
        {
          period: "paid_upfront",
          raw_usd: Number(upfront.toFixed(2)),
          monthly_equiv_usd: Number(upfront.toFixed(2)),
          share: 1.0,
          active_cohort_mult: 1.0,
          is_subscription: false,
        },
      ],
    };
  }

  if (app?.has_iap_badge) {
    const bench =
      CATEGORY_BENCHMARK_MONTHLY_USD[app?.primary_genre] ||
      CATEGORY_BENCHMARK_MONTHLY_USD.Utilities;
    return {
      effectiveMonthlyUsd: bench,
      hasSubscription: true,
      hasOneTimeIap: false,
      revenueModelType: "subscription_unverified_benchmark",
      priceSource: "category_benchmark",
      parsedTierCount: 0,
      cohorts: [
        {
          period: "category_benchmark",
          raw_usd: bench,
          monthly_equiv_usd: bench,
          share: 1.0,
          active_cohort_mult: DEFAULT_ESTIMATOR_PARAMS.renewalMultiplier,
          is_subscription: true,
        },
      ],
    };
  }

  // Free app with no detected IAP / paid upfront (may monetize via ads or unscraped IAP)
  return {
    effectiveMonthlyUsd: 0,
    hasSubscription: false,
    hasOneTimeIap: false,
    revenueModelType: "free_or_unverified",
    priceSource: "free_or_unverified",
    parsedTierCount: 0,
    cohorts: [],
  };
}

/**
 * Estimate monthly downloads, total monthly revenue, recurring subscription MRR,
 * and one-time monthly sales for a single iOS app.
 */
export function estimateAppRevenue(app, overrides = {}) {
  const cfg = { ...DEFAULT_ESTIMATOR_PARAMS, ...overrides };
  const ratingCount = Math.max(0, Number(app?.rating_count || 0));
  const ageDays =
    app?.age_days !== null && app?.age_days !== undefined
      ? Math.max(7, Number(app.age_days))
      : 365;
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
    ratingCount > 0
      ? (ratingCount / ageMonths) * cfg.downloadsPerRating * staleDecay
      : 0;
  if (dlFromRatings > 0) {
    signalsUsed.push("L3评分数与上架天数");
  }

  if (dlFromL4 > 0 && dlFromRatings > 0) {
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
  let grossingRevAnchor = 0;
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
      grossingRevAnchor = Math.round(165000 * Math.pow(chartRank, -0.88));
      dlSpread = Math.min(dlSpread, 0.32);
    }
  }

  const dlLow = Math.max(0, Math.round(dlMid * (1 - dlSpread)));
  const dlMidRounded = Math.max(0, Math.round(dlMid));
  const dlHigh = Math.max(0, Math.round(dlMid * (1 + dlSpread)));

  // 4. Per-Period Cohort Monetization Calculation (strictly separating Subscription MRR vs One-Time Sales)
  const pricing = deriveEffectivePricing(app);
  if (pricing.priceSource === "iap_tiers") {
    signalsUsed.push(`L5实测内购(${pricing.parsedTierCount}档)`);
  } else if (pricing.priceSource === "paid_upfront") {
    signalsUsed.push("L3付费买断价");
  }

  const conv = Math.max(0.002, cfg.conversionRatePct / 100);
  const sliderScale =
    cfg.renewalMultiplier / DEFAULT_ESTIMATOR_PARAMS.renewalMultiplier;

  let grossSubMrr = 0;
  let grossOneTimeRev = 0;
  const cohortBreakdown = [];

  if (pricing.priceSource === "paid_upfront") {
    grossOneTimeRev = dlMidRounded * pricing.effectiveMonthlyUsd;
    cohortBreakdown.push({
      period: "paid_upfront",
      raw_usd: pricing.effectiveMonthlyUsd,
      monthly_equiv_usd: pricing.effectiveMonthlyUsd,
      share_pct: 100,
      retention_multiplier: 1.0,
      monthly_revenue_usd: Math.round(grossOneTimeRev),
      is_subscription: false,
    });
  } else {
    for (const c of pricing.cohorts) {
      if (c.is_subscription) {
        const effMult = Number((c.active_cohort_mult * sliderScale).toFixed(2));
        const rev = dlMidRounded * conv * c.share * c.monthly_equiv_usd * effMult;
        grossSubMrr += rev;
        cohortBreakdown.push({
          period: c.period,
          raw_usd: c.raw_usd,
          monthly_equiv_usd: c.monthly_equiv_usd,
          share_pct: Math.round(c.share * 100),
          retention_multiplier: effMult,
          monthly_revenue_usd: Math.round(rev),
          is_subscription: true,
        });
      } else {
        // One-time IAP: paid ONCE by new monthly converters (1.0x, NEVER multiplied by renewal factor!)
        const rev = dlMidRounded * conv * c.share * c.raw_usd;
        grossOneTimeRev += rev;
        cohortBreakdown.push({
          period: c.period,
          raw_usd: c.raw_usd,
          monthly_equiv_usd: c.raw_usd,
          share_pct: Math.round(c.share * 100),
          retention_multiplier: 1.0,
          monthly_revenue_usd: Math.round(rev),
          is_subscription: false,
        });
      }
    }
  }

  let grossTotalMid = grossSubMrr + grossOneTimeRev;
  if (grossingRevAnchor > 0) {
    const blended =
      grossTotalMid > 0
        ? grossTotalMid * 0.45 + grossingRevAnchor * 0.55
        : grossingRevAnchor;
    if (pricing.hasSubscription && grossTotalMid > 0) {
      const subRatio = grossSubMrr / grossTotalMid;
      grossSubMrr = blended * subRatio;
      grossOneTimeRev = blended * (1 - subRatio);
    } else if (pricing.hasSubscription) {
      grossSubMrr = blended;
    } else {
      grossOneTimeRev = blended;
    }
    grossTotalMid = blended;
  }

  const feeFactor =
    cfg.appleFeeMode === "net_15"
      ? 0.85
      : cfg.appleFeeMode === "net_30"
        ? 0.7
        : 1.0;

  const adjSubMrr = Math.round(grossSubMrr * feeFactor);
  const adjOneTimeRev = Math.round(grossOneTimeRev * feeFactor);
  const adjTotalMid = adjSubMrr + adjOneTimeRev;

  const revSpread =
    pricing.priceSource === "iap_tiers" || grossingRevAnchor > 0 ? 0.38 : 0.5;
  const totalRevLow = Math.max(0, Math.round(adjTotalMid * (1 - revSpread)));
  const totalRevHigh = Math.max(0, Math.round(adjTotalMid * (1 + revSpread)));
  const subMrrLow = Math.max(0, Math.round(adjSubMrr * (1 - revSpread)));
  const subMrrHigh = Math.max(0, Math.round(adjSubMrr * (1 + revSpread)));

  const confidence =
    (dlFromL4 > 0 || grossingRevAnchor > 0) &&
    (pricing.priceSource === "iap_tiers" || pricing.priceSource === "paid_upfront")
      ? "high"
      : dlMidRounded > 0 && pricing.effectiveMonthlyUsd > 0
        ? "medium"
        : "low";

  const subShareSum = cohortBreakdown
    .filter((c) => c.is_subscription)
    .reduce((s, c) => s + c.share_pct, 0);
  const effectiveRetentionMultiplier =
    subShareSum > 0
      ? Number(
          cohortBreakdown
            .filter((c) => c.is_subscription)
            .reduce(
              (s, c) => s + c.retention_multiplier * (c.share_pct / subShareSum),
              0
            )
            .toFixed(2)
        )
      : 1.0;

  return {
    monthly_downloads_low: dlLow,
    monthly_downloads_mid: dlMidRounded,
    monthly_downloads_high: dlHigh,
    // Total monthly revenue run-rate (recurring subscription MRR + one-time monthly sales)
    total_monthly_revenue_low: totalRevLow,
    total_monthly_revenue_mid: adjTotalMid,
    total_monthly_revenue_high: totalRevHigh,
    // Strictly separated recurring subscription MRR vs one-time monthly revenue
    subscription_mrr_low: subMrrLow,
    subscription_mrr_mid: adjSubMrr,
    subscription_mrr_high: subMrrHigh,
    onetime_monthly_revenue_mid: adjOneTimeRev,
    revenue_model_type: pricing.revenueModelType,
    effective_monthly_price_usd: pricing.effectiveMonthlyUsd,
    effective_retention_multiplier: effectiveRetentionMultiplier,
    price_source: pricing.priceSource,
    has_subscription: pricing.hasSubscription,
    cohort_breakdown: cohortBreakdown,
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
  let totalRevLow = 0;
  let totalRevMid = 0;
  let totalRevHigh = 0;
  let subMrrLow = 0;
  let subMrrMid = 0;
  let subMrrHigh = 0;
  let oneTimeRevMid = 0;
  let pricedApps = 0;

  for (const c of top5) {
    const est =
      c.revenue_estimate && Object.keys(overrides).length === 0
        ? c.revenue_estimate
        : estimateAppRevenue(c, overrides);
    const itemTotalMid = Number(est.total_monthly_revenue_mid ?? 0);
    const itemSubMid = Number(
      est.subscription_mrr_mid ?? (est.has_subscription ? itemTotalMid : 0)
    );
    const itemOneTimeMid = Number(
      est.onetime_monthly_revenue_mid ?? (!est.has_subscription ? itemTotalMid : 0)
    );

    dlLow += est.monthly_downloads_low;
    dlMid += est.monthly_downloads_mid;
    dlHigh += est.monthly_downloads_high;
    totalRevLow += Number(est.total_monthly_revenue_low ?? 0);
    totalRevMid += itemTotalMid;
    totalRevHigh += Number(est.total_monthly_revenue_high ?? 0);
    subMrrLow += Number(est.subscription_mrr_low ?? 0);
    subMrrMid += itemSubMid;
    subMrrHigh += Number(est.subscription_mrr_high ?? 0);
    oneTimeRevMid += itemOneTimeMid;
    if (itemTotalMid > 0) pricedApps += 1;
  }

  return {
    sample_apps: top5.length,
    monetized_apps: pricedApps,
    monthly_downloads_low: dlLow,
    monthly_downloads_mid: dlMid,
    monthly_downloads_high: dlHigh,
    total_monthly_revenue_low: totalRevLow,
    total_monthly_revenue_mid: totalRevMid,
    total_monthly_revenue_high: totalRevHigh,
    subscription_mrr_low: subMrrLow,
    subscription_mrr_mid: subMrrMid,
    subscription_mrr_high: subMrrHigh,
    onetime_monthly_revenue_mid: oneTimeRevMid,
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
