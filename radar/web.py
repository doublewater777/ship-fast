#!/usr/bin/env python3
"""
Lossless SQLite-backed local HTTP server and query layer for Opportunity Radar Web UI.

Exposes ALL structured & lossless Apple dimensions across L1-L5:
  - App icons (`icon_url_100`, `icon_url_512`), subtitles, promotional text
  - Full App Store descriptions, release notes, version history, chart summaries
  - iPhone & iPad screenshot galleries + video previews
  - Current-version rating vs all-time rating + 1-5★ rating histogram
  - File size, minimum iOS version, content advisories, device capabilities, B2B VPP flag
  - Seller website, artist page, support URL, privacy policy URL
  - App Privacy Nutrition Labels, similar apps, developer sibling portfolio matrix
  - 1-5★ customer reviews (with helpfulness votes) + 1-2★ pain quotes + raw JSON flags
"""

from __future__ import annotations

import json
import os
import threading
import urllib.parse
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Dict, List, Optional

from radar.db import RadarDB, utc_now_iso
from radar.scanner import (
    SIGNAL_LABELS,
    BatchScanner,
    EndpointRateLimiter,
    backfill_existing_signals,
    is_app_rising_star,
)
from radar.sources import (
    fetch_catalog_apps_rich,
    fetch_recent_reviews,
    fetch_search_hints,
    lookup_developer_apps,
)


class BackgroundScanCoordinator:
    """Allows non-blocking keyword scans, chart patrols, or L5 deep enrichment from Web UI."""

    def __init__(self, db_path: str, country: str = "US") -> None:
        self.db_path = db_path
        self.country = country.upper()
        self._lock = threading.Lock()
        self.is_running = False
        self.active_mode = ""
        self.last_result: Optional[Dict[str, Any]] = None
        self.last_error: Optional[str] = None

    def trigger(
        self,
        mode: str = "keywords",
        max_tasks: int = 4,
        category: Optional[str] = None,
        expand_top_hints: int = 2,
        skip_web_iap: bool = False,
        keyword: Optional[str] = None,
    ) -> bool:
        with self._lock:
            if self.is_running:
                return False
            self.is_running = True
            self.active_mode = mode
            self.last_error = None

        thread = threading.Thread(
            target=self._worker,
            args=(mode, max_tasks, category, expand_top_hints, skip_web_iap, keyword),
            daemon=True,
        )
        thread.start()
        return True

    def _worker(
        self,
        mode: str,
        max_tasks: int,
        category: Optional[str],
        expand_top_hints: int,
        skip_web_iap: bool,
        keyword: Optional[str],
    ) -> None:
        db = RadarDB(self.db_path)
        limiter = EndpointRateLimiter()
        try:
            if mode == "enrich_keyword" and keyword:
                kw = keyword.strip().lower()
                cc = self.country
                ranked = db.get_ranked_apps_for_keyword(kw, cc)[:6]
                target_ids = [str(a["app_id"]) for a in ranked]
                rich_map = limiter.call_with_backoff(
                    "web_iap", fetch_catalog_apps_rich, target_ids, cc.lower()
                )
                for aid, rdata in rich_map.items():
                    db.save_web_enrichment(aid, cc, rdata)
                for a in ranked[:4]:
                    aid = str(a["app_id"])
                    rev_data = limiter.call_with_backoff(
                        "reviews", fetch_recent_reviews, aid, cc.lower(), 2, True
                    )
                    db.save_app_deep_dive(aid, cc, rev_data, None)
                    if a.get("artist_id"):
                        port = limiter.call_with_backoff(
                            "landscape",
                            lookup_developer_apps,
                            int(a["artist_id"]),
                            cc.lower(),
                            80,
                        )
                        for sib in port.get("apps") or []:
                            db.upsert_app_metadata(sib, country=cc)
                        db.conn.commit()
                hints = limiter.call_with_backoff("hints", fetch_search_hints, kw, cc)
                db.save_keyword_hints(kw, cc, hints)
                self.last_result = {
                    "enriched_keyword": kw,
                    "catalog_apps": len(rich_map),
                    "hints": len(hints),
                }
            else:
                scanner = BatchScanner(
                    db=db,
                    limiter=limiter,
                    country=self.country,
                    expand_top_hints=expand_top_hints,
                    enable_web_iap=not skip_web_iap,
                )
                if mode == "charts":
                    chart_res = scanner.scan_category_rising_stars(
                        enqueue_discovered=True
                    )
                    batch_res = scanner.run_batch(max_depth=1, max_tasks=2)
                    self.last_result = {"charts": chart_res, "scanned": batch_res}
                else:
                    stats = scanner.run_batch(
                        max_depth=1,
                        category_filter=category
                        if category and category != "ALL"
                        else None,
                        max_tasks=max(1, min(int(max_tasks), 25)),
                    )
                    self.last_result = stats
                backfill_existing_signals(db, country=self.country)
        except Exception as exc:  # noqa: BLE001
            self.last_error = str(exc)
        finally:
            db.close()
            with self._lock:
                self.is_running = False
                self.active_mode = ""


def bootstrap_sqlite_if_needed(
    db_path: str,
    seeds_path: str,
    sample_json_path: str,
    country: str = "US",
) -> Dict[str, int]:
    """
    Ensure `data/radar.sqlite` is migrated, seeded with the 100 seeds, hydrated
    with `sample_verification.json` if empty, and backfilled with all 4 signal tags.
    """
    db = RadarDB(db_path)
    enqueued = 0
    imported_sample = 0
    backfilled = 0
    cc = country.upper()

    try:
        if os.path.exists(seeds_path):
            with open(seeds_path, "r", encoding="utf-8") as f:
                seed_doc = json.load(f)
            enqueued = db.seed_keywords(seed_doc.get("seeds", []), country=cc)

        done_count = db.conn.execute(
            "SELECT COUNT(*) FROM keyword_tasks WHERE country = ? AND stage IN ('DONE', 'SKIPPED_LOW_SIGNAL')",
            (cc,),
        ).fetchone()[0]

        if done_count == 0 and os.path.exists(sample_json_path):
            with open(sample_json_path, "r", encoding="utf-8") as f:
                snap = json.load(f)
            kw = str(snap.get("seed_term") or "").strip().lower()
            l3_summary = snap.get("l3_landscape_summary") or {}
            l3_apps = snap.get("l3_top5_apps") or []
            if kw and l3_apps:
                existing = db.conn.execute(
                    "SELECT * FROM keyword_tasks WHERE keyword = ? AND country = ?",
                    (kw, cc),
                ).fetchone()
                if not existing:
                    first_genre_id = int(l3_apps[0].get("primary_genre_id") or 6012)
                    first_genre = str(l3_apps[0].get("primary_genre") or "Lifestyle")
                    db.conn.execute(
                        """
                        INSERT INTO keyword_tasks (
                            keyword, country, seed_order, source_seed, category,
                            genre_id, intent_type, cost_profile, depth, stage, updated_at
                        ) VALUES (?, ?, 0, ?, ?, ?, 'tracker_log', 'on_device', 0, 'PENDING', ?)
                        """,
                        (kw, cc, kw, first_genre, first_genre_id, utc_now_iso()),
                    )
                    db.conn.commit()

                for idx, app in enumerate(l3_apps, start=1):
                    app.setdefault("search_rank", idx)

                ranking_src = str(l3_summary.get("ranking_source") or "itunes_search")
                db.upsert_apps_and_rankings(kw, cc, ranking_src, l3_apps)

                l4_rev = snap.get("l4_reviews_sample") or {}
                l5_iap = snap.get("l5_iap_sample") or {}
                if l4_rev.get("app_id"):
                    valid_tiers = [
                        t
                        for t in (l5_iap.get("iap_tiers") or [])
                        if str(t.get("title", "")).strip().lower()
                        not in {"buy", "get", "open", "view"}
                    ]
                    clean_iap = {
                        "has_iap_badge": bool(l5_iap.get("has_iap_badge")),
                        "iap_tiers": valid_tiers,
                    }
                    db.save_app_deep_dive(str(l4_rev["app_id"]), cc, l4_rev, clean_iap)

                db.mark_stage(
                    kw,
                    cc,
                    "DONE",
                    extra_fields={
                        "ranking_source": ranking_src,
                        "result_count": int(
                            l3_summary.get("result_count") or len(l3_apps)
                        ),
                        "median_rating_count": int(
                            l3_summary.get("median_rating_count") or 0
                        ),
                        "clone_stampede_count": int(
                            l3_summary.get("clone_stampede_count") or 0
                        ),
                        "is_vibe_coding_crowded": int(
                            bool(l3_summary.get("is_vibe_coding_crowded"))
                        ),
                        "pain_target_count": int(
                            l3_summary.get("pain_target_count") or 0
                        ),
                    },
                )
                imported_sample = 1

        backfilled = backfill_existing_signals(db, country=cc)
    finally:
        db.close()

    return {
        "enqueued_seeds": enqueued,
        "imported_sample": imported_sample,
        "backfilled_rows": backfilled,
    }


def _parse_json_col(raw: Any, default: Any) -> Any:
    if not raw or not isinstance(raw, str):
        return default
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        return default


def _format_mb(size_bytes: Any) -> Optional[str]:
    if size_bytes is None:
        return None
    try:
        return f"{int(size_bytes) / (1024 * 1024):.1f} MB"
    except (TypeError, ValueError):
        return None


def build_cursor_context_markdown(
    task: Dict[str, Any],
    competitors: List[Dict[str, Any]],
    pain_quotes: List[Dict[str, Any]],
) -> str:
    """Format a ready-to-paste Cursor / Claude Code project brief with full Apple competitor profiles."""
    kw = task["keyword"]
    cat = task["category"]
    score = task.get("opportunity_score") or 0.0
    breakdown = task.get("score_breakdown") or {}
    sig_keys = task.get("signal_types") or _parse_json_col(
        task.get("signal_types_json"), []
    )
    sig_names = [SIGNAL_LABELS.get(k, k) for k in sig_keys]
    sig_summary = " · ".join(sig_names) if sig_names else "常规评估赛道"

    cost_label = (
        "纯本地运算（SwiftData + CloudKit，零云端 API 边际成本）"
        if task.get("cost_profile") == "on_device"
        else "单次轻量多模态 API 调用（仅在关键录入瞬间触发，严控 Token 成本）"
    )

    lines = [
        f"# 出海 iOS 订阅工具立项上下文：{kw.title()}",
        "",
        "## 1. 机会雷达选品快照（四大信号诊断）",
        f"- **命中机会信号**：**{sig_summary}**",
        f"- **目标核心词**：`{kw}`（源种子词：`{task.get('source_seed', kw)}`，层级：`depth={task.get('depth', 0)}`）",
        f"- **App Store 分类**：{cat}（Genre ID: `{task.get('genre_id')}`）",
        f"- **独立开发者胜率分**：**{score} / 100** "
        f"（真实需求 `{breakdown.get('demand_25', 0)}/25` · "
        f"老品痛点 `{breakdown.get('pain_gap_30', 0)}/30` · "
        f"长尾与语系套利 `{breakdown.get('competition_arbitrage_25', 0)}/25` · "
        f"交付安全 `{breakdown.get('execution_safety_20', 0)}/20`）",
        f"- **前 20 名评分数中位数**：`{task.get('median_rating_count', 0)}`"
        + (
            f"（对比母词 `{task.get('source_seed')}` 中位评分数 `{task.get('parent_median_ratings')}`，竞争度比值 `{task.get('niche_gap_ratio')}`）"
            if task.get("parent_median_ratings") is not None
            else ""
        ),
        f"- **新秀黑马数（≤120天起量包）**：`{task.get('rising_star_count', 0)}` 款 | "
        f"**近90天低评跟风新包**：`{task.get('clone_stampede_count', 0)}` 款",
        f"- **推荐技术与成本形态**：{cost_label}",
        "",
        "## 2. 头部真实竞品全维软肋与定价基准",
    ]

    if competitors:
        lines.append(
            "| 排名 | 竞品名称与副标题 | 角色与矩阵 | 总评分 / 当前版评分 | 系统与体积 | 距上次更新 | 缺失高付费语系 | 已提取内购档位 |"
        )
        lines.append("| :- | :- | :- | :- | :- | :- | :- | :- |")
        for comp in competitors[:6]:
            missing = ", ".join(comp.get("missing_tier1_locales") or []) or "齐全"
            tiers = comp.get("iap_tiers") or []
            tier_str = (
                " / ".join(f"{t['title']} {t['price']}" for t in tiers[:3])
                if tiers
                else ("含内购（待抓明细）" if comp.get("has_iap_badge") else "未提取/纯免")
            )
            stale_days = comp.get("days_since_update")
            stale_str = f"{stale_days} 天前" if stale_days is not None else "未知"
            rating_val = comp.get("rating") if comp.get("rating") is not None else "-"
            curr_r = comp.get("current_version_rating")
            r_cell = f"{rating_val}★ ({comp.get('rating_count', 0)})"
            if curr_r is not None and curr_r != rating_val:
                r_cell += f" / 现版{curr_r}★"

            role_tag = (
                "🚀 新秀黑马"
                if comp.get("is_rising_star")
                else (
                    "🔥 低分/断更靶子"
                    if (
                        (comp.get("rating") is not None and float(comp["rating"]) < 4.0)
                        or (stale_days is not None and int(stale_days) >= 270)
                    )
                    else "常规竞品"
                )
            )
            if int(comp.get("artist_app_count_in_db") or 1) >= 2:
                role_tag += f" · 同厂{comp['artist_app_count_in_db']}包"

            sub = f" — *{comp['subtitle']}*" if comp.get("subtitle") else ""
            spec_parts = []
            if comp.get("minimum_os_version"):
                spec_parts.append(f"iOS {comp['minimum_os_version']}+")
            sz_mb = _format_mb(comp.get("file_size_bytes"))
            if sz_mb:
                spec_parts.append(sz_mb)
            if comp.get("ipad_screenshot_count", 0) > 0:
                spec_parts.append("含iPad")
            spec_str = " · ".join(spec_parts) or "-"

            lines.append(
                f"| #{comp['rank']} | {comp['name']} (`id{comp['app_id']}`){sub} | {role_tag} | "
                f"{r_cell} | {spec_str} | {stale_str} | {missing} | {tier_str} |"
            )

        # Include concise core feature positioning from Apple's official descriptions
        desc_snippets = [
            c for c in competitors[:3] if c.get("description")
        ]
        if desc_snippets:
            lines.extend(["", "### 头部竞品官方功能定位摘录（Apple 商店原文）"])
            for c in desc_snippets:
                clean_desc = " ".join(str(c["description"]).split())[:220]
                web_note = f" | 官网: {c['seller_url']}" if c.get("seller_url") else ""
                lines.append(
                    f"- **#{c['rank']} {c['name']}**（v{c.get('version') or '?'}{web_note}）：{clean_desc}..."
                )
    else:
        lines.append("- 当前关键词尚未执行竞品抓取，请先在机会雷达中完成扫描。")

    lines.extend(["", "## 3. 真实用户 1–2 星差评痛点证据（MVP 必须针对性解决）"])
    if pain_quotes:
        for idx, q in enumerate(pain_quotes[:6], start=1):
            body_clean = str(q.get("body") or "").replace("\n", " ").strip()
            lines.append(
                f"{idx}. **[{q.get('app_name', '竞品')} · {q.get('rating')}★ · {q.get('days_ago', '?')}天前]** "
                f"*{q.get('title', '')}* — \"{body_clean}\""
            )
    else:
        lines.append("- 暂无已入库的 1–2 星文字差评样本。")

    lines.extend(
        [
            "",
            "## 4. 交付给 Coding Agent 的产品与架构约束",
            "- **差异化切入指令（The Wedge）**：直接针对上方命中的机会信号、竞品功能定位盲区与 1–2 星差评断层，设计 15 秒内跑通核心爽点的极简工作流。",
            "- **混合变现结构**：采用 StoreKit 2 / RevenueCat 混合付费墙（月订冲刺卡 + 主推年订含免费试用 + Lifetime 终身买断锚点），底部严格展示恢复购买、EULA 与隐私政策以符合 Apple Guideline 3.1.2。",
            "- **原生“苹果味”护城河（防 Guideline 4.2 / 4.3 拒审）**：免注册登录（SwiftData 本地优先 + iCloud 同步），提供至少 1 个高实用度桌面/锁屏 Widget、CoreSpotlight 系统搜索与克制的 Haptics 震动反馈。",
            "- **首发多语系套利**：基于上方竞品缺失的一线语系，通过 `Localizable.xcstrings` 与 `asc` CLI 同步准备美英及缺失语系（DE / JA / FR / ES）的本地化元数据。",
            "",
            "请先基于以上真实市场上下文，输出：",
            "1. 严格克制的 3–4 个核心页面信息架构与「本期不做（Non-goals）」清单；",
            "2. SwiftData 核心数据模型代码；",
            "3. 针对上述差评痛点改写的 3 屏 Onboarding 与混合付费墙英文文案。",
        ]
    )
    return "\n".join(lines) + "\n"


def query_opportunities(
    db: RadarDB,
    country: str = "US",
    category: str = "ALL",
    signal_type: str = "ALL",
    min_score: float = 0.0,
    crowding: str = "all",
    stage_mode: str = "SCANNED",
    cost_profile: str = "ALL",
    search_q: str = "",
    sort_by: str = "score_desc",
) -> List[Dict[str, Any]]:
    cc = country.upper()
    where = ["t.country = ?"]
    params: List[Any] = [cc]

    if stage_mode == "SCANNED":
        where.append("t.stage = 'DONE'")
    elif stage_mode == "DONE":
        where.append("t.stage = 'DONE'")
    elif stage_mode == "SKIPPED":
        where.append("t.stage = 'SKIPPED_LOW_SIGNAL'")
    elif stage_mode == "PENDING":
        where.append("t.stage NOT IN ('DONE', 'SKIPPED_LOW_SIGNAL')")

    if category and category.upper() != "ALL":
        where.append("LOWER(t.category) = LOWER(?)")
        params.append(category)

    if signal_type and signal_type.upper() != "ALL":
        where.append("COALESCE(t.signal_types_json, '[]') LIKE ?")
        params.append(f'%"{signal_type}"%')

    if min_score > 0 and stage_mode != "PENDING":
        where.append("COALESCE(t.opportunity_score, 0) >= ?")
        params.append(float(min_score))

    if crowding == "safe_only":
        where.append("COALESCE(t.clone_stampede_count, 0) < 3")
    elif crowding == "warning":
        where.append("COALESCE(t.clone_stampede_count, 0) BETWEEN 3 AND 4")
    elif crowding == "crowded":
        where.append("COALESCE(t.clone_stampede_count, 0) >= 5")

    if cost_profile and cost_profile.upper() != "ALL":
        where.append("t.cost_profile = ?")
        params.append(cost_profile)

    if search_q.strip():
        q_like = f"%{search_q.strip().lower()}%"
        where.append(
            """(
                LOWER(t.keyword) LIKE ?
                OR LOWER(t.category) LIKE ?
                OR EXISTS (
                    SELECT 1 FROM keyword_app_rankings r
                    JOIN apps a ON a.app_id = r.app_id AND a.country = r.country
                    WHERE r.keyword = t.keyword AND r.country = t.country
                      AND (
                          LOWER(COALESCE(a.name, '')) LIKE ?
                          OR LOWER(COALESCE(a.subtitle, '')) LIKE ?
                          OR LOWER(COALESCE(a.seller_name, '')) LIKE ?
                      )
                )
                OR EXISTS (
                    SELECT 1 FROM keyword_app_rankings r
                    JOIN pain_reviews p ON p.app_id = r.app_id AND p.country = r.country
                    WHERE r.keyword = t.keyword AND r.country = t.country
                      AND (LOWER(p.title) LIKE ? OR LOWER(p.body) LIKE ?)
                )
            )"""
        )
        params.extend([q_like, q_like, q_like, q_like, q_like, q_like, q_like])

    order_map = {
        "score_desc": "t.opportunity_score DESC, t.pain_target_count DESC, t.seed_order ASC, t.depth ASC",
        "rising_desc": "t.rising_star_count DESC, t.max_monthly_reviews DESC, t.opportunity_score DESC",
        "pain_desc": "t.pain_target_count DESC, t.opportunity_score DESC",
        "demand_desc": "t.max_monthly_reviews DESC, t.median_rating_count DESC",
        "clones_asc": "t.clone_stampede_count ASC, t.opportunity_score DESC",
        "median_ratings_asc": "t.median_rating_count ASC, t.opportunity_score DESC",
        "seed_order": "t.seed_order ASC, t.depth ASC, COALESCE(t.hint_rank, 0) ASC, t.keyword ASC",
    }
    order_clause = order_map.get(sort_by, order_map["score_desc"])
    if stage_mode == "PENDING":
        order_clause = order_map["seed_order"]

    sql = f"""
        SELECT t.*
        FROM keyword_tasks t
        WHERE {' AND '.join(where)}
        ORDER BY {order_clause}
        LIMIT 250
    """
    rows = db.conn.execute(sql, params).fetchall()
    results: List[Dict[str, Any]] = []

    for r in rows:
        item = dict(r)
        kw = item["keyword"]
        item["score_breakdown"] = _parse_json_col(
            item.get("score_breakdown_json"), {}
        )
        item["signal_types"] = _parse_json_col(item.get("signal_types_json"), [])

        ranked_apps = db.get_ranked_apps_for_keyword(kw, cc)[:6]
        deltas = db.get_app_velocity_deltas(
            [a["app_id"] for a in ranked_apps], cc
        )
        comp_cards = []
        top_quote: Optional[Dict[str, Any]] = None
        all_card_quotes: List[Dict[str, Any]] = []
        missing_union: List[str] = []

        for a in ranked_apps:
            missing_locs = _parse_json_col(a.get("missing_tier1_locales_json"), [])
            for loc in missing_locs:
                if loc not in missing_union:
                    missing_union.append(loc)
            iap_tiers = _parse_json_col(a.get("iap_tiers_json"), [])
            ss_list = _parse_json_col(a.get("screenshot_urls_json"), [])
            ipad_ss_list = _parse_json_col(a.get("ipad_screenshot_urls_json"), [])
            rising_flag = is_app_rising_star(a, deltas.get(a["app_id"]))
            comp_entry = {
                "rank": a["search_rank"],
                "app_id": a["app_id"],
                "name": a["name"],
                "subtitle": a.get("subtitle"),
                "seller_name": a["seller_name"],
                "seller_url": a.get("seller_url"),
                "icon_url_100": a.get("icon_url_100") or a.get("icon_url_60"),
                "rating": a["rating"],
                "rating_count": a["rating_count"],
                "current_version_rating": a.get("current_version_rating"),
                "age_days": a["age_days"],
                "days_since_update": a["days_since_update"],
                "version": a.get("version"),
                "minimum_os_version": a.get("minimum_os_version"),
                "file_size_bytes": a.get("file_size_bytes"),
                "description": a.get("description"),
                "screenshot_count": len(ss_list),
                "ipad_screenshot_count": len(ipad_ss_list),
                "is_rising_star": rising_flag,
                "best_chart_rank": a.get("best_chart_rank"),
                "missing_tier1_locales": missing_locs,
                "has_iap_badge": bool(a.get("has_iap_badge")),
                "iap_tiers": iap_tiers,
                "est_monthly_written_reviews": a.get("est_monthly_written_reviews"),
                "store_url": a.get("store_url"),
            }
            comp_cards.append(comp_entry)

            q_rows = db.conn.execute(
                """
                SELECT rating, title, body, version, days_ago
                FROM pain_reviews
                WHERE app_id = ? AND country = ?
                ORDER BY COALESCE(days_ago, 9999) ASC
                LIMIT 2
                """,
                (a["app_id"], cc),
            ).fetchall()
            for qr in q_rows:
                qd = dict(qr)
                qd["app_name"] = a["name"]
                qd["app_id"] = a["app_id"]
                all_card_quotes.append(qd)
                if top_quote is None:
                    top_quote = qd

        item["top_competitors"] = comp_cards[:5]
        item["featured_pain_quote"] = top_quote
        item["missing_locales_hint"] = missing_union[:5]
        item["cursor_brief_preview"] = build_cursor_context_markdown(
            item, comp_cards[:5], all_card_quotes
        )
        results.append(item)

    return results


def query_single_opportunity_detail(
    db: RadarDB, keyword: str, country: str = "US"
) -> Optional[Dict[str, Any]]:
    cc = country.upper()
    kw_clean = keyword.strip().lower()
    row = db.conn.execute(
        "SELECT * FROM keyword_tasks WHERE keyword = ? AND country = ?",
        (kw_clean, cc),
    ).fetchone()
    if not row:
        return None

    task = dict(row)
    task["score_breakdown"] = _parse_json_col(task.get("score_breakdown_json"), {})
    task["signal_types"] = _parse_json_col(task.get("signal_types_json"), [])
    task["search_hints"] = [
        dict(hr)
        for hr in db.conn.execute(
            """
            SELECT rank, hint_term, priority, is_enqueued
            FROM keyword_hints
            WHERE keyword = ? AND country = ?
            ORDER BY rank ASC
            """,
            (kw_clean, cc),
        ).fetchall()
    ]

    ranked_apps = db.get_ranked_apps_for_keyword(task["keyword"], cc)
    deltas = db.get_app_velocity_deltas(
        [a["app_id"] for a in ranked_apps[:20]], cc
    )

    artist_portfolios: Dict[int, List[Dict[str, Any]]] = {}
    artist_ids = sorted(
        {int(a["artist_id"]) for a in ranked_apps if a.get("artist_id") is not None}
    )
    if artist_ids:
        placeholders = ",".join("?" for _ in artist_ids)
        for ar in db.conn.execute(
            f"""
            SELECT app_id, artist_id, name, subtitle, icon_url_100, rating, rating_count,
                   primary_genre, store_url, download_price
            FROM apps
            WHERE country = ? AND artist_id IN ({placeholders})
            ORDER BY rating_count DESC
            """,
            [cc, *artist_ids],
        ).fetchall():
            aid_int = int(ar["artist_id"])
            artist_portfolios.setdefault(aid_int, []).append(dict(ar))

    competitors: List[Dict[str, Any]] = []
    all_quotes: List[Dict[str, Any]] = []

    for a in ranked_apps:
        aid = a["app_id"]
        quotes = [
            dict(qr, app_name=a["name"], app_id=aid)
            for qr in db.conn.execute(
                """
                SELECT rating, title, body, version, review_updated, days_ago
                FROM pain_reviews
                WHERE app_id = ? AND country = ?
                ORDER BY COALESCE(days_ago, 9999) ASC
                LIMIT 10
                """,
                (aid, cc),
            ).fetchall()
        ]
        all_quotes.extend(quotes)

        full_revs = [
            dict(rr)
            for rr in db.conn.execute(
                """
                SELECT review_id, author_name, rating, title, body, version,
                       vote_sum, vote_count, review_updated, days_ago
                FROM app_reviews
                WHERE app_id = ? AND country = ?
                ORDER BY vote_sum DESC, COALESCE(days_ago, 9999) ASC
                LIMIT 12
                """,
                (aid, cc),
            ).fetchall()
        ]

        art_id = int(a["artist_id"]) if a.get("artist_id") is not None else None
        sib_apps = [
            s
            for s in artist_portfolios.get(art_id, [])
            if str(s["app_id"]) != str(aid)
        ] if art_id else []
        d_info = deltas.get(aid)
        ss_urls = _parse_json_col(a.get("screenshot_urls_json"), [])
        ipad_ss_urls = _parse_json_col(a.get("ipad_screenshot_urls_json"), [])

        competitors.append(
            {
                "rank": a["search_rank"],
                "app_id": aid,
                "bundle_id": a.get("bundle_id"),
                "name": a.get("name"),
                "censored_name": a.get("censored_name"),
                "subtitle": a.get("subtitle"),
                "promotional_text": a.get("promotional_text"),
                "seller_name": a.get("seller_name"),
                "artist_name": a.get("artist_name"),
                "artist_id": art_id,
                "artist_view_url": a.get("artist_view_url"),
                "seller_url": a.get("seller_url"),
                "support_url": a.get("support_url"),
                "privacy_policy_url": a.get("privacy_policy_url"),
                "artist_app_count_in_db": len(artist_portfolios.get(art_id, []))
                if art_id
                else 1,
                "developer_portfolio": sib_apps[:12],
                "icon_url_100": a.get("icon_url_100") or a.get("icon_url_60"),
                "icon_url_512": a.get("icon_url_512"),
                "primary_genre": a.get("primary_genre"),
                "genres": _parse_json_col(a.get("genres_json"), []),
                "download_price": a.get("download_price"),
                "formatted_price": a.get("formatted_price"),
                "currency": a.get("currency"),
                "rating": a.get("rating"),
                "rating_count": a.get("rating_count", 0),
                "current_version_rating": a.get("current_version_rating"),
                "current_version_rating_count": a.get(
                    "current_version_rating_count"
                ),
                "rating_histogram": _parse_json_col(
                    a.get("rating_histogram_json"), None
                ),
                "release_date": a.get("release_date"),
                "age_days": a.get("age_days"),
                "last_updated": a.get("last_updated"),
                "days_since_update": a.get("days_since_update"),
                "version": a.get("version"),
                "minimum_os_version": a.get("minimum_os_version"),
                "file_size_bytes": a.get("file_size_bytes"),
                "file_size_mb": _format_mb(a.get("file_size_bytes")),
                "content_advisory_rating": a.get("content_advisory_rating"),
                "advisories": _parse_json_col(a.get("advisories_json"), []),
                "features": _parse_json_col(a.get("features_json"), []),
                "supported_devices_count": len(
                    _parse_json_col(a.get("supported_devices_json"), [])
                ),
                "is_game_center_enabled": bool(a.get("is_game_center_enabled")),
                "is_vpp_licensed": bool(a.get("is_vpp_licensed")),
                "is_rising_star": is_app_rising_star(a, d_info),
                "best_chart_rank": a.get("best_chart_rank"),
                "best_chart_type": a.get("best_chart_type"),
                "chart_summary": a.get("chart_summary"),
                "velocity_delta": d_info,
                "screenshot_urls": ss_urls,
                "ipad_screenshot_urls": ipad_ss_urls,
                "ipad_screenshot_count": len(ipad_ss_urls),
                "video_previews": _parse_json_col(
                    a.get("video_previews_json"), []
                ),
                "description": a.get("description"),
                "release_notes": a.get("release_notes"),
                "version_history": _parse_json_col(
                    a.get("version_history_json"), []
                ),
                "privacy_types": _parse_json_col(a.get("privacy_types_json"), []),
                "similar_apps": _parse_json_col(a.get("similar_apps_json"), []),
                "more_by_developer": _parse_json_col(
                    a.get("more_by_developer_json"), []
                ),
                "featured_reviews": _parse_json_col(
                    a.get("featured_reviews_json"), []
                ),
                "capabilities": _parse_json_col(a.get("capabilities_json"), {}),
                "languages": _parse_json_col(a.get("languages_json"), []),
                "missing_tier1_locales": _parse_json_col(
                    a.get("missing_tier1_locales_json"), []
                ),
                "has_iap_badge": bool(a.get("has_iap_badge")),
                "iap_tiers": _parse_json_col(a.get("iap_tiers_json"), []),
                "est_monthly_written_reviews": a.get("est_monthly_written_reviews"),
                "written_reviews_last_30d": a.get("written_reviews_last_30d"),
                "store_url": a.get("store_url"),
                "has_raw_lookup": bool(a.get("raw_lookup_json")),
                "has_raw_chart": bool(a.get("raw_chart_entry_json")),
                "has_raw_web": bool(a.get("raw_web_json")),
                "pain_quotes": quotes,
                "all_reviews": full_revs,
            }
        )

    task["competitors"] = competitors
    task["all_pain_quotes"] = all_quotes
    task["cursor_context_markdown"] = build_cursor_context_markdown(
        task, competitors, all_quotes
    )
    return task


def make_handler(
    db_path: str, ui_html_path: str, coordinator: BackgroundScanCoordinator
):
    repo_root = os.path.dirname(os.path.dirname(os.path.abspath(ui_html_path)))
    public_dir = os.path.join(repo_root, "public")

    class RadarHTTPRequestHandler(BaseHTTPRequestHandler):
        def log_message(self, fmt: str, *args: Any) -> None:
            return

        def _send_json(self, payload: Any, status: int = HTTPStatus.OK) -> None:
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def _send_bytes(
            self, raw_bytes: bytes, content_type: str, cache: str = "no-store"
        ) -> None:
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(raw_bytes)))
            self.send_header("Cache-Control", cache)
            self.end_headers()
            self.wfile.write(raw_bytes)

        def do_GET(self) -> None:  # noqa: N802
            import mimetypes
            import re

            parsed = urllib.parse.urlparse(self.path)
            path = parsed.path
            qs = urllib.parse.parse_qs(parsed.query)

            # Serve compiled Glisse Liquid Glass SPA (`./public`) when built, fallback to `radar/ui.html`
            public_index = os.path.join(public_dir, "index.html")
            if path in ("/", "/index.html"):
                target_html = public_index if os.path.isfile(public_index) else ui_html_path
                with open(target_html, "rb") as f:
                    self._send_bytes(f.read(), "text/html; charset=utf-8")
                return

            if not path.startswith("/api/") and os.path.isdir(public_dir):
                rel = path.lstrip("/")
                cand = os.path.realpath(os.path.join(public_dir, rel))
                if cand.startswith(os.path.realpath(public_dir) + os.sep) and os.path.isfile(cand):
                    mime, _ = mimetypes.guess_type(cand)
                    with open(cand, "rb") as f:
                        self._send_bytes(
                            f.read(),
                            mime or "application/octet-stream",
                            cache="public, max-age=3600",
                        )
                    return

            db = RadarDB(db_path)
            try:
                country = qs.get("country", ["US"])[0].upper()

                raw_match = re.match(
                    r"^/api/raw/(app|keyword)/([^/]+)/([a-z0-9_]+)$", path, re.I
                )
                if raw_match:
                    grp, ent_id, kind = (
                        raw_match.group(1).lower(),
                        urllib.parse.unquote(raw_match.group(2)),
                        raw_match.group(3).lower(),
                    )
                    raw_str: Optional[str] = None
                    if grp == "app":
                        col_map = {
                            "lookup": "raw_lookup_json",
                            "chart": "raw_chart_entry_json",
                            "web": "raw_web_json",
                        }
                        col = col_map.get(kind)
                        if col:
                            r = db.conn.execute(
                                f"SELECT {col} AS v FROM apps WHERE app_id = ? AND country = ?",
                                (ent_id, country),
                            ).fetchone()
                            raw_str = r["v"] if r else None
                    elif grp == "keyword":
                        col_map = {
                            "hints": "raw_hints_json",
                            "search": "raw_search_json",
                        }
                        col = col_map.get(kind)
                        if col:
                            r = db.conn.execute(
                                f"SELECT {col} AS v FROM keyword_tasks WHERE keyword = ? AND country = ?",
                                (ent_id.lower(), country),
                            ).fetchone()
                            raw_str = r["v"] if r else None
                    if not raw_str:
                        self._send_json(
                            {"error": f"Raw payload not found: {grp}/{ent_id}/{kind}"},
                            status=HTTPStatus.NOT_FOUND,
                        )
                        return
                    self._send_bytes(
                        raw_str.encode("utf-8"),
                        "application/json; charset=utf-8",
                    )
                    return

                if path == "/api/stats":
                    untagged = db.conn.execute(
                        "SELECT COUNT(*) FROM keyword_tasks WHERE country = ? AND stage = 'DONE' AND (signal_types_json IS NULL OR signal_types_json = '[]') AND pain_target_count > 0",
                        (country,),
                    ).fetchone()[0]
                    if untagged:
                        backfill_existing_signals(db, country=country)

                    summary = db.get_status_summary(country=country)
                    summary["apps_with_chart_raw"] = db.conn.execute(
                        "SELECT COUNT(*) FROM apps WHERE country = ? AND raw_chart_entry_json IS NOT NULL",
                        (country,),
                    ).fetchone()[0]
                    summary["multi_app_developers"] = db.conn.execute(
                        "SELECT COUNT(*) FROM (SELECT artist_id FROM apps WHERE country = ? AND artist_id IS NOT NULL GROUP BY artist_id HAVING COUNT(*) >= 2)",
                        (country,),
                    ).fetchone()[0]
                    summary["db_size_mb"] = round(
                        os.path.getsize(db_path) / (1024 * 1024), 1
                    ) if os.path.exists(db_path) else 0.0
                    cat_rows = db.conn.execute(
                        """
                        SELECT category,
                               COUNT(*) AS total_cnt,
                               SUM(CASE WHEN stage IN ('DONE', 'SKIPPED_LOW_SIGNAL') THEN 1 ELSE 0 END) AS scanned_cnt
                        FROM keyword_tasks
                        WHERE country = ?
                        GROUP BY category
                        ORDER BY category ASC
                        """,
                        (country,),
                    ).fetchall()
                    summary["categories"] = [dict(r) for r in cat_rows]
                    summary["scanner"] = {
                        "is_running": coordinator.is_running,
                        "active_mode": coordinator.active_mode,
                        "last_result": coordinator.last_result,
                        "last_error": coordinator.last_error,
                    }
                    summary["db_file"] = os.path.basename(db_path)
                    self._send_json(summary)
                    return

                if path == "/api/opportunities":
                    items = query_opportunities(
                        db=db,
                        country=country,
                        category=qs.get("category", ["ALL"])[0],
                        signal_type=qs.get("signal_type", ["ALL"])[0],
                        min_score=float(qs.get("min_score", ["0"])[0] or 0),
                        crowding=qs.get("crowding", ["all"])[0],
                        stage_mode=qs.get("stage", ["SCANNED"])[0],
                        cost_profile=qs.get("cost_profile", ["ALL"])[0],
                        search_q=qs.get("q", [""])[0],
                        sort_by=qs.get("sort", ["score_desc"])[0],
                    )
                    self._send_json({"count": len(items), "items": items})
                    return

                if path == "/api/opportunity":
                    kw = qs.get("keyword", [""])[0]
                    detail = query_single_opportunity_detail(
                        db=db, keyword=kw, country=country
                    )
                    if not detail:
                        self._send_json(
                            {"error": f"Keyword not found: {kw}"},
                            status=HTTPStatus.NOT_FOUND,
                        )
                        return
                    self._send_json(detail)
                    return

                self._send_json(
                    {"error": f"Unknown route: {path}"},
                    status=HTTPStatus.NOT_FOUND,
                )
            finally:
                db.close()

        def do_POST(self) -> None:  # noqa: N802
            parsed = urllib.parse.urlparse(self.path)
            if parsed.path == "/api/scan/trigger":
                length = int(self.headers.get("Content-Length", "0") or 0)
                raw = self.rfile.read(length) if length > 0 else b"{}"
                try:
                    body = json.loads(raw.decode("utf-8") or "{}")
                except json.JSONDecodeError:
                    body = {}
                mode = str(body.get("mode") or "keywords")
                kw = body.get("keyword")
                started = coordinator.trigger(
                    mode=mode,
                    max_tasks=int(body.get("max_tasks", 4)),
                    category=body.get("category"),
                    expand_top_hints=int(body.get("expand_top_hints", 2)),
                    skip_web_iap=bool(body.get("skip_web_iap", False)),
                    keyword=str(kw) if kw else None,
                )
                if mode == "enrich_keyword":
                    msg = f"已启动「{kw}」全量苹果商店页 + 全星评论 + 开发者矩阵深挖"
                elif mode == "charts":
                    msg = "已启动五大分类榜新秀巡检"
                else:
                    msg = "后台扫描已启动（优先扫母词及其长尾子词）"
                self._send_json(
                    {
                        "started": started,
                        "is_running": coordinator.is_running,
                        "message": msg if started else "已有扫描任务正在运行中",
                    }
                )
                return

            self._send_json(
                {"error": f"Unknown POST route: {parsed.path}"},
                status=HTTPStatus.NOT_FOUND,
            )

    return RadarHTTPRequestHandler


def create_server(
    host: str,
    port: int,
    db_path: str,
    ui_html_path: str,
    country: str = "US",
) -> ThreadingHTTPServer:
    coordinator = BackgroundScanCoordinator(db_path=db_path, country=country)
    handler_cls = make_handler(db_path, ui_html_path, coordinator)
    return ThreadingHTTPServer((host, port), handler_cls)
