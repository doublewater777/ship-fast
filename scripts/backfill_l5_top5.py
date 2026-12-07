#!/usr/bin/env python3
"""
Batch Backfill L5 Rich Store Data (IAP Subscription Tiers, Subtitles & 1–5★ Histograms)
for Top Competitors across DONE Opportunities, then Sync Local & Remote Cloudflare D1.

Usage:
  python3 scripts/backfill_l5_top5.py --asa-only --top-n 6 --export-d1-sql /tmp/l5_d1_delta
  python3 scripts/backfill_l5_top5.py --keywords "decibel meter,passport photo,video compressor"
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
import urllib.parse
from typing import Any, Dict, List, Optional, Tuple

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from radar.db import RadarDB  # noqa: E402
from radar.sources import (  # noqa: E402
    CATALOG_EXTEND_FIELDS,
    CATALOG_INCLUDE_RELATIONS,
    RateLimitHTTPError,
    _http_get,
    _parse_amp_catalog_item,
    fetch_single_app_ssr,
    get_amp_bearer_token,
)


def select_target_apps(
    db: RadarDB,
    country: str = "US",
    min_score: float = 0.0,
    top_keywords: Optional[int] = None,
    top_n_per_kw: int = 5,
    force: bool = False,
    limit_apps: Optional[int] = None,
    asa_only: bool = False,
    keywords_filter: Optional[List[str]] = None,
) -> Tuple[int, List[Dict[str, Any]]]:
    """Return `(matched_keyword_count, deduplicated_target_app_dicts)` ordered by ASA SP or opportunity score."""
    cc = country.upper()
    kt_cols = {
        r["name"] for r in db.conn.execute("PRAGMA table_info(keyword_tasks)").fetchall()
    }
    has_asa_col = "asa_popularity" in kt_cols

    where_clauses = ["country = ?", "stage = 'DONE'", "COALESCE(opportunity_score, 0) >= ?"]
    params: List[Any] = [cc, float(min_score)]

    if asa_only:
        if not has_asa_col:
            return 0, []
        where_clauses.append("asa_popularity IS NOT NULL")

    if keywords_filter:
        cleaned_kws = [k.strip().lower() for k in keywords_filter if k.strip()]
        if cleaned_kws:
            ph = ", ".join(["?"] * len(cleaned_kws))
            where_clauses.append(f"LOWER(keyword) IN ({ph})")
            params.extend(cleaned_kws)

    order_clause = (
        "asa_popularity DESC, opportunity_score DESC, seed_order ASC"
        if (asa_only and has_asa_col)
        else "opportunity_score DESC, seed_order ASC"
    )
    asa_sel = "asa_popularity" if has_asa_col else "NULL AS asa_popularity"
    kw_sql = f"""
        SELECT keyword, opportunity_score, {asa_sel}
        FROM keyword_tasks
        WHERE {' AND '.join(where_clauses)}
        ORDER BY {order_clause}
    """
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
                and (
                    ar["subtitle"] is not None
                    or ar["rating_histogram_json"] is not None
                    or ar["iap_tiers_json"] not in (None, "", "[]")
                )
            )
            if not force and already_complete:
                continue

            targets.append(
                {
                    "app_id": aid,
                    "name": ar["name"] or aid,
                    "first_keyword": kw,
                    "first_kw_score": round(float(kr["opportunity_score"] or 0.0), 1),
                    "asa_popularity": kr["asa_popularity"],
                }
            )
            if limit_apps is not None and len(targets) >= int(limit_apps):
                return len(kw_rows), targets

    return len(kw_rows), targets


def archive_raw_web_gzip(
    cache_root: str, country: str, app_id: str, raw_web: Any
) -> Optional[str]:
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


def export_enriched_apps_d1_sql(
    db: RadarDB, app_ids: List[str], country: str, out_dir: str
) -> List[str]:
    """Write <70KB Cloudflare D1 SQL delta chunks for newly L5-enriched apps & app_relations."""
    from scripts.export_to_cloudflare import SqlChunkWriter, _sql_lit

    clean_ids = sorted({str(a).strip() for a in app_ids if str(a).strip()})
    if not clean_ids:
        return []
    cc = country.upper()
    writer = SqlChunkWriter(out_dir)

    app_cols = [
        "app_id", "country", "bundle_id", "name", "censored_name", "subtitle",
        "promotional_text", "artist_id", "seller_name", "artist_name",
        "artist_view_url", "seller_url", "support_url", "privacy_policy_url",
        "primary_genre", "primary_genre_id", "genres_json", "genre_ids_json",
        "download_price", "formatted_price", "currency", "rating", "rating_count",
        "current_version_rating", "current_version_rating_count", "release_date",
        "age_days", "last_updated", "days_since_update", "version",
        "minimum_os_version", "file_size_bytes", "content_advisory_rating",
        "advisories_json", "supported_devices_json", "features_json",
        "is_game_center_enabled", "is_vpp_licensed", "artwork_palette_json",
        "icon_url_60", "icon_url_100", "icon_url_512", "screenshot_urls_json",
        "ipad_screenshot_urls_json", "appletv_screenshot_urls_json",
        "video_previews_json", "description", "release_notes", "chart_summary",
        "languages_json", "language_count", "missing_tier1_locales_json",
        "store_url", "has_iap_badge", "iap_tiers_json", "chart_position_json",
        "version_history_json", "privacy_types_json", "rating_histogram_json",
        "similar_apps_json", "more_by_developer_json", "in_app_events_json",
        "editorial_items_json", "featured_reviews_json", "capabilities_json",
        "written_reviews_last_30d", "est_monthly_written_reviews",
        "low_star_sample_count", "best_chart_rank", "best_chart_type",
        "has_raw_lookup", "has_raw_chart", "has_raw_web",
        "r2_lookup_key", "r2_chart_key", "r2_web_key",
        "deep_fetched_at", "web_fetched_at", "updated_at",
    ]
    ph = ", ".join(["?"] * len(clean_ids))
    rows = db.conn.execute(
        f"SELECT * FROM apps WHERE country = ? AND app_id IN ({ph})",
        [cc, *clean_ids],
    ).fetchall()
    for r in rows:
        d = dict(r)
        aid = str(d["app_id"])
        r2_lu = f"apps/{cc}/{aid}/lookup.json" if d.get("raw_lookup_json") else None
        r2_ch = f"apps/{cc}/{aid}/chart.json" if d.get("raw_chart_entry_json") else None
        r2_wb = f"apps/{cc}/{aid}/web.json" if d.get("raw_web_json") else None
        d["has_raw_lookup"] = 1 if r2_lu else 0
        d["has_raw_chart"] = 1 if r2_ch else 0
        d["has_raw_web"] = 1 if r2_wb else 0
        d["r2_lookup_key"] = r2_lu
        d["r2_chart_key"] = r2_ch
        d["r2_web_key"] = r2_wb
        vals = ", ".join(_sql_lit(d.get(c)) for c in app_cols)
        writer.add(
            f"INSERT OR REPLACE INTO apps ({', '.join(app_cols)}) VALUES ({vals});"
        )

    rel_cols = [
        "source_app_id", "country", "relation_type", "position",
        "target_app_id", "target_name", "target_subtitle",
        "target_icon_url", "target_store_url", "raw_json", "captured_at",
    ]
    rel_rows = db.conn.execute(
        f"SELECT {', '.join(rel_cols)} FROM app_relations WHERE country = ? AND source_app_id IN ({ph})",
        [cc, *clean_ids],
    ).fetchall()
    for rr in rel_rows:
        vals = ", ".join(_sql_lit(rr[c]) for c in rel_cols)
        writer.add(
            f"INSERT OR REPLACE INTO app_relations ({', '.join(rel_cols)}) VALUES ({vals});"
        )

    writer.flush()
    return writer.files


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
        "--asa-only",
        action="store_true",
        help="Only target DONE tracks that have official Apple Ads Search Popularity (asa_popularity IS NOT NULL)",
    )
    parser.add_argument(
        "--keywords",
        default=None,
        help="Optional comma-separated list of exact keywords to backfill",
    )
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
        "--export-d1-sql",
        default=None,
        help="Optional output directory to write <70KB remote D1 SQL delta chunks for enriched apps",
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
    kw_filter = (
        [k.strip() for k in str(args.keywords).split(",") if k.strip()]
        if args.keywords
        else None
    )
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
            asa_only=args.asa_only,
            keywords_filter=kw_filter,
        )
        print(
            f"=== L5 Rich Store Backfill Plan ({cc}) ===\n"
            f"  Matched DONE keywords : {kw_count}{' (Official ASA SP only)' if args.asa_only else ''}\n"
            f"  Pending Top-{args.top_n} apps    : {len(targets)} deduplicated apps\n"
            f"  Workers / Batch size  : {args.workers} threads / {args.batch_size} apps per commit",
            flush=True,
        )

        if args.dry_run:
            for sample in targets[:18]:
                sp_tag = f"SP {sample['asa_popularity']}, " if sample.get("asa_popularity") else ""
                print(
                    f"  [Sample] id={sample['app_id']} | {sample['name']} "
                    f"(from '{sample['first_keyword']}', {sp_tag}{sample['first_kw_score']} pts)"
                )
            return 0

        if not targets:
            print("All target apps are already L5-enriched! Syncing local D1...", flush=True)
            if not args.no_sync_d1:
                sync_local_d1()
            return 0

        t0 = time.time()
        token = os.environ.get("APPLE_AMP_TOKEN")
        if token:
            print("  [Engine] AMP Media API Bearer token configured -> 15-app batch mode active", flush=True)
        else:
            print(
                f"  [Engine] Using direct concurrent Apple MZStore US JSON mode ({args.workers} workers)",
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
        enriched_ids: List[str] = []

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

            needs_ssr_ids = [
                aid
                for aid in batch_ids
                if aid not in batch_results
                or (
                    batch_results[aid].get("has_iap_badge")
                    and not batch_results[aid].get("iap_tiers")
                )
            ]
            if needs_ssr_ids and not stop[0]:
                rate_limited = False
                with concurrent.futures.ThreadPoolExecutor(
                    max_workers=max(1, int(args.workers))
                ) as pool:
                    fut_map = {
                        pool.submit(
                            fetch_single_app_ssr, aid, cc.lower(), True, 16.0
                        ): aid
                        for aid in needs_ssr_ids
                    }
                    for fut in concurrent.futures.as_completed(fut_map):
                        aid = fut_map[fut]
                        try:
                            res = fut.result()
                            if res is not None:
                                if aid in batch_results:
                                    if res.get("iap_tiers"):
                                        batch_results[aid]["iap_tiers"] = res["iap_tiers"]
                                        batch_results[aid]["has_iap_badge"] = True
                                    if not batch_results[aid].get("subtitle") and res.get("subtitle"):
                                        batch_results[aid]["subtitle"] = res["subtitle"]
                                else:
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
                    rich = {
                        **rich,
                        "raw_web": {"archived_gzip": gz_key} if gz_key else None,
                    }

                db.save_web_enrichment(aid, cc, rich)
                enriched_ids.append(aid)
                stats["enriched"] += 1
                if rich.get("subtitle"):
                    stats["with_subtitle"] += 1
                if rich.get("iap_tiers"):
                    stats["with_iap"] += 1
                if rich.get("rating_histogram"):
                    stats["with_histogram"] += 1

                if not sample_note and rich.get("iap_tiers"):
                    iaps_n = len(rich.get("iap_tiers") or [])
                    top_tier = rich["iap_tiers"][0]
                    sample_note = f" | e.g. {t['name'][:18]}: iaps={iaps_n} ({top_tier.get('title','')[:16]} {top_tier.get('price','')})"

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

        if args.export_d1_sql and enriched_ids:
            sql_files = export_enriched_apps_d1_sql(
                db, enriched_ids, cc, str(args.export_d1_sql)
            )
            print(
                f"  Exported D1 SQL Delta: {len(sql_files)} chunk(s) -> {args.export_d1_sql}",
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
