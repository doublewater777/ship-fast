#!/usr/bin/env python3
"""
Rate-limited, resumable batch scanner & 4-Signal Classifier for Opportunity Radar.

Detects all 4 PRD Section 3.2 high-win-rate opportunity types:
  1. rising_velocity        (新秀黑马信号: <=120d newcomer with high rating/review velocity or chart entry)
  2. pain_gap               (高需求低满意度缝隙: established incumbents <4.0★, >270d stale, or heavy 1-2★ pain)
  3. niche_keyword_gap      (长尾关键字红利: child drop-off vs parent seed or indie-accessible specific phrase)
  4. localization_arbitrage (跨区本地化套利: US demand proven + Top 5 missing >=2.5 Tier-1 locales)
"""

from __future__ import annotations

import json
import random
import re
import time
from typing import Any, Callable, Dict, List, Optional, Sequence

from radar.db import RadarDB
from radar.sources import (
    TARGET_GENRES,
    RateLimitHTTPError,
    fetch_app_store_iap,
    fetch_category_chart,
    fetch_recent_reviews,
    fetch_search_hints,
    lookup_apps,
    search_keyword_landscape,
)

SIGNAL_LABELS: Dict[str, str] = {
    "rising_velocity": "🚀 新秀黑马",
    "pain_gap": "🔥 痛点缝隙",
    "niche_keyword_gap": "🎯 长尾词红利",
    "localization_arbitrage": "🌍 跨区套利",
}

BRAND_NOISE_RE = re.compile(
    r"(?:\b(?:google|apple|microsoft|amazon|claude|anthropic|chatgpt|openai|"
    r"tiktok|instagram|facebook|whatsapp|youtube|netflix|spotify|carefirst|"
    r"headway|rythm\s+health|jacquie\s+lawson|superbot|my\s+account|login|"
    r"portal|traytrack|petcheck|discogs|axelog|tassutie|guitarbeats|filmframe|"
    r"mantan|wafu|scanterms)\b|sherwin-williams|lumos\s+sauna|sisu\s+sauna|"
    r"lucky\s+sauna|scout\s+for\s+pet|connect\s+pelvic|family\s+finder\s+tt|"
    r"frames\s+edit\s+and\s+organize|ome\s*\.?\s*tv|\binc\.|\.gg\b|"
    r"[–—©®™:|+]|\s-\w|\w-\s|\bby\s+(?!side\b|step\b|frame\b|number\b|hand\b)[a-z]{2,})",
    re.I,
)

UTILITY_NOUNS = {
    "timer",
    "scanner",
    "meter",
    "tracker",
    "calculator",
    "maker",
    "organizer",
    "organiser",
    "schedule",
    "log",
    "cleaner",
    "finder",
    "chart",
    "recorder",
    "reader",
    "converter",
    "widget",
    "diary",
    "planner",
    "measure",
    "timelapse",
    "compressor",
    "reminder",
    "counter",
    "checklist",
    "teleprompter",
    "inventory",
    "strip",
}


def is_brand_or_portal_query(kw: str, top_apps: List[Dict[str, Any]]) -> bool:
    """Filter out navigational big-tech brand searches and B2C account login portals."""
    cleaned = kw.strip().lower()
    if BRAND_NOISE_RE.search(cleaned):
        return True
    if (
        len(top_apps) >= 2
        and all(int(a.get("rating_count") or 0) > 250000 for a in top_apps[:2])
        and len(cleaned.split()) <= 2
    ):
        return True
    return False


class EndpointRateLimiter:
    """Per-endpoint minimum interval + jitter + HTTP 429/403 exponential cooldown."""

    DEFAULT_INTERVALS: Dict[str, float] = {
        "hints": 1.2,
        "charts": 1.5,
        "landscape": 3.3,
        "reviews": 1.5,
        "web_iap": 4.0,
    }

    def __init__(
        self,
        intervals: Optional[Dict[str, float]] = None,
        jitter_ratio: float = 0.15,
        sleep_fn: Callable[[float], None] = time.sleep,
    ) -> None:
        self.intervals = dict(self.DEFAULT_INTERVALS)
        if intervals:
            self.intervals.update(intervals)
        self.jitter_ratio = max(0.0, jitter_ratio)
        self._sleep = sleep_fn
        self._last_call: Dict[str, float] = {}

    def wait(self, bucket: str) -> None:
        base = self.intervals.get(bucket, 2.0)
        if base <= 0:
            return
        now = time.monotonic()
        elapsed = now - self._last_call.get(bucket, 0.0)
        jitter = base * random.uniform(0.0, self.jitter_ratio)
        target = base + jitter
        if elapsed < target:
            self._sleep(target - elapsed)
        self._last_call[bucket] = time.monotonic()

    def call_with_backoff(
        self,
        bucket: str,
        fn: Callable[..., Any],
        *args: Any,
        max_rate_retries: int = 3,
        **kwargs: Any,
    ) -> Any:
        for attempt in range(max_rate_retries + 1):
            self.wait(bucket)
            try:
                return fn(*args, **kwargs)
            except RateLimitHTTPError as exc:
                if attempt >= max_rate_retries:
                    raise
                cooldown = min(
                    120.0, (15.0 * (2 ** attempt)) + random.uniform(1.0, 5.0)
                )
                print(
                    f"   [RateLimit {exc.status_code}] Bucket '{bucket}' cooling down {cooldown:.1f}s..."
                )
                self._sleep(cooldown)


def is_app_rising_star(
    app: Dict[str, Any], delta_info: Optional[Dict[str, Any]] = None
) -> bool:
    """
    Distinguish a genuine Rising Star newcomer from a 0-review Vibe-Coding clone:
      - Launched within <= 120 days AND
      - Shows real traction: >=15 ratings with >=0.25 ratings/day, OR >=4 monthly
        written reviews, OR entered Category Top 100 chart, OR surged in 7-14d snapshots.
    """
    age = app.get("age_days")
    if age is None or int(age) > 120:
        return False
    rc = int(app.get("rating_count") or 0)
    daily_rate = rc / max(int(age), 1)
    monthly_written = float(app.get("est_monthly_written_reviews") or 0.0)
    chart_rank = app.get("best_chart_rank")

    if rc >= 15 and daily_rate >= 0.25:
        return True
    if rc >= 10 and monthly_written >= 4.0:
        return True
    if chart_rank is not None and int(chart_rank) <= 100 and rc >= 8:
        return True
    if delta_info:
        if int(delta_info.get("rating_delta") or 0) >= 10:
            return True
        if int(delta_info.get("rank_jump") or 0) >= 5 and rc >= 8:
            return True
    return False


def classify_four_signals_and_score(
    task_row: Dict[str, Any],
    top_apps: List[Dict[str, Any]],
    parent_median_ratings: Optional[int] = None,
    velocity_deltas: Optional[Dict[str, Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """
    Evaluate all 4 PRD Section 3.2 signals AND compute the 0-100 Indie Win-Rate Score.
    """
    deltas = velocity_deltas or {}
    top5 = top_apps[:5]
    top15 = top_apps[:15]
    kw = str(task_row.get("keyword") or "")
    depth = int(task_row.get("depth") or 0)
    median_rc = int(task_row.get("median_rating_count") or 0)
    stampede = int(task_row.get("clone_stampede_count") or 0)
    pain_cnt = int(task_row.get("pain_target_count") or 0)
    crowded = bool(task_row.get("is_vibe_coding_crowded"))

    if is_brand_or_portal_query(kw, top_apps):
        return {
            "total": 15.0,
            "is_brand_noise": True,
            "signals": [],
            "rising_star_count": 0,
            "parent_median_ratings": parent_median_ratings,
            "niche_gap_ratio": None,
            "max_monthly_reviews": 0.0,
            "top5_missing_locale_avg": 0.0,
            "breakdown": {
                "demand_25": 5.0,
                "pain_gap_30": 0.0,
                "competition_arbitrage_25": 0.0,
                "execution_safety_20": 10.0,
            },
        }

    max_monthly_rev = max(
        (float(a.get("est_monthly_written_reviews") or 0.0) for a in top5),
        default=0.0,
    )
    max_top5_rc = max((int(a.get("rating_count") or 0) for a in top5), default=0)

    # Signal 1: 新秀黑马信号 (rising_velocity)
    rising_apps = [
        a for a in top15 if is_app_rising_star(a, deltas.get(str(a.get("app_id"))))
    ]
    rising_star_count = len(rising_apps)

    # Signal 2: 高需求低满意度缝隙 (pain_gap)
    low_rated_in_top5 = sum(
        1
        for a in top5
        if a.get("rating") is not None
        and float(a["rating"]) < 4.2
        and int(a.get("rating_count") or 0) >= 25
    )
    stale_in_top5 = sum(
        1
        for a in top5
        if a.get("days_since_update") is not None
        and int(a["days_since_update"]) >= 270
        and int(a.get("rating_count") or 0) >= 25
    )
    heavy_complaints_in_top5 = any(
        int(a.get("low_star_sample_count") or 0) >= 8
        and int(a.get("rating_count") or 0) >= 100
        for a in top5
    )
    has_pain_gap = (
        pain_cnt >= 1
        or low_rated_in_top5 >= 1
        or stale_in_top5 >= 1
        or heavy_complaints_in_top5
    ) and (max_top5_rc >= 30)

    # Signal 3: 长尾关键字红利 (niche_keyword_gap)
    niche_gap_ratio: Optional[float] = None
    if (
        depth >= 1
        and parent_median_ratings is not None
        and parent_median_ratings > 0
    ):
        niche_gap_ratio = round(median_rc / float(parent_median_ratings), 3)

    indie_slots_in_top5 = sum(
        1 for a in top5 if 5 <= int(a.get("rating_count") or 0) <= 600
    )
    giants_top3 = sum(
        1
        for a in top_apps[:3]
        if int(a.get("rating_count") or 0) > 50000
        and float(a.get("rating") or 0.0) >= 4.7
    )

    has_niche_gap = False
    if not crowded and max_top5_rc >= 25 and giants_top3 < 2:
        if (
            depth >= 1
            and niche_gap_ratio is not None
            and niche_gap_ratio <= 0.5
            and (median_rc >= 5 or max_top5_rc >= 40)
        ):
            has_niche_gap = True
        elif (
            len(kw.split()) >= 2
            and 15 <= median_rc <= 650
            and indie_slots_in_top5 >= 2
        ):
            has_niche_gap = True

    # Signal 4: 跨区本地化套利 (localization_arbitrage)
    missing_counts = []
    proven_top5_missing = []
    for a in top5:
        raw_missing = a.get("missing_tier1_locales_json")
        locs: List[str] = []
        if isinstance(raw_missing, str):
            try:
                locs = json.loads(raw_missing)
            except json.JSONDecodeError:
                locs = []
        elif isinstance(a.get("missing_tier1_locales"), list):
            locs = a["missing_tier1_locales"]
        missing_counts.append(len(locs))
        if int(a.get("rating_count") or 0) >= 20:
            proven_top5_missing.append(len(locs))

    avg_missing = (
        sum(missing_counts) / len(missing_counts) if missing_counts else 0.0
    )
    proven_avg_missing = (
        sum(proven_top5_missing) / len(proven_top5_missing)
        if proven_top5_missing
        else 0.0
    )
    has_loc_arbitrage = (
        not crowded
        and max_top5_rc >= 120
        and len(proven_top5_missing) >= 2
        and proven_avg_missing >= 2.5
    )

    signals: List[str] = []
    if rising_star_count >= 1 and not crowded:
        signals.append("rising_velocity")
    if has_pain_gap:
        signals.append("pain_gap")
    if has_niche_gap:
        signals.append("niche_keyword_gap")
    if has_loc_arbitrage:
        signals.append("localization_arbitrage")

    # 1. Demand (0-25)
    demand = 0.0
    if 30 <= median_rc <= 15000:
        demand += 13.0
    elif median_rc > 15000:
        demand += 10.0
    elif median_rc >= 8 or max_top5_rc >= 80:
        demand += 7.0

    if max_monthly_rev >= 10:
        demand += 12.0
    elif max_monthly_rev >= 3:
        demand += 9.0
    elif max_monthly_rev >= 1:
        demand += 5.0
    if rising_star_count >= 1:
        demand += 4.0
    demand = min(25.0, demand)

    # 2. Pain Gap (0-30)
    pain = min(18.0, pain_cnt * 7.5)
    pain += min(12.0, low_rated_in_top5 * 5.0 + stale_in_top5 * 4.0)
    if heavy_complaints_in_top5:
        pain += 4.0
    pain = min(30.0, pain)

    # 3. Competition, Long-Tail & Localization Arbitrage (0-25)
    comp = 14.0
    if stampede >= 5:
        comp -= 14.0
    elif stampede >= 3:
        comp -= 6.0

    if giants_top3 >= 3:
        comp -= 10.0
    elif giants_top3 == 2:
        comp -= 5.0

    if has_niche_gap:
        comp += 4.0
    comp += min(7.0, proven_avg_missing * 1.6)
    comp = max(0.0, min(25.0, comp))

    # 4. Execution & Cost Safety (0-20)
    cost_profile = str(task_row.get("cost_profile") or "on_device")
    exec_score = 19.0 if cost_profile == "on_device" else 15.0

    total = round(demand + pain + comp + exec_score, 1)
    return {
        "total": total,
        "is_brand_noise": False,
        "signals": signals,
        "rising_star_count": rising_star_count,
        "parent_median_ratings": parent_median_ratings,
        "niche_gap_ratio": niche_gap_ratio,
        "max_monthly_reviews": round(max_monthly_rev, 1),
        "top5_missing_locale_avg": round(avg_missing, 2),
        "breakdown": {
            "demand_25": round(demand, 1),
            "pain_gap_30": round(pain, 1),
            "competition_arbitrage_25": round(comp, 1),
            "execution_safety_20": round(exec_score, 1),
        },
    }


def backfill_existing_signals(db: RadarDB, country: str = "US") -> int:
    """
    Re-evaluate all already-scanned rows in `keyword_tasks` and automatically
    downgrade navigational brand / portal noise to `SKIPPED_LOW_SIGNAL`.
    """
    cc = country.upper()
    rows = db.conn.execute(
        """
        SELECT * FROM keyword_tasks
        WHERE country = ? AND stage IN ('DONE', 'SKIPPED_LOW_SIGNAL')
        ORDER BY depth ASC, seed_order ASC
        """,
        (cc,),
    ).fetchall()

    updated = 0
    for r in rows:
        task_dict = dict(r)
        kw = task_dict["keyword"]
        ranked_apps = db.get_ranked_apps_for_keyword(kw, cc)
        parent_med = (
            db.get_parent_median_ratings(task_dict["source_seed"], cc)
            if int(task_dict.get("depth") or 0) >= 1
            else None
        )
        deltas = db.get_app_velocity_deltas(
            [a["app_id"] for a in ranked_apps[:15]], cc
        )
        res = classify_four_signals_and_score(
            task_dict, ranked_apps, parent_med, deltas
        )
        new_stage = (
            "SKIPPED_LOW_SIGNAL"
            if res.get("is_brand_noise")
            else task_dict["stage"]
        )
        db.conn.execute(
            """
            UPDATE keyword_tasks SET
                stage = ?,
                opportunity_score = ?,
                rising_star_count = ?,
                parent_median_ratings = ?,
                niche_gap_ratio = ?,
                max_monthly_reviews = ?,
                top5_missing_locale_avg = ?,
                signal_types_json = ?,
                score_breakdown_json = ?
            WHERE keyword = ? AND country = ?
            """,
            (
                new_stage,
                res["total"],
                res["rising_star_count"],
                res["parent_median_ratings"],
                res["niche_gap_ratio"],
                res["max_monthly_reviews"],
                res["top5_missing_locale_avg"],
                json.dumps(res["signals"], ensure_ascii=False),
                json.dumps(res["breakdown"], ensure_ascii=False),
                kw,
                cc,
            ),
        )
        updated += 1
    db.conn.commit()
    return updated


def _extract_clean_topic_phrase(app_name: str) -> Optional[str]:
    """Extract a 2-3 word generic utility phrase (never brand names) from a chart app title."""
    parts = re.split(r"[:\-–—·|]", app_name)
    candidates = parts[1:] + parts[:1]
    for seg in candidates:
        cleaned = re.sub(r"[^a-zA-Z0-9\s]", " ", seg).strip().lower()
        if BRAND_NOISE_RE.search(cleaned):
            continue
        words = [
            w
            for w in cleaned.split()
            if len(w) >= 2 and w not in {"app", "for", "the", "pro", "ai", "by", "my"}
        ]
        if 2 <= len(words) <= 4 and any(w in UTILITY_NOUNS for w in words):
            return " ".join(words[:3])
    return None


class BatchScanner:
    """Coordinates resumable L1 -> L3 -> (L4 + L5) scanning + L2 Chart Rising Star patrol."""

    def __init__(
        self,
        db: RadarDB,
        limiter: Optional[EndpointRateLimiter] = None,
        country: str = "US",
        expand_top_hints: int = 3,
        deep_dive_top_apps: int = 3,
        enable_web_iap: bool = True,
        sources_override: Optional[Dict[str, Callable[..., Any]]] = None,
    ) -> None:
        self.db = db
        self.limiter = limiter or EndpointRateLimiter()
        self.country = country.upper()
        self.expand_top_hints = max(0, expand_top_hints)
        self.deep_dive_top_apps = max(1, deep_dive_top_apps)
        self.enable_web_iap = enable_web_iap

        src = sources_override or {}
        self._fetch_hints = src.get("fetch_search_hints", fetch_search_hints)
        self._fetch_chart = src.get("fetch_category_chart", fetch_category_chart)
        self._lookup_apps = src.get("lookup_apps", lookup_apps)
        self._search_landscape = src.get(
            "search_keyword_landscape", search_keyword_landscape
        )
        self._fetch_reviews = src.get("fetch_recent_reviews", fetch_recent_reviews)
        self._fetch_iap = src.get("fetch_app_store_iap", fetch_app_store_iap)

        self._stop_requested = False

    def request_stop(self) -> None:
        self._stop_requested = True

    def scan_category_rising_stars(
        self,
        genre_ids: Optional[Sequence[int]] = None,
        enqueue_discovered: bool = True,
    ) -> Dict[str, Any]:
        gids = list(genre_ids) if genre_ids else list(TARGET_GENRES.keys())
        discovered_apps: List[Dict[str, Any]] = []
        enqueued_keywords: List[str] = []

        for gid in gids:
            if self._stop_requested:
                break
            cat_name = TARGET_GENRES.get(int(gid), "Utilities")
            for chart_type in ("topgrossingapplications", "topfreeapplications"):
                if self._stop_requested:
                    break
                try:
                    entries = self.limiter.call_with_backoff(
                        "charts",
                        self._fetch_chart,
                        int(gid),
                        chart_type,
                        self.country.lower(),
                        100,
                    )
                except Exception as exc:  # noqa: BLE001
                    print(f"   [Warn L2 Chart] genre={gid} {chart_type}: {exc}")
                    continue

                chart_ranks = {
                    str(e["app_id"]): int(e["rank"])
                    for e in entries
                    if e.get("app_id")
                }
                if not chart_ranks:
                    continue

                raw_entries_map = {
                    str(e["app_id"]): e for e in entries if e.get("app_id")
                }
                apps = self.limiter.call_with_backoff(
                    "charts",
                    self._lookup_apps,
                    list(chart_ranks.keys()),
                    self.country.lower(),
                )
                self.db.upsert_chart_apps(
                    apps,
                    chart_ranks,
                    chart_type,
                    country=self.country,
                    raw_chart_entries=raw_entries_map,
                )

                for app in apps:
                    age = app.get("age_days")
                    rc = int(app.get("rating_count") or 0)
                    if age is not None and int(age) <= 120 and 8 <= rc <= 20000:
                        app["best_chart_rank"] = chart_ranks.get(app["app_id"])
                        discovered_apps.append(app)
                        if enqueue_discovered:
                            phrase = _extract_clean_topic_phrase(
                                str(app.get("name") or "")
                            )
                            if phrase:
                                added = self.db.seed_keywords(
                                    [
                                        {
                                            "id": 5,
                                            "seed": phrase,
                                            "category": cat_name,
                                            "genre_id": int(gid),
                                            "intent_type": "tracker_log",
                                            "cost_profile": "on_device",
                                        }
                                    ],
                                    country=self.country,
                                )
                                if added:
                                    enqueued_keywords.append(phrase)

        return {
            "rising_chart_apps_found": len(discovered_apps),
            "enqueued_keywords": enqueued_keywords,
            "sample_apps": discovered_apps[:10],
        }

    def _should_deep_dive(
        self, task_dict: Dict[str, Any], ranked_apps: List[Dict[str, Any]]
    ) -> bool:
        if is_brand_or_portal_query(str(task_dict.get("keyword") or ""), ranked_apps):
            return False
        if int(task_dict.get("result_count") or 0) == 0:
            return False
        if bool(task_dict.get("is_vibe_coding_crowded")):
            return False
        has_potential_rising = any(
            (a.get("age_days") is not None and int(a["age_days"]) <= 120)
            and int(a.get("rating_count") or 0) >= 10
            for a in ranked_apps[:10]
        )
        if has_potential_rising:
            return True
        if (
            int(task_dict.get("median_rating_count") or 0) < 5
            and int(task_dict.get("pain_target_count") or 0) == 0
        ):
            return False
        return True

    def process_single_task(self, task_row: Any) -> str:
        kw = str(task_row["keyword"])
        stage = str(task_row["stage"])
        depth = int(task_row["depth"])

        try:
            if stage == "PENDING":
                new_children = 0
                if (
                    depth == 0
                    and self.expand_top_hints > 0
                    and not BRAND_NOISE_RE.search(kw)
                ):
                    hints = self.limiter.call_with_backoff(
                        "hints", self._fetch_hints, kw, self.country
                    )
                    added = 0
                    enqueued_terms = set()
                    for h in hints:
                        if added >= self.expand_top_hints:
                            break
                        if self.db.enqueue_expanded_hint(
                            h["term"], int(h["rank"]), task_row
                        ):
                            added += 1
                            enqueued_terms.add(h["term"])
                    self.db.save_keyword_hints(
                        kw, self.country, hints, enqueued_terms=enqueued_terms
                    )
                    new_children = added
                self.db.mark_stage(kw, self.country, "HINTS_DONE")
                stage = "HINTS_DONE"
                if new_children:
                    print(f"   [L1 Hints] '{kw}' -> enqueued {new_children} long-tail terms")

            if self._stop_requested:
                return stage

            if stage == "HINTS_DONE":
                landscape = self.limiter.call_with_backoff(
                    "landscape",
                    self._search_landscape,
                    kw,
                    self.country.lower(),
                    20,
                )
                self.db.upsert_apps_and_rankings(
                    kw,
                    self.country,
                    landscape["ranking_source"],
                    landscape["top_apps"],
                    raw_search=landscape.get("raw_search"),
                )
                self.db.mark_stage(
                    kw,
                    self.country,
                    "LANDSCAPE_DONE",
                    extra_fields={
                        "ranking_source": landscape["ranking_source"],
                        "result_count": landscape["result_count"],
                        "median_rating_count": landscape["median_rating_count"],
                        "clone_stampede_count": landscape["clone_stampede_count"],
                        "is_vibe_coding_crowded": int(
                            bool(landscape["is_vibe_coding_crowded"])
                        ),
                        "pain_target_count": landscape["pain_target_count"],
                    },
                )
                stage = "LANDSCAPE_DONE"

            if self._stop_requested:
                return stage

            if stage == "LANDSCAPE_DONE":
                refreshed_task = dict(
                    self.db.conn.execute(
                        "SELECT * FROM keyword_tasks WHERE keyword = ? AND country = ?",
                        (kw, self.country),
                    ).fetchone()
                )
                ranked_apps = self.db.get_ranked_apps_for_keyword(kw, self.country)
                parent_med = (
                    self.db.get_parent_median_ratings(
                        refreshed_task["source_seed"], self.country
                    )
                    if depth >= 1
                    else None
                )

                if not self._should_deep_dive(refreshed_task, ranked_apps):
                    deltas = self.db.get_app_velocity_deltas(
                        [a["app_id"] for a in ranked_apps[:15]], self.country
                    )
                    score_res = classify_four_signals_and_score(
                        refreshed_task, ranked_apps, parent_med, deltas
                    )
                    self.db.mark_stage(
                        kw,
                        self.country,
                        "SKIPPED_LOW_SIGNAL",
                        extra_fields={
                            "opportunity_score": score_res["total"],
                            "rising_star_count": score_res["rising_star_count"],
                            "parent_median_ratings": score_res["parent_median_ratings"],
                            "niche_gap_ratio": score_res["niche_gap_ratio"],
                            "max_monthly_reviews": score_res["max_monthly_reviews"],
                            "top5_missing_locale_avg": score_res[
                                "top5_missing_locale_avg"
                            ],
                            "signal_types_json": json.dumps(
                                score_res["signals"], ensure_ascii=False
                            ),
                            "score_breakdown_json": json.dumps(score_res["breakdown"]),
                        },
                    )
                    return "SKIPPED_LOW_SIGNAL"

                top_incumbents = [
                    a for a in ranked_apps if int(a.get("rating_count") or 0) >= 10
                ][: self.deep_dive_top_apps]
                rising_cands = [
                    a
                    for a in ranked_apps[:10]
                    if (a.get("age_days") is not None and int(a["age_days"]) <= 120)
                    and int(a.get("rating_count") or 0) >= 10
                ][:2]
                seen_ids = set()
                candidates = []
                for item in top_incumbents + rising_cands:
                    if item["app_id"] not in seen_ids:
                        seen_ids.add(item["app_id"])
                        candidates.append(item)

                for cand in candidates:
                    if self._stop_requested:
                        return "LANDSCAPE_DONE"
                    aid = cand["app_id"]
                    if not self.db.needs_deep_fetch(aid, self.country):
                        continue
                    rev_data = self.limiter.call_with_backoff(
                        "reviews", self._fetch_reviews, aid, self.country.lower(), 2
                    )
                    iap_data = None
                    if self.enable_web_iap and float(cand.get("download_price") or 0.0) == 0.0:
                        try:
                            iap_data = self.limiter.call_with_backoff(
                                "web_iap",
                                self._fetch_iap,
                                aid,
                                self.country.lower(),
                                cand.get("store_url"),
                            )
                        except Exception as iap_exc:  # noqa: BLE001
                            print(f"   [Warn L5 IAP] app_id={aid}: {iap_exc}")
                    self.db.save_app_deep_dive(aid, self.country, rev_data, iap_data)

                ranked_apps = self.db.get_ranked_apps_for_keyword(kw, self.country)
                deltas = self.db.get_app_velocity_deltas(
                    [a["app_id"] for a in ranked_apps[:15]], self.country
                )
                score_res = classify_four_signals_and_score(
                    refreshed_task, ranked_apps, parent_med, deltas
                )
                self.db.mark_stage(
                    kw,
                    self.country,
                    "DONE",
                    extra_fields={
                        "opportunity_score": score_res["total"],
                        "rising_star_count": score_res["rising_star_count"],
                        "parent_median_ratings": score_res["parent_median_ratings"],
                        "niche_gap_ratio": score_res["niche_gap_ratio"],
                        "max_monthly_reviews": score_res["max_monthly_reviews"],
                        "top5_missing_locale_avg": score_res[
                            "top5_missing_locale_avg"
                        ],
                        "signal_types_json": json.dumps(
                            score_res["signals"], ensure_ascii=False
                        ),
                        "score_breakdown_json": json.dumps(score_res["breakdown"]),
                    },
                )
                return "DONE"

            return stage

        except Exception as exc:  # noqa: BLE001
            self.db.mark_stage(kw, self.country, "FAILED", error=str(exc))
            print(f"   [Error] '{kw}' failed at {stage}: {exc}")
            return "FAILED"

    def run_batch(
        self,
        max_depth: int = 1,
        category_filter: Optional[str] = None,
        max_tasks: Optional[int] = None,
    ) -> Dict[str, int]:
        run_id = self.db.start_run(
            self.country,
            notes=f"max_depth={max_depth}, category={category_filter or 'ALL'}",
        )
        stats = {"DONE": 0, "SKIPPED_LOW_SIGNAL": 0, "FAILED": 0, "INTERRUPTED": 0}
        processed = 0

        try:
            while not self._stop_requested:
                remaining_cap = (
                    (max_tasks - processed) if max_tasks is not None else 25
                )
                if remaining_cap <= 0:
                    break
                batch = self.db.fetch_unfinished_tasks(
                    country=self.country,
                    max_depth=max_depth,
                    category_filter=category_filter,
                    max_tasks=min(25, remaining_cap),
                )
                if not batch:
                    break

                for row in batch:
                    if self._stop_requested or (
                        max_tasks is not None and processed >= max_tasks
                    ):
                        stats["INTERRUPTED"] += 1
                        break
                    kw = row["keyword"]
                    print(
                        f"[{processed + 1}] Scanning '{kw}' (depth={row['depth']}, resume_stage={row['stage']})..."
                    )
                    final_stage = self.process_single_task(row)
                    processed += 1
                    if final_stage in stats:
                        stats[final_stage] += 1
                    else:
                        stats["INTERRUPTED"] += 1

            self.db.finish_run(
                run_id,
                status="INTERRUPTED" if self._stop_requested else "COMPLETED",
            )
        except Exception:
            self.db.finish_run(run_id, status="ERROR")
            raise

        return stats


def compute_indie_win_score(
    task_row: Dict[str, Any], top_apps: List[Dict[str, Any]]
) -> Dict[str, Any]:
    return classify_four_signals_and_score(task_row, top_apps)
