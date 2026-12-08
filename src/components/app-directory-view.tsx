import React, { useMemo } from "react";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  ExternalLink,
  Globe2,
  Scale,
  Smartphone,
  Star,
} from "lucide-react";
import { ProvenanceDot } from "@/components/data-provenance-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { TableSkeleton } from "@/components/ui/skeleton";
import { SegmentedTabs } from "@/components/ui/tabs";
import {
  formatCompactCount,
  formatCompactUsd,
  normalizeIapTierMonthly,
} from "@/lib/revenue-estimator.js";
import { cn } from "@/lib/utils";

const MONETIZATION_TABS = [
  { value: "ALL", label: "全部变现" },
  { value: "l5_iap", label: "已抓 L5 内购" },
  { value: "subscription", label: "订阅制" },
  { value: "paid", label: "付费买断" },
  { value: "free", label: "免费无内购" },
];

const SIGNAL_TABS = [
  { value: "ALL", label: "全部应用" },
  { value: "rising_star", label: "新秀黑马" },
  { value: "vulnerable", label: "低分/断更" },
  { value: "charted", label: "在榜应用" },
  { value: "multi_studio", label: "矩阵厂牌" },
  { value: "starred", label: "我的盯盘" },
];

const SORT_SELECT_ITEMS = [
  { value: "relevance", label: "搜索匹配优先" },
  { value: "revenue_desc", label: "估算总月收入（高 → 低）" },
  { value: "subscription_mrr_desc", label: "纯订阅 MRR（高 → 低）" },
  { value: "ratings_desc", label: "累计评分数（高 → 低）" },
  { value: "newest_desc", label: "最新上架优先（年轻 → 老牌）" },
  { value: "stale_desc", label: "断更天数（久 → 近）" },
  { value: "rating_asc", label: "低分痛点优先（低 → 高）" },
];

export interface AppDirectoryViewProps {
  apps: any[];
  totalIndexedApps: number;
  d1MatchedCount: number;
  liveAppleCount: number;
  loading: boolean;
  loadingLiveApple: boolean;
  query: string;
  category: string;
  monetization: string;
  onMonetizationChange: (val: string) => void;
  signal: string;
  onSignalChange: (val: string) => void;
  sort: string;
  onSortChange: (val: string) => void;
  onForceLiveAppleSearch: () => void;
  onOpenApp: (app: any) => void;
  onOpenTrack: (keyword: string) => void;
  starredAppIds: string[];
  onToggleStarApp: (app: any) => void;
  comparedAppIds: string[];
  onToggleCompareApp: (app: any) => void;
}

export function AppDirectoryView({
  apps,
  totalIndexedApps,
  d1MatchedCount,
  liveAppleCount,
  loading,
  loadingLiveApple,
  query,
  category,
  monetization,
  onMonetizationChange,
  signal,
  onSignalChange,
  sort,
  onSortChange,
  onForceLiveAppleSearch,
  onOpenApp,
  onOpenTrack,
  starredAppIds,
  onToggleStarApp,
  comparedAppIds,
  onToggleCompareApp,
}: AppDirectoryViewProps) {
  const visibleApps = useMemo(() => {
    if (signal !== "starred") return apps;
    const set = new Set(starredAppIds);
    return apps.filter((a) => set.has(String(a.app_id)));
  }, [apps, signal, starredAppIds]);

  const sortIndicator = (targetSort: string) => {
    if (sort !== targetSort) return null;
    return targetSort.endsWith("_asc") ? (
      <ArrowUp className="inline size-3 text-emerald-500 ml-0.5" />
    ) : (
      <ArrowDown className="inline size-3 text-emerald-500 ml-0.5" />
    );
  };

  return (
    <div className="space-y-3.5">
      {/* App Explorer Header Card */}
      <Card className="border-blue-500/25 bg-blue-500/[0.03]">
        <CardContent className="space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex size-7 items-center justify-center rounded-lg bg-blue-500/12 text-blue-600 dark:text-blue-400">
                  <Smartphone className="size-4" />
                </div>
                <h2 className="text-sm font-semibold tracking-tight">
                  全球真机应用总库 & 实时 App Store 穿透检索
                </h2>
                <Badge variant="secondary" className="font-mono text-[10px] tabular-nums">
                  {formatCompactCount(totalIndexedApps)} 款入库 + 全网直连
                </Badge>
                {category !== "ALL" ? (
                  <Badge variant="blue">{category}</Badge>
                ) : null}
                {liveAppleCount > 0 ? (
                  <Badge variant="blue">
                    含 {liveAppleCount} 款 Apple 实时结果
                  </Badge>
                ) : null}
              </div>
              <p className="text-xs text-muted-foreground">
                支持在顶部搜索框或 <kbd className="rounded border border-border bg-muted px-1 py-0.5 font-mono text-[10px]">⌘K</kbd> 输入<strong>应用名、开发者、App ID、Bundle ID 或直接粘贴 App Store 链接</strong>秒级检索全库应用；库内没有的新应用可一键向 Apple 美区官方接口实时拉取并深抓 L5 内购。
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {query.trim() ? (
                <Button
                  variant="outline"
                  size="sm"
                  loading={loadingLiveApple}
                  onClick={onForceLiveAppleSearch}
                >
                  <Globe2 className="size-3.5 text-blue-500" />
                  向 Apple 官方实时搜「{query.trim().slice(0, 18)}」
                </Button>
              ) : null}
              <Badge variant="secondary" className="font-mono tabular-nums">
                当前展示 {visibleApps.length} 款
                {d1MatchedCount > 0 ? ` (库内 ${d1MatchedCount})` : ""}
              </Badge>
            </div>
          </div>

          {/* Filter & Sort Controls */}
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between pt-1">
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center min-w-0">
              <SegmentedTabs
                ariaLabel="应用变现模式筛选"
                size="sm"
                items={MONETIZATION_TABS}
                value={monetization}
                onValueChange={onMonetizationChange}
              />
              <SegmentedTabs
                ariaLabel="应用选品信号筛选"
                size="sm"
                items={SIGNAL_TABS}
                value={signal}
                onValueChange={onSignalChange}
              />
            </div>

            <div className="w-full sm:w-60 shrink-0">
              <Select
                ariaLabel="应用列表排序方式"
                items={SORT_SELECT_ITEMS}
                value={sort}
                onValueChange={onSortChange}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {loading ? (
        <TableSkeleton rows={10} />
      ) : visibleApps.length === 0 ? (
        <Card>
          <CardContent className="py-14 text-center space-y-3">
            <div className="text-sm font-semibold">
              {signal === "starred"
                ? "你还没有加入盯盘的应用（点击任意应用右侧 ⭐ 即可收藏盯盘）"
                : query.trim()
                  ? `D1 本地情报仓未命中「${query}」`
                  : "当前筛选条件下暂无匹配应用"}
            </div>
            <p className="text-xs text-muted-foreground">
              {query.trim()
                ? "可以直接向 Apple 官方美区 App Store 实时检索该应用并查看完整内购、评分与版本树拆解。"
                : "可切换上方变现模式或信号筛选条件查看全部入库真机应用。"}
            </p>
            <div className="flex justify-center gap-2">
              {query.trim() ? (
                <Button
                  size="sm"
                  loading={loadingLiveApple}
                  onClick={onForceLiveAppleSearch}
                >
                  <Globe2 className="size-3.5" />
                  去 Apple 官方 App Store 实时拉取「{query.trim().slice(0, 24)}」
                </Button>
              ) : null}
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  onMonetizationChange("ALL");
                  onSignalChange("ALL");
                }}
              >
                重置应用筛选
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Mobile-Native App Cards (Zero Horizontal Scroll!) */}
          <div className="space-y-2.5 md:hidden">
            {visibleApps.map((app, idx) => {
              const aid = String(app.app_id);
              const rev = app.revenue_estimate;
              const isStarred = starredAppIds.includes(aid);
              const isCompared = comparedAppIds.includes(aid);
              const rawTiers: any[] = Array.isArray(app.iap_tiers)
                ? app.iap_tiers
                : [];
              const classifiedPreview = rawTiers.slice(0, 3).map((t) => {
                const norm = normalizeIapTierMonthly(t);
                return {
                  title: t.title,
                  price: t.price,
                  isSub: norm ? norm.isSubscription : Boolean(t.is_subscription),
                };
              });

              return (
                <Card
                  key={`mob-${aid}`}
                  onClick={() => onOpenApp(app)}
                  className="overflow-hidden cursor-pointer active:scale-[0.995] transition-transform"
                >
                  <CardContent className="p-3.5 space-y-2.5">
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        {app.icon_url_100 ? (
                          <img
                            src={app.icon_url_100}
                            loading="lazy"
                            alt=""
                            className="size-10 shrink-0 rounded-xl border border-border/70 object-cover"
                          />
                        ) : (
                          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-muted text-muted-foreground">
                            <Smartphone className="size-4" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[10px] text-muted-foreground">
                              #{idx + 1}
                            </span>
                            <span className="truncate text-sm font-semibold text-foreground">
                              {app.name}
                            </span>
                            {app.is_live_apple_lookup ? (
                              <Badge
                                variant="blue"
                                className="px-1 py-0 text-[9px] shrink-0"
                              >
                                实时
                              </Badge>
                            ) : null}
                          </div>
                          <div className="truncate text-[11px] text-muted-foreground tabular-nums">
                            {app.seller_name || "未知开发者"} ·{" "}
                            {app.rating ?? "-"}★ (
                            {formatCompactCount(app.rating_count || 0)})
                          </div>
                        </div>
                      </div>

                      {rev && rev.total_monthly_revenue_mid > 0 ? (
                        <div className="shrink-0 text-right font-mono tabular-nums">
                          <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                            {formatCompactUsd(rev.total_monthly_revenue_mid)}/m
                          </div>
                          <div className="text-[10px] text-muted-foreground">
                            {formatCompactCount(rev.monthly_downloads_mid)} 下载
                          </div>
                        </div>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-1">
                      {classifiedPreview.map((t, i) => (
                        <Badge
                          key={i}
                          variant={t.isSub ? "emerald" : "amber"}
                          className="px-1.5 py-0 font-mono text-[10px]"
                        >
                          {t.isSub ? "订" : "买"} {t.price}
                        </Badge>
                      ))}
                      {app.top_keyword ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenTrack(app.top_keyword);
                          }}
                          className="inline-flex items-center rounded border border-blue-500/25 bg-blue-500/10 px-1.5 py-0 text-[10px] font-medium text-blue-700 dark:text-blue-300 cursor-pointer"
                        >
                          #{app.best_search_rank || "?"} {app.top_keyword}
                        </button>
                      ) : null}
                      {app.days_since_update !== null &&
                      app.days_since_update !== undefined ? (
                        <span
                          className={cn(
                            "font-mono text-[10px] ml-auto",
                            app.days_since_update >= 180
                              ? "text-rose-600 dark:text-rose-400 font-medium"
                              : "text-muted-foreground"
                          )}
                        >
                          {app.days_since_update}d前更
                        </span>
                      ) : null}
                    </div>

                    <div
                      className="flex items-center gap-1.5 border-t border-border/60 pt-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Button
                        variant="outline"
                        size="sm"
                        className="flex-1 h-8"
                        onClick={() => onOpenApp(app)}
                      >
                        <Activity className="size-3.5 text-emerald-500" />
                        {app.is_live_apple_lookup ? "实时拆解" : "360°拆解"}
                      </Button>
                      <Button
                        variant={isCompared ? "secondary" : "outline"}
                        size="sm"
                        className="h-8 px-2.5"
                        onClick={() => onToggleCompareApp(app)}
                      >
                        <Scale className="size-3.5 text-emerald-500" />
                        {isCompared ? "已PK" : "PK"}
                      </Button>
                      <Button
                        variant={isStarred ? "default" : "outline"}
                        size="sm"
                        className="h-8 px-2.5"
                        onClick={() => onToggleStarApp(app)}
                        aria-label="盯盘收藏"
                      >
                        <Star
                          className={cn(
                            "size-3.5",
                            isStarred ? "fill-current" : "text-amber-500"
                          )}
                        />
                      </Button>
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
                      真机应用 / 开发者 / ID
                    </span>
                  </th>
                  <th
                    className="py-2.5 px-2.5 text-right cursor-pointer hover:text-foreground select-none"
                    onClick={() =>
                      onSortChange(
                        sort === "ratings_desc" ? "rating_asc" : "ratings_desc"
                      )
                    }
                  >
                    评分与体量
                    {sortIndicator("ratings_desc")}
                    {sortIndicator("rating_asc")}
                  </th>
                  <th className="py-2.5 px-2.5">L5 内购档位</th>
                  <th
                    className="py-2.5 px-2.5 text-right cursor-pointer hover:text-foreground select-none"
                    onClick={() =>
                      onSortChange(
                        sort === "revenue_desc"
                          ? "subscription_mrr_desc"
                          : "revenue_desc"
                      )
                    }
                  >
                    <span className="inline-flex items-center gap-1.5 justify-end">
                      <ProvenanceDot tier="estimated" />
                      估算月入 / 纯订
                      {sortIndicator("revenue_desc")}
                      {sortIndicator("subscription_mrr_desc")}
                    </span>
                  </th>
                  <th
                    className="py-2.5 px-2.5 text-right cursor-pointer hover:text-foreground select-none"
                    onClick={() =>
                      onSortChange(
                        sort === "newest_desc" ? "stale_desc" : "newest_desc"
                      )
                    }
                  >
                    上线 / 更新
                    {sortIndicator("newest_desc")}
                    {sortIndicator("stale_desc")}
                  </th>
                  <th className="py-2.5 px-2.5">关联赛道 & 跨区空白</th>
                  <th className="py-2.5 pl-2 pr-4 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {visibleApps.map((app, idx) => {
                  const aid = String(app.app_id);
                  const rev = app.revenue_estimate;
                  const isStarred = starredAppIds.includes(aid);
                  const isCompared = comparedAppIds.includes(aid);
                  const rawTiers: any[] = Array.isArray(app.iap_tiers)
                    ? app.iap_tiers
                    : [];
                  const classifiedPreview = rawTiers.slice(0, 3).map((t) => {
                    const norm = normalizeIapTierMonthly(t);
                    return {
                      title: t.title,
                      price: t.price,
                      isSub: norm ? norm.isSubscription : Boolean(t.is_subscription),
                    };
                  });

                  return (
                    <tr
                      key={aid}
                      onClick={() => onOpenApp(app)}
                      className="group cursor-pointer transition-colors hover:bg-accent/45"
                    >
                      <td className="py-2.5 pl-4 pr-2 font-mono text-[11px] text-muted-foreground tabular-nums">
                        {idx + 1}
                      </td>

                      <td className="py-2.5 px-2.5 max-w-[275px]">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {app.icon_url_100 ? (
                            <img
                              src={app.icon_url_100}
                              loading="lazy"
                              alt=""
                              className="size-9 shrink-0 rounded-lg border border-border/70 object-cover"
                            />
                          ) : (
                            <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-xs">
                              📱
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <a
                                href={app.store_url || "#"}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="truncate font-semibold text-foreground group-hover:text-blue-600 hover:underline dark:group-hover:text-blue-400"
                              >
                                {app.name}
                              </a>
                              <ExternalLink className="size-3 shrink-0 text-muted-foreground opacity-65" />
                              {app.is_live_apple_lookup ? (
                                <Badge
                                  variant="blue"
                                  className="px-1 py-0 text-[9.5px] shrink-0"
                                >
                                  🌐 实时
                                </Badge>
                              ) : null}
                              {app.is_rising_star ? (
                                <Badge
                                  variant="emerald"
                                  className="px-1 py-0 text-[9.5px] shrink-0"
                                >
                                  🚀 黑马
                                </Badge>
                              ) : null}
                            </div>
                            <div className="truncate text-[10.5px] text-muted-foreground tabular-nums">
                              {app.seller_name || "未知开发者"}
                              {app.studio_app_count >= 2
                                ? ` (矩阵${app.studio_app_count}款)`
                                : ""}{" "}
                              · {app.primary_genre || "App"} · id{aid}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums">
                        <div
                          className={cn(
                            "font-semibold",
                            app.rating && Number(app.rating) < 4.0
                              ? "text-rose-600 dark:text-rose-400"
                              : "text-foreground"
                          )}
                        >
                          {app.rating ?? "-"}★ (
                          {formatCompactCount(app.rating_count || 0)})
                        </div>
                        <div className="text-[10px] text-muted-foreground">
                          {app.best_chart_rank
                            ? `🏆 在榜 #${app.best_chart_rank}`
                            : app.current_version_rating &&
                                app.rating &&
                                app.current_version_rating < app.rating - 0.2
                              ? `🩸 现版 ${app.current_version_rating}★`
                              : `v${app.version || "-"}`}
                        </div>
                      </td>

                      <td className="py-2.5 px-2.5 max-w-[230px]">
                        {classifiedPreview.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {classifiedPreview.map((t, i) => (
                              <Badge
                                key={i}
                                variant={t.isSub ? "emerald" : "amber"}
                                title={`${t.title}: ${t.price} (${t.isSub ? "周期订阅" : "一次性买断"})`}
                                className="px-1.5 py-0 font-mono text-[10px]"
                              >
                                {t.isSub ? "订" : "买"} {t.price}
                              </Badge>
                            ))}
                            {rawTiers.length > 3 ? (
                              <span className="text-[10px] text-muted-foreground">
                                +{rawTiers.length - 3}
                              </span>
                            ) : null}
                          </div>
                        ) : app.has_iap_badge ? (
                          <Badge variant="outline" className="text-[10px]">
                            含内购 (点开可实时抓 L5)
                          </Badge>
                        ) : Number(app.download_price || 0) > 0 ? (
                          <Badge variant="amber" className="font-mono text-[10px]">
                            买断 ${app.download_price}
                          </Badge>
                        ) : (
                          <span className="text-[11px] text-muted-foreground">
                            免费 / 未检出内购
                          </span>
                        )}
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
                                : `买断 ${formatCompactUsd(rev.onetime_monthly_revenue_mid)} · `}
                              {formatCompactCount(rev.monthly_downloads_mid)} 下载
                            </div>
                          </div>
                        ) : (
                          <span className="text-[11px] text-muted-foreground">
                            {rev?.monthly_downloads_mid > 0
                              ? `${formatCompactCount(rev.monthly_downloads_mid)} 下载/月`
                              : "-"}
                          </span>
                        )}
                      </td>

                      <td className="py-2.5 px-2.5 text-right font-mono text-[11px] tabular-nums">
                        <div>
                          {app.age_days !== null && app.age_days !== undefined
                            ? `${app.age_days}天`
                            : "-"}
                        </div>
                        <div
                          className={cn(
                            "text-[10px]",
                            (app.days_since_update || 0) >= 180
                              ? "text-rose-600 dark:text-rose-400 font-medium"
                              : "text-muted-foreground"
                          )}
                        >
                          {app.days_since_update !== null &&
                          app.days_since_update !== undefined
                            ? `${app.days_since_update}d前更`
                            : "-"}
                        </div>
                      </td>

                      <td
                        className="py-2.5 px-2.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex flex-wrap items-center gap-1">
                          {app.top_keyword ? (
                            <button
                              type="button"
                              onClick={() => onOpenTrack(app.top_keyword)}
                              className="inline-flex items-center gap-1 rounded border border-blue-500/25 bg-blue-500/8 px-1.5 py-0.5 text-[10.5px] font-medium text-blue-700 hover:bg-blue-500/15 dark:text-blue-300 cursor-pointer"
                            >
                              #{app.best_search_rank || "?"} {app.top_keyword}
                            </button>
                          ) : null}
                          {(app.missing_tier1_locales || []).length > 0 ? (
                            <span className="font-mono text-[10px] text-muted-foreground">
                              缺{app.missing_tier1_locales.slice(0, 3).join("/")}
                            </span>
                          ) : null}
                        </div>
                      </td>

                      <td
                        className="py-2.5 pl-2 pr-4 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <Button
                            variant={isStarred ? "default" : "ghost"}
                            size="xs"
                            title={isStarred ? "取消盯盘收藏" : "收藏至我的盯盘应用"}
                            onClick={() => onToggleStarApp(app)}
                          >
                            <Star
                              className={cn(
                                "size-3",
                                isStarred ? "fill-current" : "text-amber-500"
                              )}
                            />
                          </Button>
                          <Button
                            variant={isCompared ? "secondary" : "ghost"}
                            size="xs"
                            title="加入同屏 PK 对比台 (最多 4 款)"
                            onClick={() => onToggleCompareApp(app)}
                          >
                            <Scale
                              className={cn(
                                "size-3",
                                isCompared
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-muted-foreground"
                              )}
                            />
                            {isCompared ? "已PK" : "PK"}
                          </Button>
                          <Button
                            variant="outline"
                            size="xs"
                            onClick={() => onOpenApp(app)}
                          >
                            <Activity className="size-3 text-emerald-500" />
                            {app.is_live_apple_lookup ? "实时拆解" : "360°拆解"}
                          </Button>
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
