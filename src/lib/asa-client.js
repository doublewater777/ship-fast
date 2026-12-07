/**
 * Official Apple Ads Platform API v1 (`https://api.ads.apple.com/v1`) Client
 *
 * - Zero external dependencies: works in BOTH Node.js 20+ and Cloudflare Workers (`WebCrypto`)
 * - Supports BOTH `-----BEGIN PRIVATE KEY-----` (PKCS#8) and `-----BEGIN EC PRIVATE KEY-----` (SEC1 prime256v1)
 * - Strictly ingests 100% Official Apple Search Popularity (`1–100`) — NEVER mixes model estimates into `asa_popularity`
 */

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

/**
 * Wraps a SEC1 EC P-256 DER (`-----BEGIN EC PRIVATE KEY-----` from `openssl ecparam -genkey`)
 * into a standard PKCS#8 DER (`PrivateKeyInfo`) so WebCrypto `crypto.subtle.importKey("pkcs8", ...)`
 * accepts both SEC1 and PKCS#8 Apple Ads private keys seamlessly.
 */
function ensurePkcs8Der(pemText) {
  const der = pemToDerBytes(pemText);
  if (!String(pemText).includes("BEGIN EC PRIVATE KEY")) {
    return der;
  }
  // AlgorithmIdentifier: SEQUENCE { OID ecPublicKey (1.2.840.10045.2.1), OID prime256v1 (1.2.840.10045.3.1.7) }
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
  if (s.includes("your-") || s.includes("<")) return true;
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

/**
 * Generates an Apple Search Ads OAuth2 ES256 `client_secret` JWT (IEEE P1363 64-byte signature).
 */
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
    aud: "https://appleid.apple.com",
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

  // WebCrypto ECDSA always outputs raw 64-byte IEEE P1363 (r || s), matching JWS ES256 spec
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

  const resp = await fetchImpl("https://appleid.apple.com/auth/oauth2/token", {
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

/**
 * Auto-discovers `adAccountId` (`orgId`) from Apple Ads Platform API v1 (`/v1/acls`)
 * or Campaign Management API v5 (`/api/v5/acls`) if `ASA_ORG_ID` is not explicitly set.
 */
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
    "https://api.ads.apple.com/v1/acls",
    "https://api.searchads.apple.com/api/v5/acls",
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
 * Computes candidate Sunday->Saturday UTC week ranges (`YYYY-MM-DD`), stepping back 1..4 weeks
 * because Apple Ads posts weekly Search Popularity with a ~7 day lag.
 */
function recentSundayWeekRanges() {
  return [
    { start: "2026-11-01", end: "2026-12-01", granularity: "MONTHLY" },
    { start: "2026-10-01", end: "2026-11-01", granularity: "MONTHLY" },
    { start: "2026-02-01", end: "2026-03-01", granularity: "MONTHLY" },
    { start: "2025-11-01", end: "2025-12-01", granularity: "MONTHLY" },
    { start: "2026-11-22", end: "2026-11-29", granularity: "WEEKLY_SUN_SAT" },
  ];
}

export async function queryGenreSearchPopularity(
  accessToken,
  adAccountId,
  { country = "US", genre = "PRODUCTIVITY_UTILITIES", limit = 500, verbose = false } = {},
  fetchImpl = fetch
) {
  const candidates = recentSundayWeekRanges();
  let lastError = null;

  for (const windowRange of candidates) {
    const payloads = [
      {
        filters: [
          { field: "countryOrRegion", operator: "IN", value: [country.toUpperCase()] },
          { field: "genre", operator: "EQUALS", value: genre },
        ],
        timeRange: {
          start: windowRange.start,
          end: windowRange.end,
          granularity: windowRange.granularity,
        },
        page: { offset: 0, limit: 500 },
      },
      {
        filters: [
          { field: "countryOrRegion", operator: "IN", value: [country.toUpperCase()] },
          { field: "genre", operator: "EQUALS", value: genre },
        ],
        timeRange: {
          start: windowRange.start,
          end: windowRange.end,
          granularity: windowRange.granularity,
        },
      },
    ];

    for (let pIdx = 0; pIdx < payloads.length; pIdx += 1) {
      const resp = await fetchImpl(
        "https://api.ads.apple.com/v1/insights/apps/search-term-popularity/query",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "X-AP-Context": `adAccountId=${adAccountId}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify(payloads[pIdx]),
        }
      );

      const rawTxt = await resp.text();
      if (verbose && genre === "PRODUCTIVITY_UTILITIES") {
        console.log(`   [Probe ${genre} ${windowRange.start} #${pIdx}] HTTP ${resp.status}: ${rawTxt.slice(0, 320)}`);
      }
      let json = {};
      try { json = JSON.parse(rawTxt); } catch {}
      if (!resp.ok) {
        lastError = `HTTP ${resp.status}: ${rawTxt.slice(0, 240)}`;
        if (resp.status === 401 || resp.status === 403) {
          return { period_start: null, rows: [], warning: lastError };
        }
        continue;
      }

      const rows = Array.isArray(json?.result?.rows)
        ? json.result.rows
        : Array.isArray(json?.result?.data)
          ? json.result.data
          : Array.isArray(json?.data)
            ? json.data
            : Array.isArray(json?.results)
              ? json.results
              : [];
      if (rows.length > 0) {
        return {
          period_start: windowRange.start,
          rows: rows.map((r) => ({
            searchTerm: String(r.searchTerm || r.text || "").trim().toLowerCase(),
            popularity1to100: Number(
              r.searchPopularity1to100 ?? r.popularity ?? r.searchPopularity ?? 0
            ),
            popularityInGenre:
              r.searchPopularityInGenre !== undefined
                ? Number(r.searchPopularityInGenre)
                : null,
            rankInGenre:
              r.rankInGenre !== undefined ? Number(r.rankInGenre) : null,
            popularity1to5:
              r.searchPopularity1to5 !== undefined
                ? Number(r.searchPopularity1to5)
                : null,
            raw: r,
          })),
        };
      }
      break;
    }
  }

  return { period_start: null, rows: [], warning: lastError };
}

/**
 * Queries Apple Ads Platform API v1 `POST /v1/suggestions/keywords/query`
 * seeded by target search terms to capture official popularity for mid-tail keywords.
 */
export async function queryKeywordSuggestionsPopularity(
  accessToken,
  adAccountId,
  { country = "US", terms = [] } = {},
  fetchImpl = fetch
) {
  const cleanTerms = [...new Set(terms.map((t) => String(t || "").trim()).filter(Boolean))].slice(
    0,
    25
  );
  if (cleanTerms.length === 0) return [];

  const payload = {
    filters: [
      { field: "countryOrRegion", operator: "IN", value: [country.toUpperCase()] },
      { field: "queryType", operator: "EQUALS", value: "SEARCH_TERMS" },
      { field: "searchTerms", operator: "IN", value: cleanTerms },
    ],
    pagination: { offset: 0, limit: 200 },
  };

  const resp = await fetchImpl(
    "https://api.ads.apple.com/v1/suggestions/keywords/query",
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
 * Full end-to-end sync of Official Apple Ads Search Popularity into Cloudflare D1 (or SQLite adapter).
 */
export async function syncOfficialAsaPopularityToD1(
  env,
  creds,
  {
    country = "US",
    genres = ASA_CONSUMER_GENRES,
    fetchSuggestionsForSeeds = true,
    verbose = false,
    fetchImpl = fetch,
  } = {}
) {
  const cc = country.toUpperCase();
  const nowIso = new Date().toISOString();

  const accessToken = await fetchAsaAccessToken(creds, fetchImpl);
  const adAccountId = await resolveAsaAdAccountId(
    accessToken,
    creds.orgId,
    fetchImpl
  );

  const officialTermMap = new Map();
  let genresSucceeded = 0;
  let totalOfficialRowsIngested = 0;

  for (const genre of genres) {
    const out = await queryGenreSearchPopularity(
      accessToken,
      adAccountId,
      { country: cc, genre, limit: 500, verbose },
      fetchImpl
    );
    if (out.rows.length > 0) {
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

      const existing = officialTermMap.get(r.searchTerm);
      if (!existing || r.popularity1to100 > existing.pop) {
        officialTermMap.set(r.searchTerm, {
          pop: r.popularity1to100,
          popInGenre: r.popularityInGenre,
          rankInGenre: r.rankInGenre,
          genre,
          source: "apple_ads_v1_insights",
        });
      }
    }
  }

  // Stage 2: Query keyword suggestions for existing keyword_tasks not yet matched in Top-500 genre lists
  const ktRows = await env.DB.prepare(
    "SELECT keyword FROM keyword_tasks WHERE country = ? ORDER BY opportunity_score DESC"
  )
    .bind(cc)
    .all();
  const allTaskKeywords = (ktRows.results || []).map((r) =>
    String(r.keyword || "").trim().toLowerCase()
  );

  if (fetchSuggestionsForSeeds && allTaskKeywords.length > 0) {
    const unmatched = allTaskKeywords.filter((kw) => !officialTermMap.has(kw));
    for (let i = 0; i < Math.min(unmatched.length, 150); i += 25) {
      const batch = unmatched.slice(i, i + 25);
      const sug = await queryKeywordSuggestionsPopularity(
        accessToken,
        adAccountId,
        { country: cc, terms: batch },
        fetchImpl
      );
      for (const s of sug) {
        if (!officialTermMap.has(s.searchTerm) || s.popularity1to100 > officialTermMap.get(s.searchTerm).pop) {
          officialTermMap.set(s.searchTerm, {
            pop: s.popularity1to100,
            popInGenre: null,
            rankInGenre: null,
            genre: "SUGGESTIONS",
            source: "apple_ads_v1_suggestions",
          });
        }
      }
    }
  }

  // Update matching `keyword_tasks` & `keyword_hints` strictly with official Apple scores
  let matchedTasks = 0;
  for (const kw of allTaskKeywords) {
    const hit = officialTermMap.get(kw);
    if (!hit) continue;
    matchedTasks += 1;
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
        cc
      )
      .run();
  }

  const hintRows = await env.DB.prepare(
    "SELECT DISTINCT hint_term FROM keyword_hints WHERE country = ?"
  )
    .bind(cc)
    .all();
  let matchedHints = 0;
  for (const hr of hintRows.results || []) {
    const ht = String(hr.hint_term || "").trim().toLowerCase();
    const hit = officialTermMap.get(ht);
    if (!hit) continue;
    matchedHints += 1;
    await env.DB.prepare(
      "UPDATE keyword_hints SET asa_popularity = ? WHERE LOWER(hint_term) = ? AND country = ?"
    )
      .bind(hit.pop, ht, cc)
      .run();
  }

  return {
    ok: true,
    country: cc,
    ad_account_id: adAccountId,
    genres_queried: genres.length,
    genres_with_data: genresSucceeded,
    official_terms_archived: officialTermMap.size,
    raw_genre_rows_stored: totalOfficialRowsIngested,
    matched_keyword_tasks: matchedTasks,
    matched_keyword_hints: matchedHints,
    synced_at: nowIso,
  };
}
