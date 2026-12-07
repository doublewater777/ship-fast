import React, { useMemo, useState } from "react";
import {
  Check,
  Code2,
  Copy,
  Download,
  Globe2,
  Megaphone,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { ProvenanceBadge } from "@/components/data-provenance-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SegmentedTabs } from "@/components/ui/tabs";
import { buildExecutionBlueprint } from "@/lib/venture-intelligence.js";

const SUB_TABS = [
  { value: "aso", label: "🌍 6语系 ASO 元数据包" },
  { value: "asa", label: "🎯 ASA 买量投放矩阵" },
  { value: "storekit", label: "💳 StoreKit 2 订阅配置 (.storekit)" },
];

async function copyText(text: string, label: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
  }
  toast.success(`已复制 ${label}`);
}

export interface ExecutionBlueprintPanelProps {
  detail: any;
  thesis: any;
  painClusters: any[];
}

export function ExecutionBlueprintPanel({
  detail,
  thesis,
  painClusters,
}: ExecutionBlueprintPanelProps) {
  const [subTab, setSubTab] = useState("aso");

  const blueprint = useMemo(
    () => buildExecutionBlueprint(detail, thesis, painClusters),
    [detail, thesis, painClusters]
  );

  const storekitJsonStr = useMemo(
    () => JSON.stringify(blueprint.storekit_config, null, 2),
    [blueprint.storekit_config]
  );

  const downloadFile = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`已下载 ${filename}`);
  };

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-violet-500/25 bg-violet-500/[0.04] px-3 py-2 text-[11px] text-muted-foreground">
        <div className="flex flex-wrap items-center gap-1.5">
          <ProvenanceBadge tier="ai" compact={false} />
          <span>基于 🍏 官方实测 L1 搜索联想词与 L5 差评痛点反向生成 ASO 文案与 StoreKit 配置；ASA 推荐出价为 📐 模型测算值。</span>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedTabs
          ariaLabel="交付蓝图子模块"
          size="sm"
          items={SUB_TABS}
          value={subTab}
          onValueChange={setSubTab}
        />

        <div className="flex items-center gap-1.5">
          <Badge variant="outline" className="font-mono text-[10.5px]">
            {blueprint.bundle_id}
          </Badge>
          <Button
            variant="outline"
            size="xs"
            onClick={() =>
              downloadFile(
                `${detail?.keyword?.replace(/\s+/g, "-") || "app"}-blueprint.json`,
                JSON.stringify(blueprint, null, 2),
                "application/json;charset=utf-8"
              )
            }
          >
            <Download className="size-3" />
            导出全套配置 (.json)
          </Button>
        </div>
      </div>

      {subTab === "aso" ? (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {blueprint.aso_locales.map((loc: any) => (
            <Card key={loc.locale}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Globe2 className="size-3.5 text-violet-500 shrink-0" />
                    <CardTitle className="text-xs font-semibold truncate">
                      {loc.locale} · {loc.market}
                    </CardTitle>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Badge variant="violet" className="text-[10px]">
                      {loc.gap_badge}
                    </Badge>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() =>
                        copyText(
                          `[${loc.locale}]\nApp Name (${loc.app_name.length}/30): ${loc.app_name}\nSubtitle (${loc.subtitle.length}/30): ${loc.subtitle}\nKeywords (${loc.keywords_100.length}/100): ${loc.keywords_100}\nPromotional Text: ${loc.promo_text}\nScreenshots:\n- ${loc.screenshots.join("\n- ")}`,
                          `${loc.locale} ASO 元数据`
                        )
                      }
                    >
                      <Copy className="size-3" />
                      复制
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                <div className="rounded-lg border border-border/70 bg-muted/30 p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] text-muted-foreground">
                      标题 ({loc.app_name.length}/30)
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText(loc.app_name, `${loc.locale} 标题`)}
                      className="font-semibold text-foreground hover:text-blue-600 cursor-pointer"
                    >
                      {loc.app_name}
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] text-muted-foreground">
                      副标题 ({loc.subtitle.length}/30)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        copyText(loc.subtitle, `${loc.locale} 副标题`)
                      }
                      className="font-medium text-foreground/90 hover:text-blue-600 cursor-pointer"
                    >
                      {loc.subtitle}
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10.5px] text-muted-foreground">
                    <span>100 字符无重复关键词串 ({loc.keywords_100.length}/100)</span>
                    <button
                      type="button"
                      onClick={() =>
                        copyText(loc.keywords_100, `${loc.locale} Keywords`)
                      }
                      className="text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
                    >
                      一键复制词串
                    </button>
                  </div>
                  <div className="rounded border border-border/60 bg-background px-2 py-1.5 font-mono text-[10.5px] break-all text-muted-foreground">
                    {loc.keywords_100}
                  </div>
                </div>

                <div className="space-y-1 pt-0.5">
                  <div className="text-[10.5px] text-muted-foreground">
                    首屏 3 张高转化截图反切文案：
                  </div>
                  <div className="space-y-1">
                    {loc.screenshots.map((s: string, idx: number) => (
                      <div
                        key={idx}
                        className="flex items-center gap-1.5 text-[11px] text-foreground/85"
                      >
                        <Check className="size-3 text-emerald-500 shrink-0" />
                        <span>{s}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : subTab === "asa" ? (
        <div className="space-y-3">
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border bg-muted/45 text-[11px] text-muted-foreground">
                    <th className="py-2.5 pl-4 pr-2">ASA 广告系列架构</th>
                    <th className="py-2.5 px-2.5">匹配模式</th>
                    <th className="py-2.5 px-2.5 text-right">建议日预算</th>
                    <th className="py-2.5 px-2.5 text-right">推荐 CPT 出价</th>
                    <th className="py-2.5 px-2.5 text-right">目标 CPA 上限</th>
                    <th className="py-2.5 pl-2.5 pr-4">核心投放词包 & 策略依据</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {blueprint.asa_campaigns.map((camp: any) => (
                    <tr key={camp.name} className="align-top hover:bg-accent/35">
                      <td className="py-3 pl-4 pr-2 font-mono text-[11px] font-semibold">
                        <div className="flex items-center gap-1.5">
                          <Megaphone className="size-3.5 text-blue-500 shrink-0" />
                          <span>{camp.name}</span>
                        </div>
                      </td>
                      <td className="py-3 px-2.5">
                        <Badge variant="blue" className="text-[10px]">
                          {camp.match_type}
                        </Badge>
                      </td>
                      <td className="py-3 px-2.5 text-right font-mono tabular-nums">
                        ${camp.daily_budget_usd}/d
                      </td>
                      <td className="py-3 px-2.5 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                        ${camp.recommended_cpt_usd}
                      </td>
                      <td className="py-3 px-2.5 text-right font-mono tabular-nums">
                        ≤ ${camp.target_cpa_usd}
                      </td>
                      <td className="py-3 pl-2.5 pr-4 max-w-[340px] space-y-1.5">
                        <div className="flex flex-wrap gap-1">
                          {camp.keywords.map((kw: string, i: number) => (
                            <Badge
                              key={i}
                              variant="secondary"
                              className="font-mono text-[10px]"
                            >
                              {kw}
                            </Badge>
                          ))}
                        </div>
                        <p className="text-[11px] leading-relaxed text-muted-foreground">
                          {camp.rationale}
                        </p>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2.5">
            <div>
              <CardTitle className="flex items-center gap-1.5 text-xs font-semibold">
                <Code2 className="size-4 text-emerald-500" />
                Xcode 原生 Configuration.storekit 订阅与买断配置文件
              </CardTitle>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                可直接放入 Xcode 工程用于 StoreKit 2 本地沙盒联调与 RevenueCat 产品同步
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="xs"
                onClick={() =>
                  downloadFile(
                    "Configuration.storekit",
                    storekitJsonStr,
                    "application/json;charset=utf-8"
                  )
                }
              >
                <Download className="size-3" />
                下载 Configuration.storekit
              </Button>
              <Button
                size="xs"
                onClick={() =>
                  copyText(storekitJsonStr, "Configuration.storekit JSON")
                }
              >
                <Copy className="size-3" />
                复制 JSON
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            <pre className="max-h-[360px] overflow-auto rounded-lg border border-border bg-muted/40 p-3.5 font-mono text-[11px] leading-relaxed">
              {storekitJsonStr}
            </pre>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
