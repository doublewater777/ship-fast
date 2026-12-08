#!/usr/bin/env node
/**
 * ShipFast Venture Terminal — Official Apple Ads V5 Sync CLI
 * (15-Month Historical Trends + US/GB/DE/JP Multi-Country Official Search Popularity)
 *
 * Cold/Hot Split Architecture:
 *  - Cold Warehouse (`data/radar.sqlite` -> `asa_term_history`): archives every raw monthly
 *    genre Top-500 row across 15 months and 4 Tier-1 countries (`US,GB,DE,JP`) with zero overwrite.
 *  - Hot Edge Columns (`keyword_tasks.asa_trend_json` & `asa_multi_country_json`): pre-aggregates
 *    15-month trend curves, slope classification (`accelerating` / `evergreen` / `seasonal` / `declining`),
 *    and 4-country official SP vectors onto ~350 `keyword_tasks` rows so Cloudflare D1 Free Tier
 *    writes stay < 0.4% of daily quota and page loads incur 0 extra D1 row reads!
 *
 * Usage:
 *   npm run radar:asa
 *   node scripts/sync_asa_popularity.mjs --months 15 --countries US,GB,DE,JP --push
 */

import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import {
  ASA_CONSUMER_GENRES,
  ASA_TIER1_COUNTRIES,
  syncOfficialAsaPopularityToD1,
  validateAsaCredentials,
} from "../src/lib/asa-client.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

export function loadDotEnv(envPath) {
  if (!fs.existsSync(envPath)) return {};
  const out = {};
  for (const rawLine of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const idx = line.indexOf("=");
    const k = line.slice(0, idx).trim();
    let v = line.slice(idx + 1).trim();
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    ) {
      v = v.slice(1, -1);
    }
    out[k] = v;
  }
  return out;
}

export function ensureV5SqliteSchema(db) {
  const ktCols = new Set(
    db
      .prepare("PRAGMA table_info(keyword_tasks)")
      .all()
      .map((r) => r.name)
  );
  for (const [col, typ] of [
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
    if (!ktCols.has(col)) {
      db.exec(`ALTER TABLE keyword_tasks ADD COLUMN ${col} ${typ}`);
    }
  }

  const appCols = new Set(
    db
      .prepare("PRAGMA table_info(apps)")
      .all()
      .map((r) => r.name)
  );
  if (!appCols.has("cross_platform_json")) {
    db.exec("ALTER TABLE apps ADD COLUMN cross_platform_json TEXT");
  }

  const khCols = new Set(
    db
      .prepare("PRAGMA table_info(keyword_hints)")
      .all()
      .map((r) => r.name)
  );
  if (!khCols.has("asa_popularity")) {
    db.exec("ALTER TABLE keyword_hints ADD COLUMN asa_popularity INTEGER");
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS asa_search_terms (
      country TEXT NOT NULL,
      genre TEXT NOT NULL,
      search_term TEXT NOT NULL,
      popularity_1_100 INTEGER NOT NULL,
      popularity_in_genre INTEGER,
      rank_in_genre INTEGER,
      popularity_1_5 INTEGER,
      period_start TEXT,
      raw_json TEXT,
      captured_at TEXT NOT NULL,
      PRIMARY KEY (country, genre, search_term)
    );
    CREATE INDEX IF NOT EXISTS idx_asa_terms_term ON asa_search_terms (country, search_term);
    CREATE INDEX IF NOT EXISTS idx_kt_asa_pop ON keyword_tasks (country, asa_popularity DESC);

    CREATE TABLE IF NOT EXISTS asa_term_history (
      country TEXT NOT NULL,
      genre TEXT NOT NULL,
      search_term TEXT NOT NULL,
      granularity TEXT NOT NULL DEFAULT 'MONTHLY',
      period_start TEXT NOT NULL,
      popularity_1_100 INTEGER NOT NULL,
      popularity_in_genre INTEGER,
      rank_in_genre INTEGER,
      raw_json TEXT,
      captured_at TEXT NOT NULL,
      PRIMARY KEY (country, genre, search_term, granularity, period_start)
    );
    CREATE INDEX IF NOT EXISTS idx_asa_hist_lookup
      ON asa_term_history (country, search_term, granularity, period_start ASC);
  `);
}

function wrapSqliteAsD1(db) {
  return {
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
  };
}

async function main() {
  const args = process.argv.slice(2);
  let country = "US";
  let countries = [...ASA_TIER1_COUNTRIES];
  let historyMonths = 15;
  let pushUrl = "";
  let shouldPush = args.includes("--push");

  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--country" && args[i + 1]) country = args[++i].toUpperCase();
    if (args[i] === "--countries" && args[i + 1]) {
      countries = args[++i]
        .split(",")
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);
    }
    if (args[i] === "--months" && args[i + 1]) {
      historyMonths = Math.max(1, Math.min(24, Number(args[++i]) || 15));
    }
    if (args[i] === "--push-url" && args[i + 1]) {
      pushUrl = args[++i];
      shouldPush = true;
    }
  }

  const fileEnv = loadDotEnv(path.join(REPO_ROOT, ".env"));
  const merged = { ...fileEnv, ...process.env };
  if (shouldPush && !pushUrl) {
    pushUrl = merged.RADAR_WORKER_URL || "";
  }

  const keyPathRaw = merged.ASA_PRIVATE_KEY_PATH || "./secrets/asa-private-key.pem";
  const resolvedKeyPath = path.isAbsolute(keyPathRaw)
    ? keyPathRaw
    : path.resolve(REPO_ROOT, keyPathRaw);

  let privateKeyPem = merged.ASA_PRIVATE_KEY || "";
  if (!privateKeyPem && fs.existsSync(resolvedKeyPath)) {
    privateKeyPem = fs.readFileSync(resolvedKeyPath, "utf8");
  }

  const creds = {
    clientId: merged.ASA_CLIENT_ID || "",
    teamId: merged.ASA_TEAM_ID || "",
    keyId: merged.ASA_KEY_ID || "",
    orgId: merged.ASA_ORG_ID || "",
    ownedAdamId: merged.ASA_OWNED_ADAM_ID || "",
    privateKeyPem,
  };

  const check = validateAsaCredentials(creds);
  if (!check.valid) {
    console.error("\n❌ 尚未检测到真实的 Apple Ads API 证书配置：", check.missing.join(", "));
    process.exit(2);
  }

  const sqlitePath = path.join(REPO_ROOT, "data", "radar.sqlite");
  if (!fs.existsSync(sqlitePath)) {
    console.error(`❌ Local SQLite not found at ${sqlitePath}`);
    process.exit(1);
  }

  console.log(
    `=== [1/2] Syncing Apple Ads Official Popularity (${countries.join("/")} · ${historyMonths}-Month History) ===`
  );
  const db = new DatabaseSync(sqlitePath);
  ensureV5SqliteSchema(db);

  const histBuffer = [];
  const flushHistoryBuffer = () => {
    if (histBuffer.length === 0) return;
    db.exec("BEGIN IMMEDIATE");
    try {
      const ins = db.prepare(`
        INSERT OR REPLACE INTO asa_term_history (
          country, genre, search_term, granularity, period_start,
          popularity_1_100, popularity_in_genre, rank_in_genre, raw_json, captured_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const r of histBuffer) {
        ins.run(
          r.country,
          r.genre,
          r.search_term,
          r.granularity,
          r.period_start,
          r.popularity_1_100,
          r.popularity_in_genre,
          r.rank_in_genre,
          r.raw_json,
          r.captured_at
        );
      }
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    histBuffer.length = 0;
  };

  const env = { DEFAULT_COUNTRY: country, DB: wrapSqliteAsD1(db) };
  const verbose = args.includes("--verbose");

  const summary = await syncOfficialAsaPopularityToD1(env, creds, {
    country,
    countries,
    genres: ASA_CONSUMER_GENRES,
    historyMonths,
    ownedAdamId: creds.ownedAdamId,
    fetchSuggestionsForSeeds: Boolean(creds.ownedAdamId),
    onHistoryRow: (row) => {
      histBuffer.push(row);
      if (histBuffer.length >= 2500) flushHistoryBuffer();
    },
    verbose,
  });
  flushHistoryBuffer();
  db.close();

  console.log("✅ Local radar.sqlite updated (Cold History + Hot Aggregated Trends & 4-Country SP):");
  console.log(JSON.stringify(summary, null, 2));

  // Mirror into local Miniflare D1 SQLite if present
  const mfDir = path.join(
    REPO_ROOT,
    ".wrangler/state/v3/d1/miniflare-D1DatabaseObject"
  );
  if (fs.existsSync(mfDir)) {
    const mfFile = fs.readdirSync(mfDir).find((f) => f.endsWith(".sqlite"));
    if (mfFile) {
      const srcDb = new DatabaseSync(sqlitePath, { readOnly: true });
      const dstDb = new DatabaseSync(path.join(mfDir, mfFile));
      ensureV5SqliteSchema(dstDb);

      const updatedTasks = srcDb
        .prepare(
          `SELECT keyword, country, asa_popularity, asa_popularity_in_genre,
                  asa_rank_in_genre, asa_genre, asa_popularity_source,
                  asa_trend_json, asa_multi_country_json, asa_fetched_at
           FROM keyword_tasks
           WHERE asa_popularity IS NOT NULL OR asa_multi_country_json IS NOT NULL`
        )
        .all();
      const upStmt = dstDb.prepare(
        `UPDATE keyword_tasks
         SET asa_popularity = ?, asa_popularity_in_genre = ?, asa_rank_in_genre = ?,
             asa_genre = ?, asa_popularity_source = ?, asa_trend_json = ?,
             asa_multi_country_json = ?, asa_fetched_at = ?
         WHERE keyword = ? AND country = ?`
      );
      for (const r of updatedTasks) {
        upStmt.run(
          r.asa_popularity,
          r.asa_popularity_in_genre,
          r.asa_rank_in_genre,
          r.asa_genre,
          r.asa_popularity_source,
          r.asa_trend_json,
          r.asa_multi_country_json,
          r.asa_fetched_at,
          r.keyword,
          r.country
        );
      }
      srcDb.close();
      dstDb.close();
      console.log(`✅ Mirrored ${updatedTasks.length} tracks into local Miniflare D1.`);
    }
  }

  if (shouldPush && pushUrl) {
    console.log(`=== [2/2] Pushing Pre-Aggregated Hot Columns -> ${pushUrl} ===`);
    const srcDb = new DatabaseSync(sqlitePath, { readOnly: true });
    const rows = srcDb
      .prepare(
        "SELECT * FROM keyword_tasks WHERE country = ? AND (asa_popularity IS NOT NULL OR asa_multi_country_json IS NOT NULL)"
      )
      .all(country.toUpperCase());
    srcDb.close();
    for (let i = 0; i < rows.length; i += 40) {
      const batch = rows.slice(i, i + 40);
      const resp = await fetch(`${pushUrl.replace(/\/$/, "")}/api/sync/batch`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(merged.RADAR_ADMIN_TOKEN
            ? { Authorization: `Bearer ${merged.RADAR_ADMIN_TOKEN}` }
            : {}),
        },
        body: JSON.stringify({ table: "keyword_tasks", rows: batch }),
      });
      console.log(`   Batch ${Math.floor(i / 40) + 1}: HTTP ${resp.status} (${batch.length} rows)`);
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error("❌ ASA V5 Sync Error:", err?.message || err);
    process.exit(1);
  });
}
