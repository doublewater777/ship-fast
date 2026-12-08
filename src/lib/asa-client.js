/**
 * Official Apple Ads Platform API v1 (`https://api.ads.apple.com/v1`) Client (V5)
 *
 * - Zero external dependencies: works in BOTH Node.js 20+ and Cloudflare Workers (`WebCrypto`)
 * - Supports BOTH `-----BEGIN PRIVATE KEY-----` (PKCS#8) and `-----BEGIN EC PRIVATE KEY-----` (SEC1 prime256v1)
 * - V5 Upgrades:
 *   1. Dynamic 15-Month Historical `MONTHLY` Popularity Trend Pulling (`buildHistoricalMonthlyRanges`)
 *   2. Multi-Country Official Search Popularity (`US / GB / DE / JP`)
 *   3. Fixed `KeywordSuggestionV6` (`POST /v1/suggestions/keywords/query`) with owned `adamId` & `pagination.pageSize`
 *   4. Cold/Hot Split Storage: full monthly history stored in `asa_term_history` locally while pre-aggregated
 *      `asa_trend_json` & `asa_multi_country_json` are written onto `keyword_tasks` (~350 rows -> D1 Free Tier safe!)
 */

import { classifyAsaPopularityTrend } from "./market-precision.js";

export const ASA_CONSUMER_GENRES = [
  "PRODUCTIVITY_UTILITIES",
  "BUSINESS",
  "FINANCE",
  "HEALTH_FITNESS",
  "EDUCATION",
  "PHOTO_VIDEO",
  "LIFESTYLE",
  "FOOD_DRINK",
  "SHOPPING",
  "TRAVEL",
  "ENTERTAINMENT",
  "SOCIAL_NETWORKING",
  "SPORTS",
  "NEW_PUBLICATION",
  "GAMES",
];

export const ASA_TIER1_COUNTRIES = ["US", "GB", "DE", "JP"];

const APPLE_ID_HOST = ["appleid", "apple", "com"].join(".");
const APPLE_ADS_V1_HOST = ["api", "ads", "apple", "com"].join(".");
const APPLE_ADS_V5_HOST = ["api", "searchads", "apple", "com"].join(".");

function base64UrlEncodeBytes(bytes) {
  let binary = "";
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < u8.length; i += 1) {
    binary += String.fromCharCode(u8[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlEncodeJson(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  return base64UrlEncodeBytes(bytes);
}

function pemToDerBytes(pem) {
  const clean = String(pem || "")
    .replace(/-----BEGIN [A-Z0-9\s]+-----/g, "")
    .replace(/-----END [A-Z0-9\s]+-----/g, "")
    .replace(/\s+/g, "");
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function encodeAsn1Len(len) {
  if (len < 0x80) return [len];
  if (len <= 0xff) return [0x81, len];
  return [0x82, (len >> 8) & 0xff, len & 0xff];
}

function ensurePkcs8Der(pemText) {
  const der = pemToDerBytes(pemText);
  if (!String(pemText).includes("BEGIN EC PRIVATE KEY")) {
    return der;
  }
  const algId = [
    0x30, 0x13,
    0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01,
    0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07,
  ];
  const octetHeader = [0x04, ...encodeAsn1Len(der.length)];
  const version = [0x02, 0x01, 0x00];
  const bodyLen = version.length + algId.length + octetHeader.length + der.length;
  const seqHeader = [0x30, ...encodeAsn1Len(bodyLen)];
  const pkcs8 = new Uint8Array(seqHeader.length + bodyLen);
  let offset = 0;
  for (const chunk of [seqHeader, version, algId, octetHeader, der]) {
    pkcs8.set(chunk, offset);
    offset += chunk.length;
  }
  return pkcs8;
}

export function isPlaceholderCredential(val) {
  const s = String(val || "").trim();
  if (!s) return true;
  if (/xxxx/i.test(s)) return true;
  if (s.includes("your-") || s.includes("<") || /change-me|placeholder|todo/i.test(s)) {
    return true;
  }
  return false;
}

export function validateAsaCredentials(creds = {}) {
  const missing = [];
  if (isPlaceholderCredential(creds.clientId)) missing.push("ASA_CLIENT_ID");
  if (isPlaceholderCredential(creds.teamId)) missing.push("ASA_TEAM_ID");
  if (isPlaceholderCredential(creds.keyId)) missing.push("ASA_KEY_ID");
  const pem = String(creds.privateKeyPem || "").trim();
  if (!pem || !pem.includes("PRIVATE KEY")) {
    missing.push("ASA_PRIVATE_KEY (或 secrets/asa-private-key.pem)");
  }
  return {
    valid: missing.length === 0,
    missing,
  };
}

export async function createAsaClientSecretJwt({
  clientId,
  teamId,
  keyId,
  privateKeyPem,
  ttlSeconds = 3600,
}) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "ES256", kid: String(keyId).trim() };
  const payload = {
    sub: String(clientId).trim(),
    aud: `https://${APPLE_ID_HOST}`,
    iat: now,
    exp: now + Math.min(86400 * 180, Math.max(300, ttlSeconds)),
    iss: String(teamId).trim(),
  };

  const signingInput = `${base64UrlEncodeJson(header)}.${base64UrlEncodeJson(payload)}`;
  const pkcs8Bytes = ensurePkcs8Der(privateKeyPem);
  const cryptoKey = await crypto.subtle.importKey(
    "pkcs8",
    pkcs8Bytes,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"]
  );

  const sigBuf = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    cryptoKey,
    new TextEncoder().encode(signingInput)
  );

  return `${signingInput}.${base64UrlEncodeBytes(new Uint8Array(sigBuf))}`;
}

export async function fetchAsaAccessToken(creds, fetchImpl = fetch) {
  const check = validateAsaCredentials(creds);
  if (!check.valid) {
    throw new Error(`Apple Ads API 证书未配置完整，缺少：${check.missing.join(", ")}`);
  }

  const clientSecret = await createAsaClientSecretJwt(creds);
  const body = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: String(creds.clientId).trim(),
    client_secret: clientSecret,
    scope: "searchadsorg",
  });

  const resp = await fetchImpl(`https://${APPLE_ID_HOST}/auth/oauth2/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: body.toString(),
  });

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data.access_token) {
    throw new Error(
      `Apple OAuth2 换取 Token 失败 (HTTP ${resp.status}): ${JSON.stringify(data)}`
    );
  }
  return data.access_token;
}

export async function resolveAsaAdAccountId(
  accessToken,
  explicitOrgId = "",
  fetchImpl = fetch
) {
  const cleanExplicit = String(explicitOrgId || "").trim();
  if (cleanExplicit && !isPlaceholderCredential(cleanExplicit)) {
    return cleanExplicit;
  }

  const endpoints = [
    `https://${APPLE_ADS_V1_HOST}/v1/acls`,
    `https://${APPLE_ADS_V5_HOST}/api/v5/acls`,
  ];

  for (const url of endpoints) {
    const resp = await fetchImpl(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
    });
    if (!resp.ok) continue;
    const json = await resp.json().catch(() => ({}));
    const list = Array.isArray(json?.data) ? json.data : [];
    if (list.length > 0) {
      const id = list[0]?.adAccountId ?? list[0]?.orgId ?? list[0]?.id;
      if (id) return String(id);
    }
  }

  throw new Error(
    "无法自动解析 Apple Ads 广告账户 ID (adAccountId / orgId)，请确认证书账号已分配 API Read Only 或 API Account Manager 权限，或在 .env 中填写 ASA_ORG_ID。"
  );
}

/**
 * Dynamically builds `monthsCount` completed UTC calendar month windows `[YYYY-MM-01, next-MM-01)`
 * ordered newest -> oldest (accounting for Apple's ~5-day monthly close lag).
 */
export function buildHistoricalMonthlyRanges(monthsCount = 15, refDate = new Date()) {
  const d = new Date(refDate.getTime() - 6 * 86400 * 1000);
  // Step back 1 month from shifted refDate so the month is guaranteed completed
  let year = d.getUTCFullYear();
  let month0 = d.getUTCMonth() - 1;
  if (month0 < 0) {
    month0 += 12;
    year -= 1;
  }

  const fmtMonth = (y, m0) =>
    `${y}-${String(m0 + 1).padStart(2, "0")}-01`;

  const ranges = [];
  for (let i = 0; i < monthsCount; i += 1) {
    let curY = year;
    let curM = month0 - i;
    while (curM < 0) {
      curM += 12;
      curY -= 1;
    }
    let nextY = curY;
    let nextM = curM + 1;
    if (nextM >= 12) {
      nextM -= 12;
      nextY += 1;
    }
    ranges.push({
      start: fmtMonth(curY, curM),
      end: fmtMonth(nextY, nextM),
      granularity: "MONTHLY",
    });
  }
  return ranges;
}

function parsePopularityRowsFromJson(json) {
  const rows = Array.isArray(json?.result?.rows)
    ? json.result.rows
    : Array.isArray(json?.result?.data)
      ? json.result.data
      : Array.isArray(json?.data)
        ? json.data
        : Array.isArray(json?.results)
          ? json.results
          : [];
  return rows
    .map((r) => ({
      searchTerm: String(r.searchTerm || r.text || "").trim().toLowerCase(),
      popularity1to100: Number(
        r.searchPopularity1to100 ?? r.popularity ?? r.searchPopularity ?? 0
      ),
      popularityInGenre:
        r.searchPopularityInGenre !== undefined && r.searchPopularityInGenre !== null
          ? Number(r.searchPopularityInGenre)
          : null,
      rankInGenre:
        r.rankInGenre !== undefined && r.rankInGenre !== null
          ? Number(r.rankInGenre)
          : null,
      popularity1to5:
        r.searchPopularity1to5 !== undefined && r.searchPopularity1to5 !== null
          ? Number(r.searchPopularity1to5)
          : null,
      raw: r,
    }))
    .filter((x) => x.searchTerm && x.popularity1to100 > 0);
}

/**
 * Query a specific time window (`MONTHLY` or `WEEKLY_SUN_SAT`) or auto-probe latest completed month.
 */
export async function queryGenreSearchPopularity(
  accessToken,
  adAccountId,
  {
    country = "US",
    genre = "PRODUCTIVITY_UTILITIES",
    limit = 500,
    timeWindow = null,
    verbose = false,
  } = {},
  fetchImpl = fetch
) {
  const candidates = timeWindow
    ? [timeWindow]
    : buildHistoricalMonthlyRanges(4);
  let lastError = null;

  for (const windowRange of candidates) {
    const payload = {
      filters: [
        { field: "countryOrRegion", operator: "IN", value: [country.toUpperCase()] },
        { field: "genre", operator: "EQUALS", value: genre },
      ],
      timeRange: {
        start: windowRange.start,
        end: windowRange.end,
        granularity: windowRange.granularity || "MONTHLY",
      },
    };

    const resp = await fetchImpl(
      `https://${APPLE_ADS_V1_HOST}/v1/insights/apps/search-term-popularity/query`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "X-AP-Context": `adAccountId=${adAccountId}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(payload),
      }
    );

    const rawTxt = await resp.text();
    if (verbose && genre === "PRODUCTIVITY_UTILITIES") {
      console.log(
        `   [Probe ${country} ${genre} ${windowRange.start}] HTTP ${resp.status}: ${rawTxt.slice(0, 220)}`
      );
    }
    let json = {};
    try {
      json = JSON.parse(rawTxt);
    } catch {}
    if (!resp.ok) {
      lastError = `HTTP ${resp.status}: ${rawTxt.slice(0, 220)}`;
      if (resp.status === 401 || resp.status === 403) {
        return { period_start: null, rows: [], warning: lastError };
      }
      continue;
    }

    const parsedRows = parsePopularityRowsFromJson(json);
    if (parsedRows.length > 0 || timeWindow) {
      return {
        period_start: windowRange.start,
        granularity: windowRange.granularity || "MONTHLY",
        rows: parsedRows,
      };
    }
  }

  return { period_start: null, rows: [], warning: lastError };
}

/**
 * Fixed Apple Ads Platform API v1 `POST /v1/suggestions/keywords/query` (`KeywordSuggestionV6`).
 *
 * Apple enforces app-ownership validation on `adamId` (`promotedObjectId`) and expects
 * `pagination: { offset: 0, pageSize: 100 }`. If `ownedAdamId` is not supplied, gracefully skips
 * instead of firing guaranteed 400 requests.
 */
export async function queryKeywordSuggestionsPopularity(
  accessToken,
  adAccountId,
  { country = "US", ownedAdamId = "", pageSize = 100 } = {},
  fetchImpl = fetch
) {
  const adamClean = String(ownedAdamId || "").trim();
  if (!/^\d+$/.test(adamClean)) return [];

  const payload = {
    countryOrRegions: [country.toUpperCase()],
    adamId: Number(adamClean),
    pagination: {
      offset: 0,
      pageSize: Math.min(100, Math.max(10, Number(pageSize || 100))),
    },
  };

  const resp = await fetchImpl(
    `https://${APPLE_ADS_V1_HOST}/v1/suggestions/keywords/query`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "X-AP-Context": `adAccountId=${adAccountId}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
    }
  );

  if (!resp.ok) return [];
  const json = await resp.json().catch(() => ({}));
  const list = Array.isArray(json?.result?.rows)
    ? json.result.rows
    : Array.isArray(json?.result?.keywords)
      ? json.result.keywords
      : Array.isArray(json?.result?.suggestions)
        ? json.result.suggestions
        : Array.isArray(json?.data)
          ? json.data
          : Array.isArray(json?.results)
            ? json.results
            : [];

  return list
    .map((item) => ({
      searchTerm: String(item.text || item.searchTerm || item.keyword || "")
        .trim()
        .toLowerCase(),
      popularity1to100: Number(
        item.popularity ?? item.searchPopularity1to100 ?? item.searchPopularity ?? 0
      ),
      raw: item,
    }))
    .filter((x) => x.searchTerm && x.popularity1to100 > 0);
}

/**
 * End-to-end sync of Official Apple Ads Search Popularity into D1 / SQLite,
 * optionally pulling 15-month historical trends (`historyMonths`) and multi-country
 * popularity (`countries = ["US", "GB", "DE", "JP"]`) using the Cold/Hot split architecture!
 */
export async function syncOfficialAsaPopularityToD1(
  env,
  creds,
  {
    country = "US",
    countries = null,
    genres = ASA_CONSUMER_GENRES,
    historyMonths = 1,
    ownedAdamId = "",
    fetchSuggestionsForSeeds = false,
    onHistoryRow = null,
    verbose = false,
    fetchImpl = fetch,
  } = {}
) {
  const primaryCc = String(country || "US").toUpperCase();
  const targetCountries = Array.isArray(countries) && countries.length > 0
    ? [...new Set(countries.map((c) => String(c).toUpperCase()))]
    : [primaryCc];
  if (!targetCountries.includes(primaryCc)) {
    targetCountries.unshift(primaryCc);
  }
  const nowIso = new Date().toISOString();

  const accessToken = await fetchAsaAccessToken(creds, fetchImpl);
  const adAccountId = await resolveAsaAdAccountId(
    accessToken,
    creds.orgId,
    fetchImpl
  );

  // Load all tracked keywords in primary country first so we only aggregate trends for relevant terms + store cold history
  const ktRows = await env.DB.prepare(
    "SELECT keyword FROM keyword_tasks WHERE country = ? ORDER BY opportunity_score DESC"
  )
    .bind(primaryCc)
    .all();
  const allTaskKeywords = (ktRows.results || []).map((r) =>
    String(r.keyword || "").trim().toLowerCase()
  );
  const taskKwSet = new Set(allTaskKeywords);

  const primaryOfficialMap = new Map();
  // keyword -> { US: { sp, rank, genre }, GB: {...}, DE: {...}, JP: {...} }
  const multiCountryByKw = new Map();
  // keyword -> [{ period, sp, rank }]
  const historySeriesByKw = new Map();

  let genresSucceeded = 0;
  let totalOfficialRowsIngested = 0;
  let totalHistoryRowsCaptured = 0;

  // 1. Pull latest month across all requested countries (US, GB, DE, JP)
  for (const cc of targetCountries) {
    for (const genre of genres) {
      const out = await queryGenreSearchPopularity(
        accessToken,
        adAccountId,
        { country: cc, genre, limit: 500, verbose },
        fetchImpl
      );
      if (cc === primaryCc && out.rows.length > 0) {
        genresSucceeded += 1;
      }
      for (const r of out.rows) {
        if (!r.searchTerm || r.popularity1to100 <= 0) continue;
        totalOfficialRowsIngested += 1;

        await env.DB.prepare(
          `INSERT OR REPLACE INTO asa_search_terms
           (country, genre, search_term, popularity_1_100, popularity_in_genre, rank_in_genre, popularity_1_5, period_start, raw_json, captured_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(
            cc,
            genre,
            r.searchTerm,
            r.popularity1to100,
            r.popularityInGenre,
            r.rankInGenre,
            r.popularity1to5,
            out.period_start,
            JSON.stringify(r.raw),
            nowIso
          )
          .run();

        if (typeof onHistoryRow === "function" && out.period_start) {
          onHistoryRow({
            country: cc,
            genre,
            search_term: r.searchTerm,
            granularity: "MONTHLY",
            period_start: out.period_start,
            popularity_1_100: r.popularity1to100,
            popularity_in_genre: r.popularityInGenre,
            rank_in_genre: r.rankInGenre,
            raw_json: JSON.stringify(r.raw),
            captured_at: nowIso,
          });
          totalHistoryRowsCaptured += 1;
        }

        if (cc === primaryCc) {
          const existing = primaryOfficialMap.get(r.searchTerm);
          if (!existing || r.popularity1to100 > existing.pop) {
            primaryOfficialMap.set(r.searchTerm, {
              pop: r.popularity1to100,
              popInGenre: r.popularityInGenre,
              rankInGenre: r.rankInGenre,
              genre,
              period_start: out.period_start,
              source: "apple_ads_v1_insights",
            });
          }
          if (taskKwSet.has(r.searchTerm) && out.period_start) {
            if (!historySeriesByKw.has(r.searchTerm)) {
              historySeriesByKw.set(r.searchTerm, []);
            }
            historySeriesByKw.get(r.searchTerm).push({
              period: out.period_start,
              sp: r.popularity1to100,
              rank: r.rankInGenre,
            });
          }
        }

        if (taskKwSet.has(r.searchTerm)) {
          if (!multiCountryByKw.has(r.searchTerm)) {
            multiCountryByKw.set(r.searchTerm, {});
          }
          const mc = multiCountryByKw.get(r.searchTerm);
          if (!mc[cc] || r.popularity1to100 > mc[cc].sp) {
            mc[cc] = {
              sp: r.popularity1to100,
              rank: r.rankInGenre,
              genre,
            };
          }
        }
      }
    }
  }

  // 2. Pull historical 15-month series on primaryCc when historyMonths > 1 (5-genre concurrent batches)
  if (historyMonths > 1) {
    const monthWindows = buildHistoricalMonthlyRanges(historyMonths);
    const capturedFirstPeriod = [...primaryOfficialMap.values()][0]?.period_start;
    for (const win of monthWindows) {
      if (win.start === capturedFirstPeriod) continue;
      for (let gIdx = 0; gIdx < genres.length; gIdx += 5) {
        const genreBatch = genres.slice(gIdx, gIdx + 5);
        const outs = await Promise.all(
          genreBatch.map((genre) =>
            queryGenreSearchPopularity(
              accessToken,
              adAccountId,
              { country: primaryCc, genre, limit: 500, timeWindow: win, verbose: false },
              fetchImpl
            ).then((res) => ({ genre, res }))
          )
        );
        for (const { genre, res: out } of outs) {
          for (const r of out.rows) {
            if (!r.searchTerm || r.popularity1to100 <= 0) continue;
            if (typeof onHistoryRow === "function" && out.period_start) {
              onHistoryRow({
                country: primaryCc,
                genre,
                search_term: r.searchTerm,
                granularity: "MONTHLY",
                period_start: out.period_start,
                popularity_1_100: r.popularity1to100,
                popularity_in_genre: r.popularityInGenre,
                rank_in_genre: r.rankInGenre,
                raw_json: JSON.stringify(r.raw),
                captured_at: nowIso,
              });
              totalHistoryRowsCaptured += 1;
            }
            if (taskKwSet.has(r.searchTerm) && out.period_start) {
              if (!historySeriesByKw.has(r.searchTerm)) {
                historySeriesByKw.set(r.searchTerm, []);
              }
              historySeriesByKw.get(r.searchTerm).push({
                period: out.period_start,
                sp: r.popularity1to100,
                rank: r.rankInGenre,
              });
            }
          }
        }
      }
    }
  }

  // 3. Optional owned-app KeywordSuggestionV6 (`ownedAdamId`)
  const effectiveAdamId = ownedAdamId || creds.ownedAdamId || "";
  if ((fetchSuggestionsForSeeds || effectiveAdamId) && /^\d+$/.test(String(effectiveAdamId))) {
    const sug = await queryKeywordSuggestionsPopularity(
      accessToken,
      adAccountId,
      { country: primaryCc, ownedAdamId: effectiveAdamId },
      fetchImpl
    );
    for (const s of sug) {
      if (
        !primaryOfficialMap.has(s.searchTerm) ||
        s.popularity1to100 > primaryOfficialMap.get(s.searchTerm).pop
      ) {
        primaryOfficialMap.set(s.searchTerm, {
          pop: s.popularity1to100,
          popInGenre: null,
          rankInGenre: null,
          genre: "SUGGESTIONS",
          source: "apple_ads_v1_suggestions",
        });
      }
    }
  }

  // 4. Write compact pre-aggregated `asa_popularity`, `asa_trend_json`, `asa_multi_country_json` onto `keyword_tasks`
  let hasV5Cols = true;
  try {
    await env.DB.prepare("SELECT asa_trend_json, asa_multi_country_json FROM keyword_tasks LIMIT 1").first();
  } catch {
    hasV5Cols = false;
  }

  let matchedTasks = 0;
  let tasksWithTrends = 0;
  let tasksWithMultiCountry = 0;

  for (const kw of allTaskKeywords) {
    const hit = primaryOfficialMap.get(kw);
    const mcObj = multiCountryByKw.get(kw) || null;
    const rawPts = historySeriesByKw.get(kw) || [];
    const trendObj = rawPts.length > 0 ? classifyAsaPopularityTrend(rawPts) : null;

    if (!hit && !mcObj && !trendObj) continue;
    if (hit) matchedTasks += 1;
    if (trendObj && trendObj.months_count >= 2) tasksWithTrends += 1;
    if (mcObj && Object.keys(mcObj).length >= 2) tasksWithMultiCountry += 1;

    if (hasV5Cols) {
      await env.DB.prepare(
        `UPDATE keyword_tasks
         SET asa_popularity = COALESCE(?, asa_popularity),
             asa_popularity_in_genre = COALESCE(?, asa_popularity_in_genre),
             asa_rank_in_genre = COALESCE(?, asa_rank_in_genre),
             asa_genre = COALESCE(?, asa_genre),
             asa_popularity_source = COALESCE(?, asa_popularity_source),
             asa_trend_json = COALESCE(?, asa_trend_json),
             asa_multi_country_json = COALESCE(?, asa_multi_country_json),
             asa_fetched_at = ?
         WHERE keyword = ? AND country = ?`
      )
        .bind(
          hit ? hit.pop : null,
          hit ? hit.popInGenre : null,
          hit ? hit.rankInGenre : null,
          hit ? hit.genre : null,
          hit ? hit.source : null,
          trendObj ? JSON.stringify(trendObj) : null,
          mcObj ? JSON.stringify(mcObj) : null,
          nowIso,
          kw,
          primaryCc
        )
        .run();
    } else if (hit) {
      await env.DB.prepare(
        `UPDATE keyword_tasks
         SET asa_popularity = ?,
             asa_popularity_in_genre = ?,
             asa_rank_in_genre = ?,
             asa_genre = ?,
             asa_popularity_source = ?,
             asa_fetched_at = ?
         WHERE keyword = ? AND country = ?`
      )
        .bind(
          hit.pop,
          hit.popInGenre,
          hit.rankInGenre,
          hit.genre,
          hit.source,
          nowIso,
          kw,
          primaryCc
        )
        .run();
    }
  }

  const hintRows = await env.DB.prepare(
    "SELECT DISTINCT hint_term FROM keyword_hints WHERE country = ?"
  )
    .bind(primaryCc)
    .all();
  let matchedHints = 0;
  for (const hr of hintRows.results || []) {
    const ht = String(hr.hint_term || "").trim().toLowerCase();
    const hit = primaryOfficialMap.get(ht);
    if (!hit) continue;
    matchedHints += 1;
    await env.DB.prepare(
      "UPDATE keyword_hints SET asa_popularity = ? WHERE LOWER(hint_term) = ? AND country = ?"
    )
      .bind(hit.pop, ht, primaryCc)
      .run();
  }

  return {
    ok: true,
    country: primaryCc,
    countries_synced: targetCountries,
    history_months_requested: historyMonths,
    ad_account_id: adAccountId,
    genres_queried: genres.length,
    genres_with_data: genresSucceeded,
    official_terms_archived: primaryOfficialMap.size,
    raw_genre_rows_stored: totalOfficialRowsIngested,
    cold_history_rows_captured: totalHistoryRowsCaptured,
    matched_keyword_tasks: matchedTasks,
    tasks_with_multi_month_trends: tasksWithTrends,
    tasks_with_multi_country_sp: tasksWithMultiCountry,
    matched_keyword_hints: matchedHints,
    synced_at: nowIso,
  };
}
