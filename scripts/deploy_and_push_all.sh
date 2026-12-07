#!/usr/bin/env bash
# ShipFast Venture Terminal — One-Click Production Deploy & High-Speed D1/R2 Sync
# Run in your macOS Terminal (uses your existing `wrangler login` session):
#   bash scripts/deploy_and_push_all.sh

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

DB_NAME="ship-fast-radar-db"
R2_BUCKET="ship-fast-radar-raw"

echo "=== [1/4] Checking Cloudflare Wrangler Auth ==="
./node_modules/.bin/wrangler whoami

echo "=== [2/4] Ensuring Remote D1 ($DB_NAME) & R2 ($R2_BUCKET) + Applying Migrations ==="
./node_modules/.bin/wrangler r2 bucket create "$R2_BUCKET" 2>/dev/null || true
./node_modules/.bin/wrangler d1 migrations apply "$DB_NAME" --remote

echo "=== [3/4] Building & Deploying TanStack Start App to Cloudflare Workers ==="
npm run build
DEPLOY_LOG="$(mktemp)"
./node_modules/.bin/wrangler deploy 2>&1 | tee "$DEPLOY_LOG"
WORKER_URL="$(grep -Eo 'https://[a-zA-Z0-9._-]+\.workers\.dev' "$DEPLOY_LOG" | head -n 1 || true)"
rm -f "$DEPLOY_LOG"

if [[ -z "$WORKER_URL" ]]; then
  echo "Deployed! Pass your Worker URL manually if needed:"
  echo "  python3 scripts/push_delta_to_cloudflare.py --url https://<your-worker-url> --full"
  exit 0
fi

echo "=== [4/4] High-Speed Concurrent Syncing Local SQLite (D1) -> $WORKER_URL ==="
python3 - "$WORKER_URL" <<'PY'
import os, sqlite3, sys
from concurrent.futures import ThreadPoolExecutor, as_completed
sys.path.insert(0, "scripts")
import push_delta_to_cloudflare as p

base_url = sys.argv[1].rstrip("/")
endpoint = base_url + "/api/sync/batch"
token = os.environ.get("RADAR_ADMIN_TOKEN") or None

conn = sqlite3.connect("data/radar.sqlite")
conn.row_factory = sqlite3.Row
d1_batches, _ = p.collect_delta(conn, None, "US", None, include_r2=False)
conn.close()

jobs = []
for tbl, rows in d1_batches.items():
    for i in range(0, len(rows), 50):
        jobs.append((tbl, rows[i:i+50]))

print(f"Syncing {len(jobs)} D1 batches ({sum(len(c) for _, c in jobs)} rows) across 12 threads...")
done = 0
with ThreadPoolExecutor(max_workers=12) as ex:
    futs = [ex.submit(p.post_sync_batch, endpoint, {"table": tbl, "rows": chunk}, token, 30.0, 3) for tbl, chunk in jobs]
    for f in as_completed(futs):
        f.result()
        done += 1
        if done % 80 == 0 or done == len(jobs):
            print(f"  [{done}/{len(jobs)}] batches synced")
PY

echo ""
echo "🎉 ShipFast Venture Terminal Live Online:"
echo "   Dashboard:      $WORKER_URL"
echo "   M&A API:        $WORKER_URL/api/acquisitions?strategy=all"
echo "   Sample Track:   $WORKER_URL/opportunity/car%20maintenance%20tracker"
