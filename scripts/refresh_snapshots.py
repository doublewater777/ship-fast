#!/usr/bin/env python3
"""
Refresh Daily `app_snapshots` (Rating Counts + Category Chart Ranks) across Tracked Apps
and Sync Immediately to Local Cloudflare D1.

Usage:
  python3 scripts/refresh_snapshots.py                  # Snapshot top 1,200 ranked apps + charts
  python3 scripts/refresh_snapshots.py --all            # Snapshot all 5,000+ apps in radar.sqlite
"""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
import time
from typing import Dict

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from radar.db import RadarDB  # noqa: E402
from radar.sources import TARGET_GENRES, fetch_category_chart, lookup_apps  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Capture fresh daily app_snapshots (ratings + chart ranks) and sync local D1"
    )
    parser.add_argument("--db", default=os.path.join(REPO_ROOT, "data", "radar.sqlite"))
    parser.add_argument("--country", default="US")
    parser.add_argument("--limit", type=int, default=1200)
    parser.add_argument("--all", action="store_true", help="Snapshot every app in DB")
    parser.add_argument("--no-sync-d1", action="store_true")
    args = parser.parse_args()

    cc = args.country.upper()
    db = RadarDB(args.db)
    t0 = time.time()

    try:
        print(f"=== [1/3] Capturing Category Chart Snapshots ({cc}) ===", flush=True)
        chart_count = 0
        for genre_id, genre_name in TARGET_GENRES.items():
            for feed in ("topgrossingapplications", "topfreeapplications", "toppaidapplications"):
                try:
                    entries = fetch_category_chart(genre_id, feed, cc.lower(), 100)
                except Exception:  # noqa: BLE001
                    continue
                rank_map: Dict[str, int] = {}
                entry_map: Dict[str, dict] = {}
                stubs = []
                for e in entries:
                    aid = str(e.get("app_id") or "").strip()
                    if aid:
                        rank_map[aid] = int(e["rank"])
                        entry_map[aid] = e
                        stubs.append({"app_id": aid, "name": e.get("name")})
                db.upsert_chart_apps(
                    stubs,
                    rank_map,
                    chart_type=f"{genre_name}:{feed}",
                    country=cc,
                    raw_chart_entries=entry_map,
                )
                chart_count += len(stubs)

        limit_clause = "" if args.all else f"LIMIT {max(50, int(args.limit))}"
        rows = db.conn.execute(
            f"""
            SELECT a.app_id,
                   MIN(r.search_rank) AS best_srank,
                   a.best_chart_rank,
                   a.best_chart_type
            FROM apps a
            LEFT JOIN keyword_app_rankings r ON r.app_id = a.app_id AND r.country = a.country
            WHERE a.country = ?
            GROUP BY a.app_id
            ORDER BY CASE WHEN MIN(r.search_rank) IS NOT NULL AND MIN(r.search_rank) <= 5 THEN 0 ELSE 1 END ASC,
                     COALESCE(a.best_chart_rank, 999) ASC,
                     COALESCE(a.rating_count, 0) DESC
            {limit_clause}
            """,
            (cc,),
        ).fetchall()

        meta = {str(r["app_id"]): dict(r) for r in rows if str(r["app_id"]).isdigit()}
        null_snap_rows = db.conn.execute(
            """
            SELECT s.app_id,
                   (SELECT MIN(r.search_rank) FROM keyword_app_rankings r WHERE r.app_id = s.app_id AND r.country = s.country) AS best_srank,
                   COALESCE(s.chart_rank, a.best_chart_rank) AS best_chart_rank,
                   COALESCE(s.chart_type, a.best_chart_type) AS best_chart_type
            FROM app_snapshots s
            LEFT JOIN apps a ON a.app_id = s.app_id AND a.country = s.country
            WHERE s.country = ? AND s.rating_count IS NULL
            """,
            (cc,),
        ).fetchall()
        for nr in null_snap_rows:
            naid = str(nr["app_id"])
            if naid.isdigit() and naid not in meta:
                meta[naid] = dict(nr)
        ids = list(meta.keys())
        print(f"=== [2/3] Batch Refreshing Ratings & Snapshots for {len(ids)} Apps (200/batch) ===", flush=True)

        snapped = 0
        for idx in range(0, len(ids), 200):
            chunk = ids[idx : idx + 200]
            apps = lookup_apps(chunk, country=cc.lower())
            for app in apps:
                aid = app["app_id"]
                m = meta.get(aid, {})
                db.upsert_app_metadata(app, country=cc)
                db.record_snapshot(
                    app_id=aid,
                    country=cc,
                    rating_count=int(app.get("rating_count") or 0),
                    rating=app.get("rating"),
                    search_rank=m.get("best_srank"),
                    chart_rank=m.get("best_chart_rank"),
                    chart_type=m.get("best_chart_type"),
                )
                snapped += 1
            db.conn.commit()
            print(f"  [Batch {idx // 200 + 1}/{(len(ids) + 199) // 200}] Snapped {snapped}/{len(ids)} apps", flush=True)

        dates = db.conn.execute(
            "SELECT snapshot_date, COUNT(*) FROM app_snapshots WHERE country = ? GROUP BY snapshot_date ORDER BY snapshot_date ASC",
            (cc,),
        ).fetchall()
        print(f"=== Snapshot History ({time.time() - t0:.1f}s): {[(r[0], r[1]) for r in dates]} ===", flush=True)

        if not args.no_sync_d1:
            print("=== [3/3] Syncing Snapshot Series -> Local Cloudflare D1 ===", flush=True)
            subprocess.run(
                [sys.executable, os.path.join(REPO_ROOT, "scripts", "seed_local_miniflare_d1.py")],
                check=False,
            )
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
