#!/usr/bin/env python3
"""
High-efficiency, cross-category bulk data populator for Opportunity Radar.

Supports `--drain-all` to scan every remaining `PENDING` / `HINTS_DONE` /
`LANDSCAPE_DONE` seed and expanded long-tail keyword in `data/radar.sqlite`,
followed by L5 In-App Purchases price tier enrichment on the Top N opportunities.
"""

from __future__ import annotations

import argparse
import json
import os
import signal
import sys
import time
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
from radar.sources import TARGET_GENRES, fetch_app_store_iap  # noqa: E402

CATEGORIES = [
    "Utilities",
    "Productivity",
    "Health & Fitness",
    "Photo & Video",
    "Lifestyle",
]


def select_interleaved_tasks(
    db: RadarDB, country: str, limit: int
) -> List[Any]:
    """
    Pick unfinished tasks balancing:
      1. Waiting `depth>=1` children & chart-discovered keywords first
      2. Round-robin across all 5 categories
      3. Any remaining unfinished rows as a final catch-all so `--drain-all` hits 0 pending
    """
    cc = country.upper()
    selected: List[Any] = []
    seen_kw = set()

    priority_rows = db.conn.execute(
        """
        SELECT * FROM keyword_tasks
        WHERE country = ?
          AND stage NOT IN ('DONE', 'SKIPPED_LOW_SIGNAL', 'FAILED')
          AND (depth >= 1 OR seed_order <= 5)
        ORDER BY seed_order ASC, depth DESC, COALESCE(hint_rank, 0) ASC
        LIMIT ?
        """,
        (cc, max(12, limit // 2)),
    ).fetchall()
    for r in priority_rows:
        if len(selected) >= limit:
            break
        selected.append(r)
        seen_kw.add(r["keyword"])

    by_cat: Dict[str, List[Any]] = {}
    for cat in CATEGORIES:
        rows = db.conn.execute(
            """
            SELECT * FROM keyword_tasks
            WHERE country = ?
              AND LOWER(category) = LOWER(?)
              AND stage NOT IN ('DONE', 'SKIPPED_LOW_SIGNAL', 'FAILED')
            ORDER BY seed_order ASC, depth ASC
            LIMIT 40
            """,
            (cc, cat),
        ).fetchall()
        by_cat[cat] = [r for r in rows if r["keyword"] not in seen_kw]

    idx = 0
    while len(selected) < limit:
        added_in_round = False
        for cat in CATEGORIES:
            bucket = by_cat.get(cat, [])
            if idx < len(bucket):
                row = bucket[idx]
                if row["keyword"] not in seen_kw:
                    selected.append(row)
                    seen_kw.add(row["keyword"])
                    added_in_round = True
                    if len(selected) >= limit:
                        break
        if not added_in_round:
            break
        idx += 1

    # Catch-all for any unfinished task regardless of category label
    if len(selected) < limit:
        extra_rows = db.conn.execute(
            """
            SELECT * FROM keyword_tasks
            WHERE country = ?
              AND stage NOT IN ('DONE', 'SKIPPED_LOW_SIGNAL', 'FAILED')
            ORDER BY seed_order ASC, depth ASC
            LIMIT ?
            """,
            (cc, limit * 2),
        ).fetchall()
        for r in extra_rows:
            if len(selected) >= limit:
                break
            if r["keyword"] not in seen_kw:
                selected.append(r)
                seen_kw.add(r["keyword"])

    return selected


def enrich_top_iap(
    db: RadarDB,
    limiter: EndpointRateLimiter,
    country: str,
    top_keywords: int = 25,
    top_apps_per_kw: int = 3,
    stop_flag: List[bool] = [False],
) -> int:
    """Fetch L5 In-App Purchases price tiers for top competitors of top N opportunities."""
    cc = country.upper()
    rows = db.conn.execute(
        """
        SELECT keyword FROM keyword_tasks
        WHERE country = ? AND stage = 'DONE'
        ORDER BY opportunity_score DESC
        LIMIT ?
        """,
        (cc, top_keywords),
    ).fetchall()

    enriched = 0
    visited_apps = set()
    for idx, r in enumerate(rows, start=1):
        if stop_flag[0]:
            break
        kw = r["keyword"]
        ranked = db.get_ranked_apps_for_keyword(kw, cc)[:top_apps_per_kw]
        for app in ranked:
            if stop_flag[0]:
                break
            aid = app["app_id"]
            if aid in visited_apps:
                continue
            visited_apps.add(aid)
            existing_iap = app.get("iap_tiers_json")
            if existing_iap and existing_iap not in ("[]", "null", ""):
                continue
            if float(app.get("download_price") or 0.0) > 0.0:
                continue
            try:
                iap_data = limiter.call_with_backoff(
                    "web_iap",
                    fetch_app_store_iap,
                    aid,
                    cc.lower(),
                    app.get("store_url"),
                )
                tiers = iap_data.get("iap_tiers", [])
                db.conn.execute(
                    """
                    UPDATE apps SET
                        has_iap_badge = ?,
                        iap_tiers_json = ?
                    WHERE app_id = ? AND country = ?
                    """,
                    (
                        int(bool(iap_data.get("has_iap_badge"))),
                        json.dumps(tiers, ensure_ascii=False),
                        aid,
                        cc,
                    ),
                )
                db.conn.commit()
                enriched += 1
                print(
                    f"   [IAP #{enriched} | top#{idx} '{kw}'] {app.get('name')} -> {len(tiers)} tiers",
                    flush=True,
                )
            except Exception as exc:  # noqa: BLE001
                print(f"   [Warn IAP] app_id={aid}: {exc}", flush=True)
    return enriched


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Populate radar.sqlite evenly across all 5 categories and 4 signal types"
    )
    parser.add_argument(
        "--db",
        default=os.path.join(REPO_ROOT, "data", "radar.sqlite"),
    )
    parser.add_argument(
        "--seeds-file",
        default=os.path.join(REPO_ROOT, "data", "seed_keywords_100.json"),
    )
    parser.add_argument("--country", default="US")
    parser.add_argument(
        "--target-tasks",
        type=int,
        default=65,
        help="Number of keyword tasks to scan (ignored when --drain-all is set)",
    )
    parser.add_argument(
        "--drain-all",
        action="store_true",
        help="Scan all remaining unfinished seeds and expanded long-tail child keywords",
    )
    parser.add_argument(
        "--skip-charts",
        action="store_true",
        help="Skip Step 1 category chart patrol if already fetched today",
    )
    parser.add_argument(
        "--iap-top",
        type=int,
        default=25,
        help="Number of top-scoring keywords to enrich with L5 IAP pricing",
    )
    args = parser.parse_args()

    stop_flag = [False]
    db = RadarDB(args.db)

    limiter = EndpointRateLimiter(
        intervals={
            "hints": 0.4,
            "charts": 0.6,
            "landscape": 0.85,
            "reviews": 0.5,
            "web_iap": 1.1,
        },
        jitter_ratio=0.1,
    )

    scanner = BatchScanner(
        db=db,
        limiter=limiter,
        country=args.country,
        expand_top_hints=2,
        deep_dive_top_apps=2,
        enable_web_iap=False,
    )

    def _sigint(_s: int, _f: Any) -> None:
        print("\n[Ctrl+C] Stopping cleanly after current item...")
        stop_flag[0] = True
        scanner.request_stop()

    signal.signal(signal.SIGINT, _sigint)

    try:
        t0 = time.time()
        if os.path.exists(args.seeds_file):
            with open(args.seeds_file, "r", encoding="utf-8") as f:
                seed_doc = json.load(f)
            db.seed_keywords(seed_doc.get("seeds", []), country=args.country)

        if not args.skip_charts:
            print("=== [Step 1] Patroling 5 US Category Charts (Free + Grossing Top 100) ===")
            chart_res = scanner.scan_category_rising_stars(
                genre_ids=list(TARGET_GENRES.keys()),
                enqueue_discovered=True,
            )
            print(
                f"   Found {chart_res['rising_chart_apps_found']} <=120d chart newcomers | "
                f"Enqueued {len(chart_res['enqueued_keywords'])} rising phrases"
            )

        max_cap = 10000 if args.drain_all else args.target_tasks
        mode_str = "ALL remaining seeds & long-tail hints" if args.drain_all else str(max_cap)
        print(f"\n=== [Step 2] Scanning {mode_str} ===", flush=True)

        processed = 0
        counts = {"DONE": 0, "SKIPPED_LOW_SIGNAL": 0, "FAILED": 0}

        while processed < max_cap and not stop_flag[0]:
            wave_size = min(20, max_cap - processed)
            tasks = select_interleaved_tasks(db, args.country, limit=wave_size)
            if not tasks:
                break
            remaining_est = db.conn.execute(
                "SELECT COUNT(*) FROM keyword_tasks WHERE country = ? AND stage NOT IN ('DONE', 'SKIPPED_LOW_SIGNAL', 'FAILED')",
                (args.country.upper(),),
            ).fetchone()[0]
            print(f"--- Wave start (currently {remaining_est} unfinished in queue) ---", flush=True)
            for row in tasks:
                if stop_flag[0] or processed >= max_cap:
                    break
                kw = row["keyword"]
                print(
                    f"[{processed + 1}] ({row['category']} · d={row['depth']}) {kw}",
                    flush=True,
                )
                res_stage = scanner.process_single_task(row)
                processed += 1
                if res_stage in counts:
                    counts[res_stage] += 1

        backfill_existing_signals(db, country=args.country)

        if args.iap_top > 0 and not stop_flag[0]:
            print(
                f"\n=== [Step 3] Enriching Top {args.iap_top} Opportunities with L5 IAP Pricing ===",
                flush=True,
            )
            iap_cnt = enrich_top_iap(
                db,
                limiter,
                args.country,
                top_keywords=args.iap_top,
                top_apps_per_kw=3,
                stop_flag=stop_flag,
            )
            print(f"   Enriched IAP pricing on {iap_cnt} top competitor apps.", flush=True)

        elapsed = time.time() - t0
        summary = db.get_status_summary(country=args.country)
        print(f"\n=== Full Drain Complete in {elapsed:.1f}s ===")
        print(f"Task Stages     : {summary['task_stages']}")
        print(f"4-Signal Counts : {summary['signal_counts']}")
        print(
            f"Apps Cataloged  : {summary['total_unique_apps']} "
            f"(deep-fetched: {summary['deep_fetched_apps']})"
        )
        print(f"Pain Quotes     : {summary['stored_pain_quotes']}")
        print("\nTop 15 Scored Opportunities:")
        for r in summary["top_opportunities"][:15]:
            sigs = " ".join(
                SIGNAL_LABELS.get(s, s)
                for s in json.loads(r.get("signal_types_json") or "[]")
            )
            print(
                f"  {r['opportunity_score']:5.1f} | {r['keyword']:<28} | "
                f"{r['category']:<16} | d={r['depth']} | med={r['median_rating_count']:<6} | {sigs}"
            )
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
