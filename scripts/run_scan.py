#!/usr/bin/env python3
"""
CLI batch runner for Opportunity Radar (4-Signal Detection + SQLite Checkpoint Resume).

Examples:
  # Scan next 6 tasks (seeds + their immediate long-tail children!):
  python3 scripts/run_scan.py --max-tasks 6

  # Patrol L2 US Category Top Charts for <=120-day Rising Star apps:
  python3 scripts/run_scan.py --scan-charts

  # Re-score & backfill 4-signal tags on existing SQLite rows offline:
  python3 scripts/run_scan.py --backfill-signals --status

  # Check progress & 4-signal leaderboard anytime:
  python3 scripts/run_scan.py --status
"""

from __future__ import annotations

import argparse
import json
import os
import signal
import sys
from typing import Any, Dict, List

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from radar.db import RadarDB  # noqa: E402
from radar.scanner import (  # noqa: E402
    SIGNAL_LABELS,
    BatchScanner,
    EndpointRateLimiter,
    backfill_existing_signals,
)


def print_status(db: RadarDB, country: str) -> None:
    summary = db.get_status_summary(country=country)
    print(f"\n=== Opportunity Radar SQLite Status ({summary['country']}) ===")
    print(f"Task Stages        : {summary['task_stages']}")
    print(f"4-Signal Counts    : {summary['signal_counts']}")
    print(
        f"Apps Cataloged     : {summary['total_unique_apps']} "
        f"(deep-fetched L4/L5: {summary['deep_fetched_apps']})"
    )
    print(f"1-2★ Pain Quotes   : {summary['stored_pain_quotes']}")

    opps = summary["top_opportunities"]
    if not opps:
        print("\nNo scored keywords yet.")
        return

    print("\n--- Top Ranked Indie Opportunities (with PRD 3.2 Signals) ---")
    print(
        f"{'Score':<6} {'Keyword':<26} {'Depth':<6} {'MedRC':<7} {'Signals'}"
    )
    for row in opps:
        try:
            sigs = json.loads(row.get("signal_types_json") or "[]")
        except json.JSONDecodeError:
            sigs = []
        sig_str = " ".join(SIGNAL_LABELS.get(s, s) for s in sigs) or "-"
        print(
            f"{row['opportunity_score']:<6.1f} "
            f"{row['keyword'][:25]:<26} "
            f"d={row['depth']:<4} "
            f"{row['median_rating_count']:<7} "
            f"{sig_str}"
        )


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Resumable SQLite batch scanner with 4-Signal classification"
    )
    parser.add_argument(
        "--seeds-file",
        default=os.path.join(REPO_ROOT, "data", "seed_keywords_100.json"),
        help="Path to 100-seed JSON file",
    )
    parser.add_argument(
        "--db",
        default=os.path.join(REPO_ROOT, "data", "radar.sqlite"),
        help="Path to SQLite database",
    )
    parser.add_argument("--country", default="US", help="Storefront country code")
    parser.add_argument("--category", default=None, help="Filter by category name")
    parser.add_argument("--limit-seeds", type=int, default=None)
    parser.add_argument("--max-tasks", type=int, default=None)
    parser.add_argument("--expand-top-hints", type=int, default=2)
    parser.add_argument("--max-depth", type=int, default=1)
    parser.add_argument("--ttl-days", type=int, default=None)
    parser.add_argument("--skip-web-iap", action="store_true")
    parser.add_argument(
        "--scan-charts",
        action="store_true",
        help="Patrol L2 Category Top Free & Grossing charts for <=120d Rising Stars",
    )
    parser.add_argument(
        "--backfill-signals",
        action="store_true",
        help="Re-compute 4-signal tags on already-scanned SQLite rows without network calls",
    )
    parser.add_argument("--status", action="store_true")
    args = parser.parse_args()

    db = RadarDB(args.db)
    try:
        if args.backfill_signals:
            cnt = backfill_existing_signals(db, country=args.country)
            print(f"Backfilled 4-signal classifications on {cnt} existing rows.")

        if args.status and not args.scan_charts:
            print_status(db, args.country)
            return 0

        if os.path.exists(args.seeds_file):
            with open(args.seeds_file, "r", encoding="utf-8") as f:
                seed_doc = json.load(f)
            db.seed_keywords(
                seed_doc.get("seeds", []),
                country=args.country,
                category_filter=args.category,
                limit_seeds=args.limit_seeds,
                reset_stale_days=args.ttl_days,
            )

        scanner = BatchScanner(
            db=db,
            limiter=EndpointRateLimiter(),
            country=args.country,
            expand_top_hints=args.expand_top_hints,
            enable_web_iap=not args.skip_web_iap,
        )

        def _handle_sigint(_sig: int, _frame: Any) -> None:
            print("\n[Ctrl+C] Saving SQLite checkpoint after current step...")
            scanner.request_stop()

        signal.signal(signal.SIGINT, _handle_sigint)

        if args.scan_charts:
            chart_res = scanner.scan_category_rising_stars(enqueue_discovered=True)
            print(f"Chart Rising Star patrol finished: {chart_res['rising_chart_apps_found']} newcomers found, enqueued: {chart_res['enqueued_keywords']}")
            if args.status:
                print_status(db, args.country)
                return 0

        stats = scanner.run_batch(
            max_depth=args.max_depth,
            category_filter=args.category,
            max_tasks=args.max_tasks,
        )
        backfill_existing_signals(db, country=args.country)
        print(f"\nRun finished: {stats}")
        print_status(db, args.country)
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
