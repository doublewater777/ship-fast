/**
 * ShipFast V5 Orthogonal Ground-Truth Signal Connectors
 *
 * Bridges 6 independent real-world data sources to eliminate single-model blind spots:
 *  1. Google Play Official Install Brackets (`10K+ / 50K+ / 100K+ / 500K+ / 1M+`) — Zero API Key!
 *  2. Public Reddit Intent & Pain Thread Probe (JSON + Atom RSS fallback) — Zero OAuth Key!
 *  3. 哥飞 SEO 工具箱 Open API (`WEBCAFE_TOKEN`, `seo.web.cafe/api/v1/*`) — Replaces DataForSEO + Similarweb + Ahrefs!
 *     - `lookup_keywords` / `keyword_volume` -> Google Monthly Search Volume & CPC (1.5 credits / 50 kws!)
 *     - `lookup_domains` / `domain_traffic` / `domain_dr` -> Competitor Website Traffic & Ahrefs DR (detects Web-to-App SEO giants!)
 *  4. DataForSEO Fallback (`DATAFORSEO_LOGIN` + `DATAFORSEO_PASSWORD`) if user prefers DataForSEO
 *  5. Meta Ad Library Graph API (`META_AD_LIBRARY_ACCESS_TOKEN`) + 1-click Meta/TikTok Ad links
 *  6. Long-Tail Exact Apple Search Popularity (5–100) via Appfigures (`APPFIGURES_PAT`),
 *     AppTweak (`APPTWEAK_API_KEY`), or Astro CSV export (`parseAstroKeywordsCsv`)
 */

import { isPlaceholderCredential } from "./asa-client.js";

const GPLAY_HOST = ["play", "google", "com"].join(".");
const META_GRAPH_HOST = ["graph", "facebook", "com"].join(".");
const META_WEB_HOST = ["www", "facebook", "com"].join(".");
const TIKTOK_CC_HOST = ["ads", "tiktok", "com"].join(".");
const REDDIT_HOST = ["www", "reddit", "com"].join(".");
const OLD_REDDIT_HOST = ["old", "reddit", "com"].join(".");
const WEBCAFE_HOST = ["seo", "web", "cafe"].join(".");
const DATAFORSEO_HOST = ["api", "dataforseo", "com"].join(".");
const APPFIGURES_HOST = ["api", "appfigures", "com"].join(".");
const APPTWEAK_HOST = ["public-api", "apptweak", "com"].join(".");

const BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

function timeoutSignal(ms = 8500) {
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
    return AbortSignal.timeout(ms);
  }
  return undefined;
}

function cleanBrandCore(name = "") {
  return String(name || "")
    .split(/[-:–—|·(（]/)[0]
    .replace(/\b(for iphone|for ipad|app|free|pro|plus)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractRegistrableDomain(rawUrl = "") {
  const s = String(rawUrl || "").trim();
  if (!s) return null;
  try {
    const u = new URL(s.startsWith("http") ? s : `https://${s}`);
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    if (
      !host ||
      !host.includes(".") ||
      /(apple\.com|linktr\.ee|github\.io|notion\.site|sites\.google\.com|facebook\.com|instagram\.com|twitter\.com|x\.com)/.test(
        host
      )
    ) {
      return null;
    }
    return host;
  } catch {
    return null;
  }
}

function tokenOverlapScore(aStr, bStr) {
  const tokA = String(aStr || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  const tokB = new Set(
    String(bStr || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim()
      .split(/\s+/)
      .filter((t) => t.length >= 2)
  );
  if (tokA.length === 0 || tokB.size === 0) return 0;
  const hits = tokA.filter((t) => tokB.has(t)).length;
  return hits / tokA.length;
}

export function parseInstallBracketToMinNumber(bracketText) {
  const raw = String(bracketText || "").trim().toUpperCase().replace(/,/g, "");
  const m = raw.match(/^(\d+(?:\.\d+)?)\s*([KMB])?\+?$/);
  if (!m) return null;
  const base = Number(m[1]);
  if (!Number.isFinite(base)) return null;
  const unit = m[2] || "";
  const mult =
    unit === "B" ? 1_000_000_000 : unit === "M" ? 1_000_000 : unit === "K" ? 1_000 : 1;
  return Math.round(base * mult);
}

export function buildCompetitorAdVerifyLinks(appName, sellerName = "", country = "US") {
  const core = cleanBrandCore(appName) || String(sellerName || "").trim();
  const cc = String(country || "US").toUpperCase();
  const qEnc = encodeURIComponent(core);
  return {
    query_term: core,
    meta_ad_library_url: `https://${META_WEB_HOST}/ads/library/?active_status=active&ad_type=all&country=${cc}&q=${qEnc}&search_type=keyword_unordered`,
    tiktok_creative_center_url: `https://${TIKTOK_CC_HOST}/business/creativecenter/inspiration/topads/pc/en?keyword=${qEnc}&region=${cc}`,
    google_play_search_url: `https://${GPLAY_HOST}/store/search?q=${qEnc}&c=apps&hl=en&gl=${cc}`,
  };
}

/**
 * Zero-Key Google Play Official Install Bracket Cross-Verifier.
 */
export async function probeGooglePlayCounterpart(app, fetchImpl = fetch) {
  const coreTitle = cleanBrandCore(app?.name || "");
  const devClean = String(app?.seller_name || "")
    .replace(/\b(llc|inc|ltd|corp|co|gmbh|s\.r\.o\.?|pty|limited)\b\.?/gi, "")
    .replace(/[,.\s]+/g, " ")
    .trim();
  if (!coreTitle) return { matched: false, reason: "missing_app_name" };

  const searchQuery = devClean ? `${coreTitle} ${devClean}` : coreTitle;
  const searchUrl = `https://${GPLAY_HOST}/store/search?q=${encodeURIComponent(searchQuery)}&c=apps&hl=en&gl=US`;

  try {
    const sResp = await fetchImpl(searchUrl, {
      headers: {
        "User-Agent": BROWSER_UA,
        "Accept-Language": "en-US,en;q=0.9",
      },
      signal: timeoutSignal(8500),
    });
    if (!sResp.ok) {
      return { matched: false, reason: `search_http_${sResp.status}` };
    }
    const sHtml = await sResp.text();
    const pkgMatches = [
      ...sHtml.matchAll(/\/store\/apps\/details\?id=([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)+)/g),
    ].map((m) => m[1]);
    const uniquePkgs = [...new Set(pkgMatches)].slice(0, 4);
    if (uniquePkgs.length === 0) {
      return { matched: false, reason: "no_play_candidates" };
    }

    for (const pkgId of uniquePkgs.slice(0, 2)) {
      const detailUrl = `https://${GPLAY_HOST}/store/apps/details?id=${encodeURIComponent(pkgId)}&hl=en&gl=US`;
      const dResp = await fetchImpl(detailUrl, {
        headers: {
          "User-Agent": BROWSER_UA,
          "Accept-Language": "en-US,en;q=0.9",
        },
        signal: timeoutSignal(8500),
      });
      if (!dResp.ok) continue;
      const dHtml = await dResp.text();

      let ldJson = null;
      const ldMatch = dHtml.match(
        /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/i
      );
      if (ldMatch && ldMatch[1]) {
        try {
          ldJson = JSON.parse(ldMatch[1].trim());
        } catch {}
      }

      const gpTitle = String(ldJson?.name || "").trim();
      const gpAuthor = String(ldJson?.author?.name || "").trim();
      const titleSim = tokenOverlapScore(coreTitle, gpTitle);
      const devSim = devClean ? tokenOverlapScore(devClean, `${gpAuthor} ${pkgId}`) : 0;
      const bundleTokens = String(app?.bundle_id || "")
        .toLowerCase()
        .split(".")
        .filter((x) => x.length >= 3 && !["com", "app", "ios", "net", "org"].includes(x));
      const pkgLower = pkgId.toLowerCase();
      const bundleHit = bundleTokens.some((tok) => pkgLower.includes(tok));

      const isGenuineMatch =
        (titleSim >= 0.6 && (devSim >= 0.45 || bundleHit)) ||
        (titleSim >= 0.95 && coreTitle.split(/\s+/).length >= 2);
      if (!isGenuineMatch) continue;

      let installsText = null;
      const divBracket = dHtml.match(
        />(\d+(?:\.\d+)?[KMB]\+|\d{1,3}(?:,\d{3})*\+)<\/div><div[^>]*>Downloads/i
      );
      if (divBracket) {
        installsText = divBracket[1];
      } else {
        const altBracket = dHtml.match(
          /"(\d+(?:\.\d+)?[KMB]\+|\d{1,3}(?:,\d{3})*\+)"\s*,\s*\d+\s*,\s*\[null,\s*"Downloads"/i
        );
        if (altBracket) installsText = altBracket[1];
      }
      if (!installsText) {
        const genericDl = dHtml.match(/>(\d+(?:\.\d+)?[KMB]\+)<\/div>/);
        if (genericDl) installsText = genericDl[1];
      }

      const minInstalls = parseInstallBracketToMinNumber(installsText);
      const gpRating = ldJson?.aggregateRating?.ratingValue
        ? Number(Number(ldJson.aggregateRating.ratingValue).toFixed(2))
        : null;
      const gpRatingCount = ldJson?.aggregateRating?.ratingCount
        ? Number(ldJson.aggregateRating.ratingCount)
        : null;

      const iosRatings = Number(app?.rating_count || 0);
      const iosAgeMonths = Math.max(1, Number(app?.age_days || 365) / 30);
      const iosEstMonthlyDl = Number(
        app?.revenue_estimate?.monthly_downloads_mid ||
          app?.live_estimate?.monthly_downloads_mid ||
          0
      );
      const iosImpliedLifetimeFromModel = Math.round(iosEstMonthlyDl * iosAgeMonths);

      let crossVerdict = "已匹配安卓同名官方包";
      if (minInstalls && gpRatingCount && gpRatingCount > 20 && iosRatings > 0) {
        const ratingRatio = Number((iosRatings / gpRatingCount).toFixed(2));
        const impliedIosLifetime = Math.round(
          minInstalls * Math.max(0.2, Math.min(5.0, ratingRatio))
        );
        const impliedIosMonthly = Math.round(impliedIosLifetime / iosAgeMonths);
        crossVerdict = `安卓官方累计 ${installsText}（iOS/安卓评分比 ${ratingRatio}x → 交叉印证 iOS 月均量级约 ${impliedIosMonthly.toLocaleString()}/月）`;
      } else if (installsText) {
        crossVerdict = `安卓官方累计安装量级 ${installsText}`;
      }

      return {
        matched: true,
        gplay_id: pkgId,
        gplay_title: gpTitle || coreTitle,
        gplay_developer: gpAuthor || null,
        gplay_installs_text: installsText,
        gplay_min_installs: minInstalls,
        gplay_rating: gpRating,
        gplay_ratings_count: gpRatingCount,
        gplay_url: detailUrl,
        ios_modeled_lifetime_downloads: iosImpliedLifetimeFromModel,
        cross_verdict: crossVerdict,
        checked_at: new Date().toISOString(),
      };
    }

    return { matched: false, reason: "no_verified_counterpart_on_play" };
  } catch (err) {
    return { matched: false, reason: String(err?.message || err) };
  }
}

function buildSeoEndpointCandidates(customBaseUrl, endpointName) {
  const cleanCustom = String(customBaseUrl || "").trim().replace(/\/+$/, "");
  if (!cleanCustom) {
    return [`https://${WEBCAFE_HOST}/api/v1/${endpointName}`];
  }
  if (/\/api\/v\d+$/i.test(cleanCustom)) {
    return [`${cleanCustom}/${endpointName}`];
  }
  return [
    `${cleanCustom}/api/v1/${endpointName}`,
    `${cleanCustom}/${endpointName}`,
  ];
}

function buildSeoHeaders(token) {
  const tok = String(token || "").trim();
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (tok && !isPlaceholderCredential(tok)) {
    headers.Authorization = `Bearer ${tok}`;
  }
  return headers;
}

async function postSeoJsonWithFallback(urls, headers, payload, fetchImpl) {
  let lastJson = {};
  for (const u of urls) {
    try {
      const resp = await fetchImpl(u, {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
        signal: timeoutSignal(12000),
      });
      if (resp.status === 404 && urls.length > 1 && u !== urls[urls.length - 1]) {
        continue;
      }
      lastJson = await resp.json().catch(() => ({}));
      if (resp.ok) return lastJson;
    } catch {
      // Try next candidate URL
    }
  }
  return lastJson;
}

/**
 * Zero-Token Custom Cloudflare Worker SEO Proxy OR 哥飞 SEO 工具箱 Open API Connector!
 * - If `baseUrl` (`SEO_CF_WORKER_URL` / `WEBCAFE_API_BASE_URL`) is provided, calls the user's
 *   custom Cloudflare Worker directly over HTTP WITHOUT requiring any token!
 * - Otherwise falls back to `seo.web.cafe/api/v1/*` when `WEBCAFE_TOKEN` (`wc_mcp_...`) is set.
 */
export async function fetchWebCafeKeywordsBatch(
  keywords = [],
  webcafeToken = "",
  { gl = "us", fetchLiveMissing = false, baseUrl = "" } = {},
  fetchImpl = fetch
) {
  const tok = String(webcafeToken || "").trim();
  const customBase = String(baseUrl || "").trim();
  const hasCustomBase = Boolean(customBase && !isPlaceholderCredential(customBase));
  const hasToken = Boolean(tok && !isPlaceholderCredential(tok));
  if (!hasCustomBase && !hasToken) {
    return { configured: false, credits_charged: 0, items: [] };
  }

  const cleanKws = [
    ...new Set(
      keywords
        .map((k) => String(k || "").trim().toLowerCase())
        .filter((k) => k.length >= 2)
    ),
  ];
  if (cleanKws.length === 0) {
    return { configured: true, credits_charged: 0, items: [] };
  }

  const headers = buildSeoHeaders(tok);
  const sourceTag = hasCustomBase ? "cf_worker_seo_http" : "webcafe_lookup_keywords";
  let creditsCharged = 0;
  const outMap = new Map();

  // 1. Batch keyword lookup (`lookup_keywords`)
  const lookupUrls = buildSeoEndpointCandidates(hasCustomBase ? customBase : "", "lookup_keywords");
  for (let i = 0; i < cleanKws.length; i += 50) {
    const batch = cleanKws.slice(i, i + 50);
    const json = await postSeoJsonWithFallback(
      lookupUrls,
      headers,
      { keywords: batch, gl },
      fetchImpl
    );
    if (json?.credits?.charged) {
      creditsCharged += Number(json.credits.charged) || 0;
    }
    const rawRoot = json?.data ?? json?.items ?? json?.results ?? json;
    const rows = Array.isArray(rawRoot?.items)
      ? rawRoot.items
      : Array.isArray(rawRoot?.keywords)
        ? rawRoot.keywords
        : Array.isArray(rawRoot)
          ? rawRoot
          : typeof rawRoot === "object" && rawRoot
            ? Object.entries(rawRoot)
                .filter(([k]) => !["ok", "credits", "auth", "request_id"].includes(k))
                .map(([k, v]) =>
                  typeof v === "object" && v ? { keyword: k, ...v } : null
                )
                .filter(Boolean)
            : [];

    for (const r of rows) {
      const kw = String(r.keyword || r.word || r.query || "").trim().toLowerCase();
      if (!kw) continue;
      const vol =
        r.search_volume ?? r.volume ?? r.monthly_searches ?? r.avg_monthly_searches ?? null;
      const cpc = r.cpc ?? r.cpc_usd ?? r.high_top_of_page_bid ?? null;
      const kd = r.kd ?? r.difficulty ?? r.keyword_difficulty ?? null;
      if (vol !== null && vol !== undefined) {
        outMap.set(kw, {
          keyword: kw,
          google_monthly_searches: Number(vol || 0),
          google_cpc_usd: cpc !== null && cpc !== undefined ? Number(cpc) : null,
          google_kd: kd !== null && kd !== undefined ? Number(kd) : null,
          google_competition: r.competition || r.competition_level || null,
          source: sourceTag,
        });
      }
    }
  }

  // 2. Optional real-time `keyword_volume` for high-priority misses
  if (fetchLiveMissing) {
    const volUrls = buildSeoEndpointCandidates(hasCustomBase ? customBase : "", "keyword_volume");
    const misses = cleanKws.filter((k) => !outMap.has(k)).slice(0, 15);
    for (const kw of misses) {
      const json = await postSeoJsonWithFallback(
        volUrls,
        headers,
        { keyword: kw, keywords: [kw], gl },
        fetchImpl
      );
      if (json?.credits?.charged) {
        creditsCharged += Number(json.credits.charged) || 0;
      }
      const rawData = json?.data ?? json?.result ?? json;
      const d = Array.isArray(rawData) ? rawData[0] : rawData;
      const vol = d?.search_volume ?? d?.volume ?? null;
      if (vol !== null && vol !== undefined) {
        outMap.set(kw, {
          keyword: kw,
          google_monthly_searches: Number(vol || 0),
          google_cpc_usd: d?.cpc !== undefined ? Number(d.cpc) : null,
          google_kd: d?.kd ?? d?.difficulty ?? null,
          google_competition: d?.competition || null,
          source: hasCustomBase ? "cf_worker_keyword_volume" : "webcafe_keyword_volume",
        });
      }
    }
  }

  return {
    configured: true,
    mode: hasCustomBase ? "custom_cf_worker_zero_token" : "webcafe_bearer",
    credits_charged: Number(creditsCharged.toFixed(2)),
    items: Array.from(outMap.values()),
  };
}

/**
 * Competitor Website Traffic & Ahrefs DR Probe (`lookup_domains`).
 * Supports zero-token custom Cloudflare Worker (`baseUrl`) or `WEBCAFE_TOKEN`.
 */
export async function fetchWebCafeDomainsBatch(
  domains = [],
  webcafeToken = "",
  optsOrFetch = {},
  maybeFetch = fetch
) {
  const isFn = typeof optsOrFetch === "function";
  const opts = isFn ? {} : optsOrFetch || {};
  const fetchImpl = isFn ? optsOrFetch : maybeFetch;

  const tok = String(webcafeToken || "").trim();
  const customBase = String(opts.baseUrl || "").trim();
  const hasCustomBase = Boolean(customBase && !isPlaceholderCredential(customBase));
  const hasToken = Boolean(tok && !isPlaceholderCredential(tok));
  if (!hasCustomBase && !hasToken) {
    return { configured: false, credits_charged: 0, by_domain: new Map() };
  }
  const cleanDomains = [
    ...new Set(domains.map(extractRegistrableDomain).filter(Boolean)),
  ];
  if (cleanDomains.length === 0) {
    return { configured: true, credits_charged: 0, by_domain: new Map() };
  }

  const headers = buildSeoHeaders(tok);
  const domainUrls = buildSeoEndpointCandidates(hasCustomBase ? customBase : "", "lookup_domains");
  let creditsCharged = 0;
  const byDomain = new Map();

  for (let i = 0; i < cleanDomains.length; i += 50) {
    const batch = cleanDomains.slice(i, i + 50);
    const json = await postSeoJsonWithFallback(
      domainUrls,
      headers,
      { domains: batch },
      fetchImpl
    );
    if (json?.credits?.charged) {
      creditsCharged += Number(json.credits.charged) || 0;
    }
    const rawRoot = json?.data ?? json?.items ?? json?.results ?? json;
    const rows = Array.isArray(rawRoot?.items)
      ? rawRoot.items
      : Array.isArray(rawRoot?.domains)
        ? rawRoot.domains
        : Array.isArray(rawRoot)
          ? rawRoot
          : typeof rawRoot === "object" && rawRoot
            ? Object.entries(rawRoot)
                .filter(([d]) => !["ok", "credits", "auth", "request_id"].includes(d))
                .map(([d, v]) =>
                  typeof v === "object" && v ? { domain: d, ...v } : null
                )
                .filter(Boolean)
            : [];

    for (const r of rows) {
      const dom = String(r.domain || r.host || r.site || "")
        .toLowerCase()
        .replace(/^www\./, "");
      if (!dom) continue;
      const visits =
        r.monthly_visits ?? r.visits ?? r.traffic ?? r.estimated_visits ?? null;
      const dr = r.dr ?? r.domain_rating ?? null;
      byDomain.set(dom, {
        domain: dom,
        monthly_visits: visits !== null && visits !== undefined ? Number(visits) : null,
        ahrefs_dr: dr !== null && dr !== undefined ? Number(dr) : null,
        organic_search_share: r.search_share ?? r.organic_share ?? null,
        source: hasCustomBase ? "cf_worker_lookup_domains" : "webcafe_lookup_domains",
      });
    }
  }

  return {
    configured: true,
    mode: hasCustomBase ? "custom_cf_worker_zero_token" : "webcafe_bearer",
    credits_charged: Number(creditsCharged.toFixed(2)),
    by_domain: byDomain,
  };
}

/**
 * Meta Ad Library Official Graph API Probe (`META_AD_LIBRARY_ACCESS_TOKEN`).
 */
export async function probeMetaAdLibraryOfficial(
  searchTerm,
  accessToken,
  country = "US",
  fetchImpl = fetch
) {
  const term = cleanBrandCore(searchTerm);
  const verify = buildCompetitorAdVerifyLinks(term, "", country);
  if (!term) return { configured: false, ...verify };
  if (isPlaceholderCredential(accessToken)) {
    return {
      configured: false,
      note: "未配置 META_AD_LIBRARY_ACCESS_TOKEN，可使用直链一键核查在投素材",
      ...verify,
    };
  }

  const cc = String(country || "US").toUpperCase();
  const qs = new URLSearchParams({
    access_token: String(accessToken).trim(),
    search_terms: term,
    ad_reached_countries: JSON.stringify([cc]),
    ad_active_status: "ACTIVE",
    fields: "id,page_name,ad_delivery_start_time,publisher_platforms",
    limit: "50",
  });

  try {
    const resp = await fetchImpl(
      `https://${META_GRAPH_HOST}/v21.0/ads_archive?${qs.toString()}`,
      { signal: timeoutSignal(8500) }
    );
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return {
        configured: true,
        error: json?.error?.message || `HTTP ${resp.status}`,
        ...verify,
      };
    }
    const rows = Array.isArray(json?.data) ? json.data : [];
    let oldestDays = 0;
    const pages = new Map();
    for (const r of rows) {
      if (r.page_name) {
        pages.set(r.page_name, (pages.get(r.page_name) || 0) + 1);
      }
      if (r.ad_delivery_start_time) {
        const d = Math.max(
          0,
          Math.floor((Date.now() - Date.parse(r.ad_delivery_start_time)) / 86400000) || 0
        );
        if (d > oldestDays) oldestDays = d;
      }
    }
    const topPage =
      [...pages.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;

    let paidVerdict = "🟢 0 在投广告（纯自然 ASO 增长）";
    if (rows.length >= 40 && oldestDays >= 60) {
      paidVerdict = `⚠️ 重度买量盘（${rows.length}+ 在投素材，最长存活 ${oldestDays} 天，纯 ASO 慎跟）`;
    } else if (rows.length >= 3 && oldestDays >= 45) {
      paidVerdict = `🔥 已验证买量盈利（${rows.length} 条在投，最长连续跑 ${oldestDays} 天 → LTV > CAC 成立）`;
    } else if (rows.length > 0) {
      paidVerdict = `🧪 早期买量测试中（${rows.length} 条在投，最长 ${oldestDays} 天）`;
    }

    return {
      configured: true,
      active_ads_count: rows.length,
      oldest_active_days: oldestDays,
      top_page_name: topPage,
      paid_ua_verdict: paidVerdict,
      ...verify,
    };
  } catch (err) {
    return {
      configured: true,
      error: String(err?.message || err),
      ...verify,
    };
  }
}

/**
 * Public Reddit Intent & Pain Thread Probe (JSON + Atom `.rss` fallback, Zero OAuth Key needed!).
 */
export async function probeRedditPublicIntent(
  keyword,
  userAgent = "ShipFastOpportunityRadar/2.1",
  fetchImpl = fetch
) {
  const kw = String(keyword || "").trim();
  if (!kw) return null;
  const cleanUa =
    !userAgent || /your_reddit_username/i.test(userAgent)
      ? BROWSER_UA
      : userAgent;
  const q = encodeURIComponent(`"${kw}" (app OR ios OR iphone)`);

  // Attempt 1: Reddit JSON search
  for (const host of [OLD_REDDIT_HOST, REDDIT_HOST]) {
    try {
      const resp = await fetchImpl(
        `https://${host}/search.json?q=${q}&sort=relevance&t=year&limit=10&raw_json=1`,
        {
          headers: {
            "User-Agent": cleanUa,
            Accept: "application/json",
          },
          signal: timeoutSignal(7500),
        }
      );
      if (resp.ok) {
        const json = await resp.json().catch(() => ({}));
        const children = Array.isArray(json?.data?.children)
          ? json.data.children
          : [];
        const posts = children
          .map((c) => c?.data)
          .filter(Boolean)
          .map((d) => ({
            title: String(d.title || "").trim(),
            subreddit: d.subreddit_name_prefixed || `r/${d.subreddit}`,
            score: Number(d.score || 0),
            num_comments: Number(d.num_comments || 0),
            url: d.permalink ? `https://${REDDIT_HOST}${d.permalink}` : null,
          }));
        const top = [...posts].sort(
          (a, b) => b.num_comments + b.score - (a.num_comments + a.score)
        )[0];
        return {
          threads_found_12m: posts.length,
          total_comments_sample: posts.reduce((s, p) => s + p.num_comments, 0),
          top_thread: top || null,
          checked_at: new Date().toISOString(),
        };
      }
    } catch {}
  }

  // Attempt 2: Reddit Atom RSS feed fallback (`search.rss` often bypasses JSON 403 blocks)
  try {
    const rssResp = await fetchImpl(
      `https://${REDDIT_HOST}/search.rss?q=${q}&sort=relevance&t=year&limit=10`,
      {
        headers: {
          "User-Agent": BROWSER_UA,
          Accept: "application/atom+xml,application/xml,text/xml",
        },
        signal: timeoutSignal(7500),
      }
    );
    if (rssResp.ok) {
      const xml = await rssResp.text();
      const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/gi)].map(
        (m) => m[1]
      );
      const posts = entries.map((ent) => {
        const tMatch = ent.match(/<title>([\s\S]*?)<\/title>/i);
        const lMatch = ent.match(/<link[^>]*href="([^"]+)"/i);
        const cMatch = ent.match(/\/r\/([a-zA-Z0-9_]+)\//);
        return {
          title: tMatch
            ? tMatch[1]
                .replace(/&amp;/g, "&")
                .replace(/&quot;/g, '"')
                .replace(/&#39;/g, "'")
                .trim()
            : "",
          subreddit: cMatch ? `r/${cMatch[1]}` : "r/iosapps",
          score: 0,
          num_comments: 0,
          url: lMatch ? lMatch[1] : null,
        };
      });
      return {
        threads_found_12m: posts.length,
        total_comments_sample: 0,
        top_thread: posts[0] || null,
        checked_at: new Date().toISOString(),
      };
    }
  } catch {}

  return null;
}

/**
 * DataForSEO Google Ads Keyword Search Volume & CPC Connector (`DATAFORSEO_LOGIN` + `DATAFORSEO_PASSWORD`).
 */
export async function fetchDataForSeoGoogleVolumes(
  keywords = [],
  { login = "", password = "", locationCode = 2840, languageCode = "en" } = {},
  fetchImpl = fetch
) {
  if (isPlaceholderCredential(login) || isPlaceholderCredential(password)) {
    return { configured: false, items: [] };
  }
  const cleanKws = [
    ...new Set(
      keywords
        .map((k) => String(k || "").trim().toLowerCase())
        .filter((k) => k.length >= 2)
    ),
  ].slice(0, 700);
  if (cleanKws.length === 0) return { configured: true, items: [] };

  const basic = btoa(`${String(login).trim()}:${String(password).trim()}`);
  const resp = await fetchImpl(
    `https://${DATAFORSEO_HOST}/v3/keywords_data/google_ads/search_volume/live`,
    {
      method: "POST",
      headers: {
        Authorization: `Basic ${basic}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        {
          location_code: locationCode,
          language_code: languageCode,
          keywords: cleanKws,
        },
      ]),
      signal: timeoutSignal(15000),
    }
  );

  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(
      `DataForSEO HTTP ${resp.status}: ${JSON.stringify(json).slice(0, 220)}`
    );
  }
  const results = json?.tasks?.[0]?.result || [];
  return {
    configured: true,
    items: results.map((r) => ({
      keyword: String(r.keyword || "").trim().toLowerCase(),
      google_monthly_searches: Number(r.search_volume || 0),
      google_cpc_usd: r.cpc !== null && r.cpc !== undefined ? Number(r.cpc) : null,
      google_competition: r.competition || null,
      google_competition_index: r.competition_index ?? null,
      monthly_searches: Array.isArray(r.monthly_searches)
        ? r.monthly_searches.slice(0, 12)
        : [],
    })),
  };
}

/**
 * Long-Tail Exact Apple Search Popularity (`5–100`) Connector via Appfigures (`APPFIGURES_PAT`)
 * or AppTweak (`APPTWEAK_API_KEY`) for keywords outside Apple's Genre Top 500.
 */
export async function fetchLongTailOfficialSpExternal(
  keywords = [],
  { appfiguresPat = "", apptweakApiKey = "", country = "US" } = {},
  fetchImpl = fetch
) {
  const cc = String(country || "US").toLowerCase();
  const cleanKws = [
    ...new Set(
      keywords
        .map((k) => String(k || "").trim().toLowerCase())
        .filter(Boolean)
    ),
  ];
  if (cleanKws.length === 0) return { configured: false, source: null, items: [] };

  if (!isPlaceholderCredential(apptweakApiKey)) {
    const out = [];
    for (let i = 0; i < cleanKws.length; i += 10) {
      const batch = cleanKws.slice(i, i + 10);
      const url = `https://${APPTWEAK_HOST}/ios/keywords/metrics.json?country=${cc}&keywords=${encodeURIComponent(batch.join(","))}`;
      const resp = await fetchImpl(url, {
        headers: { "X-Apptweak-Key": String(apptweakApiKey).trim() },
        signal: timeoutSignal(10000),
      });
      if (!resp.ok) continue;
      const json = await resp.json().catch(() => ({}));
      const content = json?.result || json?.content || [];
      for (const item of Array.isArray(content) ? content : []) {
        const kw = String(item.keyword || "").trim().toLowerCase();
        const sp = Number(
          item.search_popularity ?? item.popularity ?? item.volume ?? 0
        );
        if (kw && sp > 0) {
          out.push({
            keyword: kw,
            popularity_1_100: sp,
            difficulty_3p: item.difficulty ?? null,
            source: "apptweak_asa_sp",
          });
        }
      }
    }
    return { configured: true, source: "apptweak_asa_sp", items: out };
  }

  if (!isPlaceholderCredential(appfiguresPat)) {
    const out = [];
    for (const kw of cleanKws) {
      const url = `https://${APPFIGURES_HOST}/v2/aso/keywords/${cc}/${encodeURIComponent(kw)}`;
      const resp = await fetchImpl(url, {
        headers: {
          Authorization: `Bearer ${String(appfiguresPat).trim()}`,
          Accept: "application/json",
        },
        signal: timeoutSignal(10000),
      });
      if (!resp.ok) continue;
      const item = await resp.json().catch(() => ({}));
      const sp = Number(item?.popularity ?? item?.search_popularity ?? 0);
      if (sp > 0) {
        out.push({
          keyword: kw,
          popularity_1_100: sp,
          difficulty_3p: item?.competitiveness ?? null,
          source: "appfigures_asa_sp",
        });
      }
    }
    return { configured: true, source: "appfigures_asa_sp", items: out };
  }

  return { configured: false, source: null, items: [] };
}

export function parseAstroKeywordsCsv(csvText = "") {
  const lines = String(csvText || "")
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const splitCsvLine = (line) => {
    const cols = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === "," && !inQuotes) {
        cols.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    cols.push(cur.trim());
    return cols;
  };

  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const kwIdx = headers.findIndex((h) =>
    /keyword|search\s*term|关键词|词/.test(h)
  );
  const popIdx = headers.findIndex((h) =>
    /popularity|search_popularity|sp|热度/.test(h)
  );
  if (kwIdx === -1 || popIdx === -1) return [];

  const out = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = splitCsvLine(lines[i]);
    const kw = String(cols[kwIdx] || "").trim().toLowerCase();
    const sp = Number(cols[popIdx] || 0);
    if (kw && Number.isFinite(sp) && sp >= 5 && sp <= 100) {
      out.push({
        keyword: kw,
        popularity_1_100: Math.round(sp),
        source: "astro_asa_csv",
      });
    }
  }
  return out;
}
