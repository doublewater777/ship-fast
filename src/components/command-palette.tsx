import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import {
  Activity,
  ArrowUpRight,
  Briefcase,
  Building2,
  Crosshair,
  Download,
  Flame,
  Globe2,
  Loader2,
  Search,
  Smartphone,
  Sparkles,
  Table2,
  TrendingUp,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  formatCompactCount,
  formatCompactUsd,
} from "@/lib/revenue-estimator.js";

export type TerminalViewMode =
  | "table"
  | "cards"
  | "apps"
  | "movers"
  | "acquisitions"
  | "empires"
  | "portfolio";

export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: any[];
  movers?: any[];
  acquisitions?: any[];
  onSelectOpportunity: (keyword: string) => void;
  onOpenStandalone: (keyword: string) => void;
  onSelectAppTrajectory?: (app: any) => void;
  onSwitchView: (mode: TerminalViewMode) => void;
  onApplyPreset: (presetId: string) => void;
  onExportCsv: () => void;
}

export function CommandPalette({
  open,
  onOpenChange,
  items,
  onSelectOpportunity,
  onOpenStandalone,
  onSelectAppTrajectory,
  onSwitchView,
  onApplyPreset,
  onExportCsv,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [remoteApps, setRemoteApps] = useState<any[]>([]);
  const [searchingApps, setSearchingApps] = useState(false);
  const [loadingLiveApple, setLoadingLiveApple] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setActiveIndex(0);
      setRemoteApps([]);
      setSearchingApps(false);
      setLoadingLiveApple(false);
    }
  }, [open]);

  // Indexed D1 Search across ALL 5,614+ apps (+ automatic Apple live fallback when D1 returns 0)
  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setRemoteApps([]);
      setSearchingApps(false);
      return;
    }
    const ctrl = new AbortController();
    setSearchingApps(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/apps?q=${encodeURIComponent(trimmed)}&limit=8&live=auto`,
          { signal: ctrl.signal }
        );
        if (res.ok) {
          const data = await res.json();
          setRemoteApps(Array.isArray(data?.items) ? data.items : []);
        }
      } catch {
        // ignore aborted requests
      } finally {
        if (!ctrl.signal.aborted) setSearchingApps(false);
      }
    }, 150);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [open, query]);

  const forceLiveAppleSearch = useCallback(async () => {
    const trimmed = query.trim();
    if (!trimmed) return;
    setLoadingLiveApple(true);
    try {
      const res = await fetch(
        `/api/apps?q=${encodeURIComponent(trimmed)}&limit=12&live=1`
      );
      if (res.ok) {
        const data = await res.json();
        setRemoteApps(Array.isArray(data?.items) ? data.items : []);
        setActiveIndex(0);
      }
    } finally {
      setLoadingLiveApple(false);
    }
  }, [query]);

  const matchedTracks = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return items.slice(0, 6);
    return items
      .filter((it) => {
        const kw = String(it.keyword || "").toLowerCase();
        const cat = String(it.category || "").toLowerCase();
        const compNames = (it.top_competitors || [])
          .map((c: any) => `${c.name || ""} ${c.app_id || ""} ${c.seller_name || ""}`.toLowerCase())
          .join(" ");
        return (
          kw.includes(needle) ||
          cat.includes(needle) ||
          compNames.includes(needle)
        );
      })
      .slice(0, 7);
  }, [items, query]);

  // Unified keyboard navigation list across Apps -> Tracks -> Live Apple Fallback Action
  const navEntries = useMemo(() => {
    const entries: Array<
      | { kind: "app"; app: any }
      | { kind: "track"; track: any }
      | { kind: "live_apple" }
    > = [];
    if (onSelectAppTrajectory) {
      for (const app of remoteApps) {
        entries.push({ kind: "app", app });
      }
    }
    for (const track of matchedTracks) {
      entries.push({ kind: "track", track });
    }
    if (query.trim().length >= 2) {
      entries.push({ kind: "live_apple" });
    }
    return entries;
  }, [remoteApps, matchedTracks, onSelectAppTrajectory, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const runAndClose = (fn: () => void) => {
    fn();
    onOpenChange(false);
  };

  const handleInputKeyDown = (e: React.KeyboardEvent) => {
    const total = navEntries.length;
    if (!total) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % total);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + total) % total);
    } else if (e.key === "Enter" && navEntries[activeIndex]) {
      e.preventDefault();
      const target = navEntries[activeIndex];
      if (target.kind === "app" && onSelectAppTrajectory) {
        runAndClose(() => onSelectAppTrajectory(target.app));
      } else if (target.kind === "track") {
        runAndClose(() => onSelectOpportunity(target.track.keyword));
      } else if (target.kind === "live_apple") {
        forceLiveAppleSearch();
      }
    }
  };

  const appOffset = 0;
  const trackOffset = onSelectAppTrajectory ? remoteApps.length : 0;
  const liveActionIndex = trackOffset + matchedTracks.length;

  return (
    <BaseDialog.Root open={open} onOpenChange={onOpenChange}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="animate-sf-fade fixed inset-0 z-[65] bg-black/55 backdrop-blur-[3px]" />
        <BaseDialog.Popup
          aria-label="全局真机应用与赛道快搜面板"
          className="animate-sf-cmd fixed left-1/2 top-3 sm:top-[10%] z-[65] flex w-[94vw] sm:w-[min(720px,94vw)] max-h-[84dvh] -translate-x-1/2 flex-col overflow-hidden rounded-2xl border border-border bg-popover text-popover-foreground shadow-2xl outline-none"
        >
          <div className="flex items-center gap-2.5 border-b border-border/80 px-3.5 sm:px-4 py-2.5 sm:py-3">
            {searchingApps || loadingLiveApple ? (
              <Loader2 className="size-4 shrink-0 animate-spin text-emerald-500" />
            ) : (
              <Search className="size-4 shrink-0 text-muted-foreground" />
            )}
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleInputKeyDown}
              placeholder="搜全库 5,614+ App、赛道、开发者或粘贴商店链接…"
              className="h-8 sm:h-7 flex-1 bg-transparent text-base sm:text-xs text-foreground placeholder:text-muted-foreground outline-none"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="rounded px-1.5 py-0.5 text-[10.5px] text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
              >
                清空
              </button>
            ) : null}
            <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
              ESC
            </kbd>
          </div>

          <div className="max-h-[68vh] overflow-y-auto p-2 space-y-3">
            {!query.trim() ? (
              <div>
                <div className="px-2 pb-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground/80">
                  投研工作台与一键选品策略
                </div>
                <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => runAndClose(() => onSwitchView("apps"))}
                    className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent transition-colors cursor-pointer"
                  >
                    <Smartphone className="size-3.5 text-blue-500 shrink-0" />
                    <span>打开「真机应用总库 (5,614+ 全量检索)」</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => runAndClose(() => onSwitchView("portfolio"))}
                    className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent transition-colors cursor-pointer"
                  >
                    <Briefcase className="size-3.5 text-emerald-500 shrink-0" />
                    <span>打开「立项组合沙盘 & 回报模拟器」</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      runAndClose(() => onSwitchView("acquisitions"))
                    }
                    className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent transition-colors cursor-pointer"
                  >
                    <Crosshair className="size-3.5 text-amber-500 shrink-0" />
                    <span>打开「断更并购 & 竞品词截胡雷达」</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => runAndClose(() => onSwitchView("movers"))}
                    className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent transition-colors cursor-pointer"
                  >
                    <Activity className="size-3.5 text-emerald-500 shrink-0" />
                    <span>打开「异动飙升 & 改价/差评预警榜」</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => runAndClose(() => onSwitchView("empires"))}
                    className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent transition-colors cursor-pointer"
                  >
                    <Building2 className="size-3.5 text-violet-500 shrink-0" />
                    <span>打开「多包矩阵工作室帝国榜」</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      runAndClose(() => onApplyPreset("must_follow"))
                    }
                    className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent transition-colors cursor-pointer"
                  >
                    <Sparkles className="size-3.5 text-emerald-500 shrink-0" />
                    <span>筛选 S/A 级优先调研赛道 (去假蓝海)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => runAndClose(() => onApplyPreset("cash_cow"))}
                    className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent transition-colors cursor-pointer"
                  >
                    <TrendingUp className="size-3.5 text-emerald-500 shrink-0" />
                    <span>筛选高现金流赛道 (月入 ≥$25k)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      runAndClose(() => onApplyPreset("pain_snipe"))
                    }
                    className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent transition-colors cursor-pointer"
                  >
                    <Flame className="size-3.5 text-rose-500 shrink-0" />
                    <span>筛选老品口碑崩盘可截胡赛道</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      runAndClose(() => onApplyPreset("locale_arb"))
                    }
                    className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent transition-colors cursor-pointer"
                  >
                    <Globe2 className="size-3.5 text-violet-500 shrink-0" />
                    <span>筛选德日法西跨区套利赛道</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => runAndClose(onExportCsv)}
                    className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent transition-colors cursor-pointer"
                  >
                    <Download className="size-3.5 text-muted-foreground shrink-0" />
                    <span>导出当前尽调数据室 (.CSV)</span>
                  </button>
                </div>
              </div>
            ) : null}

            {/* Global Apps Search Section (All 5,614 D1 Apps + Live Apple App Store Fallback) */}
            {query.trim() && onSelectAppTrajectory ? (
              <div>
                <div className="flex items-center justify-between px-2 pb-1 text-[10.5px] font-medium text-muted-foreground">
                  <span>
                    📱 真机应用检索（命中 {remoteApps.length} 款 · 回车直开 360° 内购与时序拆解）
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      runAndClose(() => {
                        onSwitchView("apps");
                      })
                    }
                    className="text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
                  >
                    在应用总库展开 →
                  </button>
                </div>
                {remoteApps.length === 0 && !searchingApps ? (
                  <div className="rounded-lg border border-dashed border-border px-3 py-3 text-center text-xs text-muted-foreground">
                    D1 本地仓暂未收录「{query}」，点击下方按钮可实时向 Apple 官方 App Store 拉取并拆解
                  </div>
                ) : (
                  <div className="space-y-0.5">
                    {remoteApps.map((app, idx) => {
                      const navIdx = appOffset + idx;
                      const rev = app.revenue_estimate;
                      return (
                        <div
                          key={app.app_id}
                          onMouseEnter={() => setActiveIndex(navIdx)}
                          className={cn(
                            "flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors",
                            navIdx === activeIndex
                              ? "bg-accent"
                              : "hover:bg-accent/70"
                          )}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              runAndClose(() => onSelectAppTrajectory(app))
                            }
                            className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
                          >
                            {app.icon_url_100 ? (
                              <img
                                src={app.icon_url_100}
                                alt=""
                                className="size-6 shrink-0 rounded-md border border-border/60 object-cover"
                              />
                            ) : (
                              <div className="flex size-6 shrink-0 items-center justify-center rounded-md border border-border bg-muted text-[10px]">
                                📱
                              </div>
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate font-semibold text-foreground">
                                  {app.name}
                                </span>
                                {app.is_live_apple_lookup ? (
                                  <Badge
                                    variant="blue"
                                    className="px-1 py-0 text-[9.5px] shrink-0"
                                  >
                                    🌐 Apple实时
                                  </Badge>
                                ) : null}
                                {(app.iap_tiers || []).length > 0 ? (
                                  <Badge
                                    variant="emerald"
                                    className="px-1 py-0 text-[9.5px] shrink-0"
                                  >
                                    L5内购×{app.iap_tiers.length}
                                  </Badge>
                                ) : null}
                              </div>
                              <div className="truncate text-[10.5px] text-muted-foreground tabular-nums">
                                {app.seller_name || "未知开发者"} ·{" "}
                                {app.rating ?? "-"}★ (
                                {formatCompactCount(app.rating_count || 0)}) · id
                                {app.app_id}
                                {app.top_keyword
                                  ? ` · 赛道 #${app.best_search_rank || "?"} ${app.top_keyword}`
                                  : ""}
                              </div>
                            </div>
                          </button>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {rev?.total_monthly_revenue_mid > 0 ? (
                              <Badge
                                variant="emerald"
                                className="font-mono text-[10px] tabular-nums"
                              >
                                {formatCompactUsd(rev.total_monthly_revenue_mid)}/mo
                              </Badge>
                            ) : null}
                            {app.top_keyword ? (
                              <button
                                type="button"
                                title={`解剖所属赛道：${app.top_keyword}`}
                                onClick={() =>
                                  runAndClose(() =>
                                    onSelectOpportunity(app.top_keyword)
                                  )
                                }
                                className="rounded border border-border/70 bg-background px-1.5 py-0.5 text-[10px] text-muted-foreground hover:text-foreground cursor-pointer"
                              >
                                #{app.top_keyword}
                              </button>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : null}

            {/* Tracks Search Section */}
            <div>
              <div className="px-2 pb-1 text-[10.5px] font-medium text-muted-foreground">
                🎯 机会赛道检索（{matchedTracks.length} 条 · ↑↓ 选择 · Enter 解剖）
              </div>
              {matchedTracks.length === 0 ? (
                <div className="px-3 py-3 text-center text-xs text-muted-foreground">
                  未匹配到包含「{query}」的已扫赛道
                </div>
              ) : (
                <div className="space-y-0.5">
                  {matchedTracks.map((it, idx) => {
                    const navIdx = trackOffset + idx;
                    return (
                      <div
                        key={it.keyword}
                        onMouseEnter={() => setActiveIndex(navIdx)}
                        className={cn(
                          "flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs transition-colors",
                          navIdx === activeIndex
                            ? "bg-accent"
                            : "hover:bg-accent/70"
                        )}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            runAndClose(() => onSelectOpportunity(it.keyword))
                          }
                          className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
                        >
                          <span className="font-mono text-[11px] font-bold text-emerald-600 dark:text-emerald-400 tabular-nums w-9 shrink-0">
                            {Number(it.opportunity_score || 0).toFixed(1)}
                          </span>
                          <span className="truncate font-medium">
                            {it.keyword}
                          </span>
                          {it.asa_popularity ? (
                            <Badge
                              variant="emerald"
                              className="px-1 py-0 font-mono text-[9.5px] shrink-0"
                            >
                              🍏SP {it.asa_popularity}
                            </Badge>
                          ) : null}
                          <span className="truncate text-[11px] text-muted-foreground">
                            {it.category}
                          </span>
                        </button>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {it.market_estimate?.total_monthly_revenue_mid > 0 ? (
                            <Badge
                              variant="emerald"
                              className="font-mono text-[10px] tabular-nums"
                            >
                              {formatCompactUsd(
                                it.market_estimate.total_monthly_revenue_mid
                              )}
                              /mo
                            </Badge>
                          ) : null}
                          <button
                            type="button"
                            title="打开独立深度报告页"
                            onClick={() =>
                              runAndClose(() => onOpenStandalone(it.keyword))
                            }
                            className="inline-flex size-6 items-center justify-center rounded border border-border/70 bg-background text-muted-foreground hover:text-foreground cursor-pointer"
                          >
                            <ArrowUpRight className="size-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 1-Click Live Apple App Store Query Trigger */}
            {query.trim().length >= 2 ? (
              <div className="border-t border-border/70 pt-2">
                <button
                  type="button"
                  onMouseEnter={() => setActiveIndex(liveActionIndex)}
                  onClick={forceLiveAppleSearch}
                  className={cn(
                    "flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs transition-colors cursor-pointer",
                    activeIndex === liveActionIndex
                      ? "bg-blue-500/15 text-blue-700 dark:text-blue-300"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground"
                  )}
                >
                  <span className="flex items-center gap-2">
                    {loadingLiveApple ? (
                      <Loader2 className="size-3.5 animate-spin text-blue-500" />
                    ) : (
                      <Globe2 className="size-3.5 text-blue-500" />
                    )}
                    <span>
                      向 Apple 官方美区 App Store 实时检索「
                      <strong className="text-foreground">{query.trim()}</strong>
                      」（含未入库新应用）
                    </span>
                  </span>
                  <Badge variant="outline" className="text-[10px]">
                    实时拉取
                  </Badge>
                </button>
              </div>
            ) : null}
          </div>

          <div className="flex items-center justify-between border-t border-border/80 bg-muted/35 px-4 py-2 text-[10.5px] text-muted-foreground">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <kbd className="rounded border border-border bg-background px-1 font-mono text-[9.5px]">↑↓</kbd>
                切换
              </span>
              <span className="inline-flex items-center gap-1">
                <kbd className="rounded border border-border bg-background px-1 font-mono text-[9.5px]">↵</kbd>
                打开
              </span>
              <span className="inline-flex items-center gap-1">
                <kbd className="rounded border border-border bg-background px-1 font-mono text-[9.5px]">ESC</kbd>
                关闭
              </span>
            </div>
            <span className="font-mono text-[10px] opacity-80">
              支持直接粘贴 apps.apple.com 链接或 App ID
            </span>
          </div>
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}
