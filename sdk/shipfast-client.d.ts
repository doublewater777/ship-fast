export type ShipFastToolCategory = "decision" | "raw_and_live" | "execution_and_knowledge";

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
  sort?: string;
  limit?: number;
  country?: string;
}

export interface GoldenWedgesParams {
  grade?: "SA" | "S" | "A" | "ALL";
  max_difficulty?: number;
  min_breakeven_cpt?: number;
  min_monthly_revenue?: number;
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

export interface AsaKeywordsParams {
  q?: string;
  country?: "US" | "GB" | "DE" | "JP" | "ALL";
  genre?: string;
  min_sp?: number;
  max_sp?: number;
  exclude_brands?: boolean;
  limit?: number;
}

export interface LiveAppleSerpParams {
  country?: string;
  enrich_top_l5?: boolean;
  limit?: number;
}

export interface LiveAppProbeParams {
  probe_google_play?: boolean;
  country?: string;
}

export interface PortfolioSimulatorParams {
  keywords?: string | string[];
  auto_count?: number;
  horizon_months?: 12 | 18 | 24;
  dev_cost_per_app_usd?: number;
  monthly_asa_budget_usd?: number;
  target_share_pct?: number;
  exit_multiple_arr?: number;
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

  // Discovery & Meta
  listTools(category?: ShipFastToolCategory | ""): Promise<Record<string, any>>;
  getOpenApiSpec(): Promise<Record<string, any>>;
  getAgentTools(format?: "openai" | "anthropic", category?: ShipFastToolCategory | ""): Promise<Record<string, any>>;
  getLlmsTxt(): Promise<string>;
  getSkillMarkdown(): Promise<string>;
  batch(calls: BatchCallSpec[]): Promise<Record<string, any>>;
  callTool(toolName: string, args?: Record<string, unknown>): Promise<Record<string, any>>;

  // Tier A: Decision & Conclusions
  stats(country?: string): Promise<Record<string, any>>;
  searchTracks(params?: SearchTracksParams): Promise<Record<string, any>>;
  findGoldenWedges(params?: GoldenWedgesParams): Promise<Record<string, any>>;
  inspectTrack(keyword: string, country?: string): Promise<Record<string, any>>;
  trackPrecision(keyword: string, overrides?: TrackPrecisionOverrides): Promise<Record<string, any>>;
  trackArena(keyword: string, days?: number, country?: string): Promise<Record<string, any>>;
  compareTracks(keywords: string | string[], opts?: { cpt_usd?: number; country?: string }): Promise<Record<string, any>>;
  painClusters(params?: { keyword?: string; app_id?: string; q?: string; limit?: number; country?: string }): Promise<Record<string, any>>;
  acquisitions(params?: Record<string, unknown>): Promise<Record<string, any>>;
  developerEmpires(params?: { q?: string; min_apps?: number; limit?: number; country?: string }): Promise<Record<string, any>>;

  // Tier B: Raw Warehouse & Live Probes
  asaKeywords(params?: AsaKeywordsParams): Promise<Record<string, any>>;
  liveAppleSerp(keyword: string, opts?: LiveAppleSerpParams): Promise<Record<string, any>>;
  liveAppProbe(app: string | number, opts?: LiveAppProbeParams): Promise<Record<string, any>>;
  searchApps(params?: Record<string, unknown>): Promise<Record<string, any>>;
  appTrajectory(appId: string | number, days?: number, country?: string): Promise<Record<string, any>>;
  compareApps(appIds: Array<string | number> | string, country?: string): Promise<Record<string, any>>;
  crossVerifyTrack(keyword: string, country?: string): Promise<Record<string, any>>;
  anomalies(params?: Record<string, unknown>): Promise<Record<string, any>>;
  movers(params?: Record<string, unknown>): Promise<Record<string, any>>;

  // Tier C: Execution Deliverables & Playbooks
  executionBlueprint(keyword: string, opts?: { conversion_rate_pct?: number; country?: string }): Promise<Record<string, any>>;
  ventureMemo(keyword: string, opts?: { conversion_rate_pct?: number; renewal_multiplier?: number; country?: string }): Promise<Record<string, any>>;
  portfolioSimulator(params?: PortfolioSimulatorParams): Promise<Record<string, any>>;
  auditMethodology(country?: string): Promise<Record<string, any>>;
  decisionPlaybook(topic?: "all" | "niche_selection" | "fake_blue_ocean_traps" | "aso_and_locale_arbitrage" | "hybrid_paywall_and_asa" | "agent_tool_routing"): Promise<Record<string, any>>;
}

export declare function createShipFastClient(options?: ShipFastClientOptions): ShipFastClient;
export default ShipFastClient;
