#!/usr/bin/env python3
"""
Batch Backfill L5 Rich Store Data (IAP Subscription Tiers, Subtitles & 1–5★ Histograms)
for Top-5 Competitors across High-Score DONE Opportunities, then Sync Local Cloudflare D1.

Features:
  - Deduplicates Top-N (default 5) ranked competitors across DONE keywords ordered by
    `opportunity_score DESC` (~801 unique apps across all 224 DONE opportunities).
  - Resumable & Ctrl+C safe: automatically skips apps that already have `web_fetched_at`
    (or pass `--force` to re-fetch everything).
  - Dual-engine L5 pipeline:
      1) Batch `amp-api-edge.apps.apple.com` (15 apps/request) when an AMP Bearer token is available;
      2) Concurrent `ThreadPoolExecutor` (`--workers 6`) over `apps.apple.com/us/app/id<id>`
         `<script id="serialized-server-data">` 2.2 MB SSR JSON with automatic rate-limit cooldown.
  - Zero-Discard Storage:
      * Writes structured `iap_tiers_json`, `has_iap_badge`, `subtitle`, `promotional_text`,
        `rating_histogram_json` (1★..5★), `version_history_json`, `privacy_types_json`,
        `similar_apps_json`, `more_by_developer_json`, `featured_reviews_json`, `capabilities_json`,
        and developer/privacy URLs into `data/radar.sqlite`.
      * Archives verbatim `raw_web` JSON compressed into `data/r2_cache/apps/<CC>/<app_id>/web.json.gz`
        (and optionally inline in SQLite with `--inline-raw-web`), keeping `radar.sqlite` fast.
  - Auto-syncs local Miniflare D1 (`.wrangler/state/v3/d1/...`) via `seed_local_miniflare_d1.py`
    so `http://localhost:5173` updates live without restarting `npm run dev`.

Usage:
  python3 scripts/backfill_l5_top5.py                       # Backfill all DONE Top-5 apps + sync D1
  python3 scripts/backfill_l5_top5.py --min-score 60        # Only DONE keywords with score >= 60
  python3 scripts/backfill_l5_top5.py --limit-apps 30       # Quick test batch of 30 apps
  python3 scripts/backfill_l5_top5.py --workers 8 --force   # Re-fetch all with 8 threads
"""

from __future__ import annotations

import argparse
import concurrent.futures
import gzip
import json
import os
import signal
import subprocess
import sys
import time
from typing import Any, Dict, List, Optional, Tuple

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from radar.db import RadarDB  # noqa: E402
from radar.sources import (  # noqa: E402
    RateLimitHTTPError,
    _http_get,
    _parse_amp_catalog_item,
    CATALOG_EXTEND_FIELDS,
    CATALOG_INCLUDE_RELATIONS,
    fetch_single_app_ssr,
    get_amp_bearer_token,
)
import urllib.parse  # noqa: E402


def select_target_apps(
    db: RadarDB,
    country: str = "US",
    min_score: float = 0.0,
    top_keywords: Optional[int] = None,
    top_n_per_kw: int = 5,
    force: bool = False,
    limit_apps: Optional[int] = None,
) -> Tuple[int, List[Dict[str, Any]]]:
    """Return `(matched_keyword_count, deduplicated_target_app_dicts)` ordered by highest opportunity score."""
    cc = country.upper()
    kw_sql = """
        SELECT keyword, opportunity_score
        FROM keyword_tasks
        WHERE country = ? AND stage = 'DONE' AND COALESCE(opportunity_score, 0) >= ?
        ORDER BY opportunity_score DESC, seed_order ASC
    """
    params: List[Any] = [cc, float(min_score)]
    if top_keywords is not None and top_keywords > 0:
        kw_sql += " LIMIT ?"
        params.append(int(top_keywords))

    kw_rows = db.conn.execute(kw_sql, params).fetchall()
    if not kw_rows:
        return 0, []

    targets: List[Dict[str, Any]] = []
    seen_ids = set()

    for kr in kw_rows:
        kw = kr["keyword"]
        app_rows = db.conn.execute(
            """
            SELECT r.search_rank, a.app_id, a.name, a.subtitle,
                   a.iap_tiers_json, a.rating_histogram_json, a.web_fetched_at
            FROM keyword_app_rankings r
            JOIN apps a ON a.app_id = r.app_id AND a.country = r.country
            WHERE r.keyword = ? AND r.country = ? AND r.search_rank <= ?
            ORDER BY r.search_rank ASC
            """,
            (kw, cc, int(top_n_per_kw)),
        ).fetchall()

        for ar in app_rows:
            aid = str(ar["app_id"]).strip()
            if not aid or aid in seen_ids:
                continue
            seen_ids.add(aid)

            already_complete = bool(
                ar["web_fetched_at"]
                and (ar["subtitle"] is not None or ar["rating_histogram_json"] is not None)
            )
            if not force and already_complete:
                continue

            targets.append(
                {
                    "app_id": aid,
                    "name": ar["name"] or aid,
                    "first_keyword": kw,
                    "first_kw_score": round(float(kr["opportunity_score"] or 0.0), 1),
                }
            )
            if limit_apps is not None and len(targets) >= int(limit_apps):
                return len(kw_rows), targets

    return len(kw_rows), targets


def archive_raw_web_gzip(cache_root: str, country: str, app_id: str, raw_web: Any) -> Optional[str]:
    """Persist verbatim 2 MB Apple SSR/Catalog JSON compressed on disk for R2 upload."""
    if raw_web is None:
        return None
    rel_key = f"apps/{country.upper()}/{app_id}/web.json.gz"
    full_path = os.path.join(cache_root, rel_key)
    os.makedirs(os.path.dirname(full_path), exist_ok=True)
    with gzip.open(full_path, "wt", encoding="utf-8") as gz:
        json.dump(raw_web, gz, ensure_ascii=False)
    return rel_key


def try_amp_batch(
    app_ids: List[str], country: str, token: str
) -> Dict[str, Dict[str, Any]]:
    """Fetch up to 15 apps in a single `amp-api-edge.apps.apple.com` request."""
    cc = country.lower()
    out: Dict[str, Dict[str, Any]] = {}
    for extend_val in (
        CATALOG_EXTEND_FIELDS,
        "description,privacyDetails,versionHistory,websiteUrl,supportURLForLanguage,privacyPolicyUrl",
    ):
        params = {
            "ids": ",".join(app_ids),
            "platform": "iphone",
            "additionalPlatforms": "ipad,mac,watch,appletv",
            "l": "en-US",
            "extend": extend_val,
            "include": CATALOG_INCLUDE_RELATIONS,
        }
        amp_url = (
            f"https://amp-api-edge.apps.apple.com/v1/catalog/{cc}/apps?"
            f"{urllib.parse.urlencode(params)}"
        )
        try:
            raw = _http_get(
                amp_url,
                headers={
                    "Authorization": f"Bearer {token}",
                    "Origin": "https://apps.apple.com",
                    "Referer": "https://apps.apple.com/",
                },
                timeout=18.0,
                retries=1,
            )
            payload = json.loads(raw.decode("utf-8", errors="replace"))
        except Exception:  # noqa: BLE001
            payload = None

        if payload and isinstance(payload.get("data"), list):
            for item in payload["data"]:
                if isinstance(item, dict) and item.get("id"):
                    parsed = _parse_amp_catalog_item(item)
                    out[parsed["app_id"]] = parsed
            break
    return out


def sync_local_d1() -> bool:
    seeder = os.path.join(REPO_ROOT, "scripts", "seed_local_miniflare_d1.py")
    if not os.path.exists(seeder):
        return False
    res = subprocess.run([sys.executable, seeder], check=False)
    return res.returncode == 0


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Batch backfill L5 IAP tiers, subtitles & 1–5★ histograms for DONE Top-5 competitors"
    )
    parser.add_argument(
        "--db", default=os.path.join(REPO_ROOT, "data", "radar.sqlite")
    )
    parser.add_argument("--country", default="US")
    parser.add_argument(
        "--min-score",
        type=float,
        default=0.0,
        help="Minimum opportunity_score on DONE keywords (default: 0.0 = all DONE keywords)",
    )
    parser.add_argument(
        "--top-keywords",
        type=int,
        default=None,
        help="Optional cap on number of DONE keywords ordered by score DESC",
    )
    parser.add_argument(
        "--top-n",
        type=int,
        default=5,
        help="Top N competitors per keyword to enrich (default: 5)",
    )
    parser.add_argument(
        "--limit-apps",
        type=int,
        default=None,
        help="Optional cap on total deduplicated apps to process in this run",
    )
    parser.add_argument(
        "--workers",
        type=int,
        default=6,
        help="Concurrent SSR fetch workers when AMP token batching is unavailable (default: 6)",
    )
    parser.add_argument(
        "--batch-size",
        type=int,
        default=15,
        help="Checkpoint commit batch size (default: 15)",
    )
    parser.add_argument(
        "--sync-every",
        type=int,
        default=10,
        help="Sync local Cloudflare D1 every N batches (default: 10, plus final sync)",
    )
    parser.add_argument(
        "--inline-raw-web",
        action="store_true",
        help="Also store uncompressed 2MB raw_web_json inside SQLite (default archives .json.gz to data/r2_cache/)",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Re-fetch apps even if web_fetched_at is already populated",
    )
    parser.add_argument(
        "--no-sync-d1",
        action="store_true",
        help="Skip syncing local Miniflare D1 at completion",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Only print target keyword & deduplicated Top-5 app counts without network calls",
    )
    args = parser.parse_args()

    stop = [False]

    def _handle_sigint(_sig: int, _frame: Any) -> None:
        print("\n[Ctrl+C] Finishing current batch and syncing D1 cleanly...", flush=True)
        stop[0] = True

    signal.signal(signal.SIGINT, _handle_sigint)

    cc = args.country.upper()
    cache_root = os.path.join(REPO_ROOT, "data", "r2_cache")
    db = RadarDB(args.db)

    try:
        kw_count, targets = select_target_apps(
            db,
            country=cc,
            min_score=args.min_score,
            top_keywords=args.top_keywords,
            top_n_per_kw=args.top_n,
            force=args.force,
            limit_apps=args.limit_apps,
        )
        print(
            f"=== L5 Rich Store Backfill Plan ({cc}) ===\n"
            f"  Matched DONE keywords : {kw_count}\n"
            f"  Pending Top-{args.top_n} apps    : {len(targets)} deduplicated apps\n"
            f"  Workers / Batch size  : {args.workers} threads / {args.batch_size} apps per commit",
            flush=True,
        )

        if args.dry_run:
            for sample in targets[:8]:
                print(
                    f"  [Sample] id={sample['app_id']} | {sample['name']} "
                    f"(from '{sample['first_keyword']}', {sample['first_kw_score']} pts)"
                )
            return 0

        if not targets:
            print("All target Top-5 apps are already L5-enriched! Syncing local D1...", flush=True)
            if not args.no_sync_d1:
                sync_local_d1()
            return 0

        t0 = time.time()
        token = os.environ.get("APPLE_AMP_TOKEN") or get_amp_bearer_token()
        if token:
            print("  [Engine] AMP Media API Bearer JWT acquired -> 15-app batch mode active", flush=True)
        else:
            print(
                f"  [Engine] Using direct concurrent Apple SSR JSON mode ({args.workers} workers)",
                flush=True,
            )

        stats = {
            "processed": 0,
            "enriched": 0,
            "with_subtitle": 0,
            "with_iap": 0,
            "with_histogram": 0,
            "errors": 0,
        }

        bsize = max(1, int(args.batch_size))
        total_batches = (len(targets) + bsize - 1) // bsize

        for b_idx in range(total_batches):
            if stop[0]:
                break
            batch = targets[b_idx * bsize : (b_idx + 1) * bsize]
            batch_ids = [t["app_id"] for t in batch]
            batch_results: Dict[str, Dict[str, Any]] = {}

            if token:
                try:
                    batch_results.update(try_amp_batch(batch_ids, cc, token))
                except RateLimitHTTPError:
                    token = None

            missing_ids = [aid for aid in batch_ids if aid not in batch_results]
            if missing_ids and not stop[0]:
                rate_limited = False
                with concurrent.futures.ThreadPoolExecutor(
                    max_workers=max(1, int(args.workers))
                ) as pool:
                    fut_map = {
                        pool.submit(
                            fetch_single_app_ssr, aid, cc.lower(), True, 16.0
                        ): aid
                        for aid in missing_ids
                    }
                    for fut in concurrent.futures.as_completed(fut_map):
                        aid = fut_map[fut]
                        try:
                            res = fut.result()
                            if res is not None:
                                batch_results[aid] = res
                        except RateLimitHTTPError as rl_err:
                            rate_limited = True
                            stats["errors"] += 1
                            print(f"  [RateLimit] {rl_err} -> cooling down 8s", flush=True)
                        except Exception:  # noqa: BLE001
                            stats["errors"] += 1

                if rate_limited and not stop[0]:
                    time.sleep(8.0)

            sample_note = ""
            for t in batch:
                aid = t["app_id"]
                stats["processed"] += 1
                rich = batch_results.get(aid)
                if not rich:
                    continue

                raw_payload = rich.get("raw_web")
                gz_key = archive_raw_web_gzip(cache_root, cc, aid, raw_payload)
                if not args.inline_raw_web:
                    # Store lightweight R2 pointer stub in SQLite to keep radar.sqlite compact,
                    # while full 2 MB JSON is preserved in data/r2_cache/<gz_key>
                    rich = {
                        **rich,
                        "raw_web": {"archived_gzip": gz_key} if gz_key else None,
                    }

                db.save_web_enrichment(aid, cc, rich)
                stats["enriched"] += 1
                if rich.get("subtitle"):
                    stats["with_subtitle"] += 1
                if rich.get("iap_tiers"):
                    stats["with_iap"] += 1
                if rich.get("rating_histogram"):
                    stats["with_histogram"] += 1

                if not sample_note:
                    iaps_n = len(rich.get("iap_tiers") or [])
                    sub_preview = (rich.get("subtitle") or "-")[:28]
                    hist_ok = "✓" if rich.get("rating_histogram") else "-"
                    sample_note = f" | e.g. {t['name'][:20]}: sub='{sub_preview}' iaps={iaps_n} hist={hist_ok}"

            elapsed = time.time() - t0
            rate = stats["processed"] / max(elapsed, 0.1)
            print(
                f"  [Batch {b_idx + 1}/{total_batches}] "
                f"ok={len(batch_results)}/{len(batch)} | "
                f"total={stats['enriched']}/{stats['processed']} "
                f"(sub:{stats['with_subtitle']} iap:{stats['with_iap']} hist:{stats['with_histogram']}) "
                f"| {rate:.1f} apps/s{sample_note}",
                flush=True,
            )

            if (
                not args.no_sync_d1
                and args.sync_every > 0
                and (b_idx + 1) % int(args.sync_every) == 0
                and (b_idx + 1) < total_batches
            ):
                sync_local_d1()

            # Polite micro-pause between concurrent waves
            if not token and not stop[0] and (b_idx + 1) < total_batches:
                time.sleep(0.35)

        elapsed = time.time() - t0
        print(
            f"\n=== L5 Backfill Summary ({elapsed:.1f}s) ===\n"
            f"  Apps Enriched        : {stats['enriched']} / {stats['processed']}\n"
            f"  With Subtitle        : {stats['with_subtitle']}\n"
            f"  With IAP Tiers       : {stats['with_iap']}\n"
            f"  With 1–5★ Histogram  : {stats['with_histogram']}\n"
            f"  R2 Gzip Cache Dir    : {cache_root}",
            flush=True,
        )

        if not args.no_sync_d1:
            print("\n=== Syncing Enriched L5 Data -> Local Cloudflare D1 ===", flush=True)
            sync_local_d1()

        return 0
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
