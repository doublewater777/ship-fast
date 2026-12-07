#!/usr/bin/env node
/**
 * Prebuild R2 Zero-D1-Read Edge Snapshots (`_snapshots/v1/*.json`)
 *
 * Precomputes the high-frequency dashboard payloads directly from local SQLite
 * into `data/cloudflare_export/r2_objects/_snapshots/v1/` so Cloudflare R2
 * serves cold-start SSR & dashboard queries with 0 D1 row reads!
 */

import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import {
  getAcquisitionTargetsData,
  getAnomaliesData,
  getDeveloperEmpiresData,
  getMoversAndShakersData,
  getOpportunitiesData,
  getStatsData,
} from "../src/lib/radar-service.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

function openLocalEnv(country = "US") {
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
  const db = new DatabaseSync(dbPath);
  return {
    db,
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

async function main() {
  const country = (process.argv[2] || "US").toUpperCase();
  const outRoot =
    process.argv[3] ||
    path.join(REPO_ROOT, "data", "cloudflare_export", "r2_objects");
  const snapDir = path.join(outRoot, "_snapshots", "v1");
  fs.mkdirSync(snapDir, { recursive: true });

  const { db, env } = openLocalEnv(country);
  try {
    const nowIso = new Date().toISOString();
    const [stats, masterOpps, movers30, acqAll, empires, anomalies] = await Promise.all([
      getStatsData(env, country),
      getOpportunitiesData(env, {
        country,
        stage: "SCANNED",
        sort: "score_desc",
      }),
      getMoversAndShakersData(env, { country, days: 30, limit: 80 }),
      getAcquisitionTargetsData(env, { country, strategy: "all", limit: 60 }),
      getDeveloperEmpiresData(env, { country, min_apps: 2, limit: 60 }),
      getAnomaliesData(env, { country, days: 30, limit: 150 }),
    ]);

    const files = {
      [`stats_${country}.json`]: stats,
      [`opps_master_${country}.json`]: masterOpps,
      [`movers_30_${country}.json`]: movers30,
      [`acquisitions_ALL_${country}.json`]: acqAll,
      [`empires_2_${country}.json`]: empires,
      [`anomalies_${country}.json`]: anomalies,
    };

    for (const [fname, data] of Object.entries(files)) {
      const fpath = path.join(snapDir, fname);
      fs.writeFileSync(
        fpath,
        JSON.stringify({ generated_at: nowIso, data }),
        "utf8"
      );
    }
    console.log(
      `✓ Prebuilt ${Object.keys(files).length} R2 zero-D1-read snapshots in ${snapDir}`
    );
  } finally {
    db.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
