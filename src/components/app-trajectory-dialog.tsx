import React, { useCallback, useEffect, useId, useMemo, useState } from "react";
import {
  ArrowUpRight,
  Calendar,
  ExternalLink,
  GitCommitHorizontal,
  Loader2,
  PackageCheck,
  RefreshCw,
  TrendingUp,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { RatingHistogram } from "@/components/ui/rating-histogram";
import { SegmentedTabs } from "@/components/ui/tabs";
import {
  formatCompactCount,
  formatCompactUsd,
} from "@/lib/revenue-estimator.js";
import { cn } from "@/lib/utils";

export interface AppTrajectoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialApp: any | null;
  authHeaders: () => Record<string, string>;
  onOpenKeywordDossier: (keyword: string) => void;
  onOpenStandaloneReport: (keyword: string) => void;
  onAppRefreshed?: () => void;
}

const WINDOW_TAB_ITEMS = [
  { value: "7", label: "近 7 天" },
  { value: "30", label: "近 30 天" },
  { value: "90", label: "近 90 天" },
];

const DETAIL_PANEL_TABS = [
  { value: "versions", label: "📦 版本迭代与更新说明" },
  { value: "snapshots", label: "📸 历史快照截面明细" },
  { value: "keywords", label: "🎯 覆盖赛道与定价分布" },
];

const VERSION_SOURCE_META: Record<
  string,
  { label: string; variant: "blue" | "emerald" | "amber" | "violet" }
> = {
  app_store_history: { label: "App Store 官方版本树", variant: "blue" },
  current_release: { label: "当前线上版本", variant: "emerald" },
  review_observed: { label: "评论版本号回溯", variant: "amber" },
  initial_launch: { label: "首发上架", variant: "violet" },
};

function parseDayMs(dateStr: string): number {
  const clean = String(dateStr || "").slice(0, 10);
  const ms = Date.parse(`${clean}T00:00:00Z`);
  return Number.isFinite(ms) ? ms : Date.now();
}

function formatDateMmDd(ms: number): string {
  const iso = new Date(ms).toISOString().slice(0, 10);
  return iso.slice(5);
}

export function AppTrajectoryDialog({
  open,
  onOpenChange,
  initialApp,
  authHeaders,
  onOpenKeywordDossier,
  onOpenStandaloneReport,
  onAppRefreshed,
}: AppTrajectoryDialogProps) {
  const gradientId = useId().replace(/:/g, "");
  const [daysWindow, setDaysWindow] = useState<string>("30");
  const [detailTab, setDetailTab] = useState<string>("versions");
  const [loading, setLoading] = useState<boolean>(false);
  const [refreshingEdge, setRefreshingEdge] = useState<boolean>(false);
  const [payload, setPayload] = useState<any | null>(null);
  const [activeDate, setActiveDate] = useState<string | null>(null);
  const [selectedVersion, setSelectedVersion] = useState<string | null>(null);

  const appId = initialApp?.app_id ? String(initialApp.app_id) : "";

  const fetchHistory = useCallback(
    async (aid: string, win: string) => {
      if (!aid) return;
      setLoading(true);
      try {
        const res = await fetch(
          `/api/app-history?app_id=${encodeURIComponent(aid)}&days=${encodeURIComponent(win)}`
        );
        if (res.ok) {
          const data = await res.json();
          setPayload(data);
          const snaps = data?.snapshots || [];
          if (snaps.length > 0) {
            setActiveDate(snaps[snaps.length - 1].date);
          }
        }
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (open && appId) {
      setSelectedVersion(null);
      fetchHistory(appId, daysWindow);
    }
  }, [open, appId, daysWindow, fetchHistory]);

  const handleRefreshSingleApp = useCallback(async () => {
    if (!appId) return;
    setRefreshingEdge(true);
    try {
      const res = await fetch("/api/scan/trigger", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ mode: "snapshot_app", app_id: appId }),
      });
      const out = await res.json();
      if (res.status === 401) {
        const entered = window.prompt(
          "请输入云端 RADAR_ADMIN_TOKEN 以授权抓取该竞品实时快照与版本树："
        );
        if (entered) {
          window.localStorage.setItem("radar_admin_token", entered.trim());
          toast.info("已保存令牌，请再次点击同步");
        }
        return;
      }
      toast.success(out.message || "已同步最新评分数快照与历史版本节点");
      await fetchHistory(appId, daysWindow);
      onAppRefreshed?.();
    } finally {
      setRefreshingEdge(false);
    }
  }, [appId, authHeaders, daysWindow, fetchHistory, onAppRefreshed]);

  const app = payload?.app || initialApp || {};
  const summary = payload?.summary || {};
  const snapshots: any[] = payload?.snapshots || [];
  const versionEvents: any[] = payload?.version_events || [];
  const reviewDaily: any[] = payload?.review_daily || [];
  const rankedKeywords: any[] = payload?.ranked_keywords || [];

  // Dual-Axis SVG Geometry Calculations
  const chartModel = useMemo(() => {
    const svgW = 860;
    const svgH = 296;
    const padL = 62;
    const padR = 58;
    const padT = 38;
    const padB = 34;
    const plotW = svgW - padL - padR;
    const plotH = svgH - padT - padB;

    const endMs = parseDayMs(payload?.window_end || new Date().toISOString().slice(0, 10));
    const winDaysNum = Number(daysWindow || 30);
    const defaultStartMs = endMs - winDaysNum * 86400 * 1000;

    const allDatesMs = [
      defaultStartMs,
      endMs,
      ...snapshots.map((s) => parseDayMs(s.date)),
    ];
    const minMs = Math.min(...allDatesMs);
    const maxMs = Math.max(minMs + 86400 * 1000, ...allDatesMs);
    const spanMs = Math.max(86400 * 1000, maxMs - minMs);

    const xOfDate = (dStr: string) => {
      const t = Math.max(minMs, Math.min(maxMs, parseDayMs(dStr)));
      return padL + ((t - minMs) / spanMs) * plotW;
    };

    // Left Y-Axis: Cumulative Rating Count (auto-scaled around [min, max] so slope is crisp)
    const ratingVals = snapshots.map((s) => Number(s.rating_count || 0));
    const rawMinR = ratingVals.length ? Math.min(...ratingVals) : 0;
    const rawMaxR = ratingVals.length ? Math.max(...ratingVals) : 100;
    const rDiff = rawMaxR - rawMinR;
    const rPad = rDiff > 0 ? Math.max(2, Math.ceil(rDiff * 0.18)) : Math.max(5, Math.ceil(rawMaxR * 0.08) || 10);
    const yMinRating = Math.max(0, rawMinR - rPad);
    const yMaxRating = Math.max(yMinRating + 4, rawMaxR + rPad);

    const yOfRating = (val: number) => {
      const ratio = (val - yMinRating) / Math.max(1, yMaxRating - yMinRating);
      return padT + plotH - ratio * plotH;
    };

    // Right Y-Axis: Inverted Rank (#1 at top -> #maxRank at bottom)
    const chartRanks = snapshots
      .map((s) => (s.chart_rank ? Number(s.chart_rank) : null))
      .filter((v): v is number => v !== null && v > 0);
    const searchRanks = snapshots
      .map((s) => (s.search_rank ? Number(s.search_rank) : null))
      .filter((v): v is number => v !== null && v > 0);

    const worstObservedRank = Math.max(
      20,
      ...(chartRanks.length ? chartRanks : [50]),
      ...(searchRanks.length ? searchRanks : [20])
    );
    const maxRankAxis =
      worstObservedRank <= 25
        ? 25
        : worstObservedRank <= 50
          ? 50
          : Math.min(150, Math.ceil((worstObservedRank + 5) / 10) * 10);

    const yOfRank = (rank: number) => {
      const clamped = Math.max(1, Math.min(maxRankAxis, rank));
      const ratio = (clamped - 1) / Math.max(1, maxRankAxis - 1);
      return padT + ratio * plotH;
    };

    const ratingCoords = snapshots.map((s) => ({
      ...s,
      x: xOfDate(s.date),
      yRating: yOfRating(Number(s.rating_count || 0)),
      yChart: s.chart_rank ? yOfRank(Number(s.chart_rank)) : null,
      ySearch: s.search_rank ? yOfRank(Number(s.search_rank)) : null,
    }));

    const ratingLinePath =
      ratingCoords.length >= 2
        ? ratingCoords
            .map(
              (c, idx) =>
                `${idx === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.yRating.toFixed(1)}`
            )
            .join(" ")
        : "";

    const ratingAreaPath =
      ratingCoords.length >= 2
        ? `${ratingLinePath} L${ratingCoords[ratingCoords.length - 1].x.toFixed(1)},${(padT + plotH).toFixed(1)} L${ratingCoords[0].x.toFixed(1)},${(padT + plotH).toFixed(1)} Z`
        : "";

    const chartRankNodes = ratingCoords.filter((c) => c.yChart !== null);
    const chartRankPath =
      chartRankNodes.length >= 2
        ? chartRankNodes
            .map(
              (c, idx) =>
                `${idx === 0 ? "M" : "L"}${c.x.toFixed(1)},${(c.yChart as number).toFixed(1)}`
            )
            .join(" ")
        : "";

    const searchRankNodes = ratingCoords.filter((c) => c.ySearch !== null);
    const searchRankPath =
      searchRankNodes.length >= 2
        ? searchRankNodes
            .map(
              (c, idx) =>
                `${idx === 0 ? "M" : "L"}${c.x.toFixed(1)},${(c.ySearch as number).toFixed(1)}`
            )
            .join(" ")
        : "";

    // Version Release Markers inside X-Axis Window (chronological)
    const winVersions = versionEvents
      .filter((v) => {
        const ms = parseDayMs(v.date);
        return ms >= minMs && ms <= maxMs + 86400 * 1000;
      })
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date));

    let lastPinX = -999;
    let pinRow = 0;
    const versionPins = winVersions.map((v) => {
      const x = xOfDate(v.date);
      if (Math.abs(x - lastPinX) < 56) {
        pinRow = (pinRow + 1) % 2;
      } else {
        pinRow = 0;
      }
      lastPinX = x;
      return {
        ...v,
        x,
        badgeY: pinRow === 0 ? 8 : 22,
      };
    });

    // Daily review bars along bottom baseline
    const maxDailyRev = Math.max(
      3,
      ...reviewDaily.map((r) => Number(r.total_reviews || 0))
    );
    const reviewBars = reviewDaily
      .filter((r) => {
        const ms = parseDayMs(r.date);
        return ms >= minMs && ms <= maxMs;
      })
      .map((r) => {
        const barH = Math.max(
          4,
          Math.round((Number(r.total_reviews || 0) / maxDailyRev) * 32)
        );
        return {
          ...r,
          x: xOfDate(r.date),
          y: padT + plotH - barH,
          barH,
        };
      });

    // Axis ticks
    const ratingTicks = [0, 0.33, 0.67, 1].map((t) => {
      const val = Math.round(yMinRating + t * (yMaxRating - yMinRating));
      return { val, y: yOfRating(val) };
    });

    const rankTickValues =
      maxRankAxis <= 25
        ? [1, 8, 16, 25]
        : maxRankAxis <= 50
          ? [1, 15, 30, 50]
          : [1, Math.round(maxRankAxis * 0.33), Math.round(maxRankAxis * 0.66), maxRankAxis];
    const rankTicks = rankTickValues.map((rk) => ({
      rank: rk,
      y: yOfRank(rk),
    }));

    const xTicks = [0, 0.2, 0.4, 0.6, 0.8, 1].map((ratio) => {
      const ms = minMs + ratio * spanMs;
      return {
        label: formatDateMmDd(ms),
        iso: new Date(ms).toISOString().slice(0, 10),
        x: padL + ratio * plotW,
      };
    });

    // Interactive inspection candidates (every snapshot date + every version release date)
    const inspectDatesSet = new Set<string>();
    for (const s of snapshots) inspectDatesSet.add(s.date);
    for (const v of versionPins) inspectDatesSet.add(v.date);
    for (const r of reviewBars) inspectDatesSet.add(r.date);
    const inspectPoints = Array.from(inspectDatesSet)
      .sort()
      .map((d) => ({ date: d, x: xOfDate(d) }));

    return {
      svgW,
      svgH,
      padL,
      padR,
      padT,
      padB,
      plotW,
      plotH,
      ratingCoords,
      ratingLinePath,
      ratingAreaPath,
      chartRankNodes,
      chartRankPath,
      searchRankNodes,
      searchRankPath,
      versionPins,
      reviewBars,
      ratingTicks,
      rankTicks,
      xTicks,
      inspectPoints,
    };
  }, [payload?.window_end, daysWindow, snapshots, versionEvents, reviewDaily]);

  // Active Crosshair Inspection Data
  const activeInspection = useMemo(() => {
    const targetDate =
      activeDate ||
      (snapshots.length > 0 ? snapshots[snapshots.length - 1].date : null);
    if (!targetDate) return null;

    // Nearest or exact snapshot <= targetDate
    let snapAtDate = snapshots.find((s) => s.date === targetDate) || null;
    if (!snapAtDate && snapshots.length > 0) {
      const prior = snapshots.filter((s) => s.date <= targetDate);
      snapAtDate = prior.length > 0 ? prior[prior.length - 1] : snapshots[0];
    }

    const verAtDate =
      versionEvents.find((v) => v.date === targetDate) ||
      (selectedVersion
        ? versionEvents.find((v) => v.version === selectedVersion)
        : null);
    const revAtDate = reviewDaily.find((r) => r.date === targetDate) || null;
    const xCoord =
      chartModel.inspectPoints.find((p) => p.date === targetDate)?.x ?? null;

    return {
      date: targetDate,
      xCoord,
      snap: snapAtDate,
      version: verAtDate,
      rev: revAtDate,
    };
  }, [activeDate, selectedVersion, snapshots, versionEvents, reviewDaily, chartModel.inspectPoints]);

  const handleSvgMouseMove = useCallback(
    (e: React.MouseEvent<SVGSVGElement>) => {
      if (chartModel.inspectPoints.length === 0) return;
      const rect = e.currentTarget.getBoundingClientRect();
      if (!rect.width) return;
      const svgX = ((e.clientX - rect.left) / rect.width) * chartModel.svgW;
      let best = chartModel.inspectPoints[0];
      let bestDist = Math.abs(svgX - best.x);
      for (const pt of chartModel.inspectPoints) {
        const d = Math.abs(svgX - pt.x);
        if (d < bestDist) {
          best = pt;
          bestDist = d;
        }
      }
      setActiveDate(best.date);
    },
    [chartModel.inspectPoints, chartModel.svgW]
  );

  const revEst = app?.revenue_estimate;

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      className="w-[min(1040px,95vw)] max-h-[92vh]"
      title={
        <div className="flex flex-wrap items-center gap-2.5">
          {app?.icon_url_100 ? (
            <img
              src={app.icon_url_100}
              alt=""
              className="size-7 shrink-0 rounded-lg border border-border object-cover"
            />
          ) : null}
          <span className="truncate font-bold">{app?.name || "竞品时序监控"}</span>
          {app?.version ? (
            <Badge variant="outline" className="font-mono text-[10.5px]">
              v{String(app.version).replace(/^v/i, "")}
            </Badge>
          ) : null}
          {app?.primary_genre ? (
            <Badge variant="secondary" className="text-[10.5px]">
              {app.primary_genre}
            </Badge>
          ) : null}
          {app?.store_url ? (
            <a
              href={app.store_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-normal text-blue-600 hover:underline dark:text-blue-400"
            >
              App Store ↗
            </a>
          ) : null}
        </div>
      }
      description={
        <span>
          {app?.subtitle ? `${app.subtitle} · ` : ""}
          开发者：{app?.seller_name || "未知"} · 左轴追踪累计评分数斜率，右轴倒序追踪榜单/搜词名次（#1 置顶），顶部垂直打点标记版本迭代节点
        </span>
      }
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="text-[11px] text-muted-foreground">
            {summary?.has_multi_snapshot
              ? `已采集 ${summary.snapshot_count} 个跨日时间截面（跨度 ${summary.span_days} 天）`
              : "当前为首期快照基准截面，点击右侧「实时采集快照 + 版本树」可立即拉取最新点与官方版本历史"}
          </div>
          <div className="flex items-center gap-2">
            {rankedKeywords[0]?.keyword ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  onOpenChange(false);
                  onOpenKeywordDossier(rankedKeywords[0].keyword);
                }}
              >
                解剖关联赛道「{rankedKeywords[0].keyword}」
              </Button>
            ) : null}
            <Button
              size="sm"
              loading={refreshingEdge}
              onClick={handleRefreshSingleApp}
            >
              <RefreshCw className="size-3.5" />
              实时采集快照 + 版本树
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Top Toolbar & 4-Card KPI Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
              <span className="size-2.5 rounded-full bg-emerald-500" />
              左轴：累计评分数 (自动缩放斜率)
            </span>
            <span className="inline-flex items-center gap-1.5 font-medium text-violet-700 dark:text-violet-400">
              <span className="size-2.5 rounded-full bg-violet-500" />
              右轴：分类榜单排名 (#1 置顶)
            </span>
            <span className="inline-flex items-center gap-1.5 font-medium text-amber-700 dark:text-amber-400">
              <span className="inline-block h-0.5 w-3 border-t-2 border-dashed border-amber-500" />
              右轴：核心搜词排名
            </span>
            <span className="inline-flex items-center gap-1.5 font-medium text-sky-700 dark:text-sky-400">
              <GitCommitHorizontal className="size-3.5 text-sky-500" />
              垂直打点：App 版本发布节点
            </span>
          </div>

          <SegmentedTabs
            ariaLabel="切换详情时间窗口"
            size="sm"
            items={WINDOW_TAB_ITEMS}
            value={daysWindow}
            onValueChange={setDaysWindow}
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-lg border border-border bg-muted/25 p-3">
            <div className="text-[11px] text-muted-foreground">
              窗口期评分数净增
            </div>
            <div className="mt-0.5 font-mono text-base font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
              {summary?.rating_delta > 0
                ? `+${formatCompactCount(summary.rating_delta)} (${summary.rating_growth_pct > 0 ? `+${summary.rating_growth_pct}%` : "新增"})`
                : `${formatCompactCount(app?.rating_count || 0)} 总评`}
            </div>
            <div className="text-[10.5px] text-muted-foreground tabular-nums">
              日均流速 +{summary?.daily_rating_velocity ?? 0} 评/天 · 均分{" "}
              {app?.rating ?? "-"}★
            </div>
          </div>

          <div className="rounded-lg border border-border bg-muted/25 p-3">
            <div className="text-[11px] text-muted-foreground">
              榜单峰值与名次跃升
            </div>
            <div className="mt-0.5 font-mono text-base font-bold text-violet-700 dark:text-violet-400 tabular-nums">
              {summary?.peak_chart_rank
                ? `最高 #${summary.peak_chart_rank}`
                : rankedKeywords[0]?.search_rank
                  ? `搜词 #${rankedKeywords[0].search_rank}`
                  : "未进 Top 50"}
            </div>
            <div className="text-[10.5px] text-muted-foreground tabular-nums">
              {summary?.chart_rank_delta > 0
                ? `窗口内跃升 ▲ +${summary.chart_rank_delta} 名`
                : app?.best_chart_type
                  ? String(app.best_chart_type).replace(":", " · ")
                  : "监控免费榜与畅销榜"}
            </div>
          </div>

          <div className="rounded-lg border border-border bg-muted/25 p-3">
            <div className="text-[11px] text-muted-foreground">
              版本迭代节奏
            </div>
            <div className="mt-0.5 font-mono text-base font-bold text-sky-700 dark:text-sky-400 tabular-nums">
              近{daysWindow}天发版 {summary?.releases_in_window ?? 0} 次
            </div>
            <div className="text-[10.5px] text-muted-foreground tabular-nums">
              累计识别 {summary?.total_known_versions ?? versionEvents.length} 个版本 ·{" "}
              {app?.days_since_update !== null && app?.days_since_update !== undefined
                ? `${app.days_since_update}天前更新`
                : "持续追踪"}
            </div>
          </div>

          <div className="rounded-lg border border-border bg-muted/25 p-3">
            <div className="text-[11px] text-muted-foreground">
              竞品估算总月收入
            </div>
            <div className="mt-0.5 font-mono text-base font-bold tabular-nums">
              {revEst && revEst.total_monthly_revenue_mid > 0
                ? `${formatCompactUsd(revEst.total_monthly_revenue_low)}–${formatCompactUsd(revEst.total_monthly_revenue_high)}`
                : revEst?.monthly_downloads_mid > 0
                  ? `${formatCompactCount(revEst.monthly_downloads_mid)} 下载/月`
                  : "待抓内购定价"}
            </div>
            <div className="text-[10.5px] text-muted-foreground tabular-nums">
              {revEst && revEst.total_monthly_revenue_mid > 0
                ? `订阅 MRR ${formatCompactUsd(revEst.subscription_mrr_mid || 0)} · 买断 ${formatCompactUsd(revEst.onetime_monthly_revenue_mid || 0)}`
                : app?.current_version_rating
                  ? `当前版评分 ${app.current_version_rating}★`
                  : `上线 ${app?.age_days ?? "-"} 天`}
            </div>
          </div>
        </div>

        {/* Dual-Axis Interactive Chart Card */}
        <Card className="overflow-hidden">
          <CardContent className="p-3.5 space-y-2.5">
            {/* Live Crosshair Readout Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/35 px-3 py-1.5 text-xs">
              {activeInspection ? (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
                  <span className="inline-flex items-center gap-1 font-mono font-semibold text-foreground">
                    <Calendar className="size-3.5 text-muted-foreground" />
                    {activeInspection.date}
                  </span>
                  {activeInspection.snap ? (
                    <>
                      <span className="font-mono text-emerald-700 dark:text-emerald-400">
                        评分数:{" "}
                        <strong>
                          { activeInspection.snap.rating_count.toLocaleString() }
                        </strong>
                        {activeInspection.snap.rating_step_delta > 0
                          ? ` (+${activeInspection.snap.rating_step_delta})`
                          : ""}
                      </span>
                      {activeInspection.snap.chart_rank ? (
                        <span className="font-mono text-violet-700 dark:text-violet-400">
                          榜单: <strong>#{activeInspection.snap.chart_rank}</strong>
                          {activeInspection.snap.chart_step_delta > 0
                            ? ` (▲+${activeInspection.snap.chart_step_delta})`
                            : ""}
                        </span>
                      ) : null}
                      {activeInspection.snap.search_rank ? (
                        <span className="font-mono text-amber-700 dark:text-amber-400">
                          搜词位: <strong>#{activeInspection.snap.search_rank}</strong>
                        </span>
                      ) : null}
                    </>
                  ) : null}
                  {activeInspection.rev ? (
                    <span className="font-mono text-muted-foreground">
                      当日文字评论: {activeInspection.rev.total_reviews} 条
                      {activeInspection.rev.low_star_reviews > 0
                        ? ` (含 ${activeInspection.rev.low_star_reviews} 条差评)`
                        : ""}
                    </span>
                  ) : null}
                  {activeInspection.version ? (
                    <Badge variant="blue" className="font-mono text-[10px]">
                      📦 发版 v{activeInspection.version.version}
                    </Badge>
                  ) : null}
                </div>
              ) : (
                <span className="text-muted-foreground">
                  移动鼠标悬停图表任意节点，可同步查看当日评分数、排名与发版日志
                </span>
              )}
              <span className="text-[10.5px] text-muted-foreground">
                窗口：{payload?.window_start || "--"} → {payload?.window_end || "--"}
              </span>
            </div>

            {loading && !payload ? (
              <div className="flex h-[296px] items-center justify-center text-muted-foreground">
                <Loader2 className="size-6 animate-spin" />
              </div>
            ) : (
              <div className="relative w-full overflow-x-auto">
                <svg
                  viewBox={`0 0 ${chartModel.svgW} ${chartModel.svgH}`}
                  className="h-auto min-w-[640px] w-full select-none"
                  onMouseMove={handleSvgMouseMove}
                  role="img"
                  aria-label="竞品30天评分数、榜单排名与版本更新双轴趋势图"
                >
                  <defs>
                    <linearGradient
                      id={`emerald-area-${gradientId}`}
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop offset="0%" stopColor="#10b981" stopOpacity="0.24" />
                      <stop offset="100%" stopColor="#10b981" stopOpacity="0.01" />
                    </linearGradient>
                  </defs>

                  {/* Horizontal Grid Lines + Left Y-Axis Labels (Ratings) + Right Y-Axis Labels (Rank) */}
                  {chartModel.ratingTicks.map((rt, idx) => (
                    <g key={`grid-${idx}`}>
                      <line
                        x1={chartModel.padL}
                        y1={rt.y}
                        x2={chartModel.svgW - chartModel.padR}
                        y2={rt.y}
                        stroke="currentColor"
                        className="text-border/70"
                        strokeDasharray="3 3"
                        strokeWidth={1}
                      />
                      <text
                        x={chartModel.padL - 8}
                        y={rt.y + 3.5}
                        textAnchor="end"
                        className="fill-emerald-600 dark:fill-emerald-400 font-mono text-[10px]"
                      >
                        {formatCompactCount(rt.val)}
                      </text>
                    </g>
                  ))}

                  {chartModel.rankTicks.map((rk, idx) => (
                    <text
                      key={`rk-${idx}`}
                      x={chartModel.svgW - chartModel.padR + 8}
                      y={rk.y + 3.5}
                      textAnchor="start"
                      className="fill-violet-600 dark:fill-violet-400 font-mono text-[10px]"
                    >
                      #{rk.rank}
                    </text>
                  ))}

                  {/* X-Axis Baseline & Date Ticks */}
                  <line
                    x1={chartModel.padL}
                    y1={chartModel.padT + chartModel.plotH}
                    x2={chartModel.svgW - chartModel.padR}
                    y2={chartModel.padT + chartModel.plotH}
                    stroke="currentColor"
                    className="text-border"
                    strokeWidth={1}
                  />
                  {chartModel.xTicks.map((xt, idx) => (
                    <g key={`xt-${idx}`}>
                      <line
                        x1={xt.x}
                        y1={chartModel.padT + chartModel.plotH}
                        x2={xt.x}
                        y2={chartModel.padT + chartModel.plotH + 4}
                        stroke="currentColor"
                        className="text-border"
                      />
                      <text
                        x={xt.x}
                        y={chartModel.svgH - 8}
                        textAnchor="middle"
                        className="fill-muted-foreground font-mono text-[10px]"
                      >
                        {xt.label}
                      </text>
                    </g>
                  ))}

                  {/* Bottom Subtle Daily Written Review Bars */}
                  {chartModel.reviewBars.map((rb) => (
                    <rect
                      key={`revbar-${rb.date}`}
                      x={rb.x - 3}
                      y={rb.y}
                      width={6}
                      height={rb.barH}
                      rx={1.5}
                      className={
                        rb.low_star_reviews > 0
                          ? "fill-rose-500/35"
                          : "fill-emerald-500/25"
                      }
                    />
                  ))}

                  {/* Version Release Vertical Milestone Lines & Clickable vX.Y Badges */}
                  {chartModel.versionPins.map((vp) => {
                    const isSelected =
                      selectedVersion === vp.version ||
                      activeInspection?.date === vp.date;
                    const labelText = `v${vp.version}`.slice(0, 10);
                    const pillW = Math.max(36, labelText.length * 6.4 + 10);
                    const clampedPillX = Math.max(
                      chartModel.padL,
                      Math.min(
                        chartModel.svgW - chartModel.padR - pillW,
                        vp.x - pillW / 2
                      )
                    );
                    return (
                      <g
                        key={`ver-${vp.version}-${vp.date}`}
                        className="cursor-pointer"
                        onClick={() => {
                          setSelectedVersion(vp.version);
                          setActiveDate(vp.date);
                          setDetailTab("versions");
                        }}
                      >
                        <line
                          x1={vp.x}
                          y1={vp.badgeY + 14}
                          x2={vp.x}
                          y2={chartModel.padT + chartModel.plotH}
                          stroke={isSelected ? "#0284c7" : "#38bdf8"}
                          strokeWidth={isSelected ? 1.6 : 1.1}
                          strokeDasharray="3 3"
                          opacity={isSelected ? 0.95 : 0.65}
                        />
                        <rect
                          x={clampedPillX}
                          y={vp.badgeY}
                          width={pillW}
                          height={15}
                          rx={4}
                          fill={isSelected ? "#0284c7" : "#0ea5e9"}
                          fillOpacity={isSelected ? 1 : 0.16}
                          stroke="#0284c7"
                          strokeWidth={0.9}
                        />
                        <text
                          x={clampedPillX + pillW / 2}
                          y={vp.badgeY + 10.5}
                          textAnchor="middle"
                          className={cn(
                            "font-mono text-[9.5px] font-semibold",
                            isSelected
                              ? "fill-white"
                              : "fill-sky-700 dark:fill-sky-300"
                          )}
                        >
                          {labelText}
                        </text>
                      </g>
                    );
                  })}

                  {/* Active Crosshair Vertical Guide */}
                  {activeInspection?.xCoord !== null &&
                  activeInspection?.xCoord !== undefined ? (
                    <line
                      x1={activeInspection.xCoord}
                      y1={chartModel.padT}
                      x2={activeInspection.xCoord}
                      y2={chartModel.padT + chartModel.plotH}
                      stroke="currentColor"
                      className="text-foreground/30"
                      strokeWidth={1}
                    />
                  ) : null}

                  {/* Left-Axis Rating Trajectory (Multi-Point Curve OR Single-Point Reference Baseline) */}
                  {chartModel.ratingCoords.length >= 2 ? (
                    <>
                      <path
                        d={chartModel.ratingAreaPath}
                        fill={`url(#emerald-area-${gradientId})`}
                      />
                      <path
                        d={chartModel.ratingLinePath}
                        fill="none"
                        stroke="#10b981"
                        strokeWidth={2.4}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </>
                  ) : chartModel.ratingCoords.length === 1 ? (
                    <line
                      x1={chartModel.padL}
                      y1={chartModel.ratingCoords[0].yRating}
                      x2={chartModel.svgW - chartModel.padR}
                      y2={chartModel.ratingCoords[0].yRating}
                      stroke="#10b981"
                      strokeWidth={1.5}
                      strokeDasharray="5 4"
                      opacity={0.65}
                    />
                  ) : null}

                  {/* Right-Axis Search Rank Trajectory (Amber Dashed) */}
                  {chartModel.searchRankNodes.length >= 2 ? (
                    <path
                      d={chartModel.searchRankPath}
                      fill="none"
                      stroke="#f59e0b"
                      strokeWidth={1.75}
                      strokeDasharray="4 3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ) : null}

                  {/* Right-Axis Category Chart Rank Trajectory (Violet Solid) */}
                  {chartModel.chartRankNodes.length >= 2 ? (
                    <path
                      d={chartModel.chartRankPath}
                      fill="none"
                      stroke="#8b5cf6"
                      strokeWidth={2.2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ) : chartModel.chartRankNodes.length === 1 ? (
                    <line
                      x1={chartModel.padL}
                      y1={chartModel.chartRankNodes[0].yChart as number}
                      x2={chartModel.svgW - chartModel.padR}
                      y2={chartModel.chartRankNodes[0].yChart as number}
                      stroke="#8b5cf6"
                      strokeWidth={1.3}
                      strokeDasharray="3 4"
                      opacity={0.5}
                    />
                  ) : null}

                  {/* Snapshot Data Nodes */}
                  {chartModel.ratingCoords.map((c) => {
                    const isActive = activeInspection?.date === c.date;
                    return (
                      <g
                        key={`pt-${c.date}`}
                        className="cursor-pointer"
                        onClick={() => setActiveDate(c.date)}
                      >
                        <circle
                          cx={c.x}
                          cy={c.yRating}
                          r={isActive ? 5 : 3.6}
                          fill="#10b981"
                          stroke="#ffffff"
                          strokeWidth={1.5}
                        />
                        {c.yChart !== null ? (
                          <circle
                            cx={c.x}
                            cy={c.yChart}
                            r={isActive ? 4.8 : 3.4}
                            fill="#8b5cf6"
                            stroke="#ffffff"
                            strokeWidth={1.5}
                          />
                        ) : null}
                        {c.ySearch !== null ? (
                          <circle
                            cx={c.x}
                            cy={c.ySearch}
                            r={isActive ? 4 : 2.8}
                            fill="#f59e0b"
                            stroke="#ffffff"
                            strokeWidth={1.2}
                          />
                        ) : null}
                      </g>
                    );
                  })}
                </svg>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Bottom Switchable Detail Tabs: Version Releases / Snapshots Table / Keywords & Histogram */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SegmentedTabs
              ariaLabel="切换竞品历史明细视图"
              size="sm"
              items={DETAIL_PANEL_TABS}
              value={detailTab}
              onValueChange={setDetailTab}
            />
            {!app?.has_l5_version_history ? (
              <span className="text-[11px] text-muted-foreground">
                提示：点击右下角「实时采集快照 + 版本树」可从 App Store 拉取完整 25 个历史版本日志
              </span>
            ) : null}
          </div>

          {detailTab === "versions" ? (
            versionEvents.length === 0 ? (
              <div className="rounded-lg border border-border bg-muted/20 p-6 text-center text-xs text-muted-foreground">
                暂无已记录的历史版本号，点击右下角「实时采集快照 + 版本树」即可抓取完整发版记录。
              </div>
            ) : (
              <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                {versionEvents.map((ev: any) => {
                  const srcMeta = VERSION_SOURCE_META[ev.source] || {
                    label: ev.source,
                    variant: "blue" as const,
                  };
                  const isHighlighted = selectedVersion === ev.version;
                  return (
                    <div
                      key={`${ev.version}-${ev.date}`}
                      onClick={() => {
                        setSelectedVersion(ev.version);
                        if (ev.in_window) setActiveDate(ev.date);
                      }}
                      className={cn(
                        "cursor-pointer rounded-lg border p-3 text-xs transition-colors",
                        isHighlighted
                          ? "border-sky-500/60 bg-sky-500/5"
                          : "border-border bg-card hover:bg-accent/40"
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 font-mono font-bold text-foreground">
                            <PackageCheck className="size-3.5 text-sky-500" />
                            v{ev.version}
                          </span>
                          <span className="font-mono text-muted-foreground tabular-nums">
                            {ev.date}
                          </span>
                          {ev.days_since_prev !== null &&
                          ev.days_since_prev !== undefined ? (
                            <Badge variant="outline" className="font-mono text-[10px]">
                              隔 {ev.days_since_prev} 天迭代
                            </Badge>
                          ) : null}
                          {!ev.in_window ? (
                            <Badge variant="secondary" className="text-[10px]">
                              早于当前窗口
                            </Badge>
                          ) : null}
                        </div>
                        <Badge variant={srcMeta.variant} className="text-[10px]">
                          {srcMeta.label}
                        </Badge>
                      </div>
                      {ev.release_notes ? (
                        <p className="mt-1.5 whitespace-pre-line text-[11.5px] leading-relaxed text-muted-foreground">
                          {String(ev.release_notes).slice(0, 360)}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )
          ) : detailTab === "snapshots" ? (
            <div className="max-h-64 overflow-y-auto rounded-lg border border-border">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border bg-muted/45 text-[11px] font-medium text-muted-foreground">
                    <th className="py-2 pl-3 pr-2">采样日期</th>
                    <th className="py-2 px-2 text-right">累计评分数</th>
                    <th className="py-2 px-2 text-right">单期净增 Δ</th>
                    <th className="py-2 px-2 text-right">星级均分</th>
                    <th className="py-2 px-2">分类榜单名次</th>
                    <th className="py-2 pl-2 pr-3 text-right">最佳搜词排名</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60 font-mono tabular-nums">
                  {snapshots
                    .slice()
                    .reverse()
                    .map((s: any) => (
                      <tr
                        key={s.date}
                        onClick={() => setActiveDate(s.date)}
                        className="cursor-pointer hover:bg-accent/40"
                      >
                        <td className="py-2 pl-3 pr-2 font-medium">
                          {s.date}
                          {s.is_live_head ? (
                            <Badge
                              variant="emerald"
                              className="ml-1.5 px-1 py-0 text-[9px]"
                            >
                              实时
                            </Badge>
                          ) : null}
                        </td>
                        <td className="py-2 px-2 text-right">
                          {Number(s.rating_count || 0).toLocaleString()}
                        </td>
                        <td
                          className={cn(
                            "py-2 px-2 text-right",
                            s.rating_step_delta > 0
                              ? "font-semibold text-emerald-600 dark:text-emerald-400"
                              : "text-muted-foreground"
                          )}
                        >
                          {s.rating_step_delta > 0
                            ? `+${s.rating_step_delta}`
                            : "—"}
                        </td>
                        <td className="py-2 px-2 text-right">
                          {s.rating ? `${s.rating}★` : "-"}
                        </td>
                        <td className="py-2 px-2">
                          {s.chart_rank ? (
                            <span className="text-violet-600 dark:text-violet-400">
                              #{s.chart_rank}
                              {s.chart_step_delta > 0
                                ? ` (▲+${s.chart_step_delta})`
                                : ""}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">未上榜</span>
                          )}
                        </td>
                        <td className="py-2 pl-2 pr-3 text-right">
                          {s.search_rank ? `#${s.search_rank}` : "-"}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="space-y-2 rounded-lg border border-border p-3">
                <div className="text-xs font-semibold">
                  🎯 命中机会赛道关键词 ({rankedKeywords.length} 个)
                </div>
                {rankedKeywords.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    该应用由分类双榜巡检独立捕获，暂未绑定具体搜索词。
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {rankedKeywords.map((rk: any) => (
                      <div
                        key={rk.keyword}
                        className="flex items-center justify-between gap-2 rounded-md border border-border/70 bg-muted/25 px-2.5 py-1.5 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-mono text-[11px] text-amber-600 dark:text-amber-400">
                            #{rk.search_rank}
                          </span>{" "}
                          <strong className="truncate">{rk.keyword}</strong>
                          {rk.opportunity_score ? (
                            <span className="ml-1.5 font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
                              ({rk.opportunity_score}分)
                            </span>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <Button
                            variant="outline"
                            size="xs"
                            onClick={() => {
                              onOpenChange(false);
                              onOpenKeywordDossier(rk.keyword);
                            }}
                          >
                            解剖
                          </Button>
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => {
                              onOpenChange(false);
                              onOpenStandaloneReport(rk.keyword);
                            }}
                          >
                            <ArrowUpRight className="size-3.5" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2.5 rounded-lg border border-border p-3">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span>💰 订阅内购档位与星级结构</span>
                  <TrendingUp className="size-3.5 text-emerald-500" />
                </div>
                {(app?.iap_tiers || []).length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {app.iap_tiers.slice(0, 6).map((t: any, i: number) => (
                      <Badge key={i} variant="emerald" className="text-[10.5px]">
                        {t.title}: {t.price}
                      </Badge>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {app?.has_iap_badge
                      ? "含应用内购买（可运行 L5 回填脚本提取各档订阅价格）"
                      : "免费或买断应用"}
                  </p>
                )}
                {app?.rating_histogram ? (
                  <RatingHistogram histogram={app.rating_histogram} />
                ) : null}
              </div>
            </div>
          )}
        </div>
      </div>
    </Dialog>
  );
}
