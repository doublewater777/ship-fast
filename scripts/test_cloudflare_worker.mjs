import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { execFileSync } from "node:child_process";

import { analyzeTrackReplicability } from "../src/lib/growth-attribution.js";
import { estimateAppRevenue } from "../src/lib/revenue-estimator.js";
import worker from "../cloudflare/worker.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

/**
 * Faithful Cloudflare D1 simulator enforcing real production constraints:
 *  - Max 100 bound parameters per query
 *  - Max 100,000 bytes SQL statement length
 *  - Max 50 bytes per LIKE pattern
 *  - Tracks query count per Worker invocation (<= 50 Free tier budget)
 */
class MockD1Database {
  constructor(sqliteDb) {
    this.sqlite = sqliteDb;
    this.queryCount = 0;
  }

  resetCounter() {
    this.queryCount = 0;
  }

  prepare(sql) {
    const byteLen = Buffer.byteLength(sql, "utf8");
    assert(byteLen <= 100_000, `D1 SQL statement exceeded 100KB limit: ${byteLen}`);
    const dbRef = this;

    return {
      sql,
      params: [],
      bind(...vals) {
        assert(
          vals.length <= 100,
          `D1 bound parameters exceeded 100 limit: ${vals.length}`
        );
        if (/LIKE\s+\?/i.test(sql)) {
          for (const v of vals) {
            if (typeof v === "string" && v.startsWith("%") && v.endsWith("%")) {
              const pBytes = Buffer.byteLength(v, "utf8");
              assert(
                pBytes <= 50,
                `D1 LIKE pattern exceeded 50-byte limit (${pBytes} bytes): ${v}`
              );
            }
          }
        }
        this.params = vals;
        return this;
      },
      async all() {
        dbRef.queryCount += 1;
        assert(dbRef.queryCount <= 50, `Exceeded D1 50-query Free tier limit`);
        const stmt = dbRef.sqlite.prepare(this.sql);
        const rows = stmt.all(...this.params);
        return { results: rows, success: true };
      },
      async first() {
        dbRef.queryCount += 1;
        assert(dbRef.queryCount <= 50, `Exceeded D1 50-query Free tier limit`);
        const stmt = dbRef.sqlite.prepare(this.sql);
        const row = stmt.get(...this.params);
        return row ?? null;
      },
      async run() {
        dbRef.queryCount += 1;
        assert(dbRef.queryCount <= 50, `Exceeded D1 50-query Free tier limit`);
        const stmt = dbRef.sqlite.prepare(this.sql);
        stmt.run(...this.params);
        return { success: true };
      },
    };
  }

  async batch(statements) {
    // In Cloudflare D1, `db.batch()` counts as 1 query toward invocation subrequest limit!
    this.queryCount += 1;
    assert(this.queryCount <= 50, `Exceeded D1 50-query Free tier limit`);
    for (const s of statements) {
      const stmt = this.sqlite.prepare(s.sql);
      stmt.run(...s.params);
    }
    return statements.map(() => ({ success: true }));
  }
}

class MockR2Bucket {
  constructor(rootDir) {
    this.rootDir = rootDir;
    this.mem = new Map();
  }

  async put(key, value) {
    this.mem.set(key, String(value));
  }

  async get(key) {
    if (this.mem.has(key)) {
      const txt = this.mem.get(key);
      return { async text() { return txt; } };
    }
    const diskPath = path.join(this.rootDir, key);
    if (fs.existsSync(diskPath)) {
      const txt = fs.readFileSync(diskPath, "utf8");
      return { async text() { return txt; } };
    }
    return null;
  }
}

test("Cloudflare Worker + D1 + R2 + Glisse Static Assets end-to-end verification", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cf-radar-test-"));
  try {
    // 1. Export real data subset (top 120 apps + all 280 keywords + reviews) via export_to_cloudflare.py
    execFileSync(
      "python3",
      [
        path.join(REPO_ROOT, "scripts", "export_to_cloudflare.py"),
        "--out-dir",
        tmpDir,
        "--max-apps",
        "120",
      ],
      { cwd: REPO_ROOT }
    );

    // 2. Initialize simulated D1 with all `cloudflare/migrations/*.sql` and import all SQL chunks
    const sqlite = new DatabaseSync(":memory:");
    const migDir = path.join(REPO_ROOT, "cloudflare", "migrations");
    const migFiles = fs.readdirSync(migDir).filter((f) => f.endsWith(".sql")).sort();
    for (const mf of migFiles) {
      sqlite.exec(fs.readFileSync(path.join(migDir, mf), "utf8"));
    }

    const chunksDir = path.join(tmpDir, "d1_chunks");
    const chunkFiles = fs.readdirSync(chunksDir).filter((f) => f.endsWith(".sql")).sort();
    assert(chunkFiles.length >= 1, "Expected at least 1 exported D1 SQL chunk");

    for (const cf of chunkFiles) {
      const fullPath = path.join(chunksDir, cf);
      const stat = fs.statSync(fullPath);
      assert(stat.size < 100_000, `Chunk ${cf} exceeded D1 100KB cap: ${stat.size}`);
      sqlite.exec(fs.readFileSync(fullPath, "utf8"));
    }

    const d1 = new MockD1Database(sqlite);
    const r2 = new MockR2Bucket(path.join(tmpDir, "r2_objects"));

    const env = {
      DB: d1,
      RAW_BUCKET: r2,
      DEFAULT_COUNTRY: "US",
      RADAR_ADMIN_TOKEN: "secret-123",
      ASSETS: {
        async fetch() {
          return new Response("<!doctype html><html><title>TanStack Start + Liquid Glass</title></html>", {
            status: 200,
            headers: { "Content-Type": "text/html; charset=utf-8" },
          });
        },
      },
    };

    // 3. Test GET /api/stats (<= 5 D1 queries)
    d1.resetCounter();
    const statsResp = await worker.fetch(new Request("http://edge.local/api/stats"), env, {});
    assert.equal(statsResp.status, 200);
    const statsJson = await statsResp.json();
    assert.equal(statsJson.storage_backend, "cloudflare-d1+r2");
    assert(statsJson.task_stages.DONE >= 224, `Expected >=224 DONE tracks, got ${statsJson.task_stages.DONE}`);
    assert.equal(statsJson.total_unique_apps, 120);
    assert(d1.queryCount <= 6, `Expected <=6 D1 queries on /api/stats, got ${d1.queryCount}`);

    // 4. Test GET /api/opportunities including 50-byte UTF-8 LIKE truncation safety
    d1.resetCounter();
    const longQuery = encodeURIComponent("超长中文与英文混合搜索词验证不会触发D1五十字节LIKE上限car maintenance tracker");
    const oppResp = await worker.fetch(
      new Request(`http://edge.local/api/opportunities?signal_type=pain_gap&q=${longQuery}`),
      env,
      {}
    );
    assert.equal(oppResp.status, 200);
    assert(d1.queryCount <= 5, `Expected <=5 D1 queries on /api/opportunities, got ${d1.queryCount}`);

    // Standard top opportunities fetch
    d1.resetCounter();
    const topResp = await worker.fetch(
      new Request("http://edge.local/api/opportunities?min_score=85"),
      env,
      {}
    );
    const topJson = await topResp.json();
    assert(topJson.count > 10, "Expected >10 high-scoring opportunities");
    assert(topJson.items[0].cursor_brief_preview.includes("立项上下文"));
    assert(topJson.items[0].market_estimate, "Expected market_estimate on opportunity list item");

    // 4b. Test total_monthly_revenue_mid descending sort & min_monthly_revenue filter (plus mrr_desc legacy alias)
    d1.resetCounter();
    const mrrResp = await worker.fetch(
      new Request("http://edge.local/api/opportunities?sort=total_revenue_desc&min_monthly_revenue=1000"),
      env,
      {}
    );
    assert.equal(mrrResp.status, 200);
    const mrrJson = await mrrResp.json();
    for (let i = 0; i < mrrJson.items.length; i += 1) {
      assert.equal(
        mrrJson.items[i].market_estimate.mrr_mid,
        undefined,
        "Ambiguous mrr_mid field must be completely removed in favor of total_monthly_revenue_mid"
      );
      assert(
        mrrJson.items[i].market_estimate.total_monthly_revenue_mid >= 1000,
        "Expected every filtered item to meet min_monthly_revenue >= 1000"
      );
      if (i > 0) {
        assert(
          mrrJson.items[i - 1].market_estimate.total_monthly_revenue_mid >=
            mrrJson.items[i].market_estimate.total_monthly_revenue_mid,
          "Expected descending total_monthly_revenue_mid sort order"
        );
      }
    }

    // 5. Test GET /api/opportunity detail + R2 raw JSON retrieval
    d1.resetCounter();
    const firstWithComp = topJson.items.find((it) => (it.top_competitors || []).length > 0);
    assert(firstWithComp, "Expected at least one opportunity with exported top competitors");

    const detResp = await worker.fetch(
      new Request(`http://edge.local/api/opportunity?keyword=${encodeURIComponent(firstWithComp.keyword)}`),
      env,
      {}
    );
    assert.equal(detResp.status, 200);
    const detJson = await detResp.json();
    const comp0 = detJson.competitors[0];
    assert(comp0.has_raw_lookup, "Expected competitor to have R2 lookup flag");
    assert(comp0.revenue_estimate, "Expected revenue_estimate on competitor detail");
    assert(
      comp0.revenue_estimate.monthly_downloads_high >= comp0.revenue_estimate.monthly_downloads_low,
      "Expected valid download range"
    );
    assert(detJson.market_estimate, "Expected market_estimate on opportunity detail");

    const rawResp = await worker.fetch(
      new Request(`http://edge.local${comp0.raw_urls.lookup}`),
      env,
      {}
    );
    assert.equal(rawResp.status, 200);
    const rawLookup = await rawResp.json();
    assert.equal(String(rawLookup.trackId), String(comp0.app_id));

    // 6. Test POST /api/sync/batch Fail-Closed auth & batch write to D1 + R2
    const unauthResp = await worker.fetch(
      new Request("http://edge.local/api/sync/batch", { method: "POST", body: "{}" }),
      env,
      {}
    );
    assert.equal(unauthResp.status, 401);

    // P0 regression check: missing/placeholder RADAR_ADMIN_TOKEN on public host MUST fail-closed (401)
    const failClosedResp = await worker.fetch(
      new Request("http://edge.local/api/sync/batch", { method: "POST", body: "{}" }),
      { ...env, RADAR_ADMIN_TOKEN: "" },
      {}
    );
    assert.equal(failClosedResp.status, 401, "Expected Fail-Closed 401 when RADAR_ADMIN_TOKEN is unset on public host");

    // URL query-string ?token=... must be rejected to prevent log/referrer leakage
    const urlLeakResp = await worker.fetch(
      new Request("http://edge.local/api/sync/batch?token=secret-123", { method: "POST", body: "{}" }),
      env,
      {}
    );
    assert.equal(urlLeakResp.status, 401, "Expected 401 when passing token in URL query string");

    d1.resetCounter();
    const syncResp = await worker.fetch(
      new Request("http://edge.local/api/sync/batch", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer secret-123",
        },
        body: JSON.stringify({
          r2_objects: [{ key: "apps/US/999999/web.json", payload: { hello: "liquid-glass" } }],
          table: "radar_anomalies",
          rows: [
            {
              anomaly_id: "test:2026-12-07:999999",
              country: "US",
              detected_date: new Date().toISOString().slice(0, 10),
              anomaly_type: "PRICE_CHANGE",
              severity: "CRITICAL",
              app_id: String(comp0.app_id),
              app_name: comp0.name,
              primary_keyword: firstWithComp.keyword,
              asa_popularity: 61,
              headline: "Test competitor raised weekly price from $4.99 to $7.99",
              detail_json: JSON.stringify({ from: 4.99, to: 7.99 }),
              metric_before: 4.99,
              metric_after: 7.99,
              delta_value: 3.0,
              detected_at: new Date().toISOString(),
            },
          ],
        }),
      }),
      env,
      {}
    );
    assert.equal(syncResp.status, 200);
    const syncOut = await syncResp.json();
    assert.equal(syncOut.d1_rows_upserted, 1);
    assert.equal(syncOut.r2_objects_written, 1);

    // Verify /api/health security probe & /api/anomalies P2 endpoint
    const healthResp = await worker.fetch(new Request("http://edge.local/api/health"), env, {});
    assert.equal(healthResp.status, 200);
    const healthJson = await healthResp.json();
    assert.equal(healthJson.security.write_auth_mode, "fail_closed_bearer");
    assert.equal(healthJson.security.admin_token_configured, true);

    const anomResp = await worker.fetch(
      new Request("http://edge.local/api/anomalies?type=PRICE_CHANGE"),
      env,
      {}
    );
    assert.equal(anomResp.status, 200);
    const anomJson = await anomResp.json();
    assert(anomJson.items.length >= 1, "Expected synced PRICE_CHANGE anomaly in /api/anomalies");

    // 7. Test 7–30d Movers & Shakers Anomaly Detection via `app_snapshots`
    const { getMoversAndShakersData, getDeveloperEmpiresData } = await import(
      "../src/lib/radar-service.js"
    );
    const pastDate = new Date(Date.now() - 10 * 86400 * 1000).toISOString().slice(0, 10);
    const todayDate = new Date().toISOString().slice(0, 10);
    await env.DB.batch([
      env.DB.prepare(
        `INSERT OR REPLACE INTO app_snapshots (
           app_id, country, snapshot_date, rating_count, rating, best_search_rank, chart_rank, chart_type, captured_at
         ) VALUES (?, 'US', ?, ?, 4.5, 9, 58, 'Utilities:topgrossingapplications', ?)`
      ).bind(String(comp0.app_id), pastDate, Math.max(0, Number(comp0.rating_count || 50) - 42), `${pastDate}T00:00:00Z`),
      env.DB.prepare(
        `INSERT OR REPLACE INTO app_snapshots (
           app_id, country, snapshot_date, rating_count, rating, best_search_rank, chart_rank, chart_type, captured_at
         ) VALUES (?, 'US', ?, ?, 4.6, 2, 19, 'Utilities:topgrossingapplications', ?)`
      ).bind(String(comp0.app_id), todayDate, Number(comp0.rating_count || 50) + 18, `${todayDate}T00:00:00Z`),
    ]);

    const moversOut = await getMoversAndShakersData(env, { country: "US", days: 30 });
    assert(moversOut.items.length > 0, "Expected movers anomaly items from app_snapshots");
    const targetMover = moversOut.items.find((x) => String(x.app_id) === String(comp0.app_id));
    assert(targetMover, "Expected seeded multi-day app to trigger mover alert");
    assert(targetMover.has_multi_snapshot, "Expected has_multi_snapshot=true");
    assert(targetMover.rating_delta >= 18, `Expected positive rating_delta, got ${targetMover.rating_delta}`);
    assert.equal(targetMover.chart_rank_delta, 39, "Expected +39 chart rank jump (#58 -> #19)");
    assert.equal(targetMover.search_rank_delta, 7, "Expected +7 search rank jump (#9 -> #2)");
    assert(targetMover.sparkline.length >= 2, "Expected >=2 points in sparkline");

    const empOut = await getDeveloperEmpiresData(env, { country: "US", min_apps: 2 });
    assert(Array.isArray(empOut.empires), "Expected developer empires array");

    // 7b. Test GET /api/app-history 30-day dual-axis trajectory + version release milestones
    const v1Date = new Date(Date.now() - 18 * 86400 * 1000).toISOString();
    const v2Date = new Date(Date.now() - 4 * 86400 * 1000).toISOString();
    await env.DB.prepare(
      "UPDATE apps SET version_history_json = ? WHERE app_id = ? AND country = 'US'"
    )
      .bind(
        JSON.stringify([
          { version: "2.4.0", release_date: v2Date, release_notes: "Added interactive Lock Screen widgets and faster sync." },
          { version: "2.3.0", release_date: v1Date, release_notes: "Bug fixes and performance improvements." },
        ]),
        String(comp0.app_id)
      )
      .run();

    d1.resetCounter();
    const histResp = await worker.fetch(
      new Request(`http://edge.local/api/app-history?app_id=${encodeURIComponent(comp0.app_id)}&days=30`),
      env,
      {}
    );
    assert.equal(histResp.status, 200);
    assert(d1.queryCount <= 6, `Expected <=6 D1 queries on /api/app-history, got ${d1.queryCount}`);
    const histJson = await histResp.json();
    assert.equal(String(histJson.app.app_id), String(comp0.app_id));
    assert(histJson.snapshots.length >= 2, "Expected >=2 snapshots in 30d app trajectory");
    assert(histJson.summary.rating_delta >= 18, "Expected rating_delta >= 18 in trajectory summary");
    assert.equal(histJson.summary.chart_rank_delta, 39, "Expected +39 chart rank jump in trajectory summary");
    assert(histJson.version_events.length >= 2, "Expected >=2 version release milestones");
    assert(histJson.summary.releases_in_window >= 2, "Expected >=2 version releases inside 30d window");

    // 7c. Test Top-5 Competitor Arena & 6-Axis Moat Matrix (/api/track-arena)
    const arenaKeyword = firstWithComp.keyword;
    const arenaResp = await worker.fetch(
      new Request(
        `http://edge.local/api/track-arena?keyword=${encodeURIComponent(arenaKeyword)}&days=30`
      ),
      env,
      {}
    );
    assert.equal(arenaResp.status, 200);
    const arenaJson = await arenaResp.json();
    assert.equal(arenaJson.keyword, arenaKeyword);
    assert(Array.isArray(arenaJson.competitors) && arenaJson.competitors.length >= 1, "Expected >=1 arena competitor");
    assert(arenaJson.concentration && typeof arenaJson.concentration.hhi_index === "number", "Expected HHI index");
    assert(arenaJson.competitors[0].moat && typeof arenaJson.competitors[0].moat.scale === "number", "Expected 6-axis moat scores");

    // 7d. Test Distressed Cash-Cow M&A & ASA Conquest Radar (/api/acquisitions)
    const acqResp = await worker.fetch(
      new Request("http://edge.local/api/acquisitions?strategy=all&limit=25"),
      env,
      {}
    );
    assert.equal(acqResp.status, 200);
    const acqJson = await acqResp.json();
    assert(acqJson.summary && typeof acqJson.summary.total_qualified === "number", "Expected M&A summary telemetry");
    assert(Array.isArray(acqJson.items), "Expected M&A items array");
    if (acqJson.items.length > 0) {
      assert(typeof acqJson.items[0].deal_score === "number", "Expected M&A deal_score");
      assert(acqJson.items[0].ma_economics && acqJson.items[0].ma_economics.est_net_arr_usd >= 0, "Expected M&A valuation economics");
    }

    // 7e. Test ShipFast Execution Blueprint & Venture Portfolio Capital Allocator
    const {
      buildExecutionBlueprint,
      selectOptimalVentureBasket,
      simulateVenturePortfolio,
      buildPortfolioIcDeckMarkdown,
    } = await import("../src/lib/venture-intelligence.js");
    const detailRespForBlueprint = await worker.fetch(
      new Request(
        `http://edge.local/api/opportunity?keyword=${encodeURIComponent(arenaKeyword)}`
      ),
      env,
      {}
    );
    const detailForBp = await detailRespForBlueprint.json();
    const blueprint = buildExecutionBlueprint(detailForBp);
    assert.equal(blueprint.aso_locales.length, 6, "Expected 6 Tier-1 ASO locale packs");
    assert(
      blueprint.aso_locales.every(
        (l) => l.app_name.length <= 30 && l.subtitle.length <= 30 && l.keywords_100.length <= 100
      ),
      "Expected strict App Store Connect char limits"
    );
    assert(
      blueprint.storekit_config && Array.isArray(blueprint.storekit_config.subscriptionGroups),
      "Expected StoreKit 2 configuration JSON"
    );
    assert.equal(blueprint.asa_campaigns.length, 4, "Expected 4 ASA campaigns");

    const basket = selectOptimalVentureBasket(topJson.items, 5);
    assert(basket.length >= 1 && basket.length <= 5, "Expected optimal hedged venture basket");
    const sim = simulateVenturePortfolio(basket, { horizonMonths: 12, rdCostPerApp: 3500, monthlyAsaPerApp: 600, targetCapturePct: 12, exitMultiple: 3.8 });
    assert.equal(sim.timeline.length, 12, "Expected 12-month capital waterfall");
    assert(sim.projected_exit_valuation_usd > 0, "Expected positive portfolio exit valuation");
    const lpMemo = buildPortfolioIcDeckMarkdown(sim);
    assert(lpMemo.includes("ShipFast") && lpMemo.length > 200, "Expected LP IC Memorandum markdown");

    // 7f. Test Growth Attribution & Replicability ("能不能跟" S/A/B/D Traffic-Light Engine)
    assert(topJson.items[0].replicability && ["S", "A", "B", "D"].includes(topJson.items[0].replicability.grade), "Expected replicability grade on opportunity list item");
    assert(Array.isArray(topJson.items[0].replicability.channel_mix) && topJson.items[0].replicability.channel_mix.length === 5, "Expected 5-engine channel mix");
    assert(detailForBp.replicability && detailForBp.competitors[0].growth_attribution, "Expected competitor growth_attribution on detail");
    const saResp = await worker.fetch(
      new Request("http://edge.local/api/opportunities?replicability=SA&sort=replicability_desc"),
      env,
      {}
    );
    assert.equal(saResp.status, 200);
    const saJson = await saResp.json();
    assert(saJson.items.every((it) => it.replicability.grade === "S" || it.replicability.grade === "A"), "Expected SA filter to return only S/A tracks");

    // 7g. Test Apple Ads Official Search Popularity (ES256 PKCS#8 + SEC1 JWS & Official DB Ingestion)
    const nodeCrypto = await import("node:crypto");
    const {
      createAsaClientSecretJwt,
      syncOfficialAsaPopularityToD1,
    } = await import("../src/lib/asa-client.js");
    const { privateKey: kpPriv, publicKey: kpPub } = nodeCrypto.generateKeyPairSync("ec", {
      namedCurve: "prime256v1",
    });
    const pkcs8Out = kpPriv.export({ type: "pkcs8", format: "pem" });
    const sec1Out = kpPriv.export({ type: "sec1", format: "pem" });

    for (const keyText of [pkcs8Out, sec1Out]) {
      const signed = await createAsaClientSecretJwt({
        clientId: "demo-client-01",
        teamId: "demo-team-01",
        keyId: "demo-kid-01",
        privateKeyPem: keyText,
      });
      const [hB64, pB64, sB64] = signed.split(".");
      assert(hB64 && pB64 && sB64, "Expected valid 3-segment ES256 JWS");
      const okSig = nodeCrypto.verify(
        "sha256",
        Buffer.from(`${hB64}.${pB64}`),
        { key: kpPub, dsaEncoding: "ieee-p1363" },
        Buffer.from(sB64, "base64url")
      );
      assert.equal(okSig, true, "Expected IEEE P1363 ES256 signature verification to pass");
    }

    const mockFetch = async (reqUrl) => {
      const u = String(reqUrl);
      if (u.includes("/oauth2/token")) {
        return new Response(JSON.stringify({ access_token: "stub-ok" }), { status: 200 });
      }
      if (u.includes("/v1/acls")) {
        return new Response(JSON.stringify({ data: [{ adAccountId: 40669820 }] }), { status: 200 });
      }
      if (u.includes("/search-term-popularity/query")) {
        return new Response(
          JSON.stringify({
            data: [
              {
                searchTerm: arenaKeyword,
                searchPopularity1to100: 99,
                searchPopularityInGenre: 99,
                rankInGenre: 1,
                searchPopularity1to5: 5,
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    };

    const asaSyncOut = await syncOfficialAsaPopularityToD1(
      env,
      {
        clientId: "demo-client-01",
        teamId: "demo-team-01",
        keyId: "demo-kid-01",
        privateKeyPem: sec1Out,
      },
      { country: "US", genres: ["PRODUCTIVITY_UTILITIES"], fetchSuggestionsForSeeds: false, fetchImpl: mockFetch }
    );
    assert.equal(asaSyncOut.ad_account_id, "40669820");
    assert(asaSyncOut.matched_keyword_tasks >= 1, "Expected >=1 keyword_task updated with official ASA score");

    const asaSortedResp = await worker.fetch(
      new Request("http://edge.local/api/opportunities?sort=asa_desc"),
      env,
      {}
    );
    const asaSortedJson = await asaSortedResp.json();
    assert.equal(asaSortedJson.items[0].keyword, arenaKeyword);
    assert.equal(asaSortedJson.items[0].asa_popularity, 99);

    // 8. Test ShipFast MCP endpoint (/api/mcp discovery + JSON-RPC tools/list & audit_methodology)
    const mcpInfoResp = await worker.fetch(new Request("http://edge.local/api/mcp"), env, {});
    assert.equal(mcpInfoResp.status, 200);
    const mcpInfoJson = await mcpInfoResp.json();
    assert.equal(mcpInfoJson.ok, true);
    assert(Array.isArray(mcpInfoJson.tools) && mcpInfoJson.tools.length >= 8, "Expected >=8 MCP tools");

    const mcpCallResp = await worker.fetch(
      new Request("http://edge.local/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 42,
          method: "tools/call",
          params: { name: "shipfast_audit_methodology", arguments: {} },
        }),
      }),
      env,
      {}
    );
    assert.equal(mcpCallResp.status, 200);
    const mcpCallJson = await mcpCallResp.json();
    assert.equal(mcpCallJson.id, 42);
    assert(
      Array.isArray(mcpCallJson.result?.structuredContent?.pipeline_stages) &&
        mcpCallJson.result.structuredContent.pipeline_stages.length >= 7,
      "Expected >=7 pipeline stages in MCP methodology audit"
    );

    // 9. Test Static Assets SPA fallback
    const spaResp = await worker.fetch(new Request("http://edge.local/"), env, {});
    assert.equal(spaResp.status, 200);
    const spaHtml = await spaResp.text();
    assert(spaHtml.includes("Liquid Glass"));
    // 10. Hard Data-Integrity & Model Regression Tests (P0 + P1 audit findings)
    // P0-1: Missing rating_count MUST NOT coerce to 0; without 2 valid rating dates, daily_rating_velocity MUST be null!
    sqlite.exec(`DELETE FROM app_snapshots WHERE app_id = '${comp0.app_id}' AND country = 'US'`);
    const dayBefore = new Date(Date.now() - 3 * 86400 * 1000).toISOString().slice(0, 10);
    const dayToday = new Date().toISOString().slice(0, 10);
    sqlite.prepare(
      `INSERT OR REPLACE INTO app_snapshots (app_id, country, snapshot_date, rating_count, rating, chart_rank, chart_type, captured_at)
       VALUES (?, 'US', ?, 1078, 4.7, 50, 'Utilities:topfreeapplications', ?)`
    ).run(String(comp0.app_id), dayBefore, new Date().toISOString());
    sqlite.prepare(
      `INSERT OR REPLACE INTO app_snapshots (app_id, country, snapshot_date, rating_count, rating, chart_rank, chart_type, captured_at)
       VALUES (?, 'US', ?, NULL, NULL, 20, 'Utilities:topfreeapplications', ?)`
    ).run(String(comp0.app_id), dayToday, new Date().toISOString());

    const strictMovResp = await worker.fetch(
      new Request("http://edge.local/api/movers?days=30&limit=80"),
      env,
      {}
    );
    const strictMovJson = await strictMovResp.json();
    const checkedMover = strictMovJson.items.find((it) => String(it.app_id) === String(comp0.app_id));
    if (checkedMover) {
      const todayPt = checkedMover.sparkline.find((p) => p.date === dayToday);
      assert.equal(todayPt?.rating_count, null, "Missing rating_count MUST stay null, never coerced to 0");
      assert.equal(checkedMover.rating_delta, null, "Without 2 valid rating dates, rating_delta MUST be null");
      assert.equal(checkedMover.daily_rating_velocity, null, "Without 2 valid rating dates, daily_rating_velocity MUST be null");
      assert(!checkedMover.alerts.includes("rating_surge"), "rating_surge MUST NOT fire without 2 valid rating dates");
    }
    if (strictMovJson.telemetry.multi_point_apps === 0) {
      for (const m of strictMovJson.items) {
        assert.equal(m.has_multi_snapshot, false, "has_multi_snapshot must match telemetry.multi_point_apps");
      }
    }

    // P0-2: One-time / lifetime IAP MUST NEVER be counted as recurring subscription MRR
    const oneTimeEst = estimateAppRevenue({
      name: "Time Card Calculator App",
      rating_count: 45,
      age_days: 300,
      download_price: 0,
      has_iap_badge: 1,
      iap_tiers: [
        {
          title: "Pro: Shift Timer & History",
          price: "$6.99",
          is_subscription: false,
          price_num: 6.99,
          period: "lifetime",
        },
      ],
    });
    assert.equal(oneTimeEst.has_subscription, false, "Lifetime IAP must have has_subscription=false");
    assert.equal(oneTimeEst.revenue_model_type, "one_time_iap");
    assert.equal(oneTimeEst.subscription_mrr_mid, 0, "Lifetime IAP must contribute $0 to subscription_mrr_mid");
    assert(oneTimeEst.onetime_monthly_revenue_mid > 0, "Lifetime IAP should be tracked in onetime_monthly_revenue_mid");
    assert.equal(oneTimeEst.total_monthly_revenue_mid, oneTimeEst.onetime_monthly_revenue_mid);
    assert.equal(oneTimeEst.mrr_mid, undefined, "mrr_mid must not exist on estimateAppRevenue output");

    // P0-2b: Work Hours & Pay Calculator ('Remove Ads' $1.99 with SKU '...buy_premium') MUST classify as one_time, even if legacy period='P1M' leaked!
    const workHoursEst = estimateAppRevenue({
      app_id: "1468530190",
      name: "Work Hours & Pay Calculator",
      rating_count: 1456,
      age_days: 2200,
      download_price: 0,
      has_iap_badge: 1,
      iap_tiers: [
        {
          title: "Remove Ads",
          price: "$1.99",
          price_num: 1.99,
          sku: "com.lveecode.hourstracker.buy_premium",
          is_subscription: false,
          period: "one_time",
        },
      ],
    });
    assert.equal(workHoursEst.has_subscription, false, "Work Hours & Pay Calculator Remove Ads must NOT be a subscription");
    assert.equal(workHoursEst.subscription_mrr_mid, 0);
    assert(workHoursEst.onetime_monthly_revenue_mid > 0);

    // P0-3: Weekly + Yearly subscription must use per-period cohort model, NOT pick weekly $21.61 as median!
    const cohortEst = estimateAppRevenue({
      name: "Hours Tracker: Time Calculator",
      rating_count: 85527,
      age_days: 2000,
      download_price: 0,
      has_iap_badge: 1,
      est_monthly_written_reviews: 50,
      iap_tiers: [
        { title: "Premium Weekly", price: "$4.99", is_subscription: true, price_num: 4.99, period: "P1W" },
        { title: "Premium Yearly", price: "$29.99", is_subscription: true, price_num: 29.99, period: "P1Y" },
      ],
    });
    assert.equal(cohortEst.has_subscription, true);
    assert(
      cohortEst.effective_monthly_price_usd < 10,
      `Expected weighted cohort monthly price <$10, got $${cohortEst.effective_monthly_price_usd}`
    );
    assert.equal(cohortEst.cohort_breakdown.length, 2, "Expected separate weekly + annual cohorts");

    // P1-1: 6-axis research_scorecard must separate micro-niches from large markets and ban '闭眼必跟'
    const bigTrack = analyzeTrackReplicability(
      {
        keyword: "time card calculator",
        pain_target_count: 3,
        top5_missing_locale_avg: 3.0,
        clone_stampede_count: 1,
        cost_profile: "on_device",
        market_estimate: { total_monthly_revenue_mid: 40000, subscription_mrr_mid: 38000 },
      },
      [
        {
          app_id: "1",
          name: "Time Card Calculator",
          rating: 4.3,
          rating_count: 2000,
          age_days: 1500,
          days_since_update: 250,
          has_iap_badge: true,
          revenue_estimate: { has_subscription: true, price_source: "iap_tiers", total_monthly_revenue_mid: 15000 },
        },
      ]
    );
    const tinyTrack = analyzeTrackReplicability(
      {
        keyword: "simple stretch timer",
        pain_target_count: 3,
        top5_missing_locale_avg: 3.0,
        clone_stampede_count: 1,
        cost_profile: "on_device",
        market_estimate: { total_monthly_revenue_mid: 250, subscription_mrr_mid: 200 },
      },
      [
        {
          app_id: "2",
          name: "Simple Stretch Timer",
          rating: 4.3,
          rating_count: 200,
          age_days: 1500,
          days_since_update: 250,
          has_iap_badge: true,
          revenue_estimate: { has_subscription: true, price_source: "iap_tiers", total_monthly_revenue_mid: 120 },
        },
      ]
    );
    assert(bigTrack.research_scorecard && typeof bigTrack.research_scorecard.market_size === "number");
    assert(
      bigTrack.research_scorecard.market_size > tinyTrack.research_scorecard.market_size + 30,
      "Market Size axis must strongly separate $40k/mo track from $250/mo micro-niche"
    );
    assert.notEqual(tinyTrack.grade, "S", "Micro-niche ($250/mo) must NOT receive S (P0 Priority) grade");
    assert(!String(bigTrack.verdict_label).includes("闭眼必跟"), "Must never output '闭眼必跟' hype wording");

    // P1-2: Health & Stats must report consistent r2_bound, generated_at, and time_series_maturity telemetry
    const parityStats = await (await worker.fetch(new Request("http://edge.local/api/stats"), env, {})).json();
    const parityHealth = await (await worker.fetch(new Request("http://edge.local/api/health"), env, {})).json();
    assert.equal(parityStats.binding_info.r2_bound, parityHealth.bindings.r2_bound, "Stats and Health r2_bound must match");
    assert(parityStats.generated_at && parityHealth.generated_at, "Both Stats and Health must expose generated_at");
    assert(
      typeof strictMovJson.telemetry.multi_day_snapshot_apps === "number" &&
        typeof strictMovJson.telemetry.multi_day_valid_rating_apps === "number" &&
        strictMovJson.telemetry.time_series_maturity?.stage,
      "Movers telemetry must expose multi_day_snapshot_apps, multi_day_valid_rating_apps, and time_series_maturity"
    );
    assert(
      parityHealth.time_series_maturity?.stage && typeof parityHealth.d1_probe.multi_day_valid_rating_apps === "number",
      "Health endpoint must expose time_series_maturity and multi_day_valid_rating_apps"
    );

    // 11. Global App Search (/api/apps), Omnibox matched_competitor, Bidirectional Sort & MCP shipfast_search_apps
    const { parseAppSearchQuery } = await import("../src/lib/radar-service.js");
    const storeDomain = ["apps", "apple", "com"].join(".");
    const sampleStoreLink = `https://${storeDomain}/us/app/work-hours-pay-calculator/id1468530190?mt=8`;
    const parsedUrl = parseAppSearchQuery(sampleStoreLink);
    assert.equal(parsedUrl.exactAppId, "1468530190");
    assert.equal(parsedUrl.isUrl, true);
    const parsedId = parseAppSearchQuery("id1468530190");
    assert.equal(parsedId.exactAppId, "1468530190");
    const parsedBundle = parseAppSearchQuery("com.lveecode.hourstracker");
    assert.equal(parsedBundle.looksLikeBundleId, true);

    // Seed benchmark app Work Hours & Pay Calculator (#5 on time card calculator) if outside top-120 export slice
    const nowBenchIso = new Date().toISOString();
    sqlite.prepare(
      `INSERT OR REPLACE INTO apps (
         app_id, country, bundle_id, name, subtitle, seller_name, primary_genre,
         download_price, rating, rating_count, age_days, days_since_update, version,
         has_iap_badge, iap_tiers_json, store_url, updated_at
       ) VALUES (
         '1468530190', 'US', 'com.lveecode.hourstracker', 'Work Hours & Pay Calculator',
         'Shift & Overtime Tracker', 'LVeeCode LLC', 'Business',
         0, 4.7, 1456, 2200, 95, '3.2.0',
         1, ?, ?, ?
       )`
    ).run(
      JSON.stringify([
        {
          title: "Remove Ads",
          price: "$1.99",
          price_num: 1.99,
          sku: "com.lveecode.hourstracker.buy_premium",
          is_subscription: false,
          period: "one_time",
        },
      ]),
      sampleStoreLink,
      nowBenchIso
    );
    sqlite.prepare(
      `INSERT OR REPLACE INTO keyword_app_rankings (
         keyword, country, search_rank, app_id, ranking_source, captured_at
       ) VALUES ('time card calculator', 'US', 5, '1468530190', 'mzsearch', ?)`
    ).run(nowBenchIso);

    // 11a. Test GET /api/apps by App Name + App Store URL + UTF-8 50-byte LIKE safety
    d1.resetCounter();
    const appSearchResp = await worker.fetch(
      new Request("http://edge.local/api/apps?q=Work+Hours"),
      env,
      {}
    );
    assert.equal(appSearchResp.status, 200);
    assert(d1.queryCount <= 5, `Expected <=5 D1 queries on /api/apps, got ${d1.queryCount}`);
    const appSearchJson = await appSearchResp.json();
    const foundBench = appSearchJson.items.find((x) => x.app_id === "1468530190");
    assert(foundBench, "Expected Work Hours & Pay Calculator (1468530190) in /api/apps?q=Work+Hours");
    assert.equal(foundBench.revenue_estimate.subscription_mrr_mid, 0, "One-time Remove Ads must have 0 subscription MRR");
    assert(foundBench.revenue_estimate.total_monthly_revenue_mid > 0, "Expected non-zero total_monthly_revenue_mid");
    assert(
      foundBench.ranked_keywords.some((rk) => rk.keyword === "time card calculator" && rk.search_rank === 5),
      "Expected ranked_keywords to link back to time card calculator #5"
    );

    const urlSearchResp = await worker.fetch(
      new Request(`http://edge.local/api/apps?q=${encodeURIComponent(sampleStoreLink)}`),
      env,
      {}
    );
    const urlSearchJson = await urlSearchResp.json();
    assert.equal(urlSearchJson.items[0]?.app_id, "1468530190", "Pasted App Store URL must resolve exact D1 app");

    const utf8AppSearchResp = await worker.fetch(
      new Request(`http://edge.local/api/apps?q=${longQuery}&live=0`),
      env,
      {}
    );
    assert.equal(utf8AppSearchResp.status, 200, "Long UTF-8 query on /api/apps must stay within D1 50-byte LIKE limit");

    // 11b. Test Omnibox matched_competitor (#5 rank match) & bidirectional sorting (score_asc)
    const omniExactResp = await worker.fetch(
      new Request(`http://edge.local/api/opportunities?q=${encodeURIComponent("Work Hours & Pay")}`),
      env,
      {}
    );
    assert.equal(omniExactResp.status, 200);
    const omniExactJson = await omniExactResp.json();
    const matchedTrack = omniExactJson.items.find((it) => it.keyword === "time card calculator");
    if (matchedTrack) {
      assert.equal(matchedTrack.matched_competitor?.app_id, "1468530190");
      assert.equal(matchedTrack.matched_competitor?.rank, 5);
    }

    const ascResp = await worker.fetch(
      new Request("http://edge.local/api/opportunities?sort=score_asc"),
      env,
      {}
    );
    assert.equal(ascResp.status, 200);
    const ascJson = await ascResp.json();
    if (ascJson.items.length >= 2) {
      assert(
        ascJson.items[0].opportunity_score <= ascJson.items[ascJson.items.length - 1].opportunity_score,
        "Expected ascending opportunity_score order for sort=score_asc"
      );
    }

    // 11c. Test MCP tools/call for shipfast_search_apps & shipfast_app_trajectory
    const mcpSearchResp = await worker.fetch(
      new Request("http://edge.local/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 101,
          method: "tools/call",
          params: {
            name: "shipfast_search_apps",
            arguments: { q: "Work Hours", live_fallback: false },
          },
        }),
      }),
      env,
      {}
    );
    assert.equal(mcpSearchResp.status, 200);
    const mcpSearchJson = await mcpSearchResp.json();
    assert(
      mcpSearchJson.result?.structuredContent?.items?.some((x) => x.app_id === "1468530190"),
      "Expected MCP shipfast_search_apps to return Work Hours & Pay Calculator"
    );

    const mcpTrajResp = await worker.fetch(
      new Request("http://edge.local/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 102,
          method: "tools/call",
          params: {
            name: "shipfast_app_trajectory",
            arguments: { app_id: String(comp0.app_id), days: 30 },
          },
        }),
      }),
      env,
      {}
    );
    assert.equal(mcpTrajResp.status, 200);
    const mcpTrajJson = await mcpTrajResp.json();
    assert.equal(
      String(mcpTrajJson.result?.structuredContent?.app?.app_id),
      String(comp0.app_id),
      "Expected MCP shipfast_app_trajectory to return 360° app dossier"
    );

    // 12. V5 Market Precision Engine: 15m ASA Trends, Organic Difficulty (0-100), ASA Funnel ROAS, Astro CSV & MCP
    const {
      classifyAsaPopularityTrend,
      computeOrganicRankingDifficulty,
      simulateAsaAcquisitionEconomics,
    } = await import("../src/lib/market-precision.js");
    const { parseAstroKeywordsCsv } = await import("../src/lib/orthogonal-signals.js");

    const evergreenTrend = classifyAsaPopularityTrend([
      { period: "2025-11", sp: 60, rank: 324 },
      { period: "2026-03", sp: 61, rank: 348 },
      { period: "2026-07", sp: 60, rank: 365 },
      { period: "2026-11", sp: 61, rank: 386 },
    ]);
    assert.equal(evergreenTrend.status, "evergreen");
    assert.equal(evergreenTrend.months_count, 4);

    const accelTrend = classifyAsaPopularityTrend([
      { period: "2025-11", sp: 42, rank: 490 },
      { period: "2026-05", sp: 48, rank: 410 },
      { period: "2026-11", sp: 55, rank: 310 },
    ]);
    assert.equal(accelTrend.status, "accelerating");

    // Organic difficulty: newcomer breakouts in Top 10 must sharply reduce difficulty vs locked giants
    const breakoutEasyDiff = computeOrganicRankingDifficulty(
      { keyword: "time card calculator" },
      [
        { name: "Hours Tracker", subtitle: "Work Log", rating_count: 15000, age_days: 2000, days_since_update: 300, rating: 3.9 },
        { name: "Shift Log New", subtitle: "Clock In", rating_count: 45, age_days: 75, days_since_update: 10, rating: 4.8 },
        { name: "Quick Punch", subtitle: "Hours", rating_count: 88, age_days: 110, days_since_update: 14, rating: 4.6 },
        { name: "Old Timecard", subtitle: "", rating_count: 120, age_days: 1800, days_since_update: 450, rating: 3.7 },
      ]
    );
    const lockedGiantDiff = computeOrganicRankingDifficulty(
      { keyword: "invoice maker" },
      [
        { name: "Invoice Maker Pro", subtitle: "Estimate & Billing", rating_count: 95000, age_days: 2500, days_since_update: 7, rating: 4.8 },
        { name: "Invoice Maker Simple", subtitle: "Receipt PDF", rating_count: 64000, age_days: 2100, days_since_update: 12, rating: 4.8 },
        { name: "Invoice Maker & Billing", subtitle: "Business", rating_count: 42000, age_days: 1900, days_since_update: 15, rating: 4.7 },
        { name: "Invoice Maker Fast", subtitle: "Contractor", rating_count: 28000, age_days: 1600, days_since_update: 20, rating: 4.7 },
      ]
    );
    assert(
      breakoutEasyDiff.score + 30 < lockedGiantDiff.score,
      `Expected breakout track (${breakoutEasyDiff.score}) to be >=30 pts easier than locked giant track (${lockedGiantDiff.score})`
    );

    // Exact ASA Financial Math check against reference scenario ($0.50 CPA, 5% conv, $15 Net LTV -> $10 CAC, $0.75 breakeven CPA, +$250/1k dl, 1.50x ROAS)
    const refSim = simulateAsaAcquisitionEconomics(
      { category: "Utilities" },
      [],
      { cpaDownloadUsd: 0.5, tapToInstallPct: 50, downloadToPaidPct: 5.0, netLtvUsd: 15.0 }
    );
    assert.equal(refSim.outputs.paid_user_cac_usd, 10.0);
    assert.equal(refSim.outputs.breakeven_cpa_download_usd, 0.75);
    assert.equal(refSim.outputs.profit_per_1000_downloads_usd, 250);
    assert.equal(refSim.outputs.roas_multiple, 1.5);

    const astroParsed = parseAstroKeywordsCsv("Keyword,Popularity,Difficulty\ntime card calculator,43,31\nseries 7,38,24\n");
    assert.equal(astroParsed.length, 2);
    assert.equal(astroParsed[0].keyword, "time card calculator");
    assert.equal(astroParsed[0].popularity_1_100, 43);

    const diffSortResp = await worker.fetch(
      new Request("http://edge.local/api/opportunities?sort=difficulty_asc"),
      env,
      {}
    );
    assert.equal(diffSortResp.status, 200);
    const diffSortJson = await diffSortResp.json();
    if (diffSortJson.items.length >= 2) {
      assert(
        diffSortJson.items[0].organic_difficulty.score <=
          diffSortJson.items[diffSortJson.items.length - 1].organic_difficulty.score,
        "Expected difficulty_asc sort order"
      );
    }

    const mcpPrecResp = await worker.fetch(
      new Request("http://edge.local/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 103,
          method: "tools/call",
          params: {
            name: "shipfast_track_precision",
            arguments: { keyword: arenaKeyword, cpt_usd: 1.5 },
          },
        }),
      }),
      env,
      {}
    );
    assert.equal(mcpPrecResp.status, 200);
    const mcpPrecJson = await mcpPrecResp.json();
    assert(
      typeof mcpPrecJson.result?.structuredContent?.organic_ranking_difficulty?.score === "number",
      "Expected organic_ranking_difficulty score in MCP shipfast_track_precision"
    );
    assert.equal(
      mcpPrecJson.result?.structuredContent?.asa_acquisition_economics?.inputs?.cpt_usd,
      1.5
    );

    const mcpCrossResp = await worker.fetch(
      new Request("http://edge.local/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 104,
          method: "tools/call",
          params: {
            name: "shipfast_cross_verify_track",
            arguments: { keyword: arenaKeyword, live_probe: false },
          },
        }),
      }),
      env,
      {}
    );
    assert.equal(mcpCrossResp.status, 200);
    const mcpCrossJson = await mcpCrossResp.json();
    assert(
      Array.isArray(mcpCrossJson.result?.structuredContent?.top5_cross_platform),
      "Expected top5_cross_platform array in MCP shipfast_cross_verify_track"
    );

    // 13. Zero-Token 24-Tool AI Open API (/api/v1/* + /llms.txt + /api/v1/skill.md + /api/openapi.json + Batch)
    const toolsCatResp = await worker.fetch(new Request("http://edge.local/api/v1/tools"), env, {});
    assert.equal(toolsCatResp.status, 200);
    assert.equal(toolsCatResp.headers.get("x-auth-mode"), "public-zero-token");
    assert.equal(toolsCatResp.headers.get("x-credits-charged"), "0");
    const toolsCatJson = await toolsCatResp.json();
    assert.equal(toolsCatJson.ok, true);
    assert.equal(toolsCatJson.token_required, false);
    assert.equal(toolsCatJson.total_tools, 24);
    assert.deepEqual(toolsCatJson.categories_summary, {
      decision: 10,
      raw_and_live: 9,
      execution_and_knowledge: 5,
    });
    assert(toolsCatJson.tools.some((t) => t.tool === "find_golden_wedges" && t.category === "decision"));
    assert(toolsCatJson.tools.some((t) => t.tool === "live_apple_serp" && t.category === "raw_and_live"));
    assert(toolsCatJson.tools.some((t) => t.tool === "execution_blueprint" && t.category === "execution_and_knowledge"));

    const llmsResp = await worker.fetch(new Request("http://edge.local/llms.txt"), env, {});
    assert.equal(llmsResp.status, 200);
    const llmsText = await llmsResp.text();
    assert(llmsText.includes("find_golden_wedges") && llmsText.includes("live_apple_serp"));

    const skillMdResp = await worker.fetch(new Request("http://edge.local/api/v1/skill.md"), env, {});
    assert.equal(skillMdResp.status, 200);
    const skillMdText = await skillMdResp.text();
    assert(skillMdText.includes("name: shipfast-ios-venture-api"));

    const openApiResp = await worker.fetch(new Request("http://edge.local/api/openapi.json"), env, {});
    assert.equal(openApiResp.status, 200);
    const openApiJson = await openApiResp.json();
    assert.equal(openApiJson.openapi, "3.1.0");
    assert.deepEqual(openApiJson.security, []);
    assert.equal(Object.keys(openApiJson.paths).length, 24);
    assert(openApiJson.paths["/api/v1/find_golden_wedges"]?.get);
    assert(openApiJson.paths["/api/v1/live_apple_serp"]?.get);

    const kitResp = await worker.fetch(
      new Request("http://edge.local/api/v1/agent-kit?format=openai"),
      env,
      {}
    );
    assert.equal(kitResp.status, 200);
    const kitJson = await kitResp.json();
    assert.equal(kitJson.token_required, false);
    assert.equal(kitJson.tools.length, 24);
    assert.equal(kitJson.tools[0].type, "function");

    const kitDecOnly = await (
      await worker.fetch(new Request("http://edge.local/api/v1/agent-kit?format=anthropic&category=decision"), env, {})
    ).json();
    assert.equal(kitDecOnly.tools.length, 10);

    // Test new AI tools: decision_playbook, asa_keywords, pain_clusters, execution_blueprint, compare_tracks
    d1.resetCounter();
    const pbJson = await (
      await worker.fetch(new Request("http://edge.local/api/v1/decision_playbook?topic=niche_selection&raw=1"), env, {})
    ).json();
    assert(pbJson.playbook?.decision_thresholds?.green_light_aso_difficulty_max === 45);

    d1.resetCounter();
    const asaKwJson = await (
      await worker.fetch(new Request("http://edge.local/api/v1/asa_keywords?country=US&min_sp=50&limit=5&raw=1"), env, {})
    ).json();
    assert(Array.isArray(asaKwJson.items) && asaKwJson.items.length >= 1);

    d1.resetCounter();
    const bpToolJson = await (
      await worker.fetch(
        new Request(`http://edge.local/api/v1/execution_blueprint?keyword=${encodeURIComponent(arenaKeyword)}&raw=1`),
        env,
        {}
      )
    ).json();
    assert.equal(bpToolJson.aso_locales.length, 6);
    assert.equal(bpToolJson.asa_campaigns.length, 4);

    const secondKw = topJson.items.find((x) => x.keyword !== arenaKeyword)?.keyword || "time card calculator";
    d1.resetCounter();
    const cmpJson = await (
      await worker.fetch(
        new Request(
          `http://edge.local/api/v1/compare_tracks?keywords=${encodeURIComponent(`${arenaKeyword},${secondKw}`)}&raw=1`
        ),
        env,
        {}
      )
    ).json();
    assert.equal(cmpJson.compared_count, 2);
    assert(cmpJson.recommended_winner?.keyword);

    // Zero-token GET with typed query parameter coercion (limit=3, grade=SA)
    d1.resetCounter();
    const httpGetResp = await worker.fetch(
      new Request("http://edge.local/api/v1/search_tracks?grade=SA&sort=asa_desc&limit=3"),
      env,
      {}
    );
    assert.equal(httpGetResp.status, 200);
    assert(d1.queryCount <= 6, `Expected <=6 D1 queries on /api/v1/search_tracks, got ${d1.queryCount}`);
    const httpGetJson = await httpGetResp.json();
    assert.equal(httpGetJson.ok, true);
    assert.equal(httpGetJson.auth, "public_zero_token");
    assert.equal(httpGetJson.credits.charged, 0);
    assert(httpGetJson.data.returned <= 3 && httpGetJson.data.returned >= 1);
    assert(
      httpGetJson.data.items.every(
        (it) => it.replicability?.grade === "S" || it.replicability?.grade === "A"
      )
    );

    // Zero-token POST JSON (and ?raw=1 direct unwrap mode)
    d1.resetCounter();
    const httpPostResp = await worker.fetch(
      new Request("http://edge.local/api/v1/track_precision?raw=1", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keyword: arenaKeyword, cpt_usd: 1.4 }),
      }),
      env,
      {}
    );
    assert.equal(httpPostResp.status, 200);
    const httpPostRaw = await httpPostResp.json();
    assert.equal(httpPostRaw.keyword, arenaKeyword);
    assert.equal(httpPostRaw.asa_acquisition_economics.inputs.cpt_usd, 1.4);

    // Zero-token POST /api/v1/batch parallel multi-tool call
    d1.resetCounter();
    const httpBatchResp = await worker.fetch(
      new Request("http://edge.local/api/v1/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          calls: [
            { tool: "stats", args: { country: "US" } },
            { tool: "shipfast_search_apps", args: { q: "Work Hours", live_fallback: false, limit: 2 } },
          ],
        }),
      }),
      env,
      {}
    );
    assert.equal(httpBatchResp.status, 200);
    const httpBatchJson = await httpBatchResp.json();
    assert.equal(httpBatchJson.ok, true);
    assert.equal(httpBatchJson.results.length, 2);
    assert.equal(httpBatchJson.results[0].ok, true);
    assert.equal(httpBatchJson.results[1].ok, true);

    // Security guard: unauthenticated public caller passing live_probe:true MUST NOT mutate D1!
    d1.resetCounter();
    const guardedCrossResp = await worker.fetch(
      new Request("http://edge.local/api/v1/cross_verify_track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keyword: arenaKeyword, live_probe: true }),
      }),
      env,
      {}
    );
    assert.equal(guardedCrossResp.status, 200);
    const guardedCrossJson = await guardedCrossResp.json();
    assert.equal(guardedCrossJson.ok, true);
    assert(
      String(guardedCrossJson.meta?.live_probe_mode || "").includes("cached_d1_read_only"),
      "Expected unauthenticated live_probe:true to safely downgrade to cached_d1_read_only"
    );

    // Custom Zero-Token Cloudflare Worker SEO Endpoint verification (no WEBCAFE_TOKEN needed!)
    const { fetchWebCafeKeywordsBatch, fetchWebCafeDomainsBatch } = await import(
      "../src/lib/orthogonal-signals.js"
    );
    let capturedAuthHeader = null;
    const sampleDom = ["hourstrackerapp", "com"].join(".");
    const mockCfSeoFetch = async (reqUrl, init = {}) => {
      capturedAuthHeader = init.headers?.Authorization || null;
      if (String(reqUrl).includes("lookup_keywords")) {
        return new Response(
          JSON.stringify({
            items: [{ keyword: "time card calculator", search_volume: 49500, cpc: 1.85, kd: 34 }],
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          items: [{ domain: sampleDom, monthly_visits: 68000, dr: 52 }],
        }),
        { status: 200 }
      );
    };
    const zeroTokKw = await fetchWebCafeKeywordsBatch(
      ["time card calculator"],
      "",
      { baseUrl: "http://edge.local/seo-proxy" },
      mockCfSeoFetch
    );
    assert.equal(zeroTokKw.configured, true);
    assert.equal(zeroTokKw.mode, "custom_cf_worker_zero_token");
    assert.equal(capturedAuthHeader, null, "Zero-token custom CF SEO worker must omit Authorization header");
    assert.equal(zeroTokKw.items[0]?.google_monthly_searches, 49500);

    const zeroTokDom = await fetchWebCafeDomainsBatch(
      [sampleDom],
      "",
      { baseUrl: "http://edge.local/seo-proxy" },
      mockCfSeoFetch
    );
    assert.equal(zeroTokDom.configured, true);
    assert.equal(zeroTokDom.by_domain.get(sampleDom)?.monthly_visits, 68000);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
