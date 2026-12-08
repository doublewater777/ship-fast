import React from "react";
import { Activity, Crosshair } from "lucide-react";
import { ProvenanceDot } from "@/components/data-provenance-badge";
import {
  MetricAuditTooltip,
  buildAcquisitionAudit,
} from "@/components/metric-audit-tooltip";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { TableSkeleton } from "@/components/ui/skeleton";
import { SegmentedTabs } from "@/components/ui/tabs";
import {
  formatCompactCount,
  formatCompactUsd,
} from "@/lib/revenue-estimator.js";

const ACQ_STRATEGY_ITEMS = [
  { value: "all", label: "全部猎物" },
  { value: "buyout", label: "抄底收购" },
  { value: "snipe", label: "品牌词截胡" },
  { value: "abandoned", label: "断更 ≥150天" },
  { value: "rating_bleed", label: "评分塌方 <4.25★" },
];

export interface AcquisitionsRadarViewProps {
  acqStrategy: string;
  onAcqStrategyChange: (v: string) => void;
  acquisitionsData: { summary: any; items: any[] };
  loading: boolean;
  onSelectApp: (app: any) => void;
  onOpenTrackArena: (keyword: string) => void;
}

export function AcquisitionsRadarView({
  acqStrategy,
  onAcqStrategyChange,
  acquisitionsData,
  loading,
  onSelectApp,
  onOpenTrackArena,
}: AcquisitionsRadarViewProps) {
  return (
    <div className="space-y-4">
      <Card className="border-amber-500/25 bg-amber-500/[0.025]">
        <CardContent className="space-y-4 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex size-7 items-center justify-center rounded-lg bg-amber-500/12 text-amber-600 dark:text-amber-400">
                  <Crosshair className="size-4" />
                </div>
                <h2 className="text-sm font-semibold tracking-tight">
                  断更现金牛并购 & ASA 品牌词截胡雷达
                </h2>
                <Badge variant="amber" className="text-[10px]">
                  Micro-PE Deal Sourcing
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                扫描已验证变现能力（评分数 ≥ 40 且含内购/付费/在榜），但陷入「断更 ≥ 150 天」或「现版评分 &lt; 4.25★」的老牌现金牛，测算折价收购估值与词根截胡 CPT 天花板
              </p>
            </div>
            <SegmentedTabs
              ariaLabel="并购与截胡策略筛选"
              items={ACQ_STRATEGY_ITEMS}
              value={acqStrategy}
              onValueChange={onAcqStrategyChange}
            />
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-xl border border-border/80 bg-card/85 p-3">
              <div className="text-[11px] text-muted-foreground">
                合格受损现金牛标的
              </div>
              <div className="mt-1 font-mono text-lg font-bold tabular-nums">
                {acquisitionsData.summary?.total_qualified ??
                  acquisitionsData.items.length}
              </div>
            </div>
            <div className="rounded-xl border border-border/80 bg-card/85 p-3">
              <div className="text-[11px] text-muted-foreground">
                独立厂牌抄底收购候选
              </div>
              <div className="mt-1 font-mono text-lg font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                {acquisitionsData.summary?.buyout_candidates ?? 0}
              </div>
            </div>
            <div className="rounded-xl border border-border/80 bg-card/85 p-3">
              <div className="text-[11px] text-muted-foreground">
                ASA 品牌词截胡候选
              </div>
              <div className="mt-1 font-mono text-lg font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {acquisitionsData.summary?.snipe_candidates ?? 0}
              </div>
            </div>
            <div className="rounded-xl border border-border/80 bg-card/85 p-3">
              <div className="text-[11px] text-muted-foreground">
                可猎杀受损总盘 (Net ARR)
              </div>
              <div className="mt-1 font-mono text-lg font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                {formatCompactUsd(
                  acquisitionsData.summary?.total_distressed_net_arr_usd || 0
                )}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {loading ? (
        <TableSkeleton rows={8} />
      ) : acquisitionsData.items.length === 0 ? (
        <Card>
          <CardContent className="py-14 text-center text-sm text-muted-foreground">
            当前筛选条件下暂无匹配的受损现金牛标的，可切换上方策略至「全部猎物」。
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Mobile-Native M&A Deal Cards (Zero Horizontal Scroll) */}
          <div className="space-y-2.5 md:hidden">
            {acquisitionsData.items.map((item: any) => {
              const econ = item.ma_economics || {};
              return (
                <Card
                  key={`mob-${item.app_id}`}
                  onClick={() => onSelectApp(item)}
                  className="overflow-hidden cursor-pointer active:scale-[0.995] transition-transform"
                >
                  <CardContent className="p-3.5 space-y-2.5">
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        {item.icon_url_100 ? (
                          <img
                            src={item.icon_url_100}
                            alt={item.name}
                            className="size-10 shrink-0 rounded-xl border border-border/60 object-cover"
                            loading="lazy"
                          />
                        ) : null}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold text-sm text-foreground truncate">
                              {item.name}
                            </span>
                            <Badge
                              variant="outline"
                              className="font-mono text-[10px] shrink-0"
                            >
                              {item.deal_score}分
                            </Badge>
                          </div>
                          <div className="text-[11px] text-muted-foreground truncate tabular-nums">
                            {item.seller_name} ·{" "}
                            {Number(item.rating || 0).toFixed(2)}★ (
                            {formatCompactCount(item.rating_count)})
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge
                        variant={
                          item.primary_playbook === "buyout"
                            ? "amber"
                            : "emerald"
                        }
                      >
                        {item.primary_playbook === "buyout"
                          ? "抄底并购"
                          : "词根截胡"}
                      </Badge>
                      {item.days_since_update >= 150 ? (
                        <Badge variant="rose">
                          断更 {item.days_since_update}天
                        </Badge>
                      ) : null}
                      {item.missing_tier1_locales?.length > 0 ? (
                        <Badge variant="blue">
                          缺 {item.missing_tier1_locales.length} 国语系
                        </Badge>
                      ) : null}
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-xl border border-border/70 bg-muted/25 p-2.5 text-center font-mono tabular-nums">
                      <div>
                        <div className="font-sans text-[10px] text-muted-foreground">
                          净流水 ARR
                        </div>
                        <div className="text-xs font-bold text-foreground mt-0.5">
                          {formatCompactUsd(econ.est_net_arr_usd || 0)}
                        </div>
                      </div>
                      <div>
                        <div className="font-sans text-[10px] text-muted-foreground">
                          抄底估值
                        </div>
                        <div className="text-xs font-bold text-amber-600 dark:text-amber-400 mt-0.5">
                          {formatCompactUsd(
                            econ.distressed_buyout_low_usd || 0
                          )}
                          +
                        </div>
                      </div>
                      <div>
                        <div className="font-sans text-[10px] text-muted-foreground">
                          翻新退出
                        </div>
                        <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                          {formatCompactUsd(
                            econ.turnaround_exit_valuation_usd || 0
                          )}
                        </div>
                      </div>
                    </div>

                    <div
                      className="flex items-center justify-between gap-2 pt-0.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="font-mono text-[11px] text-blue-600 dark:text-blue-400 tabular-nums">
                        CPT ≤ $
                        {Number(econ.asa_conquest_max_cpt_usd || 0).toFixed(2)}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Button
                          variant="outline"
                          size="xs"
                          onClick={() => onSelectApp(item)}
                        >
                          <Activity className="size-3 text-emerald-500" />
                          360°拆解
                        </Button>
                        {item.top_keyword ? (
                          <Button
                            variant="secondary"
                            size="xs"
                            onClick={() => onOpenTrackArena(item.top_keyword)}
                          >
                            攻防场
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
                  <th className="py-2.5 pl-4 pr-2">
                    <span className="inline-flex items-center gap-1.5">
                      <ProvenanceDot tier="official" />
                      猎物 App / 厂牌
                    </span>
                  </th>
                  <th className="px-2.5 py-2.5">
                    <span className="inline-flex items-center gap-1.5">
                      <ProvenanceDot tier="ai" />
                      策略剧本 & 断更/语系软肋
                    </span>
                  </th>
                  <th className="px-2.5 py-2.5 text-right">
                    <span className="inline-flex items-center gap-1.5 justify-end">
                      <ProvenanceDot tier="estimated" />
                      估算净流水 (ARR)
                    </span>
                  </th>
                  <th className="px-2.5 py-2.5 text-right">抄底估值 (1.8–2.9x)</th>
                  <th className="px-2.5 py-2.5 text-right">翻新退出 (4.2x)</th>
                  <th className="px-2.5 py-2.5 text-right">截胡上限 CPT</th>
                  <th className="py-2.5 pl-2 pr-4 text-right">尽调动作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/55">
                {acquisitionsData.items.map((item: any) => {
                  const econ = item.ma_economics || {};
                  return (
                    <tr
                      key={item.app_id}
                      className="hover:bg-accent/45 transition-colors cursor-pointer"
                      onClick={() => onSelectApp(item)}
                    >
                      <td className="py-3 pl-4 pr-2">
                        <div className="flex items-center gap-2.5">
                          {item.icon_url_100 ? (
                            <img
                              src={item.icon_url_100}
                              alt={item.name}
                              className="size-9 shrink-0 rounded-lg border border-border/60 object-cover"
                              loading="lazy"
                            />
                          ) : null}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-foreground truncate max-w-[200px]">
                                {item.name}
                              </span>
                              <Badge
                                variant="outline"
                                className="font-mono text-[10px]"
                              >
                                {item.deal_score}分
                              </Badge>
                            </div>
                            <div className="text-[11px] text-muted-foreground truncate max-w-[230px] tabular-nums">
                              {item.seller_name} · {item.studio_app_count || 1} 款 ·{" "}
                              {Number(item.rating || 0).toFixed(2)}★ (
                              {formatCompactCount(item.rating_count)})
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-2.5 py-3">
                        <div className="flex flex-wrap items-center gap-1">
                          <Badge
                            variant={
                              item.primary_playbook === "buyout"
                                ? "amber"
                                : "emerald"
                            }
                          >
                            {item.primary_playbook === "buyout"
                              ? "抄底并购"
                              : "词根截胡"}
                          </Badge>
                          {item.days_since_update >= 150 ? (
                            <Badge variant="rose">
                              断更 {item.days_since_update}天
                            </Badge>
                          ) : null}
                          {item.missing_tier1_locales?.length > 0 ? (
                            <Badge variant="blue">
                              缺 {item.missing_tier1_locales.length} 国语系
                            </Badge>
                          ) : null}
                        </div>
                        <div className="mt-1 text-[11px] text-muted-foreground line-clamp-1 max-w-[270px]">
                          {item.diagnosis_summary}
                        </div>
                      </td>
                      <td className="px-2.5 py-3 text-right font-mono tabular-nums">
                        <MetricAuditTooltip audit={buildAcquisitionAudit(item)}>
                          <div className="text-right">
                            <div className="font-semibold text-foreground">
                              {formatCompactUsd(econ.est_net_arr_usd || 0)}
                            </div>
                            <div className="text-[10px] text-muted-foreground">
                              {item.has_iap_badge
                                ? "内购/订阅制"
                                : item.download_price > 0
                                  ? `$${item.download_price} 买断`
                                  : "广告/混合"}
                            </div>
                          </div>
                        </MetricAuditTooltip>
                      </td>
                      <td className="px-2.5 py-3 text-right font-mono tabular-nums">
                        <MetricAuditTooltip audit={buildAcquisitionAudit(item)}>
                          <div className="text-right">
                            <div className="font-semibold text-amber-600 dark:text-amber-400">
                              {formatCompactUsd(
                                econ.distressed_buyout_low_usd || 0
                              )}
                              –
                              {formatCompactUsd(
                                econ.distressed_buyout_high_usd || 0
                              )}
                            </div>
                            <div className="text-[10px] text-muted-foreground">
                              折价现金交割
                            </div>
                          </div>
                        </MetricAuditTooltip>
                      </td>
                      <td className="px-2.5 py-3 text-right font-mono tabular-nums">
                        <MetricAuditTooltip audit={buildAcquisitionAudit(item)}>
                          <div className="text-right">
                            <div className="font-semibold text-emerald-600 dark:text-emerald-400">
                              {formatCompactUsd(
                                econ.turnaround_exit_valuation_usd || 0
                              )}
                            </div>
                            <div className="text-[10px] text-emerald-600 dark:text-emerald-400">
                              {econ.value_creation_multiple || 2.1}x 套利倍数
                            </div>
                          </div>
                        </MetricAuditTooltip>
                      </td>
                      <td className="px-2.5 py-3 text-right font-mono tabular-nums">
                        <MetricAuditTooltip audit={buildAcquisitionAudit(item)}>
                          <div className="text-right">
                            <div className="font-semibold text-blue-600 dark:text-blue-400">
                              $
                              {Number(
                                econ.asa_conquest_max_cpt_usd || 0
                              ).toFixed(2)}
                            </div>
                            {item.top_keyword ? (
                              <div className="text-[10px] text-muted-foreground truncate max-w-[120px] ml-auto">
                                #{item.top_keyword}
                              </div>
                            ) : null}
                          </div>
                        </MetricAuditTooltip>
                      </td>
                      <td
                        className="py-3 pl-2 pr-4 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <Button
                            variant="outline"
                            size="xs"
                            onClick={() => onSelectApp(item)}
                          >
                            <Activity className="size-3 text-emerald-500" />
                            360°拆解
                          </Button>
                          {item.top_keyword ? (
                            <Button
                              variant="ghost"
                              size="xs"
                              onClick={() => onOpenTrackArena(item.top_keyword)}
                            >
                              攻防场
                            </Button>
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
