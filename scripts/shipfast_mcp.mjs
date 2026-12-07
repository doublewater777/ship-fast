#!/usr/bin/env node
/**
 * ShipFast Opportunity Radar — Local Stdio MCP Server
 *
 * Plug directly into Claude Code, Cursor, Antigravity, or Codex:
 *   {
 *     "mcpServers": {
 *       "shipfast": {
 *         "command": "node",
 *         "args": ["/Users/yangpan/Desktop/dev/ship-fast/scripts/shipfast_mcp.mjs"]
 *       }
 *     }
 *   }
 *
 * Reads local Miniflare D1 or `data/radar.sqlite` with zero network calls and zero npm deps.
 */

import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { handleMcpJsonRpc } from "../src/lib/mcp-server.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

function openLocalD1Env(country = "US") {
  const explicitDb = process.env.SHIPFAST_DB_PATH || "";
  let dbPath = explicitDb && fs.existsSync(explicitDb) ? explicitDb : "";

  if (!dbPath) {
    const mfDir = path.join(
      REPO_ROOT,
      ".wrangler/state/v3/d1/miniflare-D1DatabaseObject"
    );
    if (fs.existsSync(mfDir)) {
      const files = fs
        .readdirSync(mfDir)
        .filter((f) => f.endsWith(".sqlite"))
        .map((f) => {
          const full = path.join(mfDir, f);
          return { full, mtime: fs.statSync(full).mtimeMs };
        })
        .sort((a, b) => b.mtime - a.mtime);
      if (files[0]) dbPath = files[0].full;
    }
  }

  if (!dbPath || !fs.existsSync(dbPath)) {
    dbPath = path.join(REPO_ROOT, "data", "radar.sqlite");
  }
  if (!fs.existsSync(dbPath)) {
    throw new Error(`ShipFast database not found at ${dbPath}`);
  }

  const db = new DatabaseSync(dbPath);
  const env = {
    DEFAULT_COUNTRY: String(country || "US").toUpperCase(),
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
        const out = [];
        for (const s of stmts) out.push(await s.run());
        return out;
      },
    },
  };
  return { db, env };
}

const { db, env } = openLocalD1Env(process.env.DEFAULT_COUNTRY || "US");

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on("line", async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    const msg = JSON.parse(trimmed);
    if (Array.isArray(msg)) {
      const results = [];
      for (const item of msg) {
        const res = await handleMcpJsonRpc(item, env);
        if (res !== null) results.push(res);
      }
      if (results.length > 0) {
        process.stdout.write(JSON.stringify(results) + "\n");
      }
    } else {
      const res = await handleMcpJsonRpc(msg, env);
      if (res !== null) {
        process.stdout.write(JSON.stringify(res) + "\n");
      }
    }
  } catch (err) {
    process.stdout.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: `Parse error: ${err?.message || err}` },
      }) + "\n"
    );
  }
});

rl.on("close", () => {
  try {
    db.close();
  } catch {
    // ignore
  }
  process.exit(0);
});
