#!/usr/bin/env bash
# ShipFast Opportunity Radar — One-Click Sync & Deploy (TanStack Start + Cloudflare D1 + Optional R2)
#
# Usage:
#   bash scripts/sync_to_cloudflare.sh --local    # Seed local Miniflare D1 (<2s) for `npm run dev`
#   bash scripts/sync_to_cloudflare.sh --remote   # Auto-bind your Cloudflare account's D1, fast-import & deploy

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

MODE="--local"
if [[ "${1:-}" == "--remote" ]]; then
  MODE="--remote"
fi

DB_NAME="ship-fast-radar-db"
R2_BUCKET="ship-fast-radar-raw"
EXPORT_DIR="data/cloudflare_export"

if [[ "$MODE" == "--local" ]]; then
  echo "=== [1/2] Exporting latest data/radar.sqlite -> D1 SQL chunks ==="
  python3 scripts/export_to_cloudflare.py --out-dir "$EXPORT_DIR" --skip-r2-files
  echo "=== [2/2] Seeding Local Miniflare D1 SQLite directly (<2s) ==="
  python3 scripts/seed_local_miniflare_d1.py
  echo "=== Local Sync Complete! Refresh http://localhost:5173 ==="
  exit 0
fi

echo "=== [1/5] Ensuring Remote Cloudflare D1 ($DB_NAME) Matches Your Logged-In Account ==="
DB_ID="$(npx wrangler d1 list --json 2>/dev/null | python3 -c 'import json,sys; raw=sys.stdin.read(); i=raw.find("["); d=json.loads(raw[i:]) if i>=0 else []; m=[x["uuid"] for x in d if isinstance(x,dict) and x.get("name")=="ship-fast-radar-db"]; print(m[0] if m else "")' || true)"

if [[ -z "$DB_ID" ]]; then
  echo "   Creating D1 database '$DB_NAME' in your Cloudflare account..."
  npx wrangler d1 create "$DB_NAME" || true
  DB_ID="$(npx wrangler d1 list --json 2>/dev/null | python3 -c 'import json,sys; raw=sys.stdin.read(); i=raw.find("["); d=json.loads(raw[i:]) if i>=0 else []; m=[x["uuid"] for x in d if isinstance(x,dict) and x.get("name")=="ship-fast-radar-db"]; print(m[0] if m else "")' || true)"
fi

if [[ -n "$DB_ID" ]]; then
  DB_ID="$DB_ID" python3 -c '
import os, re
p = "wrangler.toml"
db_id = os.environ["DB_ID"]
txt = open(p, encoding="utf-8").read()
if re.search(r"database_id\s*=\s*\"[^\"]+\"", txt):
    new_txt = re.sub(r"database_id\s*=\s*\"[^\"]+\"", f"database_id = \"{db_id}\"", txt, count=1)
else:
    new_txt = txt.replace("database_name = \"ship-fast-radar-db\"", f"database_name = \"ship-fast-radar-db\"\ndatabase_id = \"{db_id}\"")
open(p, "w", encoding="utf-8").write(new_txt)
'
  echo "   ✓ Bound wrangler.toml database_id = $DB_ID"
fi

echo "=== [2/5] Building TanStack Start + shadcn/ui App (SSR + Client Assets) ==="
npm run build

echo "=== [3/5] Applying D1 Schema Migrations 0001 + 0002 + 0003 (--remote) ==="
npx wrangler d1 migrations apply "$DB_NAME" --remote

echo "=== [4/5] Exporting Lossless SQLite -> Fast ~1.6MB Mega-Batches & Importing (4x Parallel) ==="
python3 scripts/export_to_cloudflare.py --out-dir "$EXPORT_DIR" --skip-r2-files
python3 scripts/seed_local_miniflare_d1.py
node scripts/prebuild_r2_snapshots.mjs US "$EXPORT_DIR/r2_objects"

python3 -c '
import glob, os
from scripts.run_100x_l5_and_deploy import build_mega_sql_batches
chunks = sorted(glob.glob("data/cloudflare_export/d1_chunks/chunk_*.sql"))
megas = build_mega_sql_batches(chunks, max_bytes=1_600_000)
print(f"   Prepared {len(megas)} mega-batches from {len(chunks)} chunks")
'

ls -1 "$EXPORT_DIR/d1_mega_batches/"mega_*.sql | xargs -P 4 -I {} npx wrangler d1 execute "$DB_NAME" --remote --yes --file="{}" >/dev/null

if grep -q "^[[:space:]]*\[\[r2_buckets\]\]" wrangler.toml; then
  echo "   R2 binding enabled in wrangler.toml -> uploading R2 Zero-D1-Read Snapshots..."
  npx wrangler r2 bucket create "$R2_BUCKET" 2>/dev/null || true
  for sf in "$EXPORT_DIR/r2_objects/_snapshots/v1/"*.json; do
    [[ -f "$sf" ]] || continue
    npx wrangler r2 object put "$R2_BUCKET/_snapshots/v1/$(basename "$sf")" --file="$sf" --content-type="application/json" --remote >/dev/null
  done
else
  echo "   ℹ R2 binding optional/commented in wrangler.toml -> using D1 Covering Indexes + Isolate/Edge Cache"
fi

echo "=== [5/5] Deploying TanStack Start App to Cloudflare Workers ==="
npx wrangler deploy
