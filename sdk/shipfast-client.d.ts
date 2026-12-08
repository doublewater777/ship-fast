export interface ShipFastClientOptions {
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface SearchTracksParams {
  q?: string;
  category?: string;
  grade?: "ALL" | "SA" | "S" | "A" | "B" | "D";
  min_score?: number;
  min_monthly_revenue?: number;
  sort?:
    | "score_desc"
    | "replicability_desc"
    | "asa_desc"
    | "total_revenue_desc"
    | "subscription_mrr_desc"
    | "downloads_desc"
    | "pain_desc"
    | "rising_desc"
    | "median_ratings_asc";
  limit?: number;
  country?: string;
}

export interface TrackPrecisionOverrides {
  cpt_usd?: number;
  tap_to_install_pct?: number;
  download_to_paid_pct?: number;
  net_ltv_usd?: number;
  country?: string;
}

export interface SearchAppsParams {
  q?: string;
  category?: string;
  monetization?: "ALL" | "l5_iap" | "subscription" | "paid" | "free";
  signal?: "ALL" | "rising_star" | "vulnerable" | "charted" | "multi_studio";
  sort?:
    | "relevance"
    | "revenue_desc"
    | "subscription_mrr_desc"
    | "ratings_desc"
    | "newest_desc"
    | "stale_desc"
    | "rating_asc";
  live_fallback?: boolean;
  limit?: number;
  country?: string;
}

export interface BatchCallSpec {
  tool: string;
  args?: Record<string, unknown>;
}

export declare class ShipFastClient {
  baseUrl: string;
  timeoutMs: number;
  constructor(options?: ShipFastClientOptions);
  listTools(): Promise<Record<string, any>>;
  getOpenApiSpec(): Promise<Record<string, any>>;
  getAgentTools(format?: "openai" | "anthropic"): Promise<Record<string, any>>;
  batch(calls: BatchCallSpec[]): Promise<Record<string, any>>;
  callTool(toolName: string, args?: Record<string, unknown>): Promise<Record<string, any>>;
  stats(country?: string): Promise<Record<string, any>>;
  searchTracks(params?: SearchTracksParams): Promise<Record<string, any>>;
  inspectTrack(keyword: string, country?: string): Promise<Record<string, any>>;
  trackPrecision(keyword: string, overrides?: TrackPrecisionOverrides): Promise<Record<string, any>>;
  crossVerifyTrack(keyword: string, country?: string): Promise<Record<string, any>>;
  searchApps(params?: SearchAppsParams): Promise<Record<string, any>>;
  appTrajectory(appId: string | number, days?: number, country?: string): Promise<Record<string, any>>;
  anomalies(params?: Record<string, unknown>): Promise<Record<string, any>>;
  movers(params?: Record<string, unknown>): Promise<Record<string, any>>;
  acquisitions(params?: Record<string, unknown>): Promise<Record<string, any>>;
  auditMethodology(country?: string): Promise<Record<string, any>>;
}

export declare function createShipFastClient(options?: ShipFastClientOptions): ShipFastClient;
export default ShipFastClient;
