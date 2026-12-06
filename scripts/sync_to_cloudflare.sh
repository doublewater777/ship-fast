#!/usr/bin/env bash
# ShipFast Opportunity Radar — One-Click Sync & Deploy (TanStack Start + Cloudflare D1 + R2)
#
# Usage:
#   bash scripts/sync_to_cloudflare.sh --local    # Seed local Miniflare D1 (<2s) for `npm run dev`
#   bash scripts/sync_to_cloudflare.sh --remote   # Provision, migrate, sync D1 + R2 & deploy to Cloudflare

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

echo "=== [1/5] Building TanStack Start + shadcn/ui App (SSR + Client Assets) ==="
npm run build

echo "=== [2/5] Ensuring Remote Cloudflare D1 ($DB_NAME) & R2 ($R2_BUCKET) Exist ==="
if ! grep -q "database_id" wrangler.toml; then
  echo "   Creating / resolving D1 database '$DB_NAME'..."
  npx wrangler d1 create "$DB_NAME" >/tmp/cf_d1_create.txt 2>&1 || true
  DB_ID="$(npx wrangler d1 list --json | python3 -c 'import json,sys; d=json.load(sys.stdin); m=[x["uuid"] for x in d if x.get("name")=="ship-fast-radar-db"]; print(m[0] if m else "")')"
  if [[ -n "$DB_ID" ]]; then
    python3 -c "
p = 'wrangler.toml'
txt = open(p, encoding='utf-8').read()
if 'database_id' not in txt:
    txt = txt.replace('database_name = \"ship-fast-radar-db\"', 'database_name = \"ship-fast-radar-db\"\ndatabase_id = \"$DB_ID\"')
    open(p, 'w', encoding='utf-8').write(txt)
"
    echo "   Patched database_id = $DB_ID into wrangler.toml"
  fi
fi
npx wrangler r2 bucket create "$R2_BUCKET" 2>/dev/null || true

echo "=== [3/5] Applying D1 Schema Migrations (--remote) ==="
npx wrangler d1 migrations apply "$DB_NAME" --remote

echo "=== [4/5] Exporting Lossless SQLite -> D1 <70KB SQL Chunks & R2 Payloads ==="
python3 scripts/export_to_cloudflare.py --out-dir "$EXPORT_DIR"

CHUNK_COUNT=$(ls -1 "$EXPORT_DIR/d1_chunks/"*.sql 2>/dev/null | wc -l | tr -d ' ')
echo "   Importing $CHUNK_COUNT D1 SQL chunks (--remote)..."
IDX=0
for sql_file in "$EXPORT_DIR/d1_chunks/"*.sql; do
  IDX=$((IDX + 1))
  if (( IDX % 10 == 1 || IDX == CHUNK_COUNT )); then
    echo "   [D1 Chunk $IDX/$CHUNK_COUNT] $(basename "$sql_file")"
  fi
  npx wrangler d1 execute "$DB_NAME" --remote --file="$sql_file" >/dev/null
done

echo "   Uploading lossless R2 archives..."
for arc_file in "$EXPORT_DIR/r2_archives/"*; do
  [[ -f "$arc_file" ]] || continue
  arc_name="$(basename "$arc_file")"
  npx wrangler r2 object put "$R2_BUCKET/archives/$arc_name" --file="$arc_file" --remote >/dev/null
done

echo "   Uploading per-app raw JSON objects to R2 ($R2_BUCKET) with 12x concurrency..."
(
  cd "$EXPORT_DIR/r2_objects"
  find . -type f -name "*.json" | sed 's|^\./||' | xargs -P 12 -I {} npx wrangler r2 object put "$R2_BUCKET/{}" --file="{}" --content-type="application/json" --remote >/dev/null
)

echo "=== [5/5] Deploying TanStack Start App to Cloudflare Workers ==="
npx wrangler deploy
