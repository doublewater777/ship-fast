#!/usr/bin/env node
/**
 * ShipFast Cloudflare Wrangler Wrapper (`scripts/cf_exec.mjs`)
 *
 * Automatically loads `CLOUDFLARE_API_TOKEN` (and `CLOUDFLARE_ACCOUNT_ID` if set)
 * from local `.env` before invoking `npx wrangler ...`, enabling 100% unattended
 * CI / AI-Agent / background deployments without interactive browser login.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

function loadDotEnvInto(targetEnv) {
  const envPath = path.join(REPO_ROOT, ".env");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    const val = line
      .slice(eq + 1)
      .trim()
      .replace(/^['"]|['"]$/g, "");
    if (key && val && !targetEnv[key]) {
      targetEnv[key] = val;
    }
  }
}

const childEnv = { ...process.env };
childEnv.PATH = `/opt/homebrew/bin:/usr/local/bin:${childEnv.PATH || ""}`;
loadDotEnvInto(childEnv);

const wranglerBin = path.join(REPO_ROOT, "node_modules", ".bin", "wrangler");
const args = process.argv.slice(2);
const res = spawnSync(wranglerBin, args, {
  cwd: REPO_ROOT,
  env: childEnv,
  stdio: "inherit",
});
process.exit(res.status ?? 1);
