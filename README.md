# ShipFast · Opportunity Radar（TanStack Start + Glisse + Cloudflare D1/R2）

出海 iOS 订阅工具「机会雷达」全栈系统：
- **全栈框架**：**TanStack Start**（`@tanstack/react-start` + `@cloudflare/vite-plugin`），SSR 首屏直出 + 文件路由 Server Routes + Cloudflare Workers 边缘运行。
- **前端组件库**：**Glisse**（`0kzh/glisse`，Apple iOS 26 / macOS Tahoe Liquid Glass 光学折射组件库），配套 Agent Skill 已安装至 `.agents/skills/glisse/`。
- **零丢弃双层无损仓**：本地 `data/radar.sqlite` 与云端 **Cloudflare D1（60+ 结构化索引列）+ R2（零出口费存放 `lookup.json` / `chart.json` / 2MB+ `web.json` / `reviews.json` 原始 JSON）**。

## 目录结构

- `src/routes/__root.tsx`：TanStack Start SSR 根文档（首屏注入 `glisse/styles.css` 与 `radar.css`）
- `src/routes/index.tsx`：机会雷达主页（`createServerFn` SSR 直读 D1 + Glisse Liquid Glass 全维看板）
- `src/routes/api/`：TanStack Start Server Routes（`stats.ts`、`opportunities.ts`、`opportunity.ts`、`raw.$.ts`、`sync.batch.ts`、`scan.trigger.ts`）
- `src/server.ts`：自定义 Cloudflare Worker 入口（封装 `@tanstack/react-start/server-entry` + 6 小时 Cron `scheduled()` 巡检）
- `src/lib/radar-service.js`：共享 D1 + R2 无损查询、同步与边缘抓取服务层
- `wrangler.toml` & `vite.config.ts`：TanStack Start + `@cloudflare/vite-plugin` + D1 + R2 配置
- `cloudflare/migrations/0001_init_radar.sql`：Cloudflare D1 关系表结构迁移脚本
- `radar/` & `scripts/`：Python 本地无损采集器、D1/R2 分片导出与一键同步脚本

## 常用命令

```bash
# 1. 本地开发（TanStack Start + workerd 模拟完整 D1 + R2 环境）
npm run cf:sync:local
npm run dev

# 2. 生产构建验证（生成 dist/server + dist/client 与 .wrangler/deploy/config.json）
npm run build

# 3. 首次登录并一键同步全量无损数据 + 部署至线上 Cloudflare Workers
npx wrangler login
npm run cf:sync:remote

# 4. 运行 Python + Node 全量离线回归测试
npm test
```
