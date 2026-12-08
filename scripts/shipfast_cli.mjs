#!/usr/bin/env node
/**
 * ShipFast Venture Terminal — Agent-First CLI (`shipfast`)
 *
 * Designed for both AI Coding/Research Agents (Claude Code, Gemini, Cursor, Codex)
 * and human operators. Outputs deterministic JSON with explicit 3-tier Data Provenance
 * (`official_apple_raw`, `ai_inference`, `model_estimate`) by default, or `--md` for Markdown.
 *
 * Subcommands:
 *   node scripts/shipfast_cli.mjs stats [--md]
 *   node scripts/shipfast_cli.mjs tracks [--grade SA|S|A|B|D] [--category X] [--min-score N] [--min-revenue N] [--sort score_desc|replicability_desc|asa_desc|total_revenue_desc|subscription_mrr_desc] [--q TEXT] [--limit 15] [--md]
 *   node scripts/shipfast_cli.mjs inspect <keyword> [--md]
 *   node scripts/shipfast_cli.mjs blueprint <keyword> [--out-dir DIR] [--md]
 *   node scripts/shipfast_cli.mjs acquisitions [--strategy all|buyout|snipe|abandoned|rating_bleed] [--limit 15] [--md]
 *   node scripts/shipfast_cli.mjs movers [--days 30] [--alert ALL|rating_surge|chart_jump|new_rocket|aso_jump] [--limit 15] [--md]
 *   node scripts/shipfast_cli.mjs history <app_id> [--days 30]
 *   node scripts/shipfast_cli.mjs portfolio [--keywords "kw1,kw2"] [--auto 5] [--months 12] [--md]
 *   node scripts/shipfast_cli.mjs asa-sync [--country US] [--verbose]
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import {
  simulateAsaAcquisitionEconomics,
} from "../src/lib/market-precision.js";
import {
  getAcquisitionTargetsData,
  getAnomaliesData,
  getAppTrajectoryDetail,
  getMoversAndShakersData,
  getOpportunitiesData,
  getOpportunityDetailData,
  getStatsData,
  searchAppsData,
} from "../src/lib/radar-service.js";
import { formatCompactCount, formatCompactUsd } from "../src/lib/revenue-estimator.js";
import {
  buildExecutionBlueprint,
  buildPortfolioIcDeckMarkdown,
  buildVentureThesis,
  clusterPainReviews,
  selectOptimalVentureBasket,
  simulateVenturePortfolio,
} from "../src/lib/venture-intelligence.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

const PROVENANCE_CONTRACT = {
  official_apple_raw:
    "100% real data collected from Apple Official APIs (L1 Search Hints, L2 Search Ranks, L3 iTunes Lookup, L4 RSS Charts & User Reviews, L5 Web Storefront IAP/Histograms, and Apple Ads Official Search Popularity SP 1-100 when non-null).",
  ai_inference:
    "Algorithmic / AI synthesis derived from official Apple metadata & review text (Win Score 0-100, Replicability Grade S/A/B/D, 5-Engine Growth Attribution %, Pain Clusters, 6-Locale ASO & StoreKit Blueprints).",
  model_estimate:
    "Industry funnel benchmark financial estimates (Monthly Downloads, MRR/ARR, LTV/CPA/Max CPT, M&A 1.8x-4.2x Valuations, Portfolio Cashflow/MOIC). Apple NEVER discloses private competitor revenue or download counts.",
};

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const tok = argv[i];
    if (tok.startsWith("--")) {
      const key = tok.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        flags[key] = true;
      } else {
        flags[key] = next;
        i += 1;
      }
    } else {
      positional.push(tok);
    }
  }
  return { cmd: positional[0] || "help", rest: positional.slice(1), flags };
}

function openD1CompatEnv(country = "US") {
  const mfDir = path.join(
    REPO_ROOT,
    ".wrangler/state/v3/d1/miniflare-D1DatabaseObject"
  );
  let dbPath = "";
  if (fs.existsSync(mfDir)) {
    const mfFile = fs.readdirSync(mfDir).find((f) => f.endsWith(".sqlite"));
    if (mfFile) dbPath = path.join(mfDir, mfFile);
  }
  if (!dbPath || !fs.existsSync(dbPath)) {
    dbPath = path.join(REPO_ROOT, "data", "radar.sqlite");
  }
  if (!fs.existsSync(dbPath)) {
    throw new Error(`Database not found at ${dbPath}. Run 'npm run cf:sync:local' first.`);
  }

  const db = new DatabaseSync(dbPath);
  // Ensure radar.sqlite has D1 compat columns if falling back directly to radar.sqlite
  const ktCols = new Set(db.prepare("PRAGMA table_info(keyword_tasks)").all().map((r) => r.name));
  for (const [col, typ] of [
    ["has_raw_hints", "INTEGER DEFAULT 0"],
    ["has_raw_search", "INTEGER DEFAULT 0"],
    ["r2_hints_key", "TEXT"],
    ["r2_search_key", "TEXT"],
    ["asa_popularity", "INTEGER"],
    ["asa_popularity_in_genre", "INTEGER"],
    ["asa_rank_in_genre", "INTEGER"],
    ["asa_genre", "TEXT"],
    ["asa_popularity_source", "TEXT"],
    ["asa_fetched_at", "TEXT"],
    ["asa_trend_json", "TEXT"],
    ["asa_multi_country_json", "TEXT"],
    ["external_signals_json", "TEXT"],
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
    ["cross_platform_json", "TEXT"],
  ]) {
    if (!appCols.has(col)) db.exec(`ALTER TABLE apps ADD COLUMN ${col} ${typ}`);
  }
  const khCols = new Set(db.prepare("PRAGMA table_info(keyword_hints)").all().map((r) => r.name));
  if (!khCols.has("asa_popularity")) {
    db.exec("ALTER TABLE keyword_hints ADD COLUMN asa_popularity INTEGER");
  }

  return {
    db,
    dbPath,
    env: {
      DEFAULT_COUNTRY: country.toUpperCase(),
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
    },
  };
}

function shapeTrackForAgent(it) {
  return {
    official_apple_raw: {
      keyword: it.keyword,
      category: it.category,
      depth: it.depth || 0,
      source_seed: it.source_seed,
      asa_search_popularity_1to100: it.asa_popularity ?? null,
      asa_rank_in_genre: it.asa_rank_in_genre ?? null,
      asa_genre: it.asa_genre ?? null,
      median_rating_count: it.median_rating_count || 0,
      pain_target_count: it.pain_target_count || 0,
      rising_star_count: it.rising_star_count || 0,
      clone_90d_count: it.clone_stampede_count || 0,
      missing_tier1_locales: it.missing_locales_hint || [],
      top1_competitor: it.top_competitors?.[0]
        ? {
            app_id: it.top_competitors[0].app_id,
            name: it.top_competitors[0].name,
            rating: it.top_competitors[0].rating,
            rating_count: it.top_competitors[0].rating_count,
            days_since_update: it.top_competitors[0].days_since_update,
          }
        : null,
    },
    ai_inference: {
      opportunity_score: Number(it.opportunity_score || 0),
      signals: it.signal_types || [],
      replicability_grade: it.replicability?.grade || "B",
      replicability_score: it.replicability?.score || 0,
      verdict_label: it.replicability?.verdict_label || "",
      dominant_growth_engine: it.replicability?.dominant_engine
        ? {
            key: it.replicability.dominant_engine.key,
            label: it.replicability.dominant_engine.shortLabel,
            pct: it.replicability.dominant_engine.pct,
          }
        : null,
      channel_mix: (it.replicability?.channel_mix || []).map((m) => ({
        key: m.key,
        label: m.shortLabel,
        pct: m.pct,
      })),
      how_they_grew_summary: it.replicability?.how_they_grew_summary || "",
      follow_playbook: it.replicability?.follow_playbook || "",
      trap_warnings: it.replicability?.trap_warnings || [],
    },
    model_estimate: {
      top5_total_monthly_revenue_low_usd: it.market_estimate?.total_monthly_revenue_low || 0,
      top5_total_monthly_revenue_mid_usd: it.market_estimate?.total_monthly_revenue_mid || 0,
      top5_total_monthly_revenue_high_usd: it.market_estimate?.total_monthly_revenue_high || 0,
      top5_subscription_mrr_mid_usd: it.market_estimate?.subscription_mrr_mid || 0,
      top5_onetime_monthly_revenue_mid_usd: it.market_estimate?.onetime_monthly_revenue_mid || 0,
      top5_annualized_revenue_mid_usd: (it.market_estimate?.total_monthly_revenue_mid || 0) * 12,
      top5_monthly_downloads_mid: it.market_estimate?.monthly_downloads_mid || 0,
    },
  };
}

function printHelp() {
  console.log(`ShipFast Venture Terminal CLI (Agent & Operator Edition)

Usage:
  npm run shipfast -- <command> [options]

Commands:
  stats                          Show database & provenance macro telemetry
  tracks                         Query & filter ranked iOS opportunity tracks
    --grade SA|S|A|B|D           Filter by AI Replicability Grade (SA = Green-light S+A)
    --category <name>            Filter by App Store category (e.g. Utilities, Business)
    --min-score <0-100>          Minimum AI opportunity win score
    --min-revenue <usd>          Minimum model-estimated Top-5 total monthly revenue (USD)
    --sort <mode>                score_desc | replicability_desc | asa_desc | total_revenue_desc | subscription_mrr_desc | pain_desc
    --q <text>                   Search keyword, competitor name, or review pain text
    --limit <n>                  Max rows (default: 15)
    --md                         Output human-readable Markdown table instead of JSON
  inspect <keyword> [--md]       Full 360 dossier: official L1-L5, AI growth attribution, pain clusters & unit economics
  blueprint <keyword> [--out-dir <dir>]
                                 Generate 6-locale ASO pack (<=30/100 chars), StoreKit 2 .storekit JSON & 4 ASA campaigns
  acquisitions [--strategy all|buyout|snipe|abandoned|rating_bleed] [--limit 15] [--md]
                                 Distressed cash-cow M&A buyout & ASA brand-conquest targets
  movers [--days 30] [--limit 15] [--md]
                                 7-30d rating surge & chart jump radar from app_snapshots
  apps [--q <text|id|url>] [--monetization ALL|l5_iap|subscription|paid|free] [--signal ALL|rising_star|vulnerable|charted|multi_studio] [--sort relevance|revenue_desc|subscription_mrr_desc|ratings_desc] [--live] [--limit 20] [--md]
                                 Search all 5,614+ D1 apps + live Apple App Store lookup fallback
  history <app_id> [--days 30]   Single competitor 360° dossier + 30d dual-axis trajectory
  portfolio [--auto 5 | --keywords "kw1,kw2"] [--months 12|18|24] [--md]
                                 Multi-app capital allocator simulation & LP IC memorandum
  precision <keyword> [--cpt <usd>] [--cr <pct>] [--conv <pct>] [--ltv <usd>] [--md]
                                 15m ASA trend + 4-country SP + Organic Difficulty (0-100) + ASA CPT/CAC/ROAS + Cross-Platform
  orthogonal [--grade SA] [--max-tracks 120] [--max-apps 400] [--seo-url <cf_worker_url>] [--astro-csv <file>]
                                 Sync Google Play official install brackets, Reddit threads, Meta Ads, CF/WebCafe SEO & long-tail SP
  http [tool|tools|openapi.json|agent-kit] [--url <worker_url>] [--<param> <val>]
                                 Zero-Token HTTP Open API client calling /api/v1/<tool> on your Cloudflare Worker
  asa-sync [--months 15] [--countries US,GB,DE,JP] [--verbose]
                                 Sync Official Apple Ads 15-month trends & 4-country Search Popularity (SP 1-100)
  asa-discover [--top 35] [--scan-limit 15] [--min-sp 52] [--dry-run]
                                 Reverse-discover high-SP non-brand utility tracks from 7,500 official ASA terms
  l5-backfill [--asa-only] [--keywords "kw1,kw2"] [--top-n 6] [--force]
                                 Backfill Apple L5 In-App Purchase price tiers & 1-5★ histograms + recalculate MRR
  patrol [--limit 1200] [--l5-budget 25] [--sync-remote]
                                 Run daily unattended time-series snapshot + 3-engine anomaly detector + CDC sync
  anomalies [--type ALL|DARK_HORSE_BREAKOUT|PRICE_CHANGE|REVIEW_CRASH_SPIKE] [--limit 30] [--md]
                                 Query multi-day breakout, price-change & review-crash anomalies
  sync [--transport auto|http|wrangler|local-only] [--dry-run]
                                 Incremental updated_at CDC second-level delta sync to local & remote Cloudflare D1
`);
}

async function main() {
  const { cmd, rest, flags } = parseArgs(process.argv.slice(2));
  const country = String(flags.country || "US").toUpperCase();
  const asMd = Boolean(flags.md);

  if (cmd === "help" || flags.help || flags.h) {
    printHelp();
    return;
  }

  if (cmd === "asa-sync") {
    const extra = ["--country", country];
    if (flags.months) extra.push("--months", String(flags.months));
    if (flags.countries) extra.push("--countries", String(flags.countries));
    if (flags.verbose) extra.push("--verbose");
    if (flags.push) extra.push("--push");
    if (flags["push-url"]) extra.push("--push-url", String(flags["push-url"]));
    const res = spawnSync(
      process.execPath,
      [path.join(__dirname, "sync_asa_popularity.mjs"), ...extra],
      { stdio: "inherit", cwd: REPO_ROOT }
    );
    process.exit(res.status ?? 0);
  }

  if (cmd === "http") {
    const targetTool = rest[0] || "tools";
    let baseUrl = String(flags.url || process.env.RADAR_WORKER_URL || "").trim();
    if (!baseUrl) {
      const envPath = path.join(REPO_ROOT, ".env");
      if (fs.existsSync(envPath)) {
        const m = fs.readFileSync(envPath, "utf8").match(/^RADAR_WORKER_URL\s*=\s*(.+)$/m);
        if (m) baseUrl = m[1].trim().replace(/^['"]|['"]$/g, "");
      }
    }
    baseUrl = (baseUrl || "https://ship-fast-radar.panyang20020203.workers.dev").replace(/\/+$/, "");
    const isDiscovery = ["tools", "openapi.json", "agent-kit", "agent_kit"].includes(targetTool);
    const endpoint =
      targetTool === "openapi.json"
        ? `${baseUrl}/api/openapi.json`
        : `${baseUrl}/api/v1/${targetTool}`;
    const bodyArgs = {};
    for (const [k, v] of Object.entries(flags)) {
      if (["url", "get", "raw", "pretty"].includes(k)) continue;
      bodyArgs[k.replace(/-/g, "_")] = v;
    }
    const useGet = isDiscovery || Boolean(flags.get) || Object.keys(bodyArgs).length === 0;
    const reqUrl = new URL(endpoint);
    if (flags.raw) reqUrl.searchParams.set("raw", "1");
    if (useGet) {
      for (const [k, v] of Object.entries(bodyArgs)) {
        reqUrl.searchParams.set(k, String(v));
      }
    }
    const resp = await fetch(reqUrl.toString(), {
      method: useGet ? "GET" : "POST",
      headers: useGet ? { Accept: "application/json" } : { "Content-Type": "application/json", Accept: "application/json" },
      body: useGet ? undefined : JSON.stringify(bodyArgs),
    });
    const json = await resp.json().catch(async () => ({ status: resp.status, text: await resp.text() }));
    console.log(JSON.stringify(json, null, 2));
    return;
  }

  if (cmd === "orthogonal") {
    const extra = ["--country", country];
    if (flags.grade) extra.push("--grade", String(flags.grade));
    if (flags.concurrency) extra.push("--concurrency", String(flags.concurrency));
    if (flags["max-tracks"]) extra.push("--max-tracks", String(flags["max-tracks"]));
    if (flags["max-apps"]) extra.push("--max-apps", String(flags["max-apps"]));
    if (flags["astro-csv"]) extra.push("--astro-csv", String(flags["astro-csv"]));
    if (flags["seo-url"]) extra.push("--seo-url", String(flags["seo-url"]));
    if (flags["webcafe-live"]) extra.push("--webcafe-live");
    if (flags.force) extra.push("--force");
    if (flags.push) extra.push("--push");
    const res = spawnSync(
      process.execPath,
      [path.join(__dirname, "sync_orthogonal_signals.mjs"), ...extra],
      { stdio: "inherit", cwd: REPO_ROOT }
    );
    process.exit(res.status ?? 0);
  }

  if (cmd === "asa-discover") {
    const pyArgs = [path.join(__dirname, "reverse_seed_from_asa.py"), "--country", country];
    if (flags.top) pyArgs.push("--top", String(flags.top));
    if (flags["min-sp"]) pyArgs.push("--min-sp", String(flags["min-sp"]));
    if (flags["scan-limit"]) pyArgs.push("--scan-limit", String(flags["scan-limit"]));
    if (flags["expand-hints"]) pyArgs.push("--expand-hints", String(flags["expand-hints"]));
    if (flags["dry-run"]) pyArgs.push("--dry-run");
    const res = spawnSync("python3", pyArgs, { stdio: "inherit", cwd: REPO_ROOT });
    process.exit(res.status ?? 0);
  }

  if (cmd === "patrol") {
    const pyArgs = [path.join(__dirname, "daily_patrol.py"), "--country", country];
    if (flags.limit) pyArgs.push("--limit", String(flags.limit));
    if (flags["l5-budget"]) pyArgs.push("--l5-budget", String(flags["l5-budget"]));
    if (flags["skip-charts"]) pyArgs.push("--skip-charts");
    if (flags["sync-remote"]) pyArgs.push("--sync-remote");
    const res = spawnSync("python3", pyArgs, { stdio: "inherit", cwd: REPO_ROOT });
    process.exit(res.status ?? 0);
  }

  if (cmd === "sync") {
    const pyArgs = [path.join(__dirname, "push_delta_to_cloudflare.py"), "--country", country];
    if (flags.transport) pyArgs.push("--transport", String(flags.transport));
    if (flags.url) pyArgs.push("--url", String(flags.url));
    if (flags.since) pyArgs.push("--since", String(flags.since));
    if (flags.full) pyArgs.push("--full");
    if (flags["init-watermark"]) pyArgs.push("--init-watermark");
    if (flags["dry-run"]) pyArgs.push("--dry-run");
    const res = spawnSync("python3", pyArgs, { stdio: "inherit", cwd: REPO_ROOT });
    process.exit(res.status ?? 0);
  }

  if (cmd === "l5-backfill") {
    const pyArgs = [path.join(__dirname, "backfill_l5_top5.py"), "--country", country];
    if (flags["asa-only"]) pyArgs.push("--asa-only");
    if (flags.keywords) pyArgs.push("--keywords", String(flags.keywords));
    if (flags["top-n"]) pyArgs.push("--top-n", String(flags["top-n"]));
    if (flags["min-score"]) pyArgs.push("--min-score", String(flags["min-score"]));
    if (flags["limit-apps"]) pyArgs.push("--limit-apps", String(flags["limit-apps"]));
    if (flags.workers) pyArgs.push("--workers", String(flags.workers));
    if (flags["export-d1-sql"]) pyArgs.push("--export-d1-sql", String(flags["export-d1-sql"]));
    if (flags["sync-remote-d1"]) pyArgs.push("--sync-remote-d1");
    if (flags.force) pyArgs.push("--force");
    if (flags["dry-run"]) pyArgs.push("--dry-run");
    const res = spawnSync("python3", pyArgs, { stdio: "inherit", cwd: REPO_ROOT });
    process.exit(res.status ?? 0);
  }

  const { db, env } = openD1CompatEnv(country);
  try {
    if (cmd === "stats") {
      const stats = await getStatsData(env, country);
      const opps = await getOpportunitiesData(env, { country, stage: "DONE" });
      const grades = { S: 0, A: 0, B: 0, D: 0 };
      for (const it of opps.items) {
        const g = it.replicability?.grade || "B";
        grades[g] = (grades[g] || 0) + 1;
      }
      const payload = {
        data_provenance_contract: PROVENANCE_CONTRACT,
        official_apple_raw: {
          country: stats.country,
          task_stages: stats.task_stages,
          total_unique_apps: stats.total_unique_apps,
          multi_app_developers: stats.multi_app_developers,
          stored_pain_quotes: stats.stored_pain_quotes,
          stored_all_reviews: stats.stored_all_reviews,
          tracks_with_official_asa_popularity: stats.tracks_with_official_asa || 0,
        },
        ai_inference: {
          replicability_grade_distribution: grades,
          signal_counts: stats.signal_counts,
        },
      };
      if (asMd) {
        console.log(`# ShipFast Venture Terminal Telemetry (${country})`);
        console.log(`- [🍏 Official] DONE Tracks: ${stats.task_stages?.DONE || 0} | Unique Apps: ${stats.total_unique_apps} | Multi-App Studios: ${stats.multi_app_developers} | Official ASA Tracks: ${stats.tracks_with_official_asa || 0}`);
        console.log(`- [🧠 AI Inference] Replicability Grades: S=${grades.S}, A=${grades.A}, B=${grades.B}, D=${grades.D}`);
      } else {
        console.log(JSON.stringify(payload, null, 2));
      }
      return;
    }

    if (cmd === "tracks") {
      const limit = Math.max(1, Math.min(250, Number(flags.limit || 15)));
      const minRev = Number(flags["min-revenue"] ?? flags["min-mrr"] ?? 0);
      const out = await getOpportunitiesData(env, {
        country,
        category: flags.category || "ALL",
        signal_type: flags.signal || "ALL",
        min_score: Number(flags["min-score"] || 0),
        min_monthly_revenue: minRev,
        crowding: flags.crowding || "all",
        replicability: flags.grade || "ALL",
        stage: flags.stage || "SCANNED",
        q: flags.q || "",
        sort: flags.sort || "score_desc",
      });
      const sliced = out.items.slice(0, limit).map(shapeTrackForAgent);
      if (asMd) {
        console.log(`| # | 🍏 Keyword | 🍏 ASA SP | 🧠 Win | 🧠 Can Follow | 🧠 Growth Engine | 📐 Est. Top-5 Monthly Rev (Sub MRR) | 🍏 Med Ratings |`);
        console.log(`| :- | :- | -: | -: | :- | :- | -: | -: |`);
        sliced.forEach((row, i) => {
          const o = row.official_apple_raw;
          const a = row.ai_inference;
          const m = row.model_estimate;
          console.log(
            `| ${i + 1} | ${o.keyword} | ${o.asa_search_popularity_1to100 ?? "-"} | ${a.opportunity_score.toFixed(1)} | ${a.replicability_grade} (${a.replicability_score}) | ${a.dominant_growth_engine?.label || "-"} ~${a.dominant_growth_engine?.pct || 0}% | ${formatCompactUsd(m.top5_total_monthly_revenue_low_usd)}-${formatCompactUsd(m.top5_total_monthly_revenue_high_usd)} (sub ${formatCompactUsd(m.top5_subscription_mrr_mid_usd)}) | ${o.median_rating_count} |`
          );
        });
      } else {
        console.log(
          JSON.stringify(
            {
              data_provenance_contract: PROVENANCE_CONTRACT,
              total_matched: out.count,
              returned: sliced.length,
              items: sliced,
            },
            null,
            2
          )
        );
      }
      return;
    }

    if (cmd === "inspect") {
      const kw = rest.join(" ").trim() || String(flags.keyword || "").trim();
      if (!kw) throw new Error("Usage: shipfast inspect <keyword>");
      const detail = await getOpportunityDetailData(env, kw, country);
      if (!detail) throw new Error(`Track not found: ${kw}`);
      const painClusters = clusterPainReviews(detail.all_pain_quotes || []);
      const thesis = buildVentureThesis(detail, detail.market_estimate);

      const shaped = {
        data_provenance_contract: PROVENANCE_CONTRACT,
        official_apple_raw: {
          keyword: detail.keyword,
          category: detail.category,
          asa_search_popularity_1to100: detail.asa_popularity ?? null,
          asa_rank_in_genre: detail.asa_rank_in_genre ?? null,
          asa_genre: detail.asa_genre ?? null,
          median_rating_count: detail.median_rating_count,
          clone_90d_count: detail.clone_stampede_count,
          search_hints: detail.search_hints,
          top_competitors_official: (detail.competitors || []).slice(0, 5).map((c) => ({
            rank: c.rank,
            app_id: c.app_id,
            name: c.name,
            subtitle: c.subtitle,
            seller_name: c.seller_name,
            studio_app_count: c.artist_app_count_in_db,
            rating: c.rating,
            rating_count: c.rating_count,
            age_days: c.age_days,
            days_since_update: c.days_since_update,
            iap_tiers: c.iap_tiers,
            missing_tier1_locales: c.missing_tier1_locales,
          })),
        },
        ai_inference: {
          opportunity_score: detail.opportunity_score,
          score_breakdown: detail.score_breakdown,
          replicability: detail.replicability,
          competitors_growth_attribution: (detail.competitors || []).slice(0, 5).map((c) => ({
            app_id: c.app_id,
            name: c.name,
            growth_attribution: c.growth_attribution,
          })),
          pain_clusters: painClusters,
        },
        model_estimate: {
          market_estimate: detail.market_estimate,
          venture_unit_economics: thesis.unit_economics,
          recommended_paywall: thesis.paywall,
          scenarios_12m: thesis.scenarios,
        },
      };

      if (asMd) {
        console.log(detail.cursor_context_markdown);
      } else {
        console.log(JSON.stringify(shaped, null, 2));
      }
      return;
    }

    if (cmd === "blueprint") {
      const kw = rest.join(" ").trim() || String(flags.keyword || "").trim();
      if (!kw) throw new Error("Usage: shipfast blueprint <keyword> [--out-dir DIR]");
      const detail = await getOpportunityDetailData(env, kw, country);
      if (!detail) throw new Error(`Track not found: ${kw}`);
      const painClusters = clusterPainReviews(detail.all_pain_quotes || []);
      const thesis = buildVentureThesis(detail, detail.market_estimate);
      const bp = buildExecutionBlueprint(detail, thesis, painClusters);

      if (flags["out-dir"]) {
        const outDir = path.resolve(String(flags["out-dir"]));
        fs.mkdirSync(outDir, { recursive: true });
        fs.writeFileSync(
          path.join(outDir, "Configuration.storekit"),
          JSON.stringify(bp.storekit_config, null, 2)
        );
        fs.writeFileSync(
          path.join(outDir, "aso-6-locales.json"),
          JSON.stringify(bp.aso_locales, null, 2)
        );
        fs.writeFileSync(
          path.join(outDir, "asa-campaigns.json"),
          JSON.stringify(bp.asa_campaigns, null, 2)
        );
        fs.writeFileSync(
          path.join(outDir, "CURSOR_SPEC.md"),
          detail.cursor_context_markdown || ""
        );
      }
      console.log(
        JSON.stringify(
          {
            provenance: "ai_inference_and_model_bid_estimates",
            keyword: detail.keyword,
            written_to_dir: flags["out-dir"] ? path.resolve(String(flags["out-dir"])) : null,
            ...bp,
          },
          null,
          2
        )
      );
      return;
    }

    if (cmd === "acquisitions") {
      const limit = Math.max(1, Math.min(100, Number(flags.limit || 15)));
      const acq = await getAcquisitionTargetsData(env, {
        country,
        strategy: flags.strategy || "all",
        category: flags.category || "ALL",
        q: flags.q || "",
        limit,
      });
      if (asMd) {
        console.log(`| 🍏 App | 🍏 Rating (Count) | 🍏 Stale Days | 🧠 Playbook | 📐 Est. Net ARR | 📐 Buyout Range | 📐 Max CPT |`);
        console.log(`| :- | -: | -: | :- | -: | -: | -: |`);
        for (const x of acq.items) {
          const e = x.ma_economics || {};
          console.log(
            `| ${x.name} | ${Number(x.rating || 0).toFixed(2)}★ (${formatCompactCount(x.rating_count)}) | ${x.days_since_update}d | ${x.primary_playbook} (${x.deal_score}) | ${formatCompactUsd(e.est_net_arr_usd)} | ${formatCompactUsd(e.distressed_buyout_low_usd)}-${formatCompactUsd(e.distressed_buyout_high_usd)} | $${e.asa_conquest_max_cpt_usd} |`
          );
        }
      } else {
        console.log(
          JSON.stringify(
            { data_provenance_contract: PROVENANCE_CONTRACT, ...acq },
            null,
            2
          )
        );
      }
      return;
    }

    if (cmd === "movers") {
      const out = await getMoversAndShakersData(env, {
        country,
        days: Number(flags.days || 30),
        alert_type: flags.alert || "ALL",
        limit: Number(flags.limit || 15),
      });
      if (asMd) {
        const t = out.telemetry || {};
        console.log(`# Movers & Shakers (${t.earliest_date || "-"} -> ${t.latest_date || "-"}, ${t.distinct_dates || 0} snapshot dates, ${t.multi_day_snapshot_apps ?? t.multi_point_apps ?? 0} multi-day snapshot apps, ${t.multi_day_valid_rating_apps ?? 0} valid multi-day rating apps [${t.valid_rating_coverage_pct ?? 0}%], stage=${t.time_series_maturity?.stage || "accumulating"})\n`);
        console.log(`| # | 🍏 App | 🍏 Track | 🍏 Span | 🍏 Δ Ratings | 🍏 Daily Vel | 🍏 Δ Chart | 🧠 Alerts |`);
        console.log(`| :- | :- | :- | -: | -: | -: | -: | :- |`);
        out.items.forEach((m, idx) => {
          console.log(
            `| ${idx + 1} | ${m.name} | ${m.top_keyword || "-"} | ${m.span_days}d | +${m.rating_delta} | +${m.daily_rating_velocity}/d | ${m.chart_rank_delta > 0 ? `+${m.chart_rank_delta}` : "-"} | ${(m.alerts || []).join(",")} |`
          );
        });
      } else {
        console.log(JSON.stringify({ data_provenance_contract: PROVENANCE_CONTRACT, ...out }, null, 2));
      }
      return;
    }

    if (cmd === "anomalies") {
      const out = await getAnomaliesData(env, {
        country,
        anomaly_type: flags.type || "ALL",
        severity: flags.severity || "ALL",
        days: Number(flags.days || 30),
        limit: Number(flags.limit || 30),
      });
      if (asMd) {
        console.log(`# ShipFast 3-Engine Time-Series Anomalies (${out.snapshot_series?.earliest_date || "-"} -> ${out.snapshot_series?.latest_date || "-"})\n`);
        console.log(`| # | Severity | Type | 🍏 Track (ASA SP) | Headline |`);
        console.log(`| :- | :- | :- | :- | :- |`);
        out.items.forEach((a, idx) => {
          const kwCell = a.primary_keyword
            ? `${a.primary_keyword}${a.asa_popularity ? ` (SP ${a.asa_popularity})` : ""}`
            : "-";
          console.log(`| ${idx + 1} | ${a.severity} | ${a.anomaly_type} | ${kwCell} | ${a.headline} |`);
        });
      } else {
        console.log(JSON.stringify({ data_provenance_contract: PROVENANCE_CONTRACT, ...out }, null, 2));
      }
      return;
    }

    if (cmd === "apps") {
      const qVal = rest.join(" ").trim() || String(flags.q || "").trim();
      const out = await searchAppsData(env, {
        country,
        q: qVal,
        category: flags.category || "ALL",
        monetization: flags.monetization || "ALL",
        signal: flags.signal || "ALL",
        sort: flags.sort || (qVal ? "relevance" : "revenue_desc"),
        limit: Number(flags.limit || 20),
        live_fallback: flags.live ? true : "auto",
      });
      if (asMd) {
        console.log(`| # | 🍏 App (ID) | 🍏 Developer | 🍏 Rating (Count) | 📐 Total Monthly Rev (Sub MRR) | 🍏 Top Track |`);
        console.log(`| :- | :- | :- | -: | -: | :- |`);
        out.items.forEach((a, idx) => {
          const rev = a.revenue_estimate || {};
          console.log(
            `| ${idx + 1} | ${a.name} (${a.app_id})${a.is_live_apple_lookup ? " [LIVE]" : ""} | ${a.seller_name || "-"} | ${a.rating ?? "-"}★ (${formatCompactCount(a.rating_count)}) | ${formatCompactUsd(rev.total_monthly_revenue_mid)} (sub ${formatCompactUsd(rev.subscription_mrr_mid)}) | ${a.top_keyword || "-"} |`
          );
        });
      } else {
        console.log(JSON.stringify({ data_provenance_contract: PROVENANCE_CONTRACT, ...out }, null, 2));
      }
      return;
    }

    if (cmd === "history") {
      const appId = rest[0] || String(flags.app || "");
      if (!appId) throw new Error("Usage: shipfast history <app_id> [--days 30]");
      const out = await getAppTrajectoryDetail(env, appId, {
        country,
        days: Number(flags.days || 30),
      });
      console.log(JSON.stringify({ data_provenance_contract: PROVENANCE_CONTRACT, ...out }, null, 2));
      return;
    }

    if (cmd === "portfolio") {
      const opps = await getOpportunitiesData(env, { country, stage: "DONE" });
      let picked = [];
      if (flags.keywords) {
        const kwSet = new Set(
          String(flags.keywords)
            .split(",")
            .map((s) => s.trim().toLowerCase())
            .filter(Boolean)
        );
        picked = opps.items.filter((it) => kwSet.has(it.keyword.toLowerCase()));
      } else {
        picked = selectOptimalVentureBasket(opps.items, Number(flags.auto || 5));
      }
      const sim = simulateVenturePortfolio(picked, {
        horizonMonths: Number(flags.months || 12),
        rdCostPerApp: Number(flags["rd-cost"] || 3500),
        monthlyAsaPerApp: Number(flags["asa-monthly"] || 600),
        targetCapturePct: Number(flags.capture || 10),
        exitMultiple: Number(flags["exit-mult"] || 4.0),
      });
      if (asMd) {
        console.log(buildPortfolioIcDeckMarkdown(sim));
      } else {
        console.log(
          JSON.stringify(
            {
              provenance: "model_estimate_simulation",
              selected_keywords: picked.map((p) => p.keyword),
              simulation: sim,
            },
            null,
            2
          )
        );
      }
      return;
    }

    if (cmd === "precision") {
      const kw = rest.join(" ").trim() || String(flags.keyword || "").trim();
      if (!kw) throw new Error("Usage: shipfast precision <keyword> [--cpt 1.65] [--cr 52] [--conv 3.0] [--ltv 24] [--md]");
      const detail = await getOpportunityDetailData(env, kw, country);
      if (!detail) throw new Error(`Track not found: ${kw}`);
      const overrides = {};
      if (flags.cpt !== undefined) overrides.cptUsd = Number(flags.cpt);
      if (flags.cr !== undefined) overrides.tapToInstallPct = Number(flags.cr);
      if (flags.conv !== undefined) overrides.downloadToPaidPct = Number(flags.conv);
      if (flags.ltv !== undefined) overrides.netLtvUsd = Number(flags.ltv);
      const econ = Object.keys(overrides).length > 0
        ? simulateAsaAcquisitionEconomics(detail, detail.competitors, overrides)
        : detail.asa_economics;
      const payload = {
        keyword: detail.keyword,
        category: detail.category,
        official_asa_sp: detail.asa_popularity ?? null,
        asa_15m_trend: detail.asa_trend || null,
        multi_country_arbitrage: detail.multi_country_arbitrage || [],
        organic_difficulty: detail.organic_difficulty,
        asa_economics: econ,
        external_signals: detail.external_signals || null,
        top5_cross_platform: (detail.competitors || []).slice(0, 5).map((c) => ({
          rank: c.rank,
          name: c.name,
          ios_ratings: c.rating_count,
          cross_platform: c.cross_platform || null,
        })),
      };
      if (asMd) {
        const d = payload.organic_difficulty;
        const t = payload.asa_15m_trend;
        console.log(`# V5 Precision Intelligence: ${detail.keyword} (${detail.category})`);
        console.log(`- **🍏 Official ASA SP**: ${payload.official_asa_sp ?? "<Top500"} | **15m Trend**: ${t ? `${t.label} (${t.summary})` : "待拉取多月序列"}`);
        console.log(`- **🎯 Organic Ranking Difficulty**: **${d.score}/100** (${d.label}) — ${d.summary}`);
        console.log(`- **💰 ASA Unit Economics**: CPT $${econ.inputs.cpt_usd} (CR ${econ.inputs.tap_to_install_pct}%) -> Download CPA **$${econ.inputs.cpa_download_usd}** | Paid CAC **$${econ.outputs.paid_user_cac_usd}** vs Net LTV **$${econ.inputs.net_ltv_usd}** -> ROAS **${econ.outputs.roas_multiple}x** | Breakeven CPT **$${econ.outputs.breakeven_cpt_usd}** (3x Safe **$${econ.outputs.safe_3x_cpt_usd}**)`);
        console.log(`- **📊 Feasibility**: ${econ.outputs.feasibility_label}`);
      } else {
        console.log(JSON.stringify(payload, null, 2));
      }
      return;
    }

    throw new Error(`Unknown command '${cmd}'. Run 'npm run shipfast -- help'.`);
  } finally {
    db.close();
  }
}

main().catch((err) => {
  console.error(JSON.stringify({ ok: false, error: err?.message || String(err) }));
  process.exit(1);
});
