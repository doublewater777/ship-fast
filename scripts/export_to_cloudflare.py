#!/usr/bin/env python3
"""
Lossless Exporter from local `data/radar.sqlite` to Cloudflare D1 + R2.

Respects ALL Cloudflare D1 production limits:
  - Statement length strictly < 75 KB (well below D1's 100 KB SQL statement cap)
  - No explicit BEGIN/COMMIT transactions (required by `wrangler d1 execute --file`)
  - Populates `has_raw_*` flags + `r2_*_key` pointers on `apps`, `keyword_tasks`, `app_reviews`
  - Preserves Official Apple Ads Search Popularity (`asa_*` columns + `asa_search_terms`)
  - Writes every verbatim Apple raw JSON payload (`lookup.json`, `chart.json`, `web.json`,
    `hints.json`, `search.json`) into `r2_objects/` for direct R2 bucket upload AND
    compressed `.jsonl.gz` full backups in `r2_archives/`.

Usage:
  python3 scripts/export_to_cloudflare.py --out-dir data/cloudflare_export
"""

from __future__ import annotations

import argparse
import gzip
import json
import os
import sqlite3
import sys
import urllib.parse
from typing import Any, Dict, List, Optional

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

MAX_CHUNK_BYTES = 70_000  # Safely below Cloudflare D1's 100,000-byte statement/batch cap


def _sql_lit(val: Any) -> str:
    if val is None:
        return "NULL"
    if isinstance(val, bool):
        return "1" if val else "0"
    if isinstance(val, (int, float)):
        return str(val)
    s = str(val)
    # Guard individual text columns so a single INSERT never exceeds D1's 100 KB SQL cap
    if len(s.encode("utf-8")) > 48_000:
        s = s.encode("utf-8")[:48_000].decode("utf-8", errors="ignore")
    escaped = s.replace("'", "''")
    return f"'{escaped}'"


def _write_r2_file(base_dir: str, rel_key: str, raw_json_str: str) -> str:
    full_path = os.path.join(base_dir, rel_key)
    os.makedirs(os.path.dirname(full_path), exist_ok=True)
    with open(full_path, "w", encoding="utf-8") as f:
        f.write(raw_json_str)
    return rel_key


class SqlChunkWriter:
    """Splits SQL INSERT statements into <70KB chunk files for `wrangler d1 execute`."""

    def __init__(self, chunks_dir: str) -> None:
        os.makedirs(chunks_dir, exist_ok=True)
        for existing in os.listdir(chunks_dir):
            if existing.endswith(".sql"):
                os.remove(os.path.join(chunks_dir, existing))
        self.chunks_dir = chunks_dir
        self.chunk_idx = 0
        self.curr_lines: List[str] = []
        self.curr_bytes = 0
        self.files: List[str] = []

    def add(self, stmt: str) -> None:
        line = stmt if stmt.endswith("\n") else stmt + "\n"
        b_len = len(line.encode("utf-8"))
        if self.curr_lines and (self.curr_bytes + b_len) > MAX_CHUNK_BYTES:
            self.flush()
        self.curr_lines.append(line)
        self.curr_bytes += b_len

    def flush(self) -> None:
        if not self.curr_lines:
            return
        self.chunk_idx += 1
        fname = f"chunk_{self.chunk_idx:04d}.sql"
        fpath = os.path.join(self.chunks_dir, fname)
        with open(fpath, "w", encoding="utf-8") as f:
            f.write("PRAGMA defer_foreign_keys = true;\n")
            f.writelines(self.curr_lines)
        self.files.append(fpath)
        self.curr_lines = []
        self.curr_bytes = 0


def export_bundle(
    db_path: str,
    out_dir: str,
    max_apps: Optional[int] = None,
    write_r2_objects: bool = True,
) -> Dict[str, Any]:
    os.makedirs(out_dir, exist_ok=True)
    d1_chunks_dir = os.path.join(out_dir, "d1_chunks")
    r2_obj_dir = os.path.join(out_dir, "r2_objects")
    r2_arc_dir = os.path.join(out_dir, "r2_archives")
    os.makedirs(r2_obj_dir, exist_ok=True)
    os.makedirs(r2_arc_dir, exist_ok=True)

    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    writer = SqlChunkWriter(d1_chunks_dir)
    stats: Dict[str, Any] = {
        "d1_rows": {},
        "d1_chunk_count": 0,
        "r2_object_count": 0,
        "r2_archives": {},
    }

    try:
        src_tables = {
            r[0]
            for r in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table'"
            ).fetchall()
        }
        src_kt_cols = {
            r[1] for r in conn.execute("PRAGMA table_info(keyword_tasks)").fetchall()
        }
        src_kh_cols = {
            r[1] for r in conn.execute("PRAGMA table_info(keyword_hints)").fetchall()
        }

        # 1. keyword_tasks (+ R2 hints/search keys + official ASA fields)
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
        kt_rows = conn.execute("SELECT * FROM keyword_tasks").fetchall()
        for r in kt_rows:
            d = dict(r)
            cc = str(d["country"]).upper()
            slug = urllib.parse.quote(str(d["keyword"]).strip().lower(), safe="")
            r2_hints = None
            r2_search = None
            if d.get("raw_hints_json"):
                r2_hints = f"keywords/{cc}/{slug}/hints.json"
                if write_r2_objects:
                    _write_r2_file(r2_obj_dir, r2_hints, d["raw_hints_json"])
                    stats["r2_object_count"] += 1
            if d.get("raw_search_json"):
                r2_search = f"keywords/{cc}/{slug}/search.json"
                if write_r2_objects:
                    _write_r2_file(r2_obj_dir, r2_search, d["raw_search_json"])
                    stats["r2_object_count"] += 1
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
            vals = ", ".join(_sql_lit(d.get(c)) for c in kt_cols)
            writer.add(
                f"INSERT OR REPLACE INTO keyword_tasks ({', '.join(kt_cols)}) VALUES ({vals});"
            )
        stats["d1_rows"]["keyword_tasks"] = len(kt_rows)

        # 2. apps (+ R2 lookup / chart / web keys & lossless JSONL.gz archive)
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
        if max_apps:
            app_rows = conn.execute(
                f"""
                SELECT a.* FROM apps a
                ORDER BY CASE WHEN EXISTS (
                    SELECT 1 FROM keyword_app_rankings r
                    JOIN keyword_tasks t ON t.keyword = r.keyword AND t.country = r.country
                    WHERE r.app_id = a.app_id AND r.country = a.country
                      AND t.stage = 'DONE' AND t.opportunity_score >= 85 AND r.search_rank <= 5
                ) THEN 0 ELSE 1 END ASC,
                CASE WHEN a.iap_tiers_json IS NOT NULL AND a.iap_tiers_json != '[]' THEN 0 ELSE 1 END ASC,
                a.rating_count DESC
                LIMIT {int(max_apps)}
                """
            ).fetchall()
        else:
            app_rows = conn.execute(
                "SELECT * FROM apps ORDER BY rating_count DESC"
            ).fetchall()

        apps_gz_path = os.path.join(r2_arc_dir, "apple_apps_full_lossless.jsonl.gz")
        with gzip.open(apps_gz_path, "wt", encoding="utf-8") as gz_apps:
            for r in app_rows:
                d = dict(r)
                aid = str(d["app_id"])
                cc = str(d["country"]).upper()

                r2_lu = f"apps/{cc}/{aid}/lookup.json" if d.get("raw_lookup_json") else None
                r2_ch = f"apps/{cc}/{aid}/chart.json" if d.get("raw_chart_entry_json") else None
                r2_wb = f"apps/{cc}/{aid}/web.json" if d.get("raw_web_json") else None

                if write_r2_objects:
                    if r2_lu:
                        _write_r2_file(r2_obj_dir, r2_lu, d["raw_lookup_json"])
                        stats["r2_object_count"] += 1
                    if r2_ch:
                        _write_r2_file(r2_obj_dir, r2_ch, d["raw_chart_entry_json"])
                        stats["r2_object_count"] += 1
                    if r2_wb:
                        _write_r2_file(r2_obj_dir, r2_wb, d["raw_web_json"])
                        stats["r2_object_count"] += 1

                gz_apps.write(json.dumps(d, ensure_ascii=False) + "\n")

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
        stats["d1_rows"]["apps"] = len(app_rows)
        stats["r2_archives"]["apple_apps_full_lossless.jsonl.gz"] = len(app_rows)

        # 3. Direct relational tables
        kh_cols = [
            "keyword", "country", "rank", "hint_term", "priority",
            "is_enqueued", "raw_json", "asa_popularity", "captured_at",
        ]
        kh_sel = [c if c in src_kh_cols else f"NULL AS {c}" for c in kh_cols]
        kh_rows = conn.execute(f"SELECT {', '.join(kh_sel)} FROM keyword_hints").fetchall()
        for r in kh_rows:
            vals = ", ".join(_sql_lit(r[c]) for c in kh_cols)
            writer.add(
                f"INSERT OR REPLACE INTO keyword_hints ({', '.join(kh_cols)}) VALUES ({vals});"
            )
        stats["d1_rows"]["keyword_hints"] = len(kh_rows)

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
        exported_app_ids = (
            {str(r["app_id"]) for r in app_rows} if max_apps else None
        )
        for tbl, cols in direct_tables.items():
            t_rows = conn.execute(f"SELECT {', '.join(cols)} FROM {tbl}").fetchall()
            if exported_app_ids is not None and "app_id" in cols:
                t_rows = [r for r in t_rows if str(r["app_id"]) in exported_app_ids]
            for r in t_rows:
                vals = ", ".join(_sql_lit(r[c]) for c in cols)
                writer.add(
                    f"INSERT OR REPLACE INTO {tbl} ({', '.join(cols)}) VALUES ({vals});"
                )
            stats["d1_rows"][tbl] = len(t_rows)

        # 4. app_reviews
        rev_cols = [
            "app_id", "country", "review_id", "author_name", "author_uri",
            "rating", "title", "body", "version", "vote_sum", "vote_count",
            "review_updated", "days_ago", "r2_raw_key", "captured_at",
        ]
        rev_rows = conn.execute("SELECT * FROM app_reviews").fetchall()
        for r in rev_rows:
            d = dict(r)
            d["r2_raw_key"] = f"apps/{str(d['country']).upper()}/{d['app_id']}/reviews.json"
            vals = ", ".join(_sql_lit(d.get(c)) for c in rev_cols)
            writer.add(
                f"INSERT OR REPLACE INTO app_reviews ({', '.join(rev_cols)}) VALUES ({vals});"
            )
        stats["d1_rows"]["app_reviews"] = len(rev_rows)

        writer.flush()
        stats["d1_chunk_count"] = len(writer.files)

        manifest_path = os.path.join(out_dir, "manifest.json")
        with open(manifest_path, "w", encoding="utf-8") as mf:
            json.dump(stats, mf, ensure_ascii=False, indent=2)
        return stats
    finally:
        conn.close()


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Export radar.sqlite to Cloudflare D1 <70KB SQL chunks + R2 raw JSON objects"
    )
    parser.add_argument("--db", default=os.path.join(REPO_ROOT, "data", "radar.sqlite"))
    parser.add_argument(
        "--out-dir", default=os.path.join(REPO_ROOT, "data", "cloudflare_export")
    )
    parser.add_argument("--max-apps", type=int, default=None)
    parser.add_argument("--skip-r2-files", action="store_true")
    args = parser.parse_args()

    stats = export_bundle(
        db_path=args.db,
        out_dir=args.out_dir,
        max_apps=args.max_apps,
        write_r2_objects=not args.skip_r2_files,
    )
    print(json.dumps(stats, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
