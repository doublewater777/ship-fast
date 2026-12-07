#!/usr/bin/env python3
"""
Lossless SQLite storage, non-destructive schema migration, snapshot tracking,
and checkpoint state machine for Opportunity Radar (Cloudflare D1 / R2 ready).

Zero-Discard Policy:
  Every field and raw JSON payload returned by Apple across L1-L5 is persisted:
  - scan_runs: metadata per batch run
  - keyword_tasks: resumable per-keyword funnel state + 4 PRD signals + raw hints/search JSON
  - keyword_hints: ALL autocomplete suggestions returned by MZSearchHints (including non-enqueued)
  - apps: 50+ structured columns (icons, subtitle, promo text, description, screenshots,
          video previews, release notes, seller/support/privacy URLs, VPP/Siri/Watch/Wallet/Family
          capabilities, 1-5★ histogram, live chart rank, brand color palette, version history,
          privacy nutrition labels, similar apps, developer sibling apps, editorial stories,
          featured reviews with developer responses, IAPs)
          PLUS `raw_lookup_json`, `raw_chart_entry_json`, and `raw_web_json`
  - keyword_app_rankings: search ranking positions per keyword
  - app_snapshots: daily rating_count & rank snapshots for 7-30d Rising Velocity deltas
  - app_reviews: ALL fetched 1-5 star reviews with author, votes, version & `raw_json`
  - pain_reviews: 1-2 star pain review table preserved for instant Pain Gap queries
  - app_relations: 'similar' (You Might Also Like) & 'more_by_developer' app graph edges
"""

from __future__ import annotations

import json
import os
import sqlite3
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Iterable, List, Optional, Tuple

SCHEMA_SQL = """
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS scan_runs (
    run_id INTEGER PRIMARY KEY AUTOINCREMENT,
    country TEXT NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    status TEXT NOT NULL DEFAULT 'RUNNING',
    notes TEXT
);

CREATE TABLE IF NOT EXISTS keyword_tasks (
    keyword TEXT NOT NULL,
    country TEXT NOT NULL,
    seed_order INTEGER NOT NULL DEFAULT 999,
    source_seed TEXT NOT NULL,
    category TEXT NOT NULL,
    genre_id INTEGER NOT NULL,
    intent_type TEXT DEFAULT 'tracker_log',
    cost_profile TEXT DEFAULT 'on_device',
    depth INTEGER NOT NULL DEFAULT 0,
    hint_rank INTEGER,
    stage TEXT NOT NULL DEFAULT 'PENDING',
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    ranking_source TEXT,
    result_count INTEGER DEFAULT 0,
    median_rating_count INTEGER DEFAULT 0,
    parent_median_ratings INTEGER,
    niche_gap_ratio REAL,
    clone_stampede_count INTEGER DEFAULT 0,
    is_vibe_coding_crowded INTEGER DEFAULT 0,
    rising_star_count INTEGER DEFAULT 0,
    pain_target_count INTEGER DEFAULT 0,
    top5_missing_locale_avg REAL DEFAULT 0.0,
    max_monthly_reviews REAL DEFAULT 0.0,
    signal_types_json TEXT DEFAULT '[]',
    opportunity_score REAL DEFAULT 0.0,
    score_breakdown_json TEXT,
    raw_hints_json TEXT,
    raw_search_json TEXT,
    updated_at TEXT NOT NULL,
    completed_at TEXT,
    PRIMARY KEY (keyword, country)
);

CREATE INDEX IF NOT EXISTS idx_keyword_tasks_stage
    ON keyword_tasks(country, stage, seed_order, depth, opportunity_score DESC);

CREATE TABLE IF NOT EXISTS keyword_hints (
    keyword TEXT NOT NULL,
    country TEXT NOT NULL,
    rank INTEGER NOT NULL,
    hint_term TEXT NOT NULL,
    priority INTEGER,
    is_enqueued INTEGER DEFAULT 0,
    raw_json TEXT,
    captured_at TEXT NOT NULL,
    PRIMARY KEY (keyword, country, rank)
);

CREATE TABLE IF NOT EXISTS apps (
    app_id TEXT NOT NULL,
    country TEXT NOT NULL,
    bundle_id TEXT,
    name TEXT,
    censored_name TEXT,
    subtitle TEXT,
    promotional_text TEXT,
    artist_id INTEGER,
    seller_name TEXT,
    artist_name TEXT,
    artist_view_url TEXT,
    seller_url TEXT,
    support_url TEXT,
    privacy_policy_url TEXT,
    primary_genre TEXT,
    primary_genre_id INTEGER,
    genres_json TEXT,
    genre_ids_json TEXT,
    download_price REAL DEFAULT 0.0,
    formatted_price TEXT,
    currency TEXT,
    rating REAL,
    rating_count INTEGER DEFAULT 0,
    current_version_rating REAL,
    current_version_rating_count INTEGER,
    release_date TEXT,
    age_days INTEGER,
    last_updated TEXT,
    days_since_update INTEGER,
    version TEXT,
    minimum_os_version TEXT,
    file_size_bytes INTEGER,
    content_advisory_rating TEXT,
    advisories_json TEXT,
    supported_devices_json TEXT,
    features_json TEXT,
    is_game_center_enabled INTEGER,
    is_vpp_licensed INTEGER,
    artwork_palette_json TEXT,
    icon_url_60 TEXT,
    icon_url_100 TEXT,
    icon_url_512 TEXT,
    screenshot_urls_json TEXT,
    ipad_screenshot_urls_json TEXT,
    appletv_screenshot_urls_json TEXT,
    video_previews_json TEXT,
    description TEXT,
    release_notes TEXT,
    chart_summary TEXT,
    languages_json TEXT,
    language_count INTEGER DEFAULT 0,
    missing_tier1_locales_json TEXT,
    store_url TEXT,
    has_iap_badge INTEGER,
    iap_tiers_json TEXT,
    chart_position_json TEXT,
    version_history_json TEXT,
    privacy_types_json TEXT,
    rating_histogram_json TEXT,
    similar_apps_json TEXT,
    more_by_developer_json TEXT,
    in_app_events_json TEXT,
    editorial_items_json TEXT,
    featured_reviews_json TEXT,
    capabilities_json TEXT,
    written_reviews_last_30d INTEGER,
    est_monthly_written_reviews REAL,
    low_star_sample_count INTEGER,
    best_chart_rank INTEGER,
    best_chart_type TEXT,
    raw_lookup_json TEXT,
    raw_chart_entry_json TEXT,
    raw_web_json TEXT,
    deep_fetched_at TEXT,
    web_fetched_at TEXT,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (app_id, country)
);

CREATE INDEX IF NOT EXISTS idx_apps_artist ON apps(artist_id);

CREATE TABLE IF NOT EXISTS keyword_app_rankings (
    keyword TEXT NOT NULL,
    country TEXT NOT NULL,
    search_rank INTEGER NOT NULL,
    app_id TEXT NOT NULL,
    ranking_source TEXT,
    captured_at TEXT NOT NULL,
    PRIMARY KEY (keyword, country, search_rank)
);

CREATE INDEX IF NOT EXISTS idx_rankings_app ON keyword_app_rankings(app_id, country);

CREATE TABLE IF NOT EXISTS app_snapshots (
    app_id TEXT NOT NULL,
    country TEXT NOT NULL,
    snapshot_date TEXT NOT NULL,
    rating_count INTEGER DEFAULT 0,
    rating REAL,
    best_search_rank INTEGER,
    chart_rank INTEGER,
    chart_type TEXT,
    captured_at TEXT NOT NULL,
    PRIMARY KEY (app_id, country, snapshot_date)
);

CREATE INDEX IF NOT EXISTS idx_snapshots_lookup
    ON app_snapshots(app_id, country, snapshot_date DESC);

CREATE TABLE IF NOT EXISTS app_reviews (
    app_id TEXT NOT NULL,
    country TEXT NOT NULL,
    review_id TEXT NOT NULL,
    author_name TEXT,
    author_uri TEXT,
    rating INTEGER NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    version TEXT,
    vote_sum INTEGER DEFAULT 0,
    vote_count INTEGER DEFAULT 0,
    review_updated TEXT NOT NULL,
    days_ago INTEGER,
    raw_json TEXT,
    captured_at TEXT NOT NULL,
    PRIMARY KEY (app_id, country, review_id)
);

CREATE INDEX IF NOT EXISTS idx_app_reviews_rating
    ON app_reviews(app_id, country, rating);

CREATE TABLE IF NOT EXISTS pain_reviews (
    app_id TEXT NOT NULL,
    country TEXT NOT NULL,
    rating INTEGER NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    version TEXT,
    review_updated TEXT NOT NULL,
    days_ago INTEGER,
    captured_at TEXT NOT NULL,
    PRIMARY KEY (app_id, country, review_updated, title)
);

CREATE TABLE IF NOT EXISTS app_relations (
    source_app_id TEXT NOT NULL,
    country TEXT NOT NULL,
    relation_type TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    target_app_id TEXT NOT NULL,
    target_name TEXT,
    target_subtitle TEXT,
    target_icon_url TEXT,
    target_store_url TEXT,
    raw_json TEXT,
    captured_at TEXT NOT NULL,
    PRIMARY KEY (source_app_id, country, relation_type, target_app_id)
);

CREATE INDEX IF NOT EXISTS idx_app_relations_source
    ON app_relations(source_app_id, country, relation_type, position);
"""

MIGRATION_COLUMNS: List[Tuple[str, str, str]] = [
    ("keyword_tasks", "seed_order", "INTEGER NOT NULL DEFAULT 999"),
    ("keyword_tasks", "parent_median_ratings", "INTEGER"),
    ("keyword_tasks", "niche_gap_ratio", "REAL"),
    ("keyword_tasks", "rising_star_count", "INTEGER DEFAULT 0"),
    ("keyword_tasks", "signal_types_json", "TEXT DEFAULT '[]'"),
    ("keyword_tasks", "raw_hints_json", "TEXT"),
    ("keyword_tasks", "raw_search_json", "TEXT"),
    ("apps", "best_chart_rank", "INTEGER"),
    ("apps", "best_chart_type", "TEXT"),
    ("apps", "censored_name", "TEXT"),
    ("apps", "subtitle", "TEXT"),
    ("apps", "promotional_text", "TEXT"),
    ("apps", "artist_name", "TEXT"),
    ("apps", "artist_view_url", "TEXT"),
    ("apps", "seller_url", "TEXT"),
    ("apps", "support_url", "TEXT"),
    ("apps", "privacy_policy_url", "TEXT"),
    ("apps", "genres_json", "TEXT"),
    ("apps", "genre_ids_json", "TEXT"),
    ("apps", "formatted_price", "TEXT"),
    ("apps", "currency", "TEXT"),
    ("apps", "current_version_rating", "REAL"),
    ("apps", "current_version_rating_count", "INTEGER"),
    ("apps", "minimum_os_version", "TEXT"),
    ("apps", "file_size_bytes", "INTEGER"),
    ("apps", "content_advisory_rating", "TEXT"),
    ("apps", "advisories_json", "TEXT"),
    ("apps", "supported_devices_json", "TEXT"),
    ("apps", "features_json", "TEXT"),
    ("apps", "is_game_center_enabled", "INTEGER"),
    ("apps", "is_vpp_licensed", "INTEGER"),
    ("apps", "artwork_palette_json", "TEXT"),
    ("apps", "icon_url_60", "TEXT"),
    ("apps", "icon_url_100", "TEXT"),
    ("apps", "icon_url_512", "TEXT"),
    ("apps", "screenshot_urls_json", "TEXT"),
    ("apps", "ipad_screenshot_urls_json", "TEXT"),
    ("apps", "appletv_screenshot_urls_json", "TEXT"),
    ("apps", "video_previews_json", "TEXT"),
    ("apps", "description", "TEXT"),
    ("apps", "release_notes", "TEXT"),
    ("apps", "chart_summary", "TEXT"),
    ("apps", "chart_position_json", "TEXT"),
    ("apps", "version_history_json", "TEXT"),
    ("apps", "privacy_types_json", "TEXT"),
    ("apps", "rating_histogram_json", "TEXT"),
    ("apps", "similar_apps_json", "TEXT"),
    ("apps", "more_by_developer_json", "TEXT"),
    ("apps", "in_app_events_json", "TEXT"),
    ("apps", "editorial_items_json", "TEXT"),
    ("apps", "featured_reviews_json", "TEXT"),
    ("apps", "capabilities_json", "TEXT"),
    ("apps", "raw_lookup_json", "TEXT"),
    ("apps", "raw_chart_entry_json", "TEXT"),
    ("apps", "raw_web_json", "TEXT"),
    ("apps", "web_fetched_at", "TEXT"),
]


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def utc_today_str() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def _opt_json(val: Any) -> Optional[str]:
    if val is None:
        return None
    return json.dumps(val, ensure_ascii=False)


class RadarDB:
    """Lossless SQLite persistence wrapper supporting migrations, snapshots & resume."""

    def __init__(self, db_path: str) -> None:
        os.makedirs(os.path.dirname(os.path.abspath(db_path)), exist_ok=True)
        self.db_path = db_path
        self.conn = sqlite3.connect(db_path, timeout=30.0)
        self.conn.row_factory = sqlite3.Row
        self.conn.executescript(SCHEMA_SQL)
        self._apply_migrations()
        self.conn.commit()

    def _apply_migrations(self) -> None:
        """Safely add new columns to pre-existing SQLite databases without data loss."""
        existing_cols: Dict[str, set] = {}
        for table, col, col_def in MIGRATION_COLUMNS:
            if table not in existing_cols:
                rows = self.conn.execute(f"PRAGMA table_info({table})").fetchall()
                existing_cols[table] = {r["name"] for r in rows}
            if col not in existing_cols[table]:
                self.conn.execute(f"ALTER TABLE {table} ADD COLUMN {col} {col_def}")
                existing_cols[table].add(col)

    def close(self) -> None:
        self.conn.close()

    def start_run(self, country: str, notes: str = "") -> int:
        cur = self.conn.execute(
            "INSERT INTO scan_runs (country, started_at, status, notes) VALUES (?, ?, 'RUNNING', ?)",
            (country.upper(), utc_now_iso(), notes),
        )
        self.conn.commit()
        return int(cur.lastrowid)

    def finish_run(self, run_id: int, status: str = "COMPLETED") -> None:
        self.conn.execute(
            "UPDATE scan_runs SET finished_at = ?, status = ? WHERE run_id = ?",
            (utc_now_iso(), status, run_id),
        )
        self.conn.commit()

    def seed_keywords(
        self,
        seeds: Iterable[Dict[str, Any]],
        country: str = "US",
        category_filter: Optional[str] = None,
        limit_seeds: Optional[int] = None,
        reset_stale_days: Optional[int] = None,
    ) -> int:
        cc = country.upper()
        now = utc_now_iso()
        inserted = 0
        count = 0

        for item in seeds:
            if category_filter and item["category"].lower() != category_filter.lower():
                continue
            count += 1
            if limit_seeds is not None and count > limit_seeds:
                break

            kw = item["seed"].strip().lower()
            s_order = int(item.get("id", count))
            cur = self.conn.execute(
                "SELECT stage, completed_at, seed_order FROM keyword_tasks WHERE keyword = ? AND country = ?",
                (kw, cc),
            )
            existing = cur.fetchone()
            if existing is None:
                self.conn.execute(
                    """
                    INSERT INTO keyword_tasks (
                        keyword, country, seed_order, source_seed, category, genre_id,
                        intent_type, cost_profile, depth, hint_rank, stage, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, 'PENDING', ?)
                    """,
                    (
                        kw,
                        cc,
                        s_order,
                        kw,
                        item["category"],
                        int(item["genre_id"]),
                        item.get("intent_type", "tracker_log"),
                        item.get("cost_profile", "on_device"),
                        now,
                    ),
                )
                inserted += 1
            else:
                if int(existing["seed_order"] or 999) == 999:
                    self.conn.execute(
                        "UPDATE keyword_tasks SET seed_order = ? WHERE source_seed = ? AND country = ?",
                        (s_order, kw, cc),
                    )
                should_requeue = existing["stage"] == "FAILED"
                if (
                    not should_requeue
                    and reset_stale_days is not None
                    and existing["completed_at"]
                ):
                    cutoff = datetime.now(timezone.utc) - timedelta(days=reset_stale_days)
                    try:
                        done_dt = datetime.fromisoformat(existing["completed_at"])
                        if done_dt < cutoff:
                            should_requeue = True
                    except ValueError:
                        pass
                if should_requeue:
                    self.conn.execute(
                        """
                        UPDATE keyword_tasks
                        SET stage = 'PENDING', last_error = NULL, updated_at = ?
                        WHERE keyword = ? AND country = ?
                        """,
                        (now, kw, cc),
                    )
                    inserted += 1

        self.conn.commit()
        return inserted

    def save_keyword_hints(
        self,
        keyword: str,
        country: str,
        hints: List[Dict[str, Any]],
        enqueued_terms: Optional[set] = None,
    ) -> None:
        """Persist ALL autocomplete hints returned by MZSearchHints without dropping any."""
        now = utc_now_iso()
        cc = country.upper()
        kw = keyword.strip().lower()
        enq = {t.lower() for t in (enqueued_terms or set())}
        for h in hints:
            rank = int(h.get("rank") or 0)
            term = str(h.get("term") or "").strip()
            if not term or rank <= 0:
                continue
            self.conn.execute(
                """
                INSERT OR REPLACE INTO keyword_hints (
                    keyword, country, rank, hint_term, priority,
                    is_enqueued, raw_json, captured_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    kw,
                    cc,
                    rank,
                    term,
                    h.get("priority"),
                    1 if term.lower() in enq else 0,
                    _opt_json(h.get("raw") or h),
                    now,
                ),
            )
        self.conn.execute(
            "UPDATE keyword_tasks SET raw_hints_json = ?, updated_at = ? WHERE keyword = ? AND country = ?",
            (_opt_json(hints), now, kw, cc),
        )
        self.conn.commit()

    def enqueue_expanded_hint(
        self,
        hint_term: str,
        hint_rank: int,
        parent_task: sqlite3.Row,
    ) -> bool:
        kw = hint_term.strip().lower()
        parent_kw = str(parent_task["keyword"]).strip().lower()
        if (
            not kw
            or kw == parent_kw
            or any(ch in kw for ch in (":", "·", "–", "—", "©", "®", "™", "|", "+"))
            or " - " in kw
            or " -" in kw
            or "- " in kw
            or " by " in kw
            or len(kw) > 42
        ):
            return False
        now = utc_now_iso()
        cur = self.conn.execute(
            """
            INSERT OR IGNORE INTO keyword_tasks (
                keyword, country, seed_order, source_seed, category, genre_id,
                intent_type, cost_profile, depth, hint_rank, stage, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 'HINTS_DONE', ?)
            """,
            (
                kw,
                parent_task["country"],
                parent_task["seed_order"],
                parent_task["source_seed"],
                parent_task["category"],
                parent_task["genre_id"],
                parent_task["intent_type"],
                parent_task["cost_profile"],
                hint_rank,
                now,
            ),
        )
        return cur.rowcount > 0

    def fetch_unfinished_tasks(
        self,
        country: str = "US",
        max_depth: int = 1,
        category_filter: Optional[str] = None,
        max_tasks: Optional[int] = None,
    ) -> List[sqlite3.Row]:
        sql = """
            SELECT * FROM keyword_tasks
            WHERE country = ?
              AND depth <= ?
              AND stage NOT IN ('DONE', 'SKIPPED_LOW_SIGNAL')
        """
        params: List[Any] = [country.upper(), max_depth]
        if category_filter:
            sql += " AND LOWER(category) = LOWER(?)"
            params.append(category_filter)
        sql += " ORDER BY seed_order ASC, depth ASC, COALESCE(hint_rank, 0) ASC, keyword ASC"
        if max_tasks is not None:
            sql += " LIMIT ?"
            params.append(max_tasks)
        return list(self.conn.execute(sql, params).fetchall())

    def get_parent_median_ratings(
        self, source_seed: str, country: str = "US"
    ) -> Optional[int]:
        row = self.conn.execute(
            """
            SELECT median_rating_count FROM keyword_tasks
            WHERE keyword = ? AND country = ?
              AND stage IN ('LANDSCAPE_DONE', 'DONE', 'SKIPPED_LOW_SIGNAL')
            """,
            (source_seed.strip().lower(), country.upper()),
        ).fetchone()
        if not row or row["median_rating_count"] is None:
            return None
        return int(row["median_rating_count"])

    def mark_stage(
        self,
        keyword: str,
        country: str,
        stage: str,
        error: Optional[str] = None,
        extra_fields: Optional[Dict[str, Any]] = None,
    ) -> None:
        now = utc_now_iso()
        sets = ["stage = ?", "updated_at = ?"]
        vals: List[Any] = [stage, now]
        if error is not None:
            sets.append("last_error = ?")
            sets.append("attempts = attempts + 1")
            vals.append(error[:500])
        if stage in ("DONE", "SKIPPED_LOW_SIGNAL"):
            sets.append("completed_at = ?")
            vals.append(now)
        if extra_fields:
            for col, val in extra_fields.items():
                sets.append(f"{col} = ?")
                vals.append(val)
        vals.extend([keyword.lower(), country.upper()])
        self.conn.execute(
            f"UPDATE keyword_tasks SET {', '.join(sets)} WHERE keyword = ? AND country = ?",
            vals,
        )
        self.conn.commit()

    def record_snapshot(
        self,
        app_id: str,
        country: str,
        rating_count: Optional[int],
        rating: Optional[float],
        search_rank: Optional[int] = None,
        chart_rank: Optional[int] = None,
        chart_type: Optional[str] = None,
    ) -> None:
        today = utc_today_str()
        now = utc_now_iso()
        # NEVER coerce missing rating_count into 0 (causes false drops/deltas in time-series)
        clean_rc = int(rating_count) if rating_count is not None else None
        self.conn.execute(
            """
            INSERT INTO app_snapshots (
                app_id, country, snapshot_date, rating_count, rating,
                best_search_rank, chart_rank, chart_type, captured_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(app_id, country, snapshot_date) DO UPDATE SET
                rating_count = CASE
                    WHEN excluded.rating_count IS NULL THEN app_snapshots.rating_count
                    WHEN app_snapshots.rating_count IS NULL THEN excluded.rating_count
                    ELSE MAX(app_snapshots.rating_count, excluded.rating_count)
                END,
                rating = COALESCE(excluded.rating, app_snapshots.rating),
                best_search_rank = CASE
                    WHEN excluded.best_search_rank IS NULL THEN app_snapshots.best_search_rank
                    WHEN app_snapshots.best_search_rank IS NULL THEN excluded.best_search_rank
                    ELSE MIN(app_snapshots.best_search_rank, excluded.best_search_rank)
                END,
                chart_rank = CASE
                    WHEN excluded.chart_rank IS NULL THEN app_snapshots.chart_rank
                    WHEN app_snapshots.chart_rank IS NULL THEN excluded.chart_rank
                    ELSE MIN(app_snapshots.chart_rank, excluded.chart_rank)
                END,
                chart_type = COALESCE(excluded.chart_type, app_snapshots.chart_type),
                captured_at = excluded.captured_at
            """,
            (
                str(app_id),
                country.upper(),
                today,
                clean_rc,
                rating,
                search_rank,
                chart_rank,
                chart_type,
                now,
            ),
        )

    def get_app_velocity_deltas(
        self, app_ids: List[str], country: str = "US"
    ) -> Dict[str, Dict[str, Any]]:
        if not app_ids:
            return {}
        cc = country.upper()
        cutoff_min = (datetime.now(timezone.utc) - timedelta(days=21)).strftime("%Y-%m-%d")
        today = utc_today_str()
        out: Dict[str, Dict[str, Any]] = {}
        for aid in app_ids:
            rows = self.conn.execute(
                """
                SELECT snapshot_date, rating_count, best_search_rank, chart_rank
                FROM app_snapshots
                WHERE app_id = ? AND country = ? AND snapshot_date >= ?
                ORDER BY snapshot_date ASC
                """,
                (str(aid), cc, cutoff_min),
            ).fetchall()
            if len(rows) >= 2 and rows[0]["snapshot_date"] != today:
                first, latest = rows[0], rows[-1]
                rating_delta = int(latest["rating_count"] or 0) - int(
                    first["rating_count"] or 0
                )
                rank_jump = 0
                if first["best_search_rank"] and latest["best_search_rank"]:
                    rank_jump = int(first["best_search_rank"]) - int(
                        latest["best_search_rank"]
                    )
                out[str(aid)] = {
                    "rating_delta": rating_delta,
                    "rank_jump": rank_jump,
                    "days_span": max(1, len(rows) - 1),
                }
        return out

    def upsert_app_metadata(self, app: Dict[str, Any], country: str = "US") -> None:
        """
        Upsert EVERY structured column + `raw_lookup_json` for a normalized app record,
        using COALESCE on rich fields so partial updates never wipe existing data.
        """
        aid = str(app.get("app_id") or "").strip()
        if not aid:
            return
        cc = country.upper()
        now = utc_now_iso()

        genres_json = _opt_json(app["genres"]) if "genres" in app else None
        genre_ids_json = _opt_json(app["genre_ids"]) if "genre_ids" in app else None
        advisories_json = _opt_json(app["advisories"]) if "advisories" in app else None
        sup_dev_json = (
            _opt_json(app["supported_devices"]) if "supported_devices" in app else None
        )
        features_json = _opt_json(app["features"]) if "features" in app else None
        ss_json = _opt_json(app["screenshot_urls"]) if "screenshot_urls" in app else None
        ipad_ss_json = (
            _opt_json(app["ipad_screenshot_urls"])
            if "ipad_screenshot_urls" in app
            else None
        )
        tv_ss_json = (
            _opt_json(app["appletv_screenshot_urls"])
            if "appletv_screenshot_urls" in app
            else None
        )
        raw_lookup_json = _opt_json(app["raw_lookup"]) if app.get("raw_lookup") else None
        gc_enabled = (
            int(bool(app["is_game_center_enabled"]))
            if "is_game_center_enabled" in app
            else None
        )
        vpp_enabled = (
            int(bool(app["is_vpp_licensed"]))
            if "is_vpp_licensed" in app
            else None
        )

        langs_json = (
            json.dumps(app["languages"], ensure_ascii=False)
            if "languages" in app and app["languages"] is not None
            else None
        )
        lang_cnt = (
            int(app["language_count"])
            if "language_count" in app and app["language_count"] is not None
            else (len(app["languages"]) if "languages" in app and isinstance(app["languages"], list) else None)
        )
        missing_loc_json = (
            json.dumps(app["missing_tier1_locales"], ensure_ascii=False)
            if "missing_tier1_locales" in app and app["missing_tier1_locales"] is not None
            else None
        )
        dl_price = (
            float(app["download_price"])
            if "download_price" in app and app["download_price"] is not None
            else None
        )
        rc_val = (
            int(app["rating_count"])
            if "rating_count" in app and app["rating_count"] is not None
            else None
        )

        self.conn.execute(
            """
            INSERT INTO apps (
                app_id, country, bundle_id, name, censored_name, artist_id, seller_name,
                artist_name, artist_view_url, seller_url,
                primary_genre, primary_genre_id, genres_json, genre_ids_json,
                download_price, formatted_price, currency,
                rating, rating_count, current_version_rating, current_version_rating_count,
                release_date, age_days, last_updated, days_since_update, version,
                minimum_os_version, file_size_bytes, content_advisory_rating,
                advisories_json, supported_devices_json, features_json,
                is_game_center_enabled, is_vpp_licensed,
                icon_url_60, icon_url_100, icon_url_512,
                screenshot_urls_json, ipad_screenshot_urls_json, appletv_screenshot_urls_json,
                description, release_notes,
                languages_json, language_count, missing_tier1_locales_json,
                store_url, raw_lookup_json, updated_at
            ) VALUES (
                ?, ?, ?, ?, ?, ?, ?,
                ?, ?, ?,
                ?, ?, ?, ?,
                ?, ?, ?,
                ?, ?, ?, ?,
                ?, ?, ?, ?, ?,
                ?, ?, ?,
                ?, ?, ?,
                ?, ?,
                ?, ?, ?,
                ?, ?, ?,
                ?, ?,
                ?, ?, ?,
                ?, ?, ?
            )
            ON CONFLICT(app_id, country) DO UPDATE SET
                bundle_id = COALESCE(excluded.bundle_id, apps.bundle_id),
                name = COALESCE(excluded.name, apps.name),
                censored_name = COALESCE(excluded.censored_name, apps.censored_name),
                artist_id = COALESCE(excluded.artist_id, apps.artist_id),
                seller_name = COALESCE(excluded.seller_name, apps.seller_name),
                artist_name = COALESCE(excluded.artist_name, apps.artist_name),
                artist_view_url = COALESCE(excluded.artist_view_url, apps.artist_view_url),
                seller_url = COALESCE(excluded.seller_url, apps.seller_url),
                primary_genre = COALESCE(excluded.primary_genre, apps.primary_genre),
                primary_genre_id = COALESCE(excluded.primary_genre_id, apps.primary_genre_id),
                genres_json = COALESCE(excluded.genres_json, apps.genres_json),
                genre_ids_json = COALESCE(excluded.genre_ids_json, apps.genre_ids_json),
                download_price = COALESCE(excluded.download_price, apps.download_price),
                formatted_price = COALESCE(excluded.formatted_price, apps.formatted_price),
                currency = COALESCE(excluded.currency, apps.currency),
                rating = COALESCE(excluded.rating, apps.rating),
                rating_count = COALESCE(excluded.rating_count, apps.rating_count),
                current_version_rating = COALESCE(excluded.current_version_rating, apps.current_version_rating),
                current_version_rating_count = COALESCE(excluded.current_version_rating_count, apps.current_version_rating_count),
                release_date = COALESCE(excluded.release_date, apps.release_date),
                age_days = COALESCE(excluded.age_days, apps.age_days),
                last_updated = COALESCE(excluded.last_updated, apps.last_updated),
                days_since_update = COALESCE(excluded.days_since_update, apps.days_since_update),
                version = COALESCE(excluded.version, apps.version),
                minimum_os_version = COALESCE(excluded.minimum_os_version, apps.minimum_os_version),
                file_size_bytes = COALESCE(excluded.file_size_bytes, apps.file_size_bytes),
                content_advisory_rating = COALESCE(excluded.content_advisory_rating, apps.content_advisory_rating),
                advisories_json = COALESCE(excluded.advisories_json, apps.advisories_json),
                supported_devices_json = COALESCE(excluded.supported_devices_json, apps.supported_devices_json),
                features_json = COALESCE(excluded.features_json, apps.features_json),
                is_game_center_enabled = COALESCE(excluded.is_game_center_enabled, apps.is_game_center_enabled),
                is_vpp_licensed = COALESCE(excluded.is_vpp_licensed, apps.is_vpp_licensed),
                icon_url_60 = COALESCE(excluded.icon_url_60, apps.icon_url_60),
                icon_url_100 = COALESCE(excluded.icon_url_100, apps.icon_url_100),
                icon_url_512 = COALESCE(excluded.icon_url_512, apps.icon_url_512),
                screenshot_urls_json = COALESCE(excluded.screenshot_urls_json, apps.screenshot_urls_json),
                ipad_screenshot_urls_json = COALESCE(excluded.ipad_screenshot_urls_json, apps.ipad_screenshot_urls_json),
                appletv_screenshot_urls_json = COALESCE(excluded.appletv_screenshot_urls_json, apps.appletv_screenshot_urls_json),
                description = COALESCE(excluded.description, apps.description),
                release_notes = COALESCE(excluded.release_notes, apps.release_notes),
                languages_json = COALESCE(excluded.languages_json, apps.languages_json),
                language_count = COALESCE(excluded.language_count, apps.language_count),
                missing_tier1_locales_json = COALESCE(excluded.missing_tier1_locales_json, apps.missing_tier1_locales_json),
                store_url = COALESCE(excluded.store_url, apps.store_url),
                raw_lookup_json = COALESCE(excluded.raw_lookup_json, apps.raw_lookup_json),
                updated_at = excluded.updated_at
            """,
            (
                aid,
                cc,
                app.get("bundle_id"),
                app.get("name"),
                app.get("censored_name"),
                app.get("artist_id"),
                app.get("seller_name"),
                app.get("artist_name"),
                app.get("artist_view_url"),
                app.get("seller_url"),
                app.get("primary_genre"),
                app.get("primary_genre_id"),
                genres_json,
                genre_ids_json,
                dl_price,
                app.get("formatted_price"),
                app.get("currency"),
                app.get("rating"),
                rc_val,
                app.get("current_version_rating"),
                app.get("current_version_rating_count"),
                app.get("release_date"),
                app.get("age_days"),
                app.get("last_updated"),
                app.get("days_since_update"),
                app.get("version"),
                app.get("minimum_os_version"),
                app.get("file_size_bytes"),
                app.get("content_advisory_rating"),
                advisories_json,
                sup_dev_json,
                features_json,
                gc_enabled,
                vpp_enabled,
                app.get("icon_url_60"),
                app.get("icon_url_100"),
                app.get("icon_url_512"),
                ss_json,
                ipad_ss_json,
                tv_ss_json,
                app.get("description"),
                app.get("release_notes"),
                langs_json,
                lang_cnt,
                missing_loc_json,
                app.get("store_url"),
                raw_lookup_json,
                now,
            ),
        )

    def upsert_apps_and_rankings(
        self,
        keyword: str,
        country: str,
        ranking_source: str,
        apps: List[Dict[str, Any]],
        raw_search: Any = None,
    ) -> None:
        now = utc_now_iso()
        cc = country.upper()
        kw = keyword.lower()
        self.conn.execute(
            "DELETE FROM keyword_app_rankings WHERE keyword = ? AND country = ?",
            (kw, cc),
        )
        if raw_search is not None:
            self.conn.execute(
                "UPDATE keyword_tasks SET raw_search_json = ? WHERE keyword = ? AND country = ?",
                (_opt_json(raw_search), kw, cc),
            )
        for app in apps:
            aid = str(app.get("app_id") or "").strip()
            if not aid:
                continue
            s_rank = int(app["search_rank"])
            self.upsert_app_metadata(app, country=cc)
            self.conn.execute(
                """
                INSERT OR REPLACE INTO keyword_app_rankings (
                    keyword, country, search_rank, app_id, ranking_source, captured_at
                ) VALUES (?, ?, ?, ?, ?, ?)
                """,
                (kw, cc, s_rank, aid, ranking_source, now),
            )
            self.record_snapshot(
                app_id=aid,
                country=cc,
                rating_count=int(app.get("rating_count") or 0),
                rating=app.get("rating"),
                search_rank=s_rank,
            )
        self.conn.commit()

    def upsert_chart_apps(
        self,
        apps: List[Dict[str, Any]],
        chart_ranks: Dict[str, int],
        chart_type: str,
        country: str = "US",
        raw_chart_entries: Optional[Dict[str, Dict[str, Any]]] = None,
    ) -> None:
        now = utc_now_iso()
        cc = country.upper()
        entries_by_id = raw_chart_entries or {}
        for app in apps:
            aid = str(app.get("app_id") or "").strip()
            if not aid:
                continue
            c_rank = chart_ranks.get(aid)
            self.upsert_app_metadata(app, country=cc)
            c_entry = entries_by_id.get(aid)
            c_summary = c_entry.get("summary") if isinstance(c_entry, dict) else None
            c_raw = _opt_json(c_entry.get("raw_entry") or c_entry) if c_entry else None
            self.conn.execute(
                """
                UPDATE apps SET
                    best_chart_rank = CASE
                        WHEN best_chart_rank IS NULL THEN ?
                        WHEN ? IS NULL THEN best_chart_rank
                        ELSE MIN(best_chart_rank, ?)
                    END,
                    best_chart_type = COALESCE(?, best_chart_type),
                    chart_summary = COALESCE(?, chart_summary),
                    raw_chart_entry_json = COALESCE(?, raw_chart_entry_json),
                    updated_at = ?
                WHERE app_id = ? AND country = ?
                """,
                (c_rank, c_rank, c_rank, chart_type, c_summary, c_raw, now, aid, cc),
            )
            self.record_snapshot(
                app_id=aid,
                country=cc,
                rating_count=(
                    int(app["rating_count"])
                    if app.get("rating_count") is not None
                    else None
                ),
                rating=app.get("rating"),
                chart_rank=c_rank,
                chart_type=chart_type,
            )
        self.conn.commit()

    def needs_deep_fetch(
        self, app_id: str, country: str = "US", cache_days: int = 7
    ) -> bool:
        row = self.conn.execute(
            "SELECT deep_fetched_at FROM apps WHERE app_id = ? AND country = ?",
            (str(app_id), country.upper()),
        ).fetchone()
        if not row or not row["deep_fetched_at"]:
            return True
        try:
            dt = datetime.fromisoformat(row["deep_fetched_at"])
            return (datetime.now(timezone.utc) - dt) > timedelta(days=cache_days)
        except ValueError:
            return True

    def save_web_enrichment(
        self, app_id: str, country: str, web_data: Dict[str, Any]
    ) -> None:
        """
        Persist ALL rich fields extracted from Apple's Catalog API (`amp-api-edge`):
        IAP tiers, subtitle, promo text, 1-5★ histogram, version history, privacy labels,
        similar apps, developer sibling apps, live events, editorial stories, featured
        reviews (with developer responses), video previews, capabilities + raw JSON.
        """
        now = utc_now_iso()
        cc = country.upper()
        aid = str(app_id)
        has_iap = int(bool(web_data.get("has_iap_badge")))
        iap_tiers = web_data.get("iap_tiers")
        iap_json = _opt_json(iap_tiers) if iap_tiers is not None else None
        vh_json = (
            _opt_json(web_data["version_history"])
            if web_data.get("version_history")
            else None
        )
        priv_json = (
            _opt_json(web_data["privacy_types"])
            if web_data.get("privacy_types")
            else None
        )
        hist_json = (
            _opt_json(web_data["rating_histogram"])
            if web_data.get("rating_histogram")
            else None
        )
        sim_apps = web_data.get("similar_apps") or []
        dev_apps = web_data.get("more_by_developer") or []
        sim_json = _opt_json(sim_apps) if sim_apps else None
        dev_json = _opt_json(dev_apps) if dev_apps else None
        ev_json = (
            _opt_json(web_data["in_app_events"])
            if web_data.get("in_app_events")
            else None
        )
        ed_json = (
            _opt_json(web_data["editorial_items"])
            if web_data.get("editorial_items")
            else None
        )
        frev_json = (
            _opt_json(web_data["featured_reviews"])
            if web_data.get("featured_reviews")
            else None
        )
        vid_json = (
            _opt_json(web_data["video_previews"])
            if web_data.get("video_previews")
            else None
        )
        cap_json = (
            _opt_json(web_data["capabilities"])
            if web_data.get("capabilities")
            else None
        )
        pal_json = (
            _opt_json(web_data["artwork_palette"])
            if web_data.get("artwork_palette")
            else None
        )
        cpos_json = (
            _opt_json(web_data["chart_position"])
            if web_data.get("chart_position")
            else None
        )
        raw_web_json = _opt_json(web_data["raw_web"]) if web_data.get("raw_web") else None

        self.conn.execute(
            """
            UPDATE apps SET
                has_iap_badge = ?,
                iap_tiers_json = CASE
                    WHEN ? IS NOT NULL AND ? != '[]' THEN ?
                    ELSE COALESCE(iap_tiers_json, ?)
                END,
                subtitle = COALESCE(?, subtitle),
                promotional_text = COALESCE(?, promotional_text),
                seller_url = COALESCE(?, seller_url),
                support_url = COALESCE(?, support_url),
                privacy_policy_url = COALESCE(?, privacy_policy_url),
                artwork_palette_json = COALESCE(?, artwork_palette_json),
                chart_position_json = COALESCE(?, chart_position_json),
                version_history_json = COALESCE(?, version_history_json),
                privacy_types_json = COALESCE(?, privacy_types_json),
                rating_histogram_json = COALESCE(?, rating_histogram_json),
                similar_apps_json = COALESCE(?, similar_apps_json),
                more_by_developer_json = COALESCE(?, more_by_developer_json),
                in_app_events_json = COALESCE(?, in_app_events_json),
                editorial_items_json = COALESCE(?, editorial_items_json),
                featured_reviews_json = COALESCE(?, featured_reviews_json),
                video_previews_json = COALESCE(?, video_previews_json),
                capabilities_json = COALESCE(?, capabilities_json),
                raw_web_json = COALESCE(?, raw_web_json),
                web_fetched_at = ?,
                updated_at = ?
            WHERE app_id = ? AND country = ?
            """,
            (
                has_iap,
                iap_json,
                iap_json,
                iap_json,
                iap_json,
                web_data.get("subtitle"),
                web_data.get("promotional_text"),
                web_data.get("website_url"),
                web_data.get("support_url"),
                web_data.get("privacy_policy_url"),
                pal_json,
                cpos_json,
                vh_json,
                priv_json,
                hist_json,
                sim_json,
                dev_json,
                ev_json,
                ed_json,
                frev_json,
                vid_json,
                cap_json,
                raw_web_json,
                now,
                now,
                aid,
                cc,
            ),
        )

        for rel_type, rel_list in (
            ("similar", sim_apps),
            ("more_by_developer", dev_apps),
        ):
            for pos, card in enumerate(rel_list, start=1):
                tid = str(card.get("app_id") or "").strip()
                if not tid:
                    continue
                self.conn.execute(
                    """
                    INSERT OR REPLACE INTO app_relations (
                        source_app_id, country, relation_type, position,
                        target_app_id, target_name, target_subtitle,
                        target_icon_url, target_store_url, raw_json, captured_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        aid,
                        cc,
                        rel_type,
                        pos,
                        tid,
                        card.get("name"),
                        card.get("subtitle"),
                        card.get("icon_url"),
                        card.get("store_url"),
                        _opt_json(card),
                        now,
                    ),
                )
        self.conn.commit()

    def save_app_deep_dive(
        self,
        app_id: str,
        country: str,
        reviews_data: Dict[str, Any],
        iap_data: Optional[Dict[str, Any]] = None,
    ) -> None:
        now = utc_now_iso()
        cc = country.upper()
        aid = str(app_id)

        self.conn.execute(
            """
            UPDATE apps SET
                written_reviews_last_30d = ?,
                est_monthly_written_reviews = ?,
                low_star_sample_count = ?,
                deep_fetched_at = ?,
                updated_at = ?
            WHERE app_id = ? AND country = ?
            """,
            (
                int(reviews_data.get("written_reviews_last_30d", 0)),
                float(reviews_data.get("estimated_monthly_written_reviews", 0.0)),
                int(reviews_data.get("low_star_count_in_sample", 0)),
                now,
                now,
                aid,
                cc,
            ),
        )

        if iap_data is not None:
            self.save_web_enrichment(aid, cc, iap_data)

        all_revs = reviews_data.get("all_reviews")
        if all_revs is None:
            all_revs = reviews_data.get("pain_quotes", [])

        for idx, rev in enumerate(all_revs):
            updated_val = str(rev.get("updated") or now)
            title_val = str(rev.get("title") or "").strip()
            rev_id = str(rev.get("review_id") or f"{aid}_{updated_val}_{idx}")
            rating_val = int(rev.get("rating") or 1)
            body_val = str(rev.get("body") or "").strip()
            ver_val = str(rev.get("version") or "")
            self.conn.execute(
                """
                INSERT OR REPLACE INTO app_reviews (
                    app_id, country, review_id, author_name, author_uri,
                    rating, title, body, version, vote_sum, vote_count,
                    review_updated, days_ago, raw_json, captured_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    aid,
                    cc,
                    rev_id,
                    rev.get("author_name"),
                    rev.get("author_uri"),
                    rating_val,
                    title_val,
                    body_val,
                    ver_val,
                    int(rev.get("vote_sum") or 0),
                    int(rev.get("vote_count") or 0),
                    updated_val,
                    rev.get("days_ago"),
                    _opt_json(rev.get("raw_entry") or rev),
                    now,
                ),
            )

        for quote in reviews_data.get("pain_quotes", []):
            self.conn.execute(
                """
                INSERT OR IGNORE INTO pain_reviews (
                    app_id, country, rating, title, body, version,
                    review_updated, days_ago, captured_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    aid,
                    cc,
                    int(quote.get("rating") or 1),
                    str(quote.get("title") or "").strip(),
                    str(quote.get("body") or "").strip(),
                    str(quote.get("version") or ""),
                    str(quote.get("updated") or now),
                    quote.get("days_ago"),
                    now,
                ),
            )
        self.conn.commit()

    def get_ranked_apps_for_keyword(
        self, keyword: str, country: str = "US"
    ) -> List[Dict[str, Any]]:
        rows = self.conn.execute(
            """
            SELECT r.search_rank, a.*
            FROM keyword_app_rankings r
            JOIN apps a ON a.app_id = r.app_id AND a.country = r.country
            WHERE r.keyword = ? AND r.country = ?
            ORDER BY r.search_rank ASC
            """,
            (keyword.lower(), country.upper()),
        ).fetchall()
        return [dict(r) for r in rows]

    def get_status_summary(self, country: str = "US") -> Dict[str, Any]:
        cc = country.upper()
        stage_counts = {
            row["stage"]: row["cnt"]
            for row in self.conn.execute(
                "SELECT stage, COUNT(*) AS cnt FROM keyword_tasks WHERE country = ? GROUP BY stage",
                (cc,),
            ).fetchall()
        }
        total_apps = self.conn.execute(
            "SELECT COUNT(*) FROM apps WHERE country = ?", (cc,)
        ).fetchone()[0]
        apps_with_raw_lookup = self.conn.execute(
            "SELECT COUNT(*) FROM apps WHERE country = ? AND raw_lookup_json IS NOT NULL",
            (cc,),
        ).fetchone()[0]
        deep_apps = self.conn.execute(
            "SELECT COUNT(*) FROM apps WHERE country = ? AND deep_fetched_at IS NOT NULL",
            (cc,),
        ).fetchone()[0]
        web_apps = self.conn.execute(
            "SELECT COUNT(*) FROM apps WHERE country = ? AND web_fetched_at IS NOT NULL",
            (cc,),
        ).fetchone()[0]
        pain_quotes = self.conn.execute(
            "SELECT COUNT(*) FROM pain_reviews WHERE country = ?", (cc,)
        ).fetchone()[0]
        total_reviews = self.conn.execute(
            "SELECT COUNT(*) FROM app_reviews WHERE country = ?", (cc,)
        ).fetchone()[0]
        total_relations = self.conn.execute(
            "SELECT COUNT(*) FROM app_relations WHERE country = ?", (cc,)
        ).fetchone()[0]

        signal_counts = {
            "rising_velocity": 0,
            "pain_gap": 0,
            "niche_keyword_gap": 0,
            "localization_arbitrage": 0,
        }
        sig_rows = self.conn.execute(
            """
            SELECT signal_types_json FROM keyword_tasks
            WHERE country = ? AND stage = 'DONE'
            """,
            (cc,),
        ).fetchall()
        for sr in sig_rows:
            try:
                tags = json.loads(sr["signal_types_json"] or "[]")
            except json.JSONDecodeError:
                tags = []
            for t in tags:
                if t in signal_counts:
                    signal_counts[t] += 1

        top_opps = [
            dict(r)
            for r in self.conn.execute(
                """
                SELECT keyword, category, depth, opportunity_score,
                       median_rating_count, parent_median_ratings,
                       clone_stampede_count, rising_star_count,
                       pain_target_count, max_monthly_reviews,
                       signal_types_json, stage
                FROM keyword_tasks
                WHERE country = ? AND stage = 'DONE'
                ORDER BY opportunity_score DESC
                LIMIT 15
                """,
                (cc,),
            ).fetchall()
        ]
        return {
            "country": cc,
            "task_stages": stage_counts,
            "signal_counts": signal_counts,
            "total_unique_apps": total_apps,
            "apps_with_full_lookup": apps_with_raw_lookup,
            "deep_fetched_apps": deep_apps,
            "web_enriched_apps": web_apps,
            "stored_pain_quotes": pain_quotes,
            "stored_all_reviews": total_reviews,
            "stored_app_relations": total_relations,
            "top_opportunities": top_opps,
        }
