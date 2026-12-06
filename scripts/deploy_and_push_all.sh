#!/usr/bin/env bash
# One-shot script for the user's native macOS terminal (uses existing `wrangler login` session):
#   1. Provisions Cloudflare D1 (`ship-fast-radar-db`) & R2 (`ship-fast-radar-raw`)
#   2. Patches `database_id` into `wrangler.toml` & applies remote D1 schema migration
#   3. Builds & deploys the TanStack Start + Glisse Liquid Glass app to Cloudflare Workers
#   4. Pushes ALL 280 keywords, 4,710 apps, reviews, matrix relations & lossless R2 JSONs
#      via high-speed batched `/api/sync/batch`!

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

DB_NAME="ship-fast-radar-db"
R2_BUCKET="ship-fast-radar-raw"

echo "=== [1/4] Verifying Cloudflare Wrangler Login ==="
./node_modules/.bin/wrangler whoami

echo "=== [2/4] Provisioning D1 ($DB_NAME) & R2 ($R2_BUCKET) + Applying Migration ==="
./node_modules/.bin/wrangler d1 create "$DB_NAME" 2>&1 || true
DB_ID="$(./node_modules/.bin/wrangler d1 list --json | python3 -c 'import json,sys; d=json.load(sys.stdin); m=[x["uuid"] for x in d if x.get("name")=="ship-fast-radar-db"]; print(m[0] if m else "")')"
if [[ -z "$DB_ID" ]]; then
  echo "Error: Could not resolve D1 database_id for $DB_NAME" >&2
  exit 1
fi
python3 -c "
p = 'wrangler.toml'
txt = open(p, encoding='utf-8').read()
if 'database_id' not in txt:
    txt = txt.replace('database_name = \"ship-fast-radar-db\"', 'database_name = \"ship-fast-radar-db\"\ndatabase_id = \"$DB_ID\"')
    open(p, 'w', encoding='utf-8').write(txt)
    print('Patched database_id =', '$DB_ID')
"
./node_modules/.bin/wrangler r2 bucket create "$R2_BUCKET" 2>&1 || true
./node_modules/.bin/wrangler d1 migrations apply "$DB_NAME" --remote

echo "=== [3/4] Building & Deploying TanStack Start App to Cloudflare Workers ==="
npm run build
DEPLOY_OUT="$(./node_modules/.bin/wrangler deploy 2>&1 | tee /dev/stderr)"
WORKER_URL="$(printf '%s\n' "$DEPLOY_OUT" | grep -Eo 'https://[a-zA-Z0-9._-]+\.workers\.dev' | head -n 1 || true)"

if [[ -z "$WORKER_URL" ]]; then
  echo "Deployed! Please pass your live Worker URL manually to push data:"
  echo "  python3 scripts/push_delta_to_cloudflare.py --url https://<your-worker-url> --full"
  exit 0
fi

echo "=== [4/4] Pushing Full Lossless SQLite (D1 + R2 Raw JSONs) -> $WORKER_URL ==="
python3 scripts/push_delta_to_cloudflare.py --url "$WORKER_URL" --full

echo ""
echo "🎉 All done! Live Opportunity Radar URL:"
echo "   $WORKER_URL"
echo "   Sample SSR Detail Page: $WORKER_URL/opportunity/car%20maintenance%20tracker"
