#!/usr/bin/env python3
"""
Venture OS P1 — Reverse-ASA Non-Brand High-Potential Tool Discovery Engine.

Inverts the traditional discovery funnel:
  1. Mines the 7,500+ Official Apple Ads (`asa_search_terms`) records across consumer/B2B
     App Store genres (`SP 50–100`) to discover high-volume search terms not yet in `keyword_tasks`.
  2. Filters out navigational Big-Tech/SaaS/Social/Bank/Hardware/TV-Brand queries and single-word
     OS-dominated terms, scoring pure functional utility & subscription tool intents.
  3. Enqueues top candidates into `keyword_tasks` WITH their verbatim Official Apple Ads
     `asa_popularity`, `asa_popularity_in_genre`, `asa_rank_in_genre`, and `asa_genre` preserved!
  4. Optionally executes full L1–L5 scanning (`--scan-limit N`) + paced `MZStore` L5 US IAP
     pricing backfill on newly discovered tracks so every new track enters `DONE` with real MRR.

Usage:
  python3 scripts/reverse_seed_from_asa.py --dry-run --top 30
  python3 scripts/reverse_seed_from_asa.py --enqueue-top 35 --scan-limit 16
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
from typing import Any, Dict, List, Optional, Tuple

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from radar.db import RadarDB, utc_now_iso  # noqa: E402
from radar.scanner import BatchScanner, EndpointRateLimiter  # noqa: E402
from radar.sources import fetch_single_app_ssr  # noqa: E402

ASA_GENRE_TO_APPSTORE: Dict[str, Tuple[str, int]] = {
    "PRODUCTIVITY_UTILITIES": ("Utilities", 6002),
    "BUSINESS": ("Productivity", 6007),
    "FINANCE": ("Productivity", 6007),
    "PHOTO_VIDEO": ("Photo & Video", 6008),
    "HEALTH_FITNESS": ("Health & Fitness", 6013),
    "LIFESTYLE": ("Lifestyle", 6012),
    "EDUCATION": ("Utilities", 6002),
    "FOOD_DRINK": ("Health & Fitness", 6013),
    "TRAVEL": ("Utilities", 6002),
    "SPORTS": ("Health & Fitness", 6013),
}

# Strict brand, hardware-manufacturer, bank, carrier, social & SaaS trademark exclusion regex
REVERSE_ASA_BRAND_BLOCK_RE = re.compile(
    r"(?:\b(?:google|apple|microsoft|amazon|adobe|canva|capcut|vn|inshot|picsart|lightroom|"
    r"photoshop|snapseed|vsco|remini|faceapp|facetune|photoroom|bazaart|hypic|EPIK|meitu|"
    r"tiktok|instagram|facebook|whatsapp|youtube|netflix|spotify|snapchat|telegram|discord|"
    r"reddit|pinterest|threads|x|twitter|twitch|hulu|disney|peacock|max|paramount|tubi|"
    r"chatgpt|openai|claude|anthropic|gemini|copilot|perplexity|midjourney|deepseek|grok|"
    r"camscanner|cam\s+scanner|genius\s+scan|tiny\s+scanner|scannable|evernote|notion|"
    r"goodnotes|notability|onenote|obsidian|trello|asana|monday|slack|zoom|teams|webex|"
    r"dropbox|onedrive|icloud|box|docusign|pandadoc|hellosign|ilovepdf|smallpdf|foxit|"
    r"quizlet|duolingo|kahoot|photomath|mathway|brainly|chegg|coursera|udemy|babbel|"
    r"myfitnesspal|lose\s+it|cronometer|yuka|noom|weight\s+watchers|ww|strava|alltrails|"
    r"garmin|fitbit|oura|whoop|peloton|nike|adidas|planet\s+fitness|classpass|mindbody|"
    r"flo|clue|ovia|stardust|premom|glow|what\s+to\s+expect|babycenter|huckleberry|"
    r"calm|headspace|insight\s+timer|finch|betterhelp|talkspace|"
    r"stride|quickbooks|intuit|turbotax|expensify|freshbooks|wave|xero|square|stripe|"
    r"paypal|venmo|cash\s+app|zelle|chime|chase|wells\s+fargo|bank\s+of\s+america|capital\s+one|"
    r"citi|amex|discover|sofi|robinhood|coinbase|binance|fidelity|vanguard|schwab|"
    r"credit\s+karma|experian|equifax|transunion|rocket\s+money|mint|ynab|monarch|"
    r"roku|tcl|onn|insignia|vizio|hisense|samsung|lg|sony|panasonic|philips|fire\s*tv|"
    r"firestick|chromecast|xfinity|spectrum|directv|dish|att|verizon|tmobile|t-mobile|"
    r"uber|lyft|doordash|instacart|airbnb|booking|expedia|hopper|kayak|waze|life360|"
    r"shazam|bandlab|simply\s+guitar|yousician|ultimate\s+guitar|fender|smule|"
    r"hard\s+rock|draftkings|fanduel|betmgm|bet365|caesars|\bbet\b|casino|poker|slots|"
    r"passport\s+parking|parkmobile|paybyphone|spothero|pic\s+collage|voice\s+memo|voice\s+memos|"
    r"lego|2k|2k25|2k26|nba|nfl|mlb|nhl|fifa|ea\s+sports|turbo\s*tax|chronometer|freedom\s+mortgage|"
    r"invoice\s+fly|invoice\s+simple|joist|jobber|housecall\s+pro|"
    r"bible|quran|roblox|minecraft|fortnite|pokemon|wordle|sudoku|solitaire|chess)\b"
    r"|[:–—©®™!+]|&|\bapp\s+store\b|\blogin\b|\bportal\b)",
    re.I,
)

# Functional tool head nouns & action intents with proven indie subscription conversion
HIGH_INTENT_TOOL_PATTERNS: List[Tuple[re.Pattern, str, float]] = [
    (re.compile(r"\b(tracker|log|logger|diary|journal)\b", re.I), "tracker_log", 18.0),
    (re.compile(r"\b(scanner|scan|ocr|reader)\b", re.I), "scanner_doc", 19.0),
    (re.compile(r"\b(maker|creator|generator|builder|designer)\b", re.I), "creator_tool", 17.5),
    (re.compile(r"\b(meter|detector|analyzer|measure|level|tuner|speedometer|altimeter|barometer)\b", re.I), "sensor_meter", 20.0),
    (re.compile(r"\b(compressor|converter|resizer|cleaner|remover|merger)\b", re.I), "file_utility", 19.5),
    (re.compile(r"\b(recorder|transcriber|teleprompter|dictation)\b", re.I), "audio_video_tool", 18.0),
    (re.compile(r"\b(calculator|estimator|currency|bmi|tax|tip|mortgage)\b", re.I), "calculator_fin", 16.5),
    (re.compile(r"\b(timer|countdown|pomodoro|stopwatch|interval|contraction|fasting|reminder)\b", re.I), "timer_habit", 18.5),
    (re.compile(r"\b(fax|pdf|signature|sign|invoice|receipt|estimate|mileage)\b", re.I), "b2b_micro_saas", 22.0),
    (re.compile(r"\b(identifier|plant\s+id|bird\s+id|coin\s+id|rock\s+id|mushroom\s+id)\b", re.I), "ai_identifier", 19.0),
    (re.compile(r"\b(collage\s+maker|watermark|passport\s+photo|timestamp|stop\s+motion|blur|background\s+remover)\b", re.I), "photo_video_niche", 18.5),
]

# Too-broad single words dominated by Apple system apps or mega-giants
TOO_BROAD_SINGLE_WORDS = {
    "calculator", "timer", "calendar", "notes", "weather", "clock", "mail", "email",
    "camera", "photos", "music", "podcast", "podcasts", "maps", "translate", "translator",
    "compass", "flashlight", "files", "wallet", "health", "fitness", "books", "news",
    "pdf", "scanner", "planner", "editor", "recorder", "counter", "remote", "fax",
    "tuner", "cleaner", "reader", "converter", "tracker", "alarm", "vpn", "browser",
}

ALLOWED_SINGLE_WORD_TOOLS = {
    "speedometer", "teleprompter", "pedometer", "metronome", "altimeter", "clinometer",
    "barometer", "stroboscope", "protractor",
}


def evaluate_asa_candidate(
    term: str, sp: int, genre: str, rank_in_genre: Optional[int]
) -> Optional[Dict[str, Any]]:
    clean = re.sub(r"\s+", " ", str(term or "").strip().lower())
    if not clean or len(clean) < 4 or len(clean) > 42:
        return None
    if genre not in ASA_GENRE_TO_APPSTORE:
        return None
    if not re.match(r"^[a-z0-9\s']+$", clean):
        return None
    if REVERSE_ASA_BRAND_BLOCK_RE.search(clean):
        return None

    words = clean.split()
    if len(words) == 1:
        if clean in TOO_BROAD_SINGLE_WORDS or clean not in ALLOWED_SINGLE_WORD_TOOLS:
            return None
    if len(words) > 5:
        return None

    matched_intents: List[Tuple[str, float]] = []
    for pat, intent_key, bonus in HIGH_INTENT_TOOL_PATTERNS:
        if pat.search(clean):
            matched_intents.append((intent_key, bonus))

    if not matched_intents and clean not in ALLOWED_SINGLE_WORD_TOOLS:
        return None

    matched_intents.sort(key=lambda x: x[1], reverse=True)
    primary_intent = matched_intents[0][0] if matched_intents else "sensor_meter"
    intent_bonus = matched_intents[0][1] if matched_intents else 16.0
    multi_intent_bonus = min(6.0, (len(matched_intents) - 1) * 3.0) if len(matched_intents) > 1 else 0.0

    # Specific 2-4 word functional phrases (e.g. "contraction timer", "fax from iphone free") convert best for indies
    specificity_bonus = 6.0 if 2 <= len(words) <= 4 else 2.0
    if any(w in {"free", "iphone", "pro"} for w in words):
        specificity_bonus += 1.5

    cost_profile = (
        "light_api"
        if any(k in clean for k in ("identifier", "ai ", "transcrib", "translate", "fax"))
        else "on_device"
    )
    appstore_cat, genre_id = ASA_GENRE_TO_APPSTORE[genre]

    discovery_score = round(
        float(sp) * 0.85 + intent_bonus + multi_intent_bonus + specificity_bonus, 1
    )
    return {
        "keyword": clean,
        "asa_popularity": int(sp),
        "asa_genre": genre,
        "asa_rank_in_genre": rank_in_genre,
        "category": appstore_cat,
        "genre_id": genre_id,
        "intent_type": primary_intent,
        "cost_profile": cost_profile,
        "word_count": len(words),
        "discovery_score": discovery_score,
    }


def discover_from_asa_pool(
    db: RadarDB, country: str = "US", min_sp: int = 52
) -> List[Dict[str, Any]]:
    cc = country.upper()
    existing_kws = {
        str(r[0]).strip().lower()
        for r in db.conn.execute(
            "SELECT keyword FROM keyword_tasks WHERE country = ?", (cc,)
        ).fetchall()
    }
    asa_rows = db.conn.execute(
        """
        SELECT search_term, genre, popularity_1_100, popularity_in_genre, rank_in_genre
        FROM asa_search_terms
        WHERE country = ? AND popularity_1_100 >= ?
        ORDER BY popularity_1_100 DESC, COALESCE(rank_in_genre, 9999) ASC
        """,
        (cc, int(min_sp)),
    ).fetchall()

    best_by_term: Dict[str, Dict[str, Any]] = {}
    for r in asa_rows:
        term = str(r["search_term"] or "").strip().lower()
        if not term or term in existing_kws:
            continue
        ev = evaluate_asa_candidate(
            term=term,
            sp=int(r["popularity_1_100"] or 0),
            genre=str(r["genre"] or ""),
            rank_in_genre=r["rank_in_genre"],
        )
        if not ev:
            continue
        ev["asa_popularity_in_genre"] = r["popularity_in_genre"]
        prev = best_by_term.get(term)
        if (
            not prev
            or ev["asa_popularity"] > prev["asa_popularity"]
            or (
                ev["asa_popularity"] == prev["asa_popularity"]
                and ev["discovery_score"] > prev["discovery_score"]
            )
        ):
            best_by_term[term] = ev

    ranked = sorted(
        best_by_term.values(),
        key=lambda x: (x["discovery_score"], x["asa_popularity"]),
        reverse=True,
    )
    return ranked


def enqueue_discovered_candidates(
    db: RadarDB, candidates: List[Dict[str, Any]], country: str = "US"
) -> List[str]:
    cc = country.upper()
    now = utc_now_iso()
    enqueued: List[str] = []
    for idx, c in enumerate(candidates, start=1):
        kw = c["keyword"]
        cur = db.conn.execute(
            """
            INSERT OR IGNORE INTO keyword_tasks (
                keyword, country, seed_order, source_seed, category, genre_id,
                intent_type, cost_profile, depth, hint_rank, stage,
                asa_popularity, asa_popularity_in_genre, asa_rank_in_genre,
                asa_genre, asa_popularity_source, asa_fetched_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, 'PENDING', ?, ?, ?, ?, 'apple_ads_v1_reverse_seed', ?, ?)
            """,
            (
                kw,
                cc,
                500 + idx,
                kw,
                c["category"],
                c["genre_id"],
                c["intent_type"],
                c["cost_profile"],
                c["asa_popularity"],
                c.get("asa_popularity_in_genre"),
                c.get("asa_rank_in_genre"),
                c["asa_genre"],
                now,
                now,
            ),
        )
        if cur.rowcount > 0:
            enqueued.append(kw)
    db.conn.commit()
    return enqueued


def paced_l5_enrich_keywords(
    db: RadarDB, keywords: List[str], country: str = "US", top_n: int = 5
) -> Dict[str, int]:
    """Enrich Top-N competitors across given keywords using gentle pacing to avoid MZStore 403s."""
    cc = country.upper()
    if not keywords:
        return {"targeted": 0, "enriched": 0, "with_iap": 0}
    ph = ", ".join(["?"] * len(keywords))
    rows = db.conn.execute(
        f"""
        SELECT DISTINCT a.app_id, a.name, a.web_fetched_at, a.iap_tiers_json, a.subtitle
        FROM keyword_app_rankings r
        JOIN apps a ON a.app_id = r.app_id AND a.country = r.country
        WHERE r.country = ? AND LOWER(r.keyword) IN ({ph}) AND r.search_rank <= ?
        ORDER BY r.search_rank ASC
        """,
        [cc, *[k.lower() for k in keywords], int(top_n)],
    ).fetchall()

    pending = [
        dict(r)
        for r in rows
        if not (
            r["web_fetched_at"]
            and (r["subtitle"] is not None or r["iap_tiers_json"] not in (None, "", "[]"))
        )
    ]
    enriched = 0
    with_iap = 0
    consecutive_403 = 0
    for idx, item in enumerate(pending, start=1):
        aid = str(item["app_id"])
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
                        f"    [L5 Circuit-Breaker] MZStore temporary 403 cooldown active after {enriched} apps -> deferring remaining {len(pending) - idx} apps to next daily patrol.",
                        flush=True,
                    )
                    break
                time.sleep(2.5)
        if idx < len(pending):
            time.sleep(0.45)
    return {"targeted": len(pending), "enriched": enriched, "with_iap": with_iap}


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Reverse-discover non-brand high-SP iOS utility tracks from 7,500 official Apple Ads terms"
    )
    parser.add_argument("--db", default=os.path.join(REPO_ROOT, "data", "radar.sqlite"))
    parser.add_argument("--country", default="US")
    parser.add_argument("--min-sp", type=int, default=52)
    parser.add_argument("--top", type=int, default=35, help="Max discovered candidates to inspect/enqueue")
    parser.add_argument("--scan-limit", type=int, default=0, help="Immediately scan N newly enqueued tracks (L1-L5)")
    parser.add_argument("--expand-hints", type=int, default=0, help="L1 autocomplete child hints to enqueue per seed during fast reverse scan")
    parser.add_argument("--dry-run", action="store_true", help="Preview ranked non-brand candidates without writing to DB")
    args = parser.parse_args()

    cc = args.country.upper()
    db = RadarDB(args.db)
    try:
        candidates = discover_from_asa_pool(db, country=cc, min_sp=args.min_sp)
        picked = candidates[: max(1, int(args.top))]

        if args.dry_run:
            print(
                json.dumps(
                    {
                        "dry_run": True,
                        "total_qualified_non_brand_tracks": len(candidates),
                        "showing_top": len(picked),
                        "candidates": picked,
                    },
                    ensure_ascii=False,
                    indent=2,
                )
            )
            return 0

        enqueued = enqueue_discovered_candidates(db, picked, country=cc)
        scan_results: Dict[str, str] = {}
        l5_summary: Dict[str, int] = {"targeted": 0, "enriched": 0, "with_iap": 0}

        if args.scan_limit > 0:
            to_scan = [
                str(r["keyword"])
                for r in db.conn.execute(
                    """
                    SELECT keyword FROM keyword_tasks
                    WHERE country = ? AND seed_order >= 500
                      AND stage NOT IN ('DONE', 'SKIPPED_LOW_SIGNAL')
                    ORDER BY seed_order ASC
                    LIMIT ?
                    """,
                    (cc, int(args.scan_limit)),
                ).fetchall()
            ]
            limiter = EndpointRateLimiter(
                intervals={
                    "hints": 0.30,
                    "landscape": 0.40,
                    "reviews": 0.30,
                    "web_iap": 0.35,
                },
                jitter_ratio=0.1,
            )
            scanner = BatchScanner(
                db=db,
                limiter=limiter,
                country=cc,
                expand_top_hints=max(0, int(args.expand_hints)),
                deep_dive_top_apps=3,
                enable_web_iap=False,
            )
            for idx, kw in enumerate(to_scan, start=1):
                row = db.conn.execute(
                    "SELECT * FROM keyword_tasks WHERE keyword = ? AND country = ?",
                    (kw, cc),
                ).fetchone()
                if not row:
                    continue
                print(
                    f"  [Reverse-ASA Scan {idx}/{len(to_scan)}] '{kw}' (🍏 Official SP {row['asa_popularity']} · {row['asa_genre']})...",
                    flush=True,
                )
                st = scanner.process_single_task(row)
                scan_results[kw] = st

            done_kws = [k for k, st in scan_results.items() if st == "DONE"]
            if done_kws:
                print(
                    f"  [Reverse-ASA L5 Pricing] Completing Top-5 MZStore US IAP tiers across {len(done_kws)} newly DONE tracks...",
                    flush=True,
                )
                l5_summary = paced_l5_enrich_keywords(db, done_kws, country=cc, top_n=5)

        print(
            json.dumps(
                {
                    "ok": True,
                    "total_qualified_in_asa_pool": len(candidates),
                    "enqueued_count": len(enqueued),
                    "enqueued_keywords": enqueued,
                    "scanned_count": len(scan_results),
                    "scan_outcomes": scan_results,
                    "l5_top5_pricing_backfill": l5_summary,
                },
                ensure_ascii=False,
                indent=2,
            )
        )
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
