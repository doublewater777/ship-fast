-- Migration 0003: Eliminate Multi-Million Row D1 Scans for Cloudflare Free Tier (5M rows/day)
-- Cuts single homepage/movers load from ~2.31M rows read down to <2.5k rows (<0.05% of daily free quota).

CREATE INDEX IF NOT EXISTS idx_rankings_app_rank
  ON keyword_app_rankings (country, app_id, search_rank ASC, keyword);

CREATE INDEX IF NOT EXISTS idx_snapshots_country_date
  ON app_snapshots (country, snapshot_date DESC, app_id, rating_count, rating, best_search_rank, chart_rank, chart_type);

CREATE INDEX IF NOT EXISTS idx_apps_country_ratings
  ON apps (country, rating_count DESC, app_id);
