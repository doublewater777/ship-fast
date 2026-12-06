import handler from "@tanstack/react-start/server-entry";
import { captureSnapshotsAtEdge } from "./lib/radar-service.js";

export default {
  fetch(request: Request, env: unknown, ctx: unknown) {
    return (handler as any).fetch(request, env, ctx);
  },
  async scheduled(_event: unknown, env: any, ctx: any) {
    const job = captureSnapshotsAtEdge(env, env?.DEFAULT_COUNTRY || "US", 800);
    if (ctx && typeof ctx.waitUntil === "function") {
      ctx.waitUntil(job);
    } else {
      await job;
    }
  },
};
