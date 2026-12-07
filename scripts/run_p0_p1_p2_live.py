#!/usr/bin/env python3
"""
End-to-End Live Executor for Venture OS P0 + P1 + P2:
  1. [P1] Reverse-seeds Top-35 non-brand Official Apple Ads (`SP 56-70`) utility tracks
     and executes full L1-L5 scanning + MZStore US IAP pricing on Top-14 brand-new tracks.
  2. [P2] Runs unattended daily time-series patrol (`2026-12-07` vs `2026-12-04` real 3d slope),
     progressive L5 pricing backfill (`budget=30`), and 3-Engine Anomaly Detection
     (`DARK_HORSE_BREAKOUT`, `PRICE_CHANGE`, `REVIEW_CRASH_SPIKE`).
  3. [P0] Applies migration `0004_system_cdc_and_anomalies.sql` to remote Cloudflare D1,
     pushes ONLY incremental delta rows via `push_delta_to_cloudflare.py` (or seeds fresh preview D1
     if the 60m preview account rotated), builds & deploys the Fail-Closed Worker, injects
     `RADAR_ADMIN_TOKEN` Worker secret, and verifies remote D1 telemetry!
"""

from __future__ import annotations

import glob
import os
import re
import subprocess
import sys
import time
from typing import Dict, List

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from scripts.push_delta_to_cloudflare import load_dotenv_dict  # noqa: E402
from scripts.run_100x_l5_and_deploy import (  # noqa: E402
    EXPORT_DIR,
    WRANGLER_BIN,
    WRANGLER_TOML,
    _execute_one_d1_batch,
    _lookup_d1_uuid,
    build_env,
    build_mega_sql_batches,
    detect_auth_flags,
    provision_d1_and_optional_r2,
    run_step,
)


def main() -> int:
    t_all = time.time()

    print("=== [Phase P1] Reverse-ASA Discovery (7,500 Official Terms -> Top 35 Enqueued -> 14 Full L1-L5 Scanned) ===", flush=True)
    run_step(
        [
            sys.executable,
            "scripts/reverse_seed_from_asa.py",
            "--top",
            "35",
            "--scan-limit",
            "14",
        ]
    )

    print("\n=== [Phase P2] Daily Time-Series Patrol (1,200 Core Snapshots + 30 L5 IAP Backfill + 3-Engine Anomalies) ===", flush=True)
    run_step(
        [
            sys.executable,
            "scripts/daily_patrol.py",
            "--limit",
            "1200",
            "--l5-budget",
            "30",
        ]
    )

    print("\n=== [Phase P0] Remote Cloudflare D1 Migration 0004, Incremental CDC Sync, Secret Hardening & Worker Deploy ===", flush=True)
    old_toml = open(WRANGLER_TOML, encoding="utf-8").read()
    m_old = re.search(r'database_id\s*=\s*"([^"]+)"', old_toml)
    prev_db_id = m_old.group(1) if m_old else ""

    extra_flags = detect_auth_flags()
    existing_uuid = _lookup_d1_uuid("ship-fast-radar-db", extra_flags)
    db_id = provision_d1_and_optional_r2(extra_flags)
    if not db_id:
        print("  [Error] Failed to resolve remote D1 database_id", flush=True)
        return 1

    is_brand_new_remote_db = existing_uuid is None or db_id != prev_db_id

    run_step(["npm", "run", "build"], timeout=90.0)
    run_step(
        [
            WRANGLER_BIN,
            "d1",
            "migrations",
            "apply",
            "ship-fast-radar-db",
            "--remote",
            *extra_flags,
        ],
        timeout=60.0,
    )

    if is_brand_new_remote_db:
        print(f"  ℹ Fresh preview D1 provisioned ({db_id}) -> seeding baseline via 4x concurrent mega-batches...", flush=True)
        import concurrent.futures

        run_step(
            [
                sys.executable,
                "scripts/export_to_cloudflare.py",
                "--out-dir",
                EXPORT_DIR,
                "--skip-r2-files",
            ],
            timeout=60.0,
        )
        chunks = sorted(glob.glob(os.path.join(EXPORT_DIR, "d1_chunks", "chunk_*.sql")))
        megas = build_mega_sql_batches(chunks, max_bytes=1_600_000)
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            futs = [
                pool.submit(_execute_one_d1_batch, idx, len(megas), mf, extra_flags)
                for idx, mf in enumerate(megas, start=1)
            ]
            done_n = 0
            for fut in concurrent.futures.as_completed(futs):
                _, ok, msg = fut.result()
                done_n += 1
                if done_n % 10 == 0 or done_n == len(megas) or not ok:
                    print(f"    [Mega {done_n}/{len(megas)}] {'✓' if ok else '✗'} {msg}", flush=True)
        run_step([sys.executable, "scripts/push_delta_to_cloudflare.py", "--init-watermark"])
    else:
        print(f"  ⚡ Existing D1 active ({db_id}) -> executing P0 Incremental updated_at CDC Delta Push!", flush=True)
        t_cdc = time.time()
        run_step(
            [
                sys.executable,
                "scripts/push_delta_to_cloudflare.py",
                "--transport",
                "wrangler",
            ],
            timeout=90.0,
        )
        print(f"  ✓ Incremental CDC Delta Push completed in {time.time() - t_cdc:.2f}s!", flush=True)

    # Deploy hardened Worker
    dep = run_step([WRANGLER_BIN, "deploy", *extra_flags], timeout=90.0, capture=True)
    dep_out = (dep.stdout or "") + "\n" + (dep.stderr or "")
    for line in dep_out.splitlines():
        if any(k in line for k in ("https://", "Version ID", "claim-preview", "Claim", "Deployed")):
            print(" ", line, flush=True)

    # Inject RADAR_ADMIN_TOKEN into remote Worker secret (without printing token value!)
    dotenv = load_dotenv_dict()
    admin_tok = dotenv.get("RADAR_ADMIN_TOKEN", "")
    if len(admin_tok) >= 24:
        sec_proc = subprocess.run(
            [WRANGLER_BIN, "secret", "put", "RADAR_ADMIN_TOKEN", *extra_flags],
            cwd=REPO_ROOT,
            env=build_env(),
            input=admin_tok,
            text=True,
            capture_output=True,
            timeout=35.0,
            check=False,
        )
        print(
            f"  ✓ Worker secret RADAR_ADMIN_TOKEN provisioned (exit={sec_proc.returncode})",
            flush=True,
        )

    # Verify remote D1 counts directly
    verify = run_step(
        [
            WRANGLER_BIN,
            "d1",
            "execute",
            "ship-fast-radar-db",
            "--remote",
            *extra_flags,
            "--command",
            (
                "SELECT COUNT(*) AS done_tracks, "
                "SUM(CASE WHEN asa_popularity IS NOT NULL THEN 1 ELSE 0 END) AS done_official_asa "
                "FROM keyword_tasks WHERE stage='DONE'; "
                "SELECT COUNT(DISTINCT snapshot_date) AS snap_dates, COUNT(*) AS total_snaps FROM app_snapshots; "
                "SELECT COUNT(*) AS l5_priced_apps FROM apps WHERE iap_tiers_json IS NOT NULL AND iap_tiers_json != '[]'; "
                "SELECT anomaly_type, COUNT(*) AS cnt FROM radar_anomalies GROUP BY anomaly_type;"
            ),
        ],
        timeout=35.0,
        capture=True,
    )
    print("\n=== Remote Cloudflare D1 Live Verification ===", flush=True)
    print(verify.stdout or verify.stderr, flush=True)
    print(f"=== All P0 + P1 + P2 Live Steps Finished in {time.time() - t_all:.1f}s ===", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
