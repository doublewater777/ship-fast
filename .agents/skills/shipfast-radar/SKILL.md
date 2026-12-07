---
name: shipfast-radar
description: Query and operate the ShipFast Global iOS Subscription Opportunity Radar and Venture Terminal via its agent-first CLI. Use whenever the user asks to find profitable iOS app niches, analyze how App Store competitors grew (ASO vs TikTok viral hooks vs paid UA studios vs legacy incumbents), judge whether a track can be replicated (S/A/B/D traffic-light rating), sync or check official Apple Ads Search Popularity (SP 1-100), source distressed cash-cow apps for M&A buyout or ASA brand conquest, simulate multi-app venture portfolios, or generate 6-locale ASO metadata, StoreKit 2 configurations, and Apple Search Ads bid matrices.
allowed-tools: client
---

# ShipFast Radar

Operate the ShipFast Venture Terminal (`/Users/yangpan/Desktop/dev/ship-fast`) through its deterministic `shipfast` CLI so every iOS market analysis, competitor teardown, M&A screen, and launch blueprint is grounded in local lossless SQLite/D1 data with strict epistemic separation between official Apple facts, AI synthesis, and financial model estimates.

## When to Use

- Discovering blue-ocean iOS subscription utility niches or ranking tracks by win score, replicability, official Apple Ads Search Popularity, or estimated MRR.
- Diagnosing **how** incumbents grew (`aso_organic`, `legacy_incumbent`, `paid_matrix`, `viral_hook`, `editorial_brand`) and **whether to follow** (`S`, `A`, `B`, or `D` trap check).
- Pulling or inspecting official Apple Ads Search Popularity (`SP 1-100`) from `.env` credentials.
- Screening abandoned or low-rated monetized iOS apps for Micro-PE buyout (`1.8x-2.9x ARR`) or ASA brand-keyword conquest.
- Generating ready-to-compile Xcode `Configuration.storekit` files, 6-locale App Store Connect ASO packs (`en-US`, `de-DE`, `ja`, `fr-FR`, `es-ES`, `zh-Hant`), and ASA campaign structures.

## Data Provenance Rule (Mandatory)

Every CLI JSON response separates fields into three explicit provenance tiers (`references/data-provenance.md`). Preserve these distinctions in every answer presented to the user:

1. **`official_apple_raw` (Apple Official Measured Data)**: 100% factual values returned by Apple APIs - keyword search ranks, L1 autocomplete hints, official Apple Ads Search Popularity (`asa_search_popularity_1to100` when non-null), rating counts, star averages, 5-star histograms, IAP price tiers, release/update age in days, supported locales, multi-app studio counts (`artistId`), and verbatim user reviews.
2. **`ai_inference` (AI Attribution & Heuristics)**: Derived scores and classifications - Opportunity Win Score (`0-100`), Replicability Grade (`S`/`A`/`B`/`D`), 5-engine growth channel percentages, pain-review clusters, and generated ASO/StoreKit copy.
3. **`model_estimate` (Financial Funnel Estimates)**: Benchmark projections - monthly downloads, MRR/ARR ranges, subscriber LTV, max profitable CPA/CPT ceilings, M&A buyout/exit valuations, and portfolio cashflow waterfalls. Never present `model_estimate` numbers as official Apple billing figures.

## Core CLI Workflow

Run commands from `/Users/yangpan/Desktop/dev/ship-fast` with `/opt/homebrew/bin` on `PATH` (`RequiresNetworkAccess: false` for all local queries; set `RequiresNetworkAccess: true` only for `asa-sync` or Cloudflare deploys).

### 1. Macro Telemetry & Green-Light Opportunity Discovery

```bash
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
# Macro counts, official ASA coverage, and S/A/B/D distribution
npm run --silent shipfast -- stats

# Top S/A green-light replicable tracks (excludes hardware/giant/IP traps)
npm run --silent shipfast -- tracks --grade SA --sort replicability_desc --limit 15

# Sort by Official Apple Ads Search Popularity (SP 1-100)
npm run --silent shipfast -- tracks --sort asa_desc --limit 15
```

### 2. Deep 360 Competitor & Growth Attribution Dossier

```bash
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
npm run --silent shipfast -- inspect "car maintenance tracker"
```

Inspect `ai_inference.replicability` (`verdict_label`, `channel_mix`, `how_they_grew_summary`, `follow_playbook`, `trap_warnings`) alongside `official_apple_raw.top_competitors_official` and `model_estimate.venture_unit_economics`.

### 3. Export Ready-to-Ship Engineering Blueprints

```bash
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
npm run --silent shipfast -- blueprint "car maintenance tracker" --out-dir /tmp/shipfast-pack
```

Writes `Configuration.storekit`, `aso-6-locales.json` (enforcing App Store Connect `<=30` char title/subtitle and `<=100` char keyword limits), `asa-campaigns.json`, and `CURSOR_SPEC.md`.

### 4. Distressed Cash-Cow M&A & Competitor Trajectory

```bash
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
# Screen buyout vs ASA snipe targets
npm run --silent shipfast -- acquisitions --strategy all --limit 15

# 7-30d rating/chart breakout movers & single-app 30d history
npm run --silent shipfast -- movers --days 30 --limit 15
npm run --silent shipfast -- history <app_id> --days 30
```

### 5. Venture Portfolio Capital Simulation & Official ASA Sync

```bash
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
# Simulate AI optimal 5-app hedged portfolio over 12 months
npm run --silent shipfast -- portfolio --auto 5 --months 12

# Sync official Apple Ads Search Popularity (requires network access + .env ASA keys)
npm run --silent shipfast -- asa-sync --country US --verbose
```

## Gotchas

- **Zero-Discard Guarantee**: Never delete or truncate raw Apple L1-L5 columns in `data/radar.sqlite` or Cloudflare D1/R2.
- **Unmatched Long-Tail ASA Scores**: Apple Ads Platform API v1 publishes the top ~500 search terms per genre plus keyword suggestions. When `asa_search_popularity_1to100` is `null`, report honestly that the long-tail term is below Apple's published genre threshold rather than substituting an AI estimate.
- **Build Before Typecheck**: When modifying web routes in `src/routes/`, run `npm run build` before `npm run typecheck` so `@tanstack/react-start` regenerates `src/routeTree.gen.ts`.
