import React from "react";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Camera,
  ExternalLink,
  Radar,
} from "lucide-react";
import { ProvenanceDot } from "@/components/data-provenance-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { TableSkeleton } from "@/components/ui/skeleton";
import { TrendSparkline } from "@/components/ui/sparkline";
import { SegmentedTabs } from "@/components/ui/tabs";
import {
  formatCompactCount,
  formatCompactUsd,
} from "@/lib/revenue-estimator.js";
import { cn } from "@/lib/utils";

const MOVER_WINDOW_ITEMS = [
  { value: "7", label: "近 7 天" },
  { value: "14", label: "近 14 天" },
  { value: "30", label: "近 30 天" },
];

const MOVER_ALERT_ITEMS = [
  { value: "ALL", label: "全部异动" },
  { value: "rating_surge", label: "评论激增" },
  { value: "chart_jump", label: "榜单跃升" },
  { value: "new_rocket", label: "新包起量" },
  { value: "aso_jump", label: "搜词跃迁" },
];

const ANOMALY_TYPE_TABS = [
  { value: "ALL", label: "全部预警" },
  { value: "PRICE_CHANGE", label: "竞品改价" },
  { value: "DARK_HORSE_BREAKOUT", label: "黑马破圈" },
  { value: "REVIEW_CRASH_SPIKE", label: "差评雪崩" },
];

const ANOMALY_TYPE_META: Record<
  string,
  { label: string; variant: "amber" | "emerald" | "rose" | "blue" }
> = {
  PRICE_CHANGE: { label: "付费墙改价", variant: "amber" },
  DARK_HORSE_BREAKOUT: { label: "黑马破圈", variant: "emerald" },
  REVIEW_CRASH_SPIKE: { label: "差评激增", variant: "rose" },
};

const MOVER_ALERT_META: Record<
  string,
  {
    text: string;
    variant: "emerald" | "violet" | "blue" | "amber" | "secondary";
  }
> = {
  rating_surge: { text: "评论激增", variant: "emerald" },
  chart_jump: { text: "榜单跃升", variant: "violet" },
  new_rocket: { text: "新包起量", variant: "blue" },
  aso_jump: { text: "搜词跃迁", variant: "amber" },
};

function scoreColorClass(score: number) {
  if (score >= 70)
    return "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30";
  if (score >= 55)
    return "bg-blue-500/12 text-blue-700 dark:text-blue-300 border-blue-500/30";
  return "bg-secondary text-foreground border-border";
}

function formatChartFeedShort(rawType?: string | null) {
  if (!rawType) return "榜单";
  const parts = String(rawType).split(":");
  const genre = parts[0] || "";
  const feed = parts[1] || parts[0] || "";
  const feedCn = feed.includes("grossing")
    ? "畅销榜"
    : feed.includes("paid")
      ? "付费榜"
      : "免费榜";
  return genre && genre !== feed ? `${genre}·${feedCn}` : feedCn;
}

export interface MoversRadarViewProps {
  category: string;
  moverDays: string;
  onMoverDaysChange: (v: string) => void;
  moverAlert: string;
  onMoverAlertChange: (v: string) => void;
  anomalyFilter: string;
  onAnomalyFilterChange: (v: string) => void;
  moversData: { telemetry: any; items: any[] };
  anomaliesData: { summary: any; items: any[] };
  loading: boolean;
  capturingSnapshots: boolean;
  onCaptureSnapshots: () => void;
  onResetFilters: () => void;
  onSelectApp: (app: any) => void;
  onOpenTrackDossier: (keyword: string) => void;
  onOpenStandaloneTrack: (keyword: string) => void;
}

export function MoversRadarView({
  category,
  moverDays,
  onMoverDaysChange,
  moverAlert,
  onMoverAlertChange,
  anomalyFilter,
  onAnomalyFilterChange,
  moversData,
  anomaliesData,
  loading,
  capturingSnapshots,
  onCaptureSnapshots,
  onResetFilters,
  onSelectApp,
  onOpenTrackDossier,
  onOpenStandaloneTrack,
}: MoversRadarViewProps) {
  const snapTelemetry = moversData.telemetry;

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex size-7 items-center justify-center rounded-lg bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
                <Activity className="size-4" />
              </div>
              <h2 className="text-sm font-semibold tracking-tight">
                竞品 7–30 天异动飙升监控
              </h2>
              <Badge variant="emerald" className="text-[10px]">
                <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
                LIVE
              </Badge>
              {category !== "ALL" ? <Badge variant="blue">{category}</Badge> : null}
            </div>
            <p className="text-xs text-muted-foreground">
              基于多日截面追踪付费墙改价、黑马破圈与差评雪崩；点击任意竞品打开 360° 双轴趋势图与 L5 内购拆解
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {snapTelemetry ? (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <Badge variant="secondary" className="font-mono tabular-nums">
                  {snapTelemetry.earliest_date || "--"} →{" "}
                  {snapTelemetry.latest_date || "--"}
                </Badge>
                <Badge variant="outline" className="font-mono tabular-nums">
                  {snapTelemetry.distinct_dates || 0} 天 ·{" "}
                  {formatCompactCount(snapTelemetry.total_snapshot_rows || 0)} 条快照
                </Badge>
                <Badge
                  variant={
                    Number(snapTelemetry.multi_day_valid_rating_apps ?? 0) > 0
                      ? "emerald"
                      : "amber"
                  }
                  title={snapTelemetry.time_series_maturity?.note || ""}
                  className="font-mono tabular-nums"
                >
                  多日有效{" "}
                  {snapTelemetry.multi_day_valid_rating_apps ??
                    snapTelemetry.multi_point_valid_rating_apps ??
                    0}{" "}
                  款
                  {snapTelemetry.valid_rating_coverage_pct !== undefined
                    ? ` (${snapTelemetry.valid_rating_coverage_pct}%)`
                    : ""}
                </Badge>
              </div>
            ) : null}

            <Button
              size="sm"
              variant="emerald"
              loading={capturingSnapshots}
              onClick={onCaptureSnapshots}
            >
              <Camera className="size-3.5" />
              采集今日快照
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* P2 3-Engine Anomaly Stream */}
      {anomaliesData.items.length > 0 || anomalyFilter !== "ALL" ? (
        <Card className="border-amber-500/25 bg-amber-500/[0.025]">
          <CardContent className="p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="size-4 text-amber-500" />
                <span className="text-xs font-semibold">
                  三引擎实时异动预警流
                </span>
                <Badge variant="amber" className="font-mono text-[10px]">
                  {anomaliesData.items.length} 条
                </Badge>
              </div>
              <SegmentedTabs
                ariaLabel="三引擎异动类型过滤"
                size="sm"
                items={ANOMALY_TYPE_TABS}
                value={anomalyFilter}
                onValueChange={onAnomalyFilterChange}
              />
            </div>

            {anomaliesData.items.length === 0 ? (
              <div className="py-3 text-xs text-muted-foreground">
                当前异动子类型暂无告警记录，可切换至「全部预警」。
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
                {anomaliesData.items.slice(0, 6).map((anom: any) => {
                  const meta = ANOMALY_TYPE_META[anom.anomaly_type] || {
                    label: anom.anomaly_type,
                    variant: "blue" as const,
                  };
                  return (
                    <div
                      key={anom.anomaly_id}
                      onClick={() =>
                        onSelectApp({
                          app_id: anom.app_id,
                          name: anom.app_name,
                          icon_url_100: anom.icon_url_100,
                          store_url: anom.store_url,
                          rating: anom.rating,
                          rating_count: anom.rating_count,
                        })
                      }
                      className="flex items-start gap-2.5 rounded-xl border border-border/80 bg-card/90 p-2.5 text-xs transition-all hover:border-emerald-500/40 hover:bg-accent/40 cursor-pointer"
                    >
                      {anom.icon_url_100 ? (
                        <img
                          src={anom.icon_url_100}
                          alt=""
                          className="size-9 shrink-0 rounded-lg border border-border/70 object-cover"
                          loading="lazy"
                        />
                      ) : null}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <Badge
                            variant={meta.variant}
                            className="px-1.5 py-0 text-[9.5px]"
                          >
                            {meta.label}
                          </Badge>
                          <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                            {anom.detected_date}
                          </span>
                        </div>
                        <div className="truncate font-semibold text-foreground">
                          {anom.app_name || `App #${anom.app_id}`}
                        </div>
                        <div className="line-clamp-1 text-[11px] text-muted-foreground">
                          {anom.headline}
                        </div>
                        {anom.primary_keyword ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenTrackDossier(anom.primary_keyword);
                            }}
                            className="inline-flex items-center gap-1 font-mono text-[10px] text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
                          >
                            #{anom.primary_keyword}
                            {anom.asa_popularity
                              ? ` · SP ${anom.asa_popularity}`
                              : ""}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <SegmentedTabs
          ariaLabel="异动预警类型筛选"
          items={MOVER_ALERT_ITEMS}
          value={moverAlert}
          onValueChange={onMoverAlertChange}
        />

        <div className="flex flex-wrap items-center gap-2.5">
          <SegmentedTabs
            ariaLabel="监控时间跨度"
            size="sm"
            items={MOVER_WINDOW_ITEMS}
            value={moverDays}
            onValueChange={onMoverDaysChange}
          />
          <span className="text-xs text-muted-foreground">
            命中{" "}
            <strong className="font-mono text-foreground tabular-nums">
              {moversData.items.length}
            </strong>{" "}
            款
          </span>
        </div>
      </div>

      {loading ? (
        <TableSkeleton rows={8} />
      ) : moversData.items.length === 0 ? (
        <Card>
          <CardContent className="py-14 text-center space-y-3">
            <div className="mx-auto flex size-10 items-center justify-center rounded-xl bg-muted text-muted-foreground">
              <Radar className="size-5" />
            </div>
            <div className="text-sm font-semibold">
              当前异动筛选条件下暂无命中竞品
            </div>
            <p className="text-xs text-muted-foreground">
              可切换至「全部异动」或点击「采集今日快照」写入最新时间截面。
            </p>
            <div className="flex justify-center gap-2">
              <Button variant="outline" size="sm" onClick={onResetFilters}>
                查看全部异动
              </Button>
              <Button
                size="sm"
                variant="emerald"
                loading={capturingSnapshots}
                onClick={onCaptureSnapshots}
              >
                <Camera className="size-3.5" />
                采集今日快照
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Mobile-Native Movers Card List (Zero Horizontal Scroll) */}
          <div className="space-y-2.5 md:hidden">
            {moversData.items.map((m: any, idx: number) => {
              const surge = Number(m.surge_score || 0);
              const alerts: string[] = m.alerts || [];
              const rev = m.revenue_estimate;

              return (
                <Card
                  key={`mob-${m.app_id}`}
                  onClick={() => onSelectApp(m)}
                  className="overflow-hidden cursor-pointer active:scale-[0.995] transition-transform"
                >
                  <CardContent className="p-3.5 space-y-2.5">
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        {m.icon_url_100 ? (
                          <img
                            src={m.icon_url_100}
                            loading="lazy"
                            alt=""
                            className="size-10 shrink-0 rounded-xl border border-border/70 object-cover"
                          />
                        ) : null}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[10.5px] text-muted-foreground">
                              #{idx + 1}
                            </span>
                            <span className="truncate text-sm font-semibold text-foreground">
                              {m.name}
                            </span>
                          </div>
                          <div className="truncate text-[11px] text-muted-foreground tabular-nums">
                            {m.primary_genre || "App"} ·{" "}
                            {m.seller_name || "未知开发者"}
                          </div>
                        </div>
                      </div>
                      <span
                        className={cn(
                          "shrink-0 rounded-lg border px-2 py-1 font-mono text-xs font-bold tabular-nums",
                          scoreColorClass(surge)
                        )}
                      >
                        {surge.toFixed(1)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {alerts.map((ak) => {
                        const meta = MOVER_ALERT_META[ak] || {
                          text: ak,
                          variant: "secondary" as const,
                        };
                        return (
                          <Badge
                            key={ak}
                            variant={meta.variant}
                            className="px-1.5 py-0 text-[10px]"
                          >
                            {meta.text}
                          </Badge>
                        );
                      })}
                      {m.rating_delta !== null && m.rating_delta > 0 ? (
                        <Badge
                          variant="emerald"
                          className="font-mono text-[10px]"
                        >
                          +{formatCompactCount(m.rating_delta)} 评
                        </Badge>
                      ) : null}
                      {rev && rev.total_monthly_revenue_mid > 0 ? (
                        <Badge
                          variant="outline"
                          className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400"
                        >
                          {formatCompactUsd(rev.total_monthly_revenue_low)}–
                          {formatCompactUsd(rev.total_monthly_revenue_high)}/m
                        </Badge>
                      ) : null}
                    </div>

                    <div
                      className="flex items-center justify-between gap-2 border-t border-border/60 pt-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <TrendSparkline
                        points={m.sparkline || []}
                        velocityFallback={Number(m.daily_rating_velocity || 0)}
                      />
                      <div className="flex items-center gap-1.5">
                        <Button
                          variant="secondary"
                          size="xs"
                          onClick={() => onSelectApp(m)}
                        >
                          360°拆解
                        </Button>
                        {m.top_keyword ? (
                          <Button
                            variant="outline"
                            size="xs"
                            onClick={() => onOpenTrackDossier(m.top_keyword)}
                          >
                            <span className="max-w-[90px] truncate">
                              #{m.top_keyword}
                            </span>
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          <Card className="hidden md:block overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border bg-muted/45 text-[11px] font-medium text-muted-foreground">
                  <th className="py-2.5 pl-4 pr-2 w-10">#</th>
                  <th className="py-2.5 px-2.5">
                    <span className="inline-flex items-center gap-1.5">
                      <ProvenanceDot tier="official" />
                      异动竞品 & 厂牌
                    </span>
                  </th>
                  <th className="py-2.5 px-2.5 w-28">
                    <span className="inline-flex items-center gap-1.5">
                      <ProvenanceDot tier="ai" />
                      飙升指数
                    </span>
                  </th>
                  <th className="py-2.5 px-2.5">异动信号</th>
                  <th className="py-2.5 px-2.5 text-right">评分增量 & 日速</th>
                  <th className="py-2.5 px-2.5">榜单 & 搜词跃迁</th>
                  <th className="py-2.5 px-2.5 text-right">趋势曲线</th>
                  <th className="py-2.5 px-2.5 text-right">
                    <span className="inline-flex items-center gap-1.5 justify-end">
                      <ProvenanceDot tier="estimated" />
                      估算总月收入
                    </span>
                  </th>
                  <th className="py-2.5 pl-2 pr-4 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/55">
                {moversData.items.map((m: any, idx: number) => {
                  const surge = Number(m.surge_score || 0);
                  const alerts: string[] = m.alerts || [];
                  const rev = m.revenue_estimate;

                  return (
                    <tr
                      key={m.app_id}
                      onClick={() => onSelectApp(m)}
                      title="点击弹出 360° 评分数、榜单名次、L5 内购与发版双轴趋势图"
                      className="group cursor-pointer transition-colors hover:bg-accent/45"
                    >
                      <td className="py-2.5 pl-4 pr-2 font-mono text-[11px] text-muted-foreground tabular-nums">
                        {idx + 1}
                      </td>

                      <td className="py-2.5 px-2.5 max-w-[260px]">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {m.icon_url_100 ? (
                            <img
                              src={m.icon_url_100}
                              loading="lazy"
                              alt=""
                              className="size-8 shrink-0 rounded-lg border border-border/70 object-cover"
                            />
                          ) : null}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1">
                              <a
                                href={m.store_url || "#"}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="truncate font-semibold text-foreground hover:text-blue-600 hover:underline dark:hover:text-blue-400"
                              >
                                {m.name}
                              </a>
                              <ExternalLink className="size-3 shrink-0 text-muted-foreground opacity-60" />
                            </div>
                            <div className="truncate text-[10.5px] text-muted-foreground tabular-nums">
                              {m.primary_genre || "App"} ·{" "}
                              {m.seller_name || "未知开发者"}
                              {m.age_days !== null && m.age_days !== undefined
                                ? ` · 上线 ${m.age_days}d`
                                : ""}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-2.5 px-2.5">
                        <div className="flex items-center gap-2">
                          <span
                            className={cn(
                              "inline-flex w-10 justify-center rounded-md border px-1 py-0.5 font-mono text-[11px] font-bold tabular-nums",
                              scoreColorClass(surge)
                            )}
                          >
                            {surge.toFixed(1)}
                          </span>
                          <div className="w-11 hidden sm:block">
                            <Progress
                              value={surge}
                              max={100}
                              indicatorClassName={
                                surge >= 70
                                  ? "bg-emerald-500"
                                  : surge >= 50
                                    ? "bg-blue-500"
                                    : "bg-amber-500"
                              }
                            />
                          </div>
                        </div>
                      </td>

                      <td className="py-2.5 px-2.5">
                        <div className="flex flex-wrap gap-1">
                          {alerts.map((ak) => {
                            const meta = MOVER_ALERT_META[ak] || {
                              text: ak,
                              variant: "secondary" as const,
                            };
                            return (
                              <Badge
                                key={ak}
                                variant={meta.variant}
                                className="px-1.5 py-0 text-[10px]"
                              >
                                {meta.text}
                              </Badge>
                            );
                          })}
                        </div>
                      </td>

                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums">
                        {m.rating_delta !== null && m.rating_delta > 0 ? (
                          <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                            +{formatCompactCount(m.rating_delta)} 评
                            {m.rating_growth_pct > 0
                              ? ` (+${m.rating_growth_pct}%)`
                              : ""}
                          </div>
                        ) : (
                          <div className="font-medium text-foreground">
                            {m.rating ?? "-"}★ (
                            {formatCompactCount(m.rating_count || 0)})
                          </div>
                        )}
                        <div className="text-[10.5px] text-muted-foreground">
                          {m.daily_rating_velocity !== null &&
                          m.daily_rating_velocity !== undefined
                            ? `日均 +${m.daily_rating_velocity}/天`
                            : "待累积跨日评分"}
                        </div>
                      </td>

                      <td className="py-2.5 px-2.5 font-mono text-[11px] tabular-nums">
                        <div className="space-y-0.5">
                          {m.is_new_chart_entry && m.best_chart_rank ? (
                            <div className="font-semibold text-violet-600 dark:text-violet-400">
                              新晋冲榜 #{m.best_chart_rank}
                            </div>
                          ) : m.chart_rank_delta > 0 && m.best_chart_rank ? (
                            <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                              ▲ +{m.chart_rank_delta} (#{m.best_chart_rank})
                            </div>
                          ) : m.best_chart_rank ? (
                            <div className="text-foreground">
                              {formatChartFeedShort(m.best_chart_type)} #
                              {m.best_chart_rank}
                            </div>
                          ) : (
                            <div className="text-muted-foreground">未进 Top 50</div>
                          )}

                          {m.search_rank_delta > 0 ? (
                            <div className="text-[10px] text-amber-600 dark:text-amber-400">
                              搜词 ▲ +{m.search_rank_delta} (#{m.best_search_rank})
                            </div>
                          ) : m.best_search_rank ? (
                            <div className="text-[10px] text-muted-foreground">
                              核心词位 #{m.best_search_rank}
                            </div>
                          ) : null}
                        </div>
                      </td>

                      <td className="py-2.5 px-2.5 text-right">
                        <TrendSparkline
                          points={m.sparkline || []}
                          velocityFallback={Number(m.daily_rating_velocity || 0)}
                        />
                      </td>

                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums">
                        {rev && rev.total_monthly_revenue_mid > 0 ? (
                          <div>
                            <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                              {formatCompactUsd(rev.total_monthly_revenue_low)}–
                              {formatCompactUsd(rev.total_monthly_revenue_high)}
                            </div>
                            <div className="text-[10px] text-muted-foreground">
                              {rev.subscription_mrr_mid > 0
                                ? `纯订 ${formatCompactUsd(rev.subscription_mrr_mid)} · `
                                : "买断 · "}
                              {formatCompactCount(rev.monthly_downloads_mid)} 下载
                            </div>
                          </div>
                        ) : (
                          <span className="text-[11px] text-muted-foreground">
                            {rev?.monthly_downloads_mid > 0
                              ? `${formatCompactCount(rev.monthly_downloads_mid)} 下载`
                              : "-"}
                          </span>
                        )}
                      </td>

                      <td
                        className="py-2.5 pl-2 pr-4 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <Button
                            variant="secondary"
                            size="xs"
                            onClick={() => onSelectApp(m)}
                          >
                            360°拆解
                          </Button>
                          {m.top_keyword ? (
                            <>
                              <Button
                                variant="outline"
                                size="xs"
                                onClick={() => onOpenTrackDossier(m.top_keyword)}
                                title={`解剖关联机会词：${m.top_keyword}`}
                              >
                                <span className="max-w-[84px] truncate">
                                  {m.top_keyword}
                                </span>
                              </Button>
                              <Button
                                variant="ghost"
                                size="xs"
                                title="打开独立深度估值报告页"
                                onClick={() => onOpenStandaloneTrack(m.top_keyword)}
                              >
                                <ArrowUpRight className="size-3.5" />
                              </Button>
                            </>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
        </>
      )}
    </div>
  );
}
