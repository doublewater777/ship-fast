import React from "react";
import { Activity, Building2, ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { CardsSkeleton } from "@/components/ui/skeleton";
import {
  formatCompactCount,
  formatCompactUsd,
} from "@/lib/revenue-estimator.js";

export interface EmpiresRadarViewProps {
  empires: any[];
  loading: boolean;
  onSelectApp: (app: any) => void;
}

export function EmpiresRadarView({
  empires,
  loading,
  onSelectApp,
}: EmpiresRadarViewProps) {
  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <div className="flex size-7 items-center justify-center rounded-lg bg-violet-500/12 text-violet-600 dark:text-violet-400">
                <Building2 className="size-4" />
              </div>
              <h2 className="text-sm font-semibold tracking-tight">
                App Store 多包矩阵工作室帝国榜
              </h2>
              <Badge variant="violet" className="text-[10px]">
                Roll-up & Studio Intelligence
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              聚合同一开发者账号名下多款产品，测算厂牌合计总月收入、纯订阅 MRR、年化规模及评分低于 4.1★ 的可截胡老品数
            </p>
          </div>
          <Badge variant="secondary" className="font-mono tabular-nums">
            共识别 {empires.length} 家头部多包厂牌
          </Badge>
        </CardContent>
      </Card>

      {loading ? (
        <CardsSkeleton count={6} />
      ) : (
        <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-2">
          {empires.map((emp, idx) => (
            <Card
              key={emp.artist_id}
              className="transition-all hover:border-foreground/20"
            >
              <CardHeader className="pb-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-muted-foreground">
                        #{idx + 1}
                      </span>
                      {emp.artist_view_url ? (
                        <a
                          href={emp.artist_view_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 truncate text-sm font-semibold text-blue-600 hover:underline dark:text-blue-400"
                        >
                          {emp.studio_name}
                          <ExternalLink className="size-3 shrink-0" />
                        </a>
                      ) : (
                        <strong className="truncate text-sm">
                          {emp.studio_name}
                        </strong>
                      )}
                      {emp.seller_url ? (
                        <a
                          href={emp.seller_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[11px] text-muted-foreground hover:text-foreground"
                        >
                          官网 ↗
                        </a>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
                      <span>旗下 {emp.app_count} 款应用</span>
                      <span>·</span>
                      <span>
                        累计 {formatCompactCount(emp.total_ratings)} 评
                      </span>
                      {emp.avg_rating ? (
                        <>
                          <span>·</span>
                          <span>均分 {emp.avg_rating}★</span>
                        </>
                      ) : null}
                      {emp.genres?.length ? (
                        <>
                          <span>·</span>
                          <span>{emp.genres.slice(0, 2).join(" / ")}</span>
                        </>
                      ) : null}
                    </div>
                  </div>

                  <div className="shrink-0 text-right">
                    <div className="font-mono text-sm font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {emp.studio_total_monthly_revenue_mid > 0
                        ? `${formatCompactUsd(emp.studio_total_monthly_revenue_low)}–${formatCompactUsd(emp.studio_total_monthly_revenue_high)}/月`
                        : `${formatCompactCount(emp.studio_monthly_downloads_mid)} 下载/月`}
                    </div>
                    <div className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
                      {emp.studio_annualized_revenue_mid > 0
                        ? `年化约 ${formatCompactUsd(emp.studio_annualized_revenue_mid)}${emp.studio_subscription_mrr_mid > 0 ? ` · 纯订 ${formatCompactUsd(emp.studio_subscription_mrr_mid)}/m` : ""}`
                        : "部分内购待 L5 深抓"}
                    </div>
                  </div>
                </div>

                {emp.charted_app_count > 0 || emp.vulnerable_app_count > 0 ? (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {emp.charted_app_count > 0 ? (
                      <Badge variant="violet">
                        {emp.charted_app_count} 款在榜
                      </Badge>
                    ) : null}
                    {emp.vulnerable_app_count > 0 ? (
                      <Badge variant="rose">
                        {emp.vulnerable_app_count} 款低分/断更可截胡
                      </Badge>
                    ) : null}
                  </div>
                ) : null}
              </CardHeader>

              <CardContent>
                <div className="divide-y divide-border/55 rounded-xl border border-border/75 bg-muted/20 overflow-hidden">
                  {(emp.apps || []).slice(0, 6).map((app: any) => {
                    const openAppModal = () =>
                      onSelectApp({
                        ...app,
                        seller_name: app.seller_name || emp.studio_name,
                      });
                    return (
                      <div
                        key={app.app_id}
                        role="button"
                        tabIndex={0}
                        onClick={openAppModal}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            openAppModal();
                          }
                        }}
                        title="点击查看 360° 评分数、榜单排名、内购与版本树趋势"
                        className="group flex items-center justify-between gap-2 px-3 py-2 text-xs transition-colors hover:bg-accent/55 cursor-pointer outline-none"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {app.icon_url_100 ? (
                            <img
                              src={app.icon_url_100}
                              loading="lazy"
                              alt=""
                              className="size-5.5 shrink-0 rounded-md border border-border/60 object-cover"
                            />
                          ) : null}
                          <a
                            href={app.store_url || "#"}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="truncate font-medium group-hover:text-blue-600 hover:underline dark:group-hover:text-blue-400"
                          >
                            {app.name}
                          </a>
                          {app.rating && Number(app.rating) < 4.0 ? (
                            <Badge
                              variant="rose"
                              className="px-1 py-0 text-[9.5px]"
                            >
                              软肋
                            </Badge>
                          ) : null}
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                            {app.rating ?? "-"}★ (
                            {formatCompactCount(app.rating_count)})
                            {app.revenue_estimate?.total_monthly_revenue_mid > 0
                              ? ` · ${formatCompactUsd(app.revenue_estimate.total_monthly_revenue_mid)}/m`
                              : ""}
                          </span>
                          <Button
                            variant="ghost"
                            size="xs"
                            className="opacity-75 group-hover:opacity-100"
                            onClick={(e) => {
                              e.stopPropagation();
                              openAppModal();
                            }}
                          >
                            <Activity className="size-3 text-emerald-500" />
                            360°
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
