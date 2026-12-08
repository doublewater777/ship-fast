-- ShipFast V5: Market Precision, 15-Month ASA Trends, Multi-Country Demand & Orthogonal Cross-Verification
-- Lightweight pre-aggregated columns on keyword_tasks & apps to keep Cloudflare D1 Free Tier reads/writes minimal.

ALTER TABLE keyword_tasks ADD COLUMN asa_trend_json TEXT;
ALTER TABLE keyword_tasks ADD COLUMN asa_multi_country_json TEXT;
ALTER TABLE keyword_tasks ADD COLUMN external_signals_json TEXT;

ALTER TABLE apps ADD COLUMN cross_platform_json TEXT;
