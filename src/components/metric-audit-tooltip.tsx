import * as React from "react";
import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip";
import {
  AlertTriangle,
  BookOpen,
  Calculator,
  Clock,
  Database,
  ExternalLink,
  Flag,
  ShieldCheck,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { formatCompactCount, formatCompactUsd } from "@/lib/revenue-estimator.js";
import type { ProvenanceTier } from "./data-provenance-badge";

export type AuditConfidence = "high" | "medium" | "low";

export interface AuditInputRow {
  label: string;
  value: string;
  tier?: ProvenanceTier;
}

export interface AuditVerifyLink {
  label: string;
  href: string;
  external?: boolean;
}

export interface MetricAuditSpec {
  title: string;
  tier: ProvenanceTier;
  confidence: AuditConfidence;
  confidenceReason?: string;
  source: string;
  capturedAt?: string | null;
  formula?: string;
  inputs?: AuditInputRow[];
  caveat?: string;
  verifyLinks?: AuditVerifyLink[];
  howItWorksHash?: string;
}

const GITHUB_REPO_URL = "https://github.com/doublewater777/ship-fast";

export function buildMetaAdLibraryUrl(query: string, country = "US") {
  const q = String(query || "").trim();
  const cc = String(country || "US").toUpperCase();
  return `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=${encodeURIComponent(cc)}&q=${encodeURIComponent(q)}&search_type=keyword_unordered&media_type=all`;
}

function buildChallengeIssueUrl(audit: MetricAuditSpec) {
  const title = `[数据/链路质疑] ${audit.title}`;
  const inputLines = (audit.inputs || [])
    .map((r) => `- ${r.label}: ${r.value}`)
    .join("\n");
  const body = [
    "### 被质疑的指标 / 结论",
    `- **标题**: ${audit.title}`,
    `- **数据血统**: ${audit.tier} | **确信度**: ${audit.confidence}`,
    `- **数据来源**: ${audit.source}`,
    audit.capturedAt ? `- **采集时间**: ${audit.capturedAt}` : "",
    audit.formula ? `- **当前公式**: \`${audit.formula}\`` : "",
    inputLines ? `\n### 本次页面实时入参\n${inputLines}` : "",
    "\n### 我发现的问题（请勾选或补充）",
    "- [ ] 采集链路/原始数据与 Apple 官方商店不一致",
    "- [ ] 评分权重或筛选阈值不合理",
    "- [ ] MRR / 下载量估算与已知真实数据偏差过大",
    "- [ ] 起量归因或排雷结论有误判",
    "\n### 补充说明 / 反证链接",
    "<!-- 请贴上你的判断依据或参考链接 -->",
  ]
    .filter(Boolean)
    .join("\n");
  return `${GITHUB_REPO_URL}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
}

function formatCapturedDate(raw?: string | null) {
  if (!raw) return "";
  const s = String(raw).trim();
  if (s.length >= 10 && /^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  return s;
}

const TIER_STYLES: Record<
  ProvenanceTier,
  { badge: string; dot: string; label: string }
> = {
  official: {
    badge:
      "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    dot: "bg-emerald-500",
    label: "苹果官方实测",
  },
  ai: {
    badge:
      "border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300",
    dot: "bg-violet-500",
    label: "规则 / AI 推演",
  },
  estimated: {
    badge:
      "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300",
    dot: "bg-amber-500",
    label: "财务模型估算",
  },
};

const CONF_STYLES: Record<
  AuditConfidence,
  { badge: string; label: string }
> = {
  high: {
    badge:
      "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    label: "高确信度",
  },
  medium: {
    badge:
      "border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300",
    label: "中确信度",
  },
  low: {
    badge:
      "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300",
    label: "低确信度 · 仅参考",
  },
};

/**
 * Interactive Hoverable Audit Tooltip.
 * Users can move their mouse INTO the popup to inspect the exact formula, live inputs,
 * confidence reasoning, blind spots, and click verification links (Apple API / raw JSON / How It Works).
 */
export function MetricAuditTooltip({
  audit,
  children,
  side = "top",
  align = "center",
  className,
}: {
  audit: MetricAuditSpec;
  children: React.ReactNode;
  side?: "top" | "bottom" | "left" | "right";
  align?: "start" | "center" | "end";
  className?: string;
}) {
  const tierMeta = TIER_STYLES[audit.tier];
  const confMeta = CONF_STYLES[audit.confidence];

  return (
    <BaseTooltip.Root>
      <BaseTooltip.Trigger
        render={
          <span
            className={cn(
              "inline-flex items-center cursor-help decoration-dotted underline-offset-4 hover:opacity-95",
              className
            )}
          />
        }
      >
        {children}
      </BaseTooltip.Trigger>
      <BaseTooltip.Portal>
        <BaseTooltip.Positioner
          side={side}
          align={align}
          sideOffset={8}
          collisionPadding={12}
          className="z-[80]"
        >
          <BaseTooltip.Popup
            onClick={(e) => e.stopPropagation()}
            className="w-[340px] max-w-[92vw] rounded-xl border border-border bg-card/98 p-3.5 text-left text-xs text-card-foreground shadow-2xl backdrop-blur-md outline-none"
          >
            {/* Header: Title + Tier + Confidence */}
            <div className="space-y-1.5 border-b border-border/70 pb-2">
              <div className="flex items-start justify-between gap-2">
                <div className="font-semibold text-[12.5px] leading-snug text-foreground">
                  {audit.title}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium",
                    tierMeta.badge
                  )}
                >
                  <span className={cn("size-1.5 rounded-full shrink-0", tierMeta.dot)} />
                  {tierMeta.label}
                </span>
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium",
                    confMeta.badge
                  )}
                >
                  <ShieldCheck className="size-2.5 shrink-0" />
                  {confMeta.label}
                </span>
                {formatCapturedDate(audit.capturedAt) ? (
                  <span className="inline-flex items-center gap-1 rounded border border-border bg-muted/50 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                    <Clock className="size-2.5 shrink-0" />
                    {formatCapturedDate(audit.capturedAt)}
                  </span>
                ) : null}
              </div>
              {audit.confidenceReason ? (
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  {audit.confidenceReason}
                </p>
              ) : null}
            </div>

            {/* Source Lineage */}
            <div className="mt-2 space-y-2">
              <div className="flex items-start gap-1.5 text-[11px]">
                <Database className="size-3.5 mt-0.5 shrink-0 text-emerald-500" />
                <div>
                  <span className="font-medium text-foreground">数据来源：</span>
                  <span className="text-muted-foreground">{audit.source}</span>
                </div>
              </div>

              {/* Formula */}
              {audit.formula ? (
                <div className="rounded-md border border-border/70 bg-muted/40 px-2.5 py-1.5">
                  <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    <Calculator className="size-3 shrink-0 text-violet-500" />
                    <span>计算公式 / 判定机制</span>
                  </div>
                  <div className="mt-1 font-mono text-[10.5px] leading-relaxed text-foreground break-words">
                    {audit.formula}
                  </div>
                </div>
              ) : null}

              {/* Live Substituted Inputs */}
              {audit.inputs && audit.inputs.length > 0 ? (
                <div className="space-y-1">
                  <div className="text-[10px] font-semibold text-muted-foreground">
                    本次实时入参（可逐项核对）：
                  </div>
                  <div className="grid grid-cols-1 gap-1 rounded-md border border-border/60 bg-background/70 p-2">
                    {audit.inputs.map((row, idx) => (
                      <div
                        key={`${row.label}-${idx}`}
                        className="flex items-center justify-between gap-2 text-[11px]"
                      >
                        <span className="text-muted-foreground truncate">
                          {row.label}
                        </span>
                        <span className="font-mono font-medium text-foreground shrink-0">
                          {row.value}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* Known Caveat / How to Challenge */}
              {audit.caveat ? (
                <div className="flex items-start gap-1.5 rounded-md border border-amber-500/25 bg-amber-500/[0.06] px-2 py-1.5 text-[10.5px] leading-relaxed text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="size-3.5 mt-0.5 shrink-0" />
                  <span>
                    <strong>可质疑/盲区：</strong>
                    {audit.caveat}
                  </span>
                </div>
              ) : null}

              {/* Clickable Verification Links */}
              <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-border/60">
                {(audit.verifyLinks || []).map((lnk, idx) => (
                  <a
                    key={`${lnk.href}-${idx}`}
                    href={lnk.href}
                    target={lnk.external !== false ? "_blank" : undefined}
                    rel={lnk.external !== false ? "noreferrer" : undefined}
                    onClick={(e) => e.stopPropagation()}
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-0.5 text-[10.5px] font-medium text-foreground hover:bg-accent transition-colors"
                  >
                    <span>{lnk.label}</span>
                    {lnk.external !== false ? (
                      <ExternalLink className="size-2.5 opacity-70" />
                    ) : null}
                  </a>
                ))}
                <a
                  href={`/how-it-works${audit.howItWorksHash ? `#${audit.howItWorksHash}` : ""}`}
                  onClick={(e) => e.stopPropagation()}
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10.5px] font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 transition-colors"
                >
                  <BookOpen className="size-2.5" />
                  <span>完整链路 & 公式</span>
                </a>
                <a
                  href={buildChallengeIssueUrl(audit)}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[10.5px] font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 transition-colors"
                  title="觉得这条结论或公式链路不对？一键带入本次实参开 GitHub Issue 挑错"
                >
                  <Flag className="size-2.5" />
                  <span>质疑/纠错</span>
                </a>
              </div>
            </div>
          </BaseTooltip.Popup>
        </BaseTooltip.Positioner>
      </BaseTooltip.Portal>
    </BaseTooltip.Root>
  );
}

/* ============================================================================
 * Domain-Specific Live Audit Spec Builders (Real Substituted Numbers!)
 * ========================================================================== */

export function buildWinScoreAudit(item: any): MetricAuditSpec {
  const bd = item?.score_breakdown || {};
  const d = Number(bd.demand_25 || 0);
  const p = Number(bd.pain_gap_30 || 0);
  const c = Number(bd.competition_arbitrage_25 || 0);
  const e = Number(bd.execution_safety_20 || 0);
  const total = Number(item?.opportunity_score || 0).toFixed(1);
  const kw = String(item?.keyword || "");

  return {
    title: `胜率总分 ${total} / 100（${kw}）`,
    tier: "ai",
    confidence: item?.stage === "DONE" ? "medium" : "low",
    confidenceReason:
      "基于 Apple L2/L3/L4 官方实测字段按公开 4 维加权公式计算（非黑盒模型，任意一项入参均可点击验真）。",
    source:
      "Apple iTunes Search Top-20 + Lookup 44 字段 + RSS 1–2★ 差评采样 → radar/scanner.py",
    capturedAt: item?.updated_at || item?.completed_at || null,
    formula: `需求(${d}/25) + 痛点(${p}/30) + 竞争套利(${c}/25) + 交付安全(${e}/20) = ${total}`,
    inputs: [
      { label: "Top-20 中位评分数 (L3)", value: formatCompactCount(item?.median_rating_count || 0) },
      { label: "Top-5 最高月文字评论 (L4)", value: `${Number(item?.max_monthly_reviews || 0).toFixed(1)} 条/月` },
      { label: "痛点老品靶子数 (L3/L4)", value: `${item?.pain_target_count || 0} 款` },
      { label: "90天跟风克隆新包 (L3)", value: `${item?.clone_stampede_count || 0} 款` },
      { label: "Top-5 平均缺失一线语系 (L3)", value: `${Number(item?.top5_missing_locale_avg || 0).toFixed(1)} 国` },
    ],
    caveat:
      "胜率分衡量「独立团队切入性价比」，不等同于市场总营收；大词常因巨头扣分低于细分长尾词。",
    verifyLinks: [
      {
        label: "核对 Apple 搜索原始 JSON",
        href: `https://itunes.apple.com/search?term=${encodeURIComponent(kw)}&country=us&entity=software&limit=20`,
      },
      {
        label: "本站赛道 JSON",
        href: `/api/opportunity?keyword=${encodeURIComponent(kw)}`,
      },
    ],
    howItWorksHash: "win-score",
  };
}

export function buildReplicabilityAudit(item: any): MetricAuditSpec {
  const rep = item?.replicability;
  const kw = String(item?.keyword || "");
  const mix = Array.isArray(rep?.channel_mix) ? rep.channel_mix : [];
  const mixSummary = mix.map((m: any) => `${m.shortLabel} ${m.pct}%`).join(" · ");
  const traps = Array.isArray(rep?.trap_warnings) ? rep.trap_warnings : [];

  return {
    title: `可复制性评级 ${rep?.grade || "B"} 级（${rep?.score ?? "—"}/100）`,
    tier: "ai",
    confidence: "medium",
    confidenceReason:
      "由公开规则引擎综合 Top-5 标题词根命中、上架年限、同厂牌包数、付费墙与评论社媒词计算。",
    source: "Apple L2/L3/L4/L5 实测特征 → src/lib/growth-attribution.js",
    formula:
      "50 + ASO×0.42 + 老品×0.36 + 病毒×0.12 + 买量×0.05 − 品牌×0.55 + 痛点/语系/变现加减分 − 硬排雷扣分",
    inputs: [
      { label: "五维起量结构（规则推演）", value: mixSummary || "待计算" },
      { label: "可截胡竞品 / 已变现竞品", value: `${rep?.snipeable_competitors ?? 0} 款 / ${rep?.monetized_competitors ?? 0} 款` },
      { label: "评论区社媒/广告实锤", value: `${rep?.social_mention_count ?? 0} 社媒 · ${rep?.ad_mention_count ?? 0} 广告` },
      {
        label: "硬排雷状态",
        value: traps.length > 0 ? `触发 ${traps.length} 项警告` : "通过（无硬件/巨头/IP锁死）",
      },
    ],
    caveat:
      "五维百分比是特征规则权重，不是 Apple 后台真实渠道归因；站外 Web-to-App 买量若不在评论留痕会被低估。",
    verifyLinks: [
      {
        label: "核对赛道详情",
        href: `/opportunity/${encodeURIComponent(kw)}`,
        external: false,
      },
    ],
    howItWorksHash: "replicability",
  };
}

export function buildMrrAudit(item: any): MetricAuditSpec {
  const m = item?.market_estimate || {};
  const top5 = Array.isArray(item?.top_competitors)
    ? item.top_competitors.slice(0, 5)
    : Array.isArray(item?.competitors)
      ? item.competitors.slice(0, 5)
      : [];
  const l5Count = top5.filter(
    (c: any) =>
      c?.revenue_estimate?.price_source === "iap_tiers" ||
      c?.revenue_estimate?.price_source === "paid_upfront" ||
      (Array.isArray(c?.iap_tiers) && c.iap_tiers.length > 0)
  ).length;
  const benchCount = top5.filter(
    (c: any) => c?.revenue_estimate?.price_source === "category_benchmark"
  ).length;

  const conf: AuditConfidence =
    l5Count >= 3 ? "high" : l5Count >= 1 || benchCount >= 2 ? "medium" : "low";
  const kw = String(item?.keyword || "");

  return {
    title: `Top-5 估算总月收入 ${formatCompactUsd(m.total_monthly_revenue_low)}–${formatCompactUsd(m.total_monthly_revenue_high)}/月`,
    tier: "estimated",
    confidence: conf,
    confidenceReason:
      conf === "high"
        ? `Top-5 中有 ${l5Count}/5 款已实测 Apple L5 内购/买断价，结合评论增速与分周期 Cohort 测算，确信度较高（区间 ±38%）。`
        : conf === "medium"
          ? `Top-5 中 ${l5Count} 款为实测内购价、${benchCount} 款回退类目基准价（区间 ±50%），建议点进详情页用滑块做敏感性检验。`
          : `当前 Top-5 尚未抓全 L5 内购明细或以免费/广告为主，数值仅作下限参考。`,
    source: "Apple L3 评分数 + L4 30天评论增速 + L2 分类榜 + L5 MZStore IAP → revenue-estimator.js (v1.3 分周期 Cohort 版)",
    capturedAt: item?.updated_at || null,
    formula:
      "总月收入 = 订阅 MRR(年0.60×10.5x + 月0.25×3.8x + 周0.15×1.8x) + 一次性买断月销(1.0x)，严格分离订阅与买断",
    inputs: [
      { label: "Top-5 L5 实测定价覆盖", value: `${l5Count} / ${top5.length || 5} 款` },
      { label: "Top-5 估算月下载区间", value: `${formatCompactCount(m.monthly_downloads_low)}–${formatCompactCount(m.monthly_downloads_high)}` },
      { label: "中位总月收入 (Total Monthly)", value: `${formatCompactUsd(m.total_monthly_revenue_mid)}/月` },
      { label: "其中纯订阅 MRR / 一次性买断", value: `${formatCompactUsd(m.subscription_mrr_mid || 0)} / ${formatCompactUsd(m.onetime_monthly_revenue_mid || 0)}` },
    ],
    caveat:
      "Apple 永不公开竞品真实流水；不含 AdMob 广告与站外 Web 订阅收入；激进好评弹窗 App 会偏高估。",
    verifyLinks: [
      {
        label: "打开互动假设滑块验算",
        href: `/opportunity/${encodeURIComponent(kw)}`,
        external: false,
      },
    ],
    howItWorksHash: "revenue-model",
  };
}

export function buildAsaAudit(item: any): MetricAuditSpec {
  const sp = item?.asa_popularity;
  const hasOfficial = sp !== null && sp !== undefined && Number(sp) > 0;
  const kw = String(item?.keyword || "");

  return {
    title: hasOfficial
      ? `Apple Ads 官方搜索热度 SP ${sp} / 100`
      : "暂无官方 Apple Ads SP 精确热度",
    tier: "official",
    confidence: hasOfficial ? "high" : "low",
    confidenceReason: hasOfficial
      ? "100% 来自 Apple Ads Platform API v1（ES256 JWT 官方认证接口）原始返回的 Search Popularity，零估算。"
      : "该长尾词未出现在美区头部官方热词返回集内，系统拒绝伪造热度分，保持为空值。",
    source: "Apple Ads Platform API v1 (/searchterms · US Storefront)",
    capturedAt: item?.asa_fetched_at || null,
    formula: hasOfficial
      ? "Apple 官方对数标度 Search Popularity (5–100)，SP≥55 属高搜索意图流量词"
      : "无官方返回值时不插值、不猜数，直接显示未匹配",
    inputs: hasOfficial
      ? [
          { label: "官方全局热度 (SP 1–100)", value: String(sp) },
          {
            label: "品类内热度 / 品类排位",
            value:
              item?.asa_popularity_in_genre != null
                ? `${item.asa_popularity_in_genre} · #${item.asa_rank_in_genre ?? "—"}`
                : "—",
          },
          { label: "官方归属品类", value: item?.asa_genre || "US" },
          {
            label: "官方采集时间",
            value: item?.asa_fetched_at ? String(item.asa_fetched_at).slice(0, 10) : "已入库",
          },
        ]
      : [{ label: "当前状态", value: "未命中官方头部热词表（可点击顶部同步补充）" }],
    caveat:
      "SP 是 Apple 定义的相对对数搜索热度（非精确月搜索次数），且仅覆盖 US 美区。",
    verifyLinks: [
      {
        label: "核对 Apple 搜索词排位",
        href: `https://itunes.apple.com/search?term=${encodeURIComponent(kw)}&country=us&entity=software&limit=10`,
      },
    ],
    howItWorksHash: "pipeline-ASA",
  };
}

export function buildSignalAudit(sigKey: string, item: any): MetricAuditSpec {
  const map: Record<
    string,
    { title: string; formula: string; inputs: AuditInputRow[]; caveat: string }
  > = {
    rising_velocity: {
      title: "🚀 新秀黑马信号（已命中）",
      formula: "Top-15 存在上架 ≤120 天且评分数/月增速达标的新包，且 90 天克隆拥挤度 < 5",
      inputs: [
        { label: "命中新秀黑马数", value: `${item?.rising_star_count || 0} 款` },
        { label: "90天低评克隆数", value: `${item?.clone_stampede_count || 0} 款` },
      ],
      caveat: "需进详情页核对黑马是否靠大厂导流或短期买量冲榜，避免误判自然增长。",
    },
    pain_gap: {
      title: "🔥 痛点缝隙信号（已命中）",
      formula: "Top-5 存在低分(<4.2★且≥25评) / 断更(≥270天且≥25评) / 重度差评(≥8条1-2★) 且最高评≥30",
      inputs: [
        { label: "痛点老品靶子数", value: `${item?.pain_target_count || 0} 款` },
        { label: "前20中位评分数", value: formatCompactCount(item?.median_rating_count || 0) },
      ],
      caveat: "低评分有时源于付费墙激进而非功能缺失，请核对详情页 1–2★ 差评原文。",
    },
    niche_keyword_gap: {
      title: "🎯 长尾红利信号（已命中）",
      formula: "非红海 且 Top3巨头<2 且 (Depth≥1 中位评论≤母词50% 或 2词+中位评论15–650且独立包≥2)",
      inputs: [
        { label: "关键词层级", value: `Depth ${item?.depth ?? 0}` },
        { label: "相对母词竞争比", value: item?.niche_gap_ratio != null ? `${(item.niche_gap_ratio * 100).toFixed(0)}%` : "长尾自然筛选" },
      ],
      caveat: "竞争门槛低也可能意味着搜索量小，请结合官方 ASA SP 与月评论增速交叉确认。",
    },
    localization_arbitrage: {
      title: "🌍 跨区套利信号（已命中）",
      formula: "非红海 且 Top5最高评≥120 且 有效竞品(≥20评)平均缺失 ≥2.5 个一线语系(DE/JA/FR/ES/ZH)",
      inputs: [
        { label: "Top-5 平均缺失一线语系", value: `${Number(item?.top5_missing_locale_avg || 0).toFixed(1)} / 5 国` },
      ],
      caveat: "语系取自 Apple L3 `languageCodesISO2A`，个别竞品可能仅声明 EN 但应用内做了部分翻译。",
    },
  };
  const cfg = map[sigKey] || {
    title: `机会信号：${sigKey}`,
    formula: "由 radar/scanner.py 按官方 L2/L3/L4 字段阈值判定",
    inputs: [],
    caveat: "请点击赛道进入详情页逐款核对竞品原数据。",
  };

  return {
    title: cfg.title,
    tier: "ai",
    confidence: "high",
    confidenceReason: "硬阈值确定性规则命中，全部判定入参均为 Apple 官方 L2/L3/L4 实测字段。",
    source: "Apple L2/L3/L4 原始字段 → radar/scanner.py",
    formula: cfg.formula,
    inputs: cfg.inputs,
    caveat: cfg.caveat,
    howItWorksHash: "win-score",
  };
}

export function buildCompetitorMrrAudit(
  comp: any,
  est: any,
  country = "US"
): MetricAuditSpec {
  const aid = String(comp?.app_id || "");
  const cc = country.toLowerCase();
  const conf: AuditConfidence =
    est?.confidence === "high"
      ? "high"
      : est?.confidence === "medium"
        ? "medium"
        : "low";
  const priceSourceLabel: Record<string, string> = {
    iap_tiers: "🍏 L5 实测 IAP 内购档位中位数",
    paid_upfront: "🍏 L3 官方付费买断价",
    category_benchmark: "📐 品类基准订阅价（待补抓 L5）",
    free_or_unverified: "未检出付费档位（可能为纯免/广告）",
  };

  return {
    title: `${comp?.name || "竞品"} · 估算总月收入 ${formatCompactUsd(est?.total_monthly_revenue_low)}–${formatCompactUsd(est?.total_monthly_revenue_high)}`,
    tier: "estimated",
    confidence: conf,
    confidenceReason:
      conf === "high"
        ? "同时命中实时活跃信号（L4 评论增速 / 畅销榜）与实测价格（L5 内购 / 买断价），置信区间 ±38%。"
        : conf === "medium"
          ? "已获取评分数与定价基准，但缺少部分 L4/L5 强锚点，置信区间 ±50%。"
          : "缺少付费定价或评论样本极少，数值仅供参考。",
    source: `使用信号：${(est?.signals_used || []).join(" + ") || "L3 基础元数据"}`,
    capturedAt: comp?.updated_at || comp?.web_fetched_at || null,
    formula:
      "总月收入 = 订阅 MRR(分周期独立留存乘数) + 一次性买断月销(1.0x)（可在页面上方模拟器自由改假设）",
    inputs: [
      { label: "估算月下载区间", value: `${formatCompactCount(est?.monthly_downloads_low)}–${formatCompactCount(est?.monthly_downloads_high)}` },
      { label: "定价来源", value: priceSourceLabel[est?.price_source] || String(est?.price_source || "—") },
      { label: "纯订阅 MRR / 一次性月销", value: `${formatCompactUsd(est?.subscription_mrr_mid || 0)} / ${formatCompactUsd(est?.onetime_monthly_revenue_mid || 0)}` },
      { label: "实测总评分 / 上架天数", value: `${formatCompactCount(comp?.rating_count || 0)} 评 · ${comp?.age_days ?? "—"} 天` },
    ],
    caveat: "不含广告收入与 Web 端收费；点击下方官方链接可直查 Apple 原始接口与 Meta 官方在投广告库。",
    verifyLinks: aid
      ? [
          { label: "App Store 官方页", href: `https://apps.apple.com/${cc}/app/id${aid}` },
          { label: "Apple Lookup API", href: `https://itunes.apple.com/lookup?id=${aid}&country=${cc}` },
          { label: "Meta 官方广告库", href: buildMetaAdLibraryUrl(comp?.name || comp?.seller_name || aid, country) },
        ]
      : [],
    howItWorksHash: "revenue-model",
  };
}

export function buildAnomalyAudit(item: any, country = "US"): MetricAuditSpec {
  const aid = String(item?.app_id || "");
  const cc = country.toLowerCase();
  const isPrice = item?.anomaly_type === "PRICE_CHANGE";
  const isCrash = item?.anomaly_type === "REVIEW_CRASH_SPIKE";

  return {
    title: `${item?.app_name || "竞品"} · ${item?.anomaly_type}`,
    tier: "official",
    confidence: "high",
    confidenceReason:
      "由本地每日无人值守巡航（scripts/daily_patrol.py）对比 Apple 官方多日快照实测差异触发。",
    source: isPrice
      ? "app_price_snapshots 前后快照日 IAP 指纹 diff"
      : isCrash
        ? "Apple L3 当前版评分 vs 历史总评分 + L4 近14天差评"
        : "app_snapshots 多日评分数/榜单名次真实斜率",
    formula: item?.headline || "多日快照增量超过异动阈值",
    inputs: [
      { label: "检测日期", value: String(item?.detected_date || "—") },
      { label: "变化前 → 变化后", value: `${item?.metric_before ?? "—"} → ${item?.metric_after ?? "—"}` },
      { label: "差值 (Delta)", value: String(item?.delta_value ?? "—") },
      { label: "当前星级 / 评分数", value: `${item?.rating ? Number(item.rating).toFixed(2) : "—"}★ (${formatCompactCount(item?.rating_count || 0)})` },
    ],
    caveat: "单日增量可能受苹果审核周期或短期榜单波动影响，建议连续观察 3–7 天斜率。",
    verifyLinks: aid
      ? [
          { label: "App Store 官方页", href: `https://apps.apple.com/${cc}/app/id${aid}` },
          { label: "Apple Lookup JSON", href: `https://itunes.apple.com/lookup?id=${aid}&country=${cc}` },
          { label: "Meta 广告库核验", href: buildMetaAdLibraryUrl(item?.name || item?.seller_name || aid, country) },
        ]
      : [],
    howItWorksHash: "anomalies",
  };
}

export function buildAcquisitionAudit(item: any, country = "US"): MetricAuditSpec {
  const aid = String(item?.app_id || "");
  const cc = country.toLowerCase();
  const rev = item?.revenue_estimate || {};

  return {
    title: `并购估值与截胡测算（${item?.name || ""}）`,
    tier: "estimated",
    confidence: rev.confidence === "high" ? "medium" : "low",
    confidenceReason:
      "断更天数与评分塌方为 100% Apple 官方实测事实；收购倍数（1.8–2.9x）与翻新退出倍数（4.2x）为 Micro-PE 行业经验模型。",
    source: "Apple L3 断更天数/星级 + 估算 ARR × Micro-PE 行业倍数",
    formula:
      "抄底价 = 估算ARR × (1.8–2.9x 困境折价)；翻新退出 = 估算ARR × 4.2x；最高 CPT = 估算单付费 LTV ÷ 3 × 转化率",
    inputs: [
      { label: "实测断更天数 (L3)", value: `${item?.days_since_update ?? "—"} 天` },
      { label: "实测星级 / 评分数 (L3)", value: `${item?.rating ? Number(item.rating).toFixed(2) : "—"}★ (${formatCompactCount(item?.rating_count || 0)})` },
      { label: "估算总月收入 (含订阅+买断)", value: `${formatCompactUsd(rev.total_monthly_revenue_mid)}/月 (订 ${formatCompactUsd(rev.subscription_mrr_mid || 0)})` },
      { label: "定价数据来源", value: String(rev.price_source || "—") },
    ],
    caveat: "实际 Micro-PE 成交价取决于真实 App Store Connect 续费留存曲线与卖家意愿，本估值仅用于筛选建联清单。",
    verifyLinks: aid
      ? [
          { label: "App Store 官方页", href: `https://apps.apple.com/${cc}/app/id${aid}` },
          { label: "Apple Lookup JSON", href: `https://itunes.apple.com/lookup?id=${aid}&country=${cc}` },
          { label: "Meta 广告库核验", href: buildMetaAdLibraryUrl(item?.name || item?.seller_name || aid, country) },
        ]
      : [],
    howItWorksHash: "revenue-model",
  };
}
