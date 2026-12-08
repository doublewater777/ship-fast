#!/usr/bin/env python3
"""
Venture OS P0 — Incremental `updated_at` / `captured_at` CDC Second-Level Sync Engine.

Synchronizes ONLY rows modified after the high-watermark cursor (`data/.cf_sync_state.json`)
from local `data/radar.sqlite` to:
  1. Local Miniflare D1 SQLite (`.wrangler/state/v3/d1/...`) in <0.2s
  2. Remote Cloudflare D1 (`ship-fast-radar-db`) via:
       - `http`: Authenticated `POST /api/sync/batch` (`Authorization: Bearer <RADAR_ADMIN_TOKEN>`,
         immediately invalidating Worker isolate + R2 cache), with automatic fallback to:
       - `wrangler`: Coalesced delta `.sql` executed via `wrangler d1 execute --remote` (~1.8s,
         immune to Cloudflare `*.workers.dev` Bot Fight Mode TLS blocks).

Usage:
  python3 scripts/push_delta_to_cloudflare.py --init-watermark      # Pin cursor to current DB max timestamps
  python3 scripts/push_delta_to_cloudflare.py                       # Push only rows changed since last cursor
  python3 scripts/push_delta_to_cloudflare.py --since 2026-12-07T04:00:00
  python3 scripts/push_delta_to_cloudflare.py --dry-run
"""

from __future__ import annotations

import argparse
import json
import os
import sqlite3
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

DEFAULT_DB = os.path.join(REPO_ROOT, "data", "radar.sqlite")
DEFAULT_STATE = os.path.join(REPO_ROOT, "data", ".cf_sync_state.json")
WRANGLER_BIN = os.path.join(REPO_ROOT, "node_modules", ".bin", "wrangler")
MAX_R2_BATCH_BYTES = 1_500_000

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
    "asa_trend_json", "asa_multi_country_json", "external_signals_json",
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
    "cross_platform_json",
    "deep_fetched_at", "web_fetched_at", "updated_at",
]

DIRECT_TABLE_SPECS: List[Tuple[str, str, List[str]]] = [
    (
        "keyword_hints",
        "captured_at",
        ["keyword", "country", "rank", "hint_term", "priority", "is_enqueued", "asa_popularity", "raw_json", "captured_at"],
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
        "app_price_snapshots",
        "captured_at",
        [
            "app_id", "country", "snapshot_date", "download_price", "has_iap_badge",
            "effective_monthly_usd", "min_sub_usd", "max_sub_usd", "iap_count",
            "iap_fingerprint", "iap_tiers_json", "version", "rating", "rating_count",
            "low_star_30d", "captured_at",
        ],
    ),
    (
        "radar_anomalies",
        "detected_at",
        [
            "anomaly_id", "country", "detected_date", "anomaly_type", "severity",
            "app_id", "app_name", "primary_keyword", "asa_popularity", "headline",
            "detail_json", "metric_before", "metric_after", "delta_value", "detected_at",
        ],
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
    (
        "asa_search_terms",
        "captured_at",
        ["country", "genre", "search_term", "popularity_1_100", "popularity_in_genre", "rank_in_genre", "popularity_1_5", "period_start", "raw_json", "captured_at"],
    ),
]

APP_REVIEW_COLS = [
    "app_id", "country", "review_id", "author_name", "author_uri",
    "rating", "title", "body", "version", "vote_sum", "vote_count",
    "review_updated", "days_ago", "r2_raw_key", "captured_at",
]


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def load_dotenv_dict() -> Dict[str, str]:
    env_path = os.path.join(REPO_ROOT, ".env")
    out: Dict[str, str] = {}
    if not os.path.exists(env_path):
        return out
    for raw in open(env_path, encoding="utf-8"):
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        out[k.strip()] = v.strip().strip("\"'")
    return out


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


def _sql_lit(val: Any) -> str:
    if val is None:
        return "NULL"
    if isinstance(val, bool):
        return "1" if val else "0"
    if isinstance(val, (int, float)):
        return str(val)
    s = str(_trim_large_str(val, 45_000)).replace("'", "''")
    return f"'{s}'"


def compute_table_max_watermarks(conn: sqlite3.Connection, country: str) -> Dict[str, str]:
    cc = country.upper()
    existing_tables = {
        r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
    }
    wm: Dict[str, str] = {}
    pairs = [("keyword_tasks", "updated_at"), ("apps", "updated_at"), ("app_reviews", "captured_at")] + [
        (t, col) for (t, col, _) in DIRECT_TABLE_SPECS
    ]
    for tbl, col in pairs:
        if tbl not in existing_tables:
            continue
        row = conn.execute(f"SELECT MAX({col}) FROM {tbl} WHERE country = ?", (cc,)).fetchone()
        if row and row[0]:
            wm[tbl] = str(row[0])
    return wm


def collect_delta(
    conn: sqlite3.Connection,
    since_iso: Optional[str],
    table_watermarks: Optional[Dict[str, str]],
    country: str,
    keyword_filter: Optional[str] = None,
    include_r2: bool = False,
) -> Tuple[Dict[str, List[Dict[str, Any]]], List[Dict[str, Any]]]:
    cc = country.upper()
    d1_batches: Dict[str, List[Dict[str, Any]]] = {}
    r2_objects: List[Dict[str, Any]] = []
    existing_tables = {
        r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
    }
    twm = table_watermarks or {}

    def _wm_for(tbl: str) -> Optional[str]:
        if keyword_filter:
            return None
        if since_iso:
            return since_iso
        return twm.get(tbl)

    # 1. keyword_tasks
    kt_wm = _wm_for("keyword_tasks")
    kt_sql = "SELECT * FROM keyword_tasks WHERE country = ?"
    kt_params: List[Any] = [cc]
    if kt_wm:
        kt_sql += " AND updated_at > ?"
        kt_params.append(kt_wm)
    if keyword_filter:
        kt_sql += " AND LOWER(keyword) = LOWER(?)"
        kt_params.append(keyword_filter.strip())

    kt_cols_present = {r[1] for r in conn.execute("PRAGMA table_info(keyword_tasks)").fetchall()}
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
        for c in KT_COLS:
            if c not in kt_cols_present and c not in d:
                d[c] = None
        kt_out.append({c: _trim_large_str(d.get(c)) for c in KT_COLS})
    if kt_out:
        d1_batches["keyword_tasks"] = kt_out

    # 2. apps
    app_wm = _wm_for("apps")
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
        if app_wm:
            app_sql += " AND updated_at > ?"
            app_params.append(app_wm)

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
        if tbl not in existing_tables:
            continue
        tbl_cols_present = {r[1] for r in conn.execute(f"PRAGMA table_info({tbl})").fetchall()}
        sel_exprs = [c if c in tbl_cols_present else f"NULL AS {c}" for c in cols]
        t_sql = f"SELECT {', '.join(sel_exprs)} FROM {tbl} WHERE country = ?"
        t_params: List[Any] = [cc]
        t_wm = _wm_for(tbl)
        if t_wm and not keyword_filter:
            t_sql += f" AND {ts_col} > ?"
            t_params.append(t_wm)
        if keyword_filter and "keyword" in cols:
            t_sql += " AND LOWER(keyword) = LOWER(?)"
            t_params.append(keyword_filter.strip())
        elif keyword_filter:
            continue
        rows = [
            {c: _trim_large_str(r[c]) for c in cols}
            for r in conn.execute(t_sql, t_params).fetchall()
        ]
        if rows:
            d1_batches[tbl] = rows

    # 4. app_reviews
    if "app_reviews" in existing_tables:
        rev_wm = _wm_for("app_reviews")
        rev_sql = "SELECT * FROM app_reviews WHERE country = ?"
        rev_params: List[Any] = [cc]
        if rev_wm and not keyword_filter:
            rev_sql += " AND captured_at > ?"
            rev_params.append(rev_wm)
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


def apply_delta_to_local_miniflare(d1_batches: Dict[str, List[Dict[str, Any]]]) -> int:
    from scripts.seed_local_miniflare_d1 import (
        MIGRATION_SQL,
        apply_asa_migration_idempotent,
        discover_target_sqlite_files,
    )

    if not d1_batches:
        return 0
    schema_sql = open(MIGRATION_SQL, encoding="utf-8").read()
    updated_dbs = 0
    for sqlite_path in discover_target_sqlite_files():
        conn = sqlite3.connect(sqlite_path, timeout=30.0)
        try:
            conn.execute("PRAGMA journal_mode = WAL;")
            conn.executescript(schema_sql)
            apply_asa_migration_idempotent(conn)
            conn.execute("BEGIN;")
            for tbl, rows in d1_batches.items():
                if not rows:
                    continue
                cols = list(rows[0].keys())
                ph = ", ".join(["?"] * len(cols))
                tuples = [tuple(r.get(c) for c in cols) for r in rows]
                conn.executemany(
                    f"INSERT OR REPLACE INTO {tbl} ({', '.join(cols)}) VALUES ({ph})",
                    tuples,
                )
            conn.commit()
            conn.execute("PRAGMA wal_checkpoint(PASSIVE);")
            updated_dbs += 1
        finally:
            conn.close()
    return updated_dbs


def post_sync_batch(
    endpoint: str,
    payload: Dict[str, Any],
    token: Optional[str],
    timeout: float = 25.0,
) -> Dict[str, Any]:
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    headers = {
        "Content-Type": "application/json; charset=utf-8",
        "User-Agent": (
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) "
            "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15"
        ),
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"

    req = urllib.request.Request(endpoint, data=body, headers=headers, method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def detect_wrangler_auth_flags() -> List[str]:
    dotenv = load_dotenv_dict()
    home_dir = os.environ.get("HOME", "")
    pref_dir = os.path.join(home_dir, "Library", "Preferences", ".wrangler")
    oauth_cfg = os.path.join(pref_dir, "config", "default.toml")
    if (
        os.environ.get("CLOUDFLARE_API_TOKEN")
        or dotenv.get("CLOUDFLARE_API_TOKEN")
        or os.path.exists(oauth_cfg)
    ):
        return []
    return ["--temporary"]


def push_delta_via_wrangler_d1(d1_batches: Dict[str, List[Dict[str, Any]]]) -> int:
    """Coalesce delta rows into <=1.5MB SQL batch files and execute via Wrangler D1 API."""
    env = os.environ.copy()
    for k, v in load_dotenv_dict().items():
        if k and v and k not in env:
            env[k] = v
    env["PATH"] = f"/opt/homebrew/bin:/usr/local/bin:{env.get('PATH', '')}"
    extra_flags = detect_wrangler_auth_flags()

    env["CI"] = "1"
    run_mig = subprocess.run(
        [
            WRANGLER_BIN,
            "d1",
            "migrations",
            "apply",
            "ship-fast-radar-db",
            "--remote",
            *extra_flags,
        ],
        cwd=REPO_ROOT,
        env=env,
        text=True,
        capture_output=True,
        timeout=45.0,
        check=False,
    )
    _ = run_mig

    stmts: List[str] = ["PRAGMA defer_foreign_keys = true;"]
    total_rows = 0
    for tbl, rows in d1_batches.items():
        for r in rows:
            cols = list(r.keys())
            vals = ", ".join(_sql_lit(r.get(c)) for c in cols)
            stmts.append(
                f"INSERT OR REPLACE INTO {tbl} ({', '.join(cols)}) VALUES ({vals});"
            )
            total_rows += 1

    if total_rows == 0:
        return 0

    batches: List[List[str]] = []
    cur: List[str] = ["PRAGMA defer_foreign_keys = true;"]
    cur_bytes = 40
    for s in stmts[1:]:
        b = len(s.encode("utf-8")) + 1
        if len(cur) > 1 and (cur_bytes + b) > 1_400_000:
            batches.append(cur)
            cur = ["PRAGMA defer_foreign_keys = true;"]
            cur_bytes = 40
        cur.append(s)
        cur_bytes += b
    if len(cur) > 1:
        batches.append(cur)

    for b_lines in batches:
        with tempfile.NamedTemporaryFile(
            mode="w", suffix=".sql", encoding="utf-8", delete=False
        ) as tf:
            tf.write("\n".join(b_lines) + "\n")
            tmp_sql = tf.name
        try:
            res = subprocess.run(
                [
                    WRANGLER_BIN,
                    "d1",
                    "execute",
                    "ship-fast-radar-db",
                    "--remote",
                    "--yes",
                    f"--file={tmp_sql}",
                    *extra_flags,
                ],
                cwd=REPO_ROOT,
                env=env,
                text=True,
                capture_output=True,
                timeout=60.0,
                check=False,
            )
            if res.returncode != 0:
                raise RuntimeError(
                    f"wrangler d1 execute failed: {(res.stderr or res.stdout or '')[:260]}"
                )
        finally:
            if os.path.exists(tmp_sql):
                os.remove(tmp_sql)
    return total_rows


def main() -> int:
    dotenv = load_dotenv_dict()
    parser = argparse.ArgumentParser(
        description="Incremental CDC delta sync from local radar.sqlite to local + remote Cloudflare D1"
    )
    parser.add_argument(
        "--url",
        default=os.environ.get("RADAR_WORKER_URL") or dotenv.get("RADAR_WORKER_URL", ""),
        help="Base URL of deployed Cloudflare Worker (optional; uses Wrangler D1 delta SQL when omitted or blocked)",
    )
    parser.add_argument(
        "--token",
        default=os.environ.get("RADAR_ADMIN_TOKEN") or dotenv.get("RADAR_ADMIN_TOKEN", ""),
        help="Bearer token matching RADAR_ADMIN_TOKEN secret on Worker",
    )
    parser.add_argument(
        "--transport",
        choices=["auto", "http", "wrangler", "local-only"],
        default="auto",
        help="Remote transport mode (default: auto = HTTP Bearer sync with Wrangler D1 delta SQL fallback)",
    )
    parser.add_argument("--db", default=DEFAULT_DB)
    parser.add_argument("--state-file", default=DEFAULT_STATE)
    parser.add_argument("--country", default="US")
    parser.add_argument("--since", default=None, help="Explicit UTC ISO timestamp watermark override")
    parser.add_argument("--full", action="store_true", help="Ignore watermark and push full database")
    parser.add_argument("--init-watermark", action="store_true", help="Pin CDC state cursor to current DB max timestamps without pushing")
    parser.add_argument("--keyword", default=None, help="Push only one specific keyword track + its apps")
    parser.add_argument("--batch-size", type=int, default=30, help="D1 rows per HTTP POST request")
    parser.add_argument("--include-r2", action="store_true", help="Also push raw R2 JSON objects over HTTP")
    parser.add_argument("--dry-run", action="store_true", help="Compute delta summary without pushing")
    args = parser.parse_args()

    t0 = time.time()
    conn = sqlite3.connect(args.db)
    conn.row_factory = sqlite3.Row
    try:
        current_max_wm = compute_table_max_watermarks(conn, args.country)
        if args.init_watermark:
            now_iso = utc_now_iso()
            state_obj = {
                "last_synced_at": now_iso,
                "country": args.country.upper(),
                "table_watermarks": current_max_wm,
                "note": "Initialized baseline CDC watermark",
            }
            save_state(args.state_file, state_obj)
            print(json.dumps({"ok": True, "initialized": True, **state_obj}, ensure_ascii=False, indent=2))
            return 0

        state = load_state(args.state_file)
        since_iso: Optional[str] = None
        table_wm: Optional[Dict[str, str]] = None
        if args.full or args.keyword:
            since_iso = None
            table_wm = None
        elif args.since:
            since_iso = args.since
        else:
            table_wm = state.get("table_watermarks")
            if not table_wm and state.get("last_synced_at"):
                since_iso = state.get("last_synced_at")

        d1_batches, r2_objects = collect_delta(
            conn=conn,
            since_iso=since_iso,
            table_watermarks=table_wm,
            country=args.country,
            keyword_filter=args.keyword,
            include_r2=args.include_r2,
        )
    finally:
        conn.close()

    total_d1_rows = sum(len(v) for v in d1_batches.values())
    summary = {
        "mode": args.transport,
        "watermark_used": since_iso or ("PER_TABLE_CURSOR" if table_wm else "FULL_SYNC"),
        "d1_rows_by_table": {k: len(v) for k, v in d1_batches.items()},
        "total_d1_rows": total_d1_rows,
        "r2_raw_objects": len(r2_objects),
    }

    if args.dry_run:
        print(json.dumps({"dry_run": True, **summary}, ensure_ascii=False, indent=2))
        return 0

    if total_d1_rows == 0 and len(r2_objects) == 0:
        print(
            json.dumps(
                {
                    "ok": True,
                    "up_to_date": True,
                    "elapsed_sec": round(time.time() - t0, 2),
                    **summary,
                },
                ensure_ascii=False,
            )
        )
        return 0

    # 1. Always fast-apply delta to local Miniflare D1 (<0.2s)
    local_dbs = apply_delta_to_local_miniflare(d1_batches)

    remote_pushed = 0
    used_transport = "local-only"
    if args.transport != "local-only":
        tried_http = False
        if args.transport in ("auto", "http") and args.url.strip():
            tried_http = True
            try:
                import concurrent.futures

                endpoint = args.url.rstrip("/") + "/api/sync/batch"
                base_bsize = max(1, min(int(args.batch_size), 200))
                jobs: List[Tuple[str, List[Dict[str, Any]]]] = []
                for tbl, rows in d1_batches.items():
                    tbl_bsize = (
                        min(50, max(30, base_bsize))
                        if tbl == "apps"
                        else max(base_bsize, 150)
                    )
                    for i in range(0, len(rows), tbl_bsize):
                        jobs.append((tbl, rows[i : i + tbl_bsize]))

                def _send_one(job: Tuple[str, List[Dict[str, Any]]]) -> int:
                    t_name, chunk_rows = job
                    for attempt in range(3):
                        try:
                            res = post_sync_batch(
                                endpoint,
                                {"table": t_name, "rows": chunk_rows},
                                token=args.token or None,
                            )
                            return int(res.get("d1_rows_upserted", len(chunk_rows)))
                        except urllib.error.HTTPError as he:
                            if he.code == 401 or attempt == 2:
                                raise
                            time.sleep(0.6 * (attempt + 1))
                        except Exception:
                            if attempt == 2:
                                raise
                            time.sleep(0.6 * (attempt + 1))
                    return 0

                with concurrent.futures.ThreadPoolExecutor(max_workers=10) as pool:
                    for n_up in pool.map(_send_one, jobs):
                        remote_pushed += n_up
                used_transport = "http_bearer"
            except urllib.error.HTTPError as hexc:
                if args.transport == "http" or hexc.code == 401:
                    raise
                remote_pushed = 0
            except Exception:
                if args.transport == "http":
                    raise
                remote_pushed = 0

        if used_transport != "http_bearer" and (
            args.transport == "wrangler"
            or (args.transport == "auto" and (not tried_http or remote_pushed == 0))
        ):
            remote_pushed = push_delta_via_wrangler_d1(d1_batches)
            used_transport = "wrangler_d1_delta_sql"

    if not args.keyword and args.transport != "local-only":
        merged_wm = dict(load_state(args.state_file).get("table_watermarks") or {})
        merged_wm.update(current_max_wm)
        save_state(
            args.state_file,
            {
                "last_synced_at": utc_now_iso(),
                "country": args.country.upper(),
                "last_transport": used_transport,
                "last_pushed_d1_rows": remote_pushed,
                "table_watermarks": merged_wm,
            },
        )

    print(
        json.dumps(
            {
                "ok": True,
                "transport_used": used_transport,
                "local_miniflare_dbs_updated": local_dbs,
                "remote_d1_rows_synced": remote_pushed,
                "elapsed_sec": round(time.time() - t0, 2),
                "d1_rows_by_table": summary["d1_rows_by_table"],
            },
            ensure_ascii=False,
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
