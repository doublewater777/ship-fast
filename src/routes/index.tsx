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
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  BookOpen,
  Briefcase,
  Building2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Command,
  Copy,
  Cpu,
  Crosshair,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Flame,
  Gem,
  Globe2,
  KeyRound,
  LayoutGrid,
  Menu,
  PanelLeft,
  Radar,
  Radio,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Star,
  Table2,
  TrendingUp,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { AcquisitionsRadarView } from "@/components/acquisitions-radar-view";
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
  ProvenanceDot,
} from "@/components/data-provenance-badge";
import { EmpiresRadarView } from "@/components/empires-radar-view";
import { ExecutionBlueprintPanel } from "@/components/execution-blueprint-panel";
import {
  CompetitorGrowthStrip,
  ReplicabilityBadge,
  TrackReplicabilityBanner,
} from "@/components/growth-attribution-card";
import {
  MetricAuditTooltip,
  buildAsaAudit,
  buildMrrAudit,
  buildReplicabilityAudit,
  buildSignalAudit,
  buildWinScoreAudit,
} from "@/components/metric-audit-tooltip";
import { MoversRadarView } from "@/components/movers-radar-view";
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
import { ScoreRing } from "@/components/ui/score-ring";
import { Select } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Sheet } from "@/components/ui/sheet";
import { CardsSkeleton, Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { Slider } from "@/components/ui/slider";
import { SegmentedTabs } from "@/components/ui/tabs";
import {
  formatCompactCount,
  formatCompactUsd,
} from "@/lib/revenue-estimator.js";
import { cn } from "@/lib/utils";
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

const ALT_KEY_VIEW_ORDER: TerminalViewMode[] = [
  "table",
  "apps",
  "movers",
  "acquisitions",
  "empires",
  "portfolio",
  "cards",
];

const VIEW_META: Record<
  TerminalViewMode,
  { title: string; subtitle: string }
> = {
  table: {
    title: "赛道机会雷达",
    subtitle: "高胜率 iOS 订阅赛道筛选与实时估值矩阵",
  },
  cards: {
    title: "赛道机会雷达",
    subtitle: "全景卡片视图 · 四维评分与竞品痛点证据",
  },
  apps: {
    title: "全球真机应用总库",
    subtitle: "5,614+ 入库应用检索 + Apple 美区实时穿透",
  },
  movers: {
    title: "异动飙升监控",
    subtitle: "7–30 天评分增速、改价与差评雪崩巡航",
  },
  acquisitions: {
    title: "并购与截胡雷达",
    subtitle: "断更老牌现金牛折价收购与 ASA 品牌词截胡",
  },
  empires: {
    title: "矩阵工作室帝国榜",
    subtitle: "多包开发者营收聚合与可截胡软肋追踪",
  },
  portfolio: {
    title: "立项组合沙盘",
    subtitle: "孵化基金多包配置、回本周期与 MOIC 模拟",
  },
};

const SIGNAL_ITEMS = [
  { value: "ALL", label: "全部信号" },
  { value: "rising_velocity", label: "新秀黑马" },
  { value: "pain_gap", label: "痛点缝隙" },
  { value: "niche_keyword_gap", label: "长尾红利" },
  { value: "localization_arbitrage", label: "跨区套利" },
];

const SIGNAL_META: Record<
  string,
  { text: string; variant: "emerald" | "rose" | "blue" | "violet" | "secondary" }
> = {
  rising_velocity: { text: "新秀黑马", variant: "emerald" },
  pain_gap: { text: "痛点缝隙", variant: "rose" },
  niche_keyword_gap: { text: "长尾红利", variant: "blue" },
  localization_arbitrage: { text: "跨区套利", variant: "violet" },
};

const CROWDING_ITEMS = [
  { value: "all", label: "全部拥挤度" },
  { value: "safe_only", label: "安全区（90天新包 < 3）" },
  { value: "warning", label: "温和区（3–4 款）" },
  { value: "crowded", label: "踩踏红海（≥ 5 款）" },
];

const REPLICABILITY_ITEMS = [
  { value: "ALL", label: "全部研究优先级" },
  { value: "SA", label: "S+A 优先调研赛道" },
  { value: "S", label: "S级 · P0 优先调研" },
  { value: "B", label: "B级 · 需验证" },
  { value: "D", label: "D级 · 暂缓/高风险" },
];

const STAGE_ITEMS = [
  { value: "SCANNED", label: "已出分赛道 (DONE)" },
  { value: "SKIPPED", label: "低信号过滤词 (SKIPPED)" },
  { value: "PENDING", label: "待扫描队列" },
  { value: "ALL", label: "全部词库记录" },
];

const SORT_ITEMS = [
  { value: "score_desc", label: "胜率总分（高 → 低）" },
  { value: "score_asc", label: "胜率总分（低 → 高）" },
  { value: "replicability_desc", label: "可跟进评分（高 → 低）" },
  { value: "replicability_asc", label: "可跟进评分（低 → 高）" },
  { value: "asa_desc", label: "Apple 搜索热度 SP（高 → 低）" },
  { value: "asa_asc", label: "Apple 搜索热度 SP（低 → 高）" },
  { value: "total_revenue_desc", label: "估算总月收入（高 → 低）" },
  { value: "subscription_mrr_desc", label: "纯订阅 MRR（高 → 低）" },
  { value: "total_revenue_asc", label: "估算总月收入（低 → 高）" },
  { value: "downloads_desc", label: "估算月下载（高 → 低）" },
  { value: "rising_desc", label: "新秀黑马数与增速" },
  { value: "pain_desc", label: "痛点老品数（多 → 少）" },
  { value: "demand_desc", label: "近30天评论增速" },
  { value: "median_ratings_asc", label: "中位评论门槛（低 → 高）" },
  { value: "median_ratings_desc", label: "中位评论体量（高 → 低）" },
  { value: "clones_asc", label: "90天新包拥挤度（低 → 高）" },
  { value: "clones_desc", label: "90天新包拥挤度（高 → 低）" },
];

const MIN_MRR_ITEMS = [
  { value: "0", label: "不限月收入" },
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
  { value: "competitors", label: "竞品档案" },
  { value: "arena", label: "30天同屏攻防" },
  { value: "pain_clusters", label: "AI 差评聚类" },
  { value: "blueprint", label: "交付蓝图" },
  { value: "brief", label: "Cursor / IC 报告" },
];

const PRESET_CHIPS = [
  { id: "all", label: "全部赛道", icon: null },
  { id: "must_follow", label: "S/A 优先", icon: Sparkles },
  { id: "blue_ocean", label: "蓝海狙击", icon: Gem },
  { id: "cash_cow", label: "现金流 ≥$25k", icon: TrendingUp },
  { id: "pain_snipe", label: "老品痛点", icon: Flame },
  { id: "locale_arb", label: "跨区套利", icon: Globe2 },
] as const;

function extractDirectAppIdClient(raw: string): string | null {
  const s = String(raw || "").trim();
  if (!s) return null;
  const mUrl = s.match(
    /(?:apps\.apple\.com|itunes\.apple\.com)\/[^\s]*?\/id(\d{5,14})/i
  );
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

function RadarHomePage() {
  const navigate = useNavigate();
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const urlHydratedRef = useRef<boolean>(false);
  const rowRefs = useRef<Record<string, HTMLTableRowElement | null>>({});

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
  const [refreshingAll, setRefreshingAll] = useState(false);
  const [statsError, setStatsError] = useState<string>(
    initialData?.initError || ""
  );
  const [scanning, setScanning] = useState(false);

  // Responsive navigation & progressive disclosure states
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [categoriesOpen, setCategoriesOpen] = useState(true);
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const [provenanceOpen, setProvenanceOpen] = useState(false);
  const [showKeyHint, setShowKeyHint] = useState(true);

  const [cmdOpen, setCmdOpen] = useState(false);
  const [tokenModalOpen, setTokenModalOpen] = useState(false);
  const [hasAdminToken, setHasAdminToken] = useState(false);

  const [viewMode, setViewMode] = useState<TerminalViewMode>("table");
  const [tracksLayout, setTracksLayout] = useState<"table" | "cards">("table");
  const [activePreset, setActivePreset] = useState<string>("all");
  const [focusedRowIdx, setFocusedRowIdx] = useState<number>(-1);

  // Multi-App Studio Empires state
  const [empires, setEmpires] = useState<any[]>([]);
  const [loadingEmpires, setLoadingEmpires] = useState(false);

  // 7–30d Movers & Shakers + P2 3-Engine Anomaly Stream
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

  // Distressed Cash-Cow M&A & ASA Conquest Radar
  const [acqStrategy, setAcqStrategy] = useState<string>("all");
  const [acquisitionsData, setAcquisitionsData] = useState<{
    summary: any;
    items: any[];
  }>({ summary: null, items: [] });
  const [loadingAcquisitions, setLoadingAcquisitions] = useState(false);

  // Global App Explorer + Dual-Channel Omnibox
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

  // Persisted Venture Shortlist, Starred Watchlist Apps, and PK Compare Baskets
  const [shortlistKeywords, setShortlistKeywords] = useState<string[]>([]);
  const [starredAppIds, setStarredAppIds] = useState<string[]>([]);
  const [comparedTrackKeywords, setComparedTrackKeywords] = useState<string[]>(
    []
  );
  const [comparedApps, setComparedApps] = useState<any[]>([]);
  const [pkModalOpen, setPkModalOpen] = useState<boolean>(false);
  const [pkMode, setPkMode] = useState<"tracks" | "apps">("tracks");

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

  const directAppIdInQuery = useMemo(() => extractDirectAppIdClient(q), [q]);

  useEffect(() => {
    try {
      const savedTheme = window.localStorage.getItem("shipfast_theme_v1");
      if (
        savedTheme === "auto" ||
        savedTheme === "light" ||
        savedTheme === "dark"
      ) {
        setTheme(savedTheme);
      }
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

  const handleThemeChange = useCallback((nextTheme: string) => {
    setTheme(nextTheme);
    try {
      window.localStorage.setItem("shipfast_theme_v1", nextTheme);
    } catch {
      // ignore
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

  // Reset keyboard focus index when item set changes
  useEffect(() => {
    setFocusedRowIdx((prev) =>
      items.length === 0 ? -1 : prev >= items.length ? items.length - 1 : prev
    );
  }, [items.length]);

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

  // Track stepper index inside Dossier Sheet
  const activeDetailIndex = useMemo(() => {
    if (!activeDetail?.keyword) return -1;
    return items.findIndex((it) => it.keyword === activeDetail.keyword);
  }, [items, activeDetail?.keyword]);

  const stepActiveDetail = useCallback(
    (delta: -1 | 1) => {
      if (!items.length || activeDetailIndex < 0) return;
      const nextIdx = activeDetailIndex + delta;
      if (nextIdx < 0 || nextIdx >= items.length) return;
      const target = items[nextIdx];
      if (target?.keyword) {
        setFocusedRowIdx(nextIdx);
        openDetail(target.keyword, sheetTab);
      }
    },
    [items, activeDetailIndex, openDetail, sheetTab]
  );

  // URL Deep-Link Hydration on initial mount
  useEffect(() => {
    if (typeof window === "undefined" || urlHydratedRef.current) return;
    urlHydratedRef.current = true;
    const sp = new URLSearchParams(window.location.search);
    const vParam = sp.get("view") as TerminalViewMode | null;
    if (vParam && VALID_VIEW_MODES.includes(vParam)) {
      setViewMode(vParam);
      if (vParam === "cards" || vParam === "table") {
        setTracksLayout(vParam);
      }
    }
    const qParam = sp.get("q");
    if (qParam) {
      setQ(qParam);
      setDebouncedQ(qParam);
    }
    const catParam = sp.get("cat");
    if (catParam) setCategory(catParam);
    const sortParam = sp.get("sort");
    if (sortParam) setSort(sortParam);
    const trackParam = sp.get("track");
    if (trackParam) openDetail(trackParam, "competitors");
    const appParam = sp.get("app");
    if (appParam) {
      const cleanId = extractDirectAppIdClient(appParam) || appParam.trim();
      if (cleanId) setActiveMoverApp({ app_id: cleanId });
    }
  }, [openDetail]);

  // URL Deep-Link Live Sync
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

  // Global Keyboard Shortcuts: `/`, `?`, `Alt+1..7`, `J`/`K`/`Enter`/`P`/`S`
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
        if (idx >= 0 && idx < ALT_KEY_VIEW_ORDER.length) {
          e.preventDefault();
          const nextView = ALT_KEY_VIEW_ORDER[idx];
          setViewMode(nextView);
          if (nextView === "table" || nextView === "cards") {
            setTracksLayout(nextView);
          }
          return;
        }
      }

      if (isTyping || cmdOpen || pkModalOpen || tokenModalOpen || asaModalOpen || Boolean(activeMoverApp)) {
        return;
      }

      // Sheet open: J/K or ArrowDown/ArrowUp flips dossiers seamlessly
      if (sheetOpen) {
        if (e.key === "j" || e.key === "ArrowDown") {
          e.preventDefault();
          stepActiveDetail(1);
        } else if (e.key === "k" || e.key === "ArrowUp") {
          e.preventDefault();
          stepActiveDetail(-1);
        }
        return;
      }

      if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      if (e.key === "?") {
        e.preventDefault();
        setTokenModalOpen(true);
        return;
      }

      // Table keyboard superpowers
      if ((viewMode === "table" || viewMode === "cards") && items.length > 0 && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (e.key === "j") {
          e.preventDefault();
          setFocusedRowIdx((prev) => {
            const next = Math.min(items.length - 1, prev < 0 ? 0 : prev + 1);
            const kw = items[next]?.keyword;
            if (kw && rowRefs.current[kw]) {
              rowRefs.current[kw]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
            }
            return next;
          });
        } else if (e.key === "k") {
          e.preventDefault();
          setFocusedRowIdx((prev) => {
            const next = Math.max(0, prev <= 0 ? 0 : prev - 1);
            const kw = items[next]?.keyword;
            if (kw && rowRefs.current[kw]) {
              rowRefs.current[kw]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
            }
            return next;
          });
        } else if (e.key === "Enter" && focusedRowIdx >= 0 && items[focusedRowIdx]) {
          e.preventDefault();
          openDetail(items[focusedRowIdx].keyword, "competitors");
        } else if (e.key.toLowerCase() === "p" && focusedRowIdx >= 0 && items[focusedRowIdx]) {
          e.preventDefault();
          toggleCompareTrack(items[focusedRowIdx]);
        } else if (e.key.toLowerCase() === "s" && focusedRowIdx >= 0 && items[focusedRowIdx]) {
          e.preventDefault();
          toggleShortlist(items[focusedRowIdx].keyword);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    cmdOpen,
    pkModalOpen,
    tokenModalOpen,
    asaModalOpen,
    activeMoverApp,
    sheetOpen,
    stepActiveDetail,
    viewMode,
    items,
    focusedRowIdx,
    openDetail,
    toggleCompareTrack,
    toggleShortlist,
  ]);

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

  // Lazy-hydrate Movers & Acquisitions when Command Palette (⌘K) is opened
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
      const resetToTracks =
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
        if (resetToTracks) setViewMode(tracksLayout);
      } else if (presetId === "must_follow") {
        setSignalType("ALL");
        setMinScore(55);
        setMinMrr("0");
        setCrowding("safe_only");
        setReplicabilityFilter("SA");
        setStage("SCANNED");
        setSort("replicability_desc");
        if (resetToTracks) setViewMode(tracksLayout);
      } else if (presetId === "blue_ocean") {
        setSignalType("ALL");
        setMinScore(65);
        setMinMrr("0");
        setCrowding("safe_only");
        setReplicabilityFilter("ALL");
        setStage("SCANNED");
        setSort("score_desc");
        if (resetToTracks) setViewMode(tracksLayout);
      } else if (presetId === "cash_cow") {
        setSignalType("ALL");
        setMinScore(0);
        setMinMrr("25000");
        setCrowding("all");
        setReplicabilityFilter("ALL");
        setStage("SCANNED");
        setSort("total_revenue_desc");
        if (resetToTracks) setViewMode(tracksLayout);
      } else if (presetId === "pain_snipe") {
        setSignalType("pain_gap");
        setMinScore(55);
        setMinMrr("0");
        setCrowding("safe_only");
        setReplicabilityFilter("SA");
        setStage("SCANNED");
        setSort("pain_desc");
        if (resetToTracks) setViewMode(tracksLayout);
      } else if (presetId === "locale_arb") {
        setSignalType("localization_arbitrage");
        setMinScore(50);
        setMinMrr("0");
        setCrowding("all");
        setReplicabilityFilter("SA");
        setStage("SCANNED");
        setSort("total_revenue_desc");
        if (resetToTracks) setViewMode(tracksLayout);
      }
    },
    [viewMode, tracksLayout]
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

  const handleManualRefresh = useCallback(async () => {
    setRefreshingAll(true);
    try {
      await fetchStats();
      if (viewMode === "apps") await fetchAppsDirectory(false);
      else if (viewMode === "empires") await fetchEmpires();
      else if (viewMode === "movers") await fetchMovers();
      else if (viewMode === "acquisitions") await fetchAcquisitions();
      else await fetchOpportunities();
      toast.success("已同步最新 D1 + R2 情报仓数据");
    } finally {
      setRefreshingAll(false);
    }
  }, [
    fetchStats,
    viewMode,
    fetchAppsDirectory,
    fetchEmpires,
    fetchMovers,
    fetchAcquisitions,
    fetchOpportunities,
  ]);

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

  const macroMetrics = useMemo(() => {
    let totalRevMid = 0;
    let totalSubMrrMid = 0;
    let blueOceanCount = 0;
    let highRevCount = 0;
    let saCount = 0;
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
      if (it.replicability?.grade === "S" || it.replicability?.grade === "A") {
        saCount += 1;
      }
    }
    const avgRev = items.length > 0 ? Math.round(totalRevMid / items.length) : 0;
    return {
      totalRevMid,
      totalSubMrrMid,
      totalAnnualizedRevMid: totalRevMid * 12,
      avgRev,
      blueOceanCount,
      highRevCount,
      saCount,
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
        label: `拥挤度: ${crowding === "safe_only" ? "安全区" : crowding === "warning" ? "温和区" : "踩踏红海"}`,
        clear: () => setCrowding("all"),
      });
    }
    if (replicabilityFilter !== "ALL") {
      pills.push({
        key: "rep",
        label: `优先级: ${replicabilityFilter}级`,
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

  const advancedFilterCount = useMemo(() => {
    let cnt = 0;
    if (signalType !== "ALL") cnt += 1;
    if (minScore > 0) cnt += 1;
    if (minMrr !== "0") cnt += 1;
    if (crowding !== "all") cnt += 1;
    if (replicabilityFilter !== "ALL") cnt += 1;
    if (stage !== "SCANNED") cnt += 1;
    return cnt;
  }, [signalType, minScore, minMrr, crowding, replicabilityFilter, stage]);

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

  const snapTelemetry = moversData.telemetry;
  const isTracksView = viewMode === "table" || viewMode === "cards";
  const currentViewMeta = VIEW_META[viewMode];

  const selectWorkspaceModule = (mode: TerminalViewMode) => {
    if (mode === "table" || mode === "cards") {
      setViewMode(tracksLayout);
    } else {
      setViewMode(mode);
    }
    setMobileNavOpen(false);
  };

  const sidebarNavContent = (
    <>
      <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border/80 px-3.5">
        <button
          type="button"
          onClick={() => selectWorkspaceModule("table")}
          className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer group"
        >
          <div className="flex size-7.5 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm ring-1 ring-emerald-400/30 transition-transform group-hover:scale-[1.03]">
            <Radar className="size-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-[13px] font-bold tracking-tight">
                ShipFast
              </span>
              <span className="rounded bg-emerald-500/15 px-1 py-0 font-mono text-[9px] font-semibold text-emerald-700 dark:text-emerald-300">
                PRO
              </span>
            </div>
            <div className="truncate text-[10px] text-muted-foreground">
              iOS Venture Terminal
            </div>
          </div>
        </button>

        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="收起侧栏"
          className="hidden lg:inline-flex"
          onClick={() => setSidebarOpen(false)}
        >
          <PanelLeft className="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="关闭菜单"
          className="lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        >
          <X className="size-4" />
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4">
        {/* Primary Modules (Single Source of Truth) */}
        <div>
          <div className="flex items-center justify-between px-2 pb-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground/80">
            <span>投研工作台</span>
            <span className="font-mono text-[9.5px] opacity-70">⌥1–6</span>
          </div>
          <nav className="space-y-0.5" aria-label="主工作台导航">
            {[
              {
                id: "table" as TerminalViewMode,
                label: "赛道机会雷达",
                icon: Radar,
                iconCls: "text-emerald-500",
                active: isTracksView,
                badge: items.length || scannedAll || undefined,
                badgeVariant: "secondary" as const,
              },
              {
                id: "apps" as TerminalViewMode,
                label: "全球真机应用库",
                icon: Smartphone,
                iconCls: "text-blue-500",
                active: viewMode === "apps",
                badge: `${formatCompactCount(stats?.total_unique_apps || 5614)}+`,
                badgeVariant: "blue" as const,
              },
              {
                id: "movers" as TerminalViewMode,
                label: "异动飙升监控",
                icon: Activity,
                iconCls: "text-emerald-500",
                active: viewMode === "movers",
                liveDot: true,
              },
              {
                id: "acquisitions" as TerminalViewMode,
                label: "并购 / 截胡雷达",
                icon: Crosshair,
                iconCls: "text-amber-500",
                active: viewMode === "acquisitions",
                badge: "M&A",
                badgeVariant: "amber" as const,
              },
              {
                id: "empires" as TerminalViewMode,
                label: "矩阵工作室帝国",
                icon: Building2,
                iconCls: "text-violet-500",
                active: viewMode === "empires",
                badge: stats?.multi_app_developers || undefined,
                badgeVariant: "secondary" as const,
              },
              {
                id: "portfolio" as TerminalViewMode,
                label: "立项组合沙盘",
                icon: Briefcase,
                iconCls: "text-blue-500",
                active: viewMode === "portfolio",
                badge: shortlistKeywords.length || "AI",
                badgeVariant: shortlistKeywords.length ? ("emerald" as const) : ("secondary" as const),
              },
            ].map((nav) => {
              const Icon = nav.icon;
              return (
                <button
                  key={nav.id}
                  type="button"
                  onClick={() => selectWorkspaceModule(nav.id)}
                  className={cn(
                    "relative flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs transition-all cursor-pointer",
                    nav.active
                      ? "bg-card text-foreground font-semibold shadow-2xs ring-1 ring-border/80"
                      : "text-muted-foreground hover:bg-accent/65 hover:text-foreground"
                  )}
                >
                  {nav.active ? (
                    <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-emerald-500" />
                  ) : null}
                  <span className="flex items-center gap-2 min-w-0">
                    <Icon
                      className={cn(
                        "size-3.5 shrink-0",
                        nav.active ? nav.iconCls : "opacity-75"
                      )}
                    />
                    <span className="truncate">{nav.label}</span>
                  </span>
                  {nav.liveDot ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-600 dark:text-emerald-400">
                      <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
                      LIVE
                    </span>
                  ) : nav.badge !== undefined ? (
                    <Badge
                      variant={nav.badgeVariant}
                      className="px-1.5 py-0 font-mono text-[9.5px] tabular-nums"
                    >
                      {nav.badge}
                    </Badge>
                  ) : null}
                </button>
              );
            })}

            {comparedTrackObjects.length > 0 || comparedApps.length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  setPkMode(
                    comparedTrackObjects.length > 0 ? "tracks" : "apps"
                  );
                  setPkModalOpen(true);
                  setMobileNavOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-lg border border-emerald-500/25 bg-emerald-500/[0.08] px-2.5 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300 transition-colors cursor-pointer mt-1"
              >
                <span className="flex items-center gap-2 truncate">
                  <Scale className="size-3.5 shrink-0 text-emerald-500" />
                  <span>同屏 PK 对比台</span>
                </span>
                <Badge
                  variant="emerald"
                  className="px-1.5 py-0 font-mono text-[9.5px]"
                >
                  {comparedTrackObjects.length + comparedApps.length}
                </Badge>
              </button>
            ) : null}
          </nav>
        </div>

        <Separator />

        {/* Collapsible Category Filter Tree */}
        <div>
          <button
            type="button"
            onClick={() => setCategoriesOpen((v) => !v)}
            className="flex w-full items-center justify-between px-2 pb-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground/80 hover:text-foreground cursor-pointer"
          >
            <span>App Store 分类</span>
            <span className="inline-flex items-center gap-1 font-mono text-[10px]">
              {category !== "ALL" ? (
                <span className="size-1.5 rounded-full bg-blue-500" />
              ) : null}
              {categoriesOpen ? (
                <ChevronDown className="size-3" />
              ) : (
                <ChevronRight className="size-3" />
              )}
            </span>
          </button>

          {categoriesOpen ? (
            <nav className="space-y-0.5" aria-label="App Store 分类筛选">
              <button
                type="button"
                onClick={() => {
                  setCategory("ALL");
                  if (viewMode === "empires") setViewMode(tracksLayout);
                  setMobileNavOpen(false);
                }}
                className={cn(
                  "flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition-colors cursor-pointer",
                  category === "ALL" && viewMode !== "empires"
                    ? "bg-accent font-medium text-foreground"
                    : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
                )}
              >
                <span className="truncate">全部工具赛道</span>
                <span className="font-mono text-[10.5px] tabular-nums opacity-70">
                  {scannedAll}/{totalAll}
                </span>
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.category}
                  type="button"
                  onClick={() => {
                    setCategory(cat.category);
                    if (viewMode === "empires") setViewMode(tracksLayout);
                    setMobileNavOpen(false);
                  }}
                  className={cn(
                    "flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition-colors cursor-pointer",
                    category === cat.category && viewMode !== "empires"
                      ? "bg-accent font-medium text-foreground"
                      : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
                  )}
                >
                  <span className="truncate">{cat.category}</span>
                  <span className="font-mono text-[10.5px] tabular-nums opacity-70">
                    {cat.scanned_cnt || 0}/{cat.total_cnt || 0}
                  </span>
                </button>
              ))}
            </nav>
          ) : null}
        </div>
      </div>

      {/* Compact Warehouse Telemetry & Theme Dock */}
      <div className="shrink-0 border-t border-border/80 bg-card/45 p-3 space-y-2.5">
        <div className="grid grid-cols-2 gap-1.5 text-[10.5px]">
          <div className="rounded-lg border border-border/70 bg-background/60 px-2 py-1">
            <div className="text-[9.5px] text-muted-foreground">高分赛道</div>
            <div className="font-mono font-semibold tabular-nums">
              {stats?.task_stages?.DONE || 0}
            </div>
          </div>
          <div className="rounded-lg border border-border/70 bg-background/60 px-2 py-1">
            <div className="text-[9.5px] text-muted-foreground">44字段 App</div>
            <div className="font-mono font-semibold tabular-nums">
              {formatCompactCount(stats?.apps_with_full_lookup || 0)}
            </div>
          </div>
          <div className="rounded-lg border border-border/70 bg-background/60 px-2 py-1">
            <div className="text-[9.5px] text-muted-foreground">三榜归档</div>
            <div className="font-mono font-semibold tabular-nums">
              {formatCompactCount(stats?.apps_with_chart_raw || 0)}
            </div>
          </div>
          <div className="rounded-lg border border-border/70 bg-background/60 px-2 py-1">
            <div className="text-[9.5px] text-muted-foreground">1–2★ 痛点</div>
            <div className="font-mono font-semibold tabular-nums">
              {formatCompactCount(stats?.stored_pain_quotes || 0)}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-muted-foreground">
            外观
          </span>
          <SegmentedTabs
            ariaLabel="外观模式"
            size="sm"
            items={THEME_ITEMS}
            value={theme}
            onValueChange={handleThemeChange}
          />
        </div>
      </div>
    </>
  );

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-background text-foreground">
      {/* Mobile Slide-Over Sidebar Drawer */}
      {mobileNavOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="animate-sf-fade fixed inset-0 bg-black/50 backdrop-blur-[2px]"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-10 flex h-full w-[264px] max-w-[82vw] flex-col border-r border-border bg-sidebar shadow-2xl">
            {sidebarNavContent}
          </aside>
        </div>
      ) : null}

      {/* Desktop Collapsible Venture Navigation Sidebar */}
      <aside
        className={cn(
          "hidden lg:flex h-full shrink-0 flex-col border-r border-border/85 bg-sidebar transition-all duration-200",
          sidebarOpen ? "w-[244px]" : "w-0 overflow-hidden border-r-0"
        )}
      >
        {sidebarNavContent}
      </aside>

      {/* Main Venture Terminal Workspace */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Clean Uncluttered Top Command Bar */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border/85 bg-card/75 px-4 backdrop-blur-md">
          {/* Left: Sidebar Toggle + Dynamic View Title */}
          <div className="flex items-center gap-2.5 min-w-0 shrink-0">
            <Button
              variant="outline"
              size="icon-sm"
              aria-label="打开导航"
              className="lg:hidden"
              onClick={() => setMobileNavOpen(true)}
            >
              <Menu className="size-4" />
            </Button>
            {!sidebarOpen ? (
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="展开侧栏"
                className="hidden lg:inline-flex"
                onClick={() => setSidebarOpen(true)}
              >
                <PanelLeft className="size-4" />
              </Button>
            ) : null}
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-[13.5px] font-semibold tracking-tight">
                  {currentViewMeta.title}
                </h1>
                {category !== "ALL" ? (
                  <button
                    type="button"
                    onClick={() => setCategory("ALL")}
                    title="点击清除分类筛选"
                    className="hidden sm:inline-flex items-center gap-1 rounded-md border border-blue-500/25 bg-blue-500/10 px-1.5 py-0.5 text-[10.5px] font-medium text-blue-700 hover:bg-blue-500/15 dark:text-blue-300 cursor-pointer"
                  >
                    <span>{category}</span>
                    <X className="size-2.5" />
                  </button>
                ) : null}
              </div>
              <p className="hidden sm:block truncate text-[11px] text-muted-foreground">
                {statsError
                  ? `连接异常：${statsError}`
                  : currentViewMeta.subtitle}
              </p>
            </div>
          </div>

          {/* Center: Spotlight-Grade Dual-Channel Omnibox */}
          <div className="relative flex-1 max-w-xl hidden md:block">
            <Search
              className={cn(
                "pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 transition-colors",
                directAppIdInQuery
                  ? "text-emerald-500"
                  : "text-muted-foreground"
              )}
            />
            <Input
              ref={searchInputRef}
              aria-label="全局搜索赛道词、App名称、开发者、App ID 或粘贴 App Store 链接"
              placeholder="搜赛道、App 名、开发者、App ID 或粘贴 App Store 链接…"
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
              className={cn(
                "h-8.5 rounded-xl pl-9 text-xs bg-background/75 hover:bg-card",
                directAppIdInQuery ? "pr-36 border-emerald-500/45" : "pr-16"
              )}
            />
            <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
              {directAppIdInQuery ? (
                <button
                  type="button"
                  onClick={() => setActiveMoverApp({ app_id: directAppIdInQuery })}
                  className="inline-flex items-center gap-1 rounded-md bg-emerald-500 px-2 py-0.5 text-[10.5px] font-semibold text-white dark:text-slate-950 hover:bg-emerald-400 cursor-pointer"
                >
                  直开 360° ↵
                </button>
              ) : null}
              {q ? (
                <button
                  type="button"
                  aria-label="清空搜索"
                  onClick={() => {
                    setQ("");
                    setDebouncedQ("");
                    searchInputRef.current?.focus();
                  }}
                  className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
                >
                  <X className="size-3" />
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setCmdOpen(true)}
                title="打开全局快搜命令面板 (⌘K)"
                className="inline-flex items-center gap-0.5 rounded-md border border-border bg-muted/80 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground hover:text-foreground hover:bg-accent cursor-pointer"
              >
                ⌘K
              </button>
            </div>
          </div>

          {/* Right: Streamlined 4-Item Action Cluster */}
          <div className="flex items-center gap-1.5 shrink-0">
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
              variant="ghost"
              size="sm"
              onClick={() => navigate({ to: "/how-it-works" })}
              title="查看白盒方法论、真实流水校准表与现场验真器"
              className="hidden sm:inline-flex"
            >
              <BookOpen className="size-3.5 text-emerald-500" />
              <span className="hidden xl:inline">方法论</span>
            </Button>

            <ActionMenu
              ariaLabel="终端工具箱"
              trigger={
                <>
                  <Wrench className="size-3.5 text-muted-foreground" />
                  <span className="hidden xl:inline">工具箱</span>
                  {hasAdminToken ? (
                    <span className="size-1.5 rounded-full bg-emerald-500" />
                  ) : null}
                </>
              }
              items={[
                {
                  label: "Apple Ads 官方热度同步",
                  description: "接入官方 API 同步精确 SP 1–100",
                  icon: <KeyRound className="size-3.5 text-emerald-500" />,
                  onSelect: () => setAsaModalOpen(true),
                },
                {
                  label: "ShipFast MCP Server 接入",
                  description: "给 Claude / Cursor 直连数据仓",
                  icon: <Cpu className="size-3.5 text-violet-500" />,
                  onSelect: () => {
                    window.location.href = "/how-it-works#mcp";
                  },
                },
                "separator",
                {
                  label: "导出尽调数据室 (.CSV)",
                  description: `导出当前 ${items.length} 条赛道完整字段`,
                  icon: <FileSpreadsheet className="size-3.5" />,
                  onSelect: handleExportCsv,
                },
                {
                  label: "复制当前工作台深链",
                  description: "保留视图、搜索词与过滤条件",
                  icon: <Share2 className="size-3.5" />,
                  onSelect: handleShareWorkspaceUrl,
                },
                "separator",
                {
                  label: hasAdminToken ? "云端令牌（已授权）& 快捷键" : "配置云端写入令牌 & 快捷键",
                  shortcut: "?",
                  icon: (
                    <ShieldCheck
                      className={cn(
                        "size-3.5",
                        hasAdminToken ? "text-emerald-500" : "text-muted-foreground"
                      )}
                    />
                  ),
                  onSelect: () => setTokenModalOpen(true),
                },
              ]}
            />

            <Button
              variant="outline"
              size="icon-sm"
              onClick={handleManualRefresh}
              title="刷新最新 D1 + R2 数据"
              aria-label="刷新数据"
            >
              <RefreshCw
                className={cn("size-3.5", refreshingAll && "animate-spin")}
              />
            </Button>

            <Button
              variant="emerald"
              size="sm"
              loading={scanning}
              onClick={() => triggerScan({ mode: "charts" })}
            >
              <Zap className="size-3.5" />
              <span className="hidden sm:inline">云端巡检</span>
            </Button>
          </div>
        </header>

        {/* Scrollable Terminal Body — Single Native Scrollbar + Mobile Safe Bottom Padding */}
        <main className="terminal-canvas flex-1 overflow-y-auto pb-[calc(5.75rem+env(safe-area-inset-bottom,0px))] lg:pb-20">
          <div className="mx-auto max-w-[1520px] space-y-3 sm:space-y-3.5 px-3 py-3 sm:p-4 md:p-5">
            {/* Dedicated Mobile Omnibox Search Bar (1-Tap Search & App Store URL Paste) */}
            <div className="relative md:hidden">
              <Search
                className={cn(
                  "pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 transition-colors",
                  directAppIdInQuery
                    ? "text-emerald-500"
                    : "text-muted-foreground"
                )}
              />
              <Input
                aria-label="移动端全局搜索赛道词、App名称或粘贴商店链接"
                placeholder="搜赛道、App 名、ID 或粘贴商店链接…"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    const exactId = extractDirectAppIdClient(q);
                    if (exactId) {
                      e.preventDefault();
                      setActiveMoverApp({ app_id: exactId });
                    }
                  }
                }}
                className={cn(
                  "h-10 rounded-xl pl-9.5 bg-card shadow-2xs",
                  directAppIdInQuery
                    ? "pr-28 border-emerald-500/45"
                    : q
                      ? "pr-16"
                      : "pr-12"
                )}
              />
              <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
                {directAppIdInQuery ? (
                  <button
                    type="button"
                    onClick={() =>
                      setActiveMoverApp({ app_id: directAppIdInQuery })
                    }
                    className="inline-flex items-center rounded-lg bg-emerald-500 px-2 py-1 text-[11px] font-semibold text-white dark:text-slate-950 cursor-pointer"
                  >
                    直开 360°
                  </button>
                ) : null}
                {q ? (
                  <button
                    type="button"
                    aria-label="清空搜索"
                    onClick={() => {
                      setQ("");
                      setDebouncedQ("");
                    }}
                    className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted cursor-pointer"
                  >
                    <X className="size-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    aria-label="打开快搜面板"
                    onClick={() => setCmdOpen(true)}
                    className="rounded-lg border border-border bg-muted/80 px-2 py-1 text-[11px] font-medium text-muted-foreground cursor-pointer"
                  >
                    快搜
                  </button>
                )}
              </div>
            </div>
            {/* Compact Bloomberg-Style Live Alpha Ticker */}
            {(moversData.items.length > 0 ||
              acquisitionsData.items.length > 0 ||
              items.length > 0) ? (
              <div className="flex items-center gap-2 overflow-x-auto rounded-xl border border-border/80 bg-card/65 px-3 py-1.5 text-xs no-scrollbar">
                <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[10.5px] font-bold tracking-wide text-emerald-600 dark:text-emerald-400">
                  <Radio className="size-3 animate-pulse" />
                  ALPHA
                </span>
                <span className="h-3.5 w-px bg-border shrink-0" />
                {moversData.items.slice(0, 3).map((m: any) => (
                  <button
                    key={`mov-${m.app_id}`}
                    type="button"
                    onClick={() => setActiveMoverApp(m)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-emerald-500/20 bg-emerald-500/[0.06] px-2 py-0.5 text-[11px] hover:bg-emerald-500/14 transition-colors cursor-pointer"
                  >
                    <span className="size-1.5 rounded-full bg-emerald-500" />
                    <span className="font-medium text-foreground truncate max-w-[120px]">
                      {m.name}
                    </span>
                    <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                      {m.rating_delta > 0
                        ? `+${formatCompactCount(m.rating_delta)}评`
                        : m.chart_rank_delta > 0
                          ? `▲${m.chart_rank_delta}位`
                          : "异动"}
                    </span>
                  </button>
                ))}
                {acquisitionsData.items.slice(0, 2).map((a: any) => (
                  <button
                    key={`acq-${a.app_id}`}
                    type="button"
                    onClick={() => {
                      setViewMode("acquisitions");
                      setActiveMoverApp(a);
                    }}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-amber-500/25 bg-amber-500/[0.06] px-2 py-0.5 text-[11px] hover:bg-amber-500/14 transition-colors cursor-pointer"
                  >
                    <span className="size-1.5 rounded-full bg-amber-500" />
                    <span className="text-amber-600 dark:text-amber-400 font-semibold">
                      {a.primary_playbook === "buyout" ? "并购" : "截胡"}
                    </span>
                    <span className="font-medium text-foreground truncate max-w-[110px]">
                      {a.name}
                    </span>
                    <span className="font-mono text-muted-foreground">
                      {formatCompactUsd(a.ma_economics?.est_net_arr_usd || 0)}
                    </span>
                  </button>
                ))}
                {items.slice(0, 4).map((it: any) => (
                  <button
                    key={`trk-${it.keyword}`}
                    type="button"
                    onClick={() => openDetail(it.keyword, "arena")}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border/75 bg-background/70 px-2 py-0.5 text-[11px] hover:border-blue-500/35 hover:bg-blue-500/[0.06] transition-colors cursor-pointer"
                  >
                    <span className="font-medium text-foreground">
                      #{it.keyword}
                    </span>
                    <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                      {Number(it.opportunity_score || 0).toFixed(1)}
                    </span>
                  </button>
                ))}
              </div>
            ) : null}

            {/* Compact Executive Telemetry Ribbon (only on Tracks view so sub-views aren't duplicated) */}
            {isTracksView ? (
              <section className="grid grid-cols-2 gap-2 sm:gap-2.5 lg:grid-cols-4">
                <Card className="group relative overflow-hidden">
                  <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-emerald-500/70 via-teal-400/50 to-transparent" />
                  <CardContent className="p-3 sm:p-3.5 space-y-1">
                    <div className="flex items-center justify-between gap-1 text-[10.5px] sm:text-[11px] font-medium text-muted-foreground">
                      <span className="truncate">当前年化总收入池</span>
                      <span className="hidden sm:inline-flex">
                        <ProvenanceBadge tier="estimated" />
                      </span>
                    </div>
                    <div className="font-mono text-base sm:text-xl font-bold tracking-tight text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {formatCompactUsd(macroMetrics.totalAnnualizedRevMid)}
                      <span className="ml-1 text-[10.5px] sm:text-[11px] font-normal text-muted-foreground">
                        / 年
                      </span>
                    </div>
                    <div className="text-[10.5px] sm:text-[11px] text-muted-foreground tabular-nums truncate">
                      均 {formatCompactUsd(macroMetrics.avgRev)}/m ·{" "}
                      {macroMetrics.highRevCount} 条 ≥$25k
                    </div>
                  </CardContent>
                </Card>

                <Card
                  role="button"
                  tabIndex={0}
                  onClick={() => applyPreset("must_follow")}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") applyPreset("must_follow");
                  }}
                  className="group relative overflow-hidden cursor-pointer hover:border-emerald-500/40 active:scale-[0.99] transition-all"
                >
                  <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-violet-500/60 via-emerald-400/50 to-transparent opacity-70 group-hover:opacity-100 transition-opacity" />
                  <CardContent className="p-3 sm:p-3.5 space-y-1">
                    <div className="flex items-center justify-between gap-1 text-[10.5px] sm:text-[11px] font-medium text-muted-foreground">
                      <span className="truncate">S/A 优先调研赛道</span>
                      <span className="hidden sm:inline-flex">
                        <ProvenanceBadge tier="ai" />
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-1">
                      <div className="font-mono text-base sm:text-xl font-bold tracking-tight tabular-nums">
                        {macroMetrics.saCount || macroMetrics.blueOceanCount}
                        <span className="ml-1 text-[10.5px] sm:text-[11px] font-normal text-muted-foreground">
                          条高潜
                        </span>
                      </div>
                      <ArrowUpRight className="size-3.5 text-muted-foreground shrink-0 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-emerald-500" />
                    </div>
                    <div className="text-[10.5px] sm:text-[11px] text-muted-foreground truncate">
                      已排除硬件强绑与巨头垄断
                    </div>
                  </CardContent>
                </Card>

                <Card
                  role="button"
                  tabIndex={0}
                  onClick={() => setViewMode("apps")}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") setViewMode("apps");
                  }}
                  className="group relative overflow-hidden cursor-pointer hover:border-blue-500/40 active:scale-[0.99] transition-all"
                >
                  <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-blue-500/65 via-sky-400/40 to-transparent opacity-70 group-hover:opacity-100 transition-opacity" />
                  <CardContent className="p-3 sm:p-3.5 space-y-1">
                    <div className="flex items-center justify-between gap-1 text-[10.5px] sm:text-[11px] font-medium text-muted-foreground">
                      <span className="truncate">全球真机应用总库</span>
                      <span className="hidden sm:inline-flex">
                        <ProvenanceBadge tier="official" />
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-1">
                      <div className="font-mono text-base sm:text-xl font-bold tracking-tight tabular-nums">
                        {formatCompactCount(stats?.total_unique_apps || 5614)}
                        <span className="ml-1 text-[10.5px] sm:text-[11px] font-normal text-muted-foreground">
                          +实时
                        </span>
                      </div>
                      <ArrowUpRight className="size-3.5 text-muted-foreground shrink-0 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-blue-500" />
                    </div>
                    <div className="text-[10.5px] sm:text-[11px] text-muted-foreground truncate">
                      搜任意 App 直看 L5 内购
                    </div>
                  </CardContent>
                </Card>

                <Card
                  role="button"
                  tabIndex={0}
                  onClick={() => setViewMode("movers")}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") setViewMode("movers");
                  }}
                  className="group relative overflow-hidden cursor-pointer hover:border-emerald-500/40 active:scale-[0.99] transition-all"
                >
                  <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-amber-500/60 via-emerald-500/50 to-transparent opacity-70 group-hover:opacity-100 transition-opacity" />
                  <CardContent className="p-3 sm:p-3.5 space-y-1">
                    <div className="flex items-center justify-between gap-1 text-[10.5px] sm:text-[11px] font-medium text-muted-foreground">
                      <span className="truncate">竞品异动时序快照</span>
                      <span className="hidden sm:inline-flex">
                        <ProvenanceBadge tier="official" />
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-1">
                      <div className="font-mono text-base sm:text-xl font-bold tracking-tight tabular-nums">
                        {formatCompactCount(
                          snapTelemetry?.total_snapshot_rows || 7167
                        )}
                        <span className="ml-1 text-[10.5px] sm:text-[11px] font-normal text-muted-foreground">
                          截面
                        </span>
                      </div>
                      <ArrowUpRight className="size-3.5 text-muted-foreground shrink-0 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-emerald-500" />
                    </div>
                    <div className="text-[10.5px] sm:text-[11px] text-muted-foreground truncate">
                      改价 · 黑马 · 差评三引擎
                    </div>
                  </CardContent>
                </Card>
              </section>
            ) : null}

            {/* Active Workspace View */}
            {viewMode === "apps" ? (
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
              <MoversRadarView
                category={category}
                moverDays={moverDays}
                onMoverDaysChange={setMoverDays}
                moverAlert={moverAlert}
                onMoverAlertChange={setMoverAlert}
                anomalyFilter={anomalyFilter}
                onAnomalyFilterChange={setAnomalyFilter}
                moversData={moversData}
                anomaliesData={anomaliesData}
                loading={loadingMovers}
                capturingSnapshots={capturingSnapshots}
                onCaptureSnapshots={captureFreshSnapshots}
                onResetFilters={() => {
                  setMoverAlert("ALL");
                  setCategory("ALL");
                }}
                onSelectApp={(app) => setActiveMoverApp(app)}
                onOpenTrackDossier={(kw) => openDetail(kw, "competitors")}
                onOpenStandaloneTrack={(kw) =>
                  navigate({ to: "/opportunity/$keyword", params: { keyword: kw } })
                }
              />
            ) : viewMode === "acquisitions" ? (
              <AcquisitionsRadarView
                acqStrategy={acqStrategy}
                onAcqStrategyChange={setAcqStrategy}
                acquisitionsData={acquisitionsData}
                loading={loadingAcquisitions}
                onSelectApp={(app) => setActiveMoverApp(app)}
                onOpenTrackArena={(kw) => openDetail(kw, "arena")}
              />
            ) : viewMode === "portfolio" ? (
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
              <EmpiresRadarView
                empires={empires}
                loading={loadingEmpires}
                onSelectApp={(app) => setActiveMoverApp(app)}
              />
            ) : (
              /* ============================================================
               * PRIMARY TRACKS RADAR (TABLE + CARDS) — ZERO ABOVE-THE-FOLD BLOAT
               * ============================================================ */
              <div className="space-y-3">
                {/* Unified Sleek Strategy + View + Filter Bar (Mobile Horizontal Swipe Strip + Clean Controls) */}
                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                  <div className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 overflow-x-auto no-scrollbar -mx-3 px-3 sm:mx-0 sm:px-0 pb-0.5 sm:pb-0">
                    {PRESET_CHIPS.map((p) => {
                      const Icon = p.icon;
                      const isActive = activePreset === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => applyPreset(p.id)}
                          className={cn(
                            "inline-flex h-8 sm:h-7.5 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-all cursor-pointer active:scale-[0.98]",
                            isActive
                              ? "border-primary bg-primary text-primary-foreground shadow-xs"
                              : "border-border bg-card/80 text-muted-foreground hover:bg-accent hover:text-foreground"
                          )}
                        >
                          {Icon ? <Icon className="size-3 shrink-0" /> : null}
                          <span>{p.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-2">
                    <span className="hidden xl:inline text-xs text-muted-foreground tabular-nums">
                      共{" "}
                      <strong className="font-mono text-foreground">
                        {items.length}
                      </strong>{" "}
                      条
                    </span>

                    <div className="flex-1 sm:flex-none sm:w-44 min-w-[140px]">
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

                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        variant={
                          filtersExpanded || advancedFilterCount > 0
                            ? "secondary"
                            : "outline"
                        }
                        size="sm"
                        onClick={() => setFiltersExpanded((v) => !v)}
                        className={cn(
                          advancedFilterCount > 0 &&
                            "border-emerald-500/35 text-emerald-700 dark:text-emerald-300"
                        )}
                      >
                        <SlidersHorizontal className="size-3.5" />
                        <span>筛选</span>
                        {advancedFilterCount > 0 ? (
                          <span className="inline-flex size-4 items-center justify-center rounded-full bg-emerald-500 font-mono text-[10px] font-bold text-white dark:text-slate-950">
                            {advancedFilterCount}
                          </span>
                        ) : null}
                      </Button>

                      <Button
                        variant={provenanceOpen ? "secondary" : "ghost"}
                        size="sm"
                        onClick={() => setProvenanceOpen((v) => !v)}
                        title="展开或收起三类数据血统透明准则"
                        className="hidden sm:inline-flex"
                      >
                        <ShieldCheck className="size-3.5 text-emerald-500" />
                        <span className="hidden lg:inline">白盒口径</span>
                      </Button>

                      {/* Desktop 2-Mode Table / Cards Switcher */}
                      <div
                        role="group"
                        aria-label="切换矩阵表或卡片视图"
                        className="hidden md:inline-flex items-center rounded-lg border border-border bg-muted/75 p-0.5"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setTracksLayout("table");
                            setViewMode("table");
                          }}
                          title="金融级矩阵表视图"
                          className={cn(
                            "inline-flex h-6.5 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-all cursor-pointer",
                            viewMode === "table"
                              ? "bg-card text-foreground shadow-2xs ring-1 ring-border/60"
                              : "text-muted-foreground hover:text-foreground"
                          )}
                        >
                          <Table2 className="size-3.5" />
                          <span>矩阵</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setTracksLayout("cards");
                            setViewMode("cards");
                          }}
                          title="全景卡片视图"
                          className={cn(
                            "inline-flex h-6.5 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-all cursor-pointer",
                            viewMode === "cards"
                              ? "bg-card text-foreground shadow-2xs ring-1 ring-border/60"
                              : "text-muted-foreground hover:text-foreground"
                          )}
                        >
                          <LayoutGrid className="size-3.5" />
                          <span>卡片</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* On-Demand Data Provenance Disclosure Bar */}
                {provenanceOpen ? (
                  <DataProvenanceDisclosureBar compact />
                ) : null}

                {/* Expandable 6-Axis Fine-Grained Filter Drawer */}
                {filtersExpanded ? (
                  <Card className="border-border/90 bg-card/90">
                    <CardContent className="p-3.5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2.5">
                        <SegmentedTabs
                          ariaLabel="四大机会信号筛选"
                          size="sm"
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
                            命中{" "}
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
                              清空全部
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
                            90天新包拥挤度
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
                            可跟进优先级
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
                            排序维度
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
                    </CardContent>
                  </Card>
                ) : null}

                {/* Removable Active Filter Pills */}
                {activeFilterPills.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="text-muted-foreground">已筛选：</span>
                    {activeFilterPills.map((pill) => (
                      <button
                        key={pill.key}
                        type="button"
                        onClick={pill.clear}
                        className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/[0.08] px-2.5 py-0.5 font-medium text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300 transition-colors cursor-pointer"
                      >
                        <span>{pill.label}</span>
                        <X className="size-2.5" />
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => applyPreset("all")}
                      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      <RotateCcw className="size-2.5" />
                      重置
                    </button>
                  </div>
                ) : null}

                {/* Dual-Channel Omnibox Matched Apps Strip */}
                {debouncedQ.trim() ? (
                  <Card className="border-blue-500/25 bg-blue-500/[0.03]">
                    <CardContent className="p-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <Smartphone className="size-3.5 text-blue-500" />
                          <span className="font-semibold">
                            命中真机应用（{omniboxApps.items.length} 款
                            {omniboxApps.live_apple_count > 0
                              ? ` · 含 ${omniboxApps.live_apple_count} 款 Apple 实时结果`
                              : ""}
                            ）
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            variant="outline"
                            size="xs"
                            loading={omniboxApps.loadingLive}
                            onClick={() => fetchOmniboxApps(debouncedQ, true)}
                          >
                            <Globe2 className="size-3 text-blue-500" />
                            Apple 官方实时搜「{debouncedQ.trim().slice(0, 16)}」
                          </Button>
                          <Button
                            variant="secondary"
                            size="xs"
                            onClick={() => setViewMode("apps")}
                          >
                            全屏查看 →
                          </Button>
                        </div>
                      </div>

                      {omniboxApps.items.length > 0 ? (
                        <div className="flex gap-2.5 overflow-x-auto pb-1 no-scrollbar">
                          {omniboxApps.items.map((app: any) => {
                            const rev = app.revenue_estimate;
                            return (
                              <button
                                key={app.app_id}
                                type="button"
                                onClick={() => setActiveMoverApp(app)}
                                className="flex min-w-[235px] max-w-[265px] shrink-0 items-center gap-2.5 rounded-xl border border-border bg-card p-2 text-left text-xs transition-all hover:border-blue-500/45 hover:bg-accent/45 cursor-pointer"
                              >
                                {app.icon_url_100 ? (
                                  <img
                                    src={app.icon_url_100}
                                    alt=""
                                    className="size-9 shrink-0 rounded-lg border border-border/70 object-cover"
                                    loading="lazy"
                                  />
                                ) : (
                                  <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-muted-foreground">
                                    <Smartphone className="size-4" />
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
                          本地库未找到同名应用——点击右侧「Apple 官方实时搜」即可穿透拉取美区 App Store 任意应用。
                        </div>
                      ) : null}
                    </CardContent>
                  </Card>
                ) : null}

                {/* Main Tracks List — Shimmer Skeletons / Empty State / Table / Cards */}
                {loadingList ? (
                  viewMode === "cards" ? (
                    <CardsSkeleton count={6} />
                  ) : (
                    <TableSkeleton rows={10} />
                  )
                ) : items.length === 0 ? (
                  <Card>
                    <CardContent className="py-16 text-center space-y-3">
                      <div className="mx-auto flex size-10 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                        <Search className="size-5" />
                      </div>
                      <div className="text-sm font-semibold">
                        当前筛选条件下暂无匹配赛道
                      </div>
                      <p className="text-xs text-muted-foreground max-w-md mx-auto">
                        若你在搜索某款具体 App，可查看上方命中卡片或直接进入「全球真机应用总库」检索全网 App Store。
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
                            variant="emerald"
                            size="sm"
                            onClick={() => setViewMode("apps")}
                          >
                            <Smartphone className="size-3.5" />
                            去应用库搜「{debouncedQ.trim().slice(0, 18)}」
                          </Button>
                        ) : null}
                      </div>
                    </CardContent>
                  </Card>
                ) : viewMode === "table" ? (
                  /* ============================================================
                   * VIEW 1: MOBILE-NATIVE FEED CARDS (< md) + DESKTOP MATRIX TABLE (md+)
                   * ============================================================ */
                  <>
                    {/* Mobile-First Native Feed Cards (Zero Horizontal Scroll!) */}
                    <div className="space-y-2.5 md:hidden">
                      {items.map((item, idx) => {
                        const isPending =
                          item.stage !== "DONE" &&
                          item.stage !== "SKIPPED_LOW_SIGNAL";
                        const score = Number(item.opportunity_score || 0);
                        const sigs: string[] = item.signal_types || [];
                        const clones = Number(item.clone_stampede_count || 0);
                        const top1 = (item.top_competitors || [])[0];
                        const mrrEst = item.market_estimate;
                        const inPk = comparedTrackKeywords.includes(
                          item.keyword
                        );
                        const isShortlisted = shortlistKeywords.includes(
                          item.keyword
                        );

                        return (
                          <Card
                            key={`mob-${item.keyword}`}
                            className="overflow-hidden active:scale-[0.995] transition-transform"
                          >
                            <div
                              role="button"
                              tabIndex={0}
                              onClick={() =>
                                openDetail(item.keyword, "competitors")
                              }
                              onKeyDown={(e) => {
                                if (e.key === "Enter")
                                  openDetail(item.keyword, "competitors");
                              }}
                              className="p-3.5 space-y-2.5 cursor-pointer"
                            >
                              {/* Top Row: Rank + Keyword + ScoreRing */}
                              <div className="flex items-start justify-between gap-2.5">
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-mono text-[10.5px] font-bold text-muted-foreground">
                                      #{idx + 1}
                                    </span>
                                    <span className="text-[14.5px] font-bold tracking-tight text-foreground truncate">
                                      {item.keyword}
                                    </span>
                                    {item.asa_popularity !== null &&
                                    item.asa_popularity !== undefined ? (
                                      <Badge
                                        variant="emerald"
                                        className="px-1.5 py-0 font-mono text-[9.5px]"
                                      >
                                        SP {item.asa_popularity}
                                      </Badge>
                                    ) : null}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
                                    <span>{item.category}</span>
                                    <span>·</span>
                                    <span>
                                      中位{" "}
                                      {formatCompactCount(
                                        item.median_rating_count || 0
                                      )}{" "}
                                      评
                                    </span>
                                    <span>·</span>
                                    <span
                                      className={cn(
                                        "font-medium",
                                        clones < 3
                                          ? "text-emerald-600 dark:text-emerald-400"
                                          : clones <= 4
                                            ? "text-amber-600 dark:text-amber-400"
                                            : "text-rose-600 dark:text-rose-400"
                                      )}
                                    >
                                      新包 {clones}
                                    </span>
                                  </div>
                                </div>
                                <ScoreRing
                                  score={score}
                                  isPending={isPending}
                                  size={40}
                                  strokeWidth={3.5}
                                />
                              </div>

                              {/* Tags + Revenue */}
                              <div className="flex flex-wrap items-center gap-1.5">
                                {!isPending && item.replicability ? (
                                  <ReplicabilityBadge
                                    replicability={item.replicability}
                                    compact
                                  />
                                ) : null}
                                {mrrEst &&
                                mrrEst.total_monthly_revenue_mid > 0 ? (
                                  <Badge
                                    variant="emerald"
                                    className="font-mono text-[10.5px] tabular-nums"
                                  >
                                    {formatCompactUsd(
                                      mrrEst.total_monthly_revenue_low
                                    )}
                                    –
                                    {formatCompactUsd(
                                      mrrEst.total_monthly_revenue_high
                                    )}
                                    /月
                                  </Badge>
                                ) : null}
                                {!isPending &&
                                item.replicability?.dominant_engine ? (
                                  <Badge
                                    variant="outline"
                                    className="font-mono text-[10px]"
                                  >
                                    {
                                      item.replicability.dominant_engine
                                        .shortLabel
                                    }{" "}
                                    {item.replicability.dominant_engine.pct}%
                                  </Badge>
                                ) : null}
                                {sigs.slice(0, 1).map((k) => {
                                  const meta = SIGNAL_META[k] || {
                                    text: k,
                                    variant: "secondary" as const,
                                  };
                                  return (
                                    <Badge
                                      key={k}
                                      variant={meta.variant}
                                      className="text-[10px]"
                                    >
                                      {meta.text}
                                    </Badge>
                                  );
                                })}
                              </div>

                              {/* Top Competitor Mini Strip */}
                              {top1 ? (
                                <div
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setActiveMoverApp(top1);
                                  }}
                                  className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/30 px-2.5 py-1.5 text-[11px]"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    {top1.icon_url_100 ? (
                                      <img
                                        src={top1.icon_url_100}
                                        loading="lazy"
                                        alt=""
                                        className="size-5 shrink-0 rounded border border-border/60 object-cover"
                                      />
                                    ) : null}
                                    <span className="truncate font-medium">
                                      榜首：{top1.name}
                                    </span>
                                  </div>
                                  <span className="shrink-0 font-mono text-muted-foreground tabular-nums">
                                    {top1.rating ?? "-"}★ (
                                    {formatCompactCount(top1.rating_count || 0)}
                                    )
                                  </span>
                                </div>
                              ) : null}
                            </div>

                            {/* Thumb-Friendly Footer Actions */}
                            <div className="flex items-center gap-1.5 border-t border-border/60 bg-muted/20 px-3 py-2">
                              <Button
                                variant="outline"
                                size="sm"
                                className="flex-1 h-8"
                                onClick={() =>
                                  openDetail(item.keyword, "competitors")
                                }
                              >
                                全维解剖
                              </Button>
                              <Button
                                variant={inPk ? "secondary" : "outline"}
                                size="sm"
                                className="h-8 px-2.5"
                                onClick={() => toggleCompareTrack(item)}
                              >
                                <Scale className="size-3.5 text-emerald-500" />
                                {inPk ? "已PK" : "PK"}
                              </Button>
                              <Button
                                variant={isShortlisted ? "default" : "outline"}
                                size="sm"
                                className="h-8 px-2.5"
                                onClick={() => toggleShortlist(item.keyword)}
                                aria-label="加入立项池"
                              >
                                <Star
                                  className={cn(
                                    "size-3.5",
                                    isShortlisted
                                      ? "fill-current"
                                      : "text-amber-500"
                                  )}
                                />
                              </Button>
                              <Button
                                variant="emerald"
                                size="sm"
                                className="h-8 px-2.5"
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
                                <Copy className="size-3.5" />
                                立项包
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label="独立深度报告"
                                onClick={() =>
                                  navigate({
                                    to: "/opportunity/$keyword",
                                    params: { keyword: item.keyword },
                                  })
                                }
                              >
                                <ArrowUpRight className="size-4" />
                              </Button>
                            </div>
                          </Card>
                        );
                      })}
                    </div>

                    {/* Desktop Financial Matrix Table */}
                    <Card className="hidden md:block overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-border bg-muted/45 text-[11px] font-medium text-muted-foreground">
                            <th className="py-2.5 pl-4 pr-2 w-10">#</th>
                            <th
                              className="py-2.5 px-2.5 cursor-pointer hover:text-foreground select-none"
                              title="点击按 Apple Ads 官方搜索热度 SP 排序"
                              onClick={() =>
                                toggleColumnSort("asa_desc", "asa_asc")
                              }
                            >
                              <span className="inline-flex items-center gap-1.5">
                                <ProvenanceDot tier="official" />
                                <span>赛道词根 & 热度</span>
                                {renderSortIcon("asa_desc", "asa_asc")}
                              </span>
                            </th>
                            <th
                              className="py-2.5 px-2.5 w-28 cursor-pointer hover:text-foreground select-none"
                              title="点击按 AI 胜率分双向排序"
                              onClick={() =>
                                toggleColumnSort("score_desc", "score_asc")
                              }
                            >
                              <span className="inline-flex items-center gap-1.5">
                                <ProvenanceDot tier="ai" />
                                <span>胜率分</span>
                                {renderSortIcon("score_desc", "score_asc")}
                              </span>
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
                              <span className="inline-flex items-center gap-1.5">
                                <ProvenanceDot tier="ai" />
                                <span>可跟进 & 起量引擎</span>
                                {renderSortIcon(
                                  "replicability_desc",
                                  "replicability_asc"
                                )}
                              </span>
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
                              <span className="inline-flex items-center gap-1.5 justify-end">
                                <ProvenanceDot tier="estimated" />
                                <span>估算月收入</span>
                                {sort === "subscription_mrr_desc" ? (
                                  <span className="text-[10px] text-emerald-500">
                                    (纯订↓)
                                  </span>
                                ) : (
                                  renderSortIcon(
                                    "total_revenue_desc",
                                    "total_revenue_asc"
                                  )
                                )}
                              </span>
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
                              <span className="inline-flex items-center gap-1 justify-end">
                                <span>中位评论</span>
                                {sort === "median_ratings_asc" ? (
                                  <ArrowUp className="inline size-3 text-emerald-500" />
                                ) : sort === "median_ratings_desc" ? (
                                  <ArrowDown className="inline size-3 text-emerald-500" />
                                ) : null}
                              </span>
                            </th>
                            <th
                              className="py-2.5 px-2.5 text-center cursor-pointer hover:text-foreground select-none"
                              title="点击按 90 天克隆新包拥挤度双向排序"
                              onClick={() =>
                                toggleColumnSort("clones_asc", "clones_desc")
                              }
                            >
                              <span className="inline-flex items-center gap-1 justify-center">
                                <span>90天新包</span>
                                {sort === "clones_asc" ? (
                                  <ArrowUp className="inline size-3 text-emerald-500" />
                                ) : sort === "clones_desc" ? (
                                  <ArrowDown className="inline size-3 text-emerald-500" />
                                ) : null}
                              </span>
                            </th>
                            <th className="py-2.5 px-2.5">缺失语系</th>
                            <th className="py-2.5 px-2.5">榜首竞品</th>
                            <th className="py-2.5 pl-2 pr-4 text-right">操作</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/55">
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
                            const isShortlisted = shortlistKeywords.includes(
                              item.keyword
                            );
                            const isFocused = focusedRowIdx === idx;

                            return (
                              <tr
                                key={item.keyword}
                                ref={(el) => {
                                  rowRefs.current[item.keyword] = el;
                                }}
                                onMouseEnter={() => setFocusedRowIdx(idx)}
                                onClick={() =>
                                  openDetail(item.keyword, "competitors")
                                }
                                className={cn(
                                  "group cursor-pointer transition-colors",
                                  isFocused
                                    ? "bg-accent/65"
                                    : "hover:bg-accent/40"
                                )}
                              >
                                <td className="relative py-2.5 pl-4 pr-2 font-mono text-[11px] text-muted-foreground tabular-nums">
                                  {isFocused ? (
                                    <span className="absolute left-0 top-1.5 bottom-1.5 w-[2.5px] rounded-r-full bg-emerald-500" />
                                  ) : null}
                                  {idx + 1}
                                </td>

                                <td className="py-2.5 px-2.5 max-w-[245px]">
                                  <div className="flex items-center gap-1.5">
                                    <span className="truncate font-semibold text-foreground group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
                                      {item.keyword}
                                    </span>
                                    {item.depth >= 1 ? (
                                      <Badge
                                        variant="blue"
                                        className="px-1 py-0 text-[9.5px] shrink-0"
                                      >
                                        长尾
                                      </Badge>
                                    ) : null}
                                    {item.asa_popularity !== null &&
                                    item.asa_popularity !== undefined ? (
                                      <MetricAuditTooltip
                                        audit={buildAsaAudit(item)}
                                      >
                                        <Badge
                                          variant="emerald"
                                          className="px-1.5 py-0 font-mono text-[9.5px] shrink-0"
                                        >
                                          SP {item.asa_popularity}
                                        </Badge>
                                      </MetricAuditTooltip>
                                    ) : null}
                                  </div>
                                  <div className="truncate text-[10.5px] text-muted-foreground mt-0.5">
                                    {item.category}
                                    {item.pain_target_count > 0
                                      ? ` · ${item.pain_target_count} 款痛点靶子`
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
                                          "inline-flex w-10 justify-center rounded-md border px-1 py-0.5 font-mono text-[11px] font-bold tabular-nums",
                                          scoreColorClass(score, isPending)
                                        )}
                                      >
                                        {isPending ? "--" : score.toFixed(1)}
                                      </span>
                                      <div className="w-11 hidden sm:block">
                                        <Progress
                                          value={score}
                                          max={100}
                                          indicatorClassName={
                                            score >= 70
                                              ? "bg-emerald-500"
                                              : score >= 55
                                                ? "bg-blue-500"
                                                : "bg-muted-foreground/70"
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
                                          className="px-1.5 py-0 text-[10px] font-mono"
                                        >
                                          {
                                            item.replicability.dominant_engine
                                              .shortLabel
                                          }{" "}
                                          {
                                            item.replicability.dominant_engine
                                              .pct
                                          }
                                          %
                                        </Badge>
                                      </MetricAuditTooltip>
                                    ) : null}
                                    {sigs.slice(0, 1).map((k) => {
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
                                        <div className="font-semibold text-emerald-600 dark:text-emerald-400">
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
                                          下载
                                        </div>
                                      </div>
                                    ) : (
                                      <span className="text-[11px] text-muted-foreground">
                                        {mrrEst?.monthly_downloads_mid > 0
                                          ? `${formatCompactCount(mrrEst.monthly_downloads_mid)} 下载`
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
                                        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10.5px] font-medium",
                                        clones < 3
                                          ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                          : clones <= 4
                                            ? "bg-amber-500/10 text-amber-700 dark:text-amber-300"
                                            : "bg-rose-500/10 text-rose-700 dark:text-rose-300"
                                      )}
                                    >
                                      <span
                                        className={cn(
                                          "size-1.5 rounded-full",
                                          clones < 3
                                            ? "bg-emerald-500"
                                            : clones <= 4
                                              ? "bg-amber-500"
                                              : "bg-rose-500"
                                        )}
                                      />
                                      {clones < 3
                                        ? `安全 ${clones}`
                                        : clones <= 4
                                          ? `温和 ${clones}`
                                          : `拥挤 ${clones}`}
                                    </span>
                                  </MetricAuditTooltip>
                                </td>

                                <td className="py-2.5 px-2.5">
                                  {(item.missing_locales_hint || []).length >
                                  0 ? (
                                    <div className="flex flex-wrap gap-1">
                                      {item.missing_locales_hint
                                        .slice(0, 3)
                                        .map((loc: string) => (
                                          <span
                                            key={loc}
                                            className="rounded border border-border/80 bg-muted/60 px-1 py-0 font-mono text-[9.5px] text-muted-foreground"
                                          >
                                            {loc}
                                          </span>
                                        ))}
                                    </div>
                                  ) : (
                                    <span className="text-[11px] text-muted-foreground/70">
                                      齐全
                                    </span>
                                  )}
                                </td>

                                <td
                                  className="py-2.5 px-2.5 max-w-[185px]"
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
                                        className="flex w-full items-center gap-1.5 rounded-md border border-blue-500/30 bg-blue-500/10 px-1.5 py-0.5 text-left text-[10.5px] font-medium text-blue-700 hover:bg-blue-500/20 dark:text-blue-300 cursor-pointer"
                                      >
                                        <span className="shrink-0 font-mono font-bold">
                                          #{matchedComp.rank}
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
                                        title={`点击查看榜首 ${top1.name} 的 360° 应用拆解`}
                                        className="flex w-full items-center gap-1.5 min-w-0 rounded-md px-1 py-0.5 text-left hover:bg-muted/80 cursor-pointer"
                                      >
                                        {top1.icon_url_100 ? (
                                          <img
                                            src={top1.icon_url_100}
                                            loading="lazy"
                                            alt=""
                                            className="size-5 shrink-0 rounded border border-border/60 object-cover"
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
                                      title="加入赛道同屏 PK 对比篮 (快捷键 P)"
                                      onClick={() => toggleCompareTrack(item)}
                                      className={cn(
                                        inPk &&
                                          "border-emerald-500/35 text-emerald-700 dark:text-emerald-300"
                                      )}
                                    >
                                      <Scale className="size-3" />
                                      <span className="hidden xl:inline">
                                        {inPk ? "已PK" : "PK"}
                                      </span>
                                    </Button>
                                    <Button
                                      variant={
                                        isShortlisted ? "default" : "ghost"
                                      }
                                      size="xs"
                                      title="加入/移出投委会立项组合沙盘 (快捷键 S)"
                                      onClick={() =>
                                        toggleShortlist(item.keyword)
                                      }
                                    >
                                      <Star
                                        className={cn(
                                          "size-3",
                                          isShortlisted
                                            ? "fill-current"
                                            : "text-amber-500"
                                        )}
                                      />
                                    </Button>
                                    <Button
                                      variant="outline"
                                      size="xs"
                                      title="一键复制 Cursor 全栈立项规格书"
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
                                      <Copy className="size-3" />
                                      <span className="hidden 2xl:inline">
                                        立项包
                                      </span>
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
                  </>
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
                      const isShortlisted = shortlistKeywords.includes(
                        item.keyword
                      );

                      return (
                        <Card
                          key={item.keyword}
                          className="group flex flex-col justify-between transition-all hover:border-foreground/20 hover:shadow-md"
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
                                    <h2 className="truncate text-[15px] font-semibold tracking-tight group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
                                      {item.keyword}
                                    </h2>
                                    {item.depth >= 1 ? (
                                      <Badge
                                        variant="blue"
                                        className="px-1.5 py-0 text-[10px]"
                                      >
                                        长尾
                                      </Badge>
                                    ) : null}
                                    {item.asa_popularity !== null &&
                                    item.asa_popularity !== undefined ? (
                                      <Badge
                                        variant="emerald"
                                        title="采自 Apple Ads 官方接口精确搜索热度"
                                        className="px-1.5 py-0 font-mono text-[10px]"
                                      >
                                        SP {item.asa_popularity}
                                      </Badge>
                                    ) : null}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted-foreground tabular-nums">
                                    <span>{item.category}</span>
                                    <span>·</span>
                                    <span>
                                      中位评论{" "}
                                      {formatCompactCount(
                                        item.median_rating_count || 0
                                      )}
                                    </span>
                                    <span>·</span>
                                    <span>90天新包 {clones}</span>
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
                                  <ScoreRing
                                    score={score}
                                    isPending={isPending}
                                    size={44}
                                    label={isPending ? "待扫" : "胜率"}
                                  />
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
                                      <Badge
                                        variant="outline"
                                        className="font-mono text-[10px]"
                                      >
                                        {
                                          item.replicability.dominant_engine
                                            .shortLabel
                                        }{" "}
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
                                      indicatorClassName="bg-emerald-500"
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
                                      indicatorClassName="bg-rose-500"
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
                                      indicatorClassName="bg-blue-500"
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
                                      indicatorClassName="bg-violet-500"
                                    />
                                  </div>
                                </div>
                              ) : null}

                              {(item.top_competitors || []).length > 0 ? (
                                <div className="divide-y divide-border/55 rounded-xl border border-border/75 bg-muted/25 overflow-hidden">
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
                                          title="点击查看 360° 详情弹窗"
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
                                              #{c.rank} {c.name}
                                            </span>
                                          </div>
                                          <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                                            {c.rating ?? "-"}★ (
                                            {formatCompactCount(
                                              c.rating_count || 0
                                            )}
                                            ){prices ? ` · ${prices}` : ""}
                                          </span>
                                        </div>
                                      );
                                    })}
                                </div>
                              ) : null}

                              {pq ? (
                                <div className="rounded-lg border-l-2 border-rose-500/70 bg-rose-500/[0.05] px-2.5 py-2 text-[11.5px] leading-relaxed text-muted-foreground">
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
                              variant={isShortlisted ? "default" : "outline"}
                              size="sm"
                              onClick={() => toggleShortlist(item.keyword)}
                            >
                              <Star
                                className={cn(
                                  "size-3.5",
                                  isShortlisted
                                    ? "fill-current"
                                    : "text-amber-500"
                                )}
                              />
                              {isShortlisted ? "已入池" : "入池"}
                            </Button>
                            <Button
                              variant="emerald"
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
                              立项包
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
                                  label: "边缘深抓 L5 商店页 + 评论",
                                  icon: (
                                    <Sparkles className="size-3.5 text-emerald-500" />
                                  ),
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
              </div>
            )}
          </div>
        </main>
      </div>

      {/* Subtle Dismissible Keyboard Superpower Hint Bar (Desktop) */}
      {showKeyHint && isTracksView && items.length > 0 && !pkModalOpen && comparedTrackObjects.length === 0 && comparedApps.length === 0 ? (
        <div className="fixed bottom-3.5 left-1/2 z-30 hidden -translate-x-1/2 lg:flex items-center gap-3 rounded-full border border-border/80 bg-popover/90 px-3.5 py-1.5 text-[11px] text-muted-foreground shadow-lg backdrop-blur-md">
          <span className="inline-flex items-center gap-1">
            <kbd className="rounded border border-border bg-muted px-1 py-0 font-mono text-[10px] text-foreground">
              J/K
            </kbd>
            选行
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className="rounded border border-border bg-muted px-1 py-0 font-mono text-[10px] text-foreground">
              Enter
            </kbd>
            解剖
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className="rounded border border-border bg-muted px-1 py-0 font-mono text-[10px] text-foreground">
              P
            </kbd>
            PK对比
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className="rounded border border-border bg-muted px-1 py-0 font-mono text-[10px] text-foreground">
              S
            </kbd>
            入池
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className="rounded border border-border bg-muted px-1 py-0 font-mono text-[10px] text-foreground">
              ⌘K
            </kbd>
            快搜
          </span>
          <button
            type="button"
            aria-label="隐藏快捷键提示"
            onClick={() => setShowKeyHint(false)}
            className="ml-0.5 rounded-full p-0.5 hover:bg-muted hover:text-foreground cursor-pointer"
          >
            <X className="size-3" />
          </button>
        </div>
      ) : null}

      {/* Right Slide-Over Venture Dossier Sheet with Prev/Next Stepper */}
      <Sheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        headerNav={
          activeDetailIndex >= 0 ? (
            <div className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-background/80 p-0.5">
              <button
                type="button"
                disabled={activeDetailIndex <= 0}
                onClick={() => stepActiveDetail(-1)}
                title="上一条赛道 (快捷键 K / ↑)"
                aria-label="上一条赛道"
                className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-35 cursor-pointer"
              >
                <ChevronUp className="size-3.5" />
              </button>
              <span className="px-1 font-mono text-[10px] text-muted-foreground tabular-nums">
                {activeDetailIndex + 1}/{items.length}
              </span>
              <button
                type="button"
                disabled={activeDetailIndex >= items.length - 1}
                onClick={() => stepActiveDetail(1)}
                title="下一条赛道 (快捷键 J / ↓)"
                aria-label="下一条赛道"
                className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-35 cursor-pointer"
              >
                <ChevronDown className="size-3.5" />
              </button>
            </div>
          ) : null
        }
        title={
          activeDetail ? (
            <span className="inline-flex items-center gap-2">
              <span>{activeDetail.keyword}</span>
              <Badge variant="emerald" className="font-mono text-[10.5px]">
                {Number(activeDetail.opportunity_score || 0).toFixed(1)} 分
              </Badge>
            </span>
          ) : (
            "赛道全维解剖"
          )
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
                <span className="hidden sm:inline">
                  {shortlistKeywords.includes(activeDetail.keyword)
                    ? "已入池"
                    : "入池"}
                </span>
              </Button>
            ) : null}
            {activeIcMemo ? (
              <Button
                variant="outline"
                size="sm"
                className="hidden md:inline-flex"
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
              variant="emerald"
              size="sm"
              onClick={async () => {
                if (activeDetail?.cursor_context_markdown) {
                  await copyToClipboard(activeDetail.cursor_context_markdown);
                  toast.success(`已复制「${activeDetail.keyword}」完整立项包`);
                }
              }}
            >
              <Copy className="size-3.5" />
              立项包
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
            <div className="flex flex-wrap items-center gap-1.5">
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
                  独立估值报告
                  <ArrowUpRight className="size-3.5" />
                </Button>
              ) : null}
              <Button
                variant="outline"
                size="sm"
                loading={enriching}
                onClick={enrichActiveKeyword}
              >
                <Sparkles className="size-3.5 text-emerald-500" />
                深抓 L5
              </Button>
            </div>
          </div>

          {activeDetail?.replicability && !loadingDetail ? (
            <TrackReplicabilityBanner
              replicability={activeDetail.replicability}
            />
          ) : null}

          {activeVentureThesis && !loadingDetail ? (
            <div className="grid grid-cols-3 gap-2 sm:gap-2.5 rounded-xl border border-amber-500/25 bg-amber-500/[0.04] p-2.5 sm:p-3 text-xs">
              <div>
                <div className="flex items-center gap-1 text-[10px] sm:text-[10.5px] text-muted-foreground">
                  <ProvenanceDot tier="estimated" />
                  <span className="truncate">8% 份额 ARR</span>
                </div>
                <div className="mt-0.5 font-mono text-xs sm:text-sm font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {formatCompactUsd(
                    activeVentureThesis.scenarios[1].net_arr_usd
                  )}
                  /年
                </div>
              </div>
              <div>
                <div className="text-[10px] sm:text-[10.5px] text-muted-foreground truncate">
                  退出估值 (4.2x)
                </div>
                <div className="mt-0.5 font-mono text-xs sm:text-sm font-bold tabular-nums">
                  {formatCompactUsd(
                    activeVentureThesis.scenarios[1].exit_valuation_usd
                  )}
                </div>
              </div>
              <div>
                <div className="text-[10px] sm:text-[10.5px] text-muted-foreground truncate">
                  最高 CPT 出价
                </div>
                <div className="mt-0.5 font-mono text-xs sm:text-sm font-bold tabular-nums">
                  ${activeVentureThesis.unit_economics.max_asa_cpt_usd}
                </div>
              </div>
            </div>
          ) : null}

          {loadingDetail || !activeDetail ? (
            <div className="space-y-3 py-2">
              <Skeleton className="h-24 w-full rounded-xl" />
              <Skeleton className="h-36 w-full rounded-xl" />
              <Skeleton className="h-36 w-full rounded-xl" />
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
                                {c.rating ?? "-"}★ (
                                {formatCompactCount(c.rating_count || 0)})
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
                              360°曲线
                            </Button>
                          </div>
                          {c.subtitle ? (
                            <div className="text-xs font-medium text-foreground/85">
                              {c.subtitle}
                            </div>
                          ) : null}
                          <div className="text-[11px] text-muted-foreground">
                            {c.seller_name} · v{c.version || "?"} ·{" "}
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
                                  官网 ↗
                                </a>
                              </>
                            ) : null}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                            <ProvenanceBadge tier="official" />
                            <span>官方内购价目：{iaps}</span>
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
                        <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
                          {c.screenshot_urls
                            .slice(0, 7)
                            .map((u: string, i: number) => (
                              <a
                                key={i}
                                href={u}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="shrink-0 overflow-hidden rounded-lg border border-border transition-transform hover:scale-[1.02]"
                              >
                                <img
                                  src={u}
                                  loading="lazy"
                                  alt={`${c.name} screenshot ${i + 1}`}
                                  className="h-44 w-auto object-cover"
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
            <div className="space-y-3">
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
                            className="rounded-lg border-l-2 border-rose-500/70 bg-rose-500/[0.05] px-2.5 py-1.5 text-[11px] text-muted-foreground"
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
                  暂无 1–2 星差评样本，可点击右上角「深抓 L5」立即补齐。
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
                    下载 IC 备忘录 (.md)
                  </Button>
                ) : null}
                <Button
                  variant="emerald"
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
                  下载 Cursor 规格书 (.md)
                </Button>
              </div>
              <pre className="overflow-x-auto rounded-xl border border-border bg-muted/40 p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap">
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

      {/* Mobile Native Frosted-Glass Bottom Tab Bar (Thumb-Zone Navigation) */}
      <nav
        aria-label="移动端底部主导航"
        className="lg:hidden fixed inset-x-0 bottom-0 z-40 border-t border-border/85 bg-card/92 backdrop-blur-xl pb-safe shadow-[0_-4px_20px_rgba(0,0,0,0.08)]"
      >
        <div className="grid grid-cols-5 h-14 max-w-lg mx-auto">
          {[
            {
              id: "tracks",
              label: "赛道",
              icon: Radar,
              active: isTracksView,
              onClick: () => selectWorkspaceModule("table"),
            },
            {
              id: "apps",
              label: "应用库",
              icon: Smartphone,
              active: viewMode === "apps",
              onClick: () => selectWorkspaceModule("apps"),
            },
            {
              id: "movers",
              label: "异动",
              icon: Activity,
              active: viewMode === "movers",
              liveDot: true,
              onClick: () => selectWorkspaceModule("movers"),
            },
            {
              id: "acquisitions",
              label: "并购",
              icon: Crosshair,
              active: viewMode === "acquisitions",
              onClick: () => selectWorkspaceModule("acquisitions"),
            },
            {
              id: "more",
              label: "更多",
              icon: Menu,
              active:
                mobileNavOpen ||
                viewMode === "empires" ||
                viewMode === "portfolio",
              badge:
                shortlistKeywords.length +
                comparedTrackObjects.length +
                comparedApps.length,
              onClick: () => setMobileNavOpen(true),
            },
          ].map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={tab.onClick}
                className={cn(
                  "relative flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors cursor-pointer active:scale-95",
                  tab.active
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-muted-foreground"
                )}
              >
                {tab.active ? (
                  <span className="absolute top-0 inset-x-4 h-[2px] rounded-b-full bg-emerald-500" />
                ) : null}
                <span className="relative">
                  <Icon className="size-[18px]" />
                  {tab.liveDot ? (
                    <span className="absolute -right-1 -top-0.5 size-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  ) : null}
                  {tab.badge && tab.badge > 0 ? (
                    <span className="absolute -right-2.5 -top-1 inline-flex min-w-3.5 items-center justify-center rounded-full bg-emerald-500 px-1 font-mono text-[8.5px] font-bold text-white dark:text-slate-950">
                      {tab.badge}
                    </span>
                  ) : null}
                </span>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Global ⌘K Command Palette */}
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
        onSwitchView={(nextMode) => {
          setViewMode(nextMode);
          if (nextMode === "table" || nextMode === "cards") {
            setTracksLayout(nextMode);
          }
        }}
        onApplyPreset={applyPreset}
        onExportCsv={handleExportCsv}
      />
    </div>
  );
}
