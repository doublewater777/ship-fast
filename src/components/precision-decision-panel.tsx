import React, { useMemo, useState } from "react";
import {
  Activity,
  Calculator,
  CheckCircle2,
  ExternalLink,
  Globe2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Target,
} from "lucide-react";
import { toast } from "sonner";
import { ProvenanceBadge } from "@/components/data-provenance-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import {
  analyzeMultiCountryDemandArbitrage,
  computeOrganicRankingDifficulty,
  simulateAsaAcquisitionEconomics,
} from "@/lib/market-precision.js";
import { cn } from "@/lib/utils";

interface PrecisionDecisionPanelProps {
  detail: any;
  competitors: any[];
  authHeaders: () => Record<string, string>;
  onRequireAdminToken: () => void;
  onReloadDetail: () => Promise<void>;
}

export function PrecisionDecisionPanel({
  detail,
  competitors,
  authHeaders,
  onRequireAdminToken,
  onReloadDetail,
}: PrecisionDecisionPanelProps) {
  const [verifying, setVerifying] = useState(false);

  const organicDiff = useMemo(
    () =>
      detail?.organic_difficulty ||
      computeOrganicRankingDifficulty(detail, competitors),
    [detail, competitors]
  );

  const defaultEcon = useMemo(
    () => simulateAsaAcquisitionEconomics(detail, competitors),
    [detail, competitors]
  );

  const [asaOverrides, setAsaOverrides] = useState<{
    cptUsd: number | null;
    tapToInstallPct: number | null;
    downloadToPaidPct: number | null;
    netLtvUsd: number | null;
  }>({
    cptUsd: null,
    tapToInstallPct: null,
    downloadToPaidPct: null,
    netLtvUsd: null,
  });

  const liveAsaEcon = useMemo(() => {
    const cleanOverrides: Record<string, number> = {};
    if (asaOverrides.cptUsd !== null) cleanOverrides.cptUsd = asaOverrides.cptUsd;
    if (asaOverrides.tapToInstallPct !== null) {
      cleanOverrides.tapToInstallPct = asaOverrides.tapToInstallPct;
    }
    if (asaOverrides.downloadToPaidPct !== null) {
      cleanOverrides.downloadToPaidPct = asaOverrides.downloadToPaidPct;
    }
    if (asaOverrides.netLtvUsd !== null) {
      cleanOverrides.netLtvUsd = asaOverrides.netLtvUsd;
    }
    return simulateAsaAcquisitionEconomics(detail, competitors, cleanOverrides);
  }, [detail, competitors, asaOverrides]);

  const multiCountry = useMemo(
    () =>
      detail?.multi_country_arbitrage ||
      analyzeMultiCountryDemandArbitrage(
        detail,
        competitors,
        detail?.asa_multi_country
      ),
    [detail, competitors]
  );

  const trend = detail?.asa_trend || null;
  const extSignals = detail?.external_signals || null;

  const triggerCrossVerify = async () => {
    if (!detail?.keyword) return;
    setVerifying(true);
    try {
      const res = await fetch("/api/scan/trigger", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...authHeaders(),
        },
        body: JSON.stringify({
          mode: "cross_verify_track",
          keyword: detail.keyword,
        }),
      });
      if (res.status === 401) {
        onRequireAdminToken();
        return;
      }
      const out = await res.json();
      if (!res.ok) {
        toast.error(out.error || "跨源核验请求失败");
        return;
      }
      toast.success(out.message || "已完成 Google Play + Reddit + Meta 跨源核验");
      await onReloadDetail();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "跨源核验异常");
    } finally {
      setVerifying(false);
    }
  };

  // Build SVG sparkline path for 15-month official Apple Ads trend
  const sparklineSvg = useMemo(() => {
    const pts: Array<{ p: string; sp: number; r?: number | null }> =
      trend?.points || [];
    if (pts.length < 2) return null;
    const w = 260;
    const h = 52;
    const padX = 6;
    const padY = 8;
    const minV = Math.max(0, Math.min(...pts.map((x) => x.sp)) - 4);
    const maxV = Math.min(100, Math.max(...pts.map((x) => x.sp)) + 4);
    const span = Math.max(4, maxV - minV);
    const coords = pts.map((pt, idx) => {
      const x = padX + (idx / (pts.length - 1)) * (w - padX * 2);
      const y = h - padY - ((pt.sp - minV) / span) * (h - padY * 2);
      return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), ...pt };
    });
    const d = coords
      .map((c, idx) => `${idx === 0 ? "M" : "L"} ${c.x} ${c.y}`)
      .join(" ");
    return { w, h, d, coords };
  }, [trend]);

  const bench = liveAsaEcon.category_benchmark;
  const inp = liveAsaEcon.inputs;
  const out = liveAsaEcon.outputs;
  const proto = liveAsaEcon.live_test_protocol;

  return (
    <Card className="border-emerald-500/25">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex flex-wrap items-center gap-2">
              <Target className="size-4 text-emerald-500" />
              <span>
                V5 精准立项三角：15个月官方趋势 · 自然排名难度 (0–100) · ASA 买量盈利与跨源核验
              </span>
            </CardTitle>
            <p className="mt-0.5 text-xs text-muted-foreground">
              将苹果官方 Apple Ads 历史趋势与四国热度、前 10 新包破圈难度、RevenueCat/SplitMetrics 漏斗及 Google Play / Meta 硬事实交叉印证
            </p>
          </div>
          <Button
            variant="outline"
            size="xs"
            loading={verifying}
            onClick={triggerCrossVerify}
            title="实时抓取 Top-5 竞品的 Google Play 官方下载量级 (10K+/100K+/1M+)、Reddit 讨论热度与 Meta 广告库状态"
          >
            <RefreshCw className="size-3 text-emerald-500" />
            一键跨源硬事实核验
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-5">
        {/* Section 1: 15-Month Official ASA Trend + 4-Country Official Demand Matrix + Organic Difficulty */}
        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12">
          {/* 1A: 15-Month Official ASA Trend */}
          <div className="rounded-xl border border-border bg-muted/25 p-3.5 space-y-2.5 lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                <Activity className="size-3.5 text-emerald-500" />
                Apple Ads 15 个月趋势 & 四国热度
              </span>
              <ProvenanceBadge tier="official" />
            </div>

            {trend && trend.months_count >= 2 ? (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge variant={trend.badge_variant || "emerald"}>
                    {trend.label}
                  </Badge>
                  <span className="font-mono text-xs text-muted-foreground tabular-nums">
                    {trend.earliest_period} → {trend.latest_period} ({trend.months_count}期) ·
                    区间 SP {trend.min_sp}–{trend.max_sp}
                  </span>
                </div>
                {sparklineSvg ? (
                  <div className="rounded-lg border border-border/70 bg-background/80 px-2.5 py-1.5">
                    <svg
                      viewBox={`0 0 ${sparklineSvg.w} ${sparklineSvg.h}`}
                      className="h-12 w-full overflow-visible"
                    >
                      <path
                        d={sparklineSvg.d}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        className="text-emerald-500"
                      />
                      {sparklineSvg.coords.map((c, idx) => (
                        <circle
                          key={c.p}
                          cx={c.x}
                          cy={c.y}
                          r={idx === sparklineSvg.coords.length - 1 ? 3.2 : 2}
                          className="fill-emerald-500"
                        >
                          <title>{`${c.p}: 官方 SP ${c.sp}${c.r ? ` (品类 #${c.r})` : ""}`}</title>
                        </circle>
                      ))}
                    </svg>
                  </div>
                ) : null}
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  {trend.summary}
                </p>
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-border bg-background/50 p-2.5 text-[11px] text-muted-foreground">
                {detail?.asa_popularity
                  ? `当前美区官方热度 SP ${detail.asa_popularity}/100（运行 npm run radar:asa 自动拉满 15 个月历史曲线与英/德/日四国官方分）`
                  : "该词位于品类 Top 500 门槛（约 SP 55）以下，属中长尾词；可通过自有草稿词库、Astro CSV 或 Appfigures/AppTweak 补齐精确 SP。"}
              </div>
            )}

            {/* 4-Country Official Demand × Missing Locale Arbitrage */}
            <div className="grid grid-cols-2 gap-1.5 pt-0.5 sm:grid-cols-4">
              {multiCountry.map((m: any) => (
                <div
                  key={m.country}
                  className={cn(
                    "rounded-lg border px-2 py-1.5 text-[11px]",
                    m.is_double_confirmed
                      ? "border-emerald-500/40 bg-emerald-500/10"
                      : "border-border bg-background/70"
                  )}
                >
                  <div className="flex items-center justify-between font-mono font-bold">
                    <span>{m.country}</span>
                    <span
                      className={cn(
                        m.official_sp
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-muted-foreground"
                      )}
                    >
                      {m.official_sp ? `SP ${m.official_sp}` : "长尾"}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-[10px] text-muted-foreground">
                    {m.locale === "EN"
                      ? m.cptDiscount
                      : `缺本地化 ${m.top5_gap_pct}%`}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 1B: Self-Built Organic Ranking Difficulty (0 - 100) */}
          <div className="rounded-xl border border-border bg-muted/25 p-3.5 space-y-3 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold">
                  🎯 自建自然排名难度分（越低越好打进前 10）
                </span>
                <ProvenanceBadge tier="ai" />
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={organicDiff.badge_variant || "blue"}>
                  {organicDiff.label}
                </Badge>
                <span className="font-mono text-base font-bold tabular-nums">
                  {organicDiff.score}/100
                </span>
              </div>
            </div>

            <p className="text-xs leading-relaxed text-foreground/90">
              {organicDiff.summary}
            </p>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-muted-foreground">评分数壁垒</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {organicDiff.breakdown.rating_barrier_35}/35
                  </span>
                </div>
                <Progress
                  value={organicDiff.breakdown.rating_barrier_35}
                  max={35}
                  indicatorClassName="bg-amber-500"
                />
                <div className="text-[10px] text-muted-foreground">
                  中位 {organicDiff.metrics.median_top10_ratings} 评
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-muted-foreground">标题精确锁定</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {organicDiff.breakdown.title_lock_25}/25
                  </span>
                </div>
                <Progress
                  value={organicDiff.breakdown.title_lock_25}
                  max={25}
                  indicatorClassName="bg-blue-500"
                />
                <div className="text-[10px] text-muted-foreground">
                  精确占 {organicDiff.metrics.exact_title_match_pct}% (
                  {organicDiff.metrics.exact_title_match_count}/
                  {organicDiff.metrics.top_n_analyzed})
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-muted-foreground">老品垄断锁死</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {organicDiff.breakdown.incumbent_lock_25}/25
                  </span>
                </div>
                <Progress
                  value={organicDiff.breakdown.incumbent_lock_25}
                  max={25}
                  indicatorClassName="bg-emerald-500"
                />
                <div className="text-[10px] text-muted-foreground">
                  前10新包破圈 {organicDiff.metrics.newcomer_top10_count} 款
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-muted-foreground">前5防守稳固度</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {organicDiff.breakdown.defender_rigidity_15}/15
                  </span>
                </div>
                <Progress
                  value={organicDiff.breakdown.defender_rigidity_15}
                  max={15}
                  indicatorClassName="bg-rose-500"
                />
                <div className="text-[10px] text-muted-foreground">
                  前5软肋老品 {organicDiff.metrics.vulnerable_top5_count} 款
                </div>
              </div>
            </div>
          </div>
        </div>

        <Separator />

        {/* Section 2: Interactive ASA Paid Acquisition, CPT, Paid CAC & ROAS Simulator */}
        <div className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                <Calculator className="size-3.5 text-blue-500" />
                <span>
                  Apple Search Ads 买量盈利与获客成本交互试算器（含点击→下载折损 & 苹果 15% 抽成）
                </span>
                <ProvenanceBadge tier="estimated" />
              </div>
              <div className="text-[11px] text-muted-foreground">
                SplitMetrics {bench.category} 品类美区平均 CPT 基准：
                <strong className="font-mono text-foreground">
                  {" "}${bench.avgAsaCptUsd}
                </strong>{" "}
                （常见区间 ${bench.asaCptRangeUsd[0]}–${bench.asaCptRangeUsd[1]}）·
                RevenueCat 品类转化中位数 {bench.downloadToPaidPct}% · 判定：
                <strong className="text-foreground"> {out.feasibility_label}</strong>
              </div>
            </div>

            <Button
              variant="outline"
              size="xs"
              onClick={() =>
                setAsaOverrides({
                  cptUsd: null,
                  tapToInstallPct: null,
                  downloadToPaidPct: null,
                  netLtvUsd: null,
                })
              }
            >
              <RotateCcw className="size-3" />
              恢复品类实测默认基准
            </Button>
          </div>

          {/* 4 Interactive Sliders */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground">点击出价 (CPT)</span>
                <strong className="font-mono tabular-nums">
                  ${inp.cpt_usd.toFixed(2)}
                </strong>
              </div>
              <Slider
                ariaLabel="Apple Ads 单次点击出价 CPT"
                min={0.25}
                max={6.5}
                step={0.05}
                value={inp.cpt_usd}
                onValueChange={(v) =>
                  setAsaOverrides((p) => ({ ...p, cptUsd: v }))
                }
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground">点击→下载率 (CR)</span>
                <strong className="font-mono tabular-nums">
                  {inp.tap_to_install_pct.toFixed(0)}%
                </strong>
              </div>
              <Slider
                ariaLabel="商店页点击转下载率"
                min={20}
                max={80}
                step={1}
                value={inp.tap_to_install_pct}
                onValueChange={(v) =>
                  setAsaOverrides((p) => ({ ...p, tapToInstallPct: v }))
                }
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground">下载→净付费转化率</span>
                <strong className="font-mono tabular-nums">
                  {inp.download_to_paid_pct.toFixed(1)}%
                </strong>
              </div>
              <Slider
                ariaLabel="下载到净付费转化率"
                min={0.5}
                max={12.0}
                step={0.1}
                value={inp.download_to_paid_pct}
                onValueChange={(v) =>
                  setAsaOverrides((p) => ({ ...p, downloadToPaidPct: v }))
                }
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground">单付费用户净 LTV</span>
                <strong className="font-mono tabular-nums">
                  ${inp.net_ltv_usd.toFixed(2)}
                </strong>
              </div>
              <Slider
                ariaLabel="每位付费用户净生命周期收入"
                min={3}
                max={120}
                step={0.5}
                value={inp.net_ltv_usd}
                onValueChange={(v) =>
                  setAsaOverrides((p) => ({ ...p, netLtvUsd: v }))
                }
              />
            </div>
          </div>

          {/* 5 Core Financial Outputs */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
            <div className="rounded-lg border border-border bg-background p-2.5">
              <div className="text-[10.5px] text-muted-foreground">
                真实单次下载成本 (CPA)
              </div>
              <div className="mt-0.5 font-mono text-base font-bold tabular-nums">
                ${inp.cpa_download_usd.toFixed(2)}
              </div>
              <div className="text-[10px] text-muted-foreground">
                盈亏平衡 ≤ ${out.breakeven_cpa_download_usd.toFixed(2)}
              </div>
            </div>

            <div className="rounded-lg border border-border bg-background p-2.5">
              <div className="text-[10.5px] text-muted-foreground">
                付费用户获客成本 (CAC)
              </div>
              <div className="mt-0.5 font-mono text-base font-bold tabular-nums">
                ${out.paid_user_cac_usd.toFixed(2)}
              </div>
              <div className="text-[10px] text-muted-foreground">
                对比净 LTV ${inp.net_ltv_usd.toFixed(2)}
              </div>
            </div>

            <div className="rounded-lg border border-border bg-background p-2.5">
              <div className="text-[10.5px] text-muted-foreground">
                盈亏平衡最高 CPT
              </div>
              <div className="mt-0.5 font-mono text-base font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                ${out.breakeven_cpt_usd.toFixed(2)}
              </div>
              <div className="text-[10px] text-muted-foreground">
                3x 安全出价 ≤ ${out.safe_3x_cpt_usd.toFixed(2)}
              </div>
            </div>

            <div className="rounded-lg border border-border bg-background p-2.5">
              <div className="text-[10.5px] text-muted-foreground">
                每千次下载贡献利润
              </div>
              <div
                className={cn(
                  "mt-0.5 font-mono text-base font-bold tabular-nums",
                  out.profit_per_1000_downloads_usd >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                )}
              >
                {out.profit_per_1000_downloads_usd >= 0 ? "+" : "-"}$
                {Math.abs(out.profit_per_1000_downloads_usd).toLocaleString()}
              </div>
              <div className="text-[10px] text-muted-foreground">
                未计固定研发成本
              </div>
            </div>

            <div
              className={cn(
                "rounded-lg border p-2.5",
                out.is_profitable
                  ? "border-emerald-500/35 bg-emerald-500/8"
                  : "border-rose-500/35 bg-rose-500/8"
              )}
            >
              <div className="text-[10.5px] text-muted-foreground">
                净收入 / 广告费 (ROAS)
              </div>
              <div
                className={cn(
                  "mt-0.5 font-mono text-base font-bold tabular-nums",
                  out.is_profitable
                    ? "text-emerald-700 dark:text-emerald-300"
                    : "text-rose-700 dark:text-rose-300"
                )}
              >
                {out.roas_multiple.toFixed(2)}x
              </div>
              <div className="text-[10px] text-muted-foreground">
                {out.roas_multiple >= 1.5
                  ? "可放量扩投"
                  : out.is_profitable
                    ? "微利紧平衡"
                    : "买量亏损倒挂"}
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-blue-500/20 bg-blue-500/5 px-3 py-2 text-[11px] text-muted-foreground">
            <strong className="text-foreground">
              🧪 小额实投验证建议（${proto.total_budget_usd} = ${proto.daily_budget_usd}/天 ×{" "}
              {proto.days}天 · {proto.match_type}）：
            </strong>{" "}
            按当前 CPT 预计可获 ~{proto.expected_taps} 次点击 → ~
            {proto.expected_downloads} 次安装 → ~{proto.expected_trials} 次试用开通 / ~
            {proto.expected_paid_conversions} 个净付费样本；客户端接入{" "}
            <code className="font-mono">AAAttribution.attributionToken()</code>{" "}
            关联 StoreKit 2 内购事件回流真实关键词 CAC。
          </div>
        </div>

        <Separator />

        {/* Section 3: Orthogonal Ground-Truth Cross-Verification (Google Play + Meta + TikTok + Google/Reddit) */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
              <ShieldCheck className="size-3.5 text-emerald-500" />
              跨平台硬事实交叉核验（Google Play 官方安装量级 · Meta/TikTok 买量侦测 · Web 需求）
            </span>
            {extSignals ? (
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                {extSignals.google_monthly_searches !== undefined ? (
                  <Badge variant="secondary" className="font-mono">
                    Google 月搜 {Number(extSignals.google_monthly_searches).toLocaleString()} · CPC $
                    {extSignals.google_cpc_usd ?? "-"}
                    {extSignals.google_kd !== undefined && extSignals.google_kd !== null
                      ? ` · Web KD ${extSignals.google_kd}`
                      : ""}
                  </Badge>
                ) : null}
                {extSignals.reddit_threads_12m !== undefined ? (
                  <Badge variant="secondary">
                    Reddit 近1年讨论帖 {extSignals.reddit_threads_12m} 条
                  </Badge>
                ) : null}
              </div>
            ) : null}
          </div>

          {extSignals?.reddit_top_thread?.url ? (
            <div className="rounded-lg border border-border bg-muted/20 px-3 py-1.5 text-[11px]">
              <span className="text-muted-foreground">Reddit 高热真实讨论：</span>{" "}
              <a
                href={extSignals.reddit_top_thread.url}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-blue-600 hover:underline dark:text-blue-400"
              >
                [{extSignals.reddit_top_thread.subreddit}] {extSignals.reddit_top_thread.title} (
                {extSignals.reddit_top_thread.num_comments} 评论) ↗
              </a>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {competitors.slice(0, 4).map((c: any) => {
              const cp = c.cross_platform;
              const links = c.ad_verify_links || cp?.ad_verify_links || {};
              return (
                <div
                  key={`orth-${c.app_id}`}
                  className="flex flex-col justify-between gap-2 rounded-lg border border-border bg-background/80 p-2.5 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate font-semibold">
                        #{c.rank} {c.name}
                      </div>
                      <div className="mt-0.5 text-[11px] text-muted-foreground">
                        {cp?.matched ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="size-3 shrink-0" />
                            <span>{cp.cross_verdict}</span>
                          </span>
                        ) : cp?.checked_at ? (
                          <span>纯 iOS 包或 Google Play 无同名官方包</span>
                        ) : (
                          <span>点击右上角「一键跨源硬事实核验」拉取安卓官方安装量级</span>
                        )}
                      </div>
                      {cp?.website_seo ? (
                        <div className="mt-0.5 text-[11px] text-blue-700 dark:text-blue-300">
                          🌐 独立站 {cp.website_seo.domain}：月访{" "}
                          {cp.website_seo.monthly_visits !== null
                            ? Number(cp.website_seo.monthly_visits).toLocaleString()
                            : "-"}
                          {cp.website_seo.ahrefs_dr !== null
                            ? ` · Ahrefs DR ${cp.website_seo.ahrefs_dr}`
                            : ""}
                        </div>
                      ) : null}
                      {cp?.meta_ads?.paid_ua_verdict ? (
                        <div className="mt-0.5 text-[11px] font-medium">
                          {cp.meta_ads.paid_ua_verdict}
                        </div>
                      ) : null}
                    </div>
                    {cp?.gplay_installs_text ? (
                      <Badge variant="emerald" className="shrink-0 font-mono">
                        GP {cp.gplay_installs_text}
                      </Badge>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                    {cp?.gplay_url ? (
                      <a
                        href={cp.gplay_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-0.5 rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20"
                      >
                        <Globe2 className="size-2.5" />
                        <span>Google Play ({cp.gplay_rating ?? "-"}★)</span>
                        <ExternalLink className="size-2.5" />
                      </a>
                    ) : links.google_play_search_url ? (
                      <a
                        href={links.google_play_search_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-0.5 rounded border border-border px-1.5 py-0.5 text-muted-foreground hover:text-foreground"
                      >
                        <span>搜 Google Play</span>
                        <ExternalLink className="size-2.5" />
                      </a>
                    ) : null}

                    {links.meta_ad_library_url ? (
                      <a
                        href={links.meta_ad_library_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-0.5 rounded border border-blue-500/30 bg-blue-500/10 px-1.5 py-0.5 text-blue-700 dark:text-blue-300 hover:bg-blue-500/20"
                      >
                        <span>Meta 广告库</span>
                        <ExternalLink className="size-2.5" />
                      </a>
                    ) : null}

                    {links.tiktok_creative_center_url ? (
                      <a
                        href={links.tiktok_creative_center_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-0.5 rounded border border-violet-500/30 bg-violet-500/10 px-1.5 py-0.5 text-violet-700 dark:text-violet-300 hover:bg-violet-500/20"
                      >
                        <span>TikTok 广告素材</span>
                        <ExternalLink className="size-2.5" />
                      </a>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
