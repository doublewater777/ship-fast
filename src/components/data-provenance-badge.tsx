import React, { useState } from "react";
import { BookOpen, ChevronDown, ChevronUp, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import { MetricAuditTooltip } from "./metric-audit-tooltip";

export type ProvenanceTier = "official" | "ai" | "estimated";

const TIER_CONFIG: Record<
  ProvenanceTier,
  {
    label: string;
    shortLabel: string;
    dotClass: string;
    className: string;
    defaultHint: string;
    confidence: "high" | "medium";
    source: string;
    caveat: string;
    hash: string;
  }
> = {
  official: {
    label: "苹果官方实测",
    shortLabel: "官方实测",
    dotClass: "bg-emerald-500",
    className:
      "border-emerald-500/25 bg-emerald-500/[0.08] text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-400/[0.09] dark:text-emerald-300",
    defaultHint:
      "100% 来自 Apple 官方接口（Search / Lookup / RSS / Storefront L5 / Apple Ads API）原始采集字段，零篡改零估算",
    confidence: "high",
    source: "Apple L1–L5 公开接口 + Apple Ads Platform API v1（US）",
    caveat: "仅反映采集时刻的美区公开商店状态，任意数据均可点进 Apple 原始链接核对。",
    hash: "lineage",
  },
  ai: {
    label: "规则 / AI 推演",
    shortLabel: "规则推演",
    dotClass: "bg-violet-500",
    className:
      "border-violet-500/25 bg-violet-500/[0.08] text-violet-700 dark:border-violet-400/25 dark:bg-violet-400/[0.09] dark:text-violet-300",
    defaultHint:
      "由公开规则引擎与 AI 基于苹果官方元数据、评论文本语义及厂牌关联图谱综合推演生成，供立项决策参考",
    confidence: "medium",
    source: "Apple 实测特征 → 公开评分公式（scanner.py & growth-attribution.js）",
    caveat: "非苹果官方标签，每条结论均公开计算权重，欢迎点击「完整链路」审阅与质疑。",
    hash: "win-score",
  },
  estimated: {
    label: "财务模型估算",
    shortLabel: "模型估算",
    dotClass: "bg-amber-500",
    className:
      "border-amber-500/30 bg-amber-500/[0.08] text-amber-700 dark:border-amber-400/25 dark:bg-amber-400/[0.09] dark:text-amber-300",
    defaultHint:
      "苹果官方不对外公开竞品真实流水与下载量；该数值基于评论留存增速 × 行业品类付费转化漏斗模型测算",
    confidence: "medium",
    source: "L3/L4 评论增速 + L2 榜单 + L5 内购档位 → revenue-estimator.js",
    caveat: "不含 AdMob 广告及 Web 订阅流水；可在赛道详情页拖动滑块调整全部假设参数。",
    hash: "revenue-model",
  },
};

export function ProvenanceDot({
  tier,
  className,
}: {
  tier: ProvenanceTier;
  className?: string;
}) {
  const cfg = TIER_CONFIG[tier];
  return (
    <span
      aria-hidden="true"
      title={cfg.label}
      className={cn("inline-block size-1.5 rounded-full shrink-0", cfg.dotClass, className)}
    />
  );
}

export function ProvenanceBadge({
  tier,
  compact = true,
  hint,
  className,
}: {
  tier: ProvenanceTier;
  compact?: boolean;
  hint?: string;
  className?: string;
}) {
  const cfg = TIER_CONFIG[tier];
  return (
    <MetricAuditTooltip
      audit={{
        title: cfg.label,
        tier,
        confidence: cfg.confidence,
        confidenceReason: hint || cfg.defaultHint,
        source: cfg.source,
        caveat: cfg.caveat,
        howItWorksHash: cfg.hash,
      }}
    >
      <span
        className={cn(
          "inline-flex items-center gap-1.5 rounded-md border px-1.5 py-0 font-sans font-medium whitespace-nowrap select-none cursor-help",
          compact ? "text-[10px] leading-4" : "text-[11px] leading-5",
          cfg.className,
          className
        )}
      >
        <span className={cn("size-1.5 rounded-full shrink-0", cfg.dotClass)} />
        <span>{compact ? cfg.shortLabel : cfg.label}</span>
      </span>
    </MetricAuditTooltip>
  );
}

/**
 * Global Data Provenance & Audit Standard Disclosure Bar
 * Compact single-line trust ribbon that expands on demand without blocking the data canvas.
 */
export function DataProvenanceDisclosureBar({
  className,
  compact = false,
}: {
  className?: string;
  compact?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div
      className={cn(
        "rounded-xl border border-border/80 bg-card/65 px-3 py-1.5 text-xs transition-colors",
        className
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-foreground/90">
            <ShieldCheck className="size-3.5 text-emerald-500 shrink-0" />
            <span>白盒血统</span>
          </span>
          <ProvenanceBadge tier="official" compact={compact} />
          {!compact ? (
            <span className="text-[11px] text-muted-foreground hidden sm:inline">
              评分 / 内购价 / 榜单 / 差评原文
            </span>
          ) : null}
          <ProvenanceBadge tier="ai" compact={compact} />
          {!compact ? (
            <span className="text-[11px] text-muted-foreground hidden md:inline">
              起量归因 / 可跟进评级 / 痛点聚类
            </span>
          ) : null}
          <ProvenanceBadge tier="estimated" compact={compact} />
          {!compact ? (
            <span className="text-[11px] text-muted-foreground hidden lg:inline">
              月下载 / MRR / CPT 上限 / 估值
            </span>
          ) : null}
          {compact ? (
            <span className="hidden xl:inline text-[11px] text-muted-foreground">
              悬停任意指标可审计实时入参、公式与 Apple 原链接
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <a
            href="/how-it-works"
            className="inline-flex items-center gap-1 rounded-md border border-emerald-500/25 bg-emerald-500/[0.08] px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/15 transition-colors"
          >
            <BookOpen className="size-3 shrink-0" />
            <span>方法论 & 验真</span>
          </a>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-0.5 text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
          >
            <span>{expanded ? "收起" : "边界说明"}</span>
            {expanded ? (
              <ChevronUp className="size-3.5" />
            ) : (
              <ChevronDown className="size-3.5" />
            )}
          </button>
        </div>
      </div>

      {expanded ? (
        <div className="mt-2.5 grid grid-cols-1 gap-2.5 border-t border-border/60 pt-2.5 md:grid-cols-3">
          <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/[0.04] p-2.5 space-y-1">
            <div className="flex items-center justify-between">
              <ProvenanceBadge tier="official" compact={false} />
              <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                100% 客观事实 · 零估算
              </span>
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              直接采自 Apple L1 搜索联想词、L2 搜索自然排位、L3 iTunes Lookup 元数据、L4 官方榜单与真实用户评论、L5 网页端内购档位与五星分布，以及{" "}
              <strong className="text-foreground/90">
                Apple Ads 官方精确搜索热度（Search Popularity SP 1–100）
              </strong>
              。包含：官方搜索热度 SP、总评分数、当前星级、内购价目表、上架与断更天数、支持语系、同厂牌应用数与评论原文。
            </p>
          </div>

          <div className="rounded-lg border border-violet-500/25 bg-violet-500/[0.04] p-2.5 space-y-1">
            <div className="flex items-center justify-between">
              <ProvenanceBadge tier="ai" compact={false} />
              <span className="font-mono text-[10px] text-violet-600 dark:text-violet-400">
                多维特征合成 · 辅助研判
              </span>
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              基于上述苹果官方实测文本与结构化指标自动推演，非苹果官方标签。包含：
              <strong className="text-foreground/90">
                机会总分（0–100）、能不能跟红绿灯评级（S/A/B/D）、五维起量渠道权重配比（%）、六维护城河分值、1–2★ 差评痛点聚类切口、6 语系 ASO 文案与 StoreKit 生成代码
              </strong>
              。
            </p>
          </div>

          <div className="rounded-lg border border-amber-500/30 bg-amber-500/[0.04] p-2.5 space-y-1">
            <div className="flex items-center justify-between">
              <ProvenanceBadge tier="estimated" compact={false} />
              <span className="font-mono text-[10px] text-amber-600 dark:text-amber-400">
                财务漏斗测算 · 非后台真实账单
              </span>
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              苹果从不向第三方开放竞品真实下载量与内购流水（即使 SensorTower/点点数据亦为模型估算）。本终端按{" "}
              <strong className="text-foreground/90">
                实测月增评论斜率 × 品类评下载比（1:35–1:65）× 实测内购定价转化率
              </strong>{" "}
              测算：
              <strong className="text-foreground/90">
                月下载区间、MRR/ARR 盘子、LTV/最高 CPT 出价、1.8–4.2x 并购退出估值与组合回本周期
              </strong>
              。
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
