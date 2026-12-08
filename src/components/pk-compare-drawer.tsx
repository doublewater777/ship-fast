import React, { useMemo } from "react";
import {
  Activity,
  ArrowUpRight,
  Copy,
  Scale,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { SegmentedTabs } from "@/components/ui/tabs";
import {
  formatCompactCount,
  formatCompactUsd,
} from "@/lib/revenue-estimator.js";
import { buildVentureThesis } from "@/lib/venture-intelligence.js";
import { cn } from "@/lib/utils";

export interface PkCompareDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: "tracks" | "apps";
  onModeChange: (mode: "tracks" | "apps") => void;
  comparedTracks: any[];
  onRemoveTrack: (keyword: string) => void;
  onClearTracks: () => void;
  comparedApps: any[];
  onRemoveApp: (appId: string) => void;
  onClearApps: () => void;
  shortlistKeywords: string[];
  onToggleShortlist: (keyword: string) => void;
  onOpenTrackDossier: (keyword: string) => void;
  onOpenStandaloneTrack: (keyword: string) => void;
  onOpenAppModal: (app: any) => void;
}

export function PkCompareFloatingDock({
  comparedTracks,
  comparedApps,
  onOpenModal,
  onClearAll,
}: {
  comparedTracks: any[];
  comparedApps: any[];
  onOpenModal: (mode: "tracks" | "apps") => void;
  onClearAll: () => void;
}) {
  const trackCnt = comparedTracks.length;
  const appCnt = comparedApps.length;
  if (trackCnt === 0 && appCnt === 0) return null;

  return (
    <div className="animate-sf-dock fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom,0px))] lg:bottom-4 left-1/2 z-40 flex max-w-[94vw] -translate-x-1/2 items-center gap-2 sm:gap-2.5 rounded-full border border-emerald-500/35 bg-popover/95 px-3 sm:px-4 py-2 text-xs shadow-2xl ring-1 ring-emerald-500/15 backdrop-blur-md">
      <Scale className="size-4 text-emerald-500 shrink-0" />
      <span className="font-semibold hidden sm:inline">PK 对比篮</span>
      {trackCnt > 0 ? (
        <Button
          size="xs"
          variant="emerald"
          onClick={() => onOpenModal("tracks")}
        >
          对比 {trackCnt} 条赛道
        </Button>
      ) : null}
      {appCnt > 0 ? (
        <Button
          size="xs"
          variant={trackCnt > 0 ? "secondary" : "emerald"}
          onClick={() => onOpenModal("apps")}
        >
          对比 {appCnt} 款应用
        </Button>
      ) : null}
      <button
        type="button"
        title="清空对比篮"
        onClick={onClearAll}
        className="ml-1 inline-flex items-center gap-0.5 text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
      >
        <Trash2 className="size-3.5" />
        清空
      </button>
    </div>
  );
}

export function PkCompareDialog({
  open,
  onOpenChange,
  mode,
  onModeChange,
  comparedTracks,
  onRemoveTrack,
  onClearTracks,
  comparedApps,
  onRemoveApp,
  onClearApps,
  shortlistKeywords,
  onToggleShortlist,
  onOpenTrackDossier,
  onOpenStandaloneTrack,
  onOpenAppModal,
}: PkCompareDrawerProps) {
  const enrichedTracks = useMemo(
    () =>
      comparedTracks.map((t) => ({
        ...t,
        thesis: buildVentureThesis(t, t.market_estimate),
      })),
    [comparedTracks]
  );

  const bestTrackScore = useMemo(
    () =>
      Math.max(0, ...enrichedTracks.map((t) => Number(t.opportunity_score || 0))),
    [enrichedTracks]
  );
  const bestTrackRev = useMemo(
    () =>
      Math.max(
        0,
        ...enrichedTracks.map((t) =>
          Number(t.market_estimate?.total_monthly_revenue_mid || 0)
        )
      ),
    [enrichedTracks]
  );
  const bestAppRev = useMemo(
    () =>
      Math.max(
        0,
        ...comparedApps.map((a) =>
          Number(a.revenue_estimate?.total_monthly_revenue_mid || 0)
        )
      ),
    [comparedApps]
  );

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      className="w-[min(1120px,96vw)] max-h-[92vh]"
      title={
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 font-bold">
            <Scale className="size-4 text-emerald-500" />
            选品赛道 & 竞品真机同屏 PK 决策矩阵
          </span>
          <SegmentedTabs
            ariaLabel="切换对比对象类型"
            size="sm"
            items={[
              {
                value: "tracks",
                label: `赛道 PK (${comparedTracks.length}/4)`,
              },
              {
                value: "apps",
                label: `真机应用 PK (${comparedApps.length}/4)`,
              },
            ]}
            value={mode}
            onValueChange={(v) => onModeChange(v as "tracks" | "apps")}
          />
        </div>
      }
      description="绿色高亮代表该行指标在当前候选池中最优；支持一键入池、打开 360° 曲线或复制 Cursor 立项规格书"
      footer={
        <div className="flex w-full items-center justify-between">
          <Button
            variant="outline"
            size="sm"
            onClick={mode === "tracks" ? onClearTracks : onClearApps}
          >
            <Trash2 className="size-3.5" />
            清空当前对比列
          </Button>
          <Button size="sm" onClick={() => onOpenChange(false)}>
            完成对比
          </Button>
        </div>
      }
    >
      {mode === "tracks" ? (
        enrichedTracks.length === 0 ? (
          <div className="py-12 text-center text-xs text-muted-foreground">
            尚未选择要对比的赛道——在「投研矩阵表」任意赛道行点击右侧「PK」按钮即可加入（最多 4 条并排对比）。
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border bg-muted/45">
                  <th className="sticky left-0 z-10 bg-muted/95 backdrop-blur w-32 sm:w-40 py-3 pl-3 pr-2 font-semibold text-muted-foreground border-r border-border/60">
                    核心投研维度
                  </th>
                  {enrichedTracks.map((t) => (
                    <th key={t.keyword} className="min-w-[200px] p-3 align-top">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-bold text-foreground">
                            {t.keyword}
                          </div>
                          <div className="text-[11px] font-normal text-muted-foreground">
                            {t.category}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onRemoveTrack(t.keyword)}
                          className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
                        >
                          <X className="size-3.5" />
                        </button>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                <tr>
                  <td className="py-2.5 pl-3.5 pr-2 font-medium text-muted-foreground">
                    🍏 官方 Apple Ads 热度
                  </td>
                  {enrichedTracks.map((t) => (
                    <td key={t.keyword} className="p-2.5 font-mono">
                      {t.asa_popularity !== null && t.asa_popularity !== undefined ? (
                        <Badge variant="emerald">🍏 SP {t.asa_popularity}/100</Badge>
                      ) : (
                        <span className="text-muted-foreground">未命中Top热词</span>
                      )}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pl-3.5 pr-2 font-medium text-muted-foreground">
                    🧠 AI 胜率总分
                  </td>
                  {enrichedTracks.map((t) => {
                    const sc = Number(t.opportunity_score || 0);
                    return (
                      <td
                        key={t.keyword}
                        className={cn(
                          "p-2.5 font-mono text-sm font-bold",
                          sc === bestTrackScore && bestTrackScore > 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : ""
                        )}
                      >
                        {sc.toFixed(1)} / 100
                      </td>
                    );
                  })}
                </tr>
                <tr>
                  <td className="py-2.5 pl-3.5 pr-2 font-medium text-muted-foreground">
                    🧠 可跟进评级 & 起量引擎
                  </td>
                  {enrichedTracks.map((t) => (
                    <td key={t.keyword} className="p-2.5">
                      <div className="flex flex-wrap items-center gap-1">
                        <Badge
                          variant={
                            t.replicability?.grade === "S" ||
                            t.replicability?.grade === "A"
                              ? "emerald"
                              : t.replicability?.grade === "D"
                                ? "rose"
                                : "amber"
                          }
                        >
                          {t.replicability?.grade || "B"}级 ({t.replicability?.score || 0}分)
                        </Badge>
                        {t.replicability?.dominant_engine ? (
                          <span className="text-[11px] text-muted-foreground">
                            {t.replicability.dominant_engine.shortLabel} ~
                            {t.replicability.dominant_engine.pct}%
                          </span>
                        ) : null}
                      </div>
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pl-3.5 pr-2 font-medium text-muted-foreground">
                    📐 Top-5 估算总月收入
                  </td>
                  {enrichedTracks.map((t) => {
                    const rev = Number(
                      t.market_estimate?.total_monthly_revenue_mid || 0
                    );
                    return (
                      <td
                        key={t.keyword}
                        className={cn(
                          "p-2.5 font-mono",
                          rev === bestTrackRev && bestTrackRev > 0
                            ? "font-bold text-emerald-600 dark:text-emerald-400"
                            : ""
                        )}
                      >
                        {formatCompactUsd(rev)} / 月
                        <div className="text-[10.5px] font-normal text-muted-foreground">
                          区间 {formatCompactUsd(t.market_estimate?.total_monthly_revenue_low)}–
                          {formatCompactUsd(t.market_estimate?.total_monthly_revenue_high)}
                        </div>
                      </td>
                    );
                  })}
                </tr>
                <tr>
                  <td className="py-2.5 pl-3.5 pr-2 font-medium text-muted-foreground">
                    📐 纯订阅 MRR vs 买断
                  </td>
                  {enrichedTracks.map((t) => (
                    <td key={t.keyword} className="p-2.5 font-mono text-[11px]">
                      订阅 {formatCompactUsd(t.market_estimate?.subscription_mrr_mid || 0)}
                      {" · "}
                      买断 {formatCompactUsd(t.market_estimate?.onetime_monthly_revenue_mid || 0)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pl-3.5 pr-2 font-medium text-muted-foreground">
                    🍏 竞争门槛 (中位评论 / 90d新包)
                  </td>
                  {enrichedTracks.map((t) => (
                    <td key={t.keyword} className="p-2.5 font-mono">
                      {formatCompactCount(t.median_rating_count || 0)} 评 ·{" "}
                      {t.clone_stampede_count || 0} 款新克隆
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pl-3.5 pr-2 font-medium text-muted-foreground">
                    🍏 痛点老品数 & 缺失语系
                  </td>
                  {enrichedTracks.map((t) => (
                    <td key={t.keyword} className="p-2.5">
                      <div>{t.pain_target_count || 0} 款低分/断更靶子</div>
                      <div className="font-mono text-[10.5px] text-muted-foreground">
                        缺 {(t.missing_locales_hint || []).join("/") || "无明显空白"}
                      </div>
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pl-3.5 pr-2 font-medium text-muted-foreground">
                    📐 ASA 最高出价红线 (CPT)
                  </td>
                  {enrichedTracks.map((t) => (
                    <td key={t.keyword} className="p-2.5 font-mono">
                      CPT ≤ ${t.thesis?.unit_economics?.max_asa_cpt_usd || "-"} · 年卡 $
                      {t.thesis?.paywall?.annual_usd || "-"}/yr
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pl-3.5 pr-2 font-medium text-muted-foreground">
                    立项执行动作
                  </td>
                  {enrichedTracks.map((t) => {
                    const inPool = shortlistKeywords.includes(t.keyword);
                    return (
                      <td key={t.keyword} className="p-2.5">
                        <div className="flex flex-wrap gap-1.5">
                          <Button
                            size="xs"
                            variant={inPool ? "default" : "outline"}
                            onClick={() => onToggleShortlist(t.keyword)}
                          >
                            <Star
                              className={cn(
                                "size-3",
                                inPool ? "fill-current" : "text-amber-500"
                              )}
                            />
                            {inPool ? "已入池" : "入池"}
                          </Button>
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() => {
                              onOpenChange(false);
                              onOpenTrackDossier(t.keyword);
                            }}
                          >
                            解剖
                          </Button>
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => {
                              onOpenChange(false);
                              onOpenStandaloneTrack(t.keyword);
                            }}
                          >
                            <ArrowUpRight className="size-3.5" />
                          </Button>
                          <Button
                            size="xs"
                            variant="ghost"
                            title="复制立项包"
                            onClick={async () => {
                              await navigator.clipboard.writeText(
                                t.cursor_brief_preview || ""
                              );
                              toast.success(`已复制「${t.keyword}」立项规格书`);
                            }}
                          >
                            <Copy className="size-3" />
                          </Button>
                        </div>
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </div>
        )
      ) : comparedApps.length === 0 ? (
        <div className="py-12 text-center text-xs text-muted-foreground">
          尚未选择要对比的真机应用——在「📱 真机应用库」任意应用行点击「PK」按钮即可加入（最多 4 款并排对比）。
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border bg-muted/45">
                <th className="w-40 py-3 pl-3.5 pr-2 font-semibold text-muted-foreground">
                  真机竞品维度
                </th>
                {comparedApps.map((a) => (
                  <th key={a.app_id} className="min-w-[210px] p-3 align-top">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {a.icon_url_100 ? (
                          <img
                            src={a.icon_url_100}
                            alt=""
                            className="size-7 shrink-0 rounded-md border border-border object-cover"
                          />
                        ) : null}
                        <div className="min-w-0">
                          <div className="truncate text-xs font-bold text-foreground">
                            {a.name}
                          </div>
                          <div className="truncate text-[10.5px] font-normal text-muted-foreground">
                            {a.seller_name} · id{a.app_id}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onRemoveApp(String(a.app_id))}
                        className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
                      >
                        <X className="size-3.5" />
                      </button>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              <tr>
                <td className="py-2.5 pl-3.5 pr-2 font-medium text-muted-foreground">
                  🍏 评分与累计评分数
                </td>
                {comparedApps.map((a) => (
                  <td key={a.app_id} className="p-2.5 font-mono">
                    <strong>{a.rating ?? "-"}★</strong> (
                    {formatCompactCount(a.rating_count || 0)} 评)
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 pl-3.5 pr-2 font-medium text-muted-foreground">
                  📐 估算总月收入
                </td>
                {comparedApps.map((a) => {
                  const rev = Number(
                    a.revenue_estimate?.total_monthly_revenue_mid || 0
                  );
                  return (
                    <td
                      key={a.app_id}
                      className={cn(
                        "p-2.5 font-mono",
                        rev === bestAppRev && bestAppRev > 0
                          ? "font-bold text-emerald-600 dark:text-emerald-400"
                          : ""
                      )}
                    >
                      {formatCompactUsd(rev)} / 月
                    </td>
                  );
                })}
              </tr>
              <tr>
                <td className="py-2.5 pl-3.5 pr-2 font-medium text-muted-foreground">
                  📐 纯订阅 MRR vs 买断
                </td>
                {comparedApps.map((a) => (
                  <td key={a.app_id} className="p-2.5 font-mono text-[11px]">
                    订阅{" "}
                    {formatCompactUsd(
                      a.revenue_estimate?.subscription_mrr_mid || 0
                    )}{" "}
                    · 买断{" "}
                    {formatCompactUsd(
                      a.revenue_estimate?.onetime_monthly_revenue_mid || 0
                    )}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 pl-3.5 pr-2 font-medium text-muted-foreground">
                  💰 L5 内购档位
                </td>
                {comparedApps.map((a) => (
                  <td key={a.app_id} className="p-2.5">
                    {(a.iap_tiers || []).length > 0 ? (
                      <div className="space-y-0.5 text-[11px]">
                        {a.iap_tiers.slice(0, 4).map((t: any, i: number) => (
                          <div key={i} className="truncate font-mono">
                            {t.title}: <strong>{t.price}</strong>
                          </div>
                        ))}
                      </div>
                    ) : a.has_iap_badge ? (
                      <span className="text-muted-foreground">含内购 (待抓L5)</span>
                    ) : (
                      <span className="text-muted-foreground">免费 / 买断</span>
                    )}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 pl-3.5 pr-2 font-medium text-muted-foreground">
                  🍏 上架年龄 / 断更天数
                </td>
                {comparedApps.map((a) => (
                  <td key={a.app_id} className="p-2.5 font-mono">
                    上线 {a.age_days ?? "-"}d · 更新 {a.days_since_update ?? "-"}d前
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 pl-3.5 pr-2 font-medium text-muted-foreground">
                  🌍 缺失一线语系
                </td>
                {comparedApps.map((a) => (
                  <td key={a.app_id} className="p-2.5 font-mono text-[11px]">
                    {(a.missing_tier1_locales || []).join(" · ") || "全覆盖"}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 pl-3.5 pr-2 font-medium text-muted-foreground">
                  尽调操作
                </td>
                {comparedApps.map((a) => (
                  <td key={a.app_id} className="p-2.5">
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() => {
                        onOpenChange(false);
                        onOpenAppModal(a);
                      }}
                    >
                      <Activity className="size-3 text-emerald-500" />
                      打开 360° 拆解
                    </Button>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </Dialog>
  );
}
