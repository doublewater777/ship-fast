/**
 * ShipFast Single-Source-of-Truth Methodology, Confidence & Audit Specification.
 *
 * Consumed by:
 *   1. `/how-it-works` interactive whitepaper & live verifier page
 *   2. `<MetricAuditTooltip />` hover/click audit cards across every screen
 *   3. ShipFast MCP Server (`shipfast_audit_methodology` tool & `shipfast://methodology` resource)
 *
 * Principle: V1 prioritizes CREDIBILITY and AUDITABILITY over black-box hype.
 * Every number must declare its exact tier, confidence, source endpoint, formula, and blind spots
 * so any founder, investor, or reviewer can inspect and challenge any step of the pipeline.
 */

import {
  CALIBRATION_BENCHMARKS,
  CALIBRATION_SUMMARY,
} from "./calibration-benchmarks.js";

export const PROVENANCE_TIERS = {
  official: {
    id: "official",
    label: "🍏 苹果官方实测",
    shortLabel: "🍏 官方实测",
    confidenceDefault: "high",
    confidenceLabel: "客观事实 · 100% 可复核",
    summary:
      "100% 来自 Apple 官方公开接口原始返回字段（Search Hints / iTunes Search / Lookup / RSS Charts & Reviews / MZStore IAP / Apple Ads API v1），零估算、零二次篡改，可直接点击官方链接核对。",
  },
  ai: {
    id: "ai",
    label: "🧠 规则/AI 推演",
    shortLabel: "🧠 规则推演",
    confidenceDefault: "medium",
    confidenceLabel: "透明规则 · 可逐项审阅",
    summary:
      "基于上述苹果官方实测字段按公开公式/规则加权合成（胜率总分、S/A/B/D 可复制性评级、五维起量归因配比、痛点聚类）。非苹果官方标签，每项均公示公式与实时入参，欢迎挑错。",
  },
  estimated: {
    id: "estimated",
    label: "📐 财务模型估算",
    shortLabel: "📐 模型估算",
    confidenceDefault: "medium",
    confidenceLabel: "区间测算 · 非后台真实账单",
    summary:
      "Apple 从不向第三方公开竞品真实下载量与内购营收。本模型以官方实测评论增速/榜单位次/L5 内购档位为输入，结合行业基准漏斗参数输出低-中-高区间，且支持在详情页拖动滑块修改全部假设。",
  },
};

export const CONFIDENCE_LEVELS = {
  high: {
    id: "high",
    label: "高确信度",
    badge: "高确信度",
    criteria:
      "直接来自 Apple 官方接口实测；或财务模型同时具备「L4 近 30 天评论增速 / 美区畅销榜锚点」与「L5 实测内购价目表 / 付费买断价」。",
  },
  medium: {
    id: "medium",
    label: "中确信度",
    badge: "中确信度",
    criteria:
      "基于官方元数据按确定性公式推演（如胜率分、可复制性、五维归因）；或财务模型含评分数与类目基准定价但缺少完整 L5 内购明细。",
  },
  low: {
    id: "low",
    label: "低确信度 · 仅参考",
    badge: "低确信度",
    criteria:
      "样本量偏小、尚未补抓 L5 内购价目表、缺少多日时序快照，或竞品主要靠广告/站外 Web 订阅变现导致 App Store 可见信号不足。",
  },
};

export const PIPELINE_STAGES = [
  {
    id: "L1",
    code: "L1 · 搜索联想词",
    title: "Apple Search Hints 自动补全拓展",
    tier: "official",
    confidence: "high",
    endpoint: "https://search.itunes.apple.com/WebObjects/MZSearchHints.woa/wa/hints?clientApplication=Software&term={keyword}",
    verifyUrlExample: "https://search.itunes.apple.com/WebObjects/MZSearchHints.woa/wa/hints?clientApplication=Software&term=time+card",
    captures: ["App Store 官方实时搜索联想词", "官方 priority 热度排序值", "Depth=1 长尾细分词自动入队"],
    blindSpots: ["仅反映 US 美区英文输入联想", "priority 为相对排序分，不等同于绝对月搜索量"],
  },
  {
    id: "L2",
    code: "L2 · 搜索自然排位",
    title: "App Store 关键词 Top-20 竞品排位",
    tier: "official",
    confidence: "high",
    endpoint: "https://itunes.apple.com/search?term={keyword}&country=us&entity=software&limit=20",
    verifyUrlExample: "https://itunes.apple.com/search?term=time+card+calculator&country=us&entity=software&limit=20",
    captures: ["关键词自然搜索 Top-20 App ID 与名次", "前 20 名中位评分数", "近 90 天低评跟风新包数（拥挤度）"],
    blindSpots: ["iTunes Search API 排位与真机 App Store 实时个性化排位可能存在 1–3 名微小差异", "不包含 Apple Ads 顶部广告位"],
  },
  {
    id: "L3",
    code: "L3 · 应用全量档案",
    title: "iTunes Lookup 44 字段官方元数据",
    tier: "official",
    confidence: "high",
    endpoint: "https://itunes.apple.com/lookup?id={app_id}&country=us",
    verifyUrlExample: "https://itunes.apple.com/lookup?id=1498924279&country=us",
    captures: ["总评分数与星级、当前版本星级", "上架日期（age_days）与最近更新（days_since_update）", "开发者 artist_id（矩阵厂牌识别）、支持语系清单（缺失 DE/JA/FR/ES/ZH）", "买断价格、截图、版本号、隐私与描述原文"],
    blindSpots: ["不返回内购订阅价目表（需靠 L5 补齐）", "rating_count 是历史累计总评分，老品可能靠早期存量维持高基数"],
  },
  {
    id: "L4",
    code: "L4 · 榜单与差评原声",
    title: "Apple RSS 三榜归档 + 真实用户 1–2★ 差评",
    tier: "official",
    confidence: "high",
    endpoint: "https://itunes.apple.com/us/rss/customerreviews/id={app_id}/sortBy=mostRecent/json",
    verifyUrlExample: "https://itunes.apple.com/us/rss/customerreviews/id=1498924279/sortBy=mostRecent/json",
    captures: ["美区 5 大分类 Free / Paid / Grossing Top-100 榜单排位", "近 30 天文字评论增速（est_monthly_written_reviews）", "1–2★ 真实差评原文、版本号、时间（用于痛点聚类与社媒线索抽取）"],
    blindSpots: ["RSS 接口单次最多返回最近约 50–100 条文字评论，超高频大 App 的 30 天增速会按时间跨度外推", "只含带文字的评论，不含只点星级不写字的评分"],
  },
  {
    id: "L5",
    code: "L5 · 商店页内购价目",
    title: "Apple MZStore 真实 IAP 订阅档位抓取",
    tier: "official",
    confidence: "high",
    endpoint: "https://itunes.apple.com/WebObjects/MZStore.woa/wa/viewSoftware?id={app_id}&mt=8",
    verifyUrlExample: "https://apps.apple.com/us/app/id1498924279",
    captures: ["真实周付 / 月付 / 年付 / 终身买断 IAP 档位名称与美元价格", "副标题、历史 25 次发版记录、评分直方图、相关推荐应用"],
    blindSpots: ["Apple 对高频抓取会触发临时 403 冷却（系统已内置熔断器与每日巡航分批补齐）", "尚未抓到 L5 的竞品若带内购徽章，营收模型会降级使用类目基准价并降低确信度"],
  },
  {
    id: "ASA",
    code: "ASA · 官方搜索热度",
    title: "Apple Ads Platform API v1 官方 Search Popularity",
    tier: "official",
    confidence: "high",
    endpoint: "Apple Ads API v1 /searchterms (ES256 JWT Official Auth, US)",
    verifyUrlExample: "https://ship-fast-radar.panyang20020203.workers.dev/api/opportunities?sort=asa_desc&limit=10",
    captures: ["官方精确搜索热度 SP（1–100，非第三方猜测）", "同品类内热度（asa_popularity_in_genre）与品类排名（asa_rank_in_genre）", "7,500+ 官方热词库逆向筛选非品牌高潜工具词"],
    blindSpots: ["Apple Ads 仅向头部与高热词返回精确 SP，极长尾冷门词可能无官方 SP（界面会明确标为「未匹配」而非伪造）"],
  },
  {
    id: "P2",
    code: "P2 · 多日时序巡航与异动",
    title: "每日快照斜率 + 三引擎异动检测（价格 / 黑马 / 差评）",
    tier: "official",
    confidence: "high",
    endpoint: "scripts/daily_patrol.py -> app_snapshots + app_price_snapshots + radar_anomalies",
    verifyUrlExample: "https://ship-fast-radar.panyang20020203.workers.dev/api/anomalies",
    captures: ["多日真实评分数增量 Δratings / Δdays 与榜单名次跃升", "前后两日 IAP 价格指纹 diff（涨价/降价/新增订阅档）", "高客单老品当前版星级塌方（current_version_rating 显著低于历史总分）"],
    blindSpots: ["需要至少 2 个不同日期的快照才能计算真实多日斜率（当前已具备 2026-12-04 → 2026-12-07 真实 3 日斜率，持续每日累积）"],
  },
];

export const SCORING_FORMULAS = {
  win_score: {
    id: "win-score",
    title: "胜率总分（0–100 分）",
    tier: "ai",
    confidence: "medium",
    codeRef: "radar/scanner.py::classify_four_signals_and_score",
    formula: "总分 = 真实需求(0–25) + 老品痛点(0–30) + 竞争与套利(0–25) + 交付安全(0–20)",
    components: [
      {
        name: "1. 真实需求 (0–25)",
        rules: [
          "前20名中位评分数在 30–15,000 得 +13；>15,000 得 +10；≥8 或 Top5 最大评分数 ≥80 得 +7",
          "Top5 最高月文字评论增速 ≥10 得 +12；≥3 得 +9；≥1 得 +5",
          "存在 ≥1 款新秀黑马（≤120天起量）额外 +4，上限封顶 25 分",
        ],
      },
      {
        name: "2. 老品痛点 (0–30)",
        rules: [
          "痛点靶子竞品数 × 7.5（上限 18 分）",
          "Top5 中低分(<4.2★ 且 ≥25评) × 5 + 断更(≥270天且 ≥25评) × 4（上限 12 分）",
          "Top5 存在重度差评集中样本（≥8条 1–2★ 且总评 ≥100）额外 +4，上限封顶 30 分",
        ],
      },
      {
        name: "3. 竞争、长尾与跨区套利 (0–25)",
        rules: [
          "基础分 14 分",
          "近 90 天克隆新包 ≥5 款直接 -14（踩踏红海）；3–4 款 -6",
          "Top3 存在评分≥4.7★且评分数>50,000的巨头：3款 -10；2款 -5",
          "命中长尾红利信号 +4；Top5 有效竞品平均缺失一线语系(DE/JA/FR/ES/ZH) × 1.6（上限 +7），区间 [0, 25]",
        ],
      },
      {
        name: "4. 交付与成本安全 (0–20)",
        rules: [
          "纯本地端侧运算（on_device，零云端 API 边际成本）得 19 分；依赖云端 AI/后端推理得 15 分",
          "若命中品牌词/导航词过滤规则，直接短路降级为 15 分并移出 DONE 队列",
        ],
      },
    ],
    blindSpots: [
      "胜率分衡量的是「独立开发者切入的性价比」，不等于市场盘子绝对大小（部分大词因巨头林立得分反而低于细分长尾词）",
      "当前交付安全分按关键词意图类型归类，尚未结合单品具体技术复杂度做代码级评估",
    ],
  },
  replicability: {
    id: "replicability",
    title: "6 维研究优先级评分（S / A / B / D，非成功概率）与五维起量归因",
    tier: "ai",
    confidence: "medium",
    codeRef: "src/lib/growth-attribution.js::analyzeCompetitorGrowth & analyzeTrackReplicability",
    formula:
      "研究优先级分 = 市场规模(26%) + 进入可行性(28%) + 获客匹配(20%) + 付费验证(16%) + 净利安全(10%) − 硬排雷扣分；同时独立展示 证据确信度(0–100)",
    grades: [
      { grade: "S", rule: "P0 优先调研：无硬排雷 且 优先级分 ≥ 75 且 市场规模 ≥ 48 且 进入可行 ≥ 65 且 90天克隆 ≤ 2 且 至少 1 款已验证付费" },
      { grade: "A", rule: "P1 推荐调研：无硬排雷 且 优先级分 ≥ 60 且 进入可行 ≥ 52" },
      { grade: "B", rule: "P2 需预算/小盘验证：无硬排雷 且 45 ≤ 优先级分 < 60（买量盘或极小长尾盘）" },
      { grade: "D", rule: "暂缓/高风险：触发硬排雷（硬件绑定≥2 / 巨头垄断≥3 / 网红IP≥2 / 克隆踩踏≥6）或 优先级分 < 45" },
    ],
    engines: [
      "🔍 ASO 搜索刚需：基准18；标题/副标题完整含核心词 +38，词根覆盖≥65% +26；命中联想词 +5/词(上限14)；独立小团队(≤2款包且非巨头) +16",
      "⏳ 老品先发存量：基准8；上架≥6年 +42，≥3.3年 +24；断更≥180天且老品 +20；上架≥4年且<4.35★ +12",
      "💰 买量矩阵投流：基准10；同厂牌≥8款包 +44，≥4款 +28；周付/高客单硬付费墙 +22；评论实锤提及广告下载 +14/条(上限28)",
      "📱 短视频视觉钩子：基准8；评论提及 TikTok/Reddit/IG/YouTube +16/条(上限45)；具备拍照/识别/小组件视觉钩子 +22；新包脉冲起量 +24",
      "🍎 编辑推荐/巨头生态：基准5；大厂/国民品牌 +60；专属硬件绑定 +50；编辑推荐/奖项 +36；≥6万评且标题不含词根 +32",
    ],
    blindSpots: [
      "五维百分比是规则引擎对公开特征的归一化权重，不是 App Store Connect 后台真实流量渠道占比",
      "若竞品在站外投放大量 Web-to-App 广告但不在商店评论里留下痕迹，买量占比可能被低估",
    ],
  },
  revenue_model: {
    id: "revenue-model",
    title: "分周期 Cohort 订阅 MRR 与一次性月收入分离模型（v1.3）",
    tier: "estimated",
    confidence: "medium",
    codeRef: "src/lib/revenue-estimator.js::estimateAppRevenue",
    formula:
      "total_monthly_revenue_mid = subscription_mrr_mid + onetime_monthly_revenue_mid，其中 ① subscription_mrr_mid = Σ(月下载 × 3.0%转化 × 周期占比 × 周期月均价 × 周期独立留存乘数)，② onetime_monthly_revenue_mid = 月下载 × 3.0%转化 × 买断价 × 1.0x（已移除旧含歧义字段 mrr_mid）",
    assumptions: [
      "IAP 采集与估算双向一致规则：仅含明确时间周期词（weekly/monthly/annual/6months/p1m 等，剔除 7 Days Trial 等免费试用后缀及 compressor/product/buy_premium 等非周期词干扰）的档位计入订阅；去广告（Remove Ads / noads）、消耗包（Minutes / Credits / Pack）与终身买断（Lifetime / Unlock）统一归入一次性买断",
      "分周期独立留存与占比（避免双档位中位数偏斜与周付高估）：年订占权 0.60 × 10.5x 留存、月订 0.25 × 3.8x、周订 0.15 × 1.8x（平均留存约 7.8 周，绝不按 8 个月算）、买断 1.0x 独立归入 onetime_monthly_revenue_mid",
      "评下载比：1 条文字评论 ≈ 250 次下载（0.4% 留评率）；1 个星级评分 ≈ 55 次下载（~1.8% 评分率）；仅对断更 ≥180 天的废弃包乘 0.55–0.78 衰减（不误伤持续增长的活跃老品）",
      "等效定价优先级：① L5 实测 IAP 分周期 Cohort → ② L3 付费买断价 → ③ 仅含 IAP 徽章时回退品类基准（标中/低确信度）→ ④ 无内购记 $0",
      "置信区间：含 L5 实测内购或畅销榜锚点给 ±38%（高确信度）；仅评分数+类目基准给 ±50%（中确信度）；缺内购信息标低确信度",
    ],
    blindSpots: [
      "完全不包含广告变现（AdMob / AppLovin）收入，也不包含 Web 端 Stripe 订阅流水",
      "激进弹窗诱导好评（SKStoreReviewController 首页连弹）的 App 会导致评下载比偏低、下载估算偏高",
      "单一固定 2.8% 转化率在硬付费墙（可达 6–10%）与免费工具（<1%）之间存在行业离散度，因此必须看低-中-高区间而非单点数值",
    ],
  },
  anomalies: {
    id: "anomalies",
    title: "P2 多日时序斜率与三引擎异动检测",
    tier: "official",
    confidence: "high",
    codeRef: "scripts/daily_patrol.py",
    formula:
      "每日采集 app_snapshots 与 app_price_snapshots，对比最近两个不同日期快照计算真实增量斜率（Δratings / Δdays）与价格指纹 SHA1 差异",
    engines: [
      "🚀 DARK_HORSE_BREAKOUT：多日评分数高速增长（≥20评/日 或 相对增幅显著）或美区分类榜跃升 ≥8 位",
      "💸 PRICE_CHANGE：同一 App 在不同快照日的前置价格或 IAP 档位指纹发生变化，或高客单周付/年付新入库告警",
      "🩸 REVIEW_CRASH_SPIKE：已变现竞品当前版本评分较历史总评分显著断崖下跌，或近 14 天 1–2★ 崩溃/涨价差评激增",
    ],
    blindSpots: [
      "当前时序起点为 2026-12-04，随每日 08:30 无人值守巡航运行，7日/14日/30日窗口斜率会逐日变得更精确",
    ],
  },
};

export const KNOWN_BLIND_SPOTS = [
  {
    id: "no-ad-revenue",
    severity: "HIGH",
    title: "不包含广告变现（AdMob）与站外 Web-to-App 流水",
    detail:
      "苹果商店页面仅暴露 IAP 订阅/买断价。纯靠插屏广告或落地页 Stripe 收费的竞品在 MRR 模型中会被低估甚至显示 $0。",
    howToCheck: "点开竞品 App Store 商店页与 1–2★ 差评，若大量用户吐槽 'too many ads' 即为广告变现。",
  },
  {
    id: "review-prompt-bias",
    severity: "MEDIUM",
    title: "诱导好评弹窗会导致下载量估算高估",
    detail:
      "不同 App 的评分弹窗时机差异极大：开屏强弹评分的 App 评下载比可能高达 1:12，而从不弹窗的老品可能低至 1:100，统一用 1:38 会产生个体偏差。",
    howToCheck: "结合该 App 是否进入美区 Top 100 榜单以及详情页「互动估值滑块」做敏感性测试。",
  },
  {
    id: "l5-coverage-gap",
    severity: "MEDIUM",
    title: "L5 实测内购覆盖率正在随每日巡航爬坡",
    detail:
      "受 Apple MZStore 接口 403 频率保护限制，当前已实测 108+ 款核心竞品 L5 IAP 档位；未补齐的竞品若带内购徽章会临时采用类目基准价（会在 Tooltip 明确标注为中/低确信度）。",
    howToCheck: "鼠标悬停任意 MRR 数字，即可看到该赛道 Top-5 中「几款为实测内购 vs 几款为基准估算」。",
  },
  {
    id: "rule-based-attribution",
    severity: "MEDIUM",
    title: "五维起量归因是公开特征推演，不是后台归因 SDK",
    detail:
      "没有任何第三方能拿到竞品 App Store Connect 来源报表。系统基于标题词根覆盖、上架年限、同厂牌应用数、高周付付费墙、评论社媒词提及推演渠道权重。",
    howToCheck: "悬停「起量归因」查看具体触发的实测证据条（Evidence）与评论原声引用。",
  },
  {
    id: "us-storefront-primary",
    severity: "LOW",
    title: "当前数据主采美区（US）App Store",
    detail:
      "所有搜索排位、评分数、L5 价格和官方 Apple Ads SP 均以美区为准；跨区套利信号通过检测美区头部竞品缺失 DE/JA/FR/ES/ZH 本地化语系推算。",
    howToCheck: "在详情页点击任意竞品的 Apple Lookup JSON，核对 `languageCodesISO2A` 字段。",
  },
];

export function buildMethodologyPayload(liveStats = null, liveHealth = null) {
  return {
    version: "shipfast-audit-v1",
    philosophy:
      "V1 核心目标是可信度与可审计性：每个数字标明血统与确信度、每条结论公示公式与实时入参、每条官方数据提供直达 Apple 原始接口的验证链接。",
    provenance_tiers: PROVENANCE_TIERS,
    confidence_levels: CONFIDENCE_LEVELS,
    pipeline_stages: PIPELINE_STAGES,
    scoring_formulas: SCORING_FORMULAS,
    known_blind_spots: KNOWN_BLIND_SPOTS,
    ground_truth_calibration: {
      summary: CALIBRATION_SUMMARY,
      benchmarks: CALIBRATION_BENCHMARKS,
    },
    live_telemetry: liveStats || liveHealth
      ? {
          done_tracks:
            liveHealth?.d1_probe?.done_tracks ??
            liveStats?.task_stages?.DONE ??
            null,
          official_asa_tracks:
            liveHealth?.d1_probe?.official_asa_tracks ?? null,
          l5_iap_apps: liveHealth?.d1_probe?.l5_iap_apps ?? null,
          snapshot_dates: liveHealth?.d1_probe?.snapshot_dates ?? null,
          active_anomalies: liveHealth?.d1_probe?.active_anomalies ?? null,
          r2_zero_read_snapshot_warm:
            liveHealth?.r2_zero_read_snapshot_warm ?? null,
        }
      : null,
  };
}
