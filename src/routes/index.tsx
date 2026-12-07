import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  BookOpen,
  Briefcase,
  Building2,
  Camera,
  Command,
  Copy,
  Cpu,
  Crosshair,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Globe2,
  KeyRound,
  Layers,
  Loader2,
  PanelLeft,
  Radio,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  Share2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Star,
  X,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { AdminTokenDialog } from "@/components/admin-token-dialog";
import { AppDirectoryView } from "@/components/app-directory-view";
import { AppTrajectoryDialog } from "@/components/app-trajectory-dialog";
import { AsaSyncDialog } from "@/components/asa-sync-dialog";
import {
  CommandPalette,
  type TerminalViewMode,
} from "@/components/command-palette";
import {
  DataProvenanceDisclosureBar,
  ProvenanceBadge,
} from "@/components/data-provenance-badge";
import {
  MetricAuditTooltip,
  buildAcquisitionAudit,
  buildAsaAudit,
  buildMrrAudit,
  buildReplicabilityAudit,
  buildSignalAudit,
  buildWinScoreAudit,
} from "@/components/metric-audit-tooltip";
import { ExecutionBlueprintPanel } from "@/components/execution-blueprint-panel";
import {
  CompetitorGrowthStrip,
  ReplicabilityBadge,
  TrackReplicabilityBanner,
} from "@/components/growth-attribution-card";
import {
  PkCompareDialog,
  PkCompareFloatingDock,
} from "@/components/pk-compare-drawer";
import { TrackArenaPanel } from "@/components/track-arena-panel";
import { VenturePortfolioView } from "@/components/venture-portfolio-view";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { ActionMenu } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { RatingHistogram } from "@/components/ui/rating-histogram";
import { Select } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Sheet } from "@/components/ui/sheet";
import { Slider } from "@/components/ui/slider";
import { TrendSparkline } from "@/components/ui/sparkline";
import { SegmentedTabs } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import {
  formatCompactCount,
  formatCompactUsd,
} from "@/lib/revenue-estimator.js";
import {
  buildInvestorMemoMarkdown,
  buildOpportunitiesCsv,
  buildVentureThesis,
  clusterPainReviews,
} from "@/lib/venture-intelligence.js";

const loadInitialRadar = createServerFn({ method: "GET" }).handler(async () => {
  let rawEnv: unknown = null;
  try {
    const cf = await import("cloudflare:workers");
    rawEnv = cf.env;
    const { getStatsData, getOpportunitiesData, resolveRadarEnv } =
      await import("../lib/radar-service.js");
    const resolved = resolveRadarEnv(rawEnv);
    const country = String(
      (resolved as any)?.DEFAULT_COUNTRY || "US"
    ).toUpperCase();
    const [stats, opps] = await Promise.all([
      getStatsData(resolved, country),
      getOpportunitiesData(resolved, {
        country,
        stage: "SCANNED",
        sort: "score_desc",
      }),
    ]);
    return { stats, items: opps.items || [], initError: "" };
  } catch (err) {
    try {
      const { classifyRadarError } = await import("../lib/radar-service.js");
      const diag = classifyRadarError(err, rawEnv);
      return { stats: null, items: [], initError: diag.error || "" };
    } catch {
      return { stats: null, items: [], initError: "" };
    }
  }
});

export const Route = createFileRoute("/")({
  loader: () => loadInitialRadar(),
  component: RadarHomePage,
});

const VALID_VIEW_MODES: TerminalViewMode[] = [
  "table",
  "cards",
  "apps",
  "movers",
  "acquisitions",
  "empires",
  "portfolio",
];

const VIEW_MODE_ITEMS = [
  { value: "table", label: "📊 投研矩阵表" },
  { value: "cards", label: "🗂 全景卡片" },
  { value: "apps", label: "📱 真机应用库" },
  { value: "movers", label: "⚡ 异动飙升榜" },
  { value: "acquisitions", label: "🎯 并购/截胡雷达" },
  { value: "empires", label: "🐋 开发者帝国榜" },
  { value: "portfolio", label: "💼 立项组合沙盘" },
];

const ACQ_STRATEGY_ITEMS = [
  { value: "all", label: "全部高潜猎物" },
  { value: "buyout", label: "🏦 抄底收购 (Buyout)" },
  { value: "snipe", label: "🎯 品牌词截胡 (ASA Snipe)" },
  { value: "abandoned", label: "🕰 断更 ≥150天" },
  { value: "rating_bleed", label: "🩸 评分塌方 (<4.25★)" },
];

const MOVER_WINDOW_ITEMS = [
  { value: "7", label: "近 7 天" },
  { value: "14", label: "近 14 天" },
  { value: "30", label: "近 30 天" },
];

const MOVER_ALERT_ITEMS = [
  { value: "ALL", label: "全部异动预警" },
  { value: "rating_surge", label: "📈 评分数激增" },
  { value: "chart_jump", label: "🏆 榜单名次跃升" },
  { value: "new_rocket", label: "🚀 120天新包起量" },
  { value: "aso_jump", label: "🔍 搜词排名跃迁" },
];

const ANOMALY_TYPE_TABS = [
  { value: "ALL", label: "全部预警" },
  { value: "PRICE_CHANGE", label: "💰 竞品改价" },
  { value: "DARK_HORSE_BREAKOUT", label: "🚀 黑马破圈" },
  { value: "REVIEW_CRASH_SPIKE", label: "🩸 差评雪崩" },
];

const ANOMALY_TYPE_META: Record<
  string,
  { label: string; variant: "amber" | "emerald" | "rose" | "blue" }
> = {
  PRICE_CHANGE: { label: "💰 付费墙改价", variant: "amber" },
  DARK_HORSE_BREAKOUT: { label: "🚀 黑马破圈", variant: "emerald" },
  REVIEW_CRASH_SPIKE: { label: "🩸 差评激增", variant: "rose" },
};

const MOVER_ALERT_META: Record<
  string,
  {
    text: string;
    variant: "emerald" | "violet" | "blue" | "amber" | "secondary";
  }
> = {
  rating_surge: { text: "📈 评论激增", variant: "emerald" },
  chart_jump: { text: "🏆 榜单跃升", variant: "violet" },
  new_rocket: { text: "🚀 新包起量", variant: "blue" },
  aso_jump: { text: "🔍 搜词跃迁", variant: "amber" },
};

const SIGNAL_ITEMS = [
  { value: "ALL", label: "全部信号" },
  { value: "rising_velocity", label: "🚀 新秀黑马" },
  { value: "pain_gap", label: "🔥 痛点缝隙" },
  { value: "niche_keyword_gap", label: "🎯 长尾红利" },
  { value: "localization_arbitrage", label: "🌍 跨区套利" },
];

const SIGNAL_META: Record<
  string,
  { text: string; variant: "emerald" | "rose" | "blue" | "violet" | "secondary" }
> = {
  rising_velocity: { text: "🚀 新秀黑马", variant: "emerald" },
  pain_gap: { text: "🔥 痛点缝隙", variant: "rose" },
  niche_keyword_gap: { text: "🎯 长尾红利", variant: "blue" },
  localization_arbitrage: { text: "🌍 跨区套利", variant: "violet" },
};

const CROWDING_ITEMS = [
  { value: "all", label: "全部拥挤度" },
  { value: "safe_only", label: "🟢 安全区（90天克隆 < 3）" },
  { value: "warning", label: "🟡 温和区（3–4 款）" },
  { value: "crowded", label: "🔴 踩踏红海（≥ 5 款）" },
];

const REPLICABILITY_ITEMS = [
  { value: "ALL", label: "全部研究优先级（含高风险样本）" },
  { value: "SA", label: "🟢 S+A 优先调研赛道" },
  { value: "S", label: "🟢 S级 · P0 优先调研" },
  { value: "B", label: "🟡 B级 · P2 需验证" },
  { value: "D", label: "🔴 D级 · 暂缓/高风险" },
];

const STAGE_ITEMS = [
  { value: "SCANNED", label: "已出分高价值赛道 (DONE)" },
  { value: "SKIPPED", label: "低信号过滤词 (SKIPPED)" },
  { value: "PENDING", label: "待扫描队列" },
  { value: "ALL", label: "全部词库记录" },
];

const SORT_ITEMS = [
  { value: "score_desc", label: "按 🧠 AI 胜率总分（高 → 低）" },
  { value: "score_asc", label: "按 🧠 AI 胜率总分（低 → 高）" },
  { value: "replicability_desc", label: "按 🧠 AI 可跟进评分（高 → 低）" },
  { value: "replicability_asc", label: "按 🧠 AI 可跟进评分（低 → 高）" },
  { value: "asa_desc", label: "按 🍏 Apple 官方搜索热度 SP（高 → 低）" },
  { value: "asa_asc", label: "按 🍏 Apple 官方搜索热度 SP（低 → 高）" },
  { value: "total_revenue_desc", label: "按 📐 估算总月收入（高 → 低）" },
  { value: "subscription_mrr_desc", label: "按 📐 纯订阅 MRR（高 → 低）" },
  { value: "total_revenue_asc", label: "按 📐 估算总月收入（低 → 高）" },
  { value: "downloads_desc", label: "按 📐 估算月下载（高 → 低）" },
  { value: "rising_desc", label: "按 🍏 新秀黑马数与增速" },
  { value: "pain_desc", label: "按 🍏 痛点老品数（多 → 少）" },
  { value: "demand_desc", label: "按 🍏 近30天评论增速" },
  { value: "median_ratings_asc", label: "按 🍏 实测评分数门槛（低 → 高）" },
  { value: "median_ratings_desc", label: "按 🍏 实测评分数体量（高 → 低）" },
  { value: "clones_asc", label: "按 🍏 90天新包拥挤度（低 → 高）" },
  { value: "clones_desc", label: "按 🍏 90天新包拥挤度（高 → 低）" },
];

const MIN_MRR_ITEMS = [
  { value: "0", label: "不限月收入 ($0+)" },
  { value: "5000", label: "≥ $5k / 月" },
  { value: "10000", label: "≥ $10k / 月" },
  { value: "25000", label: "≥ $25k / 月" },
  { value: "50000", label: "≥ $50k / 月" },
  { value: "100000", label: "≥ $100k / 月" },
  { value: "250000", label: "≥ $250k / 月" },
];

const THEME_ITEMS = [
  { value: "auto", label: "自动" },
  { value: "light", label: "浅色" },
  { value: "dark", label: "深色" },
];

const SHEET_TABS = [
  { value: "competitors", label: "真机竞品档案" },
  { value: "arena", label: "⚔️ 30天同屏攻防" },
  { value: "pain_clusters", label: "AI 差评聚类" },
  { value: "blueprint", label: "🚀 交付工程蓝图" },
  { value: "brief", label: "Cursor / IC 报告" },
];

function extractDirectAppIdClient(raw: string): string | null {
  const s = String(raw || "").trim();
  if (!s) return null;
  const mUrl = s.match(/(?:apps\.apple\.com|itunes\.apple\.com)\/[^\s]*?\/id(\d{5,14})/i);
  if (mUrl) return mUrl[1];
  const mDirect = s.match(/^(?:id)?(\d{6,14})$/i);
  if (mDirect) return mDirect[1];
  return null;
}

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

function scoreColorClass(score: number, isPending: boolean) {
  if (isPending) return "bg-muted text-muted-foreground border-border";
  if (score >= 70)
    return "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30";
  if (score >= 55)
    return "bg-blue-500/12 text-blue-700 dark:text-blue-300 border-blue-500/30";
  return "bg-secondary text-foreground border-border";
}

function formatChartFeedShort(rawType?: string | null) {
  if (!rawType) return "榜单";
  const parts = String(rawType).split(":");
  const genre = parts[0] || "";
  const feed = parts[1] || parts[0] || "";
  const feedCn = feed.includes("grossing")
    ? "畅销榜"
    : feed.includes("paid")
      ? "付费榜"
      : "免费榜";
  return genre && genre !== feed ? `${genre}·${feedCn}` : feedCn;
}

function RadarHomePage() {
  const navigate = useNavigate();
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const urlHydratedRef = useRef<boolean>(false);

  const initialData = Route.useLoaderData() as {
    stats: any;
    items: any[];
    initError?: string;
  };

  const [stats, setStats] = useState<any>(initialData?.stats ?? null);
  const [items, setItems] = useState<any[]>(initialData?.items ?? []);
  const [masterTrackCache, setMasterTrackCache] = useState<
    Record<string, any>
  >(() => {
    const map: Record<string, any> = {};
    for (const it of initialData?.items || []) {
      if (it?.keyword) map[it.keyword] = it;
    }
    return map;
  });
  const [loadingList, setLoadingList] = useState(
    !initialData?.stats && !initialData?.initError
  );
  const [statsError, setStatsError] = useState<string>(
    initialData?.initError || ""
  );
  const [scanning, setScanning] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [tokenModalOpen, setTokenModalOpen] = useState(false);
  const [hasAdminToken, setHasAdminToken] = useState(false);

  const [viewMode, setViewMode] = useState<TerminalViewMode>("table");
  const [activePreset, setActivePreset] = useState<string>("all");

  // Multi-App Studio Empires state
  const [empires, setEmpires] = useState<any[]>([]);
  const [loadingEmpires, setLoadingEmpires] = useState(false);

  // 7–30d Movers & Shakers (`app_snapshots`) + P2 3-Engine Anomaly Stream (`radar_anomalies`) state
  const [moverDays, setMoverDays] = useState<string>("30");
  const [moverAlert, setMoverAlert] = useState<string>("ALL");
  const [moversData, setMoversData] = useState<{
    telemetry: any;
    items: any[];
  }>({ telemetry: null, items: [] });
  const [loadingMovers, setLoadingMovers] = useState(false);
  const [anomalyFilter, setAnomalyFilter] = useState<string>("ALL");
  const [anomaliesData, setAnomaliesData] = useState<{
    summary: any;
    items: any[];
  }>({ summary: null, items: [] });
  const [capturingSnapshots, setCapturingSnapshots] = useState(false);
  const [activeMoverApp, setActiveMoverApp] = useState<any | null>(null);

  // Distressed Cash-Cow M&A & ASA Conquest Radar state
  const [acqStrategy, setAcqStrategy] = useState<string>("all");
  const [acquisitionsData, setAcquisitionsData] = useState<{
    summary: any;
    items: any[];
  }>({ summary: null, items: [] });
  const [loadingAcquisitions, setLoadingAcquisitions] = useState(false);

  // 7th Core View: Global App Explorer (`📱 真机应用库`) + Dual-Channel Top Omnibox App Matches
  const [appMonetization, setAppMonetization] = useState<string>("ALL");
  const [appSignal, setAppSignal] = useState<string>("ALL");
  const [appSort, setAppSort] = useState<string>("revenue_desc");
  const [appsDirData, setAppsDirData] = useState<{
    items: any[];
    d1_matched_count: number;
    live_apple_count: number;
  }>({ items: [], d1_matched_count: 0, live_apple_count: 0 });
  const [loadingAppsDir, setLoadingAppsDir] = useState<boolean>(false);
  const [loadingLiveAppleDir, setLoadingLiveAppleDir] =
    useState<boolean>(false);

  // Dual-Channel Top Omnibox inline matched apps strip (when searching on table/cards view)
  const [omniboxApps, setOmniboxApps] = useState<{
    items: any[];
    d1_matched_count: number;
    live_apple_count: number;
    loading: boolean;
    loadingLive: boolean;
  }>({
    items: [],
    d1_matched_count: 0,
    live_apple_count: 0,
    loading: false,
    loadingLive: false,
  });

  // Persisted Venture Shortlist, Starred Watchlist Apps, and Side-by-Side PK Compare Baskets
  const [shortlistKeywords, setShortlistKeywords] = useState<string[]>([]);
  const [starredAppIds, setStarredAppIds] = useState<string[]>([]);
  const [comparedTrackKeywords, setComparedTrackKeywords] = useState<string[]>(
    []
  );
  const [comparedApps, setComparedApps] = useState<any[]>([]);
  const [pkModalOpen, setPkModalOpen] = useState<boolean>(false);
  const [pkMode, setPkMode] = useState<"tracks" | "apps">("tracks");

  useEffect(() => {
    try {
      const rawShort = window.localStorage.getItem("shipfast_shortlist_v1");
      if (rawShort) {
        const parsed = JSON.parse(rawShort);
        if (Array.isArray(parsed)) setShortlistKeywords(parsed);
      }
      const rawStars = window.localStorage.getItem("shipfast_starred_apps_v1");
      if (rawStars) {
        const parsed = JSON.parse(rawStars);
        if (Array.isArray(parsed)) setStarredAppIds(parsed.map(String));
      }
      const rawPkTracks = window.localStorage.getItem("shipfast_pk_tracks_v1");
      if (rawPkTracks) {
        const parsed = JSON.parse(rawPkTracks);
        if (Array.isArray(parsed))
          setComparedTrackKeywords(parsed.slice(0, 4));
      }
      const rawPkApps = window.localStorage.getItem("shipfast_pk_apps_v1");
      if (rawPkApps) {
        const parsed = JSON.parse(rawPkApps);
        if (Array.isArray(parsed)) setComparedApps(parsed.slice(0, 4));
      }
      setHasAdminToken(
        Boolean((window.localStorage.getItem("radar_admin_token") || "").trim())
      );
    } catch {
      // ignore storage errors
    }
  }, []);

  const updateShortlist = useCallback((next: string[]) => {
    setShortlistKeywords(next);
    try {
      window.localStorage.setItem(
        "shipfast_shortlist_v1",
        JSON.stringify(next)
      );
    } catch {
      // ignore
    }
  }, []);

  const toggleStarApp = useCallback((app: any) => {
    const aid = String(app?.app_id || "");
    if (!aid) return;
    setStarredAppIds((prev) => {
      const exists = prev.includes(aid);
      const next = exists ? prev.filter((x) => x !== aid) : [...prev, aid];
      try {
        window.localStorage.setItem(
          "shipfast_starred_apps_v1",
          JSON.stringify(next)
        );
      } catch {
        // ignore
      }
      toast.success(
        exists
          ? `已取消盯盘「${app.name || aid}」`
          : `已收藏盯盘「${app.name || aid}」`
      );
      return next;
    });
  }, []);

  const toggleCompareTrack = useCallback((trackItem: any) => {
    const kw = String(trackItem?.keyword || "");
    if (!kw) return;
    setMasterTrackCache((prev) => ({ ...prev, [kw]: trackItem }));
    setComparedTrackKeywords((prev) => {
      const exists = prev.includes(kw);
      if (exists) {
        const next = prev.filter((k) => k !== kw);
        try {
          window.localStorage.setItem(
            "shipfast_pk_tracks_v1",
            JSON.stringify(next)
          );
        } catch {
          // ignore
        }
        return next;
      }
      if (prev.length >= 4) {
        toast.info("同屏 PK 最多并排对比 4 条赛道，请先移除一条");
        return prev;
      }
      const next = [...prev, kw];
      try {
        window.localStorage.setItem(
          "shipfast_pk_tracks_v1",
          JSON.stringify(next)
        );
      } catch {
        // ignore
      }
      toast.success(`已加入赛道 PK 对比篮 (${next.length}/4)`);
      return next;
    });
  }, []);

  const toggleCompareApp = useCallback((appItem: any) => {
    const aid = String(appItem?.app_id || "");
    if (!aid) return;
    setComparedApps((prev) => {
      const exists = prev.some((x) => String(x.app_id) === aid);
      if (exists) {
        const next = prev.filter((x) => String(x.app_id) !== aid);
        try {
          window.localStorage.setItem(
            "shipfast_pk_apps_v1",
            JSON.stringify(next)
          );
        } catch {
          // ignore
        }
        return next;
      }
      if (prev.length >= 4) {
        toast.info("同屏 PK 最多并排对比 4 款真机应用，请先移除一款");
        return prev;
      }
      const next = [...prev, appItem];
      try {
        window.localStorage.setItem(
          "shipfast_pk_apps_v1",
          JSON.stringify(next)
        );
      } catch {
        // ignore
      }
      toast.success(`已加入真机应用 PK 对比篮 (${next.length}/4)`);
      return next;
    });
  }, []);

  const [category, setCategory] = useState("ALL");
  const [signalType, setSignalType] = useState("ALL");
  const [minScore, setMinScore] = useState(0);
  const [minMrr, setMinMrr] = useState("0");
  const [crowding, setCrowding] = useState("all");
  const [replicabilityFilter, setReplicabilityFilter] = useState("ALL");
  const [stage, setStage] = useState("SCANNED");
  const [sort, setSort] = useState("score_desc");
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");

  const [theme, setTheme] = useState("auto");

  const [asaModalOpen, setAsaModalOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetTab, setSheetTab] = useState("competitors");
  const [activeDetail, setActiveDetail] = useState<any>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [enriching, setEnriching] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q), 200);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    if (!items.length) return;
    setMasterTrackCache((prev) => {
      const next = { ...prev };
      for (const it of items) {
        if (it?.keyword) next[it.keyword] = it;
      }
      return next;
    });
  }, [items]);

  useEffect(() => {
    const root = document.documentElement;
    const apply = (mode: string) => {
      if (mode === "dark") root.classList.add("dark");
      else if (mode === "light") root.classList.remove("dark");
      else {
        const prefersDark = window.matchMedia(
          "(prefers-color-scheme: dark)"
        ).matches;
        root.classList.toggle("dark", prefersDark);
      }
    };
    apply(theme);
    if (theme !== "auto") return undefined;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const listener = (e: MediaQueryListEvent) =>
      root.classList.toggle("dark", e.matches);
    mq.addEventListener("change", listener);
    return () => mq.removeEventListener("change", listener);
  }, [theme]);

  const authHeaders = useCallback((): Record<string, string> => {
    if (typeof window === "undefined") return {};
    const tok = window.localStorage.getItem("radar_admin_token");
    return tok ? { Authorization: `Bearer ${tok}` } : {};
  }, []);

  const openDetail = useCallback(
    async (keyword: string, initialTab = "competitors") => {
      setSheetTab(initialTab);
      setSheetOpen(true);
      setLoadingDetail(true);
      try {
        const res = await fetch(
          `/api/opportunity?keyword=${encodeURIComponent(keyword)}`
        );
        if (res.ok) {
          setActiveDetail(await res.json());
        }
      } finally {
        setLoadingDetail(false);
      }
    },
    []
  );

  // URL Deep-Link Hydration on initial mount (`?view=...&q=...&cat=...&preset=...&track=...&app=...`)
  useEffect(() => {
    if (typeof window === "undefined" || urlHydratedRef.current) return;
    urlHydratedRef.current = true;
    const sp = new URLSearchParams(window.location.search);
    const vParam = sp.get("view") as TerminalViewMode | null;
    if (vParam && VALID_VIEW_MODES.includes(vParam)) {
      setViewMode(vParam);
    }
    const qParam = sp.get("q");
    if (qParam) {
      setQ(qParam);
      setDebouncedQ(qParam);
    }
    const catParam = sp.get("cat");
    if (catParam) {
      setCategory(catParam);
    }
    const sortParam = sp.get("sort");
    if (sortParam) {
      setSort(sortParam);
    }
    const trackParam = sp.get("track");
    if (trackParam) {
      openDetail(trackParam, "competitors");
    }
    const appParam = sp.get("app");
    if (appParam) {
      const cleanId = extractDirectAppIdClient(appParam) || appParam.trim();
      if (cleanId) {
        setActiveMoverApp({ app_id: cleanId });
      }
    }
  }, [openDetail]);

  // URL Deep-Link Live Sync (`replaceState` so refresh / share preserves exact workspace state)
  useEffect(() => {
    if (typeof window === "undefined" || !urlHydratedRef.current) return;
    const sp = new URLSearchParams();
    if (viewMode !== "table") sp.set("view", viewMode);
    if (debouncedQ.trim()) sp.set("q", debouncedQ.trim());
    if (category !== "ALL") sp.set("cat", category);
    if (sort !== "score_desc" && (viewMode === "table" || viewMode === "cards")) {
      sp.set("sort", sort);
    }
    if (sheetOpen && activeDetail?.keyword) {
      sp.set("track", activeDetail.keyword);
    }
    if (activeMoverApp?.app_id) {
      sp.set("app", String(activeMoverApp.app_id));
    }
    const qs = sp.toString();
    const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ""}`;
    if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
      window.history.replaceState(null, "", nextUrl);
    }
  }, [
    viewMode,
    debouncedQ,
    category,
    sort,
    sheetOpen,
    activeDetail?.keyword,
    activeMoverApp?.app_id,
  ]);

  // Global Keyboard Shortcuts (`/`, `?`, `Alt+1..7`)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

      if (e.altKey && !e.metaKey && !e.ctrlKey) {
        const idx = Number(e.key) - 1;
        if (idx >= 0 && idx < VALID_VIEW_MODES.length) {
          e.preventDefault();
          setViewMode(VALID_VIEW_MODES[idx]);
          return;
        }
      }

      if (isTyping || cmdOpen) return;

      if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      } else if (e.key === "?") {
        e.preventDefault();
        setTokenModalOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cmdOpen]);

  const fetchStats = useCallback(async () => {
    try {
      const res = await fetch("/api/stats");
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setStatsError(data?.error || `D1 接口异常 (HTTP ${res.status})`);
        return null;
      }
      setStatsError("");
      setStats(data);
      setScanning(Boolean(data?.scanner?.is_running));
      return data;
    } catch (err) {
      setStatsError(err instanceof Error ? err.message : "连接异常");
      return null;
    }
  }, []);

  const fetchOpportunities = useCallback(async () => {
    setLoadingList(true);
    try {
      const params = new URLSearchParams({
        category,
        signal_type: signalType,
        min_score: String(minScore),
        min_monthly_revenue: minMrr,
        crowding,
        replicability: replicabilityFilter,
        stage,
        sort,
        q: debouncedQ,
      });
      const res = await fetch(`/api/opportunities?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setItems(data.items || []);
      }
    } finally {
      setLoadingList(false);
    }
  }, [
    category,
    signalType,
    minScore,
    minMrr,
    crowding,
    replicabilityFilter,
    stage,
    sort,
    debouncedQ,
  ]);

  const fetchAppsDirectory = useCallback(
    async (forceLiveApple = false) => {
      if (forceLiveApple) setLoadingLiveAppleDir(true);
      else setLoadingAppsDir(true);
      try {
        const effectiveSort =
          debouncedQ.trim() && appSort === "revenue_desc"
            ? "relevance"
            : appSort;
        const params = new URLSearchParams({
          q: debouncedQ,
          category,
          monetization: appMonetization,
          signal: appSignal === "starred" ? "ALL" : appSignal,
          sort: effectiveSort,
          limit: "60",
          live: forceLiveApple ? "1" : debouncedQ.trim() ? "auto" : "0",
        });
        const res = await fetch(`/api/apps?${params.toString()}`);
        if (res.ok) {
          const data = await res.json();
          setAppsDirData({
            items: data.items || [],
            d1_matched_count: Number(data.d1_matched_count || 0),
            live_apple_count: Number(data.live_apple_count || 0),
          });
        }
      } finally {
        setLoadingAppsDir(false);
        setLoadingLiveAppleDir(false);
      }
    },
    [debouncedQ, category, appMonetization, appSignal, appSort]
  );

  // Dual-Channel Omnibox App Search Strip when `debouncedQ` is non-empty on `table` or `cards` view
  const fetchOmniboxApps = useCallback(
    async (queryText: string, forceLive = false) => {
      const clean = queryText.trim();
      if (!clean) {
        setOmniboxApps({
          items: [],
          d1_matched_count: 0,
          live_apple_count: 0,
          loading: false,
          loadingLive: false,
        });
        return;
      }
      setOmniboxApps((prev) => ({
        ...prev,
        loading: !forceLive,
        loadingLive: forceLive,
      }));
      try {
        const params = new URLSearchParams({
          q: clean,
          category,
          limit: "8",
          live: forceLive ? "1" : "auto",
        });
        const res = await fetch(`/api/apps?${params.toString()}`);
        if (res.ok) {
          const data = await res.json();
          setOmniboxApps({
            items: data.items || [],
            d1_matched_count: Number(data.d1_matched_count || 0),
            live_apple_count: Number(data.live_apple_count || 0),
            loading: false,
            loadingLive: false,
          });
        } else {
          setOmniboxApps((prev) => ({
            ...prev,
            loading: false,
            loadingLive: false,
          }));
        }
      } catch {
        setOmniboxApps((prev) => ({
          ...prev,
          loading: false,
          loadingLive: false,
        }));
      }
    },
    [category]
  );

  useEffect(() => {
    if (viewMode !== "table" && viewMode !== "cards") return;
    if (!debouncedQ.trim()) {
      setOmniboxApps({
        items: [],
        d1_matched_count: 0,
        live_apple_count: 0,
        loading: false,
        loadingLive: false,
      });
      return;
    }
    fetchOmniboxApps(debouncedQ, false);
  }, [debouncedQ, viewMode, fetchOmniboxApps]);

  const fetchEmpires = useCallback(async () => {
    setLoadingEmpires(true);
    try {
      const params = new URLSearchParams({
        min_apps: "2",
        limit: "60",
        q: debouncedQ,
      });
      const res = await fetch(`/api/empires?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setEmpires(data.empires || []);
      }
    } finally {
      setLoadingEmpires(false);
    }
  }, [debouncedQ]);

  const fetchMovers = useCallback(async () => {
    setLoadingMovers(true);
    try {
      const params = new URLSearchParams({
        days: moverDays,
        alert_type: moverAlert,
        category,
        q: debouncedQ,
        limit: "80",
      });
      const anomParams = new URLSearchParams({
        days: moverDays,
        type: anomalyFilter,
        limit: "24",
      });
      const [movRes, anomRes] = await Promise.all([
        fetch(`/api/movers?${params.toString()}`),
        fetch(`/api/anomalies?${anomParams.toString()}`).catch(() => null),
      ]);
      if (movRes.ok) {
        const data = await movRes.json();
        setMoversData({
          telemetry: data.telemetry || null,
          items: data.items || [],
        });
      }
      if (anomRes && anomRes.ok) {
        const anomJson = await anomRes.json();
        setAnomaliesData({
          summary: anomJson.summary || null,
          items: anomJson.items || [],
        });
      }
    } finally {
      setLoadingMovers(false);
    }
  }, [moverDays, moverAlert, anomalyFilter, category, debouncedQ]);

  const fetchAcquisitions = useCallback(async () => {
    setLoadingAcquisitions(true);
    try {
      const params = new URLSearchParams({
        strategy: acqStrategy,
        category,
        q: debouncedQ,
        limit: "60",
      });
      const res = await fetch(`/api/acquisitions?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setAcquisitionsData({
          summary: data.summary || null,
          items: data.items || [],
        });
      }
    } finally {
      setLoadingAcquisitions(false);
    }
  }, [acqStrategy, category, debouncedQ]);

  const toggleShortlist = useCallback((keyword: string) => {
    setShortlistKeywords((prev) => {
      const exists = prev.includes(keyword);
      const next = exists
        ? prev.filter((k) => k !== keyword)
        : [...prev, keyword];
      try {
        window.localStorage.setItem(
          "shipfast_shortlist_v1",
          JSON.stringify(next)
        );
      } catch {
        // ignore
      }
      toast.success(
        exists
          ? `已从立项组合沙盘移除「${keyword}」`
          : `已将「${keyword}」加入投委会立项沙盘 (${next.length} 个标的)`
      );
      return next;
    });
  }, []);

  // Lazy-hydrate Movers & Acquisitions ONLY when Command Palette (⌘K) is opened
  useEffect(() => {
    if (!cmdOpen) return;
    if (moversData.items.length > 0 && acquisitionsData.items.length > 0)
      return;
    let cancelled = false;
    (async () => {
      try {
        const [movRes, acqRes] = await Promise.all([
          moversData.items.length === 0
            ? fetch("/api/movers?days=30&limit=12")
            : Promise.resolve(null),
          acquisitionsData.items.length === 0
            ? fetch("/api/acquisitions?strategy=all&limit=12")
            : Promise.resolve(null),
        ]);
        if (cancelled) return;
        if (movRes && movRes.ok) {
          const m = await movRes.json();
          setMoversData((prev) =>
            prev.items.length
              ? prev
              : { telemetry: m.telemetry || null, items: m.items || [] }
          );
        }
        if (acqRes && acqRes.ok) {
          const a = await acqRes.json();
          setAcquisitionsData((prev) =>
            prev.items.length
              ? prev
              : { summary: a.summary || null, items: a.items || [] }
          );
        }
      } catch {
        // silent background command-palette hydration
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [cmdOpen, moversData.items.length, acquisitionsData.items.length]);

  const isDefaultFilters =
    category === "ALL" &&
    signalType === "ALL" &&
    minScore === 0 &&
    minMrr === "0" &&
    crowding === "all" &&
    replicabilityFilter === "ALL" &&
    stage === "SCANNED" &&
    sort === "score_desc" &&
    debouncedQ === "";

  useEffect(() => {
    if (!initialData?.stats && !initialData?.initError) {
      fetchStats();
      fetchOpportunities();
    } else if (initialData?.stats && !isDefaultFilters) {
      fetchOpportunities();
    }
  }, [
    initialData?.stats,
    initialData?.initError,
    isDefaultFilters,
    fetchStats,
    fetchOpportunities,
  ]);

  useEffect(() => {
    if (viewMode === "apps") {
      fetchAppsDirectory(false);
    } else if (viewMode === "empires") {
      fetchEmpires();
    } else if (viewMode === "movers") {
      fetchMovers();
    } else if (viewMode === "acquisitions") {
      fetchAcquisitions();
    }
  }, [
    viewMode,
    fetchAppsDirectory,
    fetchEmpires,
    fetchMovers,
    fetchAcquisitions,
  ]);

  const applyPreset = useCallback(
    (presetId: string) => {
      setActivePreset(presetId);
      const resetToTable =
        viewMode === "apps" ||
        viewMode === "empires" ||
        viewMode === "movers" ||
        viewMode === "acquisitions" ||
        viewMode === "portfolio";
      if (presetId === "all") {
        setCategory("ALL");
        setSignalType("ALL");
        setMinScore(0);
        setMinMrr("0");
        setCrowding("all");
        setReplicabilityFilter("ALL");
        setStage("SCANNED");
        setSort("score_desc");
        setQ("");
        setDebouncedQ("");
        if (resetToTable) setViewMode("table");
      } else if (presetId === "must_follow") {
        setSignalType("ALL");
        setMinScore(55);
        setMinMrr("0");
        setCrowding("safe_only");
        setReplicabilityFilter("SA");
        setStage("SCANNED");
        setSort("replicability_desc");
        if (resetToTable) setViewMode("table");
      } else if (presetId === "blue_ocean") {
        setSignalType("ALL");
        setMinScore(65);
        setMinMrr("0");
        setCrowding("safe_only");
        setReplicabilityFilter("ALL");
        setStage("SCANNED");
        setSort("score_desc");
        if (resetToTable) setViewMode("table");
      } else if (presetId === "cash_cow") {
        setSignalType("ALL");
        setMinScore(0);
        setMinMrr("25000");
        setCrowding("all");
        setReplicabilityFilter("ALL");
        setStage("SCANNED");
        setSort("total_revenue_desc");
        if (resetToTable) setViewMode("table");
      } else if (presetId === "pain_snipe") {
        setSignalType("pain_gap");
        setMinScore(55);
        setMinMrr("0");
        setCrowding("safe_only");
        setReplicabilityFilter("SA");
        setStage("SCANNED");
        setSort("pain_desc");
        if (resetToTable) setViewMode("table");
      } else if (presetId === "locale_arb") {
        setSignalType("localization_arbitrage");
        setMinScore(50);
        setMinMrr("0");
        setCrowding("all");
        setReplicabilityFilter("SA");
        setStage("SCANNED");
        setSort("total_revenue_desc");
        if (resetToTable) setViewMode("table");
      }
    },
    [viewMode]
  );

  const toggleColumnSort = useCallback(
    (primaryDesc: string, secondaryAsc: string) => {
      setActivePreset("custom");
      setSort((prev) => (prev === primaryDesc ? secondaryAsc : primaryDesc));
    },
    []
  );

  const renderSortIcon = (descKey: string, ascKey: string) => {
    if (sort === descKey) {
      return <ArrowDown className="inline size-3 text-emerald-500 ml-0.5" />;
    }
    if (sort === ascKey) {
      return <ArrowUp className="inline size-3 text-emerald-500 ml-0.5" />;
    }
    return null;
  };

  const handleExportCsv = useCallback(() => {
    if (!items.length) {
      toast.info("当前列表为空，暂无可导出的 CSV 数据");
      return;
    }
    const csv = buildOpportunitiesCsv(items);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `shipfast-radar-dataroom-${items.length}-tracks.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`已导出 ${items.length} 条赛道的投研 CSV 数据包`);
  }, [items]);

  const handleShareWorkspaceUrl = useCallback(async () => {
    if (typeof window === "undefined") return;
    const url = window.location.href;
    await copyToClipboard(url);
    toast.success("已复制当前工作台深链（含筛选、视图与打开标的）");
  }, []);

  const triggerScan = useCallback(
    async (payload: Record<string, unknown>) => {
      setScanning(true);
      try {
        const res = await fetch("/api/scan/trigger", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...authHeaders() },
          body: JSON.stringify(payload),
        });
        const out = await res.json().catch(() => ({}));
        if (res.status === 401) {
          setTokenModalOpen(true);
          setScanning(false);
          return;
        }
        toast.success(out.message || "已触发云端边缘抓取任务");
        await fetchStats();
        if (viewMode === "apps") await fetchAppsDirectory(false);
        else if (viewMode === "movers") await fetchMovers();
        else if (viewMode === "acquisitions") await fetchAcquisitions();
        else if (viewMode === "empires") await fetchEmpires();
        else await fetchOpportunities();
      } finally {
        setScanning(false);
      }
    },
    [
      authHeaders,
      fetchStats,
      fetchAppsDirectory,
      fetchMovers,
      fetchAcquisitions,
      fetchEmpires,
      fetchOpportunities,
      viewMode,
    ]
  );

  const captureFreshSnapshots = useCallback(async () => {
    setCapturingSnapshots(true);
    try {
      const res = await fetch("/api/scan/trigger", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ mode: "snapshots", max_apps: 800 }),
      });
      const out = await res.json().catch(() => ({}));
      if (res.status === 401) {
        setTokenModalOpen(true);
        return;
      }
      toast.success(
        out.message ||
          `已完成今日快照采样（写入 ${out?.snapshots_written ?? 0} 款竞品截面）`
      );
      await Promise.all([fetchStats(), fetchMovers()]);
    } finally {
      setCapturingSnapshots(false);
    }
  }, [authHeaders, fetchStats, fetchMovers]);

  const enrichActiveKeyword = useCallback(async () => {
    if (!activeDetail?.keyword) return;
    setEnriching(true);
    try {
      await triggerScan({
        mode: "enrich_keyword",
        keyword: activeDetail.keyword,
      });
      await openDetail(activeDetail.keyword, sheetTab);
    } finally {
      setEnriching(false);
    }
  }, [activeDetail, openDetail, sheetTab, triggerScan]);

  const categories: any[] = stats?.categories || [];
  const totalAll = useMemo(
    () => categories.reduce((acc, c) => acc + Number(c.total_cnt || 0), 0),
    [categories]
  );
  const scannedAll = useMemo(
    () => categories.reduce((acc, c) => acc + Number(c.scanned_cnt || 0), 0),
    [categories]
  );

  const comparedTrackObjects = useMemo(
    () =>
      comparedTrackKeywords
        .map(
          (kw) =>
            masterTrackCache[kw] || items.find((it) => it.keyword === kw) || null
        )
        .filter(Boolean),
    [comparedTrackKeywords, masterTrackCache, items]
  );

  const comparedAppIds = useMemo(
    () => comparedApps.map((a) => String(a.app_id)),
    [comparedApps]
  );

  // Executive Macro Telemetry across current active items
  const macroMetrics = useMemo(() => {
    let totalRevMid = 0;
    let totalSubMrrMid = 0;
    let blueOceanCount = 0;
    let highRevCount = 0;
    for (const it of items) {
      const rev = Number(it.market_estimate?.total_monthly_revenue_mid || 0);
      const subMrr = Number(it.market_estimate?.subscription_mrr_mid || 0);
      totalRevMid += rev;
      totalSubMrrMid += subMrr;
      if (
        Number(it.opportunity_score || 0) >= 65 &&
        Number(it.clone_stampede_count || 0) < 3
      ) {
        blueOceanCount += 1;
      }
      if (rev >= 25000) highRevCount += 1;
    }
    const avgRev = items.length > 0 ? Math.round(totalRevMid / items.length) : 0;
    return {
      totalRevMid,
      totalSubMrrMid,
      totalAnnualizedRevMid: totalRevMid * 12,
      avgRev,
      blueOceanCount,
      highRevCount,
    };
  }, [items]);

  const activeFilterPills = useMemo(() => {
    const pills: Array<{ key: string; label: string; clear: () => void }> = [];
    if (category !== "ALL") {
      pills.push({
        key: "cat",
        label: `分类: ${category}`,
        clear: () => setCategory("ALL"),
      });
    }
    if (signalType !== "ALL") {
      pills.push({
        key: "sig",
        label: `信号: ${SIGNAL_META[signalType]?.text || signalType}`,
        clear: () => setSignalType("ALL"),
      });
    }
    if (minScore > 0) {
      pills.push({
        key: "score",
        label: `胜率 ≥ ${minScore}分`,
        clear: () => setMinScore(0),
      });
    }
    if (minMrr !== "0") {
      pills.push({
        key: "mrr",
        label: `月入 ≥ ${formatCompactUsd(Number(minMrr))}`,
        clear: () => setMinMrr("0"),
      });
    }
    if (crowding !== "all") {
      pills.push({
        key: "crowd",
        label: `拥挤度: ${crowding}`,
        clear: () => setCrowding("all"),
      });
    }
    if (replicabilityFilter !== "ALL") {
      pills.push({
        key: "rep",
        label: `可跟进: ${replicabilityFilter}级`,
        clear: () => setReplicabilityFilter("ALL"),
      });
    }
    if (stage !== "SCANNED") {
      pills.push({
        key: "stage",
        label: `阶段: ${stage}`,
        clear: () => setStage("SCANNED"),
      });
    }
    if (debouncedQ.trim()) {
      pills.push({
        key: "q",
        label: `检索: "${debouncedQ.trim()}"`,
        clear: () => {
          setQ("");
          setDebouncedQ("");
        },
      });
    }
    return pills;
  }, [
    category,
    signalType,
    minScore,
    minMrr,
    crowding,
    replicabilityFilter,
    stage,
    debouncedQ,
  ]);

  const activePainClusters = useMemo(
    () => clusterPainReviews(activeDetail?.all_pain_quotes || []),
    [activeDetail?.all_pain_quotes]
  );

  const activeVentureThesis = useMemo(() => {
    if (!activeDetail) return null;
    return buildVentureThesis(activeDetail, activeDetail.market_estimate);
  }, [activeDetail]);

  const activeIcMemo = useMemo(() => {
    if (!activeDetail || !activeVentureThesis) return "";
    return buildInvestorMemoMarkdown(
      activeDetail,
      activeDetail.market_estimate,
      activeVentureThesis,
      activePainClusters
    );
  }, [activeDetail, activeVentureThesis, activePainClusters]);

  const storageSubtitle = useMemo(() => {
    if (statsError) return `连接提示：${statsError}（可点右侧刷新重试）`;
    if (!stats) return "TanStack Start SSR · 正在连接 Cloudflare D1 + R2…";
    return `Cloudflare D1 + R2 零丢弃情报仓 · ${stats.total_unique_apps || 0} 款真机应用 · ${stats.multi_app_developers || 0} 家矩阵工作室`;
  }, [stats, statsError]);

  const snapTelemetry = moversData.telemetry;

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background text-foreground">
      {/* Left Collapsible Venture Navigation Sidebar */}
      <aside
        className={cn(
          "flex h-full shrink-0 flex-col border-r border-border bg-card/60 transition-all duration-200",
          sidebarOpen ? "w-64" : "w-0 overflow-hidden border-r-0"
        )}
      >
        <div className="flex h-13 shrink-0 items-center justify-between gap-2 border-b border-border px-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground shadow-xs">
              <Layers className="size-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-xs font-bold tracking-tight">
                  ShipFast Terminal
                </span>
                <Badge variant="emerald" className="px-1 py-0 text-[9px]">
                  PRO
                </Badge>
              </div>
              <div className="truncate text-[10.5px] text-muted-foreground">
                iOS Venture Intelligence
              </div>
            </div>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="收起侧栏"
            onClick={() => setSidebarOpen(false)}
          >
            <PanelLeft className="size-4" />
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4">
          <div>
            <div className="px-2 pb-1.5 text-[11px] font-medium text-muted-foreground">
              App Store 高订阅净值赛道
            </div>
            <nav className="space-y-0.5" aria-label="App Store 分类筛选">
              <button
                type="button"
                onClick={() => {
                  setCategory("ALL");
                  if (viewMode === "empires") setViewMode("table");
                }}
                className={cn(
                  "flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs transition-colors cursor-pointer",
                  category === "ALL" && viewMode !== "empires"
                    ? "bg-accent font-medium text-accent-foreground"
                    : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
                )}
              >
                <span className="truncate">全部工具赛道</span>
                <span className="font-mono text-[11px] tabular-nums opacity-75">
                  {scannedAll}/{totalAll}
                </span>
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.category}
                  type="button"
                  onClick={() => {
                    setCategory(cat.category);
                    if (viewMode === "empires") setViewMode("table");
                  }}
                  className={cn(
                    "flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs transition-colors cursor-pointer",
                    category === cat.category && viewMode !== "empires"
                      ? "bg-accent font-medium text-accent-foreground"
                      : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
                  )}
                >
                  <span className="truncate">{cat.category}</span>
                  <span className="font-mono text-[11px] tabular-nums opacity-75">
                    {cat.scanned_cnt || 0}/{cat.total_cnt || 0}
                  </span>
                </button>
              ))}
            </nav>
          </div>

          <Separator />

          {/* Institutional Views Shortcut */}
          <div>
            <div className="px-2 pb-1.5 text-[11px] font-medium text-muted-foreground">
              机构级情报视角 (Alt+1..7)
            </div>
            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() => setViewMode("apps")}
                className={cn(
                  "flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs transition-colors cursor-pointer",
                  viewMode === "apps"
                    ? "bg-accent font-medium text-accent-foreground"
                    : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
                )}
              >
                <span className="flex items-center gap-1.5 truncate">
                  <Smartphone className="size-3.5 shrink-0 text-blue-500" />
                  <span>全球真机应用总库</span>
                </span>
                <Badge variant="blue" className="px-1 py-0 font-mono text-[9.5px]">
                  {stats?.total_unique_apps || 5614}+
                </Badge>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("movers")}
                className={cn(
                  "flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs transition-colors cursor-pointer",
                  viewMode === "movers"
                    ? "bg-accent font-medium text-accent-foreground"
                    : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
                )}
              >
                <span className="flex items-center gap-1.5 truncate">
                  <Activity className="size-3.5 shrink-0 text-emerald-500" />
                  <span>7–30天异动飙升榜</span>
                </span>
                <Badge variant="emerald" className="px-1 py-0 text-[9px]">
                  LIVE
                </Badge>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("acquisitions")}
                className={cn(
                  "flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs transition-colors cursor-pointer",
                  viewMode === "acquisitions"
                    ? "bg-accent font-medium text-accent-foreground"
                    : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
                )}
              >
                <span className="flex items-center gap-1.5 truncate">
                  <Crosshair className="size-3.5 shrink-0 text-amber-500" />
                  <span>断更并购 / 截胡榜</span>
                </span>
                <Badge variant="amber" className="px-1 py-0 text-[9px]">
                  M&A
                </Badge>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("portfolio")}
                className={cn(
                  "flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs transition-colors cursor-pointer",
                  viewMode === "portfolio"
                    ? "bg-accent font-medium text-accent-foreground"
                    : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
                )}
              >
                <span className="flex items-center gap-1.5 truncate">
                  <Briefcase className="size-3.5 shrink-0 text-blue-500" />
                  <span>投委会立项组合沙盘</span>
                </span>
                <Badge variant="blue" className="px-1.5 py-0 text-[10px]">
                  {shortlistKeywords.length || "AI"}
                </Badge>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("empires")}
                className={cn(
                  "flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs transition-colors cursor-pointer",
                  viewMode === "empires"
                    ? "bg-accent font-medium text-accent-foreground"
                    : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
                )}
              >
                <span className="flex items-center gap-1.5 truncate">
                  <Building2 className="size-3.5 shrink-0" />
                  <span>多包矩阵工作室榜</span>
                </span>
                <span className="font-mono text-[11px] tabular-nums opacity-75">
                  {stats?.multi_app_developers || 0}
                </span>
              </button>
              {(comparedTrackObjects.length > 0 || comparedApps.length > 0) ? (
                <button
                  type="button"
                  onClick={() => {
                    setPkMode(
                      comparedTrackObjects.length > 0 ? "tracks" : "apps"
                    );
                    setPkModalOpen(true);
                  }}
                  className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-300 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-1.5 truncate font-medium">
                    <Scale className="size-3.5 shrink-0 text-emerald-500" />
                    <span>同屏 PK 对比台</span>
                  </span>
                  <Badge variant="emerald" className="px-1.5 py-0 font-mono text-[10px]">
                    {comparedTrackObjects.length + comparedApps.length}
                  </Badge>
                </button>
              ) : null}
              <button
                type="button"
                onClick={handleExportCsv}
                className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs text-muted-foreground hover:bg-accent/60 hover:text-foreground transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-1.5 truncate">
                  <FileSpreadsheet className="size-3.5 shrink-0" />
                  <span>导出尽调数据室 (.CSV)</span>
                </span>
                <span className="font-mono text-[10px] opacity-70">UTF-8</span>
              </button>
            </div>
          </div>

          <Separator />

          <div className="px-2 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
              <span>D1 + R2 实测资产仓</span>
              <ProvenanceBadge tier="official" />
            </div>
            <div className="space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">高分机会词 (DONE)</span>
                <span className="font-mono font-medium tabular-nums">
                  {stats?.task_stages?.DONE || 0}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">44字段完整应用</span>
                <span className="font-mono font-medium tabular-nums">
                  {stats?.apps_with_full_lookup || 0}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">三榜原始归档</span>
                <span className="font-mono font-medium tabular-nums">
                  {stats?.apps_with_chart_raw || 0}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">矩阵开发者帝国</span>
                <span className="font-mono font-medium tabular-nums">
                  {stats?.multi_app_developers || 0}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">1–2★ 痛点证据链</span>
                <span className="font-mono font-medium tabular-nums">
                  {stats?.stored_pain_quotes || 0}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="shrink-0 border-t border-border p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-muted-foreground">主题</span>
            <SegmentedTabs
              ariaLabel="外观模式"
              size="sm"
              items={THEME_ITEMS}
              value={theme}
              onValueChange={setTheme}
            />
          </div>
        </div>
      </aside>

      {/* Main Venture Terminal Workspace */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Command Header */}
        <header className="flex h-13 shrink-0 items-center justify-between gap-3 border-b border-border bg-background/95 px-4 backdrop-blur">
          <div className="flex items-center gap-2.5 min-w-0">
            {!sidebarOpen ? (
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="展开侧栏"
                onClick={() => setSidebarOpen(true)}
              >
                <PanelLeft className="size-4" />
              </Button>
            ) : null}
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold tracking-tight">
                全球 iOS 订阅赛道投研与孵化终端
              </h1>
              <p className="truncate text-[11px] text-muted-foreground">
                {storageSubtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative w-60 lg:w-72 hidden md:block">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                ref={searchInputRef}
                aria-label="全局搜索赛道词、App名称、开发者、App ID 或粘贴 App Store 链接"
                placeholder="搜赛道 / App名 / ID / 粘贴商店链接…"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    const exactId = extractDirectAppIdClient(q);
                    if (exactId) {
                      e.preventDefault();
                      setActiveMoverApp({ app_id: exactId });
                    }
                  } else if (e.key === "Escape" && q) {
                    e.preventDefault();
                    setQ("");
                    setDebouncedQ("");
                  }
                }}
                className="pl-8 pr-16"
              />
              <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
                {q ? (
                  <button
                    type="button"
                    aria-label="清空搜索"
                    onClick={() => {
                      setQ("");
                      setDebouncedQ("");
                      searchInputRef.current?.focus();
                    }}
                    className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
                  >
                    <X className="size-3" />
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setCmdOpen(true)}
                  title="打开全局快搜命令面板 (⌘K)"
                  className="inline-flex items-center gap-0.5 rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  ⌘K
                </button>
              </div>
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={() => setCmdOpen(true)}
              className="md:hidden"
            >
              <Command className="size-3.5" />
              快搜
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={handleShareWorkspaceUrl}
              title="复制当前视图与过滤条件的 Deep-Link 链接"
              className="hidden xl:inline-flex"
            >
              <Share2 className="size-3.5" />
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate({ to: "/how-it-works" })}
              title="查看数据来源链路、确信度标准、评分公式、盲区清单与现场验真器"
            >
              <BookOpen className="size-3.5 text-emerald-500" />
              <span className="hidden lg:inline">How It Works</span>
            </Button>

            <a
              href="/how-it-works#mcp"
              className="inline-flex h-8 items-center gap-1 rounded-md border border-violet-500/30 bg-violet-500/10 px-2.5 text-xs font-medium text-violet-700 dark:text-violet-300 hover:bg-violet-500/20 transition-colors"
              title="接入 ShipFast MCP Server（远端 HTTP / 本地 Stdio）"
            >
              <Cpu className="size-3.5 shrink-0" />
              <span className="hidden xl:inline">MCP</span>
            </a>

            <Button
              variant="outline"
              size="sm"
              onClick={() => setAsaModalOpen(true)}
              title="接入 Apple Ads API 证书同步官方精确搜索热度 (SP 1-100)"
            >
              <KeyRound className="size-3.5 text-emerald-500" />
              <span className="hidden lg:inline">🍏 Apple Ads</span>
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={() => setTokenModalOpen(true)}
              title="配置云端写入令牌 (RADAR_ADMIN_TOKEN) 与查看键盘快捷键 (?)"
            >
              <ShieldCheck
                className={cn(
                  "size-3.5",
                  hasAdminToken ? "text-emerald-500" : "text-muted-foreground"
                )}
              />
              <span className="hidden 2xl:inline">
                {hasAdminToken ? "已授权" : "令牌 / ?"}
              </span>
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                await fetchStats();
                if (viewMode === "apps") await fetchAppsDirectory(false);
                else if (viewMode === "empires") await fetchEmpires();
                else if (viewMode === "movers") await fetchMovers();
                else if (viewMode === "acquisitions") await fetchAcquisitions();
                else await fetchOpportunities();
                toast.success("已同步最新 D1 + R2 情报仓数据");
              }}
              title="刷新最新 D1 + R2 数据"
            >
              <RefreshCw className="size-3.5" />
            </Button>

            <Button
              size="sm"
              loading={scanning}
              onClick={() => triggerScan({ mode: "charts" })}
            >
              <Zap className="size-3.5" />
              <span className="hidden sm:inline">云端巡检</span>
            </Button>
          </div>
        </header>

        {/* Scrollable Terminal Body */}
        <main className="flex-1 overflow-y-auto pb-16">
          <div className="mx-auto max-w-[1480px] space-y-4 p-4 md:p-5">
            {/* Bloomberg-Grade Live Alpha Ticker Strip */}
            {(moversData.items.length > 0 ||
              acquisitionsData.items.length > 0 ||
              items.length > 0) ? (
              <div className="flex items-center gap-2 overflow-x-auto rounded-lg border border-border/80 bg-muted/25 px-3 py-1.5 text-xs no-scrollbar">
                <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[11px] font-semibold text-emerald-500">
                  <Radio className="size-3.5 animate-pulse" />
                  ALPHA TAPE
                </span>
                <span className="text-border">|</span>
                {moversData.items.slice(0, 3).map((m: any) => (
                  <button
                    key={`mov-${m.app_id}`}
                    type="button"
                    onClick={() => setActiveMoverApp(m)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-emerald-500/20 bg-emerald-500/5 px-2 py-0.5 text-[11px] hover:bg-emerald-500/15 transition-colors cursor-pointer"
                  >
                    <span className="font-medium text-foreground truncate max-w-[120px]">
                      {m.name}
                    </span>
                    <span className="font-mono font-semibold text-emerald-500">
                      {m.rating_delta > 0
                        ? `+${formatCompactCount(m.rating_delta)}评`
                        : m.chart_rank_delta > 0
                          ? `▲${m.chart_rank_delta}位`
                          : "异动"}
                    </span>
                  </button>
                ))}
                {acquisitionsData.items.slice(0, 3).map((a: any) => (
                  <button
                    key={`acq-${a.app_id}`}
                    type="button"
                    onClick={() => {
                      setViewMode("acquisitions");
                      setActiveMoverApp(a);
                    }}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-amber-500/25 bg-amber-500/5 px-2 py-0.5 text-[11px] hover:bg-amber-500/15 transition-colors cursor-pointer"
                  >
                    <span className="text-amber-500 font-semibold">
                      {a.primary_playbook === "buyout" ? "🏦并购" : "🎯截胡"}
                    </span>
                    <span className="font-medium text-foreground truncate max-w-[120px]">
                      {a.name}
                    </span>
                    <span className="font-mono text-muted-foreground">
                      {formatCompactUsd(a.ma_economics?.est_net_arr_usd || 0)}{" "}
                      ARR
                    </span>
                  </button>
                ))}
                {items.slice(0, 3).map((it: any) => (
                  <button
                    key={`trk-${it.keyword}`}
                    type="button"
                    onClick={() => openDetail(it.keyword, "arena")}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-blue-500/20 bg-blue-500/5 px-2 py-0.5 text-[11px] hover:bg-blue-500/15 transition-colors cursor-pointer"
                  >
                    <span className="font-medium text-foreground">
                      #{it.keyword}
                    </span>
                    <span className="font-mono font-semibold text-blue-500">
                      {Number(it.opportunity_score || 0).toFixed(1)}分
                    </span>
                  </button>
                ))}
              </div>
            ) : null}

            {/* Explicit 3-Tier Data Provenance Audit Bar */}
            <DataProvenanceDisclosureBar />

            {/* Executive Alpha Macro Telemetry Ribbon */}
            <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Card className="bg-card/80">
                <CardContent className="p-3.5 space-y-1">
                  <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-muted-foreground">
                    <span className="truncate">赛道年化总收入池 (Top-5)</span>
                    <ProvenanceBadge tier="estimated" />
                  </div>
                  <div className="font-mono text-xl font-bold tracking-tight text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {formatCompactUsd(macroMetrics.totalAnnualizedRevMid)}
                    <span className="ml-1 text-xs font-normal text-muted-foreground">
                      / 年
                    </span>
                  </div>
                  <div className="text-[11px] text-muted-foreground tabular-nums">
                    均值 {formatCompactUsd(macroMetrics.avgRev)}/月 · 纯订{" "}
                    {formatCompactUsd(macroMetrics.totalSubMrrMid)}/月 ·{" "}
                    {macroMetrics.highRevCount} 条 ≥$25k/月
                  </div>
                </CardContent>
              </Card>

              <Card
                role="button"
                tabIndex={0}
                onClick={() => applyPreset("must_follow")}
                className="cursor-pointer bg-card/80 transition-colors hover:border-emerald-500/40"
              >
                <CardContent className="p-3.5 space-y-1">
                  <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-muted-foreground">
                    <span className="truncate">🟢 S/A 优先调研赛道</span>
                    <ProvenanceBadge tier="ai" />
                  </div>
                  <div className="font-mono text-xl font-bold tracking-tight tabular-nums">
                    {items.filter(
                      (x: any) =>
                        x.replicability?.grade === "S" ||
                        x.replicability?.grade === "A"
                    ).length || macroMetrics.blueOceanCount}
                    <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                      条高可行标的
                    </span>
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    六维连续模型 · 已排除硬件绑定与巨头垄断 →
                  </div>
                </CardContent>
              </Card>

              <Card
                role="button"
                tabIndex={0}
                onClick={() => setViewMode("apps")}
                className="cursor-pointer bg-card/80 transition-colors hover:border-blue-500/40"
              >
                <CardContent className="p-3.5 space-y-1">
                  <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-muted-foreground">
                    <span className="truncate">📱 全球真机应用总库</span>
                    <ProvenanceBadge tier="official" />
                  </div>
                  <div className="font-mono text-xl font-bold tracking-tight tabular-nums">
                    {formatCompactCount(stats?.total_unique_apps || 5614)}
                    <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                      款入库 + 全网实时
                    </span>
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    搜任意 App 名 / ID / 链接直看 L5 内购与曲线 →
                  </div>
                </CardContent>
              </Card>

              <Card
                role="button"
                tabIndex={0}
                onClick={() => setViewMode("movers")}
                className="cursor-pointer bg-card/80 transition-colors hover:border-emerald-500/40"
              >
                <CardContent className="p-3.5 space-y-1">
                  <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-muted-foreground">
                    <span className="truncate">⚡ 竞品异动时序快照</span>
                    <ProvenanceBadge tier="official" />
                  </div>
                  <div className="font-mono text-xl font-bold tracking-tight tabular-nums">
                    {snapTelemetry?.total_snapshot_rows || 7167}
                    <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                      条实测快照
                    </span>
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    改价监控 · 黑马破圈 · 差评雪崩三引擎巡航 →
                  </div>
                </CardContent>
              </Card>
            </section>

            {/* View Switcher & 1-Click Institutional Strategy Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: "all", label: "全部已扫赛道" },
                  { id: "must_follow", label: "🟢 S/A级优先调研" },
                  { id: "blue_ocean", label: "💎 蓝海狙击 (≥65分·低拥挤)" },
                  { id: "cash_cow", label: "💰 现金流富矿 (总月入 ≥$25k)" },
                  { id: "pain_snipe", label: "🔥 老品口碑崩盘" },
                  { id: "locale_arb", label: "🌍 德日法西跨区套利" },
                ].map((p) => (
                  <Button
                    key={p.id}
                    variant={
                      activePreset === p.id &&
                      (viewMode === "table" || viewMode === "cards")
                        ? "default"
                        : "outline"
                    }
                    size="xs"
                    onClick={() => applyPreset(p.id)}
                  >
                    {p.label}
                  </Button>
                ))}
              </div>

              <div className="overflow-x-auto max-w-full">
                <SegmentedTabs
                  ariaLabel="切换工作台主视图"
                  items={VIEW_MODE_ITEMS}
                  value={viewMode}
                  onValueChange={(v) => setViewMode(v as TerminalViewMode)}
                />
              </div>
            </div>

            {viewMode === "apps" ? (
              /* ============================================================
               * VIEW 7: GLOBAL 5,614+ APP DIRECTORY & LIVE APPLE STORE EXPLORER
               * ============================================================ */
              <AppDirectoryView
                apps={appsDirData.items}
                totalIndexedApps={Number(stats?.total_unique_apps || 5614)}
                d1MatchedCount={appsDirData.d1_matched_count}
                liveAppleCount={appsDirData.live_apple_count}
                loading={loadingAppsDir}
                loadingLiveApple={loadingLiveAppleDir}
                query={q}
                category={category}
                monetization={appMonetization}
                onMonetizationChange={setAppMonetization}
                signal={appSignal}
                onSignalChange={setAppSignal}
                sort={appSort}
                onSortChange={setAppSort}
                onForceLiveAppleSearch={() => fetchAppsDirectory(true)}
                onOpenApp={(app) => setActiveMoverApp(app)}
                onOpenTrack={(kw) => openDetail(kw, "competitors")}
                starredAppIds={starredAppIds}
                onToggleStarApp={toggleStarApp}
                comparedAppIds={comparedAppIds}
                onToggleCompareApp={toggleCompareApp}
              />
            ) : viewMode === "movers" ? (
              /* ============================================================
               * VIEW 4: 7–30D COMPETITOR ANOMALY & BREAKOUT SURGE RADAR
               * ============================================================ */
              <div className="space-y-3.5">
                <Card>
                  <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-sm font-semibold tracking-tight">
                          ⚡ 竞品评分数与榜单名次 7–30 天异动监控榜（Movers & Shakers Radar）
                        </h2>
                        {category !== "ALL" ? (
                          <Badge variant="blue">{category}</Badge>
                        ) : null}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        基于 D1{" "}
                        <code className="rounded bg-muted px-1 py-0.5 font-mono">
                          app_snapshots
                        </code>{" "}
                        与{" "}
                        <code className="rounded bg-muted px-1 py-0.5 font-mono">
                          radar_anomalies
                        </code>{" "}
                        多日截面，追踪付费墙改价、黑马起量与差评雪崩；点击任意竞品可打开 360° 双轴曲线与内购审计
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {snapTelemetry ? (
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <Badge
                            variant="secondary"
                            className="font-mono tabular-nums"
                          >
                            采样窗口：
                            {snapTelemetry.earliest_date || "--"} →{" "}
                            {snapTelemetry.latest_date || "--"}
                          </Badge>
                          <Badge
                            variant="outline"
                            className="font-mono tabular-nums"
                          >
                            {snapTelemetry.distinct_dates || 0} 天截面 ·{" "}
                            {formatCompactCount(
                              snapTelemetry.total_snapshot_rows || 0
                            )}{" "}
                            条记录
                          </Badge>
                          <Badge
                            variant={
                              Number(
                                snapTelemetry.multi_day_valid_rating_apps ?? 0
                              ) > 0
                                ? "emerald"
                                : "amber"
                            }
                            title={snapTelemetry.time_series_maturity?.note || ""}
                            className="font-mono tabular-nums"
                          >
                            有效多日评分：
                            {snapTelemetry.multi_day_valid_rating_apps ??
                              snapTelemetry.multi_point_valid_rating_apps ??
                              0}{" "}
                            款
                            {snapTelemetry.valid_rating_coverage_pct !==
                            undefined
                              ? ` (${snapTelemetry.valid_rating_coverage_pct}%)`
                              : ""}
                          </Badge>
                          {snapTelemetry.time_series_maturity ? (
                            <Badge
                              variant={
                                snapTelemetry.time_series_maturity.is_mature
                                  ? "emerald"
                                  : "amber"
                              }
                              title={snapTelemetry.time_series_maturity.note}
                              className="font-mono tabular-nums"
                            >
                              {snapTelemetry.time_series_maturity.label}
                            </Badge>
                          ) : null}
                        </div>
                      ) : null}

                      <Button
                        size="sm"
                        loading={capturingSnapshots}
                        onClick={captureFreshSnapshots}
                      >
                        <Camera className="size-3.5" />
                        立即采集今日实时快照
                      </Button>
                    </div>
                  </CardContent>
                </Card>

                {/* P2 3-Engine Live Anomaly Alerts Deck (`PRICE_CHANGE`, `DARK_HORSE_BREAKOUT`, `REVIEW_CRASH_SPIKE`) */}
                {anomaliesData.items.length > 0 || anomalyFilter !== "ALL" ? (
                  <Card className="border-amber-500/25 bg-amber-500/[0.025]">
                    <CardContent className="p-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <AlertTriangle className="size-4 text-amber-500" />
                          <span className="text-xs font-semibold">
                            🚨 P2 时序巡航三引擎异动预警流（{anomaliesData.items.length} 条）
                          </span>
                        </div>
                        <SegmentedTabs
                          ariaLabel="P2三引擎异动类型过滤"
                          size="sm"
                          items={ANOMALY_TYPE_TABS}
                          value={anomalyFilter}
                          onValueChange={setAnomalyFilter}
                        />
                      </div>

                      {anomaliesData.items.length === 0 ? (
                        <div className="py-3 text-xs text-muted-foreground">
                          当前异动子类型暂无告警记录，可切换至「全部预警」。
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
                          {anomaliesData.items.slice(0, 6).map((anom: any) => {
                            const meta = ANOMALY_TYPE_META[anom.anomaly_type] || {
                              label: anom.anomaly_type,
                              variant: "blue" as const,
                            };
                            return (
                              <div
                                key={anom.anomaly_id}
                                onClick={() =>
                                  setActiveMoverApp({
                                    app_id: anom.app_id,
                                    name: anom.app_name,
                                    icon_url_100: anom.icon_url_100,
                                    store_url: anom.store_url,
                                    rating: anom.rating,
                                    rating_count: anom.rating_count,
                                  })
                                }
                                className="flex items-start gap-2.5 rounded-lg border border-border/80 bg-card/90 p-2.5 text-xs transition-colors hover:border-emerald-500/40 hover:bg-accent/35 cursor-pointer"
                              >
                                {anom.icon_url_100 ? (
                                  <img
                                    src={anom.icon_url_100}
                                    alt=""
                                    className="size-8 shrink-0 rounded-md border border-border/70 object-cover"
                                    loading="lazy"
                                  />
                                ) : null}
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex items-center justify-between gap-1.5">
                                    <Badge
                                      variant={meta.variant}
                                      className="px-1.5 py-0 text-[9.5px]"
                                    >
                                      {meta.label}
                                    </Badge>
                                    <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                                      {anom.detected_date}
                                    </span>
                                  </div>
                                  <div className="truncate font-semibold text-foreground">
                                    {anom.app_name || `App #${anom.app_id}`}
                                  </div>
                                  <div className="line-clamp-1 text-[11px] text-muted-foreground">
                                    {anom.headline}
                                  </div>
                                  {anom.primary_keyword ? (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openDetail(
                                          anom.primary_keyword,
                                          "competitors"
                                        );
                                      }}
                                      className="inline-flex items-center gap-1 font-mono text-[10px] text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
                                    >
                                      #{anom.primary_keyword}
                                      {anom.asa_popularity
                                        ? ` (SP ${anom.asa_popularity})`
                                        : ""}
                                    </button>
                                  ) : null}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                ) : null}

                {/* Movers Filter Bar */}
                <Card>
                  <CardContent className="flex flex-wrap items-center justify-between gap-2.5 p-3">
                    <SegmentedTabs
                      ariaLabel="异动预警类型筛选"
                      items={MOVER_ALERT_ITEMS}
                      value={moverAlert}
                      onValueChange={setMoverAlert}
                    />

                    <div className="flex flex-wrap items-center gap-2.5">
                      <SegmentedTabs
                        ariaLabel="监控时间跨度"
                        size="sm"
                        items={MOVER_WINDOW_ITEMS}
                        value={moverDays}
                        onValueChange={setMoverDays}
                      />
                      <span className="text-xs text-muted-foreground">
                        命中{" "}
                        <strong className="font-mono text-foreground tabular-nums">
                          {moversData.items.length}
                        </strong>{" "}
                        款异动竞品
                      </span>
                    </div>
                  </CardContent>
                </Card>

                {loadingMovers ? (
                  <div className="flex items-center justify-center py-20 text-muted-foreground">
                    <Loader2 className="size-6 animate-spin" />
                  </div>
                ) : moversData.items.length === 0 ? (
                  <Card>
                    <CardContent className="py-12 text-center space-y-2.5">
                      <div className="text-sm font-semibold">
                        当前异动筛选条件下暂无命中竞品
                      </div>
                      <p className="text-xs text-muted-foreground">
                        可切换至「全部异动预警」或点击上方「立即采集今日实时快照」写入最新时间截面。
                      </p>
                      <div className="flex justify-center gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setMoverAlert("ALL");
                            setCategory("ALL");
                          }}
                        >
                          查看全部异动
                        </Button>
                        <Button
                          size="sm"
                          loading={capturingSnapshots}
                          onClick={captureFreshSnapshots}
                        >
                          <Camera className="size-3.5" />
                          采集今日实时快照
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ) : (
                  <Card className="overflow-hidden">
                    <div className="max-h-[72vh] overflow-auto">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead className="sticky top-0 z-10 bg-muted/95 backdrop-blur">
                          <tr className="border-b border-border text-[11px] font-medium text-muted-foreground">
                            <th className="py-2.5 pl-4 pr-2 w-10">#</th>
                            <th className="py-2.5 px-2.5">异动竞品 & 厂牌</th>
                            <th className="py-2.5 px-2.5 w-28">⚡ 飙升指数</th>
                            <th className="py-2.5 px-2.5">命中异动信号</th>
                            <th className="py-2.5 px-2.5 text-right">
                              评分数增量 & 日增速
                            </th>
                            <th className="py-2.5 px-2.5">榜单 & 搜词跃迁</th>
                            <th className="py-2.5 px-2.5 text-right">
                              快照趋势曲线
                            </th>
                            <th className="py-2.5 px-2.5 text-right">
                              估算总月收入
                            </th>
                            <th className="py-2.5 pl-2 pr-4 text-right">
                              关联赛道解剖
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {moversData.items.map((m: any, idx: number) => {
                            const surge = Number(m.surge_score || 0);
                            const alerts: string[] = m.alerts || [];
                            const rev = m.revenue_estimate;

                            return (
                              <tr
                                key={m.app_id}
                                onClick={() => setActiveMoverApp(m)}
                                title="点击弹出该竞品 360° 评分数、榜单名次、L5 内购与发版双轴趋势图"
                                className="group cursor-pointer transition-colors hover:bg-accent/45"
                              >
                                <td className="py-2.5 pl-4 pr-2 font-mono text-[11px] text-muted-foreground tabular-nums">
                                  {idx + 1}
                                </td>

                                <td className="py-2.5 px-2.5 max-w-[260px]">
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    {m.icon_url_100 ? (
                                      <img
                                        src={m.icon_url_100}
                                        loading="lazy"
                                        alt=""
                                        className="size-8 shrink-0 rounded-lg border border-border/70 object-cover"
                                      />
                                    ) : null}
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-1">
                                        <a
                                          href={m.store_url || "#"}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          onClick={(e) => e.stopPropagation()}
                                          className="truncate font-semibold text-foreground hover:text-blue-600 hover:underline dark:hover:text-blue-400"
                                        >
                                          {m.name}
                                        </a>
                                        <ExternalLink className="size-3 shrink-0 text-muted-foreground opacity-70" />
                                      </div>
                                      <div className="truncate text-[10.5px] text-muted-foreground tabular-nums">
                                        {m.primary_genre || "App"} ·{" "}
                                        {m.seller_name || "未知开发者"}
                                        {m.age_days !== null &&
                                        m.age_days !== undefined
                                          ? ` · 上线 ${m.age_days}d`
                                          : ""}
                                      </div>
                                    </div>
                                  </div>
                                </td>

                                <td className="py-2.5 px-2.5">
                                  <div className="flex items-center gap-2">
                                    <span
                                      className={cn(
                                        "inline-flex w-10 justify-center rounded border px-1 py-0.5 font-mono text-[11px] font-bold tabular-nums",
                                        scoreColorClass(surge, false)
                                      )}
                                    >
                                      {surge.toFixed(1)}
                                    </span>
                                    <div className="w-12 hidden sm:block">
                                      <Progress
                                        value={surge}
                                        max={100}
                                        indicatorClassName={
                                          surge >= 70
                                            ? "bg-emerald-500"
                                            : surge >= 50
                                              ? "bg-blue-500"
                                              : "bg-amber-500"
                                        }
                                      />
                                    </div>
                                  </div>
                                </td>

                                <td className="py-2.5 px-2.5">
                                  <div className="flex flex-wrap gap-1">
                                    {alerts.map((ak) => {
                                      const meta = MOVER_ALERT_META[ak] || {
                                        text: ak,
                                        variant: "secondary" as const,
                                      };
                                      return (
                                        <Badge
                                          key={ak}
                                          variant={meta.variant}
                                          className="px-1.5 py-0 text-[10px]"
                                        >
                                          {meta.text}
                                        </Badge>
                                      );
                                    })}
                                  </div>
                                </td>

                                <td className="py-2.5 px-2.5 text-right font-mono tabular-nums">
                                  {m.rating_delta !== null &&
                                  m.rating_delta > 0 ? (
                                    <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                                      +{formatCompactCount(m.rating_delta)} 评
                                      {m.rating_growth_pct > 0
                                        ? ` (+${m.rating_growth_pct}%)`
                                        : ""}
                                    </div>
                                  ) : (
                                    <div className="font-medium text-foreground">
                                      {m.rating ?? "-"}★ (
                                      {formatCompactCount(m.rating_count || 0)})
                                    </div>
                                  )}
                                  <div className="text-[10.5px] text-muted-foreground">
                                    {m.daily_rating_velocity !== null &&
                                    m.daily_rating_velocity !== undefined
                                      ? `日均 +${m.daily_rating_velocity} 评/天`
                                      : "待累积跨日评分"}
                                  </div>
                                </td>

                                <td className="py-2.5 px-2.5 font-mono text-[11px] tabular-nums">
                                  <div className="space-y-0.5">
                                    {m.is_new_chart_entry &&
                                    m.best_chart_rank ? (
                                      <div className="font-semibold text-violet-600 dark:text-violet-400">
                                        🆕 新晋冲榜 #{m.best_chart_rank}
                                      </div>
                                    ) : m.chart_rank_delta > 0 &&
                                      m.best_chart_rank ? (
                                      <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                                        ▲ +{m.chart_rank_delta} 名 (#
                                        {m.best_chart_rank})
                                      </div>
                                    ) : m.best_chart_rank ? (
                                      <div className="text-foreground">
                                        {formatChartFeedShort(
                                          m.best_chart_type
                                        )}{" "}
                                        #{m.best_chart_rank}
                                      </div>
                                    ) : (
                                      <div className="text-muted-foreground">
                                        未进 Top 50 榜
                                      </div>
                                    )}

                                    {m.search_rank_delta > 0 ? (
                                      <div className="text-[10px] text-amber-600 dark:text-amber-400">
                                        搜词 ▲ +{m.search_rank_delta} 名 (现 #
                                        {m.best_search_rank})
                                      </div>
                                    ) : m.best_search_rank ? (
                                      <div className="text-[10px] text-muted-foreground">
                                        核心词位 #{m.best_search_rank}
                                      </div>
                                    ) : null}
                                  </div>
                                </td>

                                <td className="py-2.5 px-2.5 text-right">
                                  <TrendSparkline
                                    points={m.sparkline || []}
                                    velocityFallback={Number(
                                      m.daily_rating_velocity || 0
                                    )}
                                  />
                                </td>

                                <td className="py-2.5 px-2.5 text-right font-mono tabular-nums">
                                  {rev && rev.total_monthly_revenue_mid > 0 ? (
                                    <div>
                                      <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                                        {formatCompactUsd(
                                          rev.total_monthly_revenue_low
                                        )}
                                        –
                                        {formatCompactUsd(
                                          rev.total_monthly_revenue_high
                                        )}
                                      </div>
                                      <div className="text-[10px] text-muted-foreground">
                                        {rev.subscription_mrr_mid > 0
                                          ? `纯订 ${formatCompactUsd(rev.subscription_mrr_mid)} · `
                                          : "买断 · "}
                                        {formatCompactCount(
                                          rev.monthly_downloads_mid
                                        )}{" "}
                                        下载/月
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

                                <td
                                  className="py-2.5 pl-2 pr-4 text-right"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <div className="inline-flex items-center gap-1">
                                    <Button
                                      variant="secondary"
                                      size="xs"
                                      onClick={() => setActiveMoverApp(m)}
                                      title="查看 360° 应用拆解与 30 天双轴曲线"
                                    >
                                      360°拆解
                                    </Button>
                                    {m.top_keyword ? (
                                      <>
                                        <Button
                                          variant="outline"
                                          size="xs"
                                          onClick={() =>
                                            openDetail(
                                              m.top_keyword,
                                              "competitors"
                                            )
                                          }
                                          title={`解剖关联机会词：${m.top_keyword}`}
                                        >
                                          <span className="max-w-[92px] truncate">
                                            {m.top_keyword}
                                          </span>
                                        </Button>
                                        <Button
                                          variant="ghost"
                                          size="xs"
                                          title="打开独立深度估值报告页"
                                          onClick={() =>
                                            navigate({
                                              to: "/opportunity/$keyword",
                                              params: {
                                                keyword: m.top_keyword,
                                              },
                                            })
                                          }
                                        >
                                          <ArrowUpRight className="size-3.5" />
                                        </Button>
                                      </>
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
                )}
              </div>
            ) : viewMode === "acquisitions" ? (
              /* ============================================================
               * VIEW 2B: DISTRESSED CASH-COW M&A & ASA CONQUEST RADAR
               * ============================================================ */
              <div className="space-y-3.5">
                <Card className="border-amber-500/25 bg-amber-500/[0.03]">
                  <CardContent className="space-y-3.5 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <Crosshair className="size-4 text-amber-500" />
                          <h2 className="text-sm font-semibold">
                            断更现金牛并购 & ASA 品牌词截胡雷达 (Micro-PE Deal Sourcing)
                          </h2>
                          <Badge variant="amber">Acquire.com 级尽调</Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          自动扫描美区已验证变现能力（评分数 ≥ 40 且含内购/付费/在榜），但陷入「长期断更 ≥ 150 天」或「近版评分塌方 &lt; 4.25★」的老牌现金牛 App，测算抄底收购估值与品牌词截胡最高出价上限。
                        </p>
                      </div>
                      <SegmentedTabs
                        ariaLabel="并购与截胡策略筛选"
                        items={ACQ_STRATEGY_ITEMS}
                        value={acqStrategy}
                        onValueChange={setAcqStrategy}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                      <div className="rounded-lg border border-border/70 bg-card/80 p-3">
                        <div className="text-[11px] text-muted-foreground">
                          合格受损现金牛标的
                        </div>
                        <div className="mt-1 font-mono text-lg font-bold tabular-nums">
                          {acquisitionsData.summary?.total_qualified ??
                            acquisitionsData.items.length}
                        </div>
                      </div>
                      <div className="rounded-lg border border-border/70 bg-card/80 p-3">
                        <div className="text-[11px] text-muted-foreground">
                          🏦 独立厂牌抄底收购候选
                        </div>
                        <div className="mt-1 font-mono text-lg font-bold text-amber-500 tabular-nums">
                          {acquisitionsData.summary?.buyout_candidates ?? 0}
                        </div>
                      </div>
                      <div className="rounded-lg border border-border/70 bg-card/80 p-3">
                        <div className="text-[11px] text-muted-foreground">
                          🎯 ASA 品牌词截胡候选
                        </div>
                        <div className="mt-1 font-mono text-lg font-bold text-emerald-500 tabular-nums">
                          {acquisitionsData.summary?.snipe_candidates ?? 0}
                        </div>
                      </div>
                      <div className="rounded-lg border border-border/70 bg-card/80 p-3">
                        <div className="text-[11px] text-muted-foreground">
                          可猎杀受损总盘 (Net ARR)
                        </div>
                        <div className="mt-1 font-mono text-lg font-bold text-blue-500 tabular-nums">
                          {formatCompactUsd(
                            acquisitionsData.summary
                              ?.total_distressed_net_arr_usd || 0
                          )}
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {loadingAcquisitions ? (
                  <Card>
                    <CardContent className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
                      <Loader2 className="size-4 animate-spin" />
                      正在扫描全库断更现金牛与评分塌方标的…
                    </CardContent>
                  </Card>
                ) : acquisitionsData.items.length === 0 ? (
                  <Card>
                    <CardContent className="py-14 text-center text-sm text-muted-foreground">
                      当前筛选条件下暂无匹配的受损现金牛标的，可切换上方策略至「全部高潜猎物」。
                    </CardContent>
                  </Card>
                ) : (
                  <Card className="overflow-hidden">
                    <div className="max-h-[72vh] overflow-auto">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead className="sticky top-0 z-10 bg-muted/95 backdrop-blur">
                          <tr className="border-b border-border text-[11px] font-medium text-muted-foreground">
                            <th className="py-2.5 pl-4 pr-2">
                              🍏 实测猎物 App / 厂牌
                            </th>
                            <th className="px-2 py-2.5">
                              🧠 AI 剧本 & 🍏 断更/语系实测
                            </th>
                            <th className="px-2 py-2.5 text-right">
                              📐 估算净流水 (Net ARR)
                            </th>
                            <th className="px-2 py-2.5 text-right">
                              📐 抄底估值 (1.8–2.9x)
                            </th>
                            <th className="px-2 py-2.5 text-right">
                              📐 翻新退出估值 (4.2x)
                            </th>
                            <th className="px-2 py-2.5 text-right">
                              📐 ASA 截胡最高 CPT
                            </th>
                            <th className="py-2.5 pl-2 pr-4 text-right">
                              尽调动作
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {acquisitionsData.items.map((item: any) => {
                            const econ = item.ma_economics || {};
                            return (
                              <tr
                                key={item.app_id}
                                className="hover:bg-muted/30 transition-colors cursor-pointer"
                                onClick={() => setActiveMoverApp(item)}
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
                                      <div className="text-[11px] text-muted-foreground truncate max-w-[230px]">
                                        {item.seller_name} ·{" "}
                                        {item.studio_app_count || 1} 款产品 ·{" "}
                                        {Number(item.rating || 0).toFixed(2)}★ (
                                        {formatCompactCount(item.rating_count)})
                                      </div>
                                    </div>
                                  </div>
                                </td>
                                <td className="px-2 py-3">
                                  <div className="flex flex-wrap items-center gap-1">
                                    <Badge
                                      variant={
                                        item.primary_playbook === "buyout"
                                          ? "amber"
                                          : "emerald"
                                      }
                                    >
                                      {item.primary_playbook === "buyout"
                                        ? "🏦 抄底并购"
                                        : "🎯 词根截胡"}
                                    </Badge>
                                    {item.days_since_update >= 150 ? (
                                      <Badge variant="rose">
                                        断更 {item.days_since_update}天
                                      </Badge>
                                    ) : null}
                                    {item.missing_tier1_locales?.length > 0 ? (
                                      <Badge variant="blue">
                                        缺 {item.missing_tier1_locales.length}{" "}
                                        国本地化
                                      </Badge>
                                    ) : null}
                                  </div>
                                  <div className="mt-1 text-[11px] text-muted-foreground line-clamp-1 max-w-[270px]">
                                    {item.diagnosis_summary}
                                  </div>
                                </td>
                                <td className="px-2 py-3 text-right font-mono tabular-nums">
                                  <MetricAuditTooltip
                                    audit={buildAcquisitionAudit(item)}
                                  >
                                    <div className="text-right">
                                      <div className="font-semibold text-foreground">
                                        {formatCompactUsd(
                                          econ.est_net_arr_usd || 0
                                        )}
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
                                <td className="px-2 py-3 text-right font-mono tabular-nums">
                                  <MetricAuditTooltip
                                    audit={buildAcquisitionAudit(item)}
                                  >
                                    <div className="text-right">
                                      <div className="font-semibold text-amber-500">
                                        {formatCompactUsd(
                                          econ.distressed_buyout_low_usd || 0
                                        )}{" "}
                                        –{" "}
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
                                <td className="px-2 py-3 text-right font-mono tabular-nums">
                                  <MetricAuditTooltip
                                    audit={buildAcquisitionAudit(item)}
                                  >
                                    <div className="text-right">
                                      <div className="font-semibold text-emerald-500">
                                        {formatCompactUsd(
                                          econ.turnaround_exit_valuation_usd ||
                                            0
                                        )}
                                      </div>
                                      <div className="text-[10px] text-emerald-600 dark:text-emerald-400">
                                        {econ.value_creation_multiple || 2.1}x
                                        翻新套利倍数
                                      </div>
                                    </div>
                                  </MetricAuditTooltip>
                                </td>
                                <td className="px-2 py-3 text-right font-mono tabular-nums">
                                  <MetricAuditTooltip
                                    audit={buildAcquisitionAudit(item)}
                                  >
                                    <div className="text-right">
                                      <div className="font-semibold text-blue-500">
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
                                      onClick={() => setActiveMoverApp(item)}
                                    >
                                      <Activity className="size-3 text-emerald-500" />
                                      360°拆解
                                    </Button>
                                    {item.top_keyword ? (
                                      <Button
                                        variant="ghost"
                                        size="xs"
                                        onClick={() =>
                                          openDetail(item.top_keyword, "arena")
                                        }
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
                )}
              </div>
            ) : viewMode === "portfolio" ? (
              /* ============================================================
               * VIEW 2C: VENTURE PORTFOLIO & CAPITAL ALLOCATOR SANDBOX
               * ============================================================ */
              <VenturePortfolioView
                allItems={items}
                shortlistKeywords={shortlistKeywords}
                onSetShortlistKeywords={updateShortlist}
                onOpenDetail={(kw) => openDetail(kw, "arena")}
                onOpenStandalone={(kw) =>
                  navigate({
                    to: "/opportunity/$keyword",
                    params: { keyword: kw },
                  })
                }
              />
            ) : viewMode === "empires" ? (
              /* ============================================================
               * VIEW 3: MULTI-APP STUDIO EMPIRE RADAR
               * ============================================================ */
              <div className="space-y-3.5">
                <Card>
                  <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div>
                      <h2 className="text-sm font-semibold tracking-tight">
                        🐋 App Store 多包矩阵工作室帝国榜（Roll-up & Studio Intelligence）
                      </h2>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        聚合同一开发者账号（`artist_id`）名下多款产品，测算厂牌合计估算总月收入、纯订阅 MRR、年化总收入及评分低于 4.1★ 的可截胡老品数；点击任意旗下应用行可打开 360° 详情弹窗
                      </p>
                    </div>
                    <Badge variant="violet" className="font-mono tabular-nums">
                      共识别 {empires.length} 家头部多包厂牌
                    </Badge>
                  </CardContent>
                </Card>

                {loadingEmpires ? (
                  <div className="flex items-center justify-center py-20 text-muted-foreground">
                    <Loader2 className="size-6 animate-spin" />
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-2">
                    {empires.map((emp, idx) => (
                      <Card
                        key={emp.artist_id}
                        className="transition-colors hover:border-foreground/25"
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
                                <span>旗下入库 {emp.app_count} 款应用</span>
                                <span>·</span>
                                <span>
                                  累计 {formatCompactCount(emp.total_ratings)}{" "}
                                  条评分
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
                                    <span>
                                      {emp.genres.slice(0, 2).join(" / ")}
                                    </span>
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

                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {emp.charted_app_count > 0 ? (
                              <Badge variant="violet">
                                🏆 {emp.charted_app_count} 款在榜
                              </Badge>
                            ) : null}
                            {emp.vulnerable_app_count > 0 ? (
                              <Badge variant="rose">
                                🎯 {emp.vulnerable_app_count} 款低分/断更可截胡
                              </Badge>
                            ) : null}
                          </div>
                        </CardHeader>

                        <CardContent>
                          <div className="divide-y divide-border/60 rounded-lg border border-border/70 bg-muted/25">
                            {(emp.apps || []).slice(0, 6).map((app: any) => {
                              const openAppModal = () =>
                                setActiveMoverApp({
                                  ...app,
                                  seller_name:
                                    app.seller_name || emp.studio_name,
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
                                  className="group flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs transition-colors hover:bg-accent/55 cursor-pointer outline-none"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    {app.icon_url_100 ? (
                                      <img
                                        src={app.icon_url_100}
                                        loading="lazy"
                                        alt=""
                                        className="size-5 shrink-0 rounded border border-border/60 object-cover"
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
                                      {app.revenue_estimate
                                        ?.total_monthly_revenue_mid > 0
                                        ? ` · ${formatCompactUsd(app.revenue_estimate.total_monthly_revenue_mid)}/m`
                                        : ""}
                                    </span>
                                    <Button
                                      variant="secondary"
                                      size="xs"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openAppModal();
                                      }}
                                    >
                                      <Activity className="size-3 text-emerald-500" />
                                      360°拆解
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
            ) : (
              <>
                {/* Fine-Grained 6-Column Filter Deck */}
                <Card>
                  <CardContent className="p-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <SegmentedTabs
                        ariaLabel="四大机会信号筛选"
                        items={SIGNAL_ITEMS}
                        value={signalType}
                        onValueChange={(val) => {
                          setActivePreset("custom");
                          setSignalType(val);
                          if (val !== "ALL" && stage === "PENDING")
                            setStage("SCANNED");
                        }}
                      />
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span>
                          当前命中{" "}
                          <strong className="font-mono text-foreground tabular-nums">
                            {items.length}
                          </strong>{" "}
                          条赛道
                        </span>
                        {!isDefaultFilters ? (
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => applyPreset("all")}
                          >
                            <RotateCcw className="size-3" />
                            清空筛选
                          </Button>
                        ) : null}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                          <span>最低胜率评分</span>
                          <strong className="font-mono text-foreground tabular-nums">
                            {minScore} 分
                          </strong>
                        </div>
                        <Slider
                          ariaLabel="最低胜率评分"
                          min={0}
                          max={85}
                          step={5}
                          value={minScore}
                          onValueChange={(v) => {
                            setActivePreset("custom");
                            setMinScore(v);
                          }}
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-[11px] text-muted-foreground">
                          最低总月收入 (Top-5)
                        </label>
                        <Select
                          ariaLabel="最低月收入门槛"
                          items={MIN_MRR_ITEMS}
                          value={minMrr}
                          onValueChange={(v) => {
                            setActivePreset("custom");
                            setMinMrr(v);
                          }}
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-[11px] text-muted-foreground">
                          90天低评新包拥挤度
                        </label>
                        <Select
                          ariaLabel="90天低评新包拥挤度"
                          items={CROWDING_ITEMS}
                          value={crowding}
                          onValueChange={(v) => {
                            setActivePreset("custom");
                            setCrowding(v);
                          }}
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-[11px] text-muted-foreground">
                          🧠 可跟进优先级
                        </label>
                        <Select
                          ariaLabel="能不能跟红绿灯筛选"
                          items={REPLICABILITY_ITEMS}
                          value={replicabilityFilter}
                          onValueChange={(v) => {
                            setActivePreset("custom");
                            setReplicabilityFilter(v);
                          }}
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-[11px] text-muted-foreground">
                          数据队列阶段
                        </label>
                        <Select
                          ariaLabel="数据队列阶段"
                          items={STAGE_ITEMS}
                          value={stage}
                          onValueChange={(v) => {
                            setActivePreset("custom");
                            setStage(v);
                          }}
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-[11px] text-muted-foreground">
                          排序维度 (或点击表头)
                        </label>
                        <Select
                          ariaLabel="排序维度"
                          items={SORT_ITEMS}
                          value={sort}
                          onValueChange={(v) => {
                            setActivePreset("custom");
                            setSort(v);
                          }}
                        />
                      </div>
                    </div>

                    {activeFilterPills.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2.5 text-[11px]">
                        <span className="text-muted-foreground">激活条件：</span>
                        {activeFilterPills.map((pill) => (
                          <button
                            key={pill.key}
                            type="button"
                            onClick={pill.clear}
                            className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/8 px-2 py-0.5 font-medium text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300 cursor-pointer"
                          >
                            <span>{pill.label}</span>
                            <X className="size-2.5" />
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </CardContent>
                </Card>

                {/* Dual-Channel Omnibox Matched Apps Strip (Searches ALL 5,614+ D1 Apps + Live Apple Store!) */}
                {debouncedQ.trim() ? (
                  <Card className="border-blue-500/25 bg-blue-500/[0.03]">
                    <CardContent className="p-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <Smartphone className="size-3.5 text-blue-500" />
                          <span className="font-semibold">
                            📱 命中真机应用（{omniboxApps.items.length} 款
                            {omniboxApps.live_apple_count > 0
                              ? ` · 含 ${omniboxApps.live_apple_count} 款 Apple 官方实时结果`
                              : ""}
                            ）
                          </span>
                          {omniboxApps.loading ? (
                            <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
                          ) : null}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            variant="outline"
                            size="xs"
                            loading={omniboxApps.loadingLive}
                            onClick={() => fetchOmniboxApps(debouncedQ, true)}
                          >
                            <Globe2 className="size-3 text-blue-500" />
                            向 Apple 官方实时搜「{debouncedQ.trim().slice(0, 16)}」
                          </Button>
                          <Button
                            variant="secondary"
                            size="xs"
                            onClick={() => setViewMode("apps")}
                          >
                            在真机应用库全屏查看 →
                          </Button>
                        </div>
                      </div>

                      {omniboxApps.items.length > 0 ? (
                        <div className="flex gap-2.5 overflow-x-auto pb-1">
                          {omniboxApps.items.map((app: any) => {
                            const rev = app.revenue_estimate;
                            return (
                              <button
                                key={app.app_id}
                                type="button"
                                onClick={() => setActiveMoverApp(app)}
                                className="flex min-w-[235px] max-w-[265px] shrink-0 items-center gap-2.5 rounded-lg border border-border bg-card p-2 text-left text-xs transition-colors hover:border-blue-500/45 hover:bg-accent/45 cursor-pointer"
                              >
                                {app.icon_url_100 ? (
                                  <img
                                    src={app.icon_url_100}
                                    alt=""
                                    className="size-9 shrink-0 rounded-lg border border-border/70 object-cover"
                                    loading="lazy"
                                  />
                                ) : (
                                  <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-xs">
                                    📱
                                  </div>
                                )}
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1">
                                    <span className="truncate font-semibold text-foreground">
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
                                  <div className="truncate text-[10.5px] text-muted-foreground">
                                    {app.seller_name || "开发者"} ·{" "}
                                    {app.rating ?? "-"}★ (
                                    {formatCompactCount(app.rating_count || 0)})
                                  </div>
                                  <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[10.5px]">
                                    {rev?.total_monthly_revenue_mid > 0 ? (
                                      <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                                        {formatCompactUsd(
                                          rev.total_monthly_revenue_mid
                                        )}
                                        /m
                                      </span>
                                    ) : (
                                      <span className="text-muted-foreground">
                                        id{app.app_id}
                                      </span>
                                    )}
                                    {app.top_keyword ? (
                                      <span className="truncate text-blue-600 dark:text-blue-400">
                                        · #{app.best_search_rank}{" "}
                                        {app.top_keyword}
                                      </span>
                                    ) : null}
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      ) : !omniboxApps.loading ? (
                        <div className="text-[11.5px] text-muted-foreground">
                          D1 本地库未找到同名应用——点击右上角「向 Apple 官方实时搜」即可直接穿透拉取美区 App Store 任意应用。
                        </div>
                      ) : null}
                    </CardContent>
                  </Card>
                ) : null}

                {loadingList ? (
                  <div className="flex items-center justify-center py-20 text-muted-foreground">
                    <Loader2 className="size-6 animate-spin" />
                  </div>
                ) : items.length === 0 ? (
                  <Card>
                    <CardContent className="py-12 text-center space-y-2">
                      <div className="text-sm font-semibold">
                        当前筛选条件下暂无匹配赛道
                      </div>
                      <p className="text-xs text-muted-foreground">
                        若你在搜索某款具体 App，可查看上方「📱 命中真机应用」卡片或切换至「📱 真机应用库」搜索全网 App Store。
                      </p>
                      <div className="flex justify-center gap-2 pt-1">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => applyPreset("all")}
                        >
                          重置全部筛选
                        </Button>
                        {debouncedQ.trim() ? (
                          <Button
                            size="sm"
                            onClick={() => setViewMode("apps")}
                          >
                            <Smartphone className="size-3.5" />
                            去真机应用库搜「{debouncedQ.trim().slice(0, 18)}」
                          </Button>
                        ) : null}
                      </div>
                    </CardContent>
                  </Card>
                ) : viewMode === "table" ? (
                  /* ============================================================
                   * VIEW 1: BLOOMBERG / LINEAR PRO FINANCIAL MATRIX TABLE
                   * ============================================================ */
                  <Card className="overflow-hidden">
                    <div className="max-h-[74vh] overflow-auto">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead className="sticky top-0 z-10 bg-muted/95 backdrop-blur">
                          <tr className="border-b border-border text-[11px] font-medium text-muted-foreground">
                            <th className="py-2.5 pl-4 pr-2 w-10">#</th>
                            <th
                              className="py-2.5 px-2.5 cursor-pointer hover:text-foreground select-none"
                              title="点击按 Apple Ads 官方搜索热度 SP 排序"
                              onClick={() =>
                                toggleColumnSort("asa_desc", "asa_asc")
                              }
                            >
                              🍏 实测词根 & 官方热度
                              {renderSortIcon("asa_desc", "asa_asc")}
                            </th>
                            <th
                              className="py-2.5 px-2.5 w-28 cursor-pointer hover:text-foreground select-none"
                              title="点击按 AI 胜率分双向排序"
                              onClick={() =>
                                toggleColumnSort("score_desc", "score_asc")
                              }
                            >
                              🧠 AI 胜率分
                              {renderSortIcon("score_desc", "score_asc")}
                            </th>
                            <th
                              className="py-2.5 px-2.5 cursor-pointer hover:text-foreground select-none"
                              title="点击按六维可跟进评分双向排序"
                              onClick={() =>
                                toggleColumnSort(
                                  "replicability_desc",
                                  "replicability_asc"
                                )
                              }
                            >
                              🧠 能不能跟 & 起量引擎
                              {renderSortIcon(
                                "replicability_desc",
                                "replicability_asc"
                              )}
                            </th>
                            <th
                              className="py-2.5 px-2.5 text-right cursor-pointer hover:text-foreground select-none"
                              title="点击切换按估算总月收入 / 纯订阅 MRR / 升序排序"
                              onClick={() => {
                                setActivePreset("custom");
                                setSort((prev) =>
                                  prev === "total_revenue_desc"
                                    ? "subscription_mrr_desc"
                                    : prev === "subscription_mrr_desc"
                                      ? "total_revenue_asc"
                                      : "total_revenue_desc"
                                );
                              }}
                            >
                              📐 估算总月收入
                              {sort === "subscription_mrr_desc" ? (
                                <span className="ml-0.5 text-[10px] text-emerald-500">
                                  (纯订↓)
                                </span>
                              ) : (
                                renderSortIcon(
                                  "total_revenue_desc",
                                  "total_revenue_asc"
                                )
                              )}
                            </th>
                            <th
                              className="py-2.5 px-2.5 text-right cursor-pointer hover:text-foreground select-none"
                              title="点击按中位评分数门槛双向排序"
                              onClick={() =>
                                toggleColumnSort(
                                  "median_ratings_asc",
                                  "median_ratings_desc"
                                )
                              }
                            >
                              🍏 中位评论
                              {sort === "median_ratings_asc" ? (
                                <ArrowUp className="inline size-3 text-emerald-500 ml-0.5" />
                              ) : sort === "median_ratings_desc" ? (
                                <ArrowDown className="inline size-3 text-emerald-500 ml-0.5" />
                              ) : null}
                            </th>
                            <th
                              className="py-2.5 px-2.5 text-center cursor-pointer hover:text-foreground select-none"
                              title="点击按 90 天克隆新包拥挤度双向排序"
                              onClick={() =>
                                toggleColumnSort("clones_asc", "clones_desc")
                              }
                            >
                              🍏 90天新包
                              {sort === "clones_asc" ? (
                                <ArrowUp className="inline size-3 text-emerald-500 ml-0.5" />
                              ) : sort === "clones_desc" ? (
                                <ArrowDown className="inline size-3 text-emerald-500 ml-0.5" />
                              ) : null}
                            </th>
                            <th className="py-2.5 px-2.5">🍏 缺失语系</th>
                            <th className="py-2.5 px-2.5">
                              🍏 榜首基准 / 命中竞品
                            </th>
                            <th className="py-2.5 pl-2 pr-4 text-right">
                              投研动作
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {items.map((item, idx) => {
                            const isPending =
                              item.stage !== "DONE" &&
                              item.stage !== "SKIPPED_LOW_SIGNAL";
                            const score = Number(item.opportunity_score || 0);
                            const sigs: string[] = item.signal_types || [];
                            const clones = Number(
                              item.clone_stampede_count || 0
                            );
                            const top1 = (item.top_competitors || [])[0];
                            const matchedComp = item.matched_competitor || null;
                            const mrrEst = item.market_estimate;
                            const inPk = comparedTrackKeywords.includes(
                              item.keyword
                            );

                            return (
                              <tr
                                key={item.keyword}
                                onClick={() =>
                                  openDetail(item.keyword, "competitors")
                                }
                                className="group cursor-pointer transition-colors hover:bg-accent/45"
                              >
                                <td className="py-2.5 pl-4 pr-2 font-mono text-[11px] text-muted-foreground tabular-nums">
                                  {idx + 1}
                                </td>

                                <td className="py-2.5 px-2.5 max-w-[250px]">
                                  <div className="flex items-center gap-1.5">
                                    {item.depth >= 1 ? (
                                      <Badge
                                        variant="blue"
                                        className="px-1 py-0 text-[9.5px]"
                                      >
                                        长尾
                                      </Badge>
                                    ) : null}
                                    <span className="truncate font-semibold text-foreground group-hover:text-blue-600 dark:group-hover:text-blue-400">
                                      {item.keyword}
                                    </span>
                                    {item.asa_popularity !== null &&
                                    item.asa_popularity !== undefined ? (
                                      <MetricAuditTooltip
                                        audit={buildAsaAudit(item)}
                                      >
                                        <Badge
                                          variant="emerald"
                                          className="px-1.5 py-0 font-mono text-[9.5px] shrink-0"
                                        >
                                          🍏SP {item.asa_popularity}
                                        </Badge>
                                      </MetricAuditTooltip>
                                    ) : null}
                                  </div>
                                  <div className="truncate text-[10.5px] text-muted-foreground">
                                    {item.category}
                                    {item.pain_target_count > 0
                                      ? ` · ${item.pain_target_count}款痛点靶子`
                                      : ""}
                                  </div>
                                </td>

                                <td className="py-2.5 px-2.5">
                                  <MetricAuditTooltip
                                    audit={buildWinScoreAudit(item)}
                                  >
                                    <div className="flex items-center gap-2">
                                      <span
                                        className={cn(
                                          "inline-flex w-10 justify-center rounded border px-1 py-0.5 font-mono text-[11px] font-bold tabular-nums",
                                          scoreColorClass(score, isPending)
                                        )}
                                      >
                                        {isPending ? "--" : score.toFixed(1)}
                                      </span>
                                      <div className="w-12 hidden sm:block">
                                        <Progress
                                          value={score}
                                          max={100}
                                          indicatorClassName={
                                            score >= 70
                                              ? "bg-emerald-500"
                                              : score >= 55
                                                ? "bg-blue-500"
                                                : "bg-muted-foreground"
                                          }
                                        />
                                      </div>
                                    </div>
                                  </MetricAuditTooltip>
                                </td>

                                <td className="py-2.5 px-2.5">
                                  <div className="flex flex-wrap items-center gap-1">
                                    {!isPending && item.replicability ? (
                                      <ReplicabilityBadge
                                        replicability={item.replicability}
                                        compact
                                      />
                                    ) : null}
                                    {!isPending &&
                                    item.replicability?.dominant_engine ? (
                                      <MetricAuditTooltip
                                        audit={buildReplicabilityAudit(item)}
                                      >
                                        <Badge
                                          variant="outline"
                                          className="px-1.5 py-0 text-[10px]"
                                        >
                                          {
                                            item.replicability.dominant_engine
                                              .shortLabel
                                          }{" "}
                                          ~
                                          {
                                            item.replicability.dominant_engine
                                              .pct
                                          }
                                          %
                                        </Badge>
                                      </MetricAuditTooltip>
                                    ) : null}
                                    {sigs.slice(0, 2).map((k) => {
                                      const meta = SIGNAL_META[k] || {
                                        text: k,
                                        variant: "secondary" as const,
                                      };
                                      return (
                                        <MetricAuditTooltip
                                          key={k}
                                          audit={buildSignalAudit(k, item)}
                                        >
                                          <Badge
                                            variant={meta.variant}
                                            className="px-1.5 py-0 text-[10px]"
                                          >
                                            {meta.text}
                                          </Badge>
                                        </MetricAuditTooltip>
                                      );
                                    })}
                                  </div>
                                </td>

                                <td className="py-2.5 px-2.5 text-right font-mono tabular-nums">
                                  <MetricAuditTooltip
                                    audit={buildMrrAudit(item)}
                                  >
                                    {mrrEst &&
                                    mrrEst.total_monthly_revenue_mid > 0 ? (
                                      <div className="text-right">
                                        <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                                          {formatCompactUsd(
                                            mrrEst.total_monthly_revenue_low
                                          )}
                                          –
                                          {formatCompactUsd(
                                            mrrEst.total_monthly_revenue_high
                                          )}
                                        </div>
                                        <div className="text-[10px] text-muted-foreground">
                                          {mrrEst.subscription_mrr_mid > 0
                                            ? `订 ${formatCompactUsd(mrrEst.subscription_mrr_mid)} · `
                                            : "买断 · "}
                                          {formatCompactCount(
                                            mrrEst.monthly_downloads_mid
                                          )}{" "}
                                          下载/月
                                        </div>
                                      </div>
                                    ) : (
                                      <span className="text-[11px] text-muted-foreground">
                                        {mrrEst?.monthly_downloads_mid > 0
                                          ? `${formatCompactCount(mrrEst.monthly_downloads_mid)} 下载/月`
                                          : "-"}
                                      </span>
                                    )}
                                  </MetricAuditTooltip>
                                </td>

                                <td className="py-2.5 px-2.5 text-right font-mono text-[11.5px] tabular-nums">
                                  <MetricAuditTooltip
                                    audit={{
                                      title: `Top-20 中位评分数：${formatCompactCount(item.median_rating_count || 0)}`,
                                      tier: "official",
                                      confidence: "high",
                                      confidenceReason:
                                        "直接取自 Apple L2 搜索 Top-20 竞品在 L3 iTunes Lookup 返回的 userRatingCount 中位数。",
                                      source:
                                        "Apple iTunes Search + Lookup (US)",
                                      formula: "median(Top-20 rating_count)",
                                      caveat:
                                        "反映历史累积规模，不等于近 30 天新增活跃度。",
                                      verifyLinks: [
                                        {
                                          label: "核对 Apple Search JSON",
                                          href: `https://itunes.apple.com/search?term=${encodeURIComponent(item.keyword)}&country=us&entity=software&limit=20`,
                                        },
                                      ],
                                      howItWorksHash: "pipeline-L3",
                                    }}
                                  >
                                    <span>
                                      {formatCompactCount(
                                        item.median_rating_count || 0
                                      )}
                                    </span>
                                  </MetricAuditTooltip>
                                </td>

                                <td className="py-2.5 px-2.5 text-center font-mono text-[11px] tabular-nums">
                                  <MetricAuditTooltip
                                    audit={{
                                      title: `近 90 天跟风克隆新包：${clones} 款`,
                                      tier: "official",
                                      confidence: "high",
                                      confidenceReason:
                                        "按 Apple L3 官方上架日期（releaseDate）统计搜索结果中近 90 天上架的低评新包数量。",
                                      source:
                                        "Apple L2 Search + L3 releaseDate",
                                      formula:
                                        "<3 安全区 · 3–4 温和区(-6分) · ≥5 踩踏红海(-14分)",
                                      caveat:
                                        "若大厂近期密集推出新包也会计入新包数。",
                                      howItWorksHash: "win-score",
                                    }}
                                  >
                                    <span
                                      className={cn(
                                        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium",
                                        clones < 3
                                          ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                          : clones <= 4
                                            ? "bg-amber-500/10 text-amber-700 dark:text-amber-300"
                                            : "bg-rose-500/10 text-rose-700 dark:text-rose-300"
                                      )}
                                    >
                                      {clones < 3
                                        ? `安全 (${clones})`
                                        : clones <= 4
                                          ? `温和 (${clones})`
                                          : `拥挤 (${clones})`}
                                    </span>
                                  </MetricAuditTooltip>
                                </td>

                                <td className="py-2.5 px-2.5 font-mono text-[11px] text-muted-foreground">
                                  {(item.missing_locales_hint || []).length > 0
                                    ? item.missing_locales_hint
                                        .slice(0, 4)
                                        .join(" · ")
                                    : "齐全"}
                                </td>

                                <td
                                  className="py-2.5 px-2.5 max-w-[195px]"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <div className="space-y-1">
                                    {matchedComp ? (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setActiveMoverApp(matchedComp)
                                        }
                                        title={`点击查看命中竞品 #${matchedComp.rank} ${matchedComp.name} 的 360° 拆解`}
                                        className="flex w-full items-center gap-1.5 rounded border border-blue-500/35 bg-blue-500/10 px-1.5 py-0.5 text-left text-[10.5px] font-medium text-blue-700 hover:bg-blue-500/20 dark:text-blue-300 cursor-pointer"
                                      >
                                        <span className="shrink-0 font-mono font-bold">
                                          🎯#{matchedComp.rank}
                                        </span>
                                        <span className="truncate">
                                          {matchedComp.name}
                                        </span>
                                      </button>
                                    ) : null}
                                    {top1 &&
                                    (!matchedComp ||
                                      matchedComp.app_id !== top1.app_id) ? (
                                      <button
                                        type="button"
                                        onClick={() => setActiveMoverApp(top1)}
                                        title={`点击直接查看榜首 ${top1.name} 的 360° 应用拆解`}
                                        className="flex w-full items-center gap-1.5 min-w-0 rounded px-1 py-0.5 text-left hover:bg-muted/80 cursor-pointer"
                                      >
                                        {top1.icon_url_100 ? (
                                          <img
                                            src={top1.icon_url_100}
                                            loading="lazy"
                                            alt=""
                                            className="size-4.5 shrink-0 rounded border border-border/60 object-cover"
                                          />
                                        ) : null}
                                        <span className="truncate text-[11px]">
                                          {top1.name}
                                        </span>
                                        <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground tabular-nums">
                                          {top1.rating ?? "-"}★
                                        </span>
                                      </button>
                                    ) : !top1 ? (
                                      <span className="text-muted-foreground">
                                        -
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
                                      variant={inPk ? "secondary" : "ghost"}
                                      size="xs"
                                      title="加入赛道同屏 PK 对比篮 (最多 4 条)"
                                      onClick={() => toggleCompareTrack(item)}
                                    >
                                      <Scale
                                        className={cn(
                                          "size-3",
                                          inPk
                                            ? "text-emerald-600 dark:text-emerald-400"
                                            : "text-muted-foreground"
                                        )}
                                      />
                                      {inPk ? "已PK" : "PK"}
                                    </Button>
                                    <Button
                                      variant={
                                        shortlistKeywords.includes(item.keyword)
                                          ? "default"
                                          : "ghost"
                                      }
                                      size="xs"
                                      title="加入/移出投委会立项组合沙盘"
                                      onClick={() =>
                                        toggleShortlist(item.keyword)
                                      }
                                    >
                                      <Star
                                        className={cn(
                                          "size-3",
                                          shortlistKeywords.includes(
                                            item.keyword
                                          )
                                            ? "fill-current"
                                            : "text-amber-500"
                                        )}
                                      />
                                      {shortlistKeywords.includes(item.keyword)
                                        ? "已入池"
                                        : "入池"}
                                    </Button>
                                    <Button
                                      variant="outline"
                                      size="xs"
                                      onClick={() =>
                                        copyToClipboard(
                                          item.cursor_brief_preview || ""
                                        ).then(() =>
                                          toast.success(
                                            `已复制「${item.keyword}」立项规格书`
                                          )
                                        )
                                      }
                                    >
                                      立项包
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="xs"
                                      title="打开独立深度报告与估值模拟器"
                                      onClick={() =>
                                        navigate({
                                          to: "/opportunity/$keyword",
                                          params: { keyword: item.keyword },
                                        })
                                      }
                                    >
                                      <ArrowUpRight className="size-3.5" />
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
                ) : (
                  /* ============================================================
                   * VIEW 2: VISUAL OPPORTUNITY CARDS GRID
                   * ============================================================ */
                  <section className="grid grid-cols-1 gap-3.5 xl:grid-cols-2 2xl:grid-cols-3">
                    {items.map((item) => {
                      const isPending =
                        item.stage !== "DONE" &&
                        item.stage !== "SKIPPED_LOW_SIGNAL";
                      const score = Number(item.opportunity_score || 0);
                      const bd = item.score_breakdown || {};
                      const sigs: string[] = item.signal_types || [];
                      const pq = item.featured_pain_quote;
                      const clones = Number(item.clone_stampede_count || 0);
                      const inPk = comparedTrackKeywords.includes(item.keyword);

                      return (
                        <Card
                          key={item.keyword}
                          className="flex flex-col justify-between transition-colors hover:border-foreground/25"
                        >
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() =>
                              openDetail(item.keyword, "competitors")
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                openDetail(item.keyword, "competitors");
                              }
                            }}
                            className="cursor-pointer outline-none"
                          >
                            <CardHeader className="pb-3">
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0 space-y-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {item.depth >= 1 ? (
                                      <Badge
                                        variant="blue"
                                        className="px-1.5 py-0 text-[10px]"
                                      >
                                        长尾
                                      </Badge>
                                    ) : null}
                                    <h2 className="truncate text-[15px] font-semibold tracking-tight">
                                      {item.keyword}
                                    </h2>
                                    {item.asa_popularity !== null &&
                                    item.asa_popularity !== undefined ? (
                                      <Badge
                                        variant="emerald"
                                        title="🍏 100% 采自 Apple Ads 官方接口精确搜索热度"
                                        className="px-1.5 py-0 font-mono text-[10px]"
                                      >
                                        🍏 官方SP {item.asa_popularity}
                                      </Badge>
                                    ) : null}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted-foreground tabular-nums">
                                    <span>{item.category}</span>
                                    <span>·</span>
                                    <span>
                                      中位评论 {item.median_rating_count || 0}
                                    </span>
                                    <span>·</span>
                                    <span>90天克隆 {clones}</span>
                                    {(item.missing_locales_hint || []).length >
                                    0 ? (
                                      <>
                                        <span>·</span>
                                        <span>
                                          缺{" "}
                                          {item.missing_locales_hint
                                            .slice(0, 3)
                                            .join("/")}
                                        </span>
                                      </>
                                    ) : null}
                                  </div>
                                </div>

                                <MetricAuditTooltip
                                  audit={buildWinScoreAudit(item)}
                                >
                                  <div
                                    className={cn(
                                      "flex shrink-0 flex-col items-center justify-center rounded-lg border px-2.5 py-1 min-w-[54px]",
                                      scoreColorClass(score, isPending)
                                    )}
                                  >
                                    <span className="font-mono text-base font-bold leading-none tabular-nums">
                                      {isPending ? "--" : score.toFixed(1)}
                                    </span>
                                    <span className="mt-0.5 text-[10px] opacity-80">
                                      {isPending ? "待扫" : "胜率分"}
                                    </span>
                                  </div>
                                </MetricAuditTooltip>
                              </div>

                              {(!isPending ||
                                sigs.length > 0 ||
                                item.market_estimate
                                  ?.total_monthly_revenue_mid > 0 ||
                                item.market_estimate?.monthly_downloads_mid >
                                  0) ? (
                                <div className="flex flex-wrap gap-1.5 pt-1">
                                  {!isPending && item.replicability ? (
                                    <ReplicabilityBadge
                                      replicability={item.replicability}
                                      compact
                                    />
                                  ) : null}
                                  {!isPending &&
                                  item.replicability?.dominant_engine ? (
                                    <MetricAuditTooltip
                                      audit={buildReplicabilityAudit(item)}
                                    >
                                      <Badge variant="outline">
                                        🧠{" "}
                                        {
                                          item.replicability.dominant_engine
                                            .label
                                        }{" "}
                                        ~
                                        {item.replicability.dominant_engine.pct}
                                        %
                                      </Badge>
                                    </MetricAuditTooltip>
                                  ) : null}
                                  {sigs.map((k) => {
                                    const meta = SIGNAL_META[k] || {
                                      text: k,
                                      variant: "secondary" as const,
                                    };
                                    return (
                                      <MetricAuditTooltip
                                        key={k}
                                        audit={buildSignalAudit(k, item)}
                                      >
                                        <Badge variant={meta.variant}>
                                          {meta.text}
                                        </Badge>
                                      </MetricAuditTooltip>
                                    );
                                  })}
                                  {item.market_estimate &&
                                  item.market_estimate
                                    .total_monthly_revenue_mid > 0 ? (
                                    <MetricAuditTooltip
                                      audit={buildMrrAudit(item)}
                                    >
                                      <Badge
                                        variant="amber"
                                        className="font-mono tabular-nums"
                                      >
                                        📐 估算总月入:{" "}
                                        {formatCompactUsd(
                                          item.market_estimate
                                            .total_monthly_revenue_low
                                        )}
                                        –
                                        {formatCompactUsd(
                                          item.market_estimate
                                            .total_monthly_revenue_high
                                        )}
                                        /月
                                      </Badge>
                                    </MetricAuditTooltip>
                                  ) : item.market_estimate &&
                                    item.market_estimate.monthly_downloads_mid >
                                      0 ? (
                                    <MetricAuditTooltip
                                      audit={buildMrrAudit(item)}
                                    >
                                      <Badge
                                        variant="secondary"
                                        className="font-mono tabular-nums"
                                      >
                                        📐 估算下载:{" "}
                                        {formatCompactCount(
                                          item.market_estimate
                                            .monthly_downloads_low
                                        )}
                                        –
                                        {formatCompactCount(
                                          item.market_estimate
                                            .monthly_downloads_high
                                        )}
                                      </Badge>
                                    </MetricAuditTooltip>
                                  ) : null}
                                </div>
                              ) : null}
                            </CardHeader>

                            <CardContent className="space-y-3">
                              {!isPending ? (
                                <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                                  <div className="space-y-1">
                                    <div className="flex justify-between text-[11px] text-muted-foreground">
                                      <span>真实需求</span>
                                      <span className="font-mono font-medium text-foreground tabular-nums">
                                        {bd.demand_25 ?? 0}/25
                                      </span>
                                    </div>
                                    <Progress
                                      ariaLabel="真实需求评分"
                                      value={Number(bd.demand_25 || 0)}
                                      max={25}
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <div className="flex justify-between text-[11px] text-muted-foreground">
                                      <span>老品痛点</span>
                                      <span className="font-mono font-medium text-foreground tabular-nums">
                                        {bd.pain_gap_30 ?? 0}/30
                                      </span>
                                    </div>
                                    <Progress
                                      ariaLabel="老品痛点评分"
                                      value={Number(bd.pain_gap_30 || 0)}
                                      max={30}
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <div className="flex justify-between text-[11px] text-muted-foreground">
                                      <span>套利红利</span>
                                      <span className="font-mono font-medium text-foreground tabular-nums">
                                        {bd.competition_arbitrage_25 ?? 0}/25
                                      </span>
                                    </div>
                                    <Progress
                                      ariaLabel="套利红利评分"
                                      value={Number(
                                        bd.competition_arbitrage_25 || 0
                                      )}
                                      max={25}
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <div className="flex justify-between text-[11px] text-muted-foreground">
                                      <span>交付安全</span>
                                      <span className="font-mono font-medium text-foreground tabular-nums">
                                        {bd.execution_safety_20 ?? 0}/20
                                      </span>
                                    </div>
                                    <Progress
                                      ariaLabel="交付安全评分"
                                      value={Number(
                                        bd.execution_safety_20 || 0
                                      )}
                                      max={20}
                                    />
                                  </div>
                                </div>
                              ) : null}

                              {(item.top_competitors || []).length > 0 ? (
                                <div className="divide-y divide-border/60 rounded-lg border border-border/70 bg-muted/30">
                                  {item.top_competitors
                                    .slice(0, 3)
                                    .map((c: any) => {
                                      const prices = (c.iap_tiers || [])
                                        .slice(0, 2)
                                        .map((t: any) => t.price)
                                        .join("/");
                                      return (
                                        <div
                                          key={c.app_id}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setActiveMoverApp(c);
                                          }}
                                          title="点击直接查看该竞品 360° 详情弹窗"
                                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs hover:bg-accent/60 cursor-pointer"
                                        >
                                          <div className="flex items-center gap-2 min-w-0">
                                            {c.icon_url_100 ? (
                                              <img
                                                src={c.icon_url_100}
                                                loading="lazy"
                                                alt=""
                                                className="size-5 shrink-0 rounded border border-border/60 object-cover"
                                              />
                                            ) : null}
                                            <span className="truncate font-medium">
                                              #{c.rank}{" "}
                                              {c.is_rising_star ? "🚀 " : ""}
                                              {c.name}
                                            </span>
                                          </div>
                                          <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                                            {c.rating ?? "-"}★ (
                                            {c.rating_count || 0})
                                            {prices ? ` · ${prices}` : ""}
                                          </span>
                                        </div>
                                      );
                                    })}
                                </div>
                              ) : null}

                              {pq ? (
                                <div className="rounded-lg border border-rose-500/20 bg-rose-500/5 px-2.5 py-2 text-[11.5px] leading-relaxed text-muted-foreground">
                                  <strong className="text-rose-600 dark:text-rose-400">
                                    {pq.app_name} ({pq.rating}★)：
                                  </strong>
                                  “{String(pq.body || "").slice(0, 115)}”
                                </div>
                              ) : null}
                            </CardContent>
                          </div>

                          <CardFooter className="bg-muted/20">
                            <Button
                              variant="outline"
                              size="sm"
                              className="flex-1"
                              onClick={() =>
                                openDetail(item.keyword, "competitors")
                              }
                            >
                              全维解剖
                            </Button>
                            <Button
                              variant={inPk ? "secondary" : "outline"}
                              size="sm"
                              onClick={() => toggleCompareTrack(item)}
                              title="加入赛道 PK 对比台"
                            >
                              <Scale className="size-3.5 text-emerald-500" />
                              {inPk ? "已PK" : "PK"}
                            </Button>
                            <Button
                              variant={
                                shortlistKeywords.includes(item.keyword)
                                  ? "default"
                                  : "outline"
                              }
                              size="sm"
                              onClick={() => toggleShortlist(item.keyword)}
                            >
                              <Star
                                className={cn(
                                  "size-3.5",
                                  shortlistKeywords.includes(item.keyword)
                                    ? "fill-current"
                                    : "text-amber-500"
                                )}
                              />
                              {shortlistKeywords.includes(item.keyword)
                                ? "已入池"
                                : "入池"}
                            </Button>
                            <Button
                              size="sm"
                              className="flex-1"
                              onClick={async () => {
                                await copyToClipboard(
                                  item.cursor_brief_preview || ""
                                );
                                toast.success(
                                  `已复制「${item.keyword}」Cursor 立项上下文`
                                );
                              }}
                            >
                              <Copy className="size-3.5" />
                              复制立项包
                            </Button>
                            <ActionMenu
                              ariaLabel={`${item.keyword} 更多操作`}
                              items={[
                                {
                                  label: "打开独立深度估值报告页",
                                  icon: <ArrowUpRight className="size-3.5" />,
                                  onSelect: () =>
                                    navigate({
                                      to: "/opportunity/$keyword",
                                      params: { keyword: item.keyword },
                                    }),
                                },
                                {
                                  label: "复制独立分享链接",
                                  icon: <Share2 className="size-3.5" />,
                                  onSelect: async () => {
                                    const shareUrl = `${window.location.origin}/opportunity/${encodeURIComponent(item.keyword)}`;
                                    await copyToClipboard(shareUrl);
                                    toast.success(
                                      `已复制分享链接：${shareUrl}`
                                    );
                                  },
                                },
                                "separator",
                                {
                                  label: "查看 AI 差评根因聚类",
                                  onSelect: () =>
                                    openDetail(item.keyword, "pain_clusters"),
                                },
                                {
                                  label: "查看 Cursor / IC 投资备忘录",
                                  onSelect: () =>
                                    openDetail(item.keyword, "brief"),
                                },
                                "separator",
                                {
                                  label: "⚡ 边缘深抓 L5 商店页+评论",
                                  icon: <Sparkles className="size-3.5" />,
                                  onSelect: () =>
                                    triggerScan({
                                      mode: "enrich_keyword",
                                      keyword: item.keyword,
                                    }),
                                },
                              ]}
                            />
                          </CardFooter>
                        </Card>
                      );
                    })}
                  </section>
                )}
              </>
            )}
          </div>
        </main>
      </div>

      {/* Right Slide-Over Venture Dossier Sheet */}
      <Sheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        title={
          activeDetail
            ? `${activeDetail.keyword} · ${Number(activeDetail.opportunity_score || 0).toFixed(1)}分`
            : "赛道全维解剖"
        }
        subtitle={
          activeDetail
            ? `${activeDetail.category} · ${(activeDetail.competitors || []).length} 款真机竞品 · ${(activeDetail.all_pain_quotes || []).length} 条差评样本`
            : undefined
        }
        headerActions={
          <div className="flex items-center gap-1.5">
            {activeDetail?.keyword ? (
              <Button
                variant={
                  shortlistKeywords.includes(activeDetail.keyword)
                    ? "default"
                    : "outline"
                }
                size="sm"
                onClick={() => toggleShortlist(activeDetail.keyword)}
              >
                <Star
                  className={cn(
                    "size-3.5",
                    shortlistKeywords.includes(activeDetail.keyword)
                      ? "fill-current"
                      : "text-amber-500"
                  )}
                />
                {shortlistKeywords.includes(activeDetail.keyword)
                  ? "已入组合池"
                  : "入组合池"}
              </Button>
            ) : null}
            {activeIcMemo ? (
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  await copyToClipboard(activeIcMemo);
                  toast.success(
                    `已复制「${activeDetail.keyword}」IC 投资尽调备忘录`
                  );
                }}
              >
                IC 备忘录
              </Button>
            ) : null}
            <Button
              size="sm"
              onClick={async () => {
                if (activeDetail?.cursor_context_markdown) {
                  await copyToClipboard(activeDetail.cursor_context_markdown);
                  toast.success(`已复制「${activeDetail.keyword}」完整立项包`);
                }
              }}
            >
              <Copy className="size-3.5" />
              复制立项包
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SegmentedTabs
              ariaLabel="解剖详情页签"
              items={SHEET_TABS}
              value={sheetTab}
              onValueChange={setSheetTab}
            />
            <div className="flex flex-wrap items-center gap-2">
              {activeDetail?.keyword ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSheetOpen(false);
                    navigate({
                      to: "/opportunity/$keyword",
                      params: { keyword: activeDetail.keyword },
                    });
                  }}
                >
                  估值与深度报告
                  <ArrowUpRight className="size-3.5" />
                </Button>
              ) : null}
              <Button
                variant="outline"
                size="sm"
                loading={enriching}
                onClick={enrichActiveKeyword}
              >
                <Sparkles className="size-3.5" />
                边缘深抓 L5
              </Button>
            </div>
          </div>

          {activeDetail?.replicability && !loadingDetail ? (
            <TrackReplicabilityBanner
              replicability={activeDetail.replicability}
            />
          ) : null}

          {activeVentureThesis && !loadingDetail ? (
            <div className="grid grid-cols-3 gap-2.5 rounded-xl border border-amber-500/25 bg-amber-500/[0.04] p-3 text-xs">
              <div>
                <div className="flex items-center gap-1 text-[10.5px] text-muted-foreground">
                  <span>📐 8% 份额估算 ARR</span>
                </div>
                <div className="font-mono text-sm font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {formatCompactUsd(
                    activeVentureThesis.scenarios[1].net_arr_usd
                  )}
                  /年
                </div>
              </div>
              <div>
                <div className="text-[10.5px] text-muted-foreground">
                  📐 预估退出估值 (4.2x)
                </div>
                <div className="font-mono text-sm font-bold tabular-nums">
                  {formatCompactUsd(
                    activeVentureThesis.scenarios[1].exit_valuation_usd
                  )}
                </div>
              </div>
              <div>
                <div className="text-[10.5px] text-muted-foreground">
                  📐 测算最高点击出价 (CPT)
                </div>
                <div className="font-mono text-sm font-bold tabular-nums">
                  ${activeVentureThesis.unit_economics.max_asa_cpt_usd} / tap
                </div>
              </div>
            </div>
          ) : null}

          {loadingDetail || !activeDetail ? (
            <div className="flex items-center justify-center py-16 text-muted-foreground">
              <Loader2 className="size-6 animate-spin" />
            </div>
          ) : sheetTab === "arena" ? (
            <TrackArenaPanel
              keyword={activeDetail.keyword}
              onOpenAppTrajectory={(app) => setActiveMoverApp(app)}
            />
          ) : sheetTab === "blueprint" ? (
            <ExecutionBlueprintPanel
              detail={activeDetail}
              thesis={activeVentureThesis}
              painClusters={activePainClusters}
            />
          ) : sheetTab === "competitors" ? (
            <div className="space-y-3.5">
              {(activeDetail.competitors || []).map((c: any) => {
                const iaps =
                  (c.iap_tiers || [])
                    .map((t: any) => `${t.title}: ${t.price}`)
                    .join(" · ") ||
                  (c.has_iap_badge ? "含内购" : "免费/无内购");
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
                    <CardContent className="p-4 space-y-3">
                      <div className="flex items-start gap-3">
                        {c.icon_url_100 ? (
                          <img
                            src={c.icon_url_100}
                            loading="lazy"
                            alt=""
                            className="size-12 shrink-0 rounded-xl border border-border object-cover"
                          />
                        ) : null}
                        <div className="min-w-0 flex-1 space-y-1">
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
                                  className="inline-flex items-center gap-1 text-sm font-semibold text-blue-600 hover:underline dark:text-blue-400"
                                >
                                  {c.name}
                                  <ExternalLink className="size-3" />
                                </a>
                              ) : (
                                <strong className="text-sm">{c.name}</strong>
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
                              onClick={() => setActiveMoverApp(c)}
                              title="打开 360° 评分数、榜单排名、内购与发版双轴趋势图"
                            >
                              <Activity className="size-3 text-emerald-500" />
                              360°曲线 & 发版
                            </Button>
                          </div>
                          {c.subtitle ? (
                            <div className="text-xs font-medium text-foreground/85">
                              {c.subtitle}
                            </div>
                          ) : null}
                          <div className="text-[11px] text-muted-foreground">
                            作者：{c.seller_name} · v{c.version || "?"} ·{" "}
                            {c.file_size_mb || "-"} · iOS{" "}
                            {c.minimum_os_version || "?"}+ · 上线{" "}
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
                        </div>
                      </div>

                      {c.growth_attribution ? (
                        <CompetitorGrowthStrip
                          attribution={c.growth_attribution}
                        />
                      ) : null}

                      {c.rating_histogram ? (
                        <RatingHistogram histogram={c.rating_histogram} />
                      ) : null}

                      {(c.screenshot_urls || []).length > 0 ? (
                        <div className="flex gap-2 overflow-x-auto pb-1">
                          {c.screenshot_urls
                            .slice(0, 7)
                            .map((u: string, i: number) => (
                              <a
                                key={i}
                                href={u}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="shrink-0"
                              >
                                <img
                                  src={u}
                                  loading="lazy"
                                  alt={`${c.name} screenshot ${i + 1}`}
                                  className="h-44 w-auto rounded-lg border border-border object-cover"
                                />
                              </a>
                            ))}
                        </div>
                      ) : null}

                      {uniqueSibs.length > 0 ? (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-medium text-muted-foreground">
                            同厂旗下产品矩阵 ({uniqueSibs.length} 款 · 点击查看 360° 详情)：
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {uniqueSibs.slice(0, 8).map((s: any) => (
                              <span
                                key={s.app_id}
                                className="inline-flex items-center rounded-md border border-border bg-background text-[11px] transition-colors hover:bg-accent"
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    setActiveMoverApp({
                                      ...s,
                                      seller_name:
                                        s.seller_name || c.seller_name,
                                    })
                                  }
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
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          ) : sheetTab === "pain_clusters" ? (
            <div className="space-y-4">
              {activePainClusters.length > 0 ? (
                <div className="space-y-2.5">
                  {activePainClusters.map((cl: any) => (
                    <Card key={cl.id}>
                      <CardContent className="p-3.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <Badge variant={cl.badgeVariant}>{cl.label}</Badge>
                          <span className="font-mono text-xs font-semibold tabular-nums">
                            {cl.count} 条吐槽 · 占比 {cl.share_pct}%
                          </span>
                        </div>
                        <p className="text-xs leading-relaxed text-foreground/90">
                          <strong>产品反切处方（The Wedge）：</strong>
                          {cl.wedge}
                        </p>
                        {cl.samples.map((s: any, i: number) => (
                          <div
                            key={i}
                            className="rounded border border-rose-500/20 bg-rose-500/5 px-2.5 py-1.5 text-[11px] text-muted-foreground"
                          >
                            <strong className="text-rose-600 dark:text-rose-400">
                              {s.app_name} ({s.rating}★)：
                            </strong>
                            “{String(s.body || "").slice(0, 160)}”
                          </div>
                        ))}
                      </CardContent>
                    </Card>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  暂无 1–2 星差评样本，可点击右上角「边缘深抓 L5」立即补齐。
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap justify-end gap-2">
                {activeIcMemo ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const blob = new Blob([activeIcMemo], {
                        type: "text/markdown;charset=utf-8",
                      });
                      const u = URL.createObjectURL(blob);
                      const a = document.createElement("a");
                      a.href = u;
                      a.download = `ic-memo-${activeDetail.keyword.replace(/\s+/g, "-")}.md`;
                      a.click();
                      URL.revokeObjectURL(u);
                    }}
                  >
                    <Download className="size-3.5" />
                    下载 IC 投资备忘录 (.md)
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  onClick={() => {
                    const blob = new Blob(
                      [activeDetail.cursor_context_markdown || ""],
                      { type: "text/markdown;charset=utf-8" }
                    );
                    const u = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = u;
                    a.download = `cursor-spec-${activeDetail.keyword.replace(/\s+/g, "-")}.md`;
                    a.click();
                    URL.revokeObjectURL(u);
                  }}
                >
                  <Download className="size-3.5" />
                  下载 Cursor 立项规格书 (.md)
                </Button>
              </div>
              <pre className="overflow-x-auto rounded-lg border border-border bg-muted/40 p-3.5 font-mono text-xs leading-relaxed whitespace-pre-wrap">
                {activeDetail.cursor_context_markdown}
              </pre>
            </div>
          )}
        </div>
      </Sheet>

      {/* Side-by-Side PK Comparison Floating Dock & Matrix Modal */}
      <PkCompareFloatingDock
        comparedTracks={comparedTrackObjects}
        comparedApps={comparedApps}
        onOpenModal={(m) => {
          setPkMode(m);
          setPkModalOpen(true);
        }}
        onClearAll={() => {
          setComparedTrackKeywords([]);
          setComparedApps([]);
          try {
            window.localStorage.removeItem("shipfast_pk_tracks_v1");
            window.localStorage.removeItem("shipfast_pk_apps_v1");
          } catch {
            // ignore
          }
        }}
      />

      <PkCompareDialog
        open={pkModalOpen}
        onOpenChange={setPkModalOpen}
        mode={pkMode}
        onModeChange={setPkMode}
        comparedTracks={comparedTrackObjects}
        onRemoveTrack={(kw) => {
          setComparedTrackKeywords((prev) => {
            const next = prev.filter((k) => k !== kw);
            try {
              window.localStorage.setItem(
                "shipfast_pk_tracks_v1",
                JSON.stringify(next)
              );
            } catch {
              // ignore
            }
            return next;
          });
        }}
        onClearTracks={() => {
          setComparedTrackKeywords([]);
          try {
            window.localStorage.removeItem("shipfast_pk_tracks_v1");
          } catch {
            // ignore
          }
        }}
        comparedApps={comparedApps}
        onRemoveApp={(aid) => {
          setComparedApps((prev) => {
            const next = prev.filter((a) => String(a.app_id) !== String(aid));
            try {
              window.localStorage.setItem(
                "shipfast_pk_apps_v1",
                JSON.stringify(next)
              );
            } catch {
              // ignore
            }
            return next;
          });
        }}
        onClearApps={() => {
          setComparedApps([]);
          try {
            window.localStorage.removeItem("shipfast_pk_apps_v1");
          } catch {
            // ignore
          }
        }}
        shortlistKeywords={shortlistKeywords}
        onToggleShortlist={toggleShortlist}
        onOpenTrackDossier={(kw) => openDetail(kw, "competitors")}
        onOpenStandaloneTrack={(kw) =>
          navigate({ to: "/opportunity/$keyword", params: { keyword: kw } })
        }
        onOpenAppModal={(app) => setActiveMoverApp(app)}
      />

      {/* 360° Single-App Intelligence & Dual-Axis Trajectory Modal */}
      <AppTrajectoryDialog
        open={Boolean(activeMoverApp)}
        onOpenChange={(isOpen) => {
          if (!isOpen) setActiveMoverApp(null);
        }}
        initialApp={activeMoverApp}
        authHeaders={authHeaders}
        onOpenKeywordDossier={(kw) => openDetail(kw, "competitors")}
        onOpenStandaloneReport={(kw) =>
          navigate({ to: "/opportunity/$keyword", params: { keyword: kw } })
        }
        onSelectSiblingApp={(sib) => setActiveMoverApp(sib)}
        onRequireAdminToken={() => setTokenModalOpen(true)}
        onAppRefreshed={() => {
          fetchStats();
          if (viewMode === "apps") fetchAppsDirectory(false);
          else if (viewMode === "movers") fetchMovers();
          else if (viewMode === "empires") fetchEmpires();
          if (sheetOpen && activeDetail?.keyword) {
            openDetail(activeDetail.keyword, sheetTab);
          }
        }}
      />

      {/* Cloud Write Token & Keyboard Shortcuts Modal */}
      <AdminTokenDialog
        open={tokenModalOpen}
        onOpenChange={setTokenModalOpen}
        onTokenSaved={(exists) => setHasAdminToken(exists)}
      />

      {/* Official Apple Ads (Search Popularity) Certificate Sync Modal */}
      <AsaSyncDialog
        open={asaModalOpen}
        onOpenChange={setAsaModalOpen}
        onSynced={() => {
          fetchStats();
          fetchOpportunities();
        }}
      />

      {/* Global ⌘K Command Palette (Tracks + All 5,614+ D1 Apps + Live Unindexed Apple App Store) */}
      <CommandPalette
        open={cmdOpen}
        onOpenChange={setCmdOpen}
        items={items}
        movers={moversData.items}
        acquisitions={acquisitionsData.items}
        onSelectOpportunity={(kw) => openDetail(kw, "arena")}
        onOpenStandalone={(kw) =>
          navigate({ to: "/opportunity/$keyword", params: { keyword: kw } })
        }
        onSelectAppTrajectory={(app) => setActiveMoverApp(app)}
        onSwitchView={setViewMode}
        onApplyPreset={applyPreset}
        onExportCsv={handleExportCsv}
      />
    </div>
  );
}
