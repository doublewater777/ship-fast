#!/usr/bin/env python3
"""
Live verification script for Opportunity Radar L1-L5 data sources.

Run from repo root:
    python3 scripts/verify_sources.py
"""

from __future__ import annotations

import json
import os
import sys
from datetime import datetime, timezone

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from radar.sources import (  # noqa: E402
    fetch_app_store_iap,
    fetch_category_chart,
    fetch_recent_reviews,
    fetch_search_hints,
    lookup_apps,
    search_keyword_landscape,
)


def main() -> int:
    seed_term = sys.argv[1] if len(sys.argv) > 1 else "qr box"
    print(f"=== Opportunity Radar Data Sources Live Check (seed: '{seed_term}') ===\n")

    # 1. L1: MZSearchHints
    hints = fetch_search_hints(seed_term, country="US")
    print(f"[L1 MZSearchHints] Got {len(hints)} suggestions:")
    for h in hints[:5]:
        print(f"   - {h['term']} (priority={h['priority']})")

    # 2. L2: Legacy Genre RSS (6002 = Utilities, Top Grossing / Top Free)
    chart_free = fetch_category_chart(
        genre_id=6002, chart="topfreeapplications", country="us", limit=10
    )
    print(f"\n[L2 Category RSS] US Utilities Top Free sample ({len(chart_free)} fetched):")
    for item in chart_free[:3]:
        print(f"   #{item['rank']} {item['name']} (id={item['app_id']})")

    # 3. L3: Keyword Landscape + Batch Lookup
    landscape = search_keyword_landscape(seed_term, country="us", limit=15)
    print(
        f"\n[L3 Search + Lookup] '{seed_term}' -> {landscape['result_count']} apps | "
        f"median ratings={landscape['median_rating_count']} | "
        f"90d clone stampede={landscape['clone_stampede_count']} "
        f"(crowded={landscape['is_vibe_coding_crowded']}) | "
        f"pain targets={landscape['pain_target_count']}"
    )
    sample_ids = [a["app_id"] for a in landscape["top_apps"][:5] if a["app_id"]]
    batch_checked = lookup_apps(sample_ids, country="us")
    print(f"   [Batch Lookup Check] Verified {len(batch_checked)}/{len(sample_ids)} records")
    for app in batch_checked[:3]:
        print(
            f"   - {app['name']} | {app['rating']}★ ({app['rating_count']} ratings) | "
            f"age={app['age_days']}d | missing Tier-1 locales={app['missing_tier1_locales']}"
        )

    # Pick a reviewable target (with ratings > 10) for L4 & L5 check
    target_app = next(
        (a for a in landscape["top_apps"] if int(a.get("rating_count") or 0) >= 20),
        landscape["top_apps"][0] if landscape["top_apps"] else None,
    )

    reviews_summary = {}
    iap_summary = {}
    if target_app:
        tid = target_app["app_id"]
        tname = target_app["name"]
        # 4. L4: Customer Reviews RSS
        reviews_summary = fetch_recent_reviews(tid, country="us", max_pages=2)
        print(
            f"\n[L4 Customer Reviews RSS] Target: {tname} (id={tid})\n"
            f"   Fetched={reviews_summary['fetched_written_reviews']} written reviews | "
            f"30d count={reviews_summary['written_reviews_last_30d']} | "
            f"est monthly={reviews_summary['estimated_monthly_written_reviews']} | "
            f"1-2★ pain quotes={reviews_summary['low_star_count_in_sample']}"
        )
        for q in reviews_summary["pain_quotes"][:2]:
            snippet = q["body"].replace("\n", " ")[:110]
            print(f"   - [{q['rating']}★ · {q['days_ago']}d ago] {q['title']}: {snippet}...")

        # 5. L5: Public Web IAP Tier Extractor
        iap_summary = fetch_app_store_iap(
            tid, country="us", store_url=target_app.get("store_url")
        )
        print(
            f"\n[L5 Web IAP Parser] has_iap_badge={iap_summary['has_iap_badge']} | "
            f"extracted_tiers={len(iap_summary['iap_tiers'])}"
        )
        for tier in iap_summary["iap_tiers"][:5]:
            print(f"   - {tier['title']}: {tier['price']}")

    out_dir = os.path.join(REPO_ROOT, "data")
    os.makedirs(out_dir, exist_ok=True)
    out_path = os.path.join(out_dir, "sample_verification.json")
    report = {
        "verified_at": datetime.now(timezone.utc).isoformat(),
        "seed_term": seed_term,
        "l1_hints_count": len(hints),
        "l1_hints_top10": hints[:10],
        "l2_utilities_chart_top5": chart_free[:5],
        "l3_landscape_summary": {
            k: v for k, v in landscape.items() if k != "top_apps"
        },
        "l3_top5_apps": landscape["top_apps"][:5],
        "l4_reviews_sample": reviews_summary,
        "l5_iap_sample": iap_summary,
    }
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)
    print(f"\nSaved full verification snapshot -> {out_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
