# 机会雷达（Module 1）零丢弃全量数据源规范（Cloudflare D1 + R2 版）

本文档定义 `ship-fast` 项目第一核心模块 **机会雷达（Opportunity Radar）** 的 100% 零丢弃底层数据源架构。核心原则：**Apple 公开端点返回的任何结构化字段与原始 JSON 载荷一律不裁剪、不丢弃**，本地直写 `data/radar.sqlite`，并可通过 `scripts/export_to_cloudflare.py` 一键导出为 Cloudflare D1 结构化 SQL 与 Cloudflare R2 压缩 JSONL 归档。

## 一、L1–L5 全维度无损采集与原始载荷列

1. **L1 搜索意图全量裂变（`fetch_search_hints` -> `keyword_hints` + `keyword_tasks.raw_hints_json`）**
   - 端点：`MZSearchHints.woa/wa/hints`（带 `X-Apple-Store-Front` 商店头）
   - 保留内容：Apple 返回的**全部**下拉联想词（不再仅保留前 2 个入队词）、真实排名 `rank`、官方权重 `priority`、是否入队标记 `is_enqueued` 及完整原始 plist 转译 JSON。

2. **L2 五大高付费分类三榜监控（`fetch_category_chart` -> `apps.raw_chart_entry_json`）**
   - 端点：分类 RSS JSON（完整拉取 `topfreeapplications` / `toppaidapplications` / `topgrossingapplications` 各 Top 100）。
   - 保留内容：榜单名次、榜单类型、官方一句话摘要 `chart_summary`、版权声明 `rights`、图标、开发者链接及完整原始 `raw_chart_entry_json`。

3. **L3 真机搜索排序 + 44 字段无损详情 + 同厂矩阵（`lookup_apps` & `lookup_developer_apps` -> `apps.raw_lookup_json`）**
   - 保留你提到的及未提到的全部 Apple 官方字段：
     - **视觉与多媒体**：`icon_url_60` / `icon_url_100` / `icon_url_512`、`screenshot_urls_json`（iPhone 截图）、`ipad_screenshot_urls_json`（iPad 截图）、`appletv_screenshot_urls_json`。
     - **文案与迭代**：完整不截断 `description`、最新 `release_notes`、`version`、`release_date`、`last_updated`。
     - **作者与外链**：`artist_id`、`artist_name`、`seller_name`、`censored_name`、`artist_view_url`、`seller_url`（开发者独立官网）。
     - **双轨评分**：历史总评分 `rating` / `rating_count` + **当前最新版本独立评分** `current_version_rating` / `current_version_rating_count`（直接识别近期改版翻车或口碑回暖）。
     - **系统能力与商业属性**：`file_size_bytes`（安装包体积）、`minimum_os_version`、`content_advisory_rating`、`advisories_json`（敏感内容声明）、`supported_devices_json`、`features_json`（如 `iosUniversal`）、`is_game_center_enabled`、**`is_vpp_licensed`（Apple 企教批量采购 VPP 授权标记）**、`genres_json`、`languages_json`。
     - **开发者矩阵反查**：通过 `artist_id` 拉取同一开发者名下全部兄弟应用并写入 `app_relations`。

4. **L4 全星级评论与投票权重（`fetch_recent_reviews` -> `app_reviews` + `pain_reviews`）**
   - 同时支持 `mostRecent`（最新）与 `mostHelpful`（最高赞），**完整入库 1–5 星全部评论**（不丢弃 3–5 星好评，不设 8 条截断上限）。
   - 保留字段：`review_id`、`author_name`、`author_uri`、`rating`、`title`、完整 `body`、`version`、**有用票数 `vote_sum` / 总投票数 `vote_count`** 及单条 `raw_json`。

5. **L5 Apple Catalog API + 2MB SSR 全货架无损提取（`fetch_catalog_apps_rich` -> `apps.raw_web_json`）**
   - 兼容 `amp-api-edge` 批量接口与商店页 2MB `serialized-server-data` SSR JSON 树无损提取：
     - **副标题与促销文案**：`subtitle`、`promotional_text`。
     - **1–5 星精确分布直方图**：`rating_histogram_json`（`ratingCountList`）。
     - **内购与订阅全档位**：`iap_tiers_json`（订阅周期、价格、名称）。
     - **多代历史版本时间轴**：`version_history_json`（最多 25 个历史发版时间与日志，反推竞品迭代频率）。
     - **App 隐私营养标签**：`privacy_types_json`（跨 App 追踪 / 关联用户 / 未关联 / 不收集，反推三方归因与广告 SDK）。
     - **官方关联推荐图谱**：`similar_apps_json`（You Might Also Like 相似竞品）、`more_by_developer_json`、精选评价含**开发者官方回复 `developer_response`**、隐私政策 `privacy_policy_url` 与技术支持 `support_url`，以及完整 `raw_web_json`。

## 二、Apple 官方不公开的三个维度及雷达替代方案

- **精确下载量与真实收入（MRR / ARR）**：Apple 从不在任何公开接口披露他人的下载量与内购流水；本系统通过 `rating_count`、L4 近 30 天文字评论增速、`topgrossingapplications` 畅销榜名次与 `iap_tiers_json` 组合建模估算。
- **买量投放预算与广告素材**：Apple Search Ads 与信息流投放不在商店详情返回；可通过“同 `artist_id` 周订阅矩阵识别 + 隐私标签含追踪归因 SDK + Meta/TikTok 公开广告库穿透”交叉核验。
