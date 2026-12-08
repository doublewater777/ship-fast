import React, { useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Calculator,
  Check,
  Code2,
  Copy,
  Cpu,
  Database,
  ExternalLink,
  Flag,
  Scale,
  Search,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { toast } from "sonner";
import { buildMetaAdLibraryUrl } from "@/components/metric-audit-tooltip";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import {
  CALIBRATION_BENCHMARKS,
  CALIBRATION_SUMMARY,
} from "@/lib/calibration-benchmarks.js";
import {
  CONFIDENCE_LEVELS,
  KNOWN_BLIND_SPOTS,
  PIPELINE_STAGES,
  PROVENANCE_TIERS,
  SCORING_FORMULAS,
} from "@/lib/methodology-spec.js";
import { MCP_RESOURCES, MCP_TOOLS } from "@/lib/mcp-server.js";
import { formatCompactCount, formatCompactUsd } from "@/lib/revenue-estimator.js";

const loadMethodologyTelemetry = createServerFn({ method: "GET" }).handler(
  async () => {
    try {
      const cf = await import("cloudflare:workers");
      const {
        getOpportunitiesData,
        getStatsData,
        getWorkerHealthData,
        resolveRadarEnv,
      } = await import("../lib/radar-service.js");
      const resolved = resolveRadarEnv(cf.env);
      const country = String((resolved as any)?.DEFAULT_COUNTRY || "US").toUpperCase();
      const [stats, health, dGradeRes] = await Promise.all([
        getStatsData(resolved, country).catch(() => null),
        getWorkerHealthData(resolved, country).catch(() => null),
        getOpportunitiesData(resolved, {
          country,
          stage: "SCANNED",
          replicability: "D",
          sort: "score_desc",
        }).catch(() => ({ items: [] })),
      ]);
      const rejectedExamples = (dGradeRes?.items || []).slice(0, 6).map((it: any) => ({
        keyword: it.keyword,
        category: it.category,
        opportunity_score: it.opportunity_score,
        clone_stampede_count: it.clone_stampede_count,
        grade: it.replicability?.grade || "D",
        rep_score: it.replicability?.score ?? null,
        trap_warnings: it.replicability?.trap_warnings || [],
        summary: it.replicability?.how_they_grew_summary || "",
      }));
      return { stats, health, rejectedExamples };
    } catch {
      return { stats: null, health: null, rejectedExamples: [] };
    }
  }
);

export const Route = createFileRoute("/how-it-works")({
  loader: () => loadMethodologyTelemetry(),
  head: () => ({
    meta: [
      { title: "How It Works · 数据血统、评分机制、确信度与 MCP · ShipFast" },
      {
        name: "description",
        content:
          "ShipFast 完整白盒方法论：Apple L1–L5 + 官方 Apple Ads 数据链路、确信度分级、胜率/可复制性/MRR 完整公式、已知盲区与可点击原始接口验真。",
      },
    ],
  }),
  component: HowItWorksPage,
});

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
    return true;
  }
}

function HowItWorksPage() {
  const navigate = useNavigate();
  const { stats, health, rejectedExamples = [] } = Route.useLoaderData() as {
    stats: any;
    health: any;
    rejectedExamples?: any[];
  };

  const [verifyAppId, setVerifyAppId] = useState("1498924279");
  const [verifyKeyword, setVerifyKeyword] = useState("time card calculator");
  const [copiedKey, setCopiedKey] = useState("");
  const [mcpTestLoading, setMcpTestLoading] = useState(false);
  const [mcpTestOutput, setMcpTestOutput] = useState("");

  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : "https://ship-fast-radar.panyang20020203.workers.dev";

  const remoteMcpJson = useMemo(
    () =>
      JSON.stringify(
        {
          mcpServers: {
            shipfast: {
              type: "http",
              url: `${origin}/api/mcp`,
            },
          },
        },
        null,
        2
      ),
    [origin]
  );

  const localMcpJson = useMemo(
    () =>
      JSON.stringify(
        {
          mcpServers: {
            shipfast_local: {
              command: "node",
              args: ["/path/to/ship-fast/scripts/shipfast_mcp.mjs"],
            },
          },
        },
        null,
        2
      ),
    []
  );

  const handleCopy = async (key: string, text: string, label: string) => {
    await copyText(text);
    setCopiedKey(key);
    toast.success(`已复制 ${label}`);
    setTimeout(() => setCopiedKey(""), 1800);
  };

  const runLiveMcpHandshake = async () => {
    setMcpTestLoading(true);
    setMcpTestOutput("");
    try {
      const res = await fetch("/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: {
            name: "shipfast_search_tracks",
            arguments: { sort: "asa_desc", limit: 3 },
          },
        }),
      });
      const json = await res.json();
      setMcpTestOutput(JSON.stringify(json?.result?.structuredContent || json, null, 2));
    } catch (err: any) {
      setMcpTestOutput(`请求失败: ${String(err?.message || err)}`);
    } finally {
      setMcpTestLoading(false);
    }
  };

  const doneTracks =
    stats?.task_stages?.DONE ?? health?.d1_probe?.done_tracks ?? "—";
  const officialAsa = health?.d1_probe?.official_asa_tracks ?? "—";
  const l5Priced = health?.d1_probe?.l5_iap_apps ?? "—";
  const activeAnom = health?.d1_probe?.active_anomalies ?? "—";
  const totalApps = stats?.total_unique_apps ?? "—";

  const cleanAppId = verifyAppId.replace(/[^0-9]/g, "") || "1498924279";
  const cleanKw = verifyKeyword.trim() || "time card calculator";

  return (
    <div className="terminal-canvas min-h-screen bg-background text-foreground">
      {/* Top Sticky Bar */}
      <header className="sticky top-0 z-30 border-b border-border/85 bg-card/80 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate({ to: "/" })}
              className="gap-1.5"
            >
              <ArrowLeft className="size-3.5" />
              <span>返回雷达终端</span>
            </Button>
            <Separator orientation="vertical" className="h-5" />
            <div className="flex items-center gap-2 min-w-0">
              <BookOpen className="size-4 text-emerald-500 shrink-0" />
              <span className="font-semibold text-sm truncate">
                How It Works · 数据血统、评分机制与可验证审计
              </span>
            </div>
          </div>

          <nav className="hidden md:flex items-center gap-1 text-xs">
            {[
              { href: "#calibration", label: "真实流水校准" },
              { href: "#lineage", label: "采集链路" },
              { href: "#win-score", label: "评分公式" },
              { href: "#rejected", label: "排雷反例" },
              { href: "#blind-spots", label: "已知盲区" },
              { href: "#verifier", label: "现场验真" },
              { href: "#mcp", label: "MCP" },
            ].map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="rounded-md px-2 py-1 text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
              >
                {item.label}
              </a>
            ))}
          </nav>
        </div>

        {/* Mobile Horizontal Swipe TOC Strip */}
        <nav className="flex md:hidden items-center gap-1 overflow-x-auto no-scrollbar border-t border-border/60 px-3 py-1.5 text-[11px]">
          {[
            { href: "#calibration", label: "真实流水校准" },
            { href: "#lineage", label: "采集链路" },
            { href: "#win-score", label: "评分公式" },
            { href: "#rejected", label: "排雷反例" },
            { href: "#blind-spots", label: "已知盲区" },
            { href: "#verifier", label: "现场验真" },
            { href: "#mcp", label: "MCP" },
          ].map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="shrink-0 rounded-md border border-border/70 bg-background/75 px-2.5 py-1 font-medium text-muted-foreground hover:text-foreground"
            >
              {item.label}
            </a>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-6xl space-y-8 px-4 py-8">
        {/* Hero Manifesto */}
        <section className="terminal-card relative overflow-hidden rounded-2xl border border-emerald-500/25 bg-gradient-to-br from-emerald-500/[0.06] via-card to-card p-6 space-y-4">
          <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-emerald-500 via-teal-400/70 to-transparent" />
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="emerald">V1 第一原则：可信度 & 可证伪性</Badge>
            <Badge variant="outline">全站指标支持鼠标悬停移入审计</Badge>
            <Badge variant="outline">100% 源码公式公开</Badge>
          </div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            每个数字从哪来、确信度多高、公式怎么算、哪里可能不准 — 全部白盒摊开
          </h1>
          <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">
            第三方 App Store 情报工具最大的痛点是「黑盒拍脑袋数字」。ShipFast V1 把整条数据链路（Apple L1–L5 原始接口 + 官方 Apple Ads API + 多日快照 + 规则打分 + 财务漏斗）完全透明化。
            <strong>把鼠标移到全站任意分数、评级、MRR 或异动上，都能移入浮层查看本次实时入参、公式与盲区，并一键跳去 Apple 官方接口核对原数据。</strong>
            如果你发现任何一段链路、权重或假设有问题，欢迎直接按下方章节指出！
          </p>

          {/* Live Warehouse Proof Strip */}
          <div className="grid grid-cols-2 gap-3 pt-2 sm:grid-cols-5">
            <div className="rounded-lg border border-border bg-background/80 p-3">
              <div className="text-[11px] text-muted-foreground">已出分赛道 (DONE)</div>
              <div className="mt-0.5 font-mono text-lg font-bold">{doneTracks}</div>
            </div>
            <div className="rounded-lg border border-border bg-background/80 p-3">
              <div className="text-[11px] text-muted-foreground">入库去重 App (L3)</div>
              <div className="mt-0.5 font-mono text-lg font-bold">{totalApps}</div>
            </div>
            <div className="rounded-lg border border-border bg-background/80 p-3">
              <div className="text-[11px] text-muted-foreground">官方 ASA 精确匹配</div>
              <div className="mt-0.5 font-mono text-lg font-bold">{officialAsa}</div>
            </div>
            <div className="rounded-lg border border-border bg-background/80 p-3">
              <div className="text-[11px] text-muted-foreground">L5 实测内购 App</div>
              <div className="mt-0.5 font-mono text-lg font-bold">{l5Priced}</div>
            </div>
            <div className="rounded-lg border border-border bg-background/80 p-3">
              <div className="text-[11px] text-muted-foreground">三引擎实时异动</div>
              <div className="mt-0.5 font-mono text-lg font-bold">{activeAnom}</div>
            </div>
          </div>
        </section>

        {/* Section 0 (HIGHEST TRUST): Live Ground-Truth Revenue Calibration Benchmark */}
        <section id="calibration" className="scroll-mt-20 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold flex items-center gap-2">
                <Scale className="size-4 text-emerald-500" />
                <span>核心验真：9 款公开真实流水 App 盲测校准表（不遮丑，含高估与低估反例）</span>
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                由开源脚本 <code className="rounded bg-muted px-1 py-0.5">node scripts/calibrate_revenue_model.mjs</code> 实时拉取 Apple 官方 L3 数据并跑生产环境 <code>estimateAppRevenue()</code> 生成（校准日期：{CALIBRATION_SUMMARY.calibrated_at}）。
              </p>
            </div>
            <a
              href="https://github.com/doublewater777/ship-fast/issues/new?title=%5B%E6%A0%A1%E5%87%86%E8%B4%A8%E7%96%91%5D%20MRR%20%E6%A8%A1%E5%9E%8B%E5%8F%82%E6%95%B0%E5%BB%BA%E8%AE%AE"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-500/20"
            >
              <Flag className="size-3.5" />
              <span>质疑此模型 / 提交新校准样本</span>
            </a>
          </div>

          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.04] p-4 space-y-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="emerald">校准迭代：{CALIBRATION_SUMMARY.model_version}</Badge>
              <Badge variant="outline">
                校准前 v1.0 中位比值：{CALIBRATION_SUMMARY.previous_v1_median_ratio}x（系统低估 ~50 倍）
              </Badge>
              <Badge variant="blue">
                当前版本 v1.2：{CALIBRATION_SUMMARY.within_3x_count}/{CALIBRATION_SUMMARY.sample_size} 款落入 3x 误差内（中位比值 {CALIBRATION_SUMMARY.median_est_to_real_ratio}x）
              </Badge>
            </div>
            <p className="leading-relaxed text-muted-foreground">
              {CALIBRATION_SUMMARY.honest_takeaway} {CALIBRATION_SUMMARY.global_factor_note}
            </p>
          </div>

          {/* Mobile Calibration Cards (< md) */}
          <div className="space-y-2.5 md:hidden">
            {CALIBRATION_BENCHMARKS.map((row: any) => (
              <Card key={`mob-${row.key}`}>
                <CardContent className="p-3.5 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {row.icon_url ? (
                        <img
                          src={row.icon_url}
                          alt=""
                          loading="lazy"
                          className="size-8 rounded-lg border border-border/60 shrink-0"
                        />
                      ) : null}
                      <div className="min-w-0">
                        <div className="font-semibold text-foreground truncate">
                          {row.name}
                        </div>
                        <div className="text-[10.5px] text-muted-foreground font-mono tabular-nums">
                          {formatCompactCount(row.apple_rating_count)}评 ·{" "}
                          {row.apple_rating}★
                        </div>
                      </div>
                    </div>
                    <Badge
                      variant={
                        row.status === "exact_hit" || row.status === "within_2x"
                          ? "emerald"
                          : row.status === "within_3x"
                            ? "blue"
                            : row.status === "miss_over"
                              ? "rose"
                              : "amber"
                      }
                      className="text-[10px] shrink-0"
                    >
                      {row.statusLabel}
                    </Badge>
                  </div>
                  <div className="grid grid-cols-3 gap-2 rounded-lg border border-border/70 bg-muted/25 p-2 font-mono text-[11px] tabular-nums">
                    <div>
                      <div className="font-sans text-[10px] text-muted-foreground">
                        公开真实
                      </div>
                      <div className="font-bold">
                        {formatCompactUsd(row.disclosed_mrr_usd)}/m
                      </div>
                    </div>
                    <div>
                      <div className="font-sans text-[10px] text-muted-foreground">
                        美区估算
                      </div>
                      <div>
                        {formatCompactUsd(row.est_total_monthly_revenue_mid)}/m
                      </div>
                    </div>
                    <div>
                      <div className="font-sans text-[10px] text-muted-foreground">
                        全球 (×2.1)
                      </div>
                      <div className="font-bold text-emerald-600 dark:text-emerald-400">
                        {formatCompactUsd(row.global_est_total_monthly_revenue_mid)}
                        /m
                      </div>
                    </div>
                  </div>
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    {row.explanation}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>

          <Card className="hidden md:block overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border bg-muted/45 text-[11px] text-muted-foreground">
                    <th className="py-2.5 pl-4 pr-2">公开对照 App（点击核验）</th>
                    <th className="px-2 py-2.5 text-right">🍏 美区实测评分</th>
                    <th className="px-2 py-2.5 text-right">公开真实流水</th>
                    <th className="px-2 py-2.5 text-right">📐 本模型美区估算</th>
                    <th className="px-2 py-2.5 text-right">📐 全球折算 (×2.1x)</th>
                    <th className="px-2 py-2.5 text-center">校准结果</th>
                    <th className="py-2.5 pl-2 pr-4">诚实误差归因（为什么准 / 为什么偏）</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {CALIBRATION_BENCHMARKS.map((row: any) => (
                    <tr key={row.key} className="hover:bg-muted/25">
                      <td className="py-2.5 pl-4 pr-2">
                        <div className="flex items-center gap-2">
                          {row.icon_url ? (
                            <img
                              src={row.icon_url}
                              alt=""
                              loading="lazy"
                              className="size-7 rounded-md border border-border/60 shrink-0"
                            />
                          ) : null}
                          <div className="min-w-0">
                            <div className="font-semibold text-foreground truncate max-w-[180px]">
                              {row.name}
                            </div>
                            <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                              <a
                                href={`https://itunes.apple.com/lookup?id=${row.app_id}&country=us`}
                                target="_blank"
                                rel="noreferrer"
                                className="underline hover:text-foreground"
                              >
                                Apple Lookup
                              </a>
                              <span>·</span>
                              <a
                                href={buildMetaAdLibraryUrl(row.name, "US")}
                                target="_blank"
                                rel="noreferrer"
                                className="underline hover:text-foreground"
                              >
                                Meta 广告库
                              </a>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums">
                        <div>{formatCompactCount(row.apple_rating_count)}</div>
                        <div className="text-[10px] text-muted-foreground">
                          {row.apple_rating}★ · {(row.age_days / 365).toFixed(1)}年
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums">
                        <div className="font-semibold text-foreground">
                          {formatCompactUsd(row.disclosed_mrr_usd)}/月
                        </div>
                        <div className="text-[10px] text-muted-foreground truncate max-w-[140px] ml-auto" title={row.disclosure_source}>
                          {row.disclosed_period}
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums text-muted-foreground">
                        <div>{formatCompactUsd(row.est_total_monthly_revenue_mid)}/月</div>
                        <div className="text-[10px] text-muted-foreground/80">
                          {row.est_onetime_monthly_revenue_mid > 0
                            ? `订 ${formatCompactUsd(row.est_subscription_mrr_mid)} + 买断 ${formatCompactUsd(row.est_onetime_monthly_revenue_mid)}`
                            : `$${row.effective_monthly_price_usd}/月 × ${row.effective_retention_multiplier}x`}
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums">
                        <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                          {formatCompactUsd(row.global_est_total_monthly_revenue_mid)}/月
                        </div>
                        <div className="text-[10px] text-muted-foreground">
                          比值 {row.ratio}x
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-center">
                        <Badge
                          variant={
                            row.status === "exact_hit" || row.status === "within_2x"
                              ? "emerald"
                              : row.status === "within_3x"
                                ? "blue"
                                : row.status === "miss_over"
                                  ? "rose"
                                  : "amber"
                          }
                          className="text-[10px] whitespace-nowrap"
                        >
                          {row.statusLabel}
                        </Badge>
                      </td>
                      <td className="py-2.5 pl-2 pr-4 text-[11px] leading-relaxed text-muted-foreground max-w-[280px]">
                        {row.explanation}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </section>

        {/* Section 1: End-to-End Data Lineage */}
        <section id="lineage" className="scroll-mt-20 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold flex items-center gap-2">
                <Database className="size-4 text-emerald-500" />
                <span>一、端到端数据采集与计算链路（L1 → L5 → Apple Ads → P2 巡航）</span>
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                每一层均标注真实 Apple 官方接口路径与已知盲区，点击右侧「实测原始接口」可亲自核验返回 JSON。
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {PIPELINE_STAGES.map((st, idx) => (
              <Card key={st.id} id={`pipeline-${st.id}`} className="scroll-mt-24">
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5">
                        <Badge variant="emerald" className="font-mono text-[10px]">
                          STEP {idx + 1} · {st.code}
                        </Badge>
                        <Badge variant="outline" className="text-[10px]">
                          🍏 官方实测 · 高确信度
                        </Badge>
                      </div>
                      <CardTitle className="text-sm">{st.title}</CardTitle>
                    </div>
                    <a
                      href={st.verifyUrlExample}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium hover:bg-accent shrink-0"
                    >
                      <span>实测接口</span>
                      <ExternalLink className="size-3" />
                    </a>
                  </div>
                </CardHeader>
                <CardContent className="space-y-2.5 text-xs">
                  <div className="rounded bg-muted/50 px-2.5 py-1.5 font-mono text-[10.5px] text-muted-foreground break-all">
                    {st.endpoint}
                  </div>
                  <div>
                    <div className="font-medium text-foreground mb-1">采集到的客观字段：</div>
                    <ul className="list-disc pl-4 space-y-0.5 text-muted-foreground">
                      {st.captures.map((c) => (
                        <li key={c}>{c}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="rounded-md border border-amber-500/25 bg-amber-500/[0.05] p-2 text-[11px] text-amber-800 dark:text-amber-300">
                    <strong>该环节已知局限：</strong>
                    {st.blindSpots.join("；")}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        {/* Section 2: Provenance & Confidence Rubric */}
        <section id="confidence" className="scroll-mt-20 space-y-4">
          <div>
            <h2 className="text-lg font-bold flex items-center gap-2">
              <ShieldCheck className="size-4 text-emerald-500" />
              <span>二、三类数据血统 × 三级确信度标准</span>
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              全站强制区分「客观事实」、「规则推演」与「财务估算」，绝不把模型估算伪装成 Apple 官方数据。
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {(Object.values(PROVENANCE_TIERS) as any[]).map((tier) => (
              <Card key={tier.id}>
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="text-sm">{tier.label}</CardTitle>
                    <Badge
                      variant={
                        tier.id === "official"
                          ? "emerald"
                          : tier.id === "ai"
                            ? "violet"
                            : "amber"
                      }
                      className="text-[10px]"
                    >
                      {tier.confidenceLabel}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="text-xs leading-relaxed text-muted-foreground">
                  {tier.summary}
                </CardContent>
              </Card>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {(Object.values(CONFIDENCE_LEVELS) as any[]).map((c) => (
              <div
                key={c.id}
                className="rounded-xl border border-border bg-card/70 p-3.5 space-y-1.5"
              >
                <div className="flex items-center gap-2">
                  <Badge
                    variant={
                      c.id === "high"
                        ? "emerald"
                        : c.id === "medium"
                          ? "blue"
                          : "amber"
                    }
                  >
                    {c.label}
                  </Badge>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {c.criteria}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Section 3: Verbatim Scoring & Financial Model Formulas */}
        <section className="space-y-4">
          <div>
            <h2 className="text-lg font-bold flex items-center gap-2">
              <Calculator className="size-4 text-violet-500" />
              <span>三、全部评分机制与财务模型公式（逐条对应生产源码）</span>
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              以下每一条权重与阈值均直接提取自线上代码；若认为某项权重不合理，可直接定位源码文件调整。
            </p>
          </div>

          {/* 3.1 Win Score */}
          <Card id="win-score" className="scroll-mt-24">
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-base">
                  1. {SCORING_FORMULAS.win_score.title}
                </CardTitle>
                <div className="flex items-center gap-1.5">
                  <Badge variant="violet">🧠 规则/AI 推演</Badge>
                  <code className="rounded bg-muted px-2 py-0.5 text-[10.5px]">
                    {SCORING_FORMULAS.win_score.codeRef}
                  </code>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="rounded-lg border border-border bg-muted/40 p-3 font-mono text-[11.5px]">
                {SCORING_FORMULAS.win_score.formula}
              </div>
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                {SCORING_FORMULAS.win_score.components.map((comp) => (
                  <div
                    key={comp.name}
                    className="rounded-lg border border-border/70 bg-background/70 p-3 space-y-1.5"
                  >
                    <div className="font-semibold text-foreground">{comp.name}</div>
                    <ul className="list-disc pl-4 space-y-1 text-muted-foreground">
                      {comp.rules.map((r) => (
                        <li key={r}>{r}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
              <div className="rounded-md border border-amber-500/25 bg-amber-500/[0.05] p-2.5 text-[11px] text-amber-800 dark:text-amber-300">
                <strong>审阅提示：</strong>
                {SCORING_FORMULAS.win_score.blindSpots.join("；")}
              </div>
            </CardContent>
          </Card>

          {/* 3.2 Replicability & 5-Engine Attribution */}
          <Card id="replicability" className="scroll-mt-24">
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-base">
                  2. {SCORING_FORMULAS.replicability.title}
                </CardTitle>
                <div className="flex items-center gap-1.5">
                  <Badge variant="violet">🧠 规则/AI 推演</Badge>
                  <code className="rounded bg-muted px-2 py-0.5 text-[10.5px]">
                    {SCORING_FORMULAS.replicability.codeRef}
                  </code>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="rounded-lg border border-border bg-muted/40 p-3 font-mono text-[11.5px]">
                {SCORING_FORMULAS.replicability.formula}
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {SCORING_FORMULAS.replicability.grades.map((g) => (
                  <div
                    key={g.grade}
                    className="rounded-lg border border-border/70 bg-background/70 p-2.5 space-y-1"
                  >
                    <Badge
                      variant={
                        g.grade === "S" || g.grade === "A"
                          ? "emerald"
                          : g.grade === "B"
                            ? "amber"
                            : "rose"
                      }
                    >
                      {g.grade} 级判定门槛
                    </Badge>
                    <p className="text-[11px] leading-relaxed text-muted-foreground">
                      {g.rule}
                    </p>
                  </div>
                ))}
              </div>
              <div className="rounded-lg border border-border/70 bg-background/70 p-3 space-y-1.5">
                <div className="font-semibold text-foreground">
                  五维起量引擎特征加权明细（归一化为 100%）：
                </div>
                <ul className="list-disc pl-4 space-y-1 text-muted-foreground">
                  {SCORING_FORMULAS.replicability.engines.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-md border border-amber-500/25 bg-amber-500/[0.05] p-2.5 text-[11px] text-amber-800 dark:text-amber-300">
                <strong>审阅提示：</strong>
                {SCORING_FORMULAS.replicability.blindSpots.join("；")}
              </div>
            </CardContent>
          </Card>

          {/* 3.3 Revenue & Downloads Model */}
          <Card id="revenue-model" className="scroll-mt-24">
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-base">
                  3. {SCORING_FORMULAS.revenue_model.title}
                </CardTitle>
                <div className="flex items-center gap-1.5">
                  <Badge variant="amber">📐 财务模型估算</Badge>
                  <code className="rounded bg-muted px-2 py-0.5 text-[10.5px]">
                    {SCORING_FORMULAS.revenue_model.codeRef}
                  </code>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="rounded-lg border border-border bg-muted/40 p-3 font-mono text-[11.5px]">
                {SCORING_FORMULAS.revenue_model.formula}
              </div>
              <ul className="list-disc pl-4 space-y-1.5 text-muted-foreground">
                {SCORING_FORMULAS.revenue_model.assumptions.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
              <div className="rounded-md border border-amber-500/25 bg-amber-500/[0.05] p-2.5 text-[11px] text-amber-800 dark:text-amber-300">
                <strong>已知误差源：</strong>
                {SCORING_FORMULAS.revenue_model.blindSpots.join("；")}
              </div>
            </CardContent>
          </Card>

          {/* 3.4 P2 Anomalies */}
          <Card id="anomalies" className="scroll-mt-24">
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-base">
                  4. {SCORING_FORMULAS.anomalies.title}
                </CardTitle>
                <div className="flex items-center gap-1.5">
                  <Badge variant="emerald">🍏 官方多日快照 Diff</Badge>
                  <code className="rounded bg-muted px-2 py-0.5 text-[10.5px]">
                    {SCORING_FORMULAS.anomalies.codeRef}
                  </code>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-2.5 text-xs">
              <div className="rounded-lg border border-border bg-muted/40 p-3 font-mono text-[11.5px]">
                {SCORING_FORMULAS.anomalies.formula}
              </div>
              <ul className="list-disc pl-4 space-y-1 text-muted-foreground">
                {SCORING_FORMULAS.anomalies.engines.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </section>

        {/* Section 3.5: Anti-Examples (Rejected D-Grade False Blue Oceans) */}
        {rejectedExamples.length > 0 ? (
          <section id="rejected" className="scroll-mt-20 space-y-4">
            <div>
              <h2 className="text-lg font-bold flex items-center gap-2">
                <ShieldAlert className="size-4 text-rose-500" />
                <span>反例自证：我们真实毙掉了哪些「假蓝海」（D 级避坑样本）</span>
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                如果一个选品系统只吹高分不排雷，它一定不可信。以下是当前线上库里被排雷引擎明确标为 🔴 D 级禁跟的真实赛道与否决原因：
              </p>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {rejectedExamples.map((ex: any) => (
                <Card key={ex.keyword} className="border-rose-500/25 bg-rose-500/[0.02]">
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between gap-2">
                      <a
                        href={`/opportunity/${encodeURIComponent(ex.keyword)}`}
                        className="font-semibold text-sm hover:underline truncate"
                      >
                        {ex.keyword}
                      </a>
                      <Badge variant="rose" className="text-[10px] shrink-0">
                        🔴 D级禁跟 ({ex.rep_score ?? "—"}分)
                      </Badge>
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      {ex.category} · 胜率分 {Number(ex.opportunity_score || 0).toFixed(1)} · 90天新包 {ex.clone_stampede_count || 0}
                    </div>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground space-y-1.5">
                    {ex.trap_warnings?.length > 0 ? (
                      <div className="rounded bg-rose-500/10 px-2 py-1.5 text-[11px] text-rose-700 dark:text-rose-300">
                        <strong>触发硬排雷：</strong>
                        {ex.trap_warnings.join("；")}
                      </div>
                    ) : null}
                    {ex.summary ? <p className="leading-relaxed">{ex.summary}</p> : null}
                  </CardContent>
                </Card>
              ))}
            </div>
          </section>
        ) : null}

        {/* Section 4: Known Blind Spots & Invite Critique */}
        <section id="blind-spots" className="scroll-mt-20 space-y-4">
          <div>
            <h2 className="text-lg font-bold flex items-center gap-2">
              <AlertTriangle className="size-4 text-amber-500" />
              <span>四、已知盲区 & 欢迎审阅者挑错清单（What Could Be Wrong）</span>
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              主动摊开我们当前 V1 系统最容易被质疑的 5 个局限性，方便同行和投资人直接指出「哪条链路不对」。
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {KNOWN_BLIND_SPOTS.map((b) => (
              <Card key={b.id} className="border-amber-500/25">
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="text-sm">{b.title}</CardTitle>
                    <Badge
                      variant={b.severity === "HIGH" ? "rose" : b.severity === "MEDIUM" ? "amber" : "secondary"}
                      className="text-[10px]"
                    >
                      影响度：{b.severity}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-2 text-xs text-muted-foreground">
                  <p className="leading-relaxed">{b.detail}</p>
                  <div className="rounded-md bg-muted/40 px-2.5 py-1.5 text-[11px] text-foreground">
                    <strong>人工复核建议：</strong>
                    {b.howToCheck}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        {/* Section 5: Live Raw Verification Inspector */}
        <section id="verifier" className="scroll-mt-20 space-y-4">
          <div>
            <h2 className="text-lg font-bold flex items-center gap-2">
              <Search className="size-4 text-emerald-500" />
              <span>五、现场原始数据验真器（直连 Apple 官方接口交叉核对）</span>
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              输入任意 App ID 或赛道词，一键打开 Apple 官方原始 JSON 与本站 API 逐字段比对。
            </p>
          </div>
          <Card>
            <CardContent className="p-4 space-y-4">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <label className="text-xs font-semibold">
                    按 Apple App ID 验真（L3 / L4 / L5）
                  </label>
                  <div className="flex items-center gap-2">
                    <Input
                      value={verifyAppId}
                      onChange={(e) => setVerifyAppId(e.target.value)}
                      placeholder="输入数字 App ID，如 1498924279"
                      className="font-mono text-xs"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <a
                      href={`https://apps.apple.com/us/app/id${cleanAppId}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium hover:bg-accent"
                    >
                      <span>App Store 官方商店页</span>
                      <ExternalLink className="size-3" />
                    </a>
                    <a
                      href={`https://itunes.apple.com/lookup?id=${cleanAppId}&country=us`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20"
                    >
                      <span>Apple Lookup 原始 JSON</span>
                      <ExternalLink className="size-3" />
                    </a>
                    <a
                      href={`https://itunes.apple.com/us/rss/customerreviews/id=${cleanAppId}/sortBy=mostRecent/json`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium hover:bg-accent"
                    >
                      <span>Apple RSS 真实评论 JSON</span>
                      <ExternalLink className="size-3" />
                    </a>
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-semibold">
                    按关键词赛道验真（L1 / L2 / 本站算分 JSON）
                  </label>
                  <div className="flex items-center gap-2">
                    <Input
                      value={verifyKeyword}
                      onChange={(e) => setVerifyKeyword(e.target.value)}
                      placeholder="如 time card calculator, guitar tuner"
                      className="text-xs"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <a
                      href={`https://itunes.apple.com/search?term=${encodeURIComponent(cleanKw)}&country=us&entity=software&limit=20`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20"
                    >
                      <span>Apple Search Top-20 JSON</span>
                      <ExternalLink className="size-3" />
                    </a>
                    <a
                      href={`/api/opportunity?keyword=${encodeURIComponent(cleanKw)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium hover:bg-accent"
                    >
                      <span>本站赛道原始 API JSON</span>
                      <ExternalLink className="size-3" />
                    </a>
                    <a
                      href={`/opportunity/${encodeURIComponent(cleanKw)}`}
                      className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium hover:bg-accent"
                    >
                      <span>打开交互式估值报告</span>
                      <ArrowRight className="size-3" />
                    </a>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </section>

        {/* Section 6: ShipFast MCP Integration */}
        <section id="mcp" className="scroll-mt-20 space-y-4 pb-10">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold flex items-center gap-2">
                <Cpu className="size-4 text-violet-500" />
                <span>六、ShipFast MCP Server（给 Claude / Cursor / Antigravity 直接调用与审计）</span>
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                支持「远端免安装 Streamable HTTP MCP（/api/mcp）」与「本地零依赖 Stdio MCP（scripts/shipfast_mcp.mjs）」，每次返回均自带数据血统、确信度与 Apple 官方验证链接。
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={runLiveMcpHandshake}
              disabled={mcpTestLoading}
              className="gap-1.5"
            >
              <Terminal className="size-3.5" />
              <span>{mcpTestLoading ? "调用中..." : "在线实测 POST /api/mcp"}</span>
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Card>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-sm flex items-center gap-1.5">
                    <Code2 className="size-4 text-emerald-500" />
                    <span>方式 A：远端免安装 HTTP MCP（推荐外部审阅）</span>
                  </CardTitle>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleCopy("remote_mcp", remoteMcpJson, "远端 MCP 配置")}
                    className="h-7 gap-1 text-xs"
                  >
                    {copiedKey === "remote_mcp" ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5" />}
                    <span>复制 JSON</span>
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-2">
                <pre className="overflow-x-auto rounded-lg border border-border bg-muted/50 p-3 font-mono text-[11px]">
                  {remoteMcpJson}
                </pre>
                <p className="text-[11px] text-muted-foreground">
                  只读开放，无需本地数据库，直接对接线上 R2 零读取快照与 D1；GET{" "}
                  <a href="/api/mcp" target="_blank" rel="noreferrer" className="underline">
                    /api/mcp
                  </a>{" "}
                  可查看能力清单。
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-sm flex items-center gap-1.5">
                    <Terminal className="size-4 text-violet-500" />
                    <span>方式 B：本地离线 Stdio MCP（npm run mcp）</span>
                  </CardTitle>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleCopy("local_mcp", localMcpJson, "本地 MCP 配置")}
                    className="h-7 gap-1 text-xs"
                  >
                    {copiedKey === "local_mcp" ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5" />}
                    <span>复制 JSON</span>
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-2">
                <pre className="overflow-x-auto rounded-lg border border-border bg-muted/50 p-3 font-mono text-[11px]">
                  {localMcpJson}
                </pre>
                <p className="text-[11px] text-muted-foreground">
                  直读本地 <code>data/radar.sqlite</code> / Miniflare D1，零外网延迟与零配额消耗。
                </p>
              </CardContent>
            </Card>
          </div>

          {mcpTestOutput ? (
            <Card className="border-emerald-500/30">
              <CardHeader className="pb-2">
                <CardTitle className="text-xs font-mono text-emerald-600 dark:text-emerald-400">
                  ✓ POST /api/mcp → shipfast_search_tracks(sort=asa_desc, limit=3) 实时响应
                </CardTitle>
              </CardHeader>
              <CardContent>
                <pre className="max-h-72 overflow-auto rounded-lg bg-muted/50 p-3 font-mono text-[11px]">
                  {mcpTestOutput}
                </pre>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">
                已暴露 MCP 工具（{MCP_TOOLS.length} 个）与资源（{MCP_RESOURCES.length} 个）
              </CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-2 md:grid-cols-2 text-xs">
              {MCP_TOOLS.map((t) => (
                <div
                  key={t.name}
                  className="rounded-lg border border-border/70 bg-background/70 p-2.5 space-y-1"
                >
                  <div className="font-mono font-semibold text-foreground">{t.name}</div>
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    {t.description}
                  </p>
                </div>
              ))}
              {MCP_RESOURCES.map((r) => (
                <div
                  key={r.uri}
                  className="rounded-lg border border-emerald-500/25 bg-emerald-500/[0.04] p-2.5 space-y-1"
                >
                  <div className="flex items-center gap-1.5">
                    <Badge variant="emerald" className="text-[9px]">RESOURCE</Badge>
                    <span className="font-mono font-semibold text-foreground">{r.uri}</span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    {r.description}
                  </p>
                </div>
              ))}
            </CardContent>
          </Card>
        </section>
      </main>
    </div>
  );
}
