-- Cloudflare D1 Schema Migration 0001: Lossless Opportunity Radar
-- Paired with Cloudflare R2 (`RAW_BUCKET`) for verbatim multi-MB Apple JSON payloads.

CREATE TABLE IF NOT EXISTS scan_runs (
    run_id INTEGER PRIMARY KEY AUTOINCREMENT,
    country TEXT NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    status TEXT NOT NULL DEFAULT 'RUNNING',
    notes TEXT
);

CREATE TABLE IF NOT EXISTS keyword_tasks (
    keyword TEXT NOT NULL,
    country TEXT NOT NULL,
    seed_order INTEGER NOT NULL DEFAULT 999,
    source_seed TEXT NOT NULL,
    category TEXT NOT NULL,
    genre_id INTEGER NOT NULL,
    intent_type TEXT DEFAULT 'tracker_log',
    cost_profile TEXT DEFAULT 'on_device',
    depth INTEGER NOT NULL DEFAULT 0,
    hint_rank INTEGER,
    stage TEXT NOT NULL DEFAULT 'PENDING',
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    ranking_source TEXT,
    result_count INTEGER DEFAULT 0,
    median_rating_count INTEGER DEFAULT 0,
    parent_median_ratings INTEGER,
    niche_gap_ratio REAL,
    clone_stampede_count INTEGER DEFAULT 0,
    is_vibe_coding_crowded INTEGER DEFAULT 0,
    rising_star_count INTEGER DEFAULT 0,
    pain_target_count INTEGER DEFAULT 0,
    top5_missing_locale_avg REAL DEFAULT 0.0,
    max_monthly_reviews REAL DEFAULT 0.0,
    signal_types_json TEXT DEFAULT '[]',
    opportunity_score REAL DEFAULT 0.0,
    score_breakdown_json TEXT,
    has_raw_hints INTEGER DEFAULT 0,
    has_raw_search INTEGER DEFAULT 0,
    r2_hints_key TEXT,
    r2_search_key TEXT,
    updated_at TEXT NOT NULL,
    completed_at TEXT,
    PRIMARY KEY (keyword, country)
);

CREATE INDEX IF NOT EXISTS idx_keyword_tasks_stage
    ON keyword_tasks(country, stage, opportunity_score DESC, seed_order ASC, depth ASC);

CREATE INDEX IF NOT EXISTS idx_keyword_tasks_cat
    ON keyword_tasks(country, category, stage, opportunity_score DESC);

CREATE TABLE IF NOT EXISTS keyword_hints (
    keyword TEXT NOT NULL,
    country TEXT NOT NULL,
    rank INTEGER NOT NULL,
    hint_term TEXT NOT NULL,
    priority INTEGER,
    is_enqueued INTEGER DEFAULT 0,
    raw_json TEXT,
    captured_at TEXT NOT NULL,
    PRIMARY KEY (keyword, country, rank)
);

CREATE TABLE IF NOT EXISTS apps (
    app_id TEXT NOT NULL,
    country TEXT NOT NULL,
    bundle_id TEXT,
    name TEXT,
    censored_name TEXT,
    subtitle TEXT,
    promotional_text TEXT,
    artist_id INTEGER,
    seller_name TEXT,
    artist_name TEXT,
    artist_view_url TEXT,
    seller_url TEXT,
    support_url TEXT,
    privacy_policy_url TEXT,
    primary_genre TEXT,
    primary_genre_id INTEGER,
    genres_json TEXT,
    genre_ids_json TEXT,
    download_price REAL DEFAULT 0.0,
    formatted_price TEXT,
    currency TEXT,
    rating REAL,
    rating_count INTEGER DEFAULT 0,
    current_version_rating REAL,
    current_version_rating_count INTEGER,
    release_date TEXT,
    age_days INTEGER,
    last_updated TEXT,
    days_since_update INTEGER,
    version TEXT,
    minimum_os_version TEXT,
    file_size_bytes INTEGER,
    content_advisory_rating TEXT,
    advisories_json TEXT,
    supported_devices_json TEXT,
    features_json TEXT,
    is_game_center_enabled INTEGER,
    is_vpp_licensed INTEGER,
    artwork_palette_json TEXT,
    icon_url_60 TEXT,
    icon_url_100 TEXT,
    icon_url_512 TEXT,
    screenshot_urls_json TEXT,
    ipad_screenshot_urls_json TEXT,
    appletv_screenshot_urls_json TEXT,
    video_previews_json TEXT,
    description TEXT,
    release_notes TEXT,
    chart_summary TEXT,
    languages_json TEXT,
    language_count INTEGER DEFAULT 0,
    missing_tier1_locales_json TEXT,
    store_url TEXT,
    has_iap_badge INTEGER DEFAULT 0,
    iap_tiers_json TEXT,
    chart_position_json TEXT,
    version_history_json TEXT,
    privacy_types_json TEXT,
    rating_histogram_json TEXT,
    similar_apps_json TEXT,
    more_by_developer_json TEXT,
    in_app_events_json TEXT,
    editorial_items_json TEXT,
    featured_reviews_json TEXT,
    capabilities_json TEXT,
    written_reviews_last_30d INTEGER,
    est_monthly_written_reviews REAL,
    low_star_sample_count INTEGER,
    best_chart_rank INTEGER,
    best_chart_type TEXT,
    has_raw_lookup INTEGER DEFAULT 0,
    has_raw_chart INTEGER DEFAULT 0,
    has_raw_web INTEGER DEFAULT 0,
    r2_lookup_key TEXT,
    r2_chart_key TEXT,
    r2_web_key TEXT,
    deep_fetched_at TEXT,
    web_fetched_at TEXT,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (app_id, country)
);

CREATE INDEX IF NOT EXISTS idx_apps_artist ON apps(country, artist_id);
CREATE INDEX IF NOT EXISTS idx_apps_chart ON apps(country, best_chart_rank);

CREATE TABLE IF NOT EXISTS keyword_app_rankings (
    keyword TEXT NOT NULL,
    country TEXT NOT NULL,
    search_rank INTEGER NOT NULL,
    app_id TEXT NOT NULL,
    ranking_source TEXT,
    captured_at TEXT NOT NULL,
    PRIMARY KEY (keyword, country, search_rank)
);

CREATE INDEX IF NOT EXISTS idx_rankings_app ON keyword_app_rankings(app_id, country);
CREATE INDEX IF NOT EXISTS idx_rankings_kw ON keyword_app_rankings(country, search_rank, keyword);

CREATE TABLE IF NOT EXISTS app_snapshots (
    app_id TEXT NOT NULL,
    country TEXT NOT NULL,
    snapshot_date TEXT NOT NULL,
    rating_count INTEGER DEFAULT 0,
    rating REAL,
    best_search_rank INTEGER,
    chart_rank INTEGER,
    chart_type TEXT,
    captured_at TEXT NOT NULL,
    PRIMARY KEY (app_id, country, snapshot_date)
);

CREATE INDEX IF NOT EXISTS idx_snapshots_lookup
    ON app_snapshots(app_id, country, snapshot_date DESC);

CREATE TABLE IF NOT EXISTS app_reviews (
    app_id TEXT NOT NULL,
    country TEXT NOT NULL,
    review_id TEXT NOT NULL,
    author_name TEXT,
    author_uri TEXT,
    rating INTEGER NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    version TEXT,
    vote_sum INTEGER DEFAULT 0,
    vote_count INTEGER DEFAULT 0,
    review_updated TEXT NOT NULL,
    days_ago INTEGER,
    r2_raw_key TEXT,
    captured_at TEXT NOT NULL,
    PRIMARY KEY (app_id, country, review_id)
);

CREATE INDEX IF NOT EXISTS idx_app_reviews_rating
    ON app_reviews(app_id, country, rating, vote_sum DESC);

CREATE TABLE IF NOT EXISTS pain_reviews (
    app_id TEXT NOT NULL,
    country TEXT NOT NULL,
    rating INTEGER NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    version TEXT,
    review_updated TEXT NOT NULL,
    days_ago INTEGER,
    captured_at TEXT NOT NULL,
    PRIMARY KEY (app_id, country, review_updated, title)
);

CREATE INDEX IF NOT EXISTS idx_pain_reviews_app
    ON pain_reviews(country, app_id, days_ago ASC);

CREATE TABLE IF NOT EXISTS app_relations (
    source_app_id TEXT NOT NULL,
    country TEXT NOT NULL,
    relation_type TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    target_app_id TEXT NOT NULL,
    target_name TEXT,
    target_subtitle TEXT,
    target_icon_url TEXT,
    target_store_url TEXT,
    raw_json TEXT,
    captured_at TEXT NOT NULL,
    PRIMARY KEY (source_app_id, country, relation_type, target_app_id)
);

CREATE INDEX IF NOT EXISTS idx_app_relations_source
    ON app_relations(source_app_id, country, relation_type, position);
