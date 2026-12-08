#!/usr/bin/env python3
"""
Fast (<1.5s) Local Miniflare D1 Seeder for `vite dev` / `wrangler dev`.

Directly copies all lossless structured tables from `data/radar.sqlite` into
every active Miniflare D1 SQLite database under
`.wrangler/state/v3/d1/miniflare-D1DatabaseObject/`, populating `has_raw_*`,
`r2_*_key`, and official Apple Ads `asa_*` columns identically to
`export_to_cloudflare.py`.

Because Miniflare / workerd opens D1 SQLite databases in WAL mode, committing
via standard `sqlite3` is immediately visible to a running `npm run dev` server
without restarting Vite.
"""

from __future__ import annotations

import glob
import hashlib
import os
import re
import sqlite3
import sys
import urllib.parse

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC_DB = os.path.join(REPO_ROOT, "data", "radar.sqlite")
D1_DIR = os.path.join(
    REPO_ROOT, ".wrangler", "state", "v3", "d1", "miniflare-D1DatabaseObject"
)
MIGRATION_SQL = os.path.join(
    REPO_ROOT, "cloudflare", "migrations", "0001_init_radar.sql"
)
MIGRATION_ASA_SQL = os.path.join(
    REPO_ROOT, "cloudflare", "migrations", "0002_add_asa_popularity.sql"
)
MIGRATION_OPT_SQL = os.path.join(
    REPO_ROOT, "cloudflare", "migrations", "0003_optimize_d1_reads.sql"
)
MIGRATION_CDC_SQL = os.path.join(
    REPO_ROOT, "cloudflare", "migrations", "0004_system_cdc_and_anomalies.sql"
)
MIGRATION_V5_SQL = os.path.join(
    REPO_ROOT, "cloudflare", "migrations", "0005_precision_and_orthogonal_signals.sql"
)
WRANGLER_TOML = os.path.join(REPO_ROOT, "wrangler.toml")


def miniflare_d1_hash(unique_key: str, name: str) -> str:
    key_hash = hashlib.sha256(unique_key.encode("utf-8")).digest()
    name_hash = hashlib.sha256(name.encode("utf-8")).digest()
    return hashlib.sha256(key_hash + name_hash).hexdigest()


def discover_target_sqlite_files() -> list[str]:
    os.makedirs(D1_DIR, exist_ok=True)
    targets = set()

    for path in glob.glob(os.path.join(D1_DIR, "*.sqlite")):
        if os.path.basename(path) != "metadata.sqlite":
            targets.add(path)

    if os.path.exists(WRANGLER_TOML):
        toml_text = open(WRANGLER_TOML, encoding="utf-8").read()
        for m in re.findall(r'database_id\s*=\s*"([^"]+)"', toml_text):
            h = miniflare_d1_hash("miniflare-D1DatabaseObject", m)
            targets.add(os.path.join(D1_DIR, f"{h}.sqlite"))
        for m in re.findall(r'database_name\s*=\s*"([^"]+)"', toml_text):
            h = miniflare_d1_hash("miniflare-D1DatabaseObject", m)
            targets.add(os.path.join(D1_DIR, f"{h}.sqlite"))

    return sorted(targets)


def load_source_payload(src_path: str) -> dict[str, tuple[list[str], list[tuple]]]:
    src = sqlite3.connect(src_path)
    src.row_factory = sqlite3.Row
    try:
        payload: dict[str, tuple[list[str], list[tuple]]] = {}
        src_tables = {
            r[0]
            for r in src.execute(
                "SELECT name FROM sqlite_master WHERE type='table'"
            ).fetchall()
        }
        src_kt_cols = {
            r[1] for r in src.execute("PRAGMA table_info(keyword_tasks)").fetchall()
        }
        src_kh_cols = {
            r[1] for r in src.execute("PRAGMA table_info(keyword_hints)").fetchall()
        }

        kt_cols = [
            "keyword", "country", "seed_order", "source_seed", "category", "genre_id",
            "intent_type", "cost_profile", "depth", "hint_rank", "stage", "attempts",
            "last_error", "ranking_source", "result_count", "median_rating_count",
            "parent_median_ratings", "niche_gap_ratio", "clone_stampede_count",
            "is_vibe_coding_crowded", "rising_star_count", "pain_target_count",
            "top5_missing_locale_avg", "max_monthly_reviews", "signal_types_json",
            "opportunity_score", "score_breakdown_json",
            "has_raw_hints", "has_raw_search", "r2_hints_key", "r2_search_key",
            "asa_popularity", "asa_popularity_in_genre", "asa_rank_in_genre",
            "asa_genre", "asa_popularity_source", "asa_fetched_at",
            "asa_trend_json", "asa_multi_country_json", "external_signals_json",
            "updated_at", "completed_at",
        ]
        kt_tuples = []
        for r in src.execute("SELECT * FROM keyword_tasks").fetchall():
            d = dict(r)
            cc = str(d["country"]).upper()
            slug = urllib.parse.quote(str(d["keyword"]).strip().lower(), safe="")
            r2_hints = f"keywords/{cc}/{slug}/hints.json" if d.get("raw_hints_json") else None
            r2_search = f"keywords/{cc}/{slug}/search.json" if d.get("raw_search_json") else None
            d["has_raw_hints"] = 1 if r2_hints else 0
            d["has_raw_search"] = 1 if r2_search else 0
            d["r2_hints_key"] = r2_hints
            d["r2_search_key"] = r2_search
            for asa_col in (
                "asa_popularity",
                "asa_popularity_in_genre",
                "asa_rank_in_genre",
                "asa_genre",
                "asa_popularity_source",
                "asa_fetched_at",
                "asa_trend_json",
                "asa_multi_country_json",
                "external_signals_json",
            ):
                if asa_col not in src_kt_cols:
                    d[asa_col] = None
            kt_tuples.append(tuple(d.get(c) for c in kt_cols))
        payload["keyword_tasks"] = (kt_cols, kt_tuples)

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
            "cross_platform_json",
            "deep_fetched_at", "web_fetched_at", "updated_at",
        ]
        app_tuples = []
        for r in src.execute("SELECT * FROM apps").fetchall():
            d = dict(r)
            aid = str(d["app_id"])
            cc = str(d["country"]).upper()
            r2_lu = f"apps/{cc}/{aid}/lookup.json" if d.get("raw_lookup_json") else None
            r2_ch = f"apps/{cc}/{aid}/chart.json" if d.get("raw_chart_entry_json") else None
            r2_wb = f"apps/{cc}/{aid}/web.json" if d.get("raw_web_json") else None
            d["has_raw_lookup"] = 1 if r2_lu else 0
            d["has_raw_chart"] = 1 if r2_ch else 0
            d["has_raw_web"] = 1 if r2_wb else 0
            d["r2_lookup_key"] = r2_lu
            d["r2_chart_key"] = r2_ch
            d["r2_web_key"] = r2_wb
            app_tuples.append(tuple(d.get(c) for c in app_cols))
        payload["apps"] = (app_cols, app_tuples)

        kh_cols = [
            "keyword", "country", "rank", "hint_term", "priority",
            "is_enqueued", "raw_json", "asa_popularity", "captured_at",
        ]
        kh_sel = [c if c in src_kh_cols else f"NULL AS {c}" for c in kh_cols]
        kh_rows = src.execute(f"SELECT {', '.join(kh_sel)} FROM keyword_hints").fetchall()
        payload["keyword_hints"] = (
            kh_cols,
            [tuple(r[c] for c in kh_cols) for r in kh_rows],
        )

        direct_tables = {
            "keyword_app_rankings": [
                "keyword", "country", "search_rank", "app_id",
                "ranking_source", "captured_at",
            ],
            "app_snapshots": [
                "app_id", "country", "snapshot_date", "rating_count", "rating",
                "best_search_rank", "chart_rank", "chart_type", "captured_at",
            ],
            "pain_reviews": [
                "app_id", "country", "rating", "title", "body",
                "version", "review_updated", "days_ago", "captured_at",
            ],
            "app_relations": [
                "source_app_id", "country", "relation_type", "position",
                "target_app_id", "target_name", "target_subtitle",
                "target_icon_url", "target_store_url", "raw_json", "captured_at",
            ],
        }
        if "asa_search_terms" in src_tables:
            direct_tables["asa_search_terms"] = [
                "country", "genre", "search_term", "popularity_1_100",
                "popularity_in_genre", "rank_in_genre", "popularity_1_5",
                "period_start", "raw_json", "captured_at",
            ]
        if "app_price_snapshots" in src_tables:
            direct_tables["app_price_snapshots"] = [
                "app_id", "country", "snapshot_date", "download_price",
                "has_iap_badge", "effective_monthly_usd", "min_sub_usd",
                "max_sub_usd", "iap_count", "iap_fingerprint",
                "iap_tiers_json", "version", "rating", "rating_count",
                "low_star_30d", "captured_at",
            ]
        if "radar_anomalies" in src_tables:
            direct_tables["radar_anomalies"] = [
                "anomaly_id", "country", "detected_date", "anomaly_type",
                "severity", "app_id", "app_name", "primary_keyword",
                "asa_popularity", "headline", "detail_json",
                "metric_before", "metric_after", "delta_value", "detected_at",
            ]
        for tbl, cols in direct_tables.items():
            rows = src.execute(f"SELECT {', '.join(cols)} FROM {tbl}").fetchall()
            payload[tbl] = (cols, [tuple(r[c] for c in cols) for r in rows])

        rev_cols = [
            "app_id", "country", "review_id", "author_name", "author_uri",
            "rating", "title", "body", "version", "vote_sum", "vote_count",
            "review_updated", "days_ago", "r2_raw_key", "captured_at",
        ]
        rev_tuples = []
        for r in src.execute("SELECT * FROM app_reviews").fetchall():
            d = dict(r)
            d["r2_raw_key"] = f"apps/{str(d['country']).upper()}/{d['app_id']}/reviews.json"
            rev_tuples.append(tuple(d.get(c) for c in rev_cols))
        payload["app_reviews"] = (rev_cols, rev_tuples)

        return payload
    finally:
        src.close()


def apply_asa_migration_idempotent(conn: sqlite3.Connection) -> None:
    for mig_path in (MIGRATION_ASA_SQL, MIGRATION_OPT_SQL, MIGRATION_CDC_SQL, MIGRATION_V5_SQL):
        if not os.path.exists(mig_path):
            continue
        mig_sql = open(mig_path, encoding="utf-8").read()
        for raw_stmt in mig_sql.split(";"):
            stmt = "\n".join(
                line for line in raw_stmt.splitlines() if not line.strip().startswith("--")
            ).strip()
            if not stmt:
                continue
            try:
                conn.execute(stmt)
            except sqlite3.OperationalError as exc:
                if "duplicate column name" not in str(exc).lower():
                    raise


def seed_sqlite_file(
    sqlite_path: str,
    schema_sql: str,
    payload: dict[str, tuple[list[str], list[tuple]]],
) -> dict:
    conn = sqlite3.connect(sqlite_path, timeout=30.0)
    try:
        conn.execute("PRAGMA journal_mode = WAL;")
        conn.execute("PRAGMA synchronous = NORMAL;")
        conn.executescript(schema_sql)
        apply_asa_migration_idempotent(conn)

        conn.execute("BEGIN;")
        for tbl, (cols, rows) in payload.items():
            if not rows:
                continue
            ph = ", ".join(["?"] * len(cols))
            sql = f"INSERT OR REPLACE INTO {tbl} ({', '.join(cols)}) VALUES ({ph})"
            conn.executemany(sql, rows)
        conn.commit()
        conn.execute("PRAGMA wal_checkpoint(PASSIVE);")

        asa_matched = conn.execute(
            "SELECT COUNT(*) FROM keyword_tasks WHERE asa_popularity IS NOT NULL"
        ).fetchone()[0]
        return {
            "keywords": conn.execute("SELECT COUNT(*) FROM keyword_tasks").fetchone()[0],
            "asa_matched": asa_matched,
            "apps": conn.execute("SELECT COUNT(*) FROM apps").fetchone()[0],
            "pain_reviews": conn.execute("SELECT COUNT(*) FROM pain_reviews").fetchone()[0],
        }
    finally:
        conn.close()


def main() -> int:
    if not os.path.exists(SRC_DB):
        print(f"Source database not found: {SRC_DB}", file=sys.stderr)
        return 1
    schema_sql = open(MIGRATION_SQL, encoding="utf-8").read()
    payload = load_source_payload(SRC_DB)
    for path in discover_target_sqlite_files():
        counts = seed_sqlite_file(path, schema_sql, payload)
        print(
            f"✓ Seeded {os.path.basename(path)} -> "
            f"{counts['keywords']} keywords ({counts['asa_matched']} official ASA), "
            f"{counts['apps']} apps, {counts['pain_reviews']} pain reviews"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
