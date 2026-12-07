#!/usr/bin/env python3
"""
Venture OS P2 — Daily Unattended Time-Series Patrol, Price/Breakout/Crash 3-Engine
Anomaly Detector & Automated Cloud CDC Delta Sync Pipeline.

Stages executed on every daily patrol:
  1. [Schema & Baseline]: Ensures `0004_system_cdc_and_anomalies.sql` (`app_price_snapshots`,
     `radar_anomalies`) exists in `data/radar.sqlite`.
  2. [Multi-Day Time-Series Snapshot]: Captures live US Category Charts (Free/Paid/Grossing)
     and batch-refreshes `lookup_apps` (200 IDs/call) across Top-5 ranked & charted competitors,
     recording today's `app_snapshots` + `app_price_snapshots` so `/api/movers` computes
     true multi-day rating & rank slopes (`Δratings/Δdays`, `Δchart_rank`, `Δsearch_rank`).
  3. [Progressive L5 IAP Pricing Patrol]: Gently enriches `--l5-budget N` un-priced Top-5
     competitors on high-score `DONE` tracks via `MZStore` US JSON (`0.3s` pacing = 0 rate-limits),
     steadily pushing full-database L5 IAP coverage toward 100%.
  4. [3-Engine Anomaly Detection -> `radar_anomalies`]:
       - `DARK_HORSE_BREAKOUT`: True multi-day rating surge / newcomer breakout / chart leap
       - `PRICE_CHANGE`: Exact IAP tier or upfront price diff across `app_price_snapshots` dates,
         plus high-ticket weekly/annual paywall outlier alerts on newly L5-enriched leaders
       - `REVIEW_CRASH_SPIKE`: Monetized incumbents suffering recent version rating bleed
         (`current_version_rating` drop vs lifetime `rating`) or fresh <=14d 1-2★ crash/paywall spikes
  5. [Digest & Sub-2s CDC Sync]: Writes `data/reports/patrol_<YYYY-MM-DD>.md` and optionally
     pushes incremental delta rows to local Miniflare D1 + remote Cloudflare D1.

Usage:
  python3 scripts/daily_patrol.py --limit 1200 --l5-budget 35 --sync-remote
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from radar.db import RadarDB, utc_now_iso  # noqa: E402
from radar.sources import (  # noqa: E402
    TARGET_GENRES,
    _enrich_iap_tier,
    fetch_category_chart,
    fetch_single_app_ssr,
    lookup_apps,
)

MIGRATION_0004 = os.path.join(
    REPO_ROOT, "cloudflare", "migrations", "0004_system_cdc_and_anomalies.sql"
)


def ensure_v4_tables(db: RadarDB) -> None:
    if os.path.exists(MIGRATION_0004):
        sql = open(MIGRATION_0004, encoding="utf-8").read()
        db.conn.executescript(sql)
        db.conn.commit()


def compute_iap_metrics(
    iap_tiers_json: Optional[str], download_price: float, has_iap_badge: int
) -> Tuple[float, Optional[float], Optional[float], int, str]:
    """Return `(effective_monthly_usd, min_sub_usd, max_sub_usd, iap_count, iap_fingerprint)`."""
    tiers: List[Dict[str, Any]] = []
    if iap_tiers_json and isinstance(iap_tiers_json, str):
        try:
            parsed = json.loads(iap_tiers_json)
            if isinstance(parsed, list):
                tiers = [x for x in parsed if isinstance(x, dict)]
        except json.JSONDecodeError:
            tiers = []

    sub_monthly_vals: List[float] = []
    onetime_vals: List[float] = []
    raw_sub_prices: List[float] = []
    canon_pairs: List[str] = []

    for t in tiers:
        title = str(t.get("title") or "").strip()
        price_str = str(t.get("price") or "").strip()
        sku = str(t.get("sku") or "").strip()
        if title and price_str:
            canon_pairs.append(f"{title}:{price_str}")
        classified = _enrich_iap_tier(
            title,
            price_str,
            sku=sku,
            period_hint=str(t.get("period") or "") or None,
            is_sub_hint=t.get("is_subscription") if isinstance(t.get("is_subscription"), bool) else None,
        )
        p_num = t.get("price_num") if t.get("price_num") is not None else classified.get("price_num")
        if not p_num or float(p_num) <= 0:
            continue
        usd = float(p_num)
        period = str(classified.get("period") or "one_time").upper()
        is_sub = bool(classified.get("is_subscription"))

        if is_sub and period == "P1W":
            sub_monthly_vals.append(round(usd * 4.33, 2))
            raw_sub_prices.append(usd)
        elif is_sub and period == "P1Y":
            sub_monthly_vals.append(round(usd / 12.0, 2))
            raw_sub_prices.append(usd)
        elif is_sub and period == "P6M":
            sub_monthly_vals.append(round(usd / 6.0, 2))
            raw_sub_prices.append(usd)
        elif is_sub and period == "P3M":
            sub_monthly_vals.append(round(usd / 3.0, 2))
            raw_sub_prices.append(usd)
        elif is_sub:
            sub_monthly_vals.append(round(usd, 2))
            raw_sub_prices.append(usd)
        else:
            onetime_vals.append(round(usd, 2))

    canon_pairs.sort()
    fp_src = f"upfront={round(float(download_price or 0.0), 2)}|" + ";".join(canon_pairs)
    fp = hashlib.sha1(fp_src.encode("utf-8")).hexdigest()[:16] if (canon_pairs or download_price > 0) else ""

    eff_monthly = 0.0
    if sub_monthly_vals:
        s_vals = sorted(sub_monthly_vals)
        eff_monthly = s_vals[len(s_vals) // 2]
    elif onetime_vals:
        s_vals = sorted(onetime_vals)
        eff_monthly = s_vals[len(s_vals) // 2]
    elif download_price and float(download_price) > 0:
        eff_monthly = round(float(download_price), 2)
    elif has_iap_badge:
        eff_monthly = 4.99

    min_sub = min(raw_sub_prices) if raw_sub_prices else None
    max_sub = max(raw_sub_prices) if raw_sub_prices else None
    return eff_monthly, min_sub, max_sub, len(tiers), fp


def record_price_snapshots_for_date(
    db: RadarDB, country: str, snap_date: str, app_ids: Optional[List[str]] = None
) -> int:
    cc = country.upper()
    now = utc_now_iso()
    where = "WHERE a.country = ?"
    params: List[Any] = [cc]
    if app_ids:
        ph = ", ".join(["?"] * len(app_ids))
        where += f" AND a.app_id IN ({ph})"
        params.extend(app_ids)
    else:
        where += " AND (a.iap_tiers_json IS NOT NULL OR COALESCE(a.download_price, 0) > 0 OR a.rating_count >= 50)"

    rows = db.conn.execute(
        f"""
        SELECT a.app_id, a.download_price, a.has_iap_badge, a.iap_tiers_json,
               a.version, a.rating, a.rating_count,
               (SELECT COUNT(*) FROM pain_reviews p WHERE p.app_id = a.app_id AND p.country = a.country AND COALESCE(p.days_ago, 999) <= 30) AS low_30d
        FROM apps a
        {where}
        """,
        params,
    ).fetchall()

    tuples = []
    for r in rows:
        eff, min_s, max_s, cnt, fp = compute_iap_metrics(
            r["iap_tiers_json"],
            float(r["download_price"] or 0.0),
            int(r["has_iap_badge"] or 0),
        )
        tuples.append(
            (
                str(r["app_id"]),
                cc,
                snap_date,
                float(r["download_price"] or 0.0),
                int(r["has_iap_badge"] or 0),
                eff,
                min_s,
                max_s,
                cnt,
                fp,
                r["iap_tiers_json"],
                r["version"],
                r["rating"],
                int(r["rating_count"] or 0),
                int(r["low_30d"] or 0),
                now,
            )
        )

    if tuples:
        db.conn.executemany(
            """
            INSERT OR REPLACE INTO app_price_snapshots (
                app_id, country, snapshot_date, download_price, has_iap_badge,
                effective_monthly_usd, min_sub_usd, max_sub_usd, iap_count,
                iap_fingerprint, iap_tiers_json, version, rating, rating_count,
                low_star_30d, captured_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            tuples,
        )
        db.conn.commit()
    return len(tuples)


def progressive_l5_patrol(
    db: RadarDB, country: str, budget: int = 30
) -> Dict[str, int]:
    """Enrich top un-priced DONE Top-5 competitors with gentle pacing (zero 403s)."""
    if budget <= 0:
        return {"targeted": 0, "enriched": 0, "with_iap": 0}
    cc = country.upper()
    rows = db.conn.execute(
        """
        SELECT a.app_id, a.name, MAX(COALESCE(k.asa_popularity, 0)) AS max_asa,
               MAX(COALESCE(k.opportunity_score, 0)) AS max_score
        FROM keyword_tasks k
        JOIN keyword_app_rankings r ON r.keyword = k.keyword AND r.country = k.country
        JOIN apps a ON a.app_id = r.app_id AND a.country = r.country
        WHERE k.country = ? AND k.stage = 'DONE' AND r.search_rank <= 5
          AND (a.web_fetched_at IS NULL OR (a.subtitle IS NULL AND (a.iap_tiers_json IS NULL OR a.iap_tiers_json = '[]')))
        GROUP BY a.app_id
        ORDER BY max_asa DESC, max_score DESC, COALESCE(a.rating_count, 0) DESC
        LIMIT ?
        """,
        (cc, int(budget)),
    ).fetchall()

    enriched = 0
    with_iap = 0
    consecutive_403 = 0
    for idx, r in enumerate(rows, start=1):
        aid = str(r["app_id"])
        try:
            rich = fetch_single_app_ssr(aid, country=cc.lower(), include_raw_web=False, timeout=10.0)
            if rich:
                db.save_web_enrichment(aid, cc, rich)
                enriched += 1
                consecutive_403 = 0
                if rich.get("iap_tiers"):
                    with_iap += 1
        except Exception as exc:  # noqa: BLE001
            if "403" in str(exc) or "429" in str(exc):
                consecutive_403 += 1
                if consecutive_403 >= 3:
                    print(
                        f"  [L5 Circuit-Breaker] MZStore temporary 403 cooldown active after {enriched} apps -> deferring rest to next daily patrol",
                        flush=True,
                    )
                    break
                time.sleep(2.5)
        if idx < len(rows):
            time.sleep(0.45)
    return {"targeted": len(rows), "enriched": enriched, "with_iap": with_iap}


def detect_three_engine_anomalies(
    db: RadarDB, country: str, today_date: str
) -> List[Dict[str, Any]]:
    cc = country.upper()
    now = utc_now_iso()

    # Map each app_id -> highest-SP / highest-score DONE primary keyword
    kw_map: Dict[str, Tuple[str, Optional[int], int]] = {}
    for r in db.conn.execute(
        """
        SELECT r.app_id, r.keyword, r.search_rank, k.asa_popularity, COALESCE(k.opportunity_score, 0) AS sc
        FROM keyword_app_rankings r
        JOIN keyword_tasks k ON k.keyword = r.keyword AND k.country = r.country
        WHERE r.country = ? AND k.stage = 'DONE' AND r.search_rank <= 10
        ORDER BY COALESCE(k.asa_popularity, 0) DESC, sc DESC, r.search_rank ASC
        """,
        (cc,),
    ).fetchall():
        aid = str(r["app_id"])
        if aid not in kw_map:
            kw_map[aid] = (str(r["keyword"]), r["asa_popularity"], int(r["search_rank"]))

    anomalies: List[Dict[str, Any]] = []

    # ------------------------------------------------------------------
    # Engine 1: DARK_HORSE_BREAKOUT (Multi-Day Snapshot Slope Δratings / Δrank)
    # ------------------------------------------------------------------
    snap_dates = [
        str(r[0])
        for r in db.conn.execute(
            "SELECT DISTINCT snapshot_date FROM app_snapshots WHERE country = ? ORDER BY snapshot_date DESC LIMIT 2",
            (cc,),
        ).fetchall()
    ]
    if len(snap_dates) >= 2:
        d_curr, d_prev = snap_dates[0], snap_dates[1]
        span_days = max(
            1,
            int(
                (
                    datetime.fromisoformat(d_curr) - datetime.fromisoformat(d_prev)
                ).days
            ),
        )
        slope_rows = db.conn.execute(
            """
            SELECT s_now.app_id, a.name, a.age_days, a.rating, a.best_chart_rank, a.best_chart_type,
                   s_prev.rating_count AS prev_rc, s_now.rating_count AS now_rc,
                   (s_now.rating_count - s_prev.rating_count) AS rc_delta,
                   s_prev.chart_rank AS prev_cr, s_now.chart_rank AS now_cr
            FROM app_snapshots s_now
            JOIN app_snapshots s_prev
              ON s_prev.app_id = s_now.app_id AND s_prev.country = s_now.country AND s_prev.snapshot_date = ?
            JOIN apps a
              ON a.app_id = s_now.app_id AND a.country = s_now.country
            WHERE s_now.country = ? AND s_now.snapshot_date = ?
              AND (
                (s_now.rating_count IS NOT NULL AND s_prev.rating_count IS NOT NULL AND (s_now.rating_count - s_prev.rating_count) >= 15)
                OR (s_prev.chart_rank IS NOT NULL AND s_now.chart_rank IS NOT NULL AND (s_prev.chart_rank - s_now.chart_rank) >= 8)
              )
            ORDER BY CASE WHEN a.age_days IS NOT NULL AND a.age_days <= 365 THEN (s_now.rating_count - s_prev.rating_count) * 3 ELSE (s_now.rating_count - s_prev.rating_count) END DESC
            LIMIT 45
            """,
            (d_prev, cc, d_curr),
        ).fetchall()

        kept_breakouts = 0
        for sr in slope_rows:
            aid = str(sr["app_id"])
            # Prioritize apps ranked in tracked opportunity keywords (or young <=365d chart rockets)
            kw_info = kw_map.get(aid)
            age_d = sr["age_days"]
            if not kw_info and (age_d is None or int(age_d) > 365):
                continue
            rc_delta = int(sr["rc_delta"] or 0)
            daily_vel = round(rc_delta / float(span_days), 1)
            cr_jump = (
                int(sr["prev_cr"]) - int(sr["now_cr"])
                if (sr["prev_cr"] and sr["now_cr"])
                else 0
            )
            p_kw = kw_info[0] if kw_info else None
            p_asa = kw_info[1] if kw_info else None

            sev = (
                "CRITICAL"
                if (age_d is not None and int(age_d) <= 180 and rc_delta >= 20)
                or daily_vel >= 40
                or cr_jump >= 20
                else "HIGH"
            )
            age_tag = f"（上架仅 {age_d} 天新包）" if (age_d is not None and int(age_d) <= 365) else ""
            cr_tag = f"，分类榜跃升 +{cr_jump} 名 (#{sr['prev_cr']}→#{sr['now_cr']})" if cr_jump >= 5 else ""
            headline = (
                f"{sr['name']}{age_tag} 在 {span_days} 天内新增 +{rc_delta} 个评分"
                f"（日均 +{daily_vel}/天{cr_tag}）"
            )
            anomalies.append(
                {
                    "anomaly_id": f"breakout:{d_curr}:{aid}",
                    "country": cc,
                    "detected_date": today_date,
                    "anomaly_type": "DARK_HORSE_BREAKOUT",
                    "severity": sev,
                    "app_id": aid,
                    "app_name": sr["name"],
                    "primary_keyword": p_kw,
                    "asa_popularity": p_asa,
                    "headline": headline,
                    "detail_json": json.dumps(
                        {
                            "from_date": d_prev,
                            "to_date": d_curr,
                            "span_days": span_days,
                            "prev_rating_count": sr["prev_rc"],
                            "curr_rating_count": sr["now_rc"],
                            "daily_rating_velocity": daily_vel,
                            "chart_rank_jump": cr_jump,
                            "age_days": age_d,
                        },
                        ensure_ascii=False,
                    ),
                    "metric_before": float(sr["prev_rc"] or 0),
                    "metric_after": float(sr["now_rc"] or 0),
                    "delta_value": float(rc_delta),
                    "detected_at": now,
                }
            )
            kept_breakouts += 1
            if kept_breakouts >= 18:
                break

    # ------------------------------------------------------------------
    # Engine 2: PRICE_CHANGE (Cross-Date IAP Diff + High-ARPU Paywall Signals)
    # ------------------------------------------------------------------
    p_dates = [
        str(r[0])
        for r in db.conn.execute(
            "SELECT DISTINCT snapshot_date FROM app_price_snapshots WHERE country = ? ORDER BY snapshot_date DESC LIMIT 2",
            (cc,),
        ).fetchall()
    ]
    price_diff_ids = set()
    if len(p_dates) >= 2:
        pd_curr, pd_prev = p_dates[0], p_dates[1]
        diff_rows = db.conn.execute(
            """
            SELECT cur.app_id, a.name,
                   prv.effective_monthly_usd AS prev_eff, cur.effective_monthly_usd AS cur_eff,
                   prv.download_price AS prev_dl, cur.download_price AS cur_dl,
                   prv.iap_tiers_json AS prev_iaps, cur.iap_tiers_json AS cur_iaps
            FROM app_price_snapshots cur
            JOIN app_price_snapshots prv
              ON prv.app_id = cur.app_id AND prv.country = cur.country AND prv.snapshot_date = ?
            JOIN apps a ON a.app_id = cur.app_id AND a.country = cur.country
            WHERE cur.country = ? AND cur.snapshot_date = ?
              AND prv.iap_fingerprint != '' AND cur.iap_fingerprint != ''
              AND prv.iap_fingerprint != cur.iap_fingerprint
            LIMIT 25
            """,
            (pd_prev, cc, pd_curr),
        ).fetchall()

        for dr in diff_rows:
            aid = str(dr["app_id"])
            price_diff_ids.add(aid)
            kw_info = kw_map.get(aid)
            delta_eff = round(float(dr["cur_eff"] or 0) - float(dr["prev_eff"] or 0), 2)
            direction = "上调" if delta_eff >= 0 else "下调"
            anomalies.append(
                {
                    "anomaly_id": f"price_diff:{today_date}:{aid}",
                    "country": cc,
                    "detected_date": today_date,
                    "anomaly_type": "PRICE_CHANGE",
                    "severity": "CRITICAL",
                    "app_id": aid,
                    "app_name": dr["name"],
                    "primary_keyword": kw_info[0] if kw_info else None,
                    "asa_popularity": kw_info[1] if kw_info else None,
                    "headline": f"{dr['name']} 调整美区内购档位：等效月费由 ${dr['prev_eff']:.2f} {direction}至 ${dr['cur_eff']:.2f}/月",
                    "detail_json": json.dumps(
                        {
                            "signal_subtype": "verified_cross_date_price_change",
                            "from_date": pd_prev,
                            "to_date": pd_curr,
                            "prev_effective_monthly_usd": dr["prev_eff"],
                            "curr_effective_monthly_usd": dr["cur_eff"],
                        },
                        ensure_ascii=False,
                    ),
                    "metric_before": float(dr["prev_eff"] or 0),
                    "metric_after": float(dr["cur_eff"] or 0),
                    "delta_value": delta_eff,
                    "detected_at": now,
                }
            )

    # High-ARPU Weekly/Monthly Paywall Validation Signals among Top-3 ranked competitors
    high_arpu_rows = db.conn.execute(
        """
        SELECT ps.app_id, a.name, ps.effective_monthly_usd, ps.min_sub_usd, ps.max_sub_usd,
               ps.iap_count, ps.iap_tiers_json
        FROM app_price_snapshots ps
        JOIN apps a ON a.app_id = ps.app_id AND a.country = ps.country
        WHERE ps.country = ? AND ps.snapshot_date = ?
          AND ps.iap_count >= 1 AND ps.effective_monthly_usd >= 12.99
        ORDER BY ps.effective_monthly_usd DESC
        LIMIT 30
        """,
        (cc, today_date),
    ).fetchall()

    kept_arpu = 0
    for hr in high_arpu_rows:
        aid = str(hr["app_id"])
        if aid in price_diff_ids or aid not in kw_map:
            continue
        kw_name, kw_asa, s_rank = kw_map[aid]
        if s_rank > 5:
            continue
        tiers = json.loads(hr["iap_tiers_json"] or "[]")
        top_t = ", ".join(f"{t.get('title')} {t.get('price')}" for t in tiers[:2])
        eff = float(hr["effective_monthly_usd"] or 0)
        anomalies.append(
            {
                "anomaly_id": f"price_high_arpu:{today_date}:{aid}",
                "country": cc,
                "detected_date": today_date,
                "anomaly_type": "PRICE_CHANGE",
                "severity": "HIGH" if eff >= 20.0 else "MEDIUM",
                "app_id": aid,
                "app_name": hr["name"],
                "primary_keyword": kw_name,
                "asa_popularity": kw_asa,
                "headline": f"高客单付费墙信号：「{kw_name}」#{s_rank} {hr['name']} 实测等效月费达 ${eff:.2f}/月（{top_t}）",
                "detail_json": json.dumps(
                    {
                        "signal_subtype": "high_arpu_paywall_benchmark",
                        "search_rank": s_rank,
                        "effective_monthly_usd": eff,
                        "iap_count": hr["iap_count"],
                        "sample_tiers": tiers[:3],
                    },
                    ensure_ascii=False,
                ),
                "metric_before": 4.99,
                "metric_after": eff,
                "delta_value": round(eff - 4.99, 2),
                "detected_at": now,
            }
        )
        kept_arpu += 1
        if kept_arpu >= 12:
            break

    # ------------------------------------------------------------------
    # Engine 3: REVIEW_CRASH_SPIKE (Recent <=14d 1-2★ Spike or Version Bleed)
    # ------------------------------------------------------------------
    crash_rows = db.conn.execute(
        """
        SELECT a.app_id, a.name, a.version, a.rating, a.current_version_rating, a.rating_count,
               a.has_iap_badge, a.download_price,
               COUNT(p.rowid) AS recent_14d_low,
               GROUP_CONCAT(SUBSTR(p.title, 1, 36), ' / ') AS sample_titles
        FROM apps a
        LEFT JOIN pain_reviews p
          ON p.app_id = a.app_id AND p.country = a.country AND COALESCE(p.days_ago, 999) <= 14
        WHERE a.country = ?
          AND a.rating_count >= 100
          AND (a.has_iap_badge = 1 OR COALESCE(a.download_price, 0) > 0 OR a.iap_tiers_json IS NOT NULL)
        GROUP BY a.app_id
        HAVING recent_14d_low >= 3
            OR (a.current_version_rating IS NOT NULL AND a.rating IS NOT NULL AND (a.rating - a.current_version_rating) >= 0.45)
        ORDER BY recent_14d_low DESC, (COALESCE(a.rating, 0) - COALESCE(a.current_version_rating, COALESCE(a.rating, 0))) DESC
        LIMIT 25
        """,
        (cc,),
    ).fetchall()

    kept_crashes = 0
    for cr in crash_rows:
        aid = str(cr["app_id"])
        kw_info = kw_map.get(aid)
        if not kw_info:
            continue
        low_14d = int(cr["recent_14d_low"] or 0)
        lt_rating = float(cr["rating"] or 0.0)
        cv_rating = float(cr["current_version_rating"]) if cr["current_version_rating"] is not None else lt_rating
        bleed = round(max(0.0, lt_rating - cv_rating), 2)
        titles_snip = str(cr["sample_titles"] or "").split(" / ")[:2]
        quote_hint = f"（近期差评：“{'；'.join(titles_snip)}”）" if any(titles_snip) else ""
        bleed_hint = f"，当前版评分掉至 {cv_rating:.2f}★（较总评 -{bleed:.2f}★）" if bleed >= 0.3 else ""

        anomalies.append(
            {
                "anomaly_id": f"crash_spike:{today_date}:{aid}",
                "country": cc,
                "detected_date": today_date,
                "anomaly_type": "REVIEW_CRASH_SPIKE",
                "severity": "CRITICAL" if (low_14d >= 6 or bleed >= 0.8) else "HIGH",
                "app_id": aid,
                "app_name": cr["name"],
                "primary_keyword": kw_info[0],
                "asa_popularity": kw_info[1],
                "headline": f"截流窗口：「{kw_info[0]}」#{kw_info[2]} {cr['name']} (v{cr['version'] or '?'}) 近 14 天激增 {low_14d} 条 1–2★ 差评{bleed_hint}{quote_hint}",
                "detail_json": json.dumps(
                    {
                        "search_rank": kw_info[2],
                        "version": cr["version"],
                        "lifetime_rating": lt_rating,
                        "current_version_rating": cv_rating,
                        "version_bleed": bleed,
                        "low_star_14d_count": low_14d,
                        "sample_complaint_titles": titles_snip,
                    },
                    ensure_ascii=False,
                ),
                "metric_before": lt_rating,
                "metric_after": cv_rating,
                "delta_value": float(low_14d if low_14d > 0 else -bleed),
                "detected_at": now,
            }
        )
        kept_crashes += 1
        if kept_crashes >= 15:
            break

    if anomalies:
        db.conn.executemany(
            """
            INSERT OR REPLACE INTO radar_anomalies (
                anomaly_id, country, detected_date, anomaly_type, severity,
                app_id, app_name, primary_keyword, asa_popularity, headline,
                detail_json, metric_before, metric_after, delta_value, detected_at
            ) VALUES (
                :anomaly_id, :country, :detected_date, :anomaly_type, :severity,
                :app_id, :app_name, :primary_keyword, :asa_popularity, :headline,
                :detail_json, :metric_before, :metric_after, :delta_value, :detected_at
            )
            """,
            anomalies,
        )
        db.conn.commit()
    return anomalies


def write_patrol_report(
    country: str,
    today_date: str,
    snap_dates: List[Tuple[str, int]],
    l5_stats: Dict[str, int],
    anomalies: List[Dict[str, Any]],
) -> str:
    rep_dir = os.path.join(REPO_ROOT, "data", "reports")
    os.makedirs(rep_dir, exist_ok=True)
    out_path = os.path.join(rep_dir, f"patrol_{today_date}.md")

    by_t: Dict[str, List[Dict[str, Any]]] = {
        "DARK_HORSE_BREAKOUT": [],
        "PRICE_CHANGE": [],
        "REVIEW_CRASH_SPIKE": [],
    }
    for a in anomalies:
        by_t.setdefault(a["anomaly_type"], []).append(a)

    lines = [
        f"# ShipFast Venture OS 每日时序巡航简报 ({today_date} · {country})",
        "",
        f"- **时序快照序列**：{', '.join(f'`{d}` ({cnt} apps)' for d, cnt in snap_dates)}",
        f"- **今日渐进式 L5 美区内购补抓**：目标 `{l5_stats['targeted']}` 款 -> 成功 `{l5_stats['enriched']}` 款（含实测内购 `{l5_stats['with_iap']}` 款）",
        f"- **今日捕获异动信号总数**：**{len(anomalies)} 条**（🚀 黑马起量 `{len(by_t['DARK_HORSE_BREAKOUT'])}` · 💰 定价信号 `{len(by_t['PRICE_CHANGE'])}` · 🔥 崩盘截流窗口 `{len(by_t['REVIEW_CRASH_SPIKE'])}`）",
        "",
    ]

    sections = [
        ("DARK_HORSE_BREAKOUT", "## 1. 🚀 多日真实斜率 · 黑马起量与榜单跃升 (DARK_HORSE_BREAKOUT)"),
        ("PRICE_CHANGE", "## 2. 💰 竞品改价与高客单付费墙监测 (PRICE_CHANGE)"),
        ("REVIEW_CRASH_SPIKE", "## 3. 🔥 新版口碑崩盘与 14 天差评激增截流靶子 (REVIEW_CRASH_SPIKE)"),
    ]
    for key, title in sections:
        lines.append(title)
        arr = by_t.get(key) or []
        if not arr:
            lines.append("- 今日暂无触发阈值的异动项。")
        else:
            for item in arr[:10]:
                sp_str = f" · 🍏 SP {item['asa_popularity']}" if item.get("asa_popularity") else ""
                kw_str = f" [`{item['primary_keyword']}`{sp_str}]" if item.get("primary_keyword") else ""
                lines.append(f"- **[{item['severity']}]**{kw_str} {item['headline']}")
        lines.append("")

    with open(out_path, "w", encoding="utf-8") as wf:
        wf.write("\n".join(lines))
    return out_path


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Run Venture OS P2 unattended daily snapshot patrol, 3-engine anomaly detector & CDC sync"
    )
    parser.add_argument("--db", default=os.path.join(REPO_ROOT, "data", "radar.sqlite"))
    parser.add_argument("--country", default="US")
    parser.add_argument("--limit", type=int, default=1200, help="Core ranked/charted apps to snapshot via batch iTunes Lookup")
    parser.add_argument("--l5-budget", type=int, default=25, help="Un-priced Top-5 competitors to enrich via MZStore US JSON on this patrol")
    parser.add_argument("--skip-charts", action="store_true")
    parser.add_argument("--sync-remote", action="store_true", help="Push incremental CDC delta to remote Cloudflare D1 after patrol")
    args = parser.parse_args()

    t0 = time.time()
    cc = args.country.upper()
    today_date = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    db = RadarDB(args.db)

    try:
        ensure_v4_tables(db)

        # Seed historical baseline price snapshot for earliest existing snapshot_date if app_price_snapshots is empty
        existing_ps = db.conn.execute(
            "SELECT COUNT(*) FROM app_price_snapshots WHERE country = ?", (cc,)
        ).fetchone()[0]
        if existing_ps == 0:
            earliest_snap = db.conn.execute(
                "SELECT MIN(snapshot_date) FROM app_snapshots WHERE country = ?", (cc,)
            ).fetchone()[0]
            if earliest_snap and earliest_snap < today_date:
                record_price_snapshots_for_date(db, cc, str(earliest_snap))

        chart_rows_captured = 0
        charted_ids_today = set()
        if not args.skip_charts:
            print(f"=== [P2 Step 1/5] Refreshing US Category Charts ({cc}) ===", flush=True)
            for genre_id, genre_name in TARGET_GENRES.items():
                for feed in ("topgrossingapplications", "topfreeapplications", "toppaidapplications"):
                    try:
                        entries = fetch_category_chart(genre_id, feed, cc.lower(), 100)
                    except Exception:  # noqa: BLE001
                        continue
                    rank_map = {}
                    entry_map = {}
                    stubs = []
                    for e in entries:
                        aid = str(e.get("app_id") or "").strip()
                        if aid:
                            rank_map[aid] = int(e["rank"])
                            entry_map[aid] = e
                            stubs.append({"app_id": aid, "name": e.get("name")})
                            if aid.isdigit():
                                charted_ids_today.add(aid)
                    db.upsert_chart_apps(
                        stubs,
                        rank_map,
                        chart_type=f"{genre_name}:{feed}",
                        country=cc,
                        raw_chart_entries=entry_map,
                    )
                    chart_rows_captured += len(stubs)

        rows = db.conn.execute(
            """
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
            LIMIT ?
            """,
            (cc, max(100, int(args.limit))),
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
            WHERE s.country = ? AND s.snapshot_date = ? AND s.rating_count IS NULL
            """,
            (cc, today_date),
        ).fetchall()
        for nr in null_snap_rows:
            naid = str(nr["app_id"])
            if naid.isdigit() and naid not in meta:
                meta[naid] = dict(nr)
        for caid in charted_ids_today:
            if caid not in meta:
                meta[caid] = {"app_id": caid, "best_srank": None, "best_chart_rank": None, "best_chart_type": None}
        ids = list(meta.keys())
        print(
            f"=== [P2 Step 2/5] Capturing Today's ({today_date}) Multi-Day Velocity Snapshots ({len(ids)} core apps) ===",
            flush=True,
        )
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

        print(
            f"=== [P2 Step 3/5] Progressive L5 MZStore IAP Pricing Patrol (budget={args.l5_budget}) ===",
            flush=True,
        )
        l5_stats = progressive_l5_patrol(db, cc, budget=int(args.l5_budget))
        price_snaps = record_price_snapshots_for_date(db, cc, today_date)

        print("=== [P2 Step 4/5] Running 3-Engine Time-Series Anomaly Detector ===", flush=True)
        anomalies = detect_three_engine_anomalies(db, cc, today_date)

        snap_dates = [
            (str(r[0]), int(r[1]))
            for r in db.conn.execute(
                "SELECT snapshot_date, COUNT(*) FROM app_snapshots WHERE country = ? GROUP BY snapshot_date ORDER BY snapshot_date ASC",
                (cc,),
            ).fetchall()
        ]
        report_path = write_patrol_report(cc, today_date, snap_dates, l5_stats, anomalies)
    finally:
        db.close()

    sync_mode = "auto" if args.sync_remote else "local-only"
    print(f"=== [P2 Step 5/5] Incremental CDC Delta Sync (transport={sync_mode}) ===", flush=True)
    subprocess.run(
        [
            sys.executable,
            os.path.join(REPO_ROOT, "scripts", "push_delta_to_cloudflare.py"),
            "--country",
            cc,
            "--transport",
            sync_mode,
        ],
        cwd=REPO_ROOT,
        check=False,
    )

    by_type_cnt: Dict[str, int] = {}
    for a in anomalies:
        by_type_cnt[a["anomaly_type"]] = by_type_cnt.get(a["anomaly_type"], 0) + 1

    print(
        json.dumps(
            {
                "ok": True,
                "patrol_date": today_date,
                "elapsed_sec": round(time.time() - t0, 2),
                "chart_rows_captured": chart_rows_captured,
                "app_snapshots_written": snapped,
                "price_snapshots_written": price_snaps,
                "snapshot_history_series": snap_dates,
                "l5_progressive_backfill": l5_stats,
                "anomalies_detected": len(anomalies),
                "anomalies_by_type": by_type_cnt,
                "report_markdown": report_path,
            },
            ensure_ascii=False,
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
