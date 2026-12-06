#!/usr/bin/env python3
"""
Lossless full-fidelity Apple App Store data backfill script for Opportunity Radar.

Backfills existing `data/radar.sqlite` records without discarding ANY Apple field:
  1. [L3 Batch Lookup Backfill]: Hydrates ALL 4,194+ cataloged apps in chunks of 200
     with icons (60/100/512), full descriptions, release notes, screenshots, seller URLs,
     advisories, genres, VPP/GameCenter flags, file size, min OS, and `raw_lookup_json`.
  2. [L2 Category Charts Raw Backfill]: Hydrates Top Free & Top Grossing 100 across all 5
     target genres with `chart_summary` and `raw_chart_entry_json`.
  3. [L5 Rich Catalog Batch Backfill]: Hydrates ALL Top-5 competitors across ALL 224 DONE
     opportunities (~801 apps) in batches of 15 via `fetch_catalog_apps_rich`
     (`amp-api-edge.apps.apple.com`), capturing:
       - Subtitle & promotional text
       - Exact 1★..5★ rating histogram (`ratingCountList`)
       - Live chart rank (`chartPositions`) & icon brand color palette (`bgColor`, `textColor1..4`)
       - Structured In-App Purchases & subscriptions (`top-in-apps`, `merchandised-in-apps`)
       - Full Version History (`versionHistory` up to 25 releases)
       - App Privacy Nutrition Labels (`privacyDetails`)
       - Official Similar Apps (`customers-also-bought-apps` / You Might Also Like)
       - Developer Sibling Apps (`developer-other-apps`)
       - Live `app-events`, `related-editorial-items`, `featured_reviews` (with dev replies),
         `videoPreviewsByType`, native capability flags, and full `raw_web_json`.
  4. [L3b Developer Portfolio Backfill]: Fetches full developer sibling portfolios via
     `lookup_developer_apps(artist_id)` for Top 25 opportunities' top competitors.
  5. [L4 Full 1-5★ Reviews Backfill]: Hydrates `app_reviews` (1-5★ `mostRecent` + `mostHelpful`
     with author, helpfulness votes, and `raw_json`) for Top 35 opportunities' top competitors.
  6. [L1 Seed Hints Backfill]: Hydrates `keyword_hints` + `raw_hints_json` for all 100 seeds.
"""

from __future__ import annotations

import argparse
import os
import signal
import sys
import time
from typing import Any, Dict, List, Tuple

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from radar.db import RadarDB, utc_now_iso  # noqa: E402
from radar.scanner import EndpointRateLimiter  # noqa: E402
from radar.sources import (  # noqa: E402
    TARGET_GENRES,
    fetch_catalog_apps_rich,
    fetch_category_chart,
    fetch_recent_reviews,
    fetch_search_hints,
    lookup_apps,
    lookup_developer_apps,
)


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Backfill 100% lossless Apple App Store data into data/radar.sqlite"
    )
    parser.add_argument(
        "--db",
        default=os.path.join(REPO_ROOT, "data", "radar.sqlite"),
    )
    parser.add_argument("--country", default="US")
    parser.add_argument(
        "--catalog-top-keywords",
        type=int,
        default=250,
        help="Number of DONE keywords whose top competitors get full L5 Catalog API enrichment",
    )
    parser.add_argument(
        "--catalog-apps-per-kw",
        type=int,
        default=5,
        help="Top N ranked competitors per keyword to enrich with L5 Catalog API",
    )
    parser.add_argument(
        "--portfolio-top-keywords",
        type=int,
        default=25,
        help="Number of top DONE keywords whose top 2 developers get full artistId portfolio lookup",
    )
    parser.add_argument(
        "--reviews-top-keywords",
        type=int,
        default=35,
        help="Number of top DONE keywords whose top 3 competitors get full 1-5★ + mostHelpful reviews",
    )
    parser.add_argument(
        "--skip-hints",
        action="store_true",
        help="Skip L1 raw MZSearchHints backfill",
    )
    parser.add_argument(
        "--skip-charts",
        action="store_true",
        help="Skip L2 raw Category Charts backfill",
    )
    args = parser.parse_args()

    stop = [False]

    def _on_sigint(_s: int, _f: Any) -> None:
        print("\n[Ctrl+C] Stopping cleanly after current batch...", flush=True)
        stop[0] = True

    signal.signal(signal.SIGINT, _on_sigint)

    cc = args.country.upper()
    db = RadarDB(args.db)
    limiter = EndpointRateLimiter(
        intervals={
            "lookup": 0.35,
            "charts": 0.35,
            "catalog": 0.35,
            "reviews": 0.35,
            "hints": 0.25,
        },
        jitter_ratio=0.1,
    )

    t0 = time.time()
    try:
        # ------------------------------------------------------------------
        # Step 1: L3 Batch Lookup Backfill for ALL apps missing raw_lookup_json
        # ------------------------------------------------------------------
        missing_lookup_rows = db.conn.execute(
            """
            SELECT app_id FROM apps
            WHERE country = ? AND raw_lookup_json IS NULL
            ORDER BY rating_count DESC
            """,
            (cc,),
        ).fetchall()
        missing_ids = [str(r["app_id"]) for r in missing_lookup_rows]
        print(
            f"=== [Step 1] Backfilling Full L3 Lookup Metadata + raw_lookup_json ({len(missing_ids)} remaining) ===",
            flush=True,
        )
        lookup_updated = 0
        for idx in range(0, len(missing_ids), 200):
            if stop[0]:
                break
            chunk = missing_ids[idx : idx + 200]
            apps = limiter.call_with_backoff(
                "lookup", lookup_apps, chunk, cc.lower()
            )
            for a in apps:
                db.upsert_app_metadata(a, country=cc)
            db.conn.commit()
            lookup_updated += len(apps)
            print(
                f"   [L3 Batch {idx // 200 + 1}/{(len(missing_ids) + 199) // 200}] "
                f"Hydrated {len(apps)}/{len(chunk)} apps",
                flush=True,
            )

        # ------------------------------------------------------------------
        # Step 2: L2 Category Charts Raw JSON Backfill (Top Free + Top Grossing + Top Paid)
        # ------------------------------------------------------------------
        if not args.skip_charts and not stop[0]:
            existing_chart_raw = db.conn.execute(
                "SELECT COUNT(*) FROM apps WHERE country = ? AND raw_chart_entry_json IS NOT NULL",
                (cc,),
            ).fetchone()[0]
            if existing_chart_raw < 100:
                print(
                    "\n=== [Step 2] Backfilling L2 Category Charts (Top Free / Paid / Grossing 100 + raw_chart_entry_json) ===",
                    flush=True,
                )
                for genre_id, genre_name in TARGET_GENRES.items():
                    if stop[0]:
                        break
                    for chart_type in (
                        "topfreeapplications",
                        "toppaidapplications",
                        "topgrossingapplications",
                    ):
                        if stop[0]:
                            break
                        try:
                            entries = limiter.call_with_backoff(
                                "charts",
                                fetch_category_chart,
                                genre_id,
                                chart_type,
                                cc.lower(),
                                100,
                            )
                        except Exception as exc:  # noqa: BLE001
                            print(
                                f"   [L2 Chart Skip] {genre_name} {chart_type}: {exc}",
                                flush=True,
                            )
                            continue
                        rank_map: Dict[str, int] = {}
                        entry_map: Dict[str, Dict[str, Any]] = {}
                        for e in entries:
                            aid = str(e.get("app_id") or "").strip()
                            if aid:
                                rank_map[aid] = int(e["rank"])
                                entry_map[aid] = e
                        missing_chart_ids = [
                            aid
                            for aid in rank_map
                            if not db.conn.execute(
                                "SELECT 1 FROM apps WHERE app_id = ? AND country = ? AND raw_lookup_json IS NOT NULL",
                                (aid, cc),
                            ).fetchone()
                        ]
                        looked_up = (
                            limiter.call_with_backoff(
                                "lookup", lookup_apps, missing_chart_ids, cc.lower()
                            )
                            if missing_chart_ids
                            else []
                        )
                        by_lu = {a["app_id"]: a for a in looked_up}
                        stub_or_full = [
                            by_lu.get(aid, {"app_id": aid, "name": entry_map[aid].get("name")})
                            for aid in rank_map
                        ]
                        db.upsert_chart_apps(
                            stub_or_full,
                            rank_map,
                            chart_type=f"{genre_name}:{chart_type}",
                            country=cc,
                            raw_chart_entries=entry_map,
                        )
                    print(f"   [L2 Charts] {genre_name} Free/Paid/Grossing stored", flush=True)

        # ------------------------------------------------------------------
        # Step 3: L5 Apple Catalog API Rich Batch Enrichment (15 IDs per call!)
        # ------------------------------------------------------------------
        kw_rows = db.conn.execute(
            """
            SELECT keyword FROM keyword_tasks
            WHERE country = ? AND stage = 'DONE'
            ORDER BY opportunity_score DESC
            LIMIT ?
            """,
            (cc, args.catalog_top_keywords),
        ).fetchall()

        target_catalog_ids: List[str] = []
        seen_cat = set()
        for r in kw_rows:
            ranked = db.get_ranked_apps_for_keyword(r["keyword"], cc)[
                : args.catalog_apps_per_kw
            ]
            for a in ranked:
                aid = str(a["app_id"])
                if aid not in seen_cat and not a.get("raw_web_json"):
                    seen_cat.add(aid)
                    target_catalog_ids.append(aid)

        print(
            f"\n=== [Step 3] Enriching {len(target_catalog_ids)} Competitor Apps via Apple Catalog API (batches of 15) ===",
            flush=True,
        )
        cat_enriched = 0
        for idx in range(0, len(target_catalog_ids), 15):
            if stop[0]:
                break
            chunk = target_catalog_ids[idx : idx + 15]
            rich_map = limiter.call_with_backoff(
                "catalog", fetch_catalog_apps_rich, chunk, cc.lower()
            )
            for aid, rich_data in rich_map.items():
                db.save_web_enrichment(aid, cc, rich_data)
                cat_enriched += 1
            sample_info = ""
            if rich_map:
                first_item = next(iter(rich_map.values()))
                sample_info = (
                    f" | e.g. id={first_item['app_id']} sub={first_item.get('subtitle')!r} "
                    f"iaps={len(first_item.get('iap_tiers', []))} "
                    f"vh={len(first_item.get('version_history', []))} "
                    f"sim={len(first_item.get('similar_apps', []))}"
                )
            if (idx // 15 + 1) % 5 == 1 or idx + 15 >= len(target_catalog_ids):
                print(
                    f"   [L5 Catalog Batch {idx // 15 + 1}/{(len(target_catalog_ids) + 14) // 15}] "
                    f"Enriched {len(rich_map)}/{len(chunk)} apps (cumulative: {cat_enriched}){sample_info}",
                    flush=True,
                )

        # ------------------------------------------------------------------
        # Step 4: L3b Developer Sibling Portfolio Lookup (`lookup_developer_apps`)
        # ------------------------------------------------------------------
        port_kw_rows = kw_rows[: args.portfolio_top_keywords]
        target_artists: List[Tuple[int, str]] = []
        seen_artists = set()
        for r in port_kw_rows:
            for a in db.get_ranked_apps_for_keyword(r["keyword"], cc)[:2]:
                art_id = a.get("artist_id")
                if art_id and int(art_id) not in seen_artists:
                    seen_artists.add(int(art_id))
                    target_artists.append((int(art_id), str(a["app_id"])))

        print(
            f"\n=== [Step 4] Backfilling Developer Sibling Portfolios for {len(target_artists)} Top Developers ===",
            flush=True,
        )
        sibling_added = 0
        now_str = utc_now_iso()
        for idx_art, (art_id, source_aid) in enumerate(target_artists, start=1):
            if stop[0]:
                break
            try:
                port = limiter.call_with_backoff(
                    "lookup", lookup_developer_apps, art_id, cc.lower(), 100
                )
            except Exception:  # noqa: BLE001
                continue
            sibs = port.get("apps") or []
            for pos, sib in enumerate(sibs, start=1):
                db.upsert_app_metadata(sib, country=cc)
                sibling_added += 1
                if sib["app_id"] != source_aid:
                    db.conn.execute(
                        """
                        INSERT OR IGNORE INTO app_relations (
                            source_app_id, country, relation_type, position,
                            target_app_id, target_name, target_subtitle,
                            target_icon_url, target_store_url, captured_at
                        ) VALUES (?, ?, 'developer_portfolio', ?, ?, ?, NULL, ?, ?, ?)
                        """,
                        (
                            source_aid,
                            cc,
                            pos,
                            sib["app_id"],
                            sib.get("name"),
                            sib.get("icon_url_100"),
                            sib.get("store_url"),
                            now_str,
                        ),
                    )
            db.conn.commit()
            if idx_art % 15 == 0 or idx_art == len(target_artists):
                print(
                    f"   [L3b Portfolio] {idx_art}/{len(target_artists)} developers hydrated ({sibling_added} portfolio app records)",
                    flush=True,
                )

        # ------------------------------------------------------------------
        # Step 5: L4 Full 1-5★ Reviews (`mostRecent` + `mostHelpful`) Backfill
        # ------------------------------------------------------------------
        rev_kw_rows = kw_rows[: args.reviews_top_keywords]
        rev_target_ids: List[str] = []
        seen_rev_app = set()
        existing_rev_apps = {
            str(r[0])
            for r in db.conn.execute(
                "SELECT DISTINCT app_id FROM app_reviews WHERE country = ?", (cc,)
            ).fetchall()
        }
        for r in rev_kw_rows:
            for a in db.get_ranked_apps_for_keyword(r["keyword"], cc)[:3]:
                aid = str(a["app_id"])
                if (
                    aid not in seen_rev_app
                    and aid not in existing_rev_apps
                    and int(a.get("rating_count") or 0) >= 15
                ):
                    seen_rev_app.add(aid)
                    rev_target_ids.append(aid)

        print(
            f"\n=== [Step 5] Backfilling Full 1-5★ Reviews (Recent + Helpful) for {len(rev_target_ids)} Top Competitors ===",
            flush=True,
        )
        rev_apps_done = 0
        for aid in rev_target_ids:
            if stop[0]:
                break
            rev_data = limiter.call_with_backoff(
                "reviews", fetch_recent_reviews, aid, cc.lower(), 2, True
            )
            db.save_app_deep_dive(aid, cc, rev_data, None)
            rev_apps_done += 1
            if rev_apps_done % 15 == 0 or rev_apps_done == len(rev_target_ids):
                print(
                    f"   [L4 Reviews] {rev_apps_done}/{len(rev_target_ids)} apps stored",
                    flush=True,
                )

        # ------------------------------------------------------------------
        # Step 6: L1 Seed Hints Raw Backfill
        # ------------------------------------------------------------------
        if not args.skip_hints and not stop[0]:
            seed_rows = db.conn.execute(
                """
                SELECT keyword FROM keyword_tasks
                WHERE country = ? AND depth = 0 AND raw_hints_json IS NULL
                ORDER BY seed_order ASC
                """,
                (cc,),
            ).fetchall()
            print(
                f"\n=== [Step 6] Backfilling Raw L1 Search Hints for {len(seed_rows)} Seeds ===",
                flush=True,
            )
            for i, sr in enumerate(seed_rows, start=1):
                if stop[0]:
                    break
                kw = sr["keyword"]
                hints = limiter.call_with_backoff("hints", fetch_search_hints, kw, cc)
                enq_rows = db.conn.execute(
                    "SELECT keyword FROM keyword_tasks WHERE country = ? AND source_seed = ? AND depth = 1",
                    (cc, kw),
                ).fetchall()
                db.save_keyword_hints(
                    kw, cc, hints, enqueued_terms={er["keyword"] for er in enq_rows}
                )
                if i % 25 == 0 or i == len(seed_rows):
                    print(f"   [L1 Hints] {i}/{len(seed_rows)} seeds saved", flush=True)

        elapsed = time.time() - t0
        summary = db.get_status_summary(country=cc)
        db_size_mb = os.path.getsize(args.db) / (1024 * 1024)
        print(f"\n=== Lossless Apple Backfill Complete in {elapsed:.1f}s ===")
        print(f"SQLite File Size        : {db_size_mb:.1f} MB")
        print(
            f"Apps Cataloged          : {summary['total_unique_apps']} "
            f"(with full Lookup + raw_lookup_json: {summary['apps_with_full_lookup']})"
        )
        print(f"Catalog API Enriched    : {summary['web_enriched_apps']} apps")
        print(
            f"Reviews Stored          : {summary['stored_all_reviews']} all-star reviews "
            f"| {summary['stored_pain_quotes']} 1-2★ pain quotes"
        )
        print(
            f"Similar & Dev Relations : {summary['stored_app_relations']} graph edges"
        )
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
