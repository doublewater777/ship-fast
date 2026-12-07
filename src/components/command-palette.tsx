import React, { useEffect, useMemo, useState } from "react";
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
  LayoutGrid,
  Search,
  Sparkles,
  Table2,
  TrendingUp,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { formatCompactUsd } from "@/lib/revenue-estimator.js";

export type TerminalViewMode =
  | "table"
  | "cards"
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
  movers = [],
  acquisitions = [],
  onSelectOpportunity,
  onOpenStandalone,
  onSelectAppTrajectory,
  onSwitchView,
  onApplyPreset,
  onExportCsv,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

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
    }
  }, [open]);

  const matchedTracks = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return items.slice(0, 7);
    return items
      .filter((it) => {
        const kw = String(it.keyword || "").toLowerCase();
        const cat = String(it.category || "").toLowerCase();
        const compNames = (it.top_competitors || [])
          .map((c: any) => String(c.name || "").toLowerCase())
          .join(" ");
        return (
          kw.includes(needle) ||
          cat.includes(needle) ||
          compNames.includes(needle)
        );
      })
      .slice(0, 9);
  }, [items, query]);

  const matchedApps = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return [];
    const seen = new Set<string>();
    const combined = [...movers, ...acquisitions];
    const out: any[] = [];
    for (const app of combined) {
      const id = String(app?.app_id || "");
      if (!id || seen.has(id)) continue;
      const hay = `${app.name || ""} ${app.subtitle || ""} ${app.seller_name || ""}`.toLowerCase();
      if (hay.includes(needle)) {
        seen.add(id);
        out.push(app);
        if (out.length >= 6) break;
      }
    }
    return out;
  }, [movers, acquisitions, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const runAndClose = (fn: () => void) => {
    fn();
    onOpenChange(false);
  };

  const handleInputKeyDown = (e: React.KeyboardEvent) => {
    const total = matchedTracks.length;
    if (!total) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % total);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + total) % total);
    } else if (e.key === "Enter" && matchedTracks[activeIndex]) {
      e.preventDefault();
      const target = matchedTracks[activeIndex];
      runAndClose(() => onSelectOpportunity(target.keyword));
    }
  };

  return (
    <BaseDialog.Root open={open} onOpenChange={onOpenChange}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="fixed inset-0 z-[65] bg-black/50 backdrop-blur-[2px]" />
        <BaseDialog.Popup
          aria-label="全局命令与赛道快搜面板"
          className="fixed left-1/2 top-[12%] z-[65] flex w-[min(680px,92vw)] -translate-x-1/2 flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-2xl outline-none"
        >
          <div className="flex items-center gap-2.5 border-b border-border px-3.5 py-2.5">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleInputKeyDown}
              placeholder="搜赛道、异动黑马、断更并购标的，或 ↑↓ 回车直达…"
              className="h-7 flex-1 bg-transparent text-xs text-foreground placeholder:text-muted-foreground outline-none"
            />
            <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
              ESC
            </kbd>
          </div>

          <div className="max-h-[66vh] overflow-y-auto p-2 space-y-3">
            {!query.trim() ? (
              <div>
                <div className="px-2 pb-1 text-[10.5px] font-medium text-muted-foreground">
                  六大机构级投研视角与一键选品策略
                </div>
                <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => runAndClose(() => onSwitchView("portfolio"))}
                    className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent cursor-pointer"
                  >
                    <Briefcase className="size-3.5 text-emerald-500 shrink-0" />
                    <span>💼 打开「立项组合沙盘 & 基金回报模拟器」</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      runAndClose(() => onSwitchView("acquisitions"))
                    }
                    className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent cursor-pointer"
                  >
                    <Crosshair className="size-3.5 text-rose-500 shrink-0" />
                    <span>🎯 打开「断更老品并购 & 竞品词截胡雷达」</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => runAndClose(() => onSwitchView("movers"))}
                    className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent cursor-pointer"
                  >
                    <Activity className="size-3.5 text-emerald-500 shrink-0" />
                    <span>⚡ 打开「7–30天竞品异动飙升预警榜」</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => runAndClose(() => onSwitchView("empires"))}
                    className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent cursor-pointer"
                  >
                    <Building2 className="size-3.5 text-violet-500 shrink-0" />
                    <span>🐋 打开「多包矩阵工作室帝国榜」</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      runAndClose(() => onApplyPreset("blue_ocean"))
                    }
                    className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent cursor-pointer"
                  >
                    <Sparkles className="size-3.5 text-blue-500 shrink-0" />
                    <span>💎 筛选蓝海高胜率赛道 (≥65分·低拥挤)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => runAndClose(() => onApplyPreset("cash_cow"))}
                    className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent cursor-pointer"
                  >
                    <TrendingUp className="size-3.5 text-emerald-500 shrink-0" />
                    <span>💰 筛选高现金流赛道 (Top5 月总收入 ≥$25k)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      runAndClose(() => onApplyPreset("pain_snipe"))
                    }
                    className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent cursor-pointer"
                  >
                    <Flame className="size-3.5 text-rose-500 shrink-0" />
                    <span>🔥 筛选老品口碑崩盘可截胡赛道</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      runAndClose(() => onApplyPreset("locale_arb"))
                    }
                    className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent cursor-pointer"
                  >
                    <Globe2 className="size-3.5 text-violet-500 shrink-0" />
                    <span>🌍 筛选德日法西跨区套利赛道</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => runAndClose(() => onSwitchView("table"))}
                    className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent cursor-pointer"
                  >
                    <Table2 className="size-3.5 text-muted-foreground shrink-0" />
                    <span>切换至「投研矩阵表 (Pro Table)」</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => runAndClose(onExportCsv)}
                    className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent cursor-pointer"
                  >
                    <Download className="size-3.5 text-muted-foreground shrink-0" />
                    <span>导出当前赛道尽调数据室 (.CSV)</span>
                  </button>
                </div>
              </div>
            ) : null}

            {matchedApps.length > 0 && onSelectAppTrajectory ? (
              <div>
                <div className="px-2 pb-1 text-[10.5px] font-medium text-muted-foreground">
                  匹配真机应用 · 点击直开 30 天双轴曲线（{matchedApps.length} 款）
                </div>
                <div className="space-y-0.5">
                  {matchedApps.map((app) => (
                    <button
                      key={app.app_id}
                      type="button"
                      onClick={() =>
                        runAndClose(() => onSelectAppTrajectory(app))
                      }
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-accent cursor-pointer"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {app.icon_url_100 ? (
                          <img
                            src={app.icon_url_100}
                            alt=""
                            className="size-5 shrink-0 rounded border border-border/60 object-cover"
                          />
                        ) : null}
                        <span className="truncate font-medium">{app.name}</span>
                        <span className="truncate text-[11px] text-muted-foreground">
                          {app.seller_name}
                        </span>
                      </div>
                      <Badge variant="secondary" className="text-[10px]">
                        30天双轴曲线
                      </Badge>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <div>
              <div className="px-2 pb-1 text-[10.5px] font-medium text-muted-foreground">
                赛道实时检索（{matchedTracks.length} 条 · ↑↓ 选择 · Enter 解剖）
              </div>
              {matchedTracks.length === 0 ? (
                <div className="px-3 py-6 text-center text-xs text-muted-foreground">
                  未匹配到包含「{query}」的赛道
                </div>
              ) : (
                <div className="space-y-0.5">
                  {matchedTracks.map((it, idx) => (
                    <div
                      key={it.keyword}
                      className={cn(
                        "flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs transition-colors",
                        idx === activeIndex ? "bg-accent" : "hover:bg-accent/70"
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
                            {formatCompactUsd(it.market_estimate.total_monthly_revenue_mid)}/mo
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
                  ))}
                </div>
              )}
            </div>
          </div>
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}
