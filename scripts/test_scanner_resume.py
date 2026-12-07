#!/usr/bin/env python3
"""
Offline unit & integration test verifying:
  1. 100-seed JSON integrity (exact count, categories, unique seeds)
  2. Two-stage funnel filtering (crowded clone stampede skipped vs pain gap deep-fetched)
  3. Interruption mid-batch (`max_tasks=2`) + seamless SQLite checkpoint resume
  4. 7-day app-level L4/L5 cache deduplication across overlapping keywords
"""

from __future__ import annotations

import json
import os
import sys
import tempfile
import unittest

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from radar.db import RadarDB  # noqa: E402
from radar.scanner import BatchScanner, EndpointRateLimiter  # noqa: E402


class ScannerResumeTest(unittest.TestCase):
    def test_seed_bank_and_resumable_funnel(self) -> None:
        seed_path = os.path.join(REPO_ROOT, "data", "seed_keywords_100.json")
        with open(seed_path, "r", encoding="utf-8") as f:
            seed_doc = json.load(f)
        seeds = seed_doc["seeds"]
        self.assertEqual(len(seeds), 100)
        self.assertEqual(len({s["seed"] for s in seeds}), 100)

        call_counts = {"hints": 0, "landscape": 0, "reviews": 0, "iap": 0}

        def fake_hints(term: str, country: str = "US"):
            call_counts["hints"] += 1
            return [
                {"rank": 1, "term": f"{term} label", "priority": None},
                {"rank": 2, "term": "BrandX: Ignore Colon Title", "priority": None},
            ]

        def fake_landscape(term: str, country: str = "us", limit: int = 20):
            call_counts["landscape"] += 1
            if "pool" in term:
                clones = [
                    {
                        "app_id": f"9000{i}",
                        "bundle_id": f"com.clone.p{i}",
                        "name": f"Clone Pool {i}",
                        "artist_id": 100 + i,
                        "seller_name": "Indie",
                        "primary_genre": "Utilities",
                        "primary_genre_id": 6002,
                        "download_price": 0.0,
                        "rating": 5.0,
                        "rating_count": 2,
                        "release_date": "2026-11-15T00:00:00Z",
                        "age_days": 18,
                        "last_updated": "2026-11-20T00:00:00Z",
                        "days_since_update": 13,
                        "version": "1.0",
                        "languages": ["EN"],
                        "language_count": 1,
                        "missing_tier1_locales": ["DE", "JA", "FR", "ES", "ZH"],
                        "store_url": None,
                        "search_rank": i,
                    }
                    for i in range(1, 7)
                ]
                return {
                    "keyword": term,
                    "country": "US",
                    "ranking_source": "mzstore+lookup",
                    "result_count": len(clones),
                    "median_rating_count": 2,
                    "clone_stampede_count": 6,
                    "is_vibe_coding_crowded": True,
                    "pain_target_count": 0,
                    "top_apps": clones,
                }

            apps = [
                {
                    "app_id": "1429152747",
                    "bundle_id": "com.incumbent.box",
                    "name": "Legacy Box Scan",
                    "artist_id": 888,
                    "seller_name": "Old Corp",
                    "primary_genre": "Utilities",
                    "primary_genre_id": 6002,
                    "download_price": 0.0,
                    "rating": 3.4,
                    "rating_count": 420,
                    "release_date": "2019-05-01T00:00:00Z",
                    "age_days": 2700,
                    "last_updated": "2025-09-01T00:00:00Z",
                    "days_since_update": 458,
                    "version": "2.1",
                    "languages": ["EN"],
                    "language_count": 1,
                    "missing_tier1_locales": ["DE", "JA", "FR", "ES", "ZH"],
                    "store_url": None,
                    "search_rank": 1,
                }
            ]
            return {
                "keyword": term,
                "country": "US",
                "ranking_source": "mzstore+lookup",
                "result_count": 1,
                "median_rating_count": 420,
                "clone_stampede_count": 0,
                "is_vibe_coding_crowded": False,
                "pain_target_count": 1,
                "top_apps": apps,
            }

        def fake_reviews(app_id: str, country: str = "us", max_pages: int = 2):
            call_counts["reviews"] += 1
            return {
                "app_id": app_id,
                "fetched_written_reviews": 50,
                "written_reviews_last_30d": 14,
                "estimated_monthly_written_reviews": 14.0,
                "low_star_count_in_sample": 2,
                "pain_quotes": [
                    {
                        "rating": 1,
                        "title": "Forces proprietary stickers",
                        "body": "Cannot print my own Avery QR labels at home.",
                        "version": "2.1",
                        "updated": "2026-11-20T00:00:00-07:00",
                        "days_ago": 13,
                    }
                ],
            }

        def fake_iap(app_id: str, country: str = "us", store_url=None):
            call_counts["iap"] += 1
            return {
                "app_id": app_id,
                "url": store_url or "",
                "has_iap_badge": True,
                "iap_tiers": [
                    {"title": "Monthly", "price": "$4.99"},
                    {"title": "Annual", "price": "$19.99"},
                ],
            }

        with tempfile.TemporaryDirectory() as tmp:
            db_path = os.path.join(tmp, "test_radar.sqlite")
            db = RadarDB(db_path)
            enq = db.seed_keywords(seeds, country="US", limit_seeds=3)
            self.assertEqual(enq, 3)

            fast_limiter = EndpointRateLimiter(
                intervals={"hints": 0, "landscape": 0, "reviews": 0, "web_iap": 0},
                sleep_fn=lambda _s: None,
            )
            mock_sources = {
                "fetch_search_hints": fake_hints,
                "search_keyword_landscape": fake_landscape,
                "fetch_recent_reviews": fake_reviews,
                "fetch_app_store_iap": fake_iap,
            }

            scanner1 = BatchScanner(
                db=db,
                limiter=fast_limiter,
                expand_top_hints=1,
                sources_override=mock_sources,
            )
            stats1 = scanner1.run_batch(max_depth=1, max_tasks=2)
            self.assertEqual(stats1["DONE"], 2)

            scanner2 = BatchScanner(
                db=db,
                limiter=fast_limiter,
                expand_top_hints=1,
                sources_override=mock_sources,
            )
            stats2 = scanner2.run_batch(max_depth=1)
            self.assertEqual(stats2["SKIPPED_LOW_SIGNAL"], 2)
            self.assertEqual(stats2["DONE"], 2)

            self.assertEqual(call_counts["reviews"], 1)
            self.assertEqual(call_counts["iap"], 1)

            summary = db.get_status_summary("US")
            self.assertEqual(summary["task_stages"].get("DONE"), 4)
            self.assertEqual(summary["task_stages"].get("SKIPPED_LOW_SIGNAL"), 2)
            self.assertGreater(summary["top_opportunities"][0]["opportunity_score"], 75.0)
            db.close()

    def test_iap_classification_and_chart_zero_protection(self) -> None:
        from radar.sources import _enrich_iap_tier

        wh = _enrich_iap_tier("Remove Ads", "$1.99", sku="com.lveecode.hourstracker.buy_premium")
        self.assertFalse(wh["is_subscription"])
        self.assertEqual(wh["period"], "one_time")

        dm = _enrich_iap_tier("Decibel Meter Premium", "$4.99", sku="com.ashlogic.buy.noads")
        self.assertFalse(dm["is_subscription"])
        self.assertEqual(dm["period"], "one_time")

        vc = _enrich_iap_tier("60 Minutes", "$2.99", sku="com.app.video_compressor_product_one")
        self.assertFalse(vc["is_subscription"])
        self.assertEqual(vc["period"], "one_time")

        tp = _enrich_iap_tier("Pro Upgrade", "$89.99", sku="com.teleprompter.pro.6months")
        self.assertTrue(tp["is_subscription"])
        self.assertEqual(tp["period"], "P6M")

        wk = _enrich_iap_tier("Monthly Pro - 7 Days Free Trial", "$9.99", sku="pro_1m_t20_1w")
        self.assertTrue(wk["is_subscription"])
        self.assertEqual(wk["period"], "P1M")

        with tempfile.TemporaryDirectory() as tmp:
            db = RadarDB(os.path.join(tmp, "chart_guard.sqlite"))
            db.upsert_app_metadata(
                {
                    "app_id": "763638165",
                    "name": "IPVanish",
                    "rating": 4.6,
                    "rating_count": 104394,
                    "languages": ["EN", "DE", "JA"],
                    "language_count": 3,
                    "missing_tier1_locales": ["FR", "ES", "ZH"],
                    "download_price": 0.0,
                },
                country="US",
            )
            db.upsert_chart_apps(
                [{"app_id": "763638165", "name": "IPVanish"}],
                chart_ranks={"763638165": 12},
                chart_type="Utilities:topfreeapplications",
                country="US",
            )
            row = db.conn.execute(
                "SELECT rating_count, language_count, best_chart_rank FROM apps WHERE app_id='763638165' AND country='US'"
            ).fetchone()
            self.assertEqual(row["rating_count"], 104394)
            self.assertEqual(row["language_count"], 3)
            self.assertEqual(row["best_chart_rank"], 12)
            snap = db.conn.execute(
                "SELECT rating_count, chart_rank FROM app_snapshots WHERE app_id='763638165' AND country='US'"
            ).fetchone()
            self.assertIsNone(snap["rating_count"])
            self.assertEqual(snap["chart_rank"], 12)
            db.close()


if __name__ == "__main__":
    unittest.main()
