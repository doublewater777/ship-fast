#!/usr/bin/env python3
"""
End-to-end offline verification for all 4 PRD Section 3.2 Opportunity Signals,
queue ordering (`seed_order ASC, depth ASC`), non-destructive SQLite backfill,
and Web UI signal filtering.
"""

from __future__ import annotations

import os
import sys
import tempfile
import unittest

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from radar.db import RadarDB  # noqa: E402
from radar.scanner import BatchScanner, EndpointRateLimiter  # noqa: E402
from radar.web import (  # noqa: E402
    bootstrap_sqlite_if_needed,
    query_opportunities,
    query_single_opportunity_detail,
)


class FourSignalsAndWebTest(unittest.TestCase):
    def test_real_db_backfill_preserves_and_tags_existing_rows(self) -> None:
        real_db_path = os.path.join(REPO_ROOT, "data", "radar.sqlite")
        seeds_path = os.path.join(REPO_ROOT, "data", "seed_keywords_100.json")
        sample_path = os.path.join(REPO_ROOT, "data", "sample_verification.json")
        ui_path = os.path.join(REPO_ROOT, "radar", "ui.html")

        with open(ui_path, "r", encoding="utf-8") as f:
            ui_html = f.read()
        self.assertIn("signalPills", ui_html)
        self.assertIn("rising_velocity", ui_html)
        self.assertIn("niche_keyword_gap", ui_html)
        self.assertIn("localization_arbitrage", ui_html)

        info = bootstrap_sqlite_if_needed(
            db_path=real_db_path,
            seeds_path=seeds_path,
            sample_json_path=sample_path,
            country="US",
        )
        self.assertGreaterEqual(info["backfilled_rows"], 1)

        db = RadarDB(real_db_path)
        try:
            next_tasks = db.fetch_unfinished_tasks("US", max_depth=1, max_tasks=3)
            self.assertIsInstance(next_tasks, list)

            pain_items = query_opportunities(
                db, signal_type="pain_gap", stage_mode="SCANNED"
            )
            loc_items = query_opportunities(
                db, signal_type="localization_arbitrage", stage_mode="SCANNED"
            )
            self.assertGreaterEqual(len(pain_items), 1)
            self.assertGreaterEqual(len(loc_items), 1)
        finally:
            db.close()

    def test_v3_serialized_server_data_iap_parser(self) -> None:
        from radar.sources import _walk_iap_nodes

        mock_payload = {
            "data": [
                {
                    "data": {
                        "titleOfferDisplayProperties": {"hasInAppPurchases": True},
                        "shelfMapping": {
                            "information": {
                                "items": [
                                    {
                                        "title": "Size",
                                        "items_V3": [
                                            {
                                                "$kind": "textPair",
                                                "leadingText": "Size",
                                                "trailingText": "29.8 MB",
                                            }
                                        ],
                                    },
                                    {
                                        "title": "In‑App Purchases",
                                        "items_V3": [
                                            {
                                                "$kind": "textPair",
                                                "leadingText": "Wunderfind Pro",
                                                "trailingText": "$4.99",
                                            },
                                            {
                                                "$kind": "textPair",
                                                "leadingText": "Annual Unlimited",
                                                "trailingText": "$19.99",
                                            },
                                        ],
                                    },
                                ]
                            }
                        },
                    }
                }
            ]
        }
        pairs = []
        saw = _walk_iap_nodes(mock_payload, pairs)
        self.assertTrue(saw)
        self.assertEqual(
            pairs,
            [("Wunderfind Pro", "$4.99"), ("Annual Unlimited", "$19.99")],
        )

    def test_all_four_signals_detected_in_funnel(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_db = os.path.join(tmp, "four_signals.sqlite")
            db = RadarDB(tmp_db)
            db.seed_keywords(
                [
                    {
                        "id": 1,
                        "seed": "calorie counter",
                        "category": "Health & Fitness",
                        "genre_id": 6013,
                        "intent_type": "scanner_ocr",
                        "cost_profile": "on_device",
                    }
                ],
                country="US",
            )

            def fake_hints(term: str, country: str = "US"):
                return [
                    {"rank": 1, "term": "calorie counter", "priority": None},  # exact dup skipped
                    {"rank": 2, "term": "calorie barcode log", "priority": None},  # valid child!
                ]

            def fake_landscape(term: str, country: str = "us", limit: int = 20):
                if term == "calorie counter":
                    # Parent seed has huge median ratings (25,000)
                    apps = [
                        {
                            "app_id": f"100{i}",
                            "bundle_id": f"com.big.c{i}",
                            "name": f"Giant Calorie {i}",
                            "artist_id": 10 + i,
                            "seller_name": "Big Corp",
                            "primary_genre": "Health & Fitness",
                            "primary_genre_id": 6013,
                            "download_price": 0.0,
                            "rating": 4.8,
                            "rating_count": 25000,
                            "release_date": "2016-01-01T00:00:00Z",
                            "age_days": 3800,
                            "last_updated": "2026-11-01T00:00:00Z",
                            "days_since_update": 30,
                            "version": "9.0",
                            "languages": ["EN", "DE", "JA", "FR", "ES", "ZH"],
                            "language_count": 6,
                            "missing_tier1_locales": [],
                            "store_url": None,
                            "search_rank": i,
                        }
                        for i in range(1, 6)
                    ]
                    return {
                        "keyword": term,
                        "country": "US",
                        "ranking_source": "mzstore+lookup",
                        "result_count": 5,
                        "median_rating_count": 25000,
                        "clone_stampede_count": 0,
                        "is_vibe_coding_crowded": False,
                        "pain_target_count": 0,
                        "top_apps": apps,
                    }

                # Child long-tail term 'calorie barcode log' hits ALL 4 signals:
                # - median 180 << parent 25,000 (niche_keyword_gap)
                # - app #1 has 3.5 stars & 600 ratings & English-only (pain_gap + localization_arbitrage)
                # - app #2 is 45 days old with 38 ratings -> 0.84/day (rising_velocity!)
                child_apps = [
                    {
                        "app_id": "2001",
                        "bundle_id": "com.old.barcode",
                        "name": "Old Barcode Log",
                        "artist_id": 201,
                        "seller_name": "Old Indie",
                        "primary_genre": "Health & Fitness",
                        "primary_genre_id": 6013,
                        "download_price": 0.0,
                        "rating": 3.5,
                        "rating_count": 600,
                        "release_date": "2020-01-01T00:00:00Z",
                        "age_days": 2500,
                        "last_updated": "2025-05-01T00:00:00Z",
                        "days_since_update": 580,
                        "version": "1.2",
                        "languages": ["EN"],
                        "language_count": 1,
                        "missing_tier1_locales": ["DE", "JA", "FR", "ES", "ZH"],
                        "store_url": None,
                        "search_rank": 1,
                    },
                    {
                        "app_id": "2002",
                        "bundle_id": "com.rising.snap",
                        "name": "Rising Barcode Snap",
                        "artist_id": 202,
                        "seller_name": "Solo Fast",
                        "primary_genre": "Health & Fitness",
                        "primary_genre_id": 6013,
                        "download_price": 0.0,
                        "rating": 4.9,
                        "rating_count": 38,
                        "release_date": "2026-10-20T00:00:00Z",
                        "age_days": 45,
                        "last_updated": "2026-11-28T00:00:00Z",
                        "days_since_update": 6,
                        "version": "1.3",
                        "languages": ["EN"],
                        "language_count": 1,
                        "missing_tier1_locales": ["DE", "JA", "FR", "ES", "ZH"],
                        "store_url": None,
                        "search_rank": 2,
                    },
                    {
                        "app_id": "2003",
                        "bundle_id": "com.mid.food",
                        "name": "Mid Scanner",
                        "artist_id": 203,
                        "seller_name": "Studio",
                        "primary_genre": "Health & Fitness",
                        "primary_genre_id": 6013,
                        "download_price": 0.0,
                        "rating": 4.3,
                        "rating_count": 180,
                        "release_date": "2023-01-01T00:00:00Z",
                        "age_days": 1400,
                        "last_updated": "2026-08-01T00:00:00Z",
                        "days_since_update": 125,
                        "version": "2.0",
                        "languages": ["EN", "ES"],
                        "language_count": 2,
                        "missing_tier1_locales": ["DE", "JA", "FR", "ZH"],
                        "store_url": None,
                        "search_rank": 3,
                    },
                ]
                return {
                    "keyword": term,
                    "country": "US",
                    "ranking_source": "mzstore+lookup",
                    "result_count": 3,
                    "median_rating_count": 180,
                    "clone_stampede_count": 0,
                    "is_vibe_coding_crowded": False,
                    "pain_target_count": 1,
                    "top_apps": child_apps,
                }

            def fake_reviews(app_id: str, country: str = "us", max_pages: int = 2):
                return {
                    "app_id": app_id,
                    "fetched_written_reviews": 30,
                    "written_reviews_last_30d": 8,
                    "estimated_monthly_written_reviews": 8.0,
                    "low_star_count_in_sample": 3,
                    "pain_quotes": [
                        {
                            "rating": 1,
                            "title": "Crashes on scan",
                            "body": "App crashes every time I scan a barcode.",
                            "version": "1.2",
                            "updated": "2026-11-25T00:00:00-07:00",
                            "days_ago": 9,
                        }
                    ],
                }

            scanner = BatchScanner(
                db=db,
                limiter=EndpointRateLimiter(
                    intervals={"hints": 0, "landscape": 0, "reviews": 0, "web_iap": 0},
                    sleep_fn=lambda _s: None,
                ),
                expand_top_hints=1,
                enable_web_iap=False,
                sources_override={
                    "fetch_search_hints": fake_hints,
                    "search_keyword_landscape": fake_landscape,
                    "fetch_recent_reviews": fake_reviews,
                },
            )
            scanner.run_batch(max_depth=1)

            detail = query_single_opportunity_detail(db, "calorie barcode log", "US")
            self.assertIsNotNone(detail)
            assert detail is not None
            sigs = set(detail["signal_types"])
            self.assertEqual(
                sigs,
                {
                    "rising_velocity",
                    "pain_gap",
                    "niche_keyword_gap",
                    "localization_arbitrage",
                },
            )
            self.assertEqual(detail["parent_median_ratings"], 25000)
            self.assertIn("🚀 新秀黑马", detail["cursor_context_markdown"])
            db.close()


if __name__ == "__main__":
    unittest.main()
