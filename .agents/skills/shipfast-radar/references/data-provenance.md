# ShipFast Data Provenance & Attribution Reference

## 1. Three-Tier Provenance Schema

| Tier Key | UI Badge | Fields Included | Epistemic Status |
| :--- | :--- | :--- | :--- |
| `official_apple_raw` | `🍏 苹果官方实测` | `keyword`, `search_hints`, `asa_search_popularity_1to100` (`1-100`), `asa_rank_in_genre`, `search_rank`, `best_chart_rank`, `rating`, `rating_count`, `current_version_rating`, `rating_histogram`, `download_price`, `iap_tiers`, `age_days`, `days_since_update`, `version_history`, `languages`, `missing_tier1_locales`, `studio_app_count` (`artistId`), `pain_quotes`, `all_reviews` | 100% deterministic raw facts returned by Apple endpoints. Zero estimation. |
| `ai_inference` | `🧠 AI归因推演` | `opportunity_score`, `replicability_grade` (`S`/`A`/`B`/`D`), `replicability_score`, `channel_mix` (`aso_organic`, `legacy_incumbent`, `paid_matrix`, `viral_hook`, `editorial_brand`), `how_they_grew_summary`, `follow_playbook`, `trap_warnings`, `pain_clusters`, `aso_locales`, `storekit_config` | Algorithmic synthesis over official metadata and review text. |
| `model_estimate` | `📐 模型估算` | `monthly_downloads_low/mid/high`, `mrr_low/mid/high`, `net_arr_usd`, `net_ltv_usd`, `max_cpa_usd`, `max_asa_cpt_usd`, `distressed_buyout_low/high_usd`, `turnaround_exit_valuation_usd`, `moic_multiple` | Funnel benchmark calculations (`review velocity * downloads-per-review * paywall conversion`). Not official Apple financial disclosures. |

## 2. Five Competitor Growth Engines (`channel_mix`)

1. **`aso_organic` (ASO Search Intent)**: High keyword/hint token alignment in title/subtitle by indie studios (`<=2` apps) with steady organic review accumulation. Highest replicability (`S`/`A`).
2. **`legacy_incumbent` (Legacy First-Mover)**: Apps aged `4-12+` years holding top search slots via historical weight, often stale (`>=150` days without updates) or rating-bleeding (`<4.25` stars). Prime snipe/buyout targets (`S`/`A`).
3. **`paid_matrix` (Paid UA & Studio Matrix)**: Publishers operating `4-20+` apps with aggressive weekly/annual trial paywalls and ad mentions in reviews. Replicable only with ad budget and hard paywalls (`B`).
4. **`viral_hook` (Short-Video Visual Hook)**: Driven by TikTok/Reels/Reddit discovery mentions in reviews and 3-second visual mechanics (camera scan, AI identifier, Lock Screen widget). Replicable if functional hook (`A`/`B`); non-replicable trap if tied to a celebrity/creator personal IP (`D`).
5. **`editorial_brand` (Apple Editorial / Giant Brand / Hardware Lock)**: Driven by App of the Day awards, Fortune-500 household brand search, or proprietary Bluetooth/hardware peripherals. Flagged as `D` trap for pure-software indie teams.
