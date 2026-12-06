import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import {
  captureSnapshotsAtEdge,
  checkWriteAuth,
  enrichKeywordAtEdge,
  jsonResponse,
  patrolChartsAtEdge,
  refreshSingleAppSnapshotAtEdge,
} from "../../lib/radar-service.js";

export const Route = createFileRoute("/api/scan/trigger")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!checkWriteAuth(request, env)) {
          return jsonResponse(
            {
              started: false,
              message: "需要提供有效的 RADAR_ADMIN_TOKEN 才可在公网触发云端抓取",
            },
            401
          );
        }
        const url = new URL(request.url);
        const country = (
          url.searchParams.get("country") ||
          (env as any).DEFAULT_COUNTRY ||
          "US"
        ).toUpperCase();
        const body = await request.json().catch(() => ({} as any));
        const mode = String(body.mode || "charts");

        if (mode === "enrich_keyword" && body.keyword) {
          const out = await enrichKeywordAtEdge(env, body.keyword, country);
          return jsonResponse({
            started: true,
            is_running: false,
            result: out,
            message: `⚡ 已在边缘节点完成「${body.keyword}」无损商店页 + 全星评论抓取并归档 R2`,
          });
        }

        if (mode === "snapshot_app" && body.app_id) {
          const out = await refreshSingleAppSnapshotAtEdge(
            env,
            String(body.app_id),
            country
          );
          return jsonResponse({
            started: true,
            is_running: false,
            result: out,
            message: `📈 已实时刷新 id${out.app_id} 今日快照${out.version_count > 0 ? `并提取 ${out.version_count} 个历史发版节点` : ""}`,
          });
        }

        if (mode === "snapshots") {
          const out = await captureSnapshotsAtEdge(env, country, 800);
          return jsonResponse({
            started: true,
            is_running: false,
            result: out,
            message: `📸 已完成 ${out.snapshots_written} 款重点竞品今日 (${out.snapshot_date}) 评分数与榜单快照采集！`,
          });
        }

        const out = await patrolChartsAtEdge(env, country);
        return jsonResponse({
          started: true,
          is_running: false,
          result: out,
          message: "🚀 已完成五大分类榜单巡检并写入今日快照 (D1 + R2)",
        });
      },
    },
  },
});
