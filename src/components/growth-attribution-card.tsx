import React from "react";
import { AlertTriangle, CheckCircle2, Compass, Flame, ShieldAlert } from "lucide-react";
import { ProvenanceBadge } from "@/components/data-provenance-badge";
import { MetricAuditTooltip } from "@/components/metric-audit-tooltip";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

function mapBadgeVariant(v?: string): any {
  if (v === "emerald" || v === "amber" || v === "blue" || v === "violet" || v === "rose") {
    return v;
  }
  return "secondary";
}

export function ReplicabilityBadge({
  replicability,
  compact = false,
}: {
  replicability: any;
  compact?: boolean;
}) {
  if (!replicability) return null;
  const g = replicability.grade || "B";
  const variant =
    g === "S" || g === "A" ? "emerald" : g === "B" ? "amber" : "rose";
  const gradeChipClass =
    g === "S"
      ? "bg-emerald-500 text-white dark:text-slate-950"
      : g === "A"
        ? "bg-emerald-500/80 text-white dark:text-slate-950"
        : g === "B"
          ? "bg-amber-500 text-white dark:text-slate-950"
          : "bg-rose-500 text-white";
  const shortLabel =
    g === "S"
      ? "P0 优先"
      : g === "A"
        ? "P1 推荐"
        : g === "B"
          ? "需验证"
          : "高风险";

  const mix = Array.isArray(replicability.channel_mix)
    ? replicability.channel_mix
    : [];
  const traps = Array.isArray(replicability.trap_warnings)
    ? replicability.trap_warnings
    : [];

  const sc = replicability.research_scorecard || null;
  return (
    <MetricAuditTooltip
      audit={{
        title: `研究优先级 ${g} 级（${replicability.score ?? "—"}/100 · 非成功概率）`,
        tier: "ai",
        confidence: sc && sc.evidence_confidence >= 65 ? "high" : sc && sc.evidence_confidence >= 40 ? "medium" : "low",
        confidenceReason:
          "评分代表「研究优先级」，已拆分为市场盘子、进入可行性、获客匹配、付费验证、净利安全与证据确信度 6 维，防止小盘子与大盘子混为一谈。",
        source: "Apple L2/L3/L4/L5 实测元数据 → src/lib/growth-attribution.js",
        formula:
          "优先级分 = 市场规模(26%) + 进入可行性(28%) + 获客匹配(20%) + 付费验证(16%) + 净利安全(10%) − 硬排雷扣分（S级额外要求市场规模≥48）",
        inputs: [
          ...(sc
            ? [
                {
                  label: "市场规模 / 进入可行 / 获客匹配",
                  value: `${sc.market_size} / ${sc.entry_feasibility} / ${sc.acquisition_fit}`,
                },
                {
                  label: "付费验证 / 净利安全 / 证据确信",
                  value: `${sc.monetization} / ${sc.profitability} / ${sc.evidence_confidence}`,
                },
              ]
            : []),
          {
            label: "五维起量配比",
            value: mix.map((m: any) => `${m.shortLabel}${m.pct}%`).join(" · ") || "—",
          },
          {
            label: "硬排雷检验",
            value: traps.length > 0 ? `触发 ${traps.length} 项提示` : "通过",
          },
        ],
        caveat:
          "评级仅表示调研先后顺序，不构成开发成功承诺；证据确信度偏低时请优先核对竞品真实商店页与 L5 定价。",
        howItWorksHash: "replicability",
      }}
    >
      <Badge
        variant={variant}
        className={cn(
          "font-medium whitespace-nowrap gap-1",
          compact ? "pl-0.5 pr-1.5 py-0.5 text-[10px]" : "pl-1 pr-2 py-0.5 text-[11px]"
        )}
      >
        <span
          className={cn(
            "inline-flex items-center justify-center rounded font-mono font-bold leading-none",
            compact ? "size-3.5 text-[9.5px]" : "size-4 text-[10px]",
            gradeChipClass
          )}
        >
          {g}
        </span>
        <span>
          {compact ? shortLabel : `${replicability.verdict_label} (${replicability.score}分)`}
        </span>
      </Badge>
    </MetricAuditTooltip>
  );
}

/**
 * Track-level Executive Banner ("这条赛道怎么火的？我们能不能跟？怎么跟？")
 */
export function TrackReplicabilityBanner({
  replicability,
  className,
}: {
  replicability: any;
  className?: string;
}) {
  if (!replicability) return null;
  const g = replicability.grade || "B";
  const borderCls =
    g === "S" || g === "A"
      ? "border-emerald-500/30 bg-emerald-500/[0.04]"
      : g === "B"
        ? "border-amber-500/30 bg-amber-500/[0.04]"
        : "border-rose-500/35 bg-rose-500/[0.05]";

  const mix = Array.isArray(replicability.channel_mix)
    ? replicability.channel_mix
    : [];
  const traps = Array.isArray(replicability.trap_warnings)
    ? replicability.trap_warnings
    : [];

  return (
    <Card className={cn("overflow-hidden", borderCls, className)}>
      <CardContent className="space-y-3 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <ReplicabilityBadge replicability={replicability} />
            <ProvenanceBadge
              tier="ai"
              hint="评级与渠道配比由 AI 规则引擎根据实测元数据与评论文本推演得出（苹果官方不公布竞品渠道流量占比）"
            />
            {replicability.dominant_engine ? (
              <Badge
                variant={mapBadgeVariant(replicability.dominant_engine.badgeVariant)}
                className="text-[11px]"
              >
                AI推演主导引擎：{replicability.dominant_engine.label} {replicability.dominant_engine.pct}%
              </Badge>
            ) : null}
            {replicability.social_mention_count > 0 ? (
              <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-300">
                <ProvenanceBadge tier="official" />
                <span>评论实锤检出 {replicability.social_mention_count} 条社媒种草词</span>
              </span>
            ) : null}
          </div>
          <span className="font-mono text-xs font-semibold tabular-nums">
            研究优先级指数 {replicability.score}/100（非成功概率）
          </span>
        </div>

        {/* 6-Axis Independent Research Scorecard */}
        {replicability.research_scorecard ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {[
              { key: "market_size", label: "市场规模" },
              { key: "entry_feasibility", label: "进入可行" },
              { key: "acquisition_fit", label: "获客匹配" },
              { key: "monetization", label: "付费验证" },
              { key: "profitability", label: "净利安全" },
              { key: "evidence_confidence", label: "证据确信" },
            ].map((dim) => {
              const val = Number(replicability.research_scorecard[dim.key] ?? 0);
              return (
                <div
                  key={dim.key}
                  className="rounded-md border border-border/60 bg-background/75 px-2.5 py-1.5"
                >
                  <div className="text-[10px] text-muted-foreground">{dim.label}</div>
                  <div className="mt-0.5 font-mono text-xs font-bold tabular-nums text-foreground">
                    {val}
                    <span className="text-[10px] font-normal text-muted-foreground">/100</span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}

        {/* 5-Engine Proportional Channel Mix Bar */}
        {mix.length > 0 ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[10px] text-muted-foreground">
              <span>Top-5 竞品起量动力结构（AI 基于词根命中、上架年限、厂牌矩阵规模与评论线索推演权重）</span>
              <span>合计 100%</span>
            </div>
            <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted/60">
              {mix
                .filter((m: any) => m.pct > 0)
                .map((m: any) => (
                  <div
                    key={m.key}
                    style={{ width: `${m.pct}%`, backgroundColor: m.color }}
                    title={`[AI推演权重] ${m.label}: ${m.pct}%`}
                    className="h-full transition-all"
                  />
                ))}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
              {mix.map((m: any) => (
                <span
                  key={m.key}
                  className="inline-flex items-center gap-1 text-muted-foreground"
                >
                  <span
                    className="size-2 rounded-full shrink-0"
                    style={{ backgroundColor: m.color }}
                  />
                  <span>{m.shortLabel}</span>
                  <span className="font-mono font-semibold text-foreground">
                    ~{m.pct}%
                  </span>
                </span>
              ))}
            </div>
          </div>
        ) : null}

        {/* Two-column Truth vs Action Playbook */}
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
          <div className="rounded-md border border-border/60 bg-background/70 p-2.5 text-xs">
            <div className="flex items-center justify-between gap-1.5">
              <span className="flex items-center gap-1.5 font-semibold text-foreground">
                <Flame className="size-3.5 text-amber-500 shrink-0" />
                <span>它们是怎么火起来的（起量归因）</span>
              </span>
              <ProvenanceBadge tier="ai" />
            </div>
            <p className="mt-1 leading-relaxed text-muted-foreground">
              {replicability.how_they_grew_summary}
            </p>
          </div>

          <div className="rounded-md border border-border/60 bg-background/70 p-2.5 text-xs">
            <div className="flex items-center justify-between gap-1.5">
              <span className="flex items-center gap-1.5 font-semibold text-foreground">
                {g === "D" ? (
                  <ShieldAlert className="size-3.5 text-rose-500 shrink-0" />
                ) : (
                  <Compass className="size-3.5 text-emerald-500 shrink-0" />
                )}
                <span>我们能不能跟 & AI 建议入场姿势</span>
              </span>
              <ProvenanceBadge tier="ai" />
            </div>
            <p className="mt-1 leading-relaxed text-muted-foreground">
              {replicability.follow_playbook}
            </p>
          </div>
        </div>

        {/* Trap Warnings if any */}
        {traps.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-rose-500/25 bg-rose-500/[0.06] px-2.5 py-1.5 text-[11px] text-rose-600 dark:text-rose-400">
            <AlertTriangle className="size-3.5 shrink-0" />
            <span className="font-semibold">AI 假蓝海排雷预警：</span>
            <span>{traps.join("；")}</span>
          </div>
        ) : (
          <div className="flex items-center gap-1.5 text-[11px] text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="size-3.5 shrink-0" />
            <span>已通过假蓝海排雷检验（基于实测元数据未检出硬件强绑定、巨头垄断或网红个人 IP 依赖）</span>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Per-Competitor Compact Growth Attribution Strip ("这款竞品靠什么起量？哪些是实测证据，哪些是AI推演？")
 */
export function CompetitorGrowthStrip({
  attribution,
}: {
  attribution: any;
}) {
  if (!attribution) return null;
  const mix = Array.isArray(attribution.channel_mix)
    ? attribution.channel_mix
    : [];
  const evidence = Array.isArray(attribution.evidence)
    ? attribution.evidence
    : [];
  const quotes = attribution.social_mentions?.quotes || [];

  return (
    <div className="rounded-md border border-border/70 bg-muted/25 p-2.5 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <ProvenanceBadge tier="ai" />
          <span className="text-[11px] font-semibold text-foreground">
            起量归因推演：
          </span>
          {attribution.primary_engine ? (
            <Badge
              variant={mapBadgeVariant(attribution.primary_engine.badgeVariant)}
              className="px-1.5 py-0 text-[10px]"
            >
              {attribution.primary_engine.label} ~{attribution.primary_engine.pct}%
            </Badge>
          ) : null}
          {mix[1] && mix[1].pct >= 18 ? (
            <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
              次要：{mix[1].shortLabel} ~{mix[1].pct}%
            </Badge>
          ) : null}
        </div>
        <span
          className={cn(
            "text-[11px] font-medium",
            attribution.can_snipe
              ? "text-emerald-600 dark:text-emerald-400"
              : "text-amber-600 dark:text-amber-400"
          )}
        >
          {attribution.snipe_reason}
        </span>
      </div>

      {/* Mini 5-segment bar */}
      {mix.length > 0 ? (
        <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted">
          {mix
            .filter((m: any) => m.pct > 0)
            .map((m: any) => (
              <div
                key={m.key}
                style={{ width: `${m.pct}%`, backgroundColor: m.color }}
                title={`[AI推演] ${m.label}: ~${m.pct}%`}
                className="h-full"
              />
            ))}
        </div>
      ) : null}

      {/* Concrete Evidence Bullets grounded in Official Metadata */}
      {evidence.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <ProvenanceBadge
            tier="official"
            hint="以下证据中的上架年限、断更天数、标题词根、厂牌应用数与评论提及次数均来自苹果官方原始数据"
          />
          {evidence.map((ev: string, i: number) => (
            <span
              key={i}
              className="inline-flex items-center rounded bg-background/80 px-2 py-0.5 text-[11px] text-muted-foreground border border-border/50"
            >
              {ev}
            </span>
          ))}
        </div>
      ) : null}

      {/* Verbatim Social / Ad Discovery Quote from Official Apple Reviews */}
      {quotes.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-violet-600 dark:text-violet-400 bg-violet-500/[0.06] rounded px-2 py-1 border border-violet-500/20">
          <ProvenanceBadge tier="official" />
          <span>
            真实用户评论提及 [{quotes[0].channel}]：“{quotes[0].excerpt}”
          </span>
        </div>
      ) : null}
    </div>
  );
}
