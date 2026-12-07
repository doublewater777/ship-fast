import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  ExternalLink,
  Loader2,
  ShieldAlert,
  Sparkles,
  Target,
  TrendingUp,
} from "lucide-react";
import { ProvenanceBadge } from "@/components/data-provenance-badge";
import { TrackReplicabilityBanner } from "@/components/growth-attribution-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { SegmentedTabs } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import {
  formatCompactCount,
  formatCompactUsd,
} from "@/lib/revenue-estimator.js";

const SERIES_COLORS = [
  "#10b981", // #1 emerald
  "#3b82f6", // #2 blue
  "#8b5cf6", // #3 violet
  "#f59e0b", // #4 amber
  "#f43f5e", // #5 rose
];

const METRIC_MODES = [
  { value: "gain", label: "📈 窗口期新增评论攻防" },
  { value: "total", label: "🏔 累计评分数规模对比" },
  { value: "moat", label: "🛡 六维护城河与软肋矩阵" },
];

const WINDOW_ITEMS = [
  { value: "14", label: "14天" },
  { value: "30", label: "30天" },
  { value: "90", label: "90天" },
];

export interface TrackArenaPanelProps {
  keyword: string;
  onOpenAppTrajectory: (app: any) => void;
}

export function TrackArenaPanel({
  keyword,
  onOpenAppTrajectory,
}: TrackArenaPanelProps) {
  const [days, setDays] = useState("30");
  const [metricMode, setMetricMode] = useState("gain");
  const [arena, setArena] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [hiddenIds, setHiddenIds] = useState<Record<string, boolean>>({});
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const loadArena = useCallback(async () => {
    if (!keyword) return;
    setLoading(true);
    try {
      const res = await fetch(
        `/api/track-arena?keyword=${encodeURIComponent(keyword)}&days=${days}`
      );
      if (res.ok) {
        setArena(await res.json());
      }
    } finally {
      setLoading(false);
    }
  }, [keyword, days]);

  useEffect(() => {
    setHiddenIds({});
    setHoverIdx(null);
    loadArena();
  }, [loadArena]);

  const competitors: any[] = arena?.competitors || [];
  const dateAxis: string[] = arena?.date_axis || [];

  const visibleComps = useMemo(
    () => competitors.filter((c) => !hiddenIds[c.app_id]),
    [competitors, hiddenIds]
  );

  const chartGeometry = useMemo(() => {
    const W = 720;
    const H = 235;
    const padL = 52;
    const padR = 20;
    const padT = 18;
    const padB = 30;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;

    if (!dateAxis.length || !visibleComps.length) {
      return null;
    }

    let maxVal = 10;
    let minVal = 0;

    if (metricMode === "total") {
      const allTotals: number[] = [];
      for (const c of visibleComps) {
        for (const pt of c.series || []) {
          allTotals.push(Number(pt.rating_count || 0));
        }
      }
      maxVal = Math.max(20, ...allTotals);
      minVal = Math.max(0, Math.floor(Math.min(...allTotals) * 0.92));
      if (maxVal <= minVal) maxVal = minVal + 10;
    } else {
      const allGains: number[] = [];
      for (const c of visibleComps) {
        for (const pt of c.series || []) {
          allGains.push(Number(pt.rating_gain_from_start || 0));
        }
      }
      maxVal = Math.max(5, ...allGains);
      minVal = 0;
    }

    const xAt = (idx: number) =>
      dateAxis.length <= 1
        ? padL + innerW / 2
        : padL + (idx / (dateAxis.length - 1)) * innerW;

    const yAt = (val: number) =>
      padT + innerH - ((val - minVal) / Math.max(1, maxVal - minVal)) * innerH;

    const lines = competitors.map((c, cIdx) => {
      const color = SERIES_COLORS[cIdx % SERIES_COLORS.length];
      if (hiddenIds[c.app_id]) {
        return { comp: c, color, hidden: true, path: "", points: [] };
      }
      const pts = (c.series || []).map((pt: any, idx: number) => {
        const rawV =
          metricMode === "total"
            ? Number(pt.rating_count || 0)
            : Number(pt.rating_gain_from_start || 0);
        return {
          idx,
          date: pt.date,
          val: rawV,
          x: xAt(idx),
          y: yAt(rawV),
          is_modeled: pt.is_modeled,
        };
      });
      const path = pts
        .map((p: any, i: number) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
        .join(" ");
      return { comp: c, color, hidden: false, path, points: pts };
    });

    const yTicks = [0, 0.5, 1].map((t) => {
      const v = Math.round(minVal + (maxVal - minVal) * t);
      return { val: v, y: yAt(v) };
    });

    return { W, H, padL, padR, padT, padB, innerW, innerH, xAt, lines, yTicks };
  }, [dateAxis, visibleComps, competitors, hiddenIds, metricMode]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-14 text-muted-foreground">
        <Loader2 className="size-5 animate-spin" />
      </div>
    );
  }

  if (!arena || competitors.length === 0) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-xs text-muted-foreground">
          当前赛道暂无足够的前排竞品数据用于同屏攻防对比。
        </CardContent>
      </Card>
    );
  }

  const conc = arena.concentration || {};
  const activeIdx =
    hoverIdx !== null && hoverIdx < dateAxis.length
      ? hoverIdx
      : dateAxis.length - 1;
  const activeDate = dateAxis[activeIdx] || arena.window_end;

  return (
    <div className="space-y-3.5">
      {arena.replicability ? (
        <TrackReplicabilityBanner replicability={arena.replicability} />
      ) : null}
      {/* HHI Market Concentration & #1 Snipe Target Banner */}
      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
        <div className="rounded-xl border border-border bg-muted/30 p-3 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5 font-medium">
              赛道垄断度指数 (HHI)
              <ProvenanceBadge tier="estimated" hint="基于模型测算的 Top-5 竞品营收/下载份额平方和计算" />
            </span>
            <span className="font-mono font-bold text-foreground tabular-nums">
              HHI {conc.hhi_index || 0} · 榜首占 {conc.top1_revenue_share_pct || 0}%
            </span>
          </div>
          <div className="text-xs font-semibold">{conc.structure_label}</div>
          {/* Stacked Share Bar */}
          <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted">
            {competitors.map((c, idx) => (
              <div
                key={c.app_id}
                style={{
                  width: `${Math.max(4, Number(c.market_share_pct || 0))}%`,
                  backgroundColor: SERIES_COLORS[idx % SERIES_COLORS.length],
                }}
                title={`#${c.rank} ${c.name}: ${c.market_share_pct}% 份额`}
              />
            ))}
          </div>
        </div>

        {conc.primary_snipe_target ? (
          <div className="rounded-xl border border-rose-500/25 bg-rose-500/6 p-3 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1 text-[11px] font-medium text-rose-600 dark:text-rose-400">
                <Target className="size-3.5" />
                AI 锁定头号侧翼截胡靶子
              </span>
              <Badge variant="rose" className="font-mono text-[10px]">
                脆弱度 {conc.primary_snipe_target.vulnerability}/100
              </Badge>
            </div>
            <div className="flex items-center justify-between gap-2">
              <div className="truncate text-xs font-semibold">
                #{conc.primary_snipe_target.rank}{" "}
                {conc.primary_snipe_target.name}
                {conc.primary_snipe_target.total_monthly_revenue_mid > 0
                  ? ` (${formatCompactUsd(conc.primary_snipe_target.total_monthly_revenue_mid)}/月)`
                  : ""}
              </div>
              <Button
                variant="outline"
                size="xs"
                onClick={() => {
                  const found = competitors.find(
                    (x) => x.app_id === conc.primary_snipe_target.app_id
                  );
                  if (found) onOpenAppTrajectory(found);
                }}
              >
                <Activity className="size-3 text-emerald-500" />
                透视靶子
              </Button>
            </div>
            <div className="truncate text-[11px] text-muted-foreground">
              突破口：{conc.primary_snipe_target.reason}
            </div>
          </div>
        ) : null}
      </div>

      {/* Mode & Window Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedTabs
          ariaLabel="Top5竞品对比维度"
          size="sm"
          items={METRIC_MODES}
          value={metricMode}
          onValueChange={setMetricMode}
        />
        <div className="flex items-center gap-2">
          {arena.uses_velocity_backcast ? (
            <Badge variant="amber" className="text-[10px]">
              含 L4 评论增速回推基准线
            </Badge>
          ) : (
            <Badge variant="emerald" className="text-[10px]">
              D1 实测多截面快照
            </Badge>
          )}
          <SegmentedTabs
            ariaLabel="对比时间窗口"
            size="sm"
            items={WINDOW_ITEMS}
            value={days}
            onValueChange={setDays}
          />
        </div>
      </div>

      {metricMode !== "moat" ? (
        <Card>
          <CardContent className="p-3.5 space-y-3">
            {/* Interactive Legend Pills */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {competitors.map((c, idx) => {
                  const color = SERIES_COLORS[idx % SERIES_COLORS.length];
                  const isHidden = Boolean(hiddenIds[c.app_id]);
                  const ptAtDate = (c.series || [])[activeIdx];
                  const valText =
                    metricMode === "total"
                      ? formatCompactCount(ptAtDate?.rating_count || c.rating_count)
                      : `+${formatCompactCount(ptAtDate?.rating_gain_from_start || 0)}`;
                  return (
                    <button
                      key={c.app_id}
                      type="button"
                      onClick={() =>
                        setHiddenIds((prev) => ({
                          ...prev,
                          [c.app_id]: !prev[c.app_id],
                        }))
                      }
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] transition-opacity cursor-pointer",
                        isHidden
                          ? "border-border/50 bg-muted/30 opacity-45 line-through"
                          : "border-border bg-card shadow-2xs"
                      )}
                    >
                      <span
                        className="size-2 rounded-full shrink-0"
                        style={{ backgroundColor: color }}
                      />
                      <span className="max-w-[115px] truncate font-medium">
                        #{c.rank} {c.name}
                      </span>
                      <span className="font-mono text-[10.5px] font-bold tabular-nums text-muted-foreground">
                        {valText}
                      </span>
                    </button>
                  );
                })}
              </div>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                截面：{activeDate}
              </span>
            </div>

            {/* Multi-Series SVG Chart */}
            {chartGeometry ? (
              <div className="w-full overflow-x-auto">
                <svg
                  viewBox={`0 0 ${chartGeometry.W} ${chartGeometry.H}`}
                  className="w-full h-auto select-none"
                  onMouseLeave={() => setHoverIdx(null)}
                >
                  {chartGeometry.yTicks.map((t, i) => (
                    <g key={i}>
                      <line
                        x1={chartGeometry.padL}
                        x2={chartGeometry.W - chartGeometry.padR}
                        y1={t.y}
                        y2={t.y}
                        stroke="currentColor"
                        className="text-border"
                        strokeDasharray="3 3"
                        strokeWidth="1"
                      />
                      <text
                        x={chartGeometry.padL - 6}
                        y={t.y + 3.5}
                        textAnchor="end"
                        className="fill-muted-foreground font-mono text-[9.5px]"
                      >
                        {metricMode === "gain" && t.val > 0
                          ? `+${formatCompactCount(t.val)}`
                          : formatCompactCount(t.val)}
                      </text>
                    </g>
                  ))}

                  {/* Hover vertical crosshair */}
                  {dateAxis.length > 0 ? (
                    <line
                      x1={chartGeometry.xAt(activeIdx)}
                      x2={chartGeometry.xAt(activeIdx)}
                      y1={chartGeometry.padT}
                      y2={chartGeometry.H - chartGeometry.padB}
                      stroke="currentColor"
                      className="text-foreground/25"
                      strokeDasharray="2 2"
                    />
                  ) : null}

                  {/* Competitor Lines */}
                  {chartGeometry.lines.map((ln) =>
                    ln.hidden ? null : (
                      <g key={ln.comp.app_id}>
                        <path
                          d={ln.path}
                          fill="none"
                          stroke={ln.color}
                          strokeWidth="2.2"
                          strokeDasharray={
                            arena.uses_velocity_backcast ? "5 3" : undefined
                          }
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        {ln.points.map((pt: any) => (
                          <circle
                            key={pt.idx}
                            cx={pt.x}
                            cy={pt.y}
                            r={pt.idx === activeIdx ? 4.2 : 2.5}
                            fill={ln.color}
                            className="transition-all"
                          />
                        ))}
                      </g>
                    )
                  )}

                  {/* Date X-axis labels & invisible hover columns */}
                  {dateAxis.map((d, idx) => {
                    const x = chartGeometry.xAt(idx);
                    const showLabel =
                      idx === 0 ||
                      idx === dateAxis.length - 1 ||
                      idx === Math.floor(dateAxis.length / 2);
                    const colW =
                      chartGeometry.innerW / Math.max(1, dateAxis.length);
                    return (
                      <g key={d}>
                        {showLabel ? (
                          <text
                            x={x}
                            y={chartGeometry.H - 8}
                            textAnchor={
                              idx === 0
                                ? "start"
                                : idx === dateAxis.length - 1
                                  ? "end"
                                  : "middle"
                            }
                            className="fill-muted-foreground font-mono text-[9.5px]"
                          >
                            {d.slice(5)}
                          </text>
                        ) : null}
                        <rect
                          x={x - colW / 2}
                          y={chartGeometry.padT}
                          width={colW}
                          height={chartGeometry.innerH}
                          fill="transparent"
                          className="cursor-crosshair"
                          onMouseEnter={() => setHoverIdx(idx)}
                        />
                      </g>
                    );
                  })}
                </svg>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {/* 6-Axis Moat & Vulnerability Matrix Table (always shown in 'moat' or compactly below) */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border bg-muted/45 text-[10.5px] font-medium text-muted-foreground">
                <th className="py-2 pl-3.5 pr-2">Top-5 竞品</th>
                <th className="py-2 px-2 text-right">份额 / 月总收入</th>
                <th className="py-2 px-2 text-right">日均增评</th>
                <th className="py-2 px-2 text-center">口碑健康</th>
                <th className="py-2 px-2 text-center">迭代鲜度</th>
                <th className="py-2 px-2 text-center">语系覆盖</th>
                <th className="py-2 px-2 text-center">🎯 可截胡脆弱度</th>
                <th className="py-2 pl-2 pr-3.5 text-right">单品透视</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {competitors.map((c, idx) => {
                const color = SERIES_COLORS[idx % SERIES_COLORS.length];
                const vuln = Number(c.moat?.vulnerability || 0);
                return (
                  <tr
                    key={c.app_id}
                    onClick={() => onOpenAppTrajectory(c)}
                    className="cursor-pointer transition-colors hover:bg-accent/45"
                  >
                    <td className="py-2 pl-3.5 pr-2 max-w-[190px]">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="size-2 shrink-0 rounded-full"
                          style={{ backgroundColor: color }}
                        />
                        {c.icon_url_100 ? (
                          <img
                            src={c.icon_url_100}
                            alt=""
                            loading="lazy"
                            className="size-6 shrink-0 rounded-md border border-border/60 object-cover"
                          />
                        ) : null}
                        <div className="min-w-0">
                          <div className="truncate font-semibold">
                            #{c.rank} {c.name}
                          </div>
                          <div className="truncate text-[10px] text-muted-foreground tabular-nums">
                            {c.rating ?? "-"}★ ({formatCompactCount(c.rating_count)}) · 更新{" "}
                            {c.days_since_update ?? "-"}d前
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="py-2 px-2 text-right font-mono tabular-nums">
                      <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                        {c.revenue_estimate?.total_monthly_revenue_mid > 0
                          ? formatCompactUsd(c.revenue_estimate.total_monthly_revenue_mid)
                          : "-"}
                      </div>
                      <div className="text-[10px] text-muted-foreground">
                        占 {c.market_share_pct || 0}%
                      </div>
                    </td>

                    <td className="py-2 px-2 text-right font-mono tabular-nums">
                      <span className="font-medium">
                        +{c.daily_rating_velocity || 0}/d
                      </span>
                    </td>

                    <td className="py-2 px-2 text-center font-mono text-[11px] tabular-nums">
                      {c.moat?.reputation ?? "-"}
                    </td>

                    <td className="py-2 px-2 text-center font-mono text-[11px] tabular-nums">
                      {c.moat?.freshness ?? "-"}
                    </td>

                    <td className="py-2 px-2 text-center font-mono text-[11px] tabular-nums">
                      {c.moat?.localization ?? "-"}%
                    </td>

                    <td className="py-2 px-2">
                      <div className="flex items-center justify-center gap-1.5">
                        <Badge
                          variant={
                            vuln >= 55
                              ? "rose"
                              : vuln >= 38
                                ? "amber"
                                : "secondary"
                          }
                          className="font-mono text-[10px] tabular-nums"
                        >
                          {vuln}/100
                        </Badge>
                      </div>
                    </td>

                    <td
                      className="py-2 pl-2 pr-3.5 text-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={() => onOpenAppTrajectory(c)}
                      >
                        <Activity className="size-3 text-emerald-500" />
                        双轴曲线
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
