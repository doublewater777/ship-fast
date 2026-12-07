-- Migration 0002: Official Apple Ads (Apple Search Ads Platform API v1) Search Popularity (1-100)
-- Strictly stores 100% official Apple-reported Search Popularity (`🍏 苹果官方实测`), never AI-estimated.

ALTER TABLE keyword_tasks ADD COLUMN asa_popularity INTEGER;
ALTER TABLE keyword_tasks ADD COLUMN asa_popularity_in_genre INTEGER;
ALTER TABLE keyword_tasks ADD COLUMN asa_rank_in_genre INTEGER;
ALTER TABLE keyword_tasks ADD COLUMN asa_genre TEXT;
ALTER TABLE keyword_tasks ADD COLUMN asa_popularity_source TEXT;
ALTER TABLE keyword_tasks ADD COLUMN asa_fetched_at TEXT;

ALTER TABLE keyword_hints ADD COLUMN asa_popularity INTEGER;

CREATE TABLE IF NOT EXISTS asa_search_terms (
  country TEXT NOT NULL,
  genre TEXT NOT NULL,
  search_term TEXT NOT NULL,
  popularity_1_100 INTEGER NOT NULL,
  popularity_in_genre INTEGER,
  rank_in_genre INTEGER,
  popularity_1_5 INTEGER,
  period_start TEXT,
  raw_json TEXT,
  captured_at TEXT NOT NULL,
  PRIMARY KEY (country, genre, search_term)
);

CREATE INDEX IF NOT EXISTS idx_asa_terms_term ON asa_search_terms (country, search_term);
CREATE INDEX IF NOT EXISTS idx_kt_asa_pop ON keyword_tasks (country, asa_popularity DESC);
