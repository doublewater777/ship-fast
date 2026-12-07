/**
 * ShipFast Institutional Growth Attribution & Replicability ("能不能跟") Engine
 *
 * Decomposes HOW each iOS competitor acquired its users across 5 growth engines:
 *   1. `aso_organic`      — 🔍 纯 ASO 搜索刚需驱动 (Highest replicability)
 *   2. `legacy_incumbent` — ⏳ 老品先发存量驱动 (High snipeability when stale/low-rated)
 *   3. `paid_matrix`      — 💰 买量矩阵投流驱动 (Requires ASA/Meta ad budget + hard paywall)
 *   4. `viral_hook`       — 📱 短视频视觉钩子驱动 (Replicable if functional hook; trap if creator IP)
 *   5. `editorial_brand`  — 🍎 编辑推荐/巨头生态驱动 (Non-replicable lottery / brand / hardware lock-in)
 *
 * And synthesizes a Track-Level Traffic-Light Replicability Verdict:
 *   - 🟢 `S` (闭眼必跟): Pure search intent / decaying legacy cash-cow, low crowding, proven IAP
 *   - 🟢 `A` (优选可跟): Clear ASO or functional hook wedge with manageable competition
 *   - 🟡 `B` (带预算跟): Paid UA studio matrix or viral UGC game — viable only with budget/content ops
 *   - 🔴 `D` (避坑禁跟): Hardware lock-in, Big Tech monopoly, creator IP, editorial fluke, or clone stampede
 */

const GIANT_BRAND_PATTERNS = [
  /\bapple\b/i,
  /\bgoogle\b/i,
  /\bmicrosoft\b/i,
  /\badobe\b/i,
  /\bmeta platforms\b/i,
  /\binstagram\b/i,
  /\btiktok\b/i,
  /\bbytedance\b/i,
  /\bamazon\b/i,
  /\bspotify\b/i,
  /\bnetflix\b/i,
  /\bpaypal\b/i,
  /\bchase\b/i,
  /\bintuit\b/i,
  /\bgarmin\b/i,
  /\bfitbit\b/i,
  /\bstrava\b/i,
  /\bpeloton\b/i,
  /\bnike\b/i,
  /\bcanon\b/i,
  /\bepson\b/i,
  /\bbrother industries\b/i,
  /\bhp inc\b/i,
  /\btoyota\b/i,
  /\btesla\b/i,
  /\bford motor\b/i,
  /\bsamsung\b/i,
  /\bsony\b/i,
  /\bnintendo\b/i,
  /\bduolingo\b/i,
  /\bcalm\.com\b/i,
  /\bheadspace\b/i,
  /\bmyfitnesspal\b/i,
  /\bevernote\b/i,
  /\bnotion labs\b/i,
];

const HARDWARE_LOCK_PATTERNS = [
  /\bobd2?\b.*\bscanner\b/i,
  /\bbluetooth\s+(?:adapter|dongle|printer|scale|thermometer|earbuds)\b/i,
  /\bdash\s*cam\b/i,
  /\bdrone\s+controller\b/i,
  /\bsmart\s*(?:ring|watch|band|plug|bulb|camera)\s+companion\b/i,
  /\brequires\s+(?:external\s+)?hardware\b/i,
  /\bonly\s+works\s+with\s+our\s+device\b/i,
];

const VISUAL_HOOK_PATTERNS = [
  /\bscan(?:ner)?\b/i,
  /\bcamera\b/i,
  /\bphoto\b/i,
  /\bai\s+(?:identify|detector|identifier|analyzer|filter|avatar|enhancer|coach)\b/i,
  /\bidentify\b/i,
  /\bidentifier\b/i,
  /\bwidget(?:s)?\b/i,
  /\block\s*screen\b/i,
  /\bdynamic\s*island\b/i,
  /\baesthetic\b/i,
  /\btest\s*strip\b/i,
  /\bplant\s*id\b/i,
  /\bcoin\s*id\b/i,
  /\b rock\s*id\b/i,
  /\bcalorie\s*(?:ai|snap|photo)\b/i,
];

const CREATOR_IP_PATTERNS = [
  /\bby\s+@[a-z0-9_]+/i,
  /\bofficial\s+app\s+of\b/i,
  /\bwith\s+[A-Z][a-z]+\s+[A-Z][a-z]+\b.*\bworkout\b/,
  /\bcelebrity\b/i,
];

export const ENGINE_META = {
  aso_organic: {
    key: "aso_organic",
    label: "🔍 ASO 搜索刚需",
    shortLabel: "ASO搜索刚需",
    color: "#10b981", // emerald
    badgeVariant: "emerald",
  },
  legacy_incumbent: {
    key: "legacy_incumbent",
    label: "⏳ 老品先发存量",
    shortLabel: "老品先发存量",
    color: "#f59e0b", // amber
    badgeVariant: "amber",
  },
  paid_matrix: {
    key: "paid_matrix",
    label: "💰 买量矩阵投流",
    shortLabel: "买量矩阵投流",
    color: "#3b82f6", // blue
    badgeVariant: "blue",
  },
  viral_hook: {
    key: "viral_hook",
    label: "📱 短视频视觉钩子",
    shortLabel: "短视频钩子",
    color: "#8b5cf6", // violet
    badgeVariant: "violet",
  },
  editorial_brand: {
    key: "editorial_brand",
    label: "🍎 编辑推荐/大牌",
    shortLabel: "编辑/品牌红利",
    color: "#f43f5e", // rose
    badgeVariant: "rose",
  },
};

function tokenizeKeyword(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !["for", "and", "the", "app", "pro", "free", "with"].includes(w));
}

export function extractReviewChannelSignals(reviews = []) {
  const counts = {
    total_checked: 0,
    tiktok: 0,
    reddit: 0,
    instagram: 0,
    youtube: 0,
    ads: 0,
    quotes: [],
  };
  for (const r of reviews || []) {
    const txt = `${r?.title || ""} ${r?.body || ""}`;
    if (!txt.trim()) continue;
    counts.total_checked += 1;
    const low = txt.toLowerCase();
    let matchedChannel = null;
    if (low.includes("tiktok") || low.includes("tik tok")) {
      counts.tiktok += 1;
      matchedChannel = "TikTok";
    }
    if (low.includes("reddit")) {
      counts.reddit += 1;
      matchedChannel = matchedChannel || "Reddit";
    }
    if (low.includes("instagram") || low.includes("ig reel") || low.includes("reels")) {
      counts.instagram += 1;
      matchedChannel = matchedChannel || "Instagram/Reels";
    }
    if (low.includes("youtube") || low.includes("youtuber")) {
      counts.youtube += 1;
      matchedChannel = matchedChannel || "YouTube";
    }
    if (
      low.includes("saw an ad") ||
      low.includes("from an ad") ||
      low.includes("instagram ad") ||
      low.includes("facebook ad") ||
      low.includes("tiktok ad")
    ) {
      counts.ads += 1;
      matchedChannel = matchedChannel || "付费信息流广告";
    }
    if (matchedChannel && counts.quotes.length < 3) {
      counts.quotes.push({
        channel: matchedChannel,
        excerpt: String(r?.body || r?.title || "").slice(0, 120),
        rating: r?.rating || null,
      });
    }
  }
  counts.social_total =
    counts.tiktok + counts.reddit + counts.instagram + counts.youtube;
  return counts;
}

/**
 * Competitor-level Growth Attribution ("这款竞品是怎么火起来的？")
 */
export function analyzeCompetitorGrowth(
  comp,
  keyword = "",
  searchHints = [],
  precomputedRevSignals = null
) {
  const name = String(comp?.name || "");
  const subtitle = String(comp?.subtitle || "");
  const seller = String(comp?.seller_name || comp?.artist_name || "");
  const desc = String(comp?.description || "");
  const fullText = `${name} ${subtitle} ${desc.slice(0, 600)}`;
  const kwLower = String(keyword || "").trim().toLowerCase();
  const kwTokens = tokenizeKeyword(kwLower);

  const ageDays = Number(comp?.age_days ?? 730);
  const ageMonths = Math.max(1, ageDays / 30.4);
  const ratingCount = Number(comp?.rating_count || 0);
  const rating = comp?.rating !== null && comp?.rating !== undefined ? Number(comp.rating) : 4.5;
  const staleDays = Number(comp?.days_since_update ?? 60);
  const studioCount = Math.max(
    1,
    Number(
      comp?.artist_app_count_in_db ||
        comp?.studio_app_count ||
        (Array.isArray(comp?.developer_portfolio)
          ? comp.developer_portfolio.length + 1
          : 1)
    )
  );
  const ratingsPerMonth = ratingCount / ageMonths;
  const iapTiers = Array.isArray(comp?.iap_tiers) ? comp.iap_tiers : [];
  const hasIap = Boolean(comp?.has_iap_badge || iapTiers.length > 0);
  const iapText = iapTiers.map((t) => `${t?.title || ""} ${t?.price || ""}`).join(" ").toLowerCase();
  const hasWeeklySub =
    iapText.includes("week") ||
    iapText.includes("wk") ||
    Number(comp?.revenue_estimate?.effective_monthly_price_usd || 0) >= 7.5;

  // Keyword ASO alignment
  const nameSubLower = `${name} ${subtitle}`.toLowerCase();
  const exactKwInTitle = kwLower.length >= 3 && nameSubLower.includes(kwLower);
  const matchedTokens = kwTokens.filter((tk) => nameSubLower.includes(tk));
  const tokenMatchRatio =
    kwTokens.length > 0 ? matchedTokens.length / kwTokens.length : 0.5;

  // Hint coverage in title/subtitle
  const hintHits = (searchHints || []).filter((h) => {
    const ht = String(h?.hint_term || h || "").toLowerCase();
    return ht && ht.length >= 4 && nameSubLower.includes(ht);
  }).length;

  // Review channel mentions (either from full reviews array or pre-aggregated D1 counts)
  const revSignals =
    precomputedRevSignals ||
    extractReviewChannelSignals([
      ...(comp?.all_reviews || []),
      ...(comp?.pain_quotes || []),
    ]);
  const socialHits = Number(revSignals?.social_total || 0);
  const adHits = Number(revSignals?.ads || 0);

  // Trap & Structural detections
  const isGiantBrand = GIANT_BRAND_PATTERNS.some(
    (re) => re.test(seller) || re.test(name)
  );
  const isHardwareLocked = HARDWARE_LOCK_PATTERNS.some((re) =>
    re.test(fullText)
  );
  const hasVisualHook = VISUAL_HOOK_PATTERNS.some(
    (re) => re.test(name) || re.test(subtitle) || re.test(kwLower)
  );
  const isCreatorIp = CREATOR_IP_PATTERNS.some(
    (re) => re.test(name) || re.test(subtitle) || re.test(desc.slice(0, 300))
  );
  const hasEditorial =
    (Array.isArray(comp?.editorial_items) && comp.editorial_items.length > 0) ||
    /app of the day|apple design award|editors'?\s*choice/i.test(desc);

  // Raw engine scores (before normalization to 100%)
  let rawAso = 18;
  let rawLegacy = 8;
  let rawPaid = 10;
  let rawViral = 8;
  let rawEditorial = 5;

  const evidence = [];
  const traps = [];

  // 1. ASO Organic Engine
  if (exactKwInTitle) {
    rawAso += 38;
    evidence.push(`标题/副标题完整嵌入核心词「${kwLower}」，直吃精准搜索自然量`);
  } else if (tokenMatchRatio >= 0.65) {
    rawAso += 26;
    evidence.push(`标题/副标题覆盖 ${Math.round(tokenMatchRatio * 100)}% 搜索词根，ASO 承接力强`);
  } else if (tokenMatchRatio >= 0.34) {
    rawAso += 12;
  }
  if (hintHits > 0) {
    rawAso += Math.min(14, hintHits * 5);
  }
  if (studioCount <= 2 && !isGiantBrand && ageDays < 1800) {
    rawAso += 16;
    evidence.push("独立小团队单品（无大厂光环），验证纯词根自然流量可起盘");
  }

  // 2. Legacy Incumbent Engine
  if (ageDays >= 2190) {
    rawLegacy += 42;
    evidence.push(
      `上架 ${(ageDays / 365).toFixed(1)} 年的远古先发包，靠历史累积权重占据前排`
    );
  } else if (ageDays >= 1200) {
    rawLegacy += 24;
  }
  if (staleDays >= 180 && ageDays >= 1000) {
    rawLegacy += 20;
    evidence.push(`已断更 ${staleDays} 天吃存量老本，新陈代谢停滞`);
  }
  if (ageDays >= 1460 && rating < 4.35) {
    rawLegacy += 12;
  }

  // 3. Paid UA / Studio Matrix Engine
  if (studioCount >= 8) {
    rawPaid += 44;
    evidence.push(`多包矩阵厂牌（名下 ${studioCount} 款应用）交叉导流 + 商业化买量`);
  } else if (studioCount >= 4) {
    rawPaid += 28;
    evidence.push(`矩阵工作室出品（名下 ${studioCount} 款应用），具备成熟投流与商业化模板`);
  } else if (studioCount >= 2 && hasIap) {
    rawPaid += 12;
  }
  if (hasWeeklySub) {
    rawPaid += 22;
    evidence.push("采用高周付/高客单硬付费墙，典型付费买量（ASA/Meta）回本模型");
  } else if (hasIap && Number(comp?.best_chart_rank || 999) <= 150) {
    rawPaid += 16;
  }
  if (adHits > 0) {
    rawPaid += Math.min(28, adHits * 14);
    evidence.push(`用户评论实锤提及刷到付费广告下载（${adHits} 条线索）`);
  }

  // 4. Viral / Short-Video Hook Engine
  if (socialHits > 0) {
    rawViral += Math.min(45, socialHits * 16);
    const platforms = [];
    if (revSignals.tiktok > 0) platforms.push(`TikTok(${revSignals.tiktok})`);
    if (revSignals.reddit > 0) platforms.push(`Reddit(${revSignals.reddit})`);
    if (revSignals.instagram > 0) platforms.push(`IG/Reels(${revSignals.instagram})`);
    if (revSignals.youtube > 0) platforms.push(`YouTube(${revSignals.youtube})`);
    evidence.push(`评论区抓到社媒种草实锤：${platforms.join(" · ")}`);
  }
  if (hasVisualHook) {
    rawViral += 22;
    if (socialHits === 0) {
      evidence.push("具备拍照识别/桌面组件等 3 秒短视频视觉展示钩子");
    }
  }
  if (comp?.is_rising_star || (ageDays <= 270 && ratingsPerMonth >= 60)) {
    rawViral += 24;
    rawPaid += 10;
    evidence.push(
      `上架仅 ${ageDays} 天月均新增约 ${Math.round(ratingsPerMonth)} 评，呈脉冲式起量`
    );
  }
  if (isCreatorIp) {
    rawViral += 30;
    traps.push("网红/个人 IP 粉丝税驱动");
  }

  // 5. Editorial / Mega-Brand / Hardware Lock Engine
  if (isGiantBrand) {
    rawEditorial += 60;
    rawAso = Math.max(8, rawAso - 15);
    traps.push("大厂/国民品牌心智垄断");
    evidence.push(`由头部品牌「${seller || name}」出品，自带站外品牌搜索心智`);
  }
  if (isHardwareLocked) {
    rawEditorial += 50;
    traps.push("专属硬件设备强绑定");
    evidence.push("产品重度绑定实体硬件外设，纯软件团队难以平替");
  }
  if (hasEditorial) {
    rawEditorial += 36;
    traps.push("苹果编辑推荐偶发红利");
    evidence.push("曾获 App Store 编辑推荐/奖项曝光，偶发流量不可直接复制");
  }
  if (ratingCount >= 60000 && !exactKwInTitle) {
    rawEditorial += 32;
  }

  const rawMap = {
    aso_organic: rawAso,
    legacy_incumbent: rawLegacy,
    paid_matrix: rawPaid,
    viral_hook: rawViral,
    editorial_brand: rawEditorial,
  };
  const totalRaw = Math.max(
    1,
    Object.values(rawMap).reduce((s, v) => s + v, 0)
  );

  const channelMix = Object.entries(rawMap)
    .map(([key, val]) => ({
      ...ENGINE_META[key],
      pct: Math.round((val / totalRaw) * 100),
    }))
    .sort((a, b) => b.pct - a.pct);

  // Fix rounding drift on top item so percentages sum to 100
  const pctSum = channelMix.reduce((s, x) => s + x.pct, 0);
  if (channelMix.length > 0 && pctSum !== 100) {
    channelMix[0].pct += 100 - pctSum;
  }

  const primary = channelMix[0];

  // Single-competitor snipeability assessment
  const canSnipe =
    !isGiantBrand &&
    !isHardwareLocked &&
    (rating < 4.4 ||
      staleDays >= 150 ||
      (comp?.missing_tier1_locales?.length || 0) >= 2 ||
      primary.key === "aso_organic" ||
      primary.key === "legacy_incumbent");

  let snipeReason = "可正面对标切入";
  if (isHardwareLocked) {
    snipeReason = "⚠️ 硬件配套应用，纯软件勿碰";
  } else if (isGiantBrand) {
    snipeReason = "⚠️ 巨头品牌护城河，避开正面词";
  } else if (rating < 4.25 || staleDays >= 180) {
    snipeReason = "🎯 老品断更/低分漏水，极易截胡";
  } else if (primary.key === "aso_organic") {
    snipeReason = "✅ 靠词根自然量活着，可做高颜值平替分流";
  } else if (primary.key === "paid_matrix") {
    snipeReason = "💰 矩阵厂投流盘，需配付费墙与 ASA 预算对打";
  } else if (primary.key === "viral_hook") {
    snipeReason = isCreatorIp
      ? "🚫 个人 IP 绑定，难以复制"
      : "📱 拆解同款短视频视觉钩子即可跟进";
  }

  return {
    primary_engine: primary,
    channel_mix: channelMix,
    traps,
    evidence: evidence.slice(0, 3),
    social_mentions: {
      total: socialHits,
      tiktok: Number(revSignals?.tiktok || 0),
      reddit: Number(revSignals?.reddit || 0),
      instagram: Number(revSignals?.instagram || 0),
      youtube: Number(revSignals?.youtube || 0),
      ads: adHits,
      quotes: revSignals?.quotes || [],
    },
    studio_app_count: studioCount,
    can_snipe: canSnipe,
    snipe_reason: snipeReason,
  };
}

/**
 * Track-level Replicability Verdict ("这条赛道我们到底能不能跟？怎么跟？")
 */
export function analyzeTrackReplicability(
  task,
  competitors = [],
  reviewSignalsByApp = null
) {
  const top5 = (competitors || []).slice(0, 5);
  const kw = String(task?.keyword || "");
  const searchHints = task?.search_hints || [];

  const compAttributions = top5.map((c) => {
    const aid = String(c?.app_id || "");
    const preSig =
      reviewSignalsByApp && aid ? reviewSignalsByApp.get(aid) || null : null;
    return c?.growth_attribution || analyzeCompetitorGrowth(c, kw, searchHints, preSig);
  });

  // Aggregate Top-5 channel mix weighted slightly toward higher-ranked apps
  const agg = {
    aso_organic: 0,
    legacy_incumbent: 0,
    paid_matrix: 0,
    viral_hook: 0,
    editorial_brand: 0,
  };
  let weightSum = 0;
  compAttributions.forEach((attr, idx) => {
    const w = Math.max(0.5, 1.25 - idx * 0.15);
    weightSum += w;
    for (const ch of attr.channel_mix || []) {
      agg[ch.key] = (agg[ch.key] || 0) + ch.pct * w;
    }
  });

  const channelMix = Object.entries(agg)
    .map(([key, val]) => ({
      ...ENGINE_META[key],
      pct: weightSum > 0 ? Math.round(val / weightSum) : 20,
    }))
    .sort((a, b) => b.pct - a.pct);

  const sumPct = channelMix.reduce((s, x) => s + x.pct, 0);
  if (channelMix.length > 0 && sumPct !== 100) {
    channelMix[0].pct += 100 - sumPct;
  }

  const mixByKey = Object.fromEntries(channelMix.map((c) => [c.key, c.pct]));
  const dominantEngine = channelMix[0] || ENGINE_META.aso_organic;

  // Trap & Positive Signal tallies
  const giantCount = compAttributions.filter((a) =>
    a.traps.includes("大厂/国民品牌心智垄断")
  ).length;
  const hardwareCount = compAttributions.filter((a) =>
    a.traps.includes("专属硬件设备强绑定")
  ).length;
  const creatorIpCount = compAttributions.filter((a) =>
    a.traps.includes("网红/个人 IP 粉丝税驱动")
  ).length;
  const snipeableCount = compAttributions.filter((a) => a.can_snipe).length;
  const cloneCount = Number(task?.clone_stampede_count || 0);
  const isCrowded = Boolean(task?.is_vibe_coding_crowded) || cloneCount >= 5;
  const painTargets = Number(task?.pain_target_count || 0);
  const missingLocaleAvg = Number(task?.top5_missing_locale_avg || 0);
  const totalRevMid = Number(task?.market_estimate?.total_monthly_revenue_mid || 0);
  const monetizedCount = top5.filter(
    (c) => c?.has_iap_badge || (c?.iap_tiers?.length || 0) > 0 || Number(c?.download_price || 0) > 0
  ).length;

  const totalSocialMentions = compAttributions.reduce(
    (s, a) => s + (a.social_mentions?.total || 0),
    0
  );
  const totalAdMentions = compAttributions.reduce(
    (s, a) => s + (a.social_mentions?.ads || 0),
    0
  );

  // Compute 6 Independent Auditable Research Dimensions (0 - 100 each)
  const clamp = (v) => Math.max(0, Math.min(100, Math.round(v)));
  const asaSp = Number(task?.asa_popularity || 0);
  const top5L5Count = top5.filter(
    (c) =>
      c?.revenue_estimate?.price_source === "iap_tiers" ||
      c?.revenue_estimate?.price_source === "paid_upfront" ||
      (Array.isArray(c?.iap_tiers) && c.iap_tiers.length > 0)
  ).length;
  const subVerifiedCount = top5.filter(
    (c) => Boolean(c?.revenue_estimate?.has_subscription)
  ).length;
  const subMrrMid = Number(
    task?.market_estimate?.subscription_mrr_mid ?? 0
  );

  // 1. Market Size (0-100): strictly differentiates $200/mo micro-niches from $30k+/mo real markets
  const revLogScore = totalRevMid > 0 ? Math.min(82, Math.log10(Math.max(10, totalRevMid)) * 18.5 - 12) : 8;
  const asaBonus = asaSp >= 65 ? 18 : asaSp >= 55 ? 12 : asaSp >= 40 ? 6 : 0;
  const marketSizeScore = clamp(revLogScore + asaBonus);

  // 2. Entry Feasibility (0-100): barriers, clones, giants, hardware/IP traps
  let entryFeas = 78;
  entryFeas -= cloneCount >= 6 ? 45 : cloneCount >= 5 ? 32 : cloneCount >= 3 ? 14 : 0;
  entryFeas -= giantCount >= 3 ? 42 : giantCount === 2 ? 22 : giantCount === 1 ? 8 : 0;
  entryFeas -= hardwareCount >= 2 ? 45 : hardwareCount === 1 ? 15 : 0;
  entryFeas -= creatorIpCount >= 2 ? 35 : 0;
  entryFeas += Math.min(14, painTargets * 4.5);
  entryFeas += snipeableCount >= 3 ? 8 : snipeableCount === 0 ? -15 : 0;
  const entryFeasibilityScore = clamp(entryFeas);

  // 3. Acquisition Fit (0-100): organic ASO + legacy snipeability + localization arbitrage
  const acqFit =
    (mixByKey.aso_organic || 0) * 0.95 +
    (mixByKey.legacy_incumbent || 0) * 0.8 +
    (mixByKey.viral_hook || 0) * 0.35 +
    (mixByKey.paid_matrix || 0) * 0.25 -
    (mixByKey.editorial_brand || 0) * 0.5 +
    Math.min(16, missingLocaleAvg * 3.5);
  const acquisitionFitScore = clamp(acqFit);

  // 4. Monetization (0-100): proven paying demand & recurring subscription validation
  let monScore = 15 + monetizedCount * 14 + subVerifiedCount * 8;
  if (subMrrMid >= 10000) monScore += 18;
  else if (subMrrMid >= 2500) monScore += 10;
  else if (totalRevMid < 1200) monScore -= 18;
  const monetizationScore = clamp(monScore);

  // 5. Profitability (0-100): on-device zero marginal cost + sustainable unit economics
  const isOnDevice = String(task?.cost_profile || "on_device") === "on_device";
  const profitabilityScore = clamp(
    (isOnDevice ? 78 : 54) + (subVerifiedCount >= 2 ? 12 : 0) - (mixByKey.paid_matrix >= 45 ? 16 : 0)
  );

  // 6. Evidence Confidence (0-100): how solid the underlying official evidence is
  const evidenceConfidenceScore = clamp(
    20 +
      (asaSp > 0 ? 25 : 0) +
      Math.round((top5L5Count / Math.max(1, top5.length)) * 35) +
      (Number(task?.pain_target_count || 0) > 0 ? 10 : 0) +
      (Number(task?.max_monthly_reviews || 0) >= 3 ? 10 : 0)
  );

  const researchScorecard = {
    market_size: marketSizeScore,
    entry_feasibility: entryFeasibilityScore,
    acquisition_fit: acquisitionFitScore,
    monetization: monetizationScore,
    profitability: profitabilityScore,
    evidence_confidence: evidenceConfidenceScore,
  };

  // Composite Research Priority Score (0 - 100): weighted across market size + feasibility + fit + monetization
  let repScore =
    marketSizeScore * 0.26 +
    entryFeasibilityScore * 0.28 +
    acquisitionFitScore * 0.20 +
    monetizationScore * 0.16 +
    profitabilityScore * 0.10;

  const trapWarnings = [];
  let hardTrap = false;

  if (hardwareCount >= 2) {
    repScore -= 30;
    hardTrap = true;
    trapWarnings.push("前排多款产品强绑定蓝牙/实体硬件，纯软件跟进转化极低");
  }
  if (giantCount >= 3) {
    repScore -= 28;
    hardTrap = true;
    trapWarnings.push("Top-5 被大厂/国民级免费品牌锁死，缺乏独立团队生存缝隙");
  }
  if (creatorIpCount >= 2) {
    repScore -= 22;
    hardTrap = true;
    trapWarnings.push("依赖网红个人 IP 粉丝变现，流量无法通过词根复制");
  }
  if (isCrowded) {
    repScore -= 22;
    hardTrap = cloneCount >= 6;
    trapWarnings.push(`近半年已有 ${cloneCount} 款同类新包扎堆涌入，存在内卷踩踏风险`);
  } else if (cloneCount >= 3) {
    repScore -= 8;
    trapWarnings.push(`近期已有 ${cloneCount} 款新包试水，需靠差异化痛点切入避免同质化`);
  }
  if (monetizedCount === 0 && totalRevMid < 1200) {
    repScore -= 16;
    trapWarnings.push("前排竞品普遍未验证内购订阅付费，用户付费意愿存疑");
  }
  if (marketSizeScore < 42 && !hardTrap) {
    trapWarnings.push("赛道 Top-5 估算月收入盘子偏小，仅适合作为极简长尾练手，不建议按高优先大盘立项");
  }

  repScore = Math.max(8, Math.min(98, Math.round(repScore)));

  // Research Priority Grade (represents research priority, NEVER guaranteed success!)
  let grade = "B";
  let verdictLabel = "🟡 B级 · P2 需预算/小盘验证";
  let trafficLight = "yellow";
  let badgeVariant = "amber";

  if (hardTrap || repScore < 45) {
    grade = "D";
    verdictLabel = "🔴 D级 · 暂缓/高风险";
    trafficLight = "red";
    badgeVariant = "rose";
  } else if (
    repScore >= 75 &&
    marketSizeScore >= 48 &&
    entryFeasibilityScore >= 65 &&
    cloneCount <= 2 &&
    monetizedCount >= 1
  ) {
    grade = "S";
    verdictLabel = "🟢 S级 · P0 优先调研";
    trafficLight = "green";
    badgeVariant = "emerald";
  } else if (repScore >= 60 && entryFeasibilityScore >= 52) {
    grade = "A";
    verdictLabel = "🟢 A级 · P1 推荐调研";
    trafficLight = "green";
    badgeVariant = "emerald";
  }

  // Synthesize concrete "How They Blew Up" + "How We Should Follow"
  let howTheyGrewSummary = "";
  let followPlaybook = "";

  if (grade === "D") {
    howTheyGrewSummary =
      trapWarnings[0] ||
      `赛道主要由「${dominantEngine.shortLabel}」主导，自然搜索词红利极薄。`;
    followPlaybook =
      "建议直接放弃正面开发；若仍想切入该人群，请退回左侧切换同品类深度长尾词（Depth ≥ 1）。";
  } else if (
    (mixByKey.aso_organic || 0) + (mixByKey.legacy_incumbent || 0) >=
    52
  ) {
    howTheyGrewSummary = `Top-5 高达 ${(mixByKey.aso_organic || 0) + (mixByKey.legacy_incumbent || 0)}% 权重来自「精准搜索词自然意图 + 老品历史排位存量」，不依赖网红 IP 或天价买量。`;
    followPlaybook =
      missingLocaleAvg >= 2
        ? "走「ASO 精准长尾词标题卡位 + 5 国小语种零竞争首发 + 差评痛点首屏截图反击」，小预算 ASA 精准词冷启动即可稳定截流。"
        : "走「现代极简交互平替 + 首屏直击老品差评痛点 + ASA 精准词与老品品牌词双线截胡」，快速吃下自然搜索换机用户。";
  } else if (dominantEngine.key === "paid_matrix" || (mixByKey.paid_matrix || 0) >= 32) {
    howTheyGrewSummary = `前排主要由「多包矩阵工作室 + 高客单订阅付费墙」通过付费买量（ASA / Meta Ads）放大起盘，商业变现天花板已被验证。`;
    followPlaybook =
      "不可指望纯零成本自然量躺赢；正确姿势是「复用 3 天免费试用年付硬付费墙 + 抓竞品未覆盖的德/日/法/西低价流量套利 + ASA 精准词控 CPA 投放」。";
  } else if (dominantEngine.key === "viral_hook" || totalSocialMentions > 0) {
    howTheyGrewSummary = `竞品具备强「短视频视觉奇观 / 社媒种草钩子」（评论区检出 ${totalSocialMentions} 条社媒提及），靠 TikTok / Reels / Reddit 脉冲带动搜索词外溢。`;
    followPlaybook =
      "产品内必须保留 3 秒可见的「拍照扫描/动态结果卡/桌面小组件」视觉钩子，配合 TikTok/Reels 同款痛点演示短视频矩阵 + ASO 词根承接。";
  } else {
    howTheyGrewSummary = `赛道由「${dominantEngine.shortLabel}（${dominantEngine.pct}%）」与「${channelMix[1]?.shortLabel || "自然搜索"}（${channelMix[1]?.pct || 0}%）」混合驱动。`;
    followPlaybook =
      "聚焦 Top-5 差评最集中的单一高频场景做轻量化单点突破，先用 ASO 长尾词验证次留与试用转化率，再决定是否追加买量。";
  }

  return {
    grade,
    score: repScore,
    verdict_label: verdictLabel,
    priority_disclaimer: "评分代表研究优先级，不代表开发成功概率；立项前请逐项核验 6 维分项与证据确信度。",
    research_scorecard: researchScorecard,
    traffic_light: trafficLight,
    badge_variant: badgeVariant,
    can_follow: grade === "S" || grade === "A" || grade === "B",
    is_prime_follow: grade === "S" || grade === "A",
    dominant_engine: dominantEngine,
    channel_mix: channelMix,
    snipeable_competitors: snipeableCount,
    monetized_competitors: monetizedCount,
    social_mention_count: totalSocialMentions,
    ad_mention_count: totalAdMentions,
    trap_warnings: trapWarnings,
    how_they_grew_summary: howTheyGrewSummary,
    follow_playbook: followPlaybook,
  };
}
