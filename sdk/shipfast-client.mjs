/**
 * ShipFast Opportunity Radar — Zero-Dependency Universal JS/TS SDK (`shipfast-client.mjs`)
 *
 * Exposes all 24 AI Venture Intelligence tools across 3 capability tiers:
 *  - Tier A (Decision Conclusions): stats, searchTracks, findGoldenWedges, inspectTrack,
 *    trackPrecision, trackArena, compareTracks, painClusters, acquisitions, developerEmpires
 *  - Tier B (Raw Warehouse & Live Apple Probes): asaKeywords, liveAppleSerp, liveAppProbe,
 *    searchApps, appTrajectory, compareApps, crossVerifyTrack, anomalies, movers
 *  - Tier C (Execution Deliverables & Playbooks): executionBlueprint, ventureMemo,
 *    portfolioSimulator, auditMethodology, decisionPlaybook
 *
 * Works in Node.js 18+, Bun, Deno, Cloudflare Workers, and browsers with ZERO API key / ZERO token.
 */

const DEFAULT_BASE_URL = [
  "https://ship-fast-radar",
  "panyang20020203",
  "workers",
  "dev",
].join(".");

export class ShipFastClient {
  /**
   * @param {{ baseUrl?: string, timeoutMs?: number, fetchImpl?: typeof fetch }} [options]
   */
  constructor(options = {}) {
    this.baseUrl = String(options.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.timeoutMs = Number(options.timeoutMs || 20000);
    this.fetchImpl = options.fetchImpl || globalThis.fetch.bind(globalThis);
  }

  async _request(path, { method = "GET", query = null, body = null, unwrap = true, asText = false } = {}) {
    const url = new URL(`${this.baseUrl}${path}`);
    if (unwrap && !asText) url.searchParams.set("raw", "1");
    if (query && typeof query === "object") {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== null && v !== "") {
          url.searchParams.set(k, Array.isArray(v) ? v.join(",") : String(v));
        }
      }
    }
    const signal =
      typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
        ? AbortSignal.timeout(this.timeoutMs)
        : undefined;

    const resp = await this.fetchImpl(url.toString(), {
      method,
      headers:
        body !== null
          ? { "Content-Type": "application/json", Accept: asText ? "text/plain" : "application/json" }
          : { Accept: asText ? "text/plain" : "application/json" },
      body: body !== null ? JSON.stringify(body) : undefined,
      signal,
    });
    if (asText) {
      const txt = await resp.text();
      if (!resp.ok) throw new Error(`ShipFast HTTP ${resp.status}: ${txt.slice(0, 200)}`);
      return txt;
    }
    const json = await resp.json().catch(async () => ({
      ok: false,
      error: `HTTP ${resp.status}: ${await resp.text()}`,
    }));
    if (!resp.ok) {
      throw new Error(json?.error || `ShipFast HTTP ${resp.status}`);
    }
    return json;
  }

  // ==================== Discovery & Meta ====================
  listTools(category = "") {
    return this._request("/api/v1/tools", { query: { category }, unwrap: false });
  }

  getOpenApiSpec() {
    return this._request("/api/openapi.json", { unwrap: false });
  }

  getAgentTools(format = "openai", category = "") {
    return this._request("/api/v1/agent-kit", { query: { format, category }, unwrap: false });
  }

  getLlmsTxt() {
    return this._request("/llms.txt", { unwrap: false, asText: true });
  }

  getSkillMarkdown() {
    return this._request("/api/v1/skill.md", { unwrap: false, asText: true });
  }

  batch(calls = []) {
    return this._request("/api/v1/batch", {
      method: "POST",
      body: { calls },
      unwrap: false,
    });
  }

  callTool(toolName, args = {}) {
    return this._request(`/api/v1/${encodeURIComponent(toolName)}`, {
      method: "POST",
      body: args,
      unwrap: true,
    });
  }

  // ==================== Tier A: Decision & Conclusions ====================
  stats(country = "US") {
    return this._request("/api/v1/stats", { query: { country } });
  }

  searchTracks(params = {}) {
    return this._request("/api/v1/search_tracks", { query: params });
  }

  findGoldenWedges(params = {}) {
    return this._request("/api/v1/find_golden_wedges", { query: params });
  }

  inspectTrack(keyword, country = "US") {
    return this._request("/api/v1/inspect_track", { query: { keyword, country } });
  }

  trackPrecision(keyword, overrides = {}) {
    return this._request("/api/v1/track_precision", {
      method: "POST",
      body: { keyword, ...overrides },
    });
  }

  trackArena(keyword, days = 30, country = "US") {
    return this._request("/api/v1/track_arena", { query: { keyword, days, country } });
  }

  compareTracks(keywords, opts = {}) {
    const kwStr = Array.isArray(keywords) ? keywords.join(",") : String(keywords);
    return this._request("/api/v1/compare_tracks", {
      method: "POST",
      body: { keywords: kwStr, ...opts },
    });
  }

  painClusters(params = {}) {
    return this._request("/api/v1/pain_clusters", { query: params });
  }

  acquisitions(params = {}) {
    return this._request("/api/v1/acquisitions", { query: params });
  }

  developerEmpires(params = {}) {
    return this._request("/api/v1/developer_empires", { query: params });
  }

  // ==================== Tier B: Raw Warehouse & Live Edge Probes ====================
  asaKeywords(params = {}) {
    return this._request("/api/v1/asa_keywords", { query: params });
  }

  liveAppleSerp(keyword, opts = {}) {
    return this._request("/api/v1/live_apple_serp", {
      query: { keyword, ...opts },
    });
  }

  liveAppProbe(app, opts = {}) {
    return this._request("/api/v1/live_app_probe", {
      query: { app: String(app), ...opts },
    });
  }

  searchApps(params = {}) {
    return this._request("/api/v1/search_apps", { query: params });
  }

  appTrajectory(appId, days = 30, country = "US") {
    return this._request("/api/v1/app_trajectory", {
      query: { app_id: String(appId), days, country },
    });
  }

  compareApps(appIds, country = "US") {
    const idStr = Array.isArray(appIds) ? appIds.join(",") : String(appIds);
    return this._request("/api/v1/compare_apps", {
      query: { app_ids: idStr, country },
    });
  }

  crossVerifyTrack(keyword, country = "US") {
    return this._request("/api/v1/cross_verify_track", { query: { keyword, country } });
  }

  anomalies(params = {}) {
    return this._request("/api/v1/anomalies", { query: params });
  }

  movers(params = {}) {
    return this._request("/api/v1/movers", { query: params });
  }

  // ==================== Tier C: Execution Deliverables & Playbooks ====================
  executionBlueprint(keyword, opts = {}) {
    return this._request("/api/v1/execution_blueprint", {
      query: { keyword, ...opts },
    });
  }

  ventureMemo(keyword, opts = {}) {
    return this._request("/api/v1/venture_memo", {
      query: { keyword, ...opts },
    });
  }

  portfolioSimulator(params = {}) {
    return this._request("/api/v1/portfolio_simulator", {
      method: "POST",
      body: params,
    });
  }

  auditMethodology(country = "US") {
    return this._request("/api/v1/audit_methodology", { query: { country } });
  }

  decisionPlaybook(topic = "all") {
    return this._request("/api/v1/decision_playbook", { query: { topic } });
  }
}

export function createShipFastClient(options = {}) {
  return new ShipFastClient(options);
}

export default ShipFastClient;
