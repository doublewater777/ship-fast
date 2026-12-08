/**
 * ShipFast V5 Market Precision & ASA Acquisition Economics Engine
 *
 * Pure zero-dependency deterministic module shared across:
 *  - Cloudflare Workers SSR / API (`radar-service.js`)
 *  - Interactive Track Detail Simulator (`precision-decision-panel.tsx`)
 *  - Agent-first CLI (`shipfast`) & MCP Server (`/api/mcp`)
 *
 * Implements:
 *  1. 15-Month Official Apple Ads Trend Classifier (`accelerating` / `evergreen` / `seasonal` / `declining`)
 *  2. Self-Built Organic Ranking Difficulty Model (`0–100`):
 *     - Top-10 Title & Subtitle exact/token match lock
 *     - Recent <=180d small-app (<=250 ratings) Top-10 breakout relief (key anti-false-negative signal)
 *     - Median rating count barrier
 *     - Incumbent stagnation / low-star fragility
 *  3. RevenueCat Subscription Funnel + SplitMetrics ASA Category CPT Benchmarks
 *  4. Interactive ASA Paid Acquisition, Breakeven CPT, Paid Subscriber CAC & ROAS Simulator
 *  5. Multi-Country Official ASA Demand (`US / GB / DE / JP`) × Competitor Missing Locale Arbitrage
 */

/**
 * Grounded in RevenueCat "State of Subscription Apps" & SplitMetrics Apple Search Ads Benchmarks (US Storefront).
 */
export const CATEGORY_PRECISION_BENCHMARKS = {
  Utilities: {
    asaTapToInstallPct: 54.0,
    downloadToTrialPct: 6.2,
    trialToPaidPct: 44.0,
    downloadToPaidPct: 2.8,
    year1RetentionPct: 31.0,
    avgAsaCptUsd: 1.65,
    asaCptRangeUsd: [1.15, 2.45],
  },
  Productivity: {
    asaTapToInstallPct: 50.0,
    downloadToTrialPct: 6.8,
    trialToPaidPct: 42.0,
    downloadToPaidPct: 2.9,
    year1RetentionPct: 35.0,
    avgAsaCptUsd: 2.15,
    asaCptRangeUsd: [1.45, 3.1],
  },
  "Health & Fitness": {
    asaTapToInstallPct: 48.0,
    downloadToTrialPct: 8.5,
    trialToPaidPct: 39.0,
    downloadToPaidPct: 3.3,
    year1RetentionPct: 36.0,
    avgAsaCptUsd: 2.35,
    asaCptRangeUsd: [1.6, 3.4],
  },
  "Photo & Video": {
    asaTapToInstallPct: 56.0,
    downloadToTrialPct: 7.8,
    trialToPaidPct: 38.0,
    downloadToPaidPct: 3.0,
    year1RetentionPct: 28.0,
    avgAsaCptUsd: 1.55,
    asaCptRangeUsd: [1.05, 2.3],
  },
  Finance: {
    asaTapToInstallPct: 42.0,
    downloadToTrialPct: 6.4,
    trialToPaidPct: 46.0,
    downloadToPaidPct: 3.0,
    year1RetentionPct: 41.0,
    avgAsaCptUsd: 4.2,
    asaCptRangeUsd: [2.9, 6.2],
  },
  Business: {
    asaTapToInstallPct: 46.0,
    downloadToTrialPct: 7.2,
    trialToPaidPct: 45.0,
    downloadToPaidPct: 3.2,
    year1RetentionPct: 39.0,
    avgAsaCptUsd: 2.85,
    asaCptRangeUsd: [1.9, 4.2],
  },
  Education: {
    asaTapToInstallPct: 51.0,
    downloadToTrialPct: 7.5,
    trialToPaidPct: 37.0,
    downloadToPaidPct: 2.8,
    year1RetentionPct: 32.0,
    avgAsaCptUsd: 1.95,
    asaCptRangeUsd: [1.3, 2.8],
  },
  Lifestyle: {
    asaTapToInstallPct: 52.0,
    downloadToTrialPct: 6.0,
    trialToPaidPct: 36.0,
    downloadToPaidPct: 2.2,
    year1RetentionPct: 27.0,
    avgAsaCptUsd: 1.6,
    asaCptRangeUsd: [1.1, 2.35],
  },
};

export function getCategoryPrecisionBenchmark(category) {
  const key = String(category || "").trim();
  if (CATEGORY_PRECISION_BENCHMARKS[key]) {
    return { category: key, ...CATEGORY_PRECISION_BENCHMARKS[key] };
  }
  const found = Object.entries(CATEGORY_PRECISION_BENCHMARKS).find(
    ([k]) => k.toLowerCase() === key.toLowerCase()
  );
  if (found) return { category: found[0], ...found[1] };
  return { category: key || "Utilities", ...CATEGORY_PRECISION_BENCHMARKS.Utilities };
}

/**
 * Classifies a 3–15 month series of official Apple Ads Search Popularity (`1–100`) points
 * into `accelerating` | `evergreen` | `seasonal` | `declining`.
 */
export function classifyAsaPopularityTrend(rawPoints = []) {
  const pts = (Array.isArray(rawPoints) ? rawPoints : [])
    .map((p) => ({
      period: String(p.period || p.period_start || p.p || "").slice(0, 7),
      sp: Number(p.sp ?? p.popularity_1_100 ?? p.popularity1to100 ?? 0),
      rank:
        p.rank !== undefined && p.rank !== null
          ? Number(p.rank)
          : p.rank_in_genre !== undefined && p.rank_in_genre !== null
            ? Number(p.rank_in_genre)
            : p.r !== undefined && p.r !== null
              ? Number(p.r)
              : null,
    }))
    .filter((p) => p.period && p.sp > 0)
    .sort((a, b) => a.period.localeCompare(b.period));

  // Deduplicate by YYYY-MM keeping highest SP if term appeared in >1 genre
  const byMonth = new Map();
  for (const p of pts) {
    const prev = byMonth.get(p.period);
    if (!prev || p.sp > prev.sp) byMonth.set(p.period, p);
  }
  const series = Array.from(byMonth.values()).sort((a, b) =>
    a.period.localeCompare(b.period)
  );

  if (series.length === 0) return null;

  const first = series[0];
  const last = series[series.length - 1];
  const spVals = series.map((x) => x.sp);
  const minSp = Math.min(...spVals);
  const maxSp = Math.max(...spVals);
  const spread = maxSp - minSp;
  const meanSp = Number(
    (spVals.reduce((s, v) => s + v, 0) / spVals.length).toFixed(1)
  );
  const deltaSp = last.sp - first.sp;
  const ref3m = series[Math.max(0, series.length - 4)];
  const recent3mDelta = last.sp - ref3m.sp;
  const rankDelta =
    first.rank && last.rank ? first.rank - last.rank : null; // positive = moved closer to #1

  let status = "evergreen";
  let label = "🌲 常青刚需";
  let badge_variant = "emerald";

  if (
    series.length >= 2 &&
    (deltaSp >= 4 ||
      (recent3mDelta >= 3 && deltaSp >= 2) ||
      (deltaSp >= 1 && rankDelta !== null && rankDelta >= 45))
  ) {
    status = "accelerating";
    label = "📈 加速增长";
    badge_variant = "emerald";
  } else if (
    series.length >= 2 &&
    (deltaSp <= -4 || (recent3mDelta <= -3 && deltaSp <= -2))
  ) {
    status = "declining";
    label = "📉 衰退滑坡";
    badge_variant = "rose";
  } else if (series.length >= 4 && spread >= 7 && Math.abs(deltaSp) < 4) {
    status = "seasonal";
    label = "🌊 季节波动";
    badge_variant = "amber";
  }

  let peakMonth = series[0]?.period || null;
  for (const pt of series) {
    if (pt.sp === maxSp) peakMonth = pt.period;
  }

  const summary =
    series.length === 1
      ? `单期官方热度 SP ${last.sp}（${last.period}）`
      : status === "accelerating"
        ? `近 ${series.length} 个月官方 SP 从 ${first.sp} 升至 ${last.sp}（+${deltaSp}${rankDelta ? `，品类排位跃升 +${rankDelta} 名` : ""}），处于真实搜索扩量期。`
        : status === "declining"
          ? `近 ${series.length} 个月官方 SP 从 ${first.sp} 滑落至 ${last.sp}（${deltaSp}），搜索热度呈下行趋势，需警惕红利退潮。`
          : status === "seasonal"
            ? `近 ${series.length} 个月官方 SP 在 ${minSp}–${maxSp} 之间周期波动（峰值月份 ${peakMonth}），宜卡在旺季前 6 周发包。`
            : `近 ${series.length} 个月官方 SP 稳定维持在 ${minSp}–${maxSp}（均值 ${meanSp}），属非泡沫型长期常青工具刚需。`;

  return {
    status,
    label,
    badge_variant,
    months_count: series.length,
    earliest_period: first.period,
    latest_period: last.period,
    earliest_sp: first.sp,
    latest_sp: last.sp,
    min_sp: minSp,
    max_sp: maxSp,
    mean_sp: meanSp,
    delta_sp: deltaSp,
    recent_3m_delta: recent3mDelta,
    rank_delta: rankDelta,
    peak_period: peakMonth,
    summary,
    points: series.map((x) => ({
      p: x.period,
      sp: x.sp,
      r: x.rank,
    })),
  };
}

function normalizePhraseTokens(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

function scoreKeywordTitleMatch(keyword, appName, appSubtitle) {
  const kwClean = String(keyword || "").trim().toLowerCase();
  const kwTokens = normalizePhraseTokens(kwClean);
  const nameLower = String(appName || "").toLowerCase();
  const subLower = String(appSubtitle || "").toLowerCase();

  if (!kwClean || kwTokens.length === 0) {
    return { level: "none", weight: 0 };
  }
  if (nameLower.includes(kwClean)) {
    return { level: "exact_title", weight: 1.0 };
  }
  const nameTokens = new Set(normalizePhraseTokens(nameLower));
  const titleHitCount = kwTokens.filter((t) => nameTokens.has(t)).length;
  if (titleHitCount === kwTokens.length) {
    return { level: "all_tokens_title", weight: 0.82 };
  }
  if (subLower.includes(kwClean)) {
    return { level: "exact_subtitle", weight: 0.6 };
  }
  const combinedTokens = new Set([
    ...nameTokens,
    ...normalizePhraseTokens(subLower),
  ]);
  const combinedHitCount = kwTokens.filter((t) => combinedTokens.has(t)).length;
  if (combinedHitCount === kwTokens.length) {
    return { level: "split_title_subtitle", weight: 0.45 };
  }
  if (titleHitCount > 0 || combinedHitCount > 0) {
    return {
      level: "partial",
      weight: Number(((combinedHitCount / kwTokens.length) * 0.3).toFixed(2)),
    };
  }
  return { level: "none", weight: 0 };
}

function medianNum(vals) {
  if (!vals.length) return 0;
  const s = [...vals].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

/**
 * Self-Built Organic Ranking Difficulty Model (`0–100`, lower = easier for an indie app to crack Top 10).
 *
 * Unlike opaque 3rd-party ASO difficulty scores that only look at #1's lifetime ratings,
 * this model heavily rewards empirical proof that **recent small apps (`<=180d`, `<=250` ratings)**
 * are already ranking inside the Top 10, and penalizes tracks locked by exact-title active giants.
 */
export function computeOrganicRankingDifficulty(task = {}, competitors = []) {
  const kw = String(task?.keyword || "").trim();
  const top10 = (Array.isArray(competitors) ? competitors : []).slice(0, 10);
  const top5 = top10.slice(0, 5);
  const sampleN = Math.max(1, top10.length);

  if (top10.length === 0) {
    return {
      score: 25,
      tier: "easy",
      label: "🟢 极易打穿",
      badge_variant: "emerald",
      summary: "当前关键词前排竞品样本极少，精确匹配标题即可快速切入首屏。",
      metrics: {
        top_n_analyzed: 0,
        median_top10_ratings: Number(task?.median_rating_count || 0),
        exact_title_match_count: 0,
        exact_title_match_pct: 0,
        newcomer_top10_count: Number(task?.rising_star_count || 0),
        small_app_under_200_ratings_count: 0,
        vulnerable_top5_count: Number(task?.pain_target_count || 0),
        weakest_top5_slot: null,
      },
      breakdown: {
        rating_barrier_35: 10,
        title_lock_25: 5,
        incumbent_lock_25: 5,
        defender_rigidity_15: 5,
      },
    };
  }

  // 1. Rating Barrier (0 - 35 pts)
  const top10Ratings = top10.map((c) => Math.max(0, Number(c?.rating_count || 0)));
  const medianRatings =
    top10.length >= 5
      ? medianNum(top10Ratings)
      : Number(task?.median_rating_count ?? medianNum(top10Ratings));
  // log10(1) = 0 -> 0 pts; log10(100) = 2 -> ~12 pts; log10(1500) = 3.17 -> ~21 pts; log10(50000) = 4.7 -> 35 pts
  const ratingBarrier35 = Math.max(
    2,
    Math.min(35, Math.round(Math.pow(Math.log10(medianRatings + 1), 1.22) * 5.2))
  );

  // 2. Title & Subtitle Exact Match Density (0 - 25 pts)
  let matchWeightSum = 0;
  let exactTitleCount = 0;
  let subtitleOrTokenCount = 0;
  for (const c of top10) {
    const m = scoreKeywordTitleMatch(kw, c?.name, c?.subtitle);
    matchWeightSum += m.weight;
    if (m.level === "exact_title" || m.level === "all_tokens_title") {
      exactTitleCount += 1;
    } else if (m.weight >= 0.45) {
      subtitleOrTokenCount += 1;
    }
  }
  const avgTitleLock = matchWeightSum / sampleN;
  const titleLock25 = Math.max(2, Math.min(25, Math.round(avgTitleLock * 25)));

  // 3. Newcomer & Small-App Breakout Relief -> Incumbent Lock (0 - 25 pts)
  // Check how many Top-10 apps are recent small breakouts or low-rating (<200 ratings) survivors
  let newcomerBreakoutCount = 0;
  let smallUnder200Count = 0;
  for (const c of top10) {
    const age = c?.age_days !== null && c?.age_days !== undefined ? Number(c.age_days) : 999;
    const rc = Math.max(0, Number(c?.rating_count || 0));
    if (rc < 200) smallUnder200Count += 1;
    if ((age <= 180 && rc <= 350) || (age <= 365 && rc <= 120) || c?.is_rising_star) {
      newcomerBreakoutCount += 1;
    }
  }
  newcomerBreakoutCount = Math.max(
    newcomerBreakoutCount,
    Math.min(3, Number(task?.rising_star_count || 0))
  );
  // Base lock = 23; every newcomer in Top 10 cuts 7 pts; every <200-rating app in Top 10 cuts 3.5 pts!
  const incumbentLock25 = Math.max(
    0,
    Math.min(
      25,
      Math.round(23 - newcomerBreakoutCount * 7 - smallUnder200Count * 3.2)
    )
  );

  // 4. Top-5 Defender Rigidity vs Vulnerability (0 - 15 pts)
  let vulnerableTop5Count = 0;
  let weakestSlot = null;
  for (let idx = 0; idx < top5.length; idx += 1) {
    const c = top5[idx];
    const stale =
      c?.days_since_update !== null && c?.days_since_update !== undefined
        ? Number(c.days_since_update)
        : 60;
    const r = c?.rating !== null && c?.rating !== undefined ? Number(c.rating) : 4.5;
    const rc = Number(c?.rating_count || 0);
    const verDrop =
      c?.current_version_rating && c?.rating
        ? Number(c.rating) - Number(c.current_version_rating)
        : 0;
    const isWeak = stale >= 210 || (r > 0 && r < 4.15) || verDrop >= 0.25 || rc < 120;
    if (isWeak) {
      vulnerableTop5Count += 1;
      if (!weakestSlot) {
        weakestSlot = {
          rank: c.rank || idx + 1,
          name: c.name,
          reason:
            rc < 120
              ? `仅 ${rc} 个评分即占据 #${c.rank || idx + 1}`
              : stale >= 210
                ? `已断更 ${stale} 天仍居 #${c.rank || idx + 1}`
                : r < 4.15
                  ? `评分仅 ${r}★ 痛点暴露`
                  : `现版评分下滑 (-${verDrop.toFixed(1)}★)`,
        };
      }
    }
  }
  const defenderRigidity15 = Math.max(
    0,
    Math.min(15, Math.round(15 - (vulnerableTop5Count / Math.max(1, top5.length)) * 15))
  );

  const rawScore =
    ratingBarrier35 + titleLock25 + incumbentLock25 + defenderRigidity15;
  const score = Math.max(6, Math.min(96, rawScore));

  let tier = "moderate";
  let label = "🟡 中等可控";
  let badge_variant = "amber";
  if (score <= 35) {
    tier = "easy";
    label = "🟢 极易打穿 (ASO 绿灯)";
    badge_variant = "emerald";
  } else if (score <= 58) {
    tier = "moderate";
    label = "🟡 中等可控 (差异化可进前5)";
    badge_variant = "blue";
  } else if (score <= 76) {
    tier = "hard";
    label = "🟠 门槛偏高 (需切长尾+跨语系)";
    badge_variant = "amber";
  } else {
    tier = "fortress";
    label = "🔴 巨头铁桶 (纯自然极难进前5)";
    badge_variant = "rose";
  }

  const exactPct = Math.round((exactTitleCount / sampleN) * 100);
  const summaryParts = [];
  if (newcomerBreakoutCount > 0) {
    summaryParts.push(
      `前 ${sampleN} 名中有 ${newcomerBreakoutCount} 款近半年小体量新包成功破圈`
    );
  } else if (smallUnder200Count > 0) {
    summaryParts.push(
      `前 ${sampleN} 名中有 ${smallUnder200Count} 款不足 200 评的小包在榜`
    );
  } else {
    summaryParts.push(`前排中位评分数 ${medianRatings.toLocaleString()}`);
  }
  summaryParts.push(`标题精确/全词匹配率 ${exactPct}%（${exactTitleCount}/${sampleN}）`);
  if (weakestSlot) {
    summaryParts.push(`最佳突破口为 #${weakestSlot.rank}（${weakestSlot.reason}）`);
  }

  return {
    score,
    tier,
    label,
    badge_variant,
    summary: `${summaryParts.join("，")}。`,
    metrics: {
      top_n_analyzed: sampleN,
      median_top10_ratings: medianRatings,
      exact_title_match_count: exactTitleCount,
      exact_title_match_pct: exactPct,
      subtitle_match_count: subtitleOrTokenCount,
      newcomer_top10_count: newcomerBreakoutCount,
      small_app_under_200_ratings_count: smallUnder200Count,
      vulnerable_top5_count: vulnerableTop5Count,
      weakest_top5_slot: weakestSlot,
    },
    breakdown: {
      rating_barrier_35: ratingBarrier35,
      title_lock_25: titleLock25,
      incumbent_lock_25: incumbentLock25,
      defender_rigidity_15: defenderRigidity15,
    },
  };
}

/**
 * Interactive Apple Search Ads (ASA) Paid Acquisition & Unit Economics Simulator.
 *
 * Bridges:
 *  - SplitMetrics Category ASA CPT & Tap-to-Install CR Benchmarks
 *  - RevenueCat Category Download-to-Paid Conversion & Retention Benchmarks
 *  - Actual L5 Competitor Pricing -> Net Subscriber LTV (after Apple 15% SBP commission)
 */
export function simulateAsaAcquisitionEconomics(
  task = {},
  competitors = [],
  overrides = {}
) {
  const bench = getCategoryPrecisionBenchmark(task?.category);
  const top5 = (Array.isArray(competitors) ? competitors : []).slice(0, 5);

  // Derive realistic Net LTV default from L5 competitor effective monthly pricing
  const pricedMonthly = top5
    .map((c) =>
      Number(
        c?.live_estimate?.effective_monthly_price_usd ||
          c?.revenue_estimate?.effective_monthly_price_usd ||
          0
      )
    )
    .filter((v) => v > 0)
    .sort((a, b) => a - b);

  const anchorMonthly =
    pricedMonthly.length > 0
      ? pricedMonthly[Math.floor(pricedMonthly.length / 2)]
      : 5.99;
  const recMonthly = Number(Math.max(3.99, Math.min(14.99, anchorMonthly)).toFixed(2));
  const recAnnual = Number((Math.round(recMonthly * 7.2) - 0.01).toFixed(2));
  const recLifetime = Number((Math.round(recAnnual * 2.3) - 0.01).toFixed(2));
  const defaultNetLtv = Number(
    ((recAnnual * 0.6 + recMonthly * 4.2 * 0.25 + recLifetime * 0.15) * 0.85).toFixed(2)
  );

  const tapToInstallPct = Math.max(
    10,
    Math.min(90, Number(overrides.tapToInstallPct ?? bench.asaTapToInstallPct))
  );
  const tapCr = tapToInstallPct / 100;

  // Support driving either by `cptUsd` (Apple Ads tap bid) OR direct `cpaDownloadUsd` (cost per download)
  let cptUsd;
  let cpaDownloadUsd;
  if (overrides.cpaDownloadUsd !== undefined && overrides.cpaDownloadUsd !== null) {
    cpaDownloadUsd = Math.max(0.05, Number(overrides.cpaDownloadUsd));
    cptUsd = Number((cpaDownloadUsd * tapCr).toFixed(2));
  } else {
    cptUsd = Math.max(0.1, Number(overrides.cptUsd ?? bench.avgAsaCptUsd));
    cpaDownloadUsd = Number((cptUsd / tapCr).toFixed(2));
  }

  const downloadToPaidPct = Math.max(
    0.2,
    Math.min(
      25,
      Number(overrides.downloadToPaidPct ?? bench.downloadToPaidPct)
    )
  );
  const convRate = downloadToPaidPct / 100;
  const netLtvUsd = Math.max(
    1,
    Number(overrides.netLtvUsd ?? defaultNetLtv)
  );

  // Core Profitability Metrics (matching the exact quantitative model)
  const paidUserCacUsd = Number((cpaDownloadUsd / convRate).toFixed(2));
  const breakevenCpaDownloadUsd = Number((netLtvUsd * convRate).toFixed(2));
  const breakevenCptUsd = Number((breakevenCpaDownloadUsd * tapCr).toFixed(2));
  const safe3xCptUsd = Number((breakevenCptUsd / 3.0).toFixed(2));
  const profitPerDownloadUsd = breakevenCpaDownloadUsd - cpaDownloadUsd;
  const profitPer1000DownloadsUsd = Math.round(profitPerDownloadUsd * 1000);
  const roasMultiple = Number((netLtvUsd / Math.max(0.01, paidUserCacUsd)).toFixed(2));

  // Pre-code Category CPT Feasibility Verdict
  const [catCptLow, catCptHigh] = bench.asaCptRangeUsd;
  let feasibility = "marginal";
  let feasibilityLabel = "🟡 仅适合长尾低价词捡漏（大词买量紧平衡）";
  if (breakevenCptUsd >= bench.avgAsaCptUsd * 1.45) {
    feasibility = "profitable";
    feasibilityLabel = "🟢 买量正循环（LTV 足以覆盖该品类 ASA 均价 CPT）";
  } else if (breakevenCptUsd < catCptLow * 0.85) {
    feasibility = "negative";
    feasibilityLabel = "🔴 买量倒挂（品类 CPT 高于盈亏红线，严禁烧钱买量，仅走纯自然 ASO）";
  }

  // $70 ($10/day x 7d) Exact-Match Live Validation Forecast
  const testDailyBudgetUsd = Number(overrides.testDailyBudgetUsd ?? 15);
  const testDays = Number(overrides.testDays ?? 7);
  const testTotalBudgetUsd = testDailyBudgetUsd * testDays;
  const estTestTaps = Math.max(1, Math.round(testTotalBudgetUsd / cptUsd));
  const estTestInstalls = Math.max(1, Math.round(estTestTaps * tapCr));
  const estTestTrials = Math.max(
    0,
    Number((estTestInstalls * (bench.downloadToTrialPct / 100)).toFixed(1))
  );
  const estTestPaidUsers = Number((estTestInstalls * convRate).toFixed(1));

  return {
    category_benchmark: bench,
    inputs: {
      cpt_usd: Number(cptUsd.toFixed(2)),
      tap_to_install_pct: Number(tapToInstallPct.toFixed(1)),
      cpa_download_usd: Number(cpaDownloadUsd.toFixed(2)),
      download_to_paid_pct: Number(downloadToPaidPct.toFixed(1)),
      net_ltv_usd: Number(netLtvUsd.toFixed(2)),
      default_net_ltv_usd: defaultNetLtv,
    },
    outputs: {
      paid_user_cac_usd: paidUserCacUsd,
      breakeven_cpa_download_usd: breakevenCpaDownloadUsd,
      breakeven_cpt_usd: breakevenCptUsd,
      safe_3x_cpt_usd: safe3xCptUsd,
      profit_per_1000_downloads_usd: profitPer1000DownloadsUsd,
      roas_multiple: roasMultiple,
      is_profitable: roasMultiple >= 1.0,
      feasibility,
      feasibility_label: feasibilityLabel,
    },
    live_test_protocol: {
      country: "US",
      placement: "Search Results",
      match_type: "Exact Match (Search Match OFF)",
      keyword_count: "5–8 个精准高意图词",
      daily_budget_usd: testDailyBudgetUsd,
      days: testDays,
      total_budget_usd: testTotalBudgetUsd,
      expected_taps: estTestTaps,
      expected_downloads: estTestInstalls,
      expected_trials: estTestTrials,
      expected_paid_conversions: estTestPaidUsers,
      attribution_stack:
        "AdServices.framework (AAAttribution.attributionToken) → 服务端校验 Apple Attribution API → 绑定 StoreKit 2 试用与首期扣款事件",
    },
  };
}

/**
 * Multi-Country Official ASA Demand (`US / GB / DE / JP`) × Competitor Missing Locale Matrix.
 */
export function analyzeMultiCountryDemandArbitrage(
  task = {},
  competitors = [],
  multiCountrySp = null
) {
  const top5 = (Array.isArray(competitors) ? competitors : []).slice(0, 5);
  const denom = Math.max(1, top5.length);
  const spMap = multiCountrySp || task?.asa_multi_country || {};

  const markets = [
    { country: "US", locale: "EN", label: "美国 (US)", cptDiscount: "1.0x 基准" },
    { country: "GB", locale: "EN", label: "英国 (GB)", cptDiscount: "~0.72x 美区" },
    { country: "DE", locale: "DE", label: "德国 (DE)", cptDiscount: "~0.62x 美区" },
    { country: "JP", locale: "JA", label: "日本 (JP)", cptDiscount: "~0.58x 美区" },
  ];

  return markets.map((m) => {
    const raw = spMap[m.country];
    const officialSp =
      raw && typeof raw === "object"
        ? Number(raw.sp ?? raw.popularity_1_100 ?? 0) || null
        : typeof raw === "number"
          ? raw
          : m.country === "US" && task?.asa_popularity
            ? Number(task.asa_popularity)
            : null;
    const rankInGenre =
      raw && typeof raw === "object" && raw.rank ? Number(raw.rank) : null;

    const missingCount =
      m.locale === "EN"
        ? 0
        : top5.filter(
            (c) =>
              Array.isArray(c?.missing_tier1_locales) &&
              c.missing_tier1_locales.includes(m.locale)
          ).length;
    const gapPct = m.locale === "EN" ? 0 : Math.round((missingCount / denom) * 100);

    const isDoubleConfirmedArbitrage =
      m.locale !== "EN" && officialSp !== null && officialSp >= 25 && gapPct >= 40;

    return {
      ...m,
      official_sp: officialSp,
      rank_in_genre: rankInGenre,
      missing_in_top5: missingCount,
      top5_gap_pct: gapPct,
      is_double_confirmed: isDoubleConfirmedArbitrage,
      verdict: isDoubleConfirmedArbitrage
        ? "🔥 官方高热 + 竞品空白双实锤"
        : officialSp !== null
          ? `🍏 官方 Top500 热词 (SP ${officialSp})`
          : gapPct >= 60
            ? `🌍 Top5 ${gapPct}% 未本地化`
            : "常规覆盖",
    };
  });
}
