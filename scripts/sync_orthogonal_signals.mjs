#!/usr/bin/env node
/**
 * ShipFast V5 — Orthogonal Multi-Source Ground-Truth Sync CLI (`npm run radar:orthogonal`)
 *
 * Supports:
 *  1. [Zero Key] Google Play Official Install Brackets (`10K+ / 50K+ / 100K+ / 1M+`) with 6-way concurrency
 *  2. [Zero Key] Public Reddit Intent & Pain Discussion Thread Counts (JSON + Atom RSS fallback)
 *  3. [Auto if WEBCAFE_TOKEN set] 哥飞 SEO 工具箱 Open API (`lookup_keywords` + `lookup_domains` -> Google Volume/CPC/KD + Competitor Website Visits & Ahrefs DR!)
 *  4. [Auto if DATAFORSEO_LOGIN + DATAFORSEO_PASSWORD set] DataForSEO Google Ads fallback
 *  5. [Auto if META_AD_LIBRARY_ACCESS_TOKEN set] Meta Ad Library active ad count & longest ad run days
 *  6. [Auto if APPFIGURES_PAT / APPTWEAK_API_KEY / --astro-csv set] Exact 5–100 Apple Search Popularity for mid/long-tail keywords
 *
 * Usage:
 *   npm run radar:orthogonal -- --grade SA --max-tracks 120 --max-apps 400 --concurrency 6
 *   npm run radar:orthogonal -- --astro-csv ./data/astro_export.csv
 */

import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import {
  extractRegistrableDomain,
  fetchDataForSeoGoogleVolumes,
  fetchLongTailOfficialSpExternal,
  fetchWebCafeDomainsBatch,
  fetchWebCafeKeywordsBatch,
  parseAstroKeywordsCsv,
  probeGooglePlayCounterpart,
  probeMetaAdLibraryOfficial,
  probeRedditPublicIntent,
} from "../src/lib/orthogonal-signals.js";
import { getOpportunitiesData } from "../src/lib/radar-service.js";
import { ensureV5SqliteSchema, loadDotEnv } from "./sync_asa_popularity.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

async function runPool(items, concurrency, workerFn) {
  let idx = 0;
  const workers = Array.from(
    { length: Math.min(concurrency, Math.max(1, items.length)) },
    async () => {
      while (idx < items.length) {
        const curIdx = idx++;
        await workerFn(items[curIdx], curIdx);
      }
    }
  );
  await Promise.all(workers);
}

function ensureD1CompatCols(db) {
  ensureV5SqliteSchema(db);
  const ktCols = new Set(db.prepare("PRAGMA table_info(keyword_tasks)").all().map((r) => r.name));
  for (const [col, typ] of [
    ["has_raw_hints", "INTEGER DEFAULT 0"],
    ["has_raw_search", "INTEGER DEFAULT 0"],
    ["r2_hints_key", "TEXT"],
    ["r2_search_key", "TEXT"],
  ]) {
    if (!ktCols.has(col)) db.exec(`ALTER TABLE keyword_tasks ADD COLUMN ${col} ${typ}`);
  }
  const appCols = new Set(db.prepare("PRAGMA table_info(apps)").all().map((r) => r.name));
  for (const [col, typ] of [
    ["has_raw_lookup", "INTEGER DEFAULT 0"],
    ["has_raw_chart", "INTEGER DEFAULT 0"],
    ["has_raw_web", "INTEGER DEFAULT 0"],
    ["r2_lookup_key", "TEXT"],
    ["r2_chart_key", "TEXT"],
    ["r2_web_key", "TEXT"],
  ]) {
    if (!appCols.has(col)) db.exec(`ALTER TABLE apps ADD COLUMN ${col} ${typ}`);
  }
}

function wrapDbAsD1(db, country) {
  return {
    DEFAULT_COUNTRY: country,
    DB: {
      prepare(sql) {
        let bound = [];
        return {
          bind(...args) {
            bound = args.map((v) => (v === undefined ? null : v));
            return this;
          },
          async all() {
            return { results: db.prepare(sql).all(...bound) };
          },
          async first() {
            return db.prepare(sql).get(...bound) ?? null;
          },
          async run() {
            const info = db.prepare(sql).run(...bound);
            return { success: true, meta: { changes: info.changes } };
          },
        };
      },
      async batch(stmts) {
        for (const s of stmts) await s.run();
        return [];
      },
    },
  };
}

async function main() {
  const args = process.argv.slice(2);
  let country = "US";
  let gradeFilter = "ALL";
  let maxTracks = 30;
  let maxApps = 60;
  let topNPerTrack = 5;
  let concurrency = 6;
  let astroCsvPath = "";
  let cliSeoUrl = "";

  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--country" && args[i + 1]) country = args[++i].toUpperCase();
    if (args[i] === "--grade" && args[i + 1]) gradeFilter = args[++i].toUpperCase();
    if (args[i] === "--max-tracks" && args[i + 1]) maxTracks = Number(args[++i]) || 30;
    if (args[i] === "--max-apps" && args[i + 1]) maxApps = Number(args[++i]) || 60;
    if (args[i] === "--top-n" && args[i + 1]) topNPerTrack = Number(args[++i]) || 5;
    if (args[i] === "--concurrency" && args[i + 1]) concurrency = Math.max(1, Math.min(12, Number(args[++i]) || 6));
    if (args[i] === "--astro-csv" && args[i + 1]) astroCsvPath = args[++i];
    if (args[i] === "--seo-url" && args[i + 1]) cliSeoUrl = args[++i];
  }

  const fileEnv = loadDotEnv(path.join(REPO_ROOT, ".env"));
  const env = { ...fileEnv, ...process.env };
  const sqlitePath = path.join(REPO_ROOT, "data", "radar.sqlite");
  const db = new DatabaseSync(sqlitePath);
  ensureD1CompatCols(db);
  const nowIso = new Date().toISOString();

  const summary = {
    country,
    grade_filter: gradeFilter,
    astro_csv_imported: 0,
    longtail_sp_enriched: 0,
    webcafe_keywords_enriched: 0,
    webcafe_domains_enriched: 0,
    webcafe_credits_charged: 0,
    dataforseo_google_enriched: 0,
    reddit_tracks_probed: 0,
    reddit_tracks_with_threads: 0,
    google_play_apps_probed: 0,
    google_play_apps_matched: 0,
    meta_ads_apps_probed: 0,
  };

  // 1. Astro CSV Import
  if (astroCsvPath && fs.existsSync(astroCsvPath)) {
    const parsed = parseAstroKeywordsCsv(fs.readFileSync(astroCsvPath, "utf8"));
    const up = db.prepare(
      `UPDATE keyword_tasks
       SET asa_popularity = COALESCE(asa_popularity, ?),
           asa_popularity_source = COALESCE(asa_popularity_source, 'astro_asa_csv'),
           asa_fetched_at = COALESCE(asa_fetched_at, ?),
           updated_at = ?
       WHERE LOWER(keyword) = ? AND country = ?`
    );
    for (const item of parsed) {
      const info = up.run(item.popularity_1_100, nowIso, nowIso, item.keyword, country);
      if (info.changes > 0) summary.astro_csv_imported += 1;
    }
  }

  // 2. Appfigures / AppTweak Long-Tail Official SP Backfill
  const missingSpRows = db
    .prepare(
      `SELECT keyword FROM keyword_tasks
       WHERE country = ? AND stage = 'DONE' AND asa_popularity IS NULL
       ORDER BY opportunity_score DESC
       LIMIT 150`
    )
    .all(country);
  if (missingSpRows.length > 0) {
    const extSp = await fetchLongTailOfficialSpExternal(
      missingSpRows.map((r) => r.keyword),
      {
        appfiguresPat: env.APPFIGURES_PAT || "",
        apptweakApiKey: env.APPTWEAK_API_KEY || "",
        country,
      }
    );
    if (extSp.configured) {
      const up = db.prepare(
        `UPDATE keyword_tasks
         SET asa_popularity = ?, asa_popularity_source = ?, asa_fetched_at = ?, updated_at = ?
         WHERE LOWER(keyword) = ? AND country = ?`
      );
      for (const item of extSp.items) {
        const info = up.run(item.popularity_1_100, item.source, nowIso, nowIso, item.keyword, country);
        if (info.changes > 0) summary.longtail_sp_enriched += 1;
      }
    }
  }

  // Resolve target tracks (supports --grade SA green-light filter!)
  const d1Env = wrapDbAsD1(db, country);
  const oppsRes = await getOpportunitiesData(d1Env, {
    country,
    stage: "SCANNED",
    replicability: gradeFilter,
    sort: "score_desc",
  });
  const candidateTracks = oppsRes.items.slice(0, maxTracks);

  // 3. 哥飞 SEO 工具箱 (`WEBCAFE_TOKEN`) — Batch Google Volume/CPC/KD + Competitor Website Visits & Ahrefs DR!
  const allDoneKws = db
    .prepare("SELECT keyword, external_signals_json FROM keyword_tasks WHERE country = ? AND stage = 'DONE'")
    .all(country);
  const existingExtMap = new Map(
    allDoneKws.map((r) => {
      let obj = {};
      try {
        if (r.external_signals_json) obj = JSON.parse(r.external_signals_json);
      } catch {}
      return [String(r.keyword).toLowerCase(), obj];
    })
  );

  const webcafeToken = env.WEBCAFE_TOKEN || "";
  const customSeoBaseUrl = cliSeoUrl || env.SEO_CF_WORKER_URL || env.WEBCAFE_API_BASE_URL || "";
  const wcKwOut = await fetchWebCafeKeywordsBatch(
    allDoneKws.map((r) => r.keyword),
    webcafeToken,
    {
      gl: country.toLowerCase(),
      fetchLiveMissing: args.includes("--webcafe-live"),
      baseUrl: customSeoBaseUrl,
    }
  );
  if (wcKwOut.configured) {
    summary.webcafe_credits_charged += wcKwOut.credits_charged;
    const upExt = db.prepare(
      "UPDATE keyword_tasks SET external_signals_json = ?, updated_at = ? WHERE LOWER(keyword) = ? AND country = ?"
    );
    for (const g of wcKwOut.items) {
      const prev = existingExtMap.get(g.keyword) || {};
      const mergedObj = {
        ...prev,
        google_monthly_searches: g.google_monthly_searches,
        google_cpc_usd: g.google_cpc_usd,
        google_kd: g.google_kd,
        google_competition: g.google_competition,
        google_source: g.source,
        google_updated_at: nowIso,
      };
      existingExtMap.set(g.keyword, mergedObj);
      upExt.run(JSON.stringify(mergedObj), nowIso, g.keyword, country);
      summary.webcafe_keywords_enriched += 1;
    }
  } else {
    // Fallback to DataForSEO only if WEBCAFE_TOKEN is not configured
    const dfsOut = await fetchDataForSeoGoogleVolumes(
      allDoneKws.map((r) => r.keyword),
      {
        login: env.DATAFORSEO_LOGIN || "",
        password: env.DATAFORSEO_PASSWORD || "",
      }
    );
    if (dfsOut.configured && dfsOut.items.length > 0) {
      const upExt = db.prepare(
        "UPDATE keyword_tasks SET external_signals_json = ?, updated_at = ? WHERE LOWER(keyword) = ? AND country = ?"
      );
      for (const g of dfsOut.items) {
        const prev = existingExtMap.get(g.keyword) || {};
        const mergedObj = {
          ...prev,
          google_monthly_searches: g.google_monthly_searches,
          google_cpc_usd: g.google_cpc_usd,
          google_competition: g.google_competition,
          google_source: "dataforseo",
          google_updated_at: nowIso,
        };
        existingExtMap.set(g.keyword, mergedObj);
        upExt.run(JSON.stringify(mergedObj), nowIso, g.keyword, country);
        summary.dataforseo_google_enriched += 1;
      }
    }
  }

  // 4. Zero-Key Public Reddit Discussion Probe across candidateTracks
  const tracksNeedingReddit = candidateTracks.filter((tr) => {
    const cur = existingExtMap.get(String(tr.keyword).toLowerCase());
    return !cur?.reddit_checked_at;
  });

  console.log(
    `=== [1/2] Probing Reddit Public Discussions for ${tracksNeedingReddit.length} ${gradeFilter} tracks (concurrency=${Math.min(4, concurrency)}) ===`
  );
  const upTrackExt = db.prepare(
    "UPDATE keyword_tasks SET external_signals_json = ?, updated_at = ? WHERE LOWER(keyword) = ? AND country = ?"
  );
  await runPool(tracksNeedingReddit, Math.min(4, concurrency), async (tr) => {
    const kwLower = String(tr.keyword).toLowerCase();
    const red = await probeRedditPublicIntent(
      tr.keyword,
      env.REDDIT_USER_AGENT || ""
    );
    summary.reddit_tracks_probed += 1;
    if (red) {
      if (red.threads_found_12m > 0) summary.reddit_tracks_with_threads += 1;
      const cur = existingExtMap.get(kwLower) || {};
      const next = {
        ...cur,
        reddit_threads_12m: red.threads_found_12m,
        reddit_comments_sample: red.total_comments_sample,
        reddit_top_thread: red.top_thread,
        reddit_checked_at: red.checked_at,
      };
      existingExtMap.set(kwLower, next);
      upTrackExt.run(JSON.stringify(next), nowIso, kwLower, country);
    }
  });

  // 5. Deduplicate Top-N Competitor Apps across candidateTracks & Probe Google Play + Web.Cafe Domain Traffic/DR + Meta Ads
  const targetAppIds = [];
  const seenAppId = new Set();
  for (const tr of candidateTracks) {
    for (const comp of (tr.top_competitors || []).slice(0, topNPerTrack)) {
      const aid = String(comp.app_id || "");
      if (aid && !seenAppId.has(aid)) {
        seenAppId.add(aid);
        targetAppIds.push(aid);
      }
    }
  }

  const appsToProbe = [];
  for (const aid of targetAppIds) {
    if (appsToProbe.length >= maxApps) break;
    const row = db
      .prepare(
        "SELECT app_id, bundle_id, name, seller_name, seller_url, rating_count, age_days, cross_platform_json FROM apps WHERE app_id = ? AND country = ?"
      )
      .get(aid, country);
    if (!row) continue;
    if (row.cross_platform_json && !args.includes("--force")) continue;
    appsToProbe.push(row);
  }

  // Batch fetch competitor domain traffic & Ahrefs DR via custom zero-token CF Worker or WEBCAFE_TOKEN
  const wcDomainOut = await fetchWebCafeDomainsBatch(
    appsToProbe.map((a) => a.seller_url).filter(Boolean),
    webcafeToken,
    { baseUrl: customSeoBaseUrl }
  );
  if (wcDomainOut.configured) {
    summary.webcafe_credits_charged = Number(
      (summary.webcafe_credits_charged + wcDomainOut.credits_charged).toFixed(2)
    );
  }

  console.log(
    `=== [2/2] Probing Google Play Official Install Brackets for ${appsToProbe.length} unique ${gradeFilter} competitors (concurrency=${concurrency}) ===`
  );
  const upAppCross = db.prepare(
    "UPDATE apps SET cross_platform_json = ?, updated_at = ? WHERE app_id = ? AND country = ?"
  );

  await runPool(appsToProbe, concurrency, async (app, idx) => {
    const gp = await probeGooglePlayCounterpart(app);
    summary.google_play_apps_probed += 1;
    if (gp.matched) summary.google_play_apps_matched += 1;

    const meta = await probeMetaAdLibraryOfficial(
      app.name,
      env.META_AD_LIBRARY_ACCESS_TOKEN || "",
      country
    );
    if (meta.configured && !meta.error) summary.meta_ads_apps_probed += 1;

    const regDom = extractRegistrableDomain(app.seller_url);
    const webSeo = regDom ? wcDomainOut.by_domain.get(regDom) || null : null;
    if (webSeo) summary.webcafe_domains_enriched += 1;

    const payload = {
      ...gp,
      website_seo: webSeo,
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
    upAppCross.run(JSON.stringify(payload), nowIso, String(app.app_id), country);

    if ((idx + 1) % 25 === 0 || idx + 1 === appsToProbe.length) {
      console.log(
        `   [Progress ${idx + 1}/${appsToProbe.length}] Google Play matched so far: ${summary.google_play_apps_matched}`
      );
    }
  });

  db.close();

  // Mirror updated external_signals_json & cross_platform_json into local Miniflare D1 so `npm run dev` & `shipfast` CLI reflect them immediately!
  const mfDir = path.join(
    REPO_ROOT,
    ".wrangler/state/v3/d1/miniflare-D1DatabaseObject"
  );
  if (fs.existsSync(mfDir)) {
    const mfFile = fs.readdirSync(mfDir).find((f) => f.endsWith(".sqlite"));
    if (mfFile) {
      const srcDb = new DatabaseSync(sqlitePath, { readOnly: true });
      const dstDb = new DatabaseSync(path.join(mfDir, mfFile));
      ensureD1CompatCols(dstDb);

      const extRows = srcDb
        .prepare(
          "SELECT keyword, country, external_signals_json FROM keyword_tasks WHERE external_signals_json IS NOT NULL"
        )
        .all();
      const upKt = dstDb.prepare(
        "UPDATE keyword_tasks SET external_signals_json = ? WHERE keyword = ? AND country = ?"
      );
      for (const r of extRows) {
        upKt.run(r.external_signals_json, r.keyword, r.country);
      }

      const cpRows = srcDb
        .prepare(
          "SELECT app_id, country, cross_platform_json FROM apps WHERE cross_platform_json IS NOT NULL"
        )
        .all();
      const upApp = dstDb.prepare(
        "UPDATE apps SET cross_platform_json = ? WHERE app_id = ? AND country = ?"
      );
      for (const a of cpRows) {
        upApp.run(a.cross_platform_json, a.app_id, a.country);
      }

      srcDb.close();
      dstDb.close();
      console.log(
        `✅ Mirrored ${extRows.length} track external signals & ${cpRows.length} app cross-platform records into local Miniflare D1.`
      );
    }
  }

  console.log("✅ Orthogonal Signals Sync Summary:");
  console.log(JSON.stringify(summary, null, 2));
}

main().catch((err) => {
  console.error("❌ Orthogonal Sync Error:", err?.message || err);
  process.exit(1);
});
