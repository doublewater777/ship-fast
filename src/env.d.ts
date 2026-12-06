declare module "cloudflare:workers" {
  export interface RadarEnv {
    DB: any;
    RAW_BUCKET: any;
    DEFAULT_COUNTRY?: string;
    EXPAND_TOP_HINTS?: string;
    RADAR_ADMIN_TOKEN?: string;
  }
  export const env: RadarEnv;
}
