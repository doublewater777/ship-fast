import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import {
  captureSnapshotsAtEdge,
  checkWriteAuth,
  crossVerifyTrackAtEdge,
  enrichKeywordAtEdge,
  jsonResponse,
  patrolChartsAtEdge,
  refreshSingleAppSnapshotAtEdge,
  syncAsaAtEdge,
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

        if (mode === "cross_verify_track" && body.keyword) {
          const out = await crossVerifyTrackAtEdge(env, body.keyword, country);
          return jsonResponse({
            started: true,
            is_running: false,
            result: out,
            message: `🔍 已完成「${body.keyword}」跨源硬事实核验：Google Play 同名包命中 ${out.google_play_matched_count}/${out.competitors_verified.length} 款 · Reddit 讨论采样已刷新`,
          });
        }

        if ((mode === "snapshot_app" || mode === "ingest_app") && body.app_id) {
          const out = await refreshSingleAppSnapshotAtEdge(
            env,
            String(body.app_id),
            country
          );
          return jsonResponse({
            started: true,
            is_running: false,
            result: out,
            message: `${out.ingested_new ? "🍏 已从 App Store 全新收录并深抓" : "📈 已实时刷新"} ${out.name || `id${out.app_id}`}（今日快照${out.iap_count > 0 ? ` · ${out.iap_count} 档 L5 内购` : ""}${out.version_count > 0 ? ` · ${out.version_count} 个历史版本` : ""}）`,
          });
        }

        if (mode === "asa_popularity") {
          const out = await syncAsaAtEdge(env, country, body.asa_credentials || {});
          return jsonResponse({
            started: true,
            is_running: false,
            result: out,
            message: `🍏 已同步 Apple Ads 官方精确搜索热度：归档 ${out.official_terms_archived} 个官方热词，命中当前库内 ${out.matched_keyword_tasks} 条赛道与 ${out.matched_keyword_hints} 条联想词！`,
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
