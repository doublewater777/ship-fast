import React, { useCallback, useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import {
  Activity,
  ArrowLeft,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Globe2,
  Loader2,
  RotateCcw,
  Search,
  Share2,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { toast } from "sonner";
import { AdminTokenDialog } from "@/components/admin-token-dialog";
import { AppTrajectoryDialog } from "@/components/app-trajectory-dialog";
import {
  DataProvenanceDisclosureBar,
  ProvenanceBadge,
} from "@/components/data-provenance-badge";
import {
  MetricAuditTooltip,
  buildCompetitorMrrAudit,
  buildMetaAdLibraryUrl,
  buildMrrAudit,
  buildSignalAudit,
  buildWinScoreAudit,
} from "@/components/metric-audit-tooltip";
import { ExecutionBlueprintPanel } from "@/components/execution-blueprint-panel";
import {
  CompetitorGrowthStrip,
  TrackReplicabilityBanner,
} from "@/components/growth-attribution-card";
import { PrecisionDecisionPanel } from "@/components/precision-decision-panel";
import { TrackArenaPanel } from "@/components/track-arena-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { RatingHistogram } from "@/components/ui/rating-histogram";
import { ScoreRing } from "@/components/ui/score-ring";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Slider } from "@/components/ui/slider";
import { SegmentedTabs } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import {
  DEFAULT_ESTIMATOR_PARAMS,
  aggregateMarketEstimate,
  estimateAppRevenue,
  formatCompactCount,
  formatCompactUsd,
} from "@/lib/revenue-estimator.js";
import {
  buildInvestorMemoMarkdown,
  buildVentureThesis,
  clusterPainReviews,
} from "@/lib/venture-intelligence.js";

const loadOpportunityByKeyword = createServerFn({ method: "GET" })
  .validator((input: { keyword: string; country?: string }) => ({
    keyword: String(input?.keyword || ""),
    country: String(input?.country || "US").toUpperCase(),
  }))
  .handler(async ({ data }) => {
    try {
      const { env } = await import("cloudflare:workers");
      const { getOpportunityDetailData } = await import(
        "../lib/radar-service.js"
      );
      const cc = data.country || String((env as any)?.DEFAULT_COUNTRY || "US");
      const detail = await getOpportunityDetailData(env, data.keyword, cc);
      return { detail, keyword: data.keyword, country: cc };
    } catch {
      return { detail: null, keyword: data.keyword, country: data.country };
    }
  });

export const Route = createFileRoute("/opportunity/$keyword")({
  loader: ({ params }) =>
    loadOpportunityByKeyword({
      data: { keyword: decodeURIComponent(params.keyword), country: "US" },
    }),
  head: ({ loaderData, params }) => {
    const kw = decodeURIComponent(params.keyword || "");
    const detail = (loaderData as any)?.detail;
    const score = detail
      ? Number(detail.opportunity_score || 0).toFixed(1)
      : null;
    const title = detail
      ? `${detail.keyword} (${score}分) · ShipFast Venture Terminal`
      : `${kw} · ShipFast Venture Terminal`;
    const desc = detail
      ? `${detail.category} 赛道投研报告 · 中位评分数 ${detail.median_rating_count || 0} · ${(detail.competitors || []).length} 款真机竞品与 ${(detail.all_pain_quotes || []).length} 条差评聚类`
      : "全球 iOS 订阅赛道投研、ASA 单元经济与退出估值终端";
    const ogImg =
      detail?.competitors?.[0]?.icon_url_512 ||
      detail?.competitors?.[0]?.icon_url_100;

    return {
      meta: [
        { title },
        { name: "description", content: desc },
        { property: "og:title", content: title },
        { property: "og:description", content: desc },
        ...(ogImg ? [{ property: "og:image", content: ogImg }] : []),
      ],
    };
  },
  component: OpportunityDetailPage,
});

const SIGNAL_META: Record<
  string,
  { text: string; variant: "emerald" | "rose" | "blue" | "violet" | "secondary" }
> = {
  rising_velocity: { text: "新秀黑马", variant: "emerald" },
  pain_gap: { text: "痛点缝隙", variant: "rose" },
  niche_keyword_gap: { text: "长尾红利", variant: "blue" },
  localization_arbitrage: { text: "跨区套利", variant: "violet" },
};

const PAGE_TABS = [
  { value: "competitors", label: "竞品画廊与档案" },
  { value: "arena", label: "Top-5 同屏攻防" },
  { value: "pain_clusters", label: "AI 差评聚类" },
  { value: "blueprint", label: "交付蓝图 (ASO+ASA+StoreKit)" },
  { value: "brief", label: "Cursor 立项包" },
  { value: "ic_memo", label: "IC 投资备忘录" },
];

const FEE_MODES = [
  { value: "gross", label: "总流水 (Gross)" },
  { value: "net_15", label: "中小开发者净入 (-15%)" },
  { value: "net_30", label: "标准抽成净入 (-30%)" },
];

const CONFIDENCE_TEXT: Record<string, string> = {
  high: "高置信（含 L4/畅销榜 + 实测内购）",
  medium: "中置信（含评分数 + 定价基准）",
  low: "参考区间（待补抓内购明细）",
};

async function copyToClipboard(text: string) {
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

function OpportunityDetailPage() {
  const navigate = useNavigate();
  const params = Route.useParams();
  const loaderRes = Route.useLoaderData() as {
    detail: any;
    keyword: string;
    country: string;
  };

  const decodedKeyword = useMemo(
    () => decodeURIComponent(params.keyword || loaderRes?.keyword || ""),
    [params.keyword, loaderRes?.keyword]
  );

  const [detail, setDetail] = useState<any>(loaderRes?.detail ?? null);
  const [loading, setLoading] = useState(!loaderRes?.detail);
  const [activeTab, setActiveTab] = useState("competitors");
  const [enriching, setEnriching] = useState(false);

  const [estParams, setEstParams] = useState({ ...DEFAULT_ESTIMATOR_PARAMS });

  const liveCompetitors = useMemo(() => {
    const rawList: any[] = detail?.competitors || [];
    return rawList.map((c) => ({
      ...c,
      live_estimate: estimateAppRevenue(c, estParams),
    }));
  }, [detail?.competitors, estParams]);

  const liveMarket = useMemo(
    () => aggregateMarketEstimate(detail?.competitors || [], estParams),
    [detail?.competitors, estParams]
  );

  const painClusters = useMemo(
    () => clusterPainReviews(detail?.all_pain_quotes || []),
    [detail?.all_pain_quotes]
  );

  const ventureThesis = useMemo(() => {
    if (!detail) return null;
    return buildVentureThesis(
      { ...detail, competitors: liveCompetitors },
      liveMarket,
      estParams
    );
  }, [detail, liveCompetitors, liveMarket, estParams]);

  const icMemoMarkdown = useMemo(() => {
    if (!detail || !ventureThesis) return "";
    return buildInvestorMemoMarkdown(
      detail,
      liveMarket,
      ventureThesis,
      painClusters
    );
  }, [detail, liveMarket, ventureThesis, painClusters]);

  const [rawModalOpen, setRawModalOpen] = useState(false);
  const [rawLoading, setRawLoading] = useState(false);
  const [rawMeta, setRawMeta] = useState<{
    appName: string;
    appId: string;
    kind: string;
    url: string;
    r2Key: string;
  } | null>(null);
  const [rawText, setRawText] = useState("");
  const [rawError, setRawError] = useState("");
  const [rawFilter, setRawFilter] = useState("");

  const [lightbox, setLightbox] = useState<{
    open: boolean;
    appName: string;
    device: string;
    urls: string[];
    index: number;
  }>({ open: false, appName: "", device: "iPhone", urls: [], index: 0 });
  const [activeTrajectoryApp, setActiveTrajectoryApp] = useState<any | null>(
    null
  );
  const [tokenDialogOpen, setTokenDialogOpen] = useState(false);

  const authHeaders = useCallback((): Record<string, string> => {
    if (typeof window === "undefined") return {};
    const tok = window.localStorage.getItem("radar_admin_token");
    return tok ? { Authorization: `Bearer ${tok}` } : {};
  }, []);

  const reloadDetail = useCallback(async () => {
    if (!decodedKeyword) return;
    setLoading(true);
    try {
      const res = await fetch(
        `/api/opportunity?keyword=${encodeURIComponent(decodedKeyword)}`
      );
      if (res.ok) {
        setDetail(await res.json());
      }
    } finally {
      setLoading(false);
    }
  }, [decodedKeyword]);

  useEffect(() => {
    if (!loaderRes?.detail) {
      reloadDetail();
    } else {
      setDetail(loaderRes.detail);
      setLoading(false);
    }
  }, [loaderRes?.detail, reloadDetail]);

  const sharePageLink = useCallback(async () => {
    if (typeof window === "undefined") return;
    const shareUrl = `${window.location.origin}/opportunity/${encodeURIComponent(decodedKeyword)}`;
    await copyToClipboard(shareUrl);
    toast.success(`已复制独立投研报告链接：${shareUrl}`);
  }, [decodedKeyword]);

  const triggerEnrich = useCallback(async () => {
    if (!decodedKeyword) return;
    setEnriching(true);
    try {
      const tok =
        typeof window !== "undefined"
          ? window.localStorage.getItem("radar_admin_token")
          : null;
      const res = await fetch("/api/scan/trigger", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(tok ? { Authorization: `Bearer ${tok}` } : {}),
        },
        body: JSON.stringify({
          mode: "enrich_keyword",
          keyword: decodedKeyword,
        }),
      });
      const out = await res.json();
      if (res.status === 401) {
        setTokenDialogOpen(true);
        return;
      }
      toast.success(out.message || "已完成边缘深抓并归档 R2");
      await reloadDetail();
    } finally {
      setEnriching(false);
    }
  }, [decodedKeyword, reloadDetail]);

  const openRawJsonViewer = useCallback(
    async (appName: string, appId: string, kind: string) => {
      const url = `/api/raw/app/${encodeURIComponent(appId)}/${encodeURIComponent(kind)}?country=US`;
      setRawMeta({
        appName,
        appId,
        kind,
        url,
        r2Key: `apps/US/${appId}/${kind}.json`,
      });
      setRawText("");
      setRawError("");
      setRawFilter("");
      setRawModalOpen(true);
      setRawLoading(true);
      try {
        const res = await fetch(url);
        const r2Header = res.headers.get("X-R2-Key");
        if (r2Header) {
          setRawMeta((prev) => (prev ? { ...prev, r2Key: r2Header } : prev));
        }
        if (!res.ok) {
          const errObj = await res
            .json()
            .catch(() => ({ error: `HTTP ${res.status}` }));
          setRawError(errObj.error || `读取失败 (${res.status})`);
          return;
        }
        const rawStr = await res.text();
        try {
          const parsed = JSON.parse(rawStr);
          setRawText(JSON.stringify(parsed, null, 2));
        } catch {
          setRawText(rawStr);
        }
      } catch (err) {
        setRawError(err instanceof Error ? err.message : String(err));
      } finally {
        setRawLoading(false);
      }
    },
    []
  );

  const filteredRawText = useMemo(() => {
    if (!rawFilter.trim() || !rawText) return rawText;
    const needle = rawFilter.trim().toLowerCase();
    const lines = rawText.split("\n");
    const matched = lines.filter((line) => line.toLowerCase().includes(needle));
    return matched.length > 0
      ? matched.join("\n")
      : `// 未找到包含 "${rawFilter}" 的字段行`;
  }, [rawFilter, rawText]);

  const score = Number(detail?.opportunity_score || 0);
  const bd = detail?.score_breakdown || {};
  const sigs: string[] = detail?.signal_types || [];

  return (
    <div className="terminal-canvas min-h-screen bg-background text-foreground">
      {/* Sticky Venture Header */}
      <header className="sticky top-0 z-30 border-b border-border/85 bg-card/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 sm:gap-3 px-3 sm:px-4">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate({ to: "/" })}
            >
              <ArrowLeft className="size-3.5" />
              <span className="hidden sm:inline">返回终端</span>
            </Button>
            <Separator orientation="vertical" className="h-5 hidden sm:block" />
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold tracking-tight">
                {detail ? detail.keyword : decodedKeyword}
              </div>
              <div className="truncate text-[11px] text-muted-foreground">
                {detail
                  ? `${detail.category} · 胜率分 ${score.toFixed(1)}/100 · ${(detail.competitors || []).length} 款竞品 · ${(detail.all_pain_quotes || []).length} 条差评证据`
                  : "ShipFast Venture Intelligence Report"}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate({ to: "/how-it-works" })}
              title="查看完整评分机制、数据链路、确信度与现场验真器"
            >
              <BookOpen className="size-3.5 text-emerald-500" />
              <span className="hidden lg:inline">How It Works</span>
            </Button>
            <Button variant="outline" size="sm" onClick={sharePageLink}>
              <Share2 className="size-3.5" />
              <span className="hidden sm:inline">分享报告</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              loading={enriching}
              onClick={triggerEnrich}
            >
              <Sparkles className="size-3.5" />
              <span className="hidden md:inline">边缘深抓 L5</span>
            </Button>
            {icMemoMarkdown ? (
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  await copyToClipboard(icMemoMarkdown);
                  toast.success(`已复制「${detail.keyword}」IC 投资尽调备忘录`);
                }}
              >
                <FileText className="size-3.5" />
                <span className="hidden lg:inline">复制 IC 备忘录</span>
              </Button>
            ) : null}
            <Button
              variant="emerald"
              size="sm"
              onClick={async () => {
                if (detail?.cursor_context_markdown) {
                  await copyToClipboard(detail.cursor_context_markdown);
                  toast.success(`已复制「${detail.keyword}」完整 Cursor 立项包`);
                }
              }}
            >
              <Copy className="size-3.5" />
              复制立项包
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-5 px-4 py-6">
        {loading ? (
          <div className="space-y-4">
            <Skeleton className="h-44 w-full rounded-xl" />
            <Skeleton className="h-36 w-full rounded-xl" />
            <Skeleton className="h-64 w-full rounded-xl" />
          </div>
        ) : !detail ? (
          <Card>
            <CardContent className="py-16 text-center space-y-3">
              <div className="text-base font-semibold">
                未在 D1 情报仓中找到赛道「{decodedKeyword}」
              </div>
              <p className="text-xs text-muted-foreground">
                请确认关键词拼写，或先运行 npm run cf:sync:local 同步本地无损库。
              </p>
              <Button onClick={() => navigate({ to: "/" })}>
                返回投研终端首页
              </Button>
            </CardContent>
          </Card>
        ) : (
          <>
            <DataProvenanceDisclosureBar compact />

            {/* Hero Track Overview */}
            <Card className="relative overflow-hidden">
              <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-emerald-500 via-blue-500/70 to-transparent" />
              <CardContent className="p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {detail.depth >= 1 ? (
                        <Badge variant="blue">长尾套利子词</Badge>
                      ) : null}
                      <h1 className="text-2xl font-bold tracking-tight">
                        {detail.keyword}
                      </h1>
                      {detail.asa_popularity !== null &&
                      detail.asa_popularity !== undefined ? (
                        <Badge
                          variant="emerald"
                          title={`100% 采自 Apple Ads 官方接口 (${detail.asa_popularity_source || "apple_ads"}) · 品类 ${detail.asa_genre || "-"} 排名 #${detail.asa_rank_in_genre || "-"}`}
                          className="font-mono text-xs"
                        >
                          Apple Ads 官方热度 SP {detail.asa_popularity}/100
                        </Badge>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground tabular-nums">
                      <ProvenanceBadge tier="official" />
                      <span>分类：{detail.category}</span>
                      <span>·</span>
                      <span>中位评分数：{detail.median_rating_count || 0}</span>
                      {detail.parent_median_ratings !== null &&
                      detail.parent_median_ratings !== undefined ? (
                        <>
                          <span>·</span>
                          <span>
                            母词「{detail.source_seed}」中位{" "}
                            {detail.parent_median_ratings} 评（竞争落差比{" "}
                            {detail.niche_gap_ratio}）
                          </span>
                        </>
                      ) : null}
                      <span>·</span>
                      <span>
                        90天跟风新包：{detail.clone_stampede_count || 0}
                      </span>
                      <span>·</span>
                      <span>新秀黑马：{detail.rising_star_count || 0}</span>
                    </div>
                  </div>

                  <MetricAuditTooltip audit={buildWinScoreAudit(detail)}>
                    <ScoreRing
                      score={score}
                      size={58}
                      strokeWidth={4}
                      label="AI 胜率总分"
                    />
                  </MetricAuditTooltip>
                </div>

                {sigs.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {sigs.map((k) => {
                      const meta = SIGNAL_META[k] || {
                        text: k,
                        variant: "secondary" as const,
                      };
                      return (
                        <MetricAuditTooltip key={k} audit={buildSignalAudit(k, detail)}>
                          <Badge variant={meta.variant}>
                            {meta.text}
                          </Badge>
                        </MetricAuditTooltip>
                      );
                    })}
                  </div>
                ) : null}

                <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground">真实需求</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {bd.demand_25 ?? 0}/25
                      </span>
                    </div>
                    <Progress
                      ariaLabel="真实需求评分"
                      value={Number(bd.demand_25 || 0)}
                      max={25}
                      indicatorClassName="bg-emerald-500"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground">老品痛点</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {bd.pain_gap_30 ?? 0}/30
                      </span>
                    </div>
                    <Progress
                      ariaLabel="老品痛点评分"
                      value={Number(bd.pain_gap_30 || 0)}
                      max={30}
                      indicatorClassName="bg-rose-500"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground">套利红利</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {bd.competition_arbitrage_25 ?? 0}/25
                      </span>
                    </div>
                    <Progress
                      ariaLabel="套利红利评分"
                      value={Number(bd.competition_arbitrage_25 || 0)}
                      max={25}
                      indicatorClassName="bg-blue-500"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground">交付安全</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {bd.execution_safety_20 ?? 0}/20
                      </span>
                    </div>
                    <Progress
                      ariaLabel="交付安全评分"
                      value={Number(bd.execution_safety_20 || 0)}
                      max={20}
                      indicatorClassName="bg-violet-500"
                    />
                  </div>
                </div>

                {(detail.search_hints || []).length > 0 ? (
                  <div className="space-y-1.5 pt-1">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                      <ProvenanceBadge tier="official" />
                      <span>L1 Apple 搜索框下拉真实意图词（{detail.search_hints.length} 条）</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {detail.search_hints.map((h: any) => (
                        <Badge key={h.rank} variant="secondary">
                          #{h.rank} {h.hint_term}
                          {h.asa_popularity ? (
                            <span className="ml-1 font-mono text-emerald-600 dark:text-emerald-400">
                              · 🍏SP {h.asa_popularity}
                            </span>
                          ) : null}
                        </Badge>
                      ))}
                    </div>
                  </div>
                ) : null}
              </CardContent>
            </Card>

            {detail.replicability ? (
              <TrackReplicabilityBanner replicability={detail.replicability} />
            ) : null}

            <PrecisionDecisionPanel
              detail={detail}
              competitors={liveCompetitors}
              authHeaders={authHeaders}
              onRequireAdminToken={() => setTokenDialogOpen(true)}
              onReloadDetail={reloadDetail}
            />

            {/* Interactive Market TAM + Venture Unit Economics + Acquire.com Exit Valuation */}
            <Card>
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="flex flex-wrap items-center gap-1.5">
                      <TrendingUp className="size-4 text-emerald-500" />
                      <span>赛道 TAM、ASA 买量盈亏红线与并购退出估值模拟器</span>
                      <ProvenanceBadge tier="estimated" compact={false} />
                    </CardTitle>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      苹果官方不对外披露竞品真实账单；以下基于 🍏 官方实测评论增速与内购价目表建模测算，可拖动滑块校准漏斗参数
                    </p>
                  </div>
                  <Badge variant="emerald" className="font-mono tabular-nums">
                    🍏 官方实测含内购/付费竞品 {liveMarket.monetized_apps}/
                    {liveMarket.sample_apps} 款
                  </Badge>
                </div>
              </CardHeader>

              <CardContent className="space-y-5">
                {/* Top KPI Strip */}
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  <div className="rounded-lg border border-border bg-muted/30 p-3.5 space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
                      <span>Top-5 竞品月下载量池</span>
                      <ProvenanceBadge tier="estimated" />
                    </div>
                    <div className="font-mono text-lg font-bold tracking-tight tabular-nums">
                      {formatCompactCount(liveMarket.monthly_downloads_low)} –{" "}
                      {formatCompactCount(liveMarket.monthly_downloads_high)} / 月
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      中位基准：
                      {formatCompactCount(liveMarket.monthly_downloads_mid)}{" "}
                      次下载/月
                    </div>
                  </div>

                  <MetricAuditTooltip
                    audit={buildMrrAudit({
                      ...detail,
                      competitors: liveCompetitors,
                      market_estimate: liveMarket,
                    })}
                    className="w-full"
                  >
                    <div className="w-full rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3.5 space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
                        <span>
                          Top-5 估算总月收入（
                          {estParams.appleFeeMode === "gross"
                            ? "Gross 总流水"
                            : estParams.appleFeeMode === "net_15"
                              ? "扣 15% 后净入"
                              : "扣 30% 后净入"}
                          ）
                        </span>
                        <ProvenanceBadge tier="estimated" />
                      </div>
                      <div className="font-mono text-lg font-bold tracking-tight text-emerald-700 dark:text-emerald-300 tabular-nums">
                        {formatCompactUsd(liveMarket.total_monthly_revenue_low)} –{" "}
                        {formatCompactUsd(liveMarket.total_monthly_revenue_high)} / 月
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        中位 {formatCompactUsd(liveMarket.total_monthly_revenue_mid)}/月（纯订阅 MRR {formatCompactUsd(liveMarket.subscription_mrr_mid || 0)} + 买断 {formatCompactUsd(liveMarket.onetime_monthly_revenue_mid || 0)}）
                      </div>
                    </div>
                  </MetricAuditTooltip>

                  {ventureThesis ? (
                    <MetricAuditTooltip
                      audit={{
                        title: `ASA 买量盈亏红线（CPT ≤ $${ventureThesis.unit_economics.max_asa_cpt_usd}）`,
                        tier: "estimated",
                        confidence: "medium",
                        confidenceReason:
                          "按 3x LTV:CAC 机构安全边际与当前付费墙/转化率滑块实时推导。",
                        source: "竞品定价基准 + 下方交互式假设滑块 → venture-intelligence.js",
                        formula:
                          "单付费净 LTV = 有效月价 × 续费乘数 × (1-抽成)；Max CPA = LTV ÷ 3；Max CPT = Max CPA × 商店页转化率",
                        inputs: [
                          { label: "单付费订户净 LTV", value: `$${ventureThesis.unit_economics.net_ltv_usd}` },
                          { label: "最高获客成本 CPA", value: `$${ventureThesis.unit_economics.max_cpa_usd}` },
                          { label: "最高点击出价 CPT", value: `$${ventureThesis.unit_economics.max_asa_cpt_usd}` },
                          { label: "当前转化率 / 续费假设", value: `${estParams.conversionRatePct}% · ${estParams.renewalMultiplier}x` },
                        ],
                        caveat:
                          "真实 ASA 竞价还取决于大词竞争烈度与 TTR 点击率，投放前需用小预算测实际 CPT。",
                        howItWorksHash: "revenue-model",
                      }}
                      className="w-full"
                    >
                      <div className="w-full rounded-lg border border-blue-500/25 bg-blue-500/5 p-3.5 space-y-1">
                        <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
                          <span>Apple Search Ads 买量盈亏天花板 (3x LTV:CAC)</span>
                          <ProvenanceBadge tier="estimated" />
                        </div>
                        <div className="font-mono text-lg font-bold tracking-tight text-blue-700 dark:text-blue-300 tabular-nums">
                          CPT ≤ ${ventureThesis.unit_economics.max_asa_cpt_usd}{" "}
                          <span className="text-xs font-normal text-muted-foreground">
                            · CPA ≤ ${ventureThesis.unit_economics.max_cpa_usd}
                          </span>
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          单付费订户净 LTV $
                          {ventureThesis.unit_economics.net_ltv_usd} · 推荐年订 $
                          {ventureThesis.paywall.annual_usd}/yr
                        </div>
                      </div>
                    </MetricAuditTooltip>
                  ) : null}
                </div>

                {/* 3 Venture Capture & Exit Valuation Scenarios (Mobile Cards + Desktop Table) */}
                {ventureThesis ? (
                  <>
                    <div className="space-y-2 md:hidden">
                      {ventureThesis.scenarios.map((s: any, idx: number) => (
                        <div
                          key={`mob-${s.key}`}
                          className={cn(
                            "rounded-xl border p-3 space-y-2",
                            idx === 1
                              ? "border-emerald-500/35 bg-emerald-500/[0.06]"
                              : "border-border bg-background/60"
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold">
                              {s.name}
                            </span>
                            {idx === 1 ? (
                              <Badge variant="emerald" className="text-[10px]">
                                主推基准
                              </Badge>
                            ) : null}
                          </div>
                          <div className="grid grid-cols-3 gap-2 font-mono text-xs tabular-nums">
                            <div>
                              <div className="font-sans text-[10px] text-muted-foreground">
                                稳态 Net MRR
                              </div>
                              <div className="font-bold text-emerald-600 dark:text-emerald-400">
                                {formatCompactUsd(s.net_mrr_usd)}/m
                              </div>
                            </div>
                            <div>
                              <div className="font-sans text-[10px] text-muted-foreground">
                                净年化 ARR
                              </div>
                              <div className="font-semibold">
                                {formatCompactUsd(s.net_arr_usd)}
                              </div>
                            </div>
                            <div>
                              <div className="font-sans text-[10px] text-muted-foreground">
                                4.2x 退出估值
                              </div>
                              <div className="font-bold text-foreground">
                                {formatCompactUsd(s.exit_valuation_usd)}
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="hidden md:block overflow-x-auto rounded-lg border border-border">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-border bg-muted/40 text-[11px] text-muted-foreground">
                          <th className="px-3 py-2">新包切入情景</th>
                          <th className="px-3 py-2 text-right">预计月下载</th>
                          <th className="px-3 py-2 text-right">月新增付费订户</th>
                          <th className="px-3 py-2 text-right">
                            稳态净月入 (Net MRR)
                          </th>
                          <th className="px-3 py-2 text-right">
                            年化净流水 (Net ARR)
                          </th>
                          <th className="px-3 py-2 text-right">
                            预估并购退出估值 (4.2x ARR)
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/60 font-mono tabular-nums">
                        {ventureThesis.scenarios.map((s: any, idx: number) => (
                          <tr
                            key={s.key}
                            className={cn(
                              idx === 1
                                ? "bg-emerald-500/6 font-medium"
                                : "bg-background"
                            )}
                          >
                            <td className="px-3 py-2 font-sans">
                              <span className="font-medium">{s.name}</span>
                              {idx === 1 ? (
                                <Badge
                                  variant="emerald"
                                  className="ml-2 px-1.5 py-0 text-[9.5px]"
                                >
                                  主推基准
                                </Badge>
                              ) : null}
                            </td>
                            <td className="px-3 py-2 text-right">
                              {formatCompactCount(s.monthly_downloads)}
                            </td>
                            <td className="px-3 py-2 text-right">
                              {formatCompactCount(s.monthly_new_paid)}
                            </td>
                            <td className="px-3 py-2 text-right text-emerald-700 dark:text-emerald-400">
                              {formatCompactUsd(s.net_mrr_usd)}/月
                            </td>
                            <td className="px-3 py-2 text-right">
                              {formatCompactUsd(s.net_arr_usd)}/年
                            </td>
                            <td className="px-3 py-2 text-right font-bold text-foreground">
                              {formatCompactUsd(s.exit_valuation_usd)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  </>
                ) : null}

                {/* Multi-Locale Arbitrage Strip */}
                {ventureThesis ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-1.5 font-medium text-muted-foreground">
                        <Globe2 className="size-3.5 text-violet-500" />
                        一线高付费语系空白度（Top-5 竞品未本地化比例）
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        推荐混合定价：周卡 ${ventureThesis.paywall.weekly_usd} ·
                        月卡 ${ventureThesis.paywall.monthly_usd} · 年卡 $
                        {ventureThesis.paywall.annual_usd} · 终身 $
                        {ventureThesis.paywall.lifetime_usd}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                      {ventureThesis.locale_arbitrage.map((loc: any) => (
                        <div
                          key={loc.code}
                          className={cn(
                            "rounded-lg border px-2.5 py-2 text-xs",
                            loc.gap_pct >= 60
                              ? "border-violet-500/30 bg-violet-500/8"
                              : "border-border bg-muted/20"
                          )}
                        >
                          <div className="flex items-center justify-between font-mono font-bold">
                            <span>{loc.code}</span>
                            <span
                              className={cn(
                                loc.gap_pct >= 60
                                  ? "text-violet-700 dark:text-violet-300"
                                  : "text-muted-foreground"
                              )}
                            >
                              {loc.gap_pct}% 空白
                            </span>
                          </div>
                          <div className="mt-0.5 truncate text-[10.5px] text-muted-foreground">
                            {loc.name} ({loc.missing_in_top5}/{loc.sample_size} 缺)
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                <Separator />

                {/* Interactive Sensitivity Sliders */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <SegmentedTabs
                    ariaLabel="苹果抽成口径切换"
                    size="sm"
                    items={FEE_MODES}
                    value={estParams.appleFeeMode}
                    onValueChange={(val) =>
                      setEstParams((prev) => ({ ...prev, appleFeeMode: val }))
                    }
                  />
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={() =>
                      setEstParams({ ...DEFAULT_ESTIMATOR_PARAMS })
                    }
                  >
                    <RotateCcw className="size-3" />
                    重置 RevenueCat 行业中位参数
                  </Button>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground">
                        下载 → 付费转化率
                      </span>
                      <strong className="font-mono tabular-nums">
                        {estParams.conversionRatePct.toFixed(1)}%
                      </strong>
                    </div>
                    <Slider
                      ariaLabel="下载到付费转化率"
                      min={0.5}
                      max={8.0}
                      step={0.1}
                      value={estParams.conversionRatePct}
                      onValueChange={(v) =>
                        setEstParams((prev) => ({
                          ...prev,
                          conversionRatePct: v,
                        }))
                      }
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground">
                        每条文字评论对应下载量
                      </span>
                      <strong className="font-mono tabular-nums">
                        {estParams.downloadsPerWrittenReview}x
                      </strong>
                    </div>
                    <Slider
                      ariaLabel="每条文字评论对应下载倍数"
                      min={100}
                      max={450}
                      step={10}
                      value={estParams.downloadsPerWrittenReview}
                      onValueChange={(v) =>
                        setEstParams((prev) => ({
                          ...prev,
                          downloadsPerWrittenReview: v,
                        }))
                      }
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground">
                        订阅在网续费乘数（LTV/月）
                      </span>
                      <strong className="font-mono tabular-nums">
                        {estParams.renewalMultiplier.toFixed(1)}x
                      </strong>
                    </div>
                    <Slider
                      ariaLabel="订阅在网续费乘数"
                      min={1.0}
                      max={15.0}
                      step={0.5}
                      value={estParams.renewalMultiplier}
                      onValueChange={(v) =>
                        setEstParams((prev) => ({
                          ...prev,
                          renewalMultiplier: v,
                        }))
                      }
                    />
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Deep-Dive Section Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <SegmentedTabs
                ariaLabel="独立赛道报告页签切换"
                items={PAGE_TABS}
                value={activeTab}
                onValueChange={setActiveTab}
              />
              <Button variant="outline" size="sm" onClick={sharePageLink}>
                <Share2 className="size-3.5" />
                复制报告分享链接
              </Button>
            </div>

            {activeTab === "arena" ? (
              <TrackArenaPanel
                keyword={detail.keyword}
                onOpenAppTrajectory={(app) => setActiveTrajectoryApp(app)}
              />
            ) : activeTab === "blueprint" ? (
              <ExecutionBlueprintPanel
                detail={detail}
                thesis={ventureThesis}
                painClusters={painClusters}
              />
            ) : activeTab === "competitors" ? (
              <div className="space-y-4">
                {liveCompetitors.map((c: any) => {
                  const est = c.live_estimate;
                  const iaps =
                    (c.iap_tiers || [])
                      .map((t: any) => `${t.title}: ${t.price}`)
                      .join(" · ") ||
                    (c.has_iap_badge
                      ? "含内购（可点右上角深抓明细）"
                      : "免费/无内购");
                  const sibs = [
                    ...(c.developer_portfolio || []),
                    ...(c.more_by_developer || []),
                  ];
                  const seenSib = new Set();
                  const uniqueSibs = sibs.filter((s: any) => {
                    const id = String(s.app_id || "");
                    if (!id || seenSib.has(id)) return false;
                    seenSib.add(id);
                    return true;
                  });

                  return (
                    <Card key={c.app_id}>
                      <CardContent className="p-5 space-y-4">
                        <div className="flex items-start gap-3.5">
                          {c.icon_url_100 ? (
                            <img
                              src={c.icon_url_100}
                              loading="lazy"
                              alt={c.name}
                              className="size-13 shrink-0 rounded-xl border border-border object-cover"
                            />
                          ) : null}
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2 min-w-0">
                                <span className="font-mono text-xs font-bold text-muted-foreground">
                                  #{c.rank}
                                </span>
                                {c.store_url ? (
                                  <a
                                    href={c.store_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-base font-semibold text-blue-600 hover:underline dark:text-blue-400"
                                  >
                                    {c.name}
                                    <ExternalLink className="size-3.5" />
                                  </a>
                                ) : (
                                  <strong className="text-base">{c.name}</strong>
                                )}
                                <span className="font-mono text-xs text-muted-foreground tabular-nums">
                                  {c.rating ?? "-"}★ ({c.rating_count || 0})
                                  {c.current_version_rating &&
                                  c.current_version_rating !== c.rating
                                    ? ` · 现版 ${c.current_version_rating}★`
                                    : ""}
                                </span>
                              </div>
                              <Button
                                variant="secondary"
                                size="xs"
                                onClick={() => setActiveTrajectoryApp(c)}
                                title="打开 30 天评分数、榜单排名与版本更新节点双轴详细趋势图"
                              >
                                <Activity className="size-3 text-emerald-500" />
                                30天双轴曲线 & 发版
                              </Button>
                            </div>

                            {c.subtitle ? (
                              <div className="text-xs font-medium text-foreground/85">
                                {c.subtitle}
                              </div>
                            ) : null}

                            <div className="text-[11.5px] text-muted-foreground">
                              作者：{c.seller_name} · Bundle:{" "}
                              <code className="font-mono">
                                {c.bundle_id || "-"}
                              </code>{" "}
                              · v{c.version || "?"} · {c.file_size_mb || "-"} ·
                              iOS {c.minimum_os_version || "?"}+ · 上线{" "}
                              {c.age_days ?? "-"}d · 更新{" "}
                              {c.days_since_update ?? "-"}d前
                              {c.seller_url ? (
                                <>
                                  {" · "}
                                  <a
                                    href={c.seller_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-blue-600 hover:underline dark:text-blue-400"
                                  >
                                    开发者官网 ↗
                                  </a>
                                </>
                              ) : null}
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                              <ProvenanceBadge tier="official" />
                              <span>💰 官方内购价目：{iaps}</span>
                            </div>

                            {c.growth_attribution ? (
                              <CompetitorGrowthStrip attribution={c.growth_attribution} />
                            ) : null}

                            {est ? (
                              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">
                                <ProvenanceBadge tier="estimated" />
                                <MetricAuditTooltip audit={buildCompetitorMrrAudit(c, est)}>
                                  <span className="inline-flex flex-wrap items-center gap-x-2">
                                    <span>
                                      📥 模型估算月下载：
                                      <strong className="font-mono tabular-nums">
                                        {formatCompactCount(
                                          est.monthly_downloads_low
                                        )}
                                        –
                                        {formatCompactCount(
                                          est.monthly_downloads_high
                                        )}
                                      </strong>
                                    </span>
                                    <span className="text-muted-foreground">·</span>
                                    <span>
                                      💵 估算总月收入：
                                      <strong className="font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">
                                        {est.total_monthly_revenue_mid > 0
                                          ? `${formatCompactUsd(est.total_monthly_revenue_low)}–${formatCompactUsd(est.total_monthly_revenue_high)}/月`
                                          : "免费/未抓内购"}
                                      </strong>
                                      {est.total_monthly_revenue_mid > 0 ? (
                                        <span className="ml-1 text-[11px] text-muted-foreground">
                                          (订 {formatCompactUsd(est.subscription_mrr_mid || 0)} + 买断 {formatCompactUsd(est.onetime_monthly_revenue_mid || 0)})
                                        </span>
                                      ) : null}
                                    </span>
                                    {est.effective_monthly_price_usd > 0 ? (
                                      <>
                                        <span className="text-muted-foreground">
                                          ·
                                        </span>
                                        <span className="text-muted-foreground">
                                          折合月均价 ${est.effective_monthly_price_usd}
                                        </span>
                                      </>
                                    ) : null}
                                  </span>
                                </MetricAuditTooltip>
                                <div className="ml-auto flex flex-wrap items-center gap-1.5">
                                  <a
                                    href={`https://itunes.apple.com/lookup?id=${c.app_id}&country=us`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20"
                                  >
                                    <span>核对 Apple Lookup</span>
                                    <ExternalLink className="size-2.5" />
                                  </a>
                                  <a
                                    href={buildMetaAdLibraryUrl(c.name || c.seller_name || String(c.app_id), "US")}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 rounded border border-blue-500/30 bg-blue-500/10 px-1.5 py-0.5 text-[10px] font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-500/20"
                                  >
                                    <span>查 Meta 广告库</span>
                                    <ExternalLink className="size-2.5" />
                                  </a>
                                  <MetricAuditTooltip audit={buildCompetitorMrrAudit(c, est)}>
                                    <Badge variant="secondary">
                                      {CONFIDENCE_TEXT[est.confidence] ||
                                        est.confidence}
                                    </Badge>
                                  </MetricAuditTooltip>
                                </div>
                              </div>
                            ) : null}
                          </div>
                        </div>

                        {c.rating_histogram ? (
                          <RatingHistogram histogram={c.rating_histogram} />
                        ) : null}

                        {/* iPhone Screenshot Gallery */}
                        {(c.screenshot_urls || []).length > 0 ? (
                          <div className="space-y-1.5">
                            <div className="text-xs font-medium text-muted-foreground">
                              iPhone 真机截图画廊（{c.screenshot_urls.length}{" "}
                              张 · 点击高清预览）
                            </div>
                            <div className="flex gap-2.5 overflow-x-auto pb-1">
                              {c.screenshot_urls.map((u: string, i: number) => (
                                <button
                                  key={i}
                                  type="button"
                                  onClick={() =>
                                    setLightbox({
                                      open: true,
                                      appName: c.name,
                                      device: "iPhone",
                                      urls: c.screenshot_urls,
                                      index: i,
                                    })
                                  }
                                  className="shrink-0 overflow-hidden rounded-lg border border-border transition-transform hover:scale-[1.02] cursor-pointer"
                                >
                                  <img
                                    src={u}
                                    loading="lazy"
                                    alt={`${c.name} iPhone screenshot ${i + 1}`}
                                    className="h-52 w-auto object-cover"
                                  />
                                </button>
                              ))}
                            </div>
                          </div>
                        ) : null}

                        {/* iPad Screenshot Gallery */}
                        {(c.ipad_screenshot_urls || []).length > 0 ? (
                          <div className="space-y-1.5">
                            <div className="text-xs font-medium text-muted-foreground">
                              iPad 适配截图（{c.ipad_screenshot_urls.length} 张）
                            </div>
                            <div className="flex gap-2.5 overflow-x-auto pb-1">
                              {c.ipad_screenshot_urls
                                .slice(0, 5)
                                .map((u: string, i: number) => (
                                  <button
                                    key={i}
                                    type="button"
                                    onClick={() =>
                                      setLightbox({
                                        open: true,
                                        appName: c.name,
                                        device: "iPad",
                                        urls: c.ipad_screenshot_urls,
                                        index: i,
                                      })
                                    }
                                    className="shrink-0 overflow-hidden rounded-lg border border-border transition-transform hover:scale-[1.02] cursor-pointer"
                                  >
                                    <img
                                      src={u}
                                      loading="lazy"
                                      alt={`${c.name} iPad screenshot ${i + 1}`}
                                      className="h-36 w-auto object-cover"
                                    />
                                  </button>
                                ))}
                            </div>
                          </div>
                        ) : null}

                        {c.description ? (
                          <div className="max-h-40 overflow-y-auto rounded-lg border border-border/70 bg-muted/30 p-3 text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">
                            {c.description}
                          </div>
                        ) : null}

                        {uniqueSibs.length > 0 ? (
                          <div className="space-y-1.5">
                            <div className="text-xs font-medium text-muted-foreground">
                              同厂旗下产品矩阵（{uniqueSibs.length} 款 · 点击查看 30 天双轴曲线）：
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {uniqueSibs.slice(0, 10).map((s: any) => (
                                <span
                                  key={s.app_id}
                                  className="inline-flex items-center rounded-md border border-border bg-background text-[11px] transition-colors hover:bg-accent"
                                >
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setActiveTrajectoryApp({
                                        ...s,
                                        seller_name:
                                          s.seller_name || c.seller_name,
                                      })
                                    }
                                    title="查看该同厂应用 30 天评分数、榜单排名与发版节点趋势"
                                    className="inline-flex items-center gap-1 px-2 py-0.5 font-medium cursor-pointer"
                                  >
                                    <Activity className="size-2.5 text-emerald-500" />
                                    <span>
                                      {s.name} {s.rating ? `(${s.rating}★)` : ""}
                                    </span>
                                  </button>
                                  {s.store_url ? (
                                    <a
                                      href={s.store_url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      title="打开 App Store 商店页"
                                      className="border-l border-border/70 px-1.5 py-0.5 text-muted-foreground hover:text-foreground"
                                    >
                                      ↗
                                    </a>
                                  ) : null}
                                </span>
                              ))}
                            </div>
                          </div>
                        ) : null}

                        <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-3">
                          <Button
                            variant="secondary"
                            size="xs"
                            onClick={() => setActiveTrajectoryApp(c)}
                          >
                            <Activity className="size-3 text-emerald-500" />
                            30天双轴趋势 & 发版节点
                          </Button>
                          {c.has_raw_lookup ? (
                            <Button
                              variant="outline"
                              size="xs"
                              onClick={() =>
                                openRawJsonViewer(c.name, c.app_id, "lookup")
                              }
                            >
                              <Code2 className="size-3" />
                              R2 · lookup.json (44字段)
                            </Button>
                          ) : null}
                          {c.has_raw_chart ? (
                            <Button
                              variant="outline"
                              size="xs"
                              onClick={() =>
                                openRawJsonViewer(c.name, c.app_id, "chart")
                              }
                            >
                              <Code2 className="size-3" />
                              R2 · chart.json
                            </Button>
                          ) : null}
                          {c.has_raw_web ? (
                            <Button
                              size="xs"
                              onClick={() =>
                                openRawJsonViewer(c.name, c.app_id, "web")
                              }
                            >
                              <Code2 className="size-3" />
                              R2 · web.json (2MB SSR)
                            </Button>
                          ) : null}
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            ) : activeTab === "pain_clusters" ? (
              <div className="space-y-4">
                {painClusters.length > 0 ? (
                  <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
                    {painClusters.map((cl: any) => (
                      <Card key={cl.id}>
                        <CardContent className="p-4 space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <Badge variant={cl.badgeVariant}>{cl.label}</Badge>
                            <span className="font-mono text-xs font-bold tabular-nums">
                              {cl.count} 条差评 ({cl.share_pct}%)
                            </span>
                          </div>
                          <Progress value={cl.share_pct} max={100} />
                          <p className="text-xs leading-relaxed text-foreground/90">
                            <strong>差异化破局处方（The Wedge）：</strong>
                            {cl.wedge}
                          </p>
                        </CardContent>
                      </Card>
                    ))}
                  </div>
                ) : null}

                <Card>
                  <CardHeader>
                    <CardTitle>
                      全部 1–2 星真实用户愤怒原声（
                      {(detail.all_pain_quotes || []).length} 条）
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2.5">
                    {(detail.all_pain_quotes || []).length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        暂无差评样本，可点击顶部「边缘深抓 L5」立即补齐。
                      </p>
                    ) : (
                      detail.all_pain_quotes.map((pq: any, idx: number) => (
                        <div
                          key={idx}
                          className="rounded-lg border border-rose-500/20 bg-rose-500/5 p-3.5 text-xs space-y-1"
                        >
                          <div className="font-medium text-rose-600 dark:text-rose-400">
                            {pq.app_name} · {pq.rating}★ · v{pq.version || "?"}{" "}
                            · {pq.days_ago ?? "?"}天前
                          </div>
                          {pq.title ? (
                            <div className="font-semibold text-foreground">
                              {pq.title}
                            </div>
                          ) : null}
                          <div className="leading-relaxed text-muted-foreground">
                            {pq.body}
                          </div>
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>
              </div>
            ) : activeTab === "brief" ? (
              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
                  <CardTitle>Cursor / Claude Code 全栈立项规格书</CardTitle>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const blob = new Blob(
                          [detail.cursor_context_markdown || ""],
                          { type: "text/markdown;charset=utf-8" }
                        );
                        const u = URL.createObjectURL(blob);
                        const a = document.createElement("a");
                        a.href = u;
                        a.download = `cursor-spec-${detail.keyword.replace(/\s+/g, "-")}.md`;
                        a.click();
                        URL.revokeObjectURL(u);
                      }}
                    >
                      <Download className="size-3.5" />
                      下载 .md
                    </Button>
                    <Button
                      size="sm"
                      onClick={async () => {
                        await copyToClipboard(
                          detail.cursor_context_markdown || ""
                        );
                        toast.success(`已复制「${detail.keyword}」Cursor 立项包`);
                      }}
                    >
                      <Copy className="size-3.5" />
                      复制全部 Markdown
                    </Button>
                  </div>
                </CardHeader>
                <CardContent>
                  <pre className="overflow-x-auto rounded-lg border border-border bg-muted/40 p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap">
                    {detail.cursor_context_markdown}
                  </pre>
                </CardContent>
              </Card>
            ) : (
              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
                  <div>
                    <CardTitle>
                      Investment & Venture Memo（投委会 / Acquire.com 尽调报告）
                    </CardTitle>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      可直接用于内部立项过会、寻找联合创始人或向投资人/买方展示标准化选品方法论
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const blob = new Blob([icMemoMarkdown], {
                          type: "text/markdown;charset=utf-8",
                        });
                        const u = URL.createObjectURL(blob);
                        const a = document.createElement("a");
                        a.href = u;
                        a.download = `ic-memo-${detail.keyword.replace(/\s+/g, "-")}.md`;
                        a.click();
                        URL.revokeObjectURL(u);
                      }}
                    >
                      <Download className="size-3.5" />
                      下载 IC Memo (.md)
                    </Button>
                    <Button
                      size="sm"
                      onClick={async () => {
                        await copyToClipboard(icMemoMarkdown);
                        toast.success(`已复制「${detail.keyword}」IC 投资备忘录`);
                      }}
                    >
                      <Copy className="size-3.5" />
                      复制 IC Memo
                    </Button>
                  </div>
                </CardHeader>
                <CardContent>
                  <pre className="overflow-x-auto rounded-lg border border-border bg-muted/40 p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap">
                    {icMemoMarkdown}
                  </pre>
                </CardContent>
              </Card>
            )}
          </>
        )}
      </main>

      {/* R2 Raw JSON Lossless Inspector Dialog */}
      <Dialog
        open={rawModalOpen}
        onOpenChange={setRawModalOpen}
        title={
          rawMeta
            ? `R2 无损原件 · ${rawMeta.appName} (${rawMeta.kind}.json)`
            : "R2 原始 JSON"
        }
        description={rawMeta ? `R2 Object Key: ${rawMeta.r2Key}` : undefined}
        footer={
          <>
            {rawMeta ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  window.open(rawMeta.url, "_blank", "noopener,noreferrer")
                }
              >
                <ExternalLink className="size-3.5" />
                新标签页打开
              </Button>
            ) : null}
            <Button
              variant="outline"
              size="sm"
              disabled={!rawText}
              onClick={() => {
                if (!rawText || !rawMeta) return;
                const blob = new Blob([rawText], {
                  type: "application/json;charset=utf-8",
                });
                const u = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = u;
                a.download = `${rawMeta.appId}-${rawMeta.kind}.json`;
                a.click();
                URL.revokeObjectURL(u);
              }}
            >
              <Download className="size-3.5" />
              下载 .json
            </Button>
            <Button
              size="sm"
              disabled={!rawText}
              onClick={async () => {
                await copyToClipboard(rawText);
                toast.success("已复制完整 R2 原始 JSON");
              }}
            >
              <Copy className="size-3.5" />
              复制 JSON
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="过滤 JSON 字段名或内容"
              placeholder="按字段名过滤，如 sellerUrl、isVpp、ratingCountList…"
              value={rawFilter}
              onChange={(e) => setRawFilter(e.target.value)}
              className="pl-8"
            />
          </div>
          {rawLoading ? (
            <div className="flex items-center justify-center py-12 text-muted-foreground">
              <Loader2 className="size-5 animate-spin" />
            </div>
          ) : rawError ? (
            <div className="rounded-lg border border-rose-500/25 bg-rose-500/5 p-3 text-xs text-rose-600 dark:text-rose-400">
              {rawError}（请确认已通过 npm run cf:sync:local 或 cf:sync:remote 将 R2 原始对象上传）
            </div>
          ) : (
            <pre className="max-h-[52vh] overflow-auto rounded-lg border border-border bg-muted/40 p-3.5 font-mono text-xs leading-relaxed">
              {filteredRawText}
            </pre>
          )}
        </div>
      </Dialog>

      {/* High-Res Screenshot Lightbox Dialog */}
      <Dialog
        open={lightbox.open}
        onOpenChange={(open) => setLightbox((prev) => ({ ...prev, open }))}
        title={`${lightbox.appName} · ${lightbox.device} 截图 (${lightbox.index + 1}/${lightbox.urls.length || 1})`}
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={lightbox.index <= 0}
              onClick={() =>
                setLightbox((prev) => ({
                  ...prev,
                  index: Math.max(0, prev.index - 1),
                }))
              }
            >
              <ChevronLeft className="size-3.5" />
              上一张
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={lightbox.index >= lightbox.urls.length - 1}
              onClick={() =>
                setLightbox((prev) => ({
                  ...prev,
                  index: Math.min(prev.urls.length - 1, prev.index + 1),
                }))
              }
            >
              下一张
              <ChevronRight className="size-3.5" />
            </Button>
            {lightbox.urls[lightbox.index] ? (
              <Button
                size="sm"
                onClick={() =>
                  window.open(
                    lightbox.urls[lightbox.index],
                    "_blank",
                    "noopener,noreferrer"
                  )
                }
              >
                <ExternalLink className="size-3.5" />
                原图打开
              </Button>
            ) : null}
          </>
        }
      >
        <div className="flex items-center justify-center py-2">
          {lightbox.urls[lightbox.index] ? (
            <img
              src={lightbox.urls[lightbox.index]}
              alt={`${lightbox.appName} full screenshot`}
              className="max-h-[64vh] max-w-full rounded-xl border border-border object-contain"
            />
          ) : null}
        </div>
      </Dialog>

      {/* Competitor 30-Day Dual-Axis Trajectory & Version Release Modal */}
      <AppTrajectoryDialog
        open={Boolean(activeTrajectoryApp)}
        onOpenChange={(isOpen) => {
          if (!isOpen) setActiveTrajectoryApp(null);
        }}
        initialApp={activeTrajectoryApp}
        authHeaders={authHeaders}
        onOpenKeywordDossier={(kw) =>
          navigate({ to: "/opportunity/$keyword", params: { keyword: kw } })
        }
        onOpenStandaloneReport={(kw) =>
          navigate({ to: "/opportunity/$keyword", params: { keyword: kw } })
        }
        onSelectSiblingApp={(sib) => setActiveTrajectoryApp(sib)}
        onRequireAdminToken={() => setTokenDialogOpen(true)}
        onAppRefreshed={() => {
          reloadDetail();
        }}
      />

      <AdminTokenDialog
        open={tokenDialogOpen}
        onOpenChange={setTokenDialogOpen}
      />
    </div>
  );
}
