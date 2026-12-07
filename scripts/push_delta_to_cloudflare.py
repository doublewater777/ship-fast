#!/usr/bin/env python3
"""
Lightweight, zero-dependency incremental delta sync script from local
`data/radar.sqlite` to a live Cloudflare Worker (`POST /api/sync/batch`).

Features:
  - Pure Python 3.9+ stdlib (`sqlite3`, `urllib.request`, `json`) — zero pip installs
  - High-watermark checkpoint (`data/.cf_sync_state.json`) pushes ONLY newly scanned
    or updated keyword tracks, apps, rankings, snapshots, reviews, relations, and
    100% lossless R2 raw Apple JSON payloads (`lookup.json`, `chart.json`, `web.json`,
    `hints.json`, `search.json`)
  - Automatically chunks D1 rows & R2 payloads to stay safely under Worker/D1 limits
  - Supports `--dry-run`, `--since ISO_TS`, `--full`, `--keyword`, and exponential backoff

Usage:
  export RADAR_ADMIN_TOKEN="your-secret-token"
  python3 scripts/push_delta_to_cloudflare.py --url https://ship-fast-radar.<your-subdomain>.workers.dev
"""

from __future__ import annotations

import argparse
import json
import os
import sqlite3
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_DB = os.path.join(REPO_ROOT, "data", "radar.sqlite")
DEFAULT_STATE = os.path.join(REPO_ROOT, "data", ".cf_sync_state.json")

MAX_R2_BATCH_BYTES = 1_500_000  # Keep each Worker POST body <= ~1.5 MB safely

KT_COLS = [
    "keyword", "country", "seed_order", "source_seed", "category", "genre_id",
    "intent_type", "cost_profile", "depth", "hint_rank", "stage", "attempts",
    "last_error", "ranking_source", "result_count", "median_rating_count",
    "parent_median_ratings", "niche_gap_ratio", "clone_stampede_count",
    "is_vibe_coding_crowded", "rising_star_count", "pain_target_count",
    "top5_missing_locale_avg", "max_monthly_reviews", "signal_types_json",
    "opportunity_score", "score_breakdown_json",
    "asa_popularity", "asa_popularity_in_genre", "asa_rank_in_genre",
    "asa_genre", "asa_popularity_source", "asa_fetched_at",
    "has_raw_hints", "has_raw_search", "r2_hints_key", "r2_search_key",
    "updated_at", "completed_at",
]

APP_COLS = [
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

DIRECT_TABLE_SPECS: List[Tuple[str, str, List[str]]] = [
    (
        "keyword_hints",
        "captured_at",
        ["keyword", "country", "rank", "hint_term", "priority", "is_enqueued", "raw_json", "captured_at"],
    ),
    (
        "keyword_app_rankings",
        "captured_at",
        ["keyword", "country", "search_rank", "app_id", "ranking_source", "captured_at"],
    ),
    (
        "app_snapshots",
        "captured_at",
        ["app_id", "country", "snapshot_date", "rating_count", "rating", "best_search_rank", "chart_rank", "chart_type", "captured_at"],
    ),
    (
        "pain_reviews",
        "captured_at",
        ["app_id", "country", "rating", "title", "body", "version", "review_updated", "days_ago", "captured_at"],
    ),
    (
        "app_relations",
        "captured_at",
        ["source_app_id", "country", "relation_type", "position", "target_app_id", "target_name", "target_subtitle", "target_icon_url", "target_store_url", "raw_json", "captured_at"],
    ),
]

APP_REVIEW_COLS = [
    "app_id", "country", "review_id", "author_name", "author_uri",
    "rating", "title", "body", "version", "vote_sum", "vote_count",
    "review_updated", "days_ago", "r2_raw_key", "captured_at",
]


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def load_state(path: str) -> Dict[str, Any]:
    if not os.path.exists(path):
        return {}
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except (OSError, json.JSONDecodeError):
        return {}


def save_state(path: str, data: Dict[str, Any]) -> None:
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)


def _trim_large_str(val: Any, max_bytes: int = 45_000) -> Any:
    if not isinstance(val, str):
        return val
    raw = val.encode("utf-8")
    if len(raw) <= max_bytes:
        return val
    return raw[:max_bytes].decode("utf-8", errors="ignore")


def post_sync_batch(
    endpoint: str,
    payload: Dict[str, Any],
    token: Optional[str],
    timeout: float = 30.0,
    retries: int = 3,
) -> Dict[str, Any]:
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    headers = {
        "Content-Type": "application/json; charset=utf-8",
        "User-Agent": "ship-fast-delta-sync/1.0",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"

    last_err: Optional[Exception] = None
    for attempt in range(retries + 1):
        try:
            req = urllib.request.Request(
                endpoint, data=body, headers=headers, method="POST"
            )
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as http_exc:
            err_body = http_exc.read().decode("utf-8", errors="replace")[:300]
            if http_exc.code in (400, 401, 403):
                raise RuntimeError(f"HTTP {http_exc.code}: {err_body}") from http_exc
            last_err = RuntimeError(f"HTTP {http_exc.code}: {err_body}")
        except Exception as exc:  # noqa: BLE001
            last_err = exc
        if attempt < retries:
            time.sleep(1.5 * (2**attempt))
    raise RuntimeError(f"POST {endpoint} failed after retries: {last_err}") from last_err


def collect_delta(
    conn: sqlite3.Connection,
    since_iso: Optional[str],
    country: str,
    keyword_filter: Optional[str] = None,
    include_r2: bool = True,
) -> Tuple[Dict[str, List[Dict[str, Any]]], List[Dict[str, Any]]]:
    cc = country.upper()
    d1_batches: Dict[str, List[Dict[str, Any]]] = {}
    r2_objects: List[Dict[str, Any]] = []

    # 1. keyword_tasks
    kt_sql = "SELECT * FROM keyword_tasks WHERE country = ?"
    kt_params: List[Any] = [cc]
    if since_iso:
        kt_sql += " AND updated_at > ?"
        kt_params.append(since_iso)
    if keyword_filter:
        kt_sql += " AND LOWER(keyword) = LOWER(?)"
        kt_params.append(keyword_filter.strip())

    kt_out: List[Dict[str, Any]] = []
    for r in conn.execute(kt_sql, kt_params).fetchall():
        d = dict(r)
        slug = urllib.parse.quote(str(d["keyword"]).strip().lower(), safe="")
        r2_hints = f"keywords/{cc}/{slug}/hints.json" if d.get("raw_hints_json") else None
        r2_search = f"keywords/{cc}/{slug}/search.json" if d.get("raw_search_json") else None
        if include_r2 and r2_hints:
            r2_objects.append({"key": r2_hints, "payload": d["raw_hints_json"]})
        if include_r2 and r2_search:
            r2_objects.append({"key": r2_search, "payload": d["raw_search_json"]})
        d["has_raw_hints"] = 1 if r2_hints else 0
        d["has_raw_search"] = 1 if r2_search else 0
        d["r2_hints_key"] = r2_hints
        d["r2_search_key"] = r2_search
        kt_out.append({c: _trim_large_str(d.get(c)) for c in KT_COLS})
    if kt_out:
        d1_batches["keyword_tasks"] = kt_out

    # 2. apps
    if keyword_filter:
        app_sql = """
            SELECT a.* FROM apps a
            JOIN keyword_app_rankings r ON r.app_id = a.app_id AND r.country = a.country
            WHERE a.country = ? AND LOWER(r.keyword) = LOWER(?)
        """
        app_params: List[Any] = [cc, keyword_filter.strip()]
    else:
        app_sql = "SELECT * FROM apps WHERE country = ?"
        app_params = [cc]
        if since_iso:
            app_sql += " AND updated_at > ?"
            app_params.append(since_iso)

    apps_out: List[Dict[str, Any]] = []
    for r in conn.execute(app_sql, app_params).fetchall():
        d = dict(r)
        aid = str(d["app_id"])
        r2_lu = f"apps/{cc}/{aid}/lookup.json" if d.get("raw_lookup_json") else None
        r2_ch = f"apps/{cc}/{aid}/chart.json" if d.get("raw_chart_entry_json") else None
        r2_wb = f"apps/{cc}/{aid}/web.json" if d.get("raw_web_json") else None
        if include_r2:
            if r2_lu:
                r2_objects.append({"key": r2_lu, "payload": d["raw_lookup_json"]})
            if r2_ch:
                r2_objects.append({"key": r2_ch, "payload": d["raw_chart_entry_json"]})
            if r2_wb:
                r2_objects.append({"key": r2_wb, "payload": d["raw_web_json"]})
        d["has_raw_lookup"] = 1 if r2_lu else 0
        d["has_raw_chart"] = 1 if r2_ch else 0
        d["has_raw_web"] = 1 if r2_wb else 0
        d["r2_lookup_key"] = r2_lu
        d["r2_chart_key"] = r2_ch
        d["r2_web_key"] = r2_wb
        apps_out.append({c: _trim_large_str(d.get(c)) for c in APP_COLS})
    if apps_out:
        d1_batches["apps"] = apps_out

    # 3. Direct relational tables
    for tbl, ts_col, cols in DIRECT_TABLE_SPECS:
        t_sql = f"SELECT {', '.join(cols)} FROM {tbl} WHERE country = ?"
        t_params: List[Any] = [cc]
        if since_iso and not keyword_filter:
            t_sql += f" AND {ts_col} > ?"
            t_params.append(since_iso)
        if keyword_filter and "keyword" in cols:
            t_sql += " AND LOWER(keyword) = LOWER(?)"
            t_params.append(keyword_filter.strip())
        elif keyword_filter and tbl in ("pain_reviews", "app_snapshots", "app_relations"):
            continue
        rows = [
            {c: _trim_large_str(r[c]) for c in cols}
            for r in conn.execute(t_sql, t_params).fetchall()
        ]
        if rows:
            d1_batches[tbl] = rows

    # 4. app_reviews
    rev_sql = "SELECT * FROM app_reviews WHERE country = ?"
    rev_params: List[Any] = [cc]
    if since_iso and not keyword_filter:
        rev_sql += " AND captured_at > ?"
        rev_params.append(since_iso)
    elif keyword_filter:
        rev_sql = """
            SELECT ar.* FROM app_reviews ar
            JOIN keyword_app_rankings r ON r.app_id = ar.app_id AND r.country = ar.country
            WHERE ar.country = ? AND LOWER(r.keyword) = LOWER(?)
        """
        rev_params = [cc, keyword_filter.strip()]
    rev_out: List[Dict[str, Any]] = []
    for r in conn.execute(rev_sql, rev_params).fetchall():
        d = dict(r)
        d["r2_raw_key"] = f"apps/{cc}/{d['app_id']}/reviews.json"
        rev_out.append({c: _trim_large_str(d.get(c)) for c in APP_REVIEW_COLS})
    if rev_out:
        d1_batches["app_reviews"] = rev_out

    return d1_batches, r2_objects


def chunk_r2_objects(
    r2_objects: List[Dict[str, Any]], max_bytes: int = MAX_R2_BATCH_BYTES
) -> List[List[Dict[str, Any]]]:
    chunks: List[List[Dict[str, Any]]] = []
    curr: List[Dict[str, Any]] = []
    curr_size = 0
    for obj in r2_objects:
        obj_bytes = len(str(obj.get("payload") or "").encode("utf-8")) + 128
        if curr and (curr_size + obj_bytes) > max_bytes:
            chunks.append(curr)
            curr = []
            curr_size = 0
        curr.append(obj)
        curr_size += obj_bytes
    if curr:
        chunks.append(curr)
    return chunks


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Incremental delta sync from local radar.sqlite to Cloudflare Worker /api/sync/batch"
    )
    parser.add_argument(
        "--url",
        default=os.environ.get("RADAR_WORKER_URL", ""),
        help="Base URL of deployed Cloudflare Worker (or env RADAR_WORKER_URL)",
    )
    parser.add_argument(
        "--token",
        default=os.environ.get("RADAR_ADMIN_TOKEN", ""),
        help="Bearer token matching RADAR_ADMIN_TOKEN secret on Worker",
    )
    parser.add_argument("--db", default=DEFAULT_DB)
    parser.add_argument("--state-file", default=DEFAULT_STATE)
    parser.add_argument("--country", default="US")
    parser.add_argument("--since", default=None, help="Explicit UTC ISO timestamp watermark override")
    parser.add_argument("--full", action="store_true", help="Ignore watermark and push full database")
    parser.add_argument("--keyword", default=None, help="Push only one specific keyword track + its apps")
    parser.add_argument("--batch-size", type=int, default=25, help="D1 rows per POST request")
    parser.add_argument("--skip-r2", action="store_true", help="Sync only structured D1 rows, skip R2 raw JSON")
    parser.add_argument("--dry-run", action="store_true", help="Compute delta summary without sending HTTP requests")
    args = parser.parse_args()

    state = load_state(args.state_file)
    since_iso: Optional[str]
    if args.full or args.keyword:
        since_iso = None
    elif args.since:
        since_iso = args.since
    else:
        since_iso = state.get("last_synced_at")

    conn = sqlite3.connect(args.db)
    conn.row_factory = sqlite3.Row
    try:
        run_started = utc_now_iso()
        d1_batches, r2_objects = collect_delta(
            conn=conn,
            since_iso=since_iso,
            country=args.country,
            keyword_filter=args.keyword,
            include_r2=not args.skip_r2,
        )
    finally:
        conn.close()

    total_d1_rows = sum(len(v) for v in d1_batches.values())
    r2_chunks = chunk_r2_objects(r2_objects)
    summary = {
        "since_watermark": since_iso or "FULL_SYNC",
        "d1_rows_by_table": {k: len(v) for k, v in d1_batches.items()},
        "total_d1_rows": total_d1_rows,
        "r2_raw_objects": len(r2_objects),
        "r2_http_batches": len(r2_chunks),
    }

    if args.dry_run:
        print(json.dumps({"dry_run": True, **summary}, ensure_ascii=False, indent=2))
        return 0

    if not args.url.strip():
        print("Error: --url (or RADAR_WORKER_URL env var) is required unless --dry-run is set.", file=sys.stderr)
        return 2

    if total_d1_rows == 0 and len(r2_objects) == 0:
        print(f"No new local changes since {since_iso}. Already up to date.")
        return 0

    endpoint = args.url.rstrip("/") + "/api/sync/batch"
    bsize = max(1, min(int(args.batch_size), 50))
    pushed_rows = 0
    pushed_r2 = 0

    print(f"=== Pushing Delta to {endpoint} (since={since_iso or 'FULL'}) ===", flush=True)
    for tbl, rows in d1_batches.items():
        for i in range(0, len(rows), bsize):
            chunk = rows[i : i + bsize]
            res = post_sync_batch(
                endpoint, {"table": tbl, "rows": chunk}, token=args.token or None
            )
            pushed_rows += int(res.get("d1_rows_upserted", len(chunk)))
        print(f"   [D1] {tbl}: {len(rows)} rows synced", flush=True)

    for idx, r2_chunk in enumerate(r2_chunks, start=1):
        res = post_sync_batch(
            endpoint, {"r2_objects": r2_chunk}, token=args.token or None
        )
        pushed_r2 += int(res.get("r2_objects_written", len(r2_chunk)))
        if idx % 10 == 0 or idx == len(r2_chunks):
            print(f"   [R2] {idx}/{len(r2_chunks)} payload batches synced ({pushed_r2} objects)", flush=True)

    if not args.keyword:
        save_state(
            args.state_file,
            {
                "last_synced_at": run_started,
                "last_target_url": args.url.rstrip("/"),
                "last_pushed_d1_rows": pushed_rows,
                "last_pushed_r2_objects": pushed_r2,
            },
        )
    print(f"=== Delta Sync Complete: {pushed_rows} D1 rows + {pushed_r2} R2 raw JSON objects ===")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
