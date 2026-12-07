-- Migration 0004: Venture OS Incremental CDC Indexes, Price Time-Series & 3-Engine Anomaly Ledger

CREATE TABLE IF NOT EXISTS app_price_snapshots (
  app_id TEXT NOT NULL,
  country TEXT NOT NULL,
  snapshot_date TEXT NOT NULL,
  download_price REAL DEFAULT 0.0,
  has_iap_badge INTEGER DEFAULT 0,
  effective_monthly_usd REAL DEFAULT 0.0,
  min_sub_usd REAL,
  max_sub_usd REAL,
  iap_count INTEGER DEFAULT 0,
  iap_fingerprint TEXT NOT NULL DEFAULT '',
  iap_tiers_json TEXT,
  version TEXT,
  rating REAL,
  rating_count INTEGER DEFAULT 0,
  low_star_30d INTEGER DEFAULT 0,
  captured_at TEXT NOT NULL,
  PRIMARY KEY (app_id, country, snapshot_date)
);

CREATE TABLE IF NOT EXISTS radar_anomalies (
  anomaly_id TEXT NOT NULL,
  country TEXT NOT NULL,
  detected_date TEXT NOT NULL,
  anomaly_type TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'HIGH',
  app_id TEXT NOT NULL,
  app_name TEXT,
  primary_keyword TEXT,
  asa_popularity INTEGER,
  headline TEXT NOT NULL,
  detail_json TEXT,
  metric_before REAL,
  metric_after REAL,
  delta_value REAL,
  detected_at TEXT NOT NULL,
  PRIMARY KEY (anomaly_id, country)
);

CREATE INDEX IF NOT EXISTS idx_kt_updated_at
  ON keyword_tasks (country, updated_at);

CREATE INDEX IF NOT EXISTS idx_apps_updated_at
  ON apps (country, updated_at);

CREATE INDEX IF NOT EXISTS idx_price_snaps_app_date
  ON app_price_snapshots (country, app_id, snapshot_date DESC);

CREATE INDEX IF NOT EXISTS idx_anomalies_date
  ON radar_anomalies (country, detected_date DESC, anomaly_type, severity);
