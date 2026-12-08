import React, { useMemo, useState } from "react";
import {
  ArrowUpRight,
  Briefcase,
  Copy,
  Download,
  RotateCcw,
  Sparkles,
  Trash2,
  TrendingUp,
} from "lucide-react";
import { toast } from "sonner";
import { ProvenanceBadge } from "@/components/data-provenance-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SegmentedTabs } from "@/components/ui/tabs";
import { Slider } from "@/components/ui/slider";
import {
  formatCompactCount,
  formatCompactUsd,
} from "@/lib/revenue-estimator.js";
import {
  buildPortfolioIcDeckMarkdown,
  selectOptimalVentureBasket,
  simulateVenturePortfolio,
} from "@/lib/venture-intelligence.js";

const HORIZON_ITEMS = [
  { value: "12", label: "12 个月" },
  { value: "18", label: "18 个月" },
  { value: "24", label: "24 个月" },
];

export interface VenturePortfolioViewProps {
  allItems: any[];
  shortlistKeywords: string[];
  onSetShortlistKeywords: (kws: string[]) => void;
  onOpenDetail: (keyword: string) => void;
  onOpenStandalone: (keyword: string) => void;
}

export function VenturePortfolioView({
  allItems,
  shortlistKeywords,
  onSetShortlistKeywords,
  onOpenDetail,
  onOpenStandalone,
}: VenturePortfolioViewProps) {
  const [horizonMonths, setHorizonMonths] = useState("12");
  const [devCostPerAppUsd, setDevCostPerAppUsd] = useState(3500);
  const [monthlyAsaBudgetUsd, setMonthlyAsaBudgetUsd] = useState(5000);
  const [targetSharePct, setTargetSharePct] = useState(8);
  const [exitMultipleArr, setExitMultipleArr] = useState(4.2);

  const autoBasket = useMemo(
    () => selectOptimalVentureBasket(allItems, 5),
    [allItems]
  );

  const isUsingAutoBasket = shortlistKeywords.length === 0;

  const activeTracks = useMemo(() => {
    if (shortlistKeywords.length === 0) return autoBasket;
    const kwSet = new Set(shortlistKeywords);
    const matched = allItems.filter((it) => kwSet.has(it.keyword));
    return matched.length > 0 ? matched : autoBasket;
  }, [allItems, shortlistKeywords, autoBasket]);

  const sim = useMemo(
    () =>
      simulateVenturePortfolio(activeTracks, {
        horizonMonths: Number(horizonMonths),
        devCostPerAppUsd,
        monthlyAsaBudgetUsd,
        targetSharePct,
        exitMultipleArr,
      }),
    [
      activeTracks,
      horizonMonths,
      devCostPerAppUsd,
      monthlyAsaBudgetUsd,
      targetSharePct,
      exitMultipleArr,
    ]
  );

  const icDeckMd = useMemo(
    () => buildPortfolioIcDeckMarkdown(sim, { exitMultipleArr }),
    [sim, exitMultipleArr]
  );

  const chartGeom = useMemo(() => {
    const tl: any[] = sim.timeline || [];
    if (!tl.length) return null;
    const W = 760;
    const H = 220;
    const padL = 58;
    const padR = 24;
    const padT = 18;
    const padB = 28;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;

    const maxMrr = Math.max(1000, ...tl.map((t) => t.net_mrr_usd));
    const barSlotW = innerW / tl.length;
    const barW = Math.min(28, barSlotW * 0.56);

    const yMrr = (v: number) =>
      padT + innerH - (Math.max(0, v) / maxMrr) * innerH;

    return { W, H, padL, padR, padT, padB, innerW, innerH, maxMrr, barSlotW, barW, yMrr, tl };
  }, [sim.timeline]);

  const copyIcDeck = async () => {
    await navigator.clipboard.writeText(icDeckMd);
    toast.success("已复制投委会 (IC / LP) 组合尽调备忘录 Markdown");
  };

  const downloadIcDeck = () => {
    const blob = new Blob([icDeckMd], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `shipfast-portfolio-ic-memo-${sim.app_count}-apps.md`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("已下载投委会立项组合投资备忘录 (.md)");
  };

  return (
    <div className="space-y-4">
      {/* Portfolio Header & Actions */}
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex size-7 items-center justify-center rounded-lg bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
                <Briefcase className="size-4" />
              </div>
              <h2 className="text-sm font-semibold tracking-tight">
                投委会立项组合沙盘 & 孵化基金资产配置器
              </h2>
              {isUsingAutoBasket ? (
                <Badge variant="emerald">AI 优选 5 包对冲组合</Badge>
              ) : (
                <Badge variant="blue">
                  自选立项池 ({shortlistKeywords.length} 条赛道)
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              按「每月并行交付 2 款原生工具 + Apple 15% 小微抽成 + ASA 精准获客复利」建模，实时测算现金流回正月份、稳态总 ARR 与并购退出回报倍数（MOIC）
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                const kws = autoBasket.map((b) => b.keyword);
                onSetShortlistKeywords(kws);
                toast.success(`已锁定 AI 跨品类最优 ${kws.length} 包立项组合`);
              }}
            >
              <Sparkles className="size-3.5 text-emerald-500" />
              填入 AI 黄金 5 包
            </Button>
            {!isUsingAutoBasket ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  onSetShortlistKeywords([]);
                  toast.info("已清空自选池，恢复展示 AI 默认示范组合");
                }}
              >
                <RotateCcw className="size-3.5" />
                重置组合
              </Button>
            ) : null}
            <Button variant="outline" size="sm" onClick={downloadIcDeck}>
              <Download className="size-3.5" />
              下载 IC 报告 (.md)
            </Button>
            <Button variant="emerald" size="sm" onClick={copyIcDeck}>
              <Copy className="size-3.5" />
              复制 LP 备忘录
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/25 bg-amber-500/[0.04] px-3 py-2 text-[11px] text-muted-foreground">
        <ProvenanceBadge tier="estimated" compact={false} />
        <span>本沙盘所有现金流曲线、回本月份、Net ARR 与并购退出回报倍数（MOIC）均为基于您下方滑块假设参数的<strong>财务漏斗推演模型</strong>，非苹果后台真实历史账单；标的选择由 <ProvenanceBadge tier="ai" /> 起量归因排除 D 级假蓝海后优选生成。</span>
      </div>

      {/* Top 4 Fund-Level Financial KPI Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="border-emerald-500/25 bg-emerald-500/5">
          <CardContent className="p-3.5 space-y-1">
            <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-muted-foreground">
              <span>M{sim.horizon_months} 组合稳态净年化 (Net ARR)</span>
              <ProvenanceBadge tier="estimated" />
            </div>
            <div className="font-mono text-xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
              {formatCompactUsd(sim.ending_net_arr_usd)}
              <span className="ml-1 text-xs font-normal text-muted-foreground">
                / 年
              </span>
            </div>
            <div className="text-[11px] text-muted-foreground tabular-nums">
              期末净月入 {formatCompactUsd(sim.ending_net_mrr_usd)}/月 · 共{" "}
              {sim.app_count} 款矩阵包
            </div>
          </CardContent>
        </Card>

        <Card className="border-violet-500/25 bg-violet-500/5">
          <CardContent className="p-3.5 space-y-1">
            <div className="text-[11px] font-medium text-muted-foreground">
              预估组合整体并购退出估值 ({exitMultipleArr.toFixed(1)}x)
            </div>
            <div className="font-mono text-xl font-bold text-violet-700 dark:text-violet-300 tabular-nums">
              {formatCompactUsd(sim.projected_exit_valuation_usd)}
            </div>
            <div className="text-[11px] text-muted-foreground tabular-nums">
              峰值风险本金回报倍数{" "}
              <strong className="text-foreground">{sim.moic_multiple}x MOIC</strong>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-3.5 space-y-1">
            <div className="text-[11px] font-medium text-muted-foreground">
              累计现金流回正节点 (Payback)
            </div>
            <div className="font-mono text-xl font-bold tabular-nums">
              {sim.breakeven_month ? `第 ${sim.breakeven_month} 个月` : "周期外"}
            </div>
            <div className="text-[11px] text-muted-foreground tabular-nums">
              最大资金占用峰值 {formatCompactUsd(sim.peak_capital_at_risk_usd)}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-3.5 space-y-1">
            <div className="text-[11px] font-medium text-muted-foreground">
              周期总净现金盈余 + 退出总价值
            </div>
            <div className="font-mono text-xl font-bold text-blue-700 dark:text-blue-400 tabular-nums">
              {formatCompactUsd(sim.total_value_created_usd)}
            </div>
            <div className="text-[11px] text-muted-foreground tabular-nums">
              含前期研发 {formatCompactUsd(sim.total_upfront_rd_usd)} + 累计买量{" "}
              {formatCompactUsd(sim.total_asa_spend_usd)}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Capital Allocator Controls + M1..M12/24 Compounding Waterfall SVG Chart */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <Card className="xl:col-span-4">
          <CardHeader className="pb-2.5">
            <div className="flex items-center justify-between">
              <CardTitle className="text-xs font-semibold">
                工作室资金与退出参数沙盘
              </CardTitle>
              <SegmentedTabs
                ariaLabel="测算周期"
                size="sm"
                items={HORIZON_ITEMS}
                value={horizonMonths}
                onValueChange={setHorizonMonths}
              />
            </div>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            <div className="space-y-1.5">
              <div className="flex justify-between">
                <span className="text-muted-foreground">
                  单款 AI 辅助研发成本 (R&D/包)
                </span>
                <strong className="font-mono tabular-nums">
                  {formatCompactUsd(devCostPerAppUsd)}
                </strong>
              </div>
              <Slider
                ariaLabel="单款研发成本"
                min={1000}
                max={20000}
                step={500}
                value={devCostPerAppUsd}
                onValueChange={setDevCostPerAppUsd}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between">
                <span className="text-muted-foreground">
                  组合每月 ASA 总买量预算
                </span>
                <strong className="font-mono tabular-nums">
                  {formatCompactUsd(monthlyAsaBudgetUsd)} / 月
                </strong>
              </div>
              <Slider
                ariaLabel="每月ASA买量预算"
                min={0}
                max={25000}
                step={500}
                value={monthlyAsaBudgetUsd}
                onValueChange={setMonthlyAsaBudgetUsd}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between">
                <span className="text-muted-foreground">
                  单赛道稳态自然 ASO 份额目标
                </span>
                <strong className="font-mono tabular-nums">
                  {targetSharePct}% 份额
                </strong>
              </div>
              <Slider
                ariaLabel="目标自然份额"
                min={2}
                max={20}
                step={1}
                value={targetSharePct}
                onValueChange={setTargetSharePct}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between">
                <span className="text-muted-foreground">
                  Micro-PE / Acquire.com 退出倍数
                </span>
                <strong className="font-mono tabular-nums">
                  {exitMultipleArr.toFixed(1)}x Net ARR
                </strong>
              </div>
              <Slider
                ariaLabel="并购退出ARR倍数"
                min={2.5}
                max={6.5}
                step={0.1}
                value={exitMultipleArr}
                onValueChange={setExitMultipleArr}
              />
            </div>
          </CardContent>
        </Card>

        <Card className="xl:col-span-8">
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-xs font-semibold flex items-center gap-1.5">
                <TrendingUp className="size-4 text-emerald-500" />
                M1–M{sim.horizon_months} 组合月度净收入 (Net MRR) 与买量成本复利爬坡图
              </CardTitle>
              <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <span className="size-2.5 rounded-xs bg-emerald-500" />
                  月度净收入 (Net MRR)
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="size-2.5 rounded-xs bg-amber-500/75" />
                  月度 ASA 买量支出
                </span>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {chartGeom ? (
              <div className="w-full overflow-x-auto">
                <svg
                  viewBox={`0 0 ${chartGeom.W} ${chartGeom.H}`}
                  className="w-full h-auto select-none"
                >
                  {[0, 0.5, 1].map((r, idx) => {
                    const val = Math.round(chartGeom.maxMrr * r);
                    const y = chartGeom.yMrr(val);
                    return (
                      <g key={idx}>
                        <line
                          x1={chartGeom.padL}
                          x2={chartGeom.W - chartGeom.padR}
                          y1={y}
                          y2={y}
                          stroke="currentColor"
                          className="text-border"
                          strokeDasharray="3 3"
                        />
                        <text
                          x={chartGeom.padL - 6}
                          y={y + 3.5}
                          textAnchor="end"
                          className="fill-muted-foreground font-mono text-[9.5px]"
                        >
                          {formatCompactUsd(val)}
                        </text>
                      </g>
                    );
                  })}

                  {chartGeom.tl.map((pt: any, i: number) => {
                    const cx =
                      chartGeom.padL +
                      i * chartGeom.barSlotW +
                      chartGeom.barSlotW / 2;
                    const mrrTop = chartGeom.yMrr(pt.net_mrr_usd);
                    const mrrH =
                      chartGeom.padT + chartGeom.innerH - mrrTop;
                    const asaTop = chartGeom.yMrr(pt.asa_spend_usd);
                    const asaH =
                      chartGeom.padT + chartGeom.innerH - asaTop;
                    const isBreakeven = sim.breakeven_month === pt.month;

                    return (
                      <g key={pt.month}>
                        {/* Net MRR bar */}
                        <rect
                          x={cx - chartGeom.barW / 2}
                          y={mrrTop}
                          width={chartGeom.barW}
                          height={Math.max(2, mrrH)}
                          rx="3"
                          className="fill-emerald-500/85"
                        />
                        {/* ASA Spend overlay marker */}
                        {pt.asa_spend_usd > 0 ? (
                          <rect
                            x={cx - chartGeom.barW / 2}
                            y={asaTop}
                            width={chartGeom.barW}
                            height={Math.min(3, Math.max(2, asaH))}
                            className="fill-amber-500"
                          />
                        ) : null}
                        {isBreakeven ? (
                          <text
                            x={cx}
                            y={Math.max(11, mrrTop - 5)}
                            textAnchor="middle"
                            className="fill-emerald-600 dark:fill-emerald-400 font-mono text-[9px] font-bold"
                          >
                            回正
                          </text>
                        ) : null}
                        <text
                          x={cx}
                          y={chartGeom.H - 8}
                          textAnchor="middle"
                          className="fill-muted-foreground font-mono text-[9.5px]"
                        >
                          {pt.label}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>

      {/* Portfolio Track Allocation Table */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border bg-muted/45 text-[11px] text-muted-foreground">
                <th className="py-2.5 pl-4 pr-2">入池孵化赛道</th>
                <th className="py-2.5 px-2.5">分类</th>
                <th className="py-2.5 px-2.5 text-center">上线排期</th>
                <th className="py-2.5 px-2.5 text-right">胜率分</th>
                <th className="py-2.5 px-2.5 text-right">推荐月均 ARPU</th>
                <th className="py-2.5 px-2.5 text-right">ASA 预估 CPT</th>
                <th className="py-2.5 px-2.5 text-right">期末净月入 (MRR)</th>
                <th className="py-2.5 px-2.5 text-right">单项并购估值贡献</th>
                <th className="py-2.5 pl-2 pr-4 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {sim.track_allocations.map((row: any) => (
                <tr
                  key={row.keyword}
                  onClick={() => onOpenDetail(row.keyword)}
                  className="cursor-pointer transition-colors hover:bg-accent/40"
                >
                  <td className="py-2.5 pl-4 pr-2 font-semibold">
                    {row.keyword}
                  </td>
                  <td className="py-2.5 px-2.5 text-muted-foreground">
                    {row.category}
                  </td>
                  <td className="py-2.5 px-2.5 text-center">
                    <Badge variant="secondary" className="font-mono text-[10px]">
                      {row.launch_month}
                    </Badge>
                  </td>
                  <td className="py-2.5 px-2.5 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                    {row.opportunity_score.toFixed(1)}
                  </td>
                  <td className="py-2.5 px-2.5 text-right font-mono tabular-nums">
                    ${row.arpu_monthly_usd}
                  </td>
                  <td className="py-2.5 px-2.5 text-right font-mono tabular-nums">
                    ${row.est_asa_cpt_usd}
                  </td>
                  <td className="py-2.5 px-2.5 text-right font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {formatCompactUsd(row.ending_net_mrr_usd)}/月
                  </td>
                  <td className="py-2.5 px-2.5 text-right font-mono font-bold tabular-nums">
                    {formatCompactUsd(row.implied_exit_val_usd)}
                  </td>
                  <td
                    className="py-2.5 pl-2 pr-4 text-right"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="inline-flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="xs"
                        title="打开独立深度报告与交付蓝图"
                        onClick={() => onOpenStandalone(row.keyword)}
                      >
                        <ArrowUpRight className="size-3.5" />
                      </Button>
                      {!isUsingAutoBasket ? (
                        <Button
                          variant="ghost"
                          size="xs"
                          title="移出立项池"
                          onClick={() =>
                            onSetShortlistKeywords(
                              shortlistKeywords.filter((k) => k !== row.keyword)
                            )
                          }
                        >
                          <Trash2 className="size-3.5 text-rose-500" />
                        </Button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
