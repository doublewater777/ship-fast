#!/usr/bin/env node
/**
 * ShipFast Venture Terminal — Official Apple Ads (`Search Popularity 1–100`) Sync CLI
 *
 * Reads credentials from `.env` + `./secrets/asa-private-key.pem`, fetches 100% official
 * Apple Ads Platform API v1 Search Popularity scores, updates BOTH `data/radar.sqlite` AND
 * local Miniflare D1 (`.wrangler/state/v3/d1`), and optionally pushes updates to live Cloudflare!
 *
 * Usage:
 *   npm run radar:asa
 *   node scripts/sync_asa_popularity.mjs --country US --push-url https://ship-fast-radar.<subdomain>.workers.dev
 */

import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import {
  ASA_CONSUMER_GENRES,
  syncOfficialAsaPopularityToD1,
  validateAsaCredentials,
} from "../src/lib/asa-client.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

function loadDotEnv(envPath) {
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

function ensureSqliteColumns(db) {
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
  ]) {
    if (!ktCols.has(col)) {
      db.exec(`ALTER TABLE keyword_tasks ADD COLUMN ${col} ${typ}`);
    }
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
  let pushUrl = "";
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--country" && args[i + 1]) country = args[++i];
    if (args[i] === "--push-url" && args[i + 1]) pushUrl = args[++i];
  }

  const secretsDir = path.join(REPO_ROOT, "secrets");
  fs.mkdirSync(secretsDir, { recursive: true });

  const fileEnv = loadDotEnv(path.join(REPO_ROOT, ".env"));
  const merged = { ...fileEnv, ...process.env };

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
    privateKeyPem,
  };

  const check = validateAsaCredentials(creds);
  if (!check.valid) {
    console.error("\n❌ 尚未检测到真实的 Apple Ads API 证书配置：");
    for (const item of check.missing) {
      console.error(`   - 缺少或仍为占位符: ${item}`);
    }
    console.error(
      `\n👉 请将私钥文件放到: ${resolvedKeyPath}\n   并在 ${path.join(REPO_ROOT, ".env")} 中填入真实的 ASA_CLIENT_ID / ASA_TEAM_ID / ASA_KEY_ID（ASA_ORG_ID 可留空自动识别），然后重新运行: npm run radar:asa\n`
    );
    process.exit(2);
  }

  const sqlitePath = path.join(REPO_ROOT, "data", "radar.sqlite");
  if (!fs.existsSync(sqlitePath)) {
    console.error(`❌ Local SQLite not found at ${sqlitePath}`);
    process.exit(1);
  }

  console.log("=== [1/2] Connecting to Apple Ads Platform API v1 (OAuth2 ES256) ===");
  const db = new DatabaseSync(sqlitePath);
  ensureSqliteColumns(db);
  const env = { DEFAULT_COUNTRY: country, DB: wrapSqliteAsD1(db) };

  const verbose = args.includes("--verbose");
  const summary = await syncOfficialAsaPopularityToD1(env, creds, {
    country,
    genres: ASA_CONSUMER_GENRES,
    fetchSuggestionsForSeeds: true,
    verbose,
  });
  db.close();
  console.log("✅ Local radar.sqlite updated with Official Apple Ads Search Popularity:");
  console.log(JSON.stringify(summary, null, 2));

  // Mirror into local Miniflare D1 SQLite if present so `npm run dev` reflects it immediately
  const mfDir = path.join(
    REPO_ROOT,
    ".wrangler/state/v3/d1/miniflare-D1DatabaseObject"
  );
  if (fs.existsSync(mfDir)) {
    const mfFile = fs.readdirSync(mfDir).find((f) => f.endsWith(".sqlite"));
    if (mfFile) {
      const srcDb = new DatabaseSync(sqlitePath, { readOnly: true });
      const dstDb = new DatabaseSync(path.join(mfDir, mfFile));
      ensureSqliteColumns(dstDb);

      const updatedTasks = srcDb
        .prepare(
          "SELECT keyword, country, asa_popularity, asa_popularity_in_genre, asa_rank_in_genre, asa_genre, asa_popularity_source, asa_fetched_at FROM keyword_tasks WHERE asa_popularity IS NOT NULL"
        )
        .all();
      const upStmt = dstDb.prepare(
        "UPDATE keyword_tasks SET asa_popularity = ?, asa_popularity_in_genre = ?, asa_rank_in_genre = ?, asa_genre = ?, asa_popularity_source = ?, asa_fetched_at = ? WHERE keyword = ? AND country = ?"
      );
      for (const r of updatedTasks) {
        upStmt.run(
          r.asa_popularity,
          r.asa_popularity_in_genre,
          r.asa_rank_in_genre,
          r.asa_genre,
          r.asa_popularity_source,
          r.asa_fetched_at,
          r.keyword,
          r.country
        );
      }
      srcDb.close();
      dstDb.close();
      console.log(`✅ Synced ${updatedTasks.length} official ASA scores into local Miniflare D1.`);
    }
  }

  if (pushUrl) {
    console.log(`=== [2/2] Pushing Official ASA Scores -> ${pushUrl} ===`);
    const srcDb = new DatabaseSync(sqlitePath, { readOnly: true });
    const rows = srcDb
      .prepare(
        "SELECT * FROM keyword_tasks WHERE country = ? AND asa_popularity IS NOT NULL"
      )
      .all(country.toUpperCase());
    srcDb.close();
    if (rows.length > 0) {
      const resp = await fetch(`${pushUrl.replace(/\/$/, "")}/api/sync/batch`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(merged.RADAR_ADMIN_TOKEN
            ? { Authorization: `Bearer ${merged.RADAR_ADMIN_TOKEN}` }
            : {}),
        },
        body: JSON.stringify({ table: "keyword_tasks", rows }),
      });
      console.log(`   Remote sync HTTP ${resp.status}`);
    }
  }
}

main().catch((err) => {
  console.error("❌ ASA Sync Error:", err?.message || err);
  process.exit(1);
});
