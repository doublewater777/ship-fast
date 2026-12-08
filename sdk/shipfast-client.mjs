/**
 * ShipFast Opportunity Radar — Zero-Dependency Universal JS/TS SDK (`shipfast-client.mjs`)
 *
 * Works out of the box in Node.js 18+, Bun, Deno, Cloudflare Workers, and modern browsers.
 * Zero Bearer token and zero API key required for all 11 read & precision simulation tools.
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
    this.timeoutMs = Number(options.timeoutMs || 15000);
    this.fetchImpl = options.fetchImpl || globalThis.fetch.bind(globalThis);
  }

  async _request(path, { method = "GET", query = null, body = null, unwrap = true } = {}) {
    const url = new URL(`${this.baseUrl}${path}`);
    if (unwrap) url.searchParams.set("raw", "1");
    if (query && typeof query === "object") {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== null && v !== "") {
          url.searchParams.set(k, String(v));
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
          ? { "Content-Type": "application/json", Accept: "application/json" }
          : { Accept: "application/json" },
      body: body !== null ? JSON.stringify(body) : undefined,
      signal,
    });
    const json = await resp.json().catch(async () => ({
      ok: false,
      error: `HTTP ${resp.status}: ${await resp.text()}`,
    }));
    if (!resp.ok) {
      throw new Error(json?.error || `ShipFast HTTP ${resp.status}`);
    }
    return json;
  }

  /** List all 11 available HTTP Open API tools & schemas. */
  listTools() {
    return this._request("/api/v1/tools", { unwrap: false });
  }

  /** Fetch auto-generated OpenAPI 3.1.0 specification (for GPTs / Dify / Coze). */
  getOpenApiSpec() {
    return this._request("/api/openapi.json", { unwrap: false });
  }

  /** Fetch ready-to-pass LLM tool definitions (`"openai"` or `"anthropic"`). */
  getAgentTools(format = "openai") {
    return this._request("/api/v1/agent-kit", { query: { format }, unwrap: false });
  }

  /** Execute up to 10 tool calls in a single parallel HTTP round-trip. */
  batch(calls = []) {
    return this._request("/api/v1/batch", {
      method: "POST",
      body: { calls },
      unwrap: false,
    });
  }

  /** Call any tool by short name (e.g. `"track_precision"`) or MCP name. */
  callTool(toolName, args = {}) {
    return this._request(`/api/v1/${encodeURIComponent(toolName)}`, {
      method: "POST",
      body: args,
      unwrap: true,
    });
  }

  stats(country = "US") {
    return this._request("/api/v1/stats", { query: { country } });
  }

  searchTracks(params = {}) {
    return this._request("/api/v1/search_tracks", { query: params });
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

  crossVerifyTrack(keyword, country = "US") {
    return this._request("/api/v1/cross_verify_track", { query: { keyword, country } });
  }

  searchApps(params = {}) {
    return this._request("/api/v1/search_apps", { query: params });
  }

  appTrajectory(appId, days = 30, country = "US") {
    return this._request("/api/v1/app_trajectory", {
      query: { app_id: String(appId), days, country },
    });
  }

  anomalies(params = {}) {
    return this._request("/api/v1/anomalies", { query: params });
  }

  movers(params = {}) {
    return this._request("/api/v1/movers", { query: params });
  }

  acquisitions(params = {}) {
    return this._request("/api/v1/acquisitions", { query: params });
  }

  auditMethodology(country = "US") {
    return this._request("/api/v1/audit_methodology", { query: { country } });
  }
}

export function createShipFastClient(options = {}) {
  return new ShipFastClient(options);
}

export default ShipFastClient;
