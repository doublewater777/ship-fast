#!/usr/bin/env python3
"""
100-Step End-to-End Orchestrator:
  1. Backfills Apple L5 IAP price tiers (`addOns` + SKUs), subtitles, version histories,
     artwork palettes, and relations across:
       - Wave 1: ALL 10 Official Apple Ads (SP 53-63) DONE tracks (Top-6 = 49 apps)
       - Wave 2: Top High-Score S/A Green-Light tracks (score >= 75 = 110 apps)
  2. Syncs local Miniflare D1 & prebuilds R2 Zero-D1-Read Snapshots (`_snapshots/v1/*.json`).
  3. Provisions/resolves remote Cloudflare D1 (`ship-fast-radar-db`), applies migrations
     `0001`+`0002`+`0003`, coalesces SQL chunks into ~1.8MB batches and imports concurrently,
     deploys the optimized Worker, and live-verifies `/api/health` + `/api/opportunities?sort=asa_desc`.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import glob
import json
import os
import re
import subprocess
import sys
import time
import urllib.request
from typing import Dict, List, Optional, Tuple

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WRANGLER_BIN = os.path.join(REPO_ROOT, "node_modules", ".bin", "wrangler")
WRANGLER_TOML = os.path.join(REPO_ROOT, "wrangler.toml")
EXPORT_DIR = os.path.join(REPO_ROOT, "data", "cloudflare_export")


def build_env() -> Dict[str, str]:
    env = os.environ.copy()
    env["PATH"] = f"/opt/homebrew/bin:/usr/local/bin:{env.get('PATH', '')}"
    return env


def run_step(
    cmd: List[str], timeout: Optional[float] = None, capture: bool = False
) -> subprocess.CompletedProcess:
    return subprocess.run(
        cmd,
        cwd=REPO_ROOT,
        env=build_env(),
        text=True,
        capture_output=capture,
        timeout=timeout,
        check=False,
    )


def detect_auth_flags() -> List[str]:
    """Use real Cloudflare credentials if available in sandbox; otherwise pass `--temporary`."""
    home_dir = os.environ.get("HOME", "")
    pref_dir = os.path.join(home_dir, "Library", "Preferences", ".wrangler")
    oauth_cfg = os.path.join(pref_dir, "config", "default.toml")
    temp_cfg = os.path.join(pref_dir, "wrangler-temporary-account.toml")

    if os.environ.get("CLOUDFLARE_API_TOKEN") or os.path.exists(oauth_cfg):
        return []

    if os.path.exists(temp_cfg):
        age_sec = time.time() - os.path.getmtime(temp_cfg)
        if age_sec > 3300:
            os.remove(temp_cfg)
    return ["--temporary"]


def is_r2_configured_in_toml() -> bool:
    if not os.path.exists(WRANGLER_TOML):
        return False
    for line in open(WRANGLER_TOML, encoding="utf-8"):
        if line.strip().startswith("[[r2_buckets]]"):
            return True
    return False


def _lookup_d1_uuid(db_name: str, extra_flags: List[str]) -> Optional[str]:
    d1_list = run_step(
        [WRANGLER_BIN, "d1", "list", "--json", *extra_flags],
        timeout=30.0,
        capture=True,
    )
    if d1_list.returncode == 0 and d1_list.stdout:
        raw = d1_list.stdout.strip()
        idx = raw.find("[")
        if idx >= 0:
            try:
                for item in json.loads(raw[idx:]):
                    if isinstance(item, dict) and item.get("name") == db_name:
                        return item.get("uuid")
            except json.JSONDecodeError:
                pass
    return None


def provision_d1_and_optional_r2(extra_flags: List[str]) -> Optional[str]:
    db_name = "ship-fast-radar-db"
    bucket_name = "ship-fast-radar-raw"

    db_id = _lookup_d1_uuid(db_name, extra_flags)
    if not db_id:
        for attempt in range(2):
            print(
                f"=== Creating D1 Database '{db_name}' (attempt {attempt + 1}, {' '.join(extra_flags) or 'user account'}) ===",
                flush=True,
            )
            cr = run_step(
                [WRANGLER_BIN, "d1", "create", db_name, *extra_flags],
                timeout=35.0,
                capture=True,
            )
            cr_out = (cr.stdout or "") + "\n" + (cr.stderr or "")
            for line in cr_out.splitlines():
                if any(k in line for k in ("claim-preview", "database_id", "Created", "Account")):
                    print(" ", line, flush=True)
            m = re.search(
                r'(?:database_id|"database_id"|"uuid")\s*[:=]\s*"([0-9a-fA-F-]{36})"',
                cr_out,
            )
            if m:
                db_id = m.group(1)
                break
            time.sleep(1.5)
            db_id = _lookup_d1_uuid(db_name, extra_flags)
            if db_id:
                break

    if db_id and os.path.exists(WRANGLER_TOML):
        txt = open(WRANGLER_TOML, encoding="utf-8").read()
        new_txt = re.sub(
            r'database_id\s*=\s*"[^"]+"',
            f'database_id = "{db_id}"',
            txt,
            count=1,
        )
        if new_txt != txt:
            open(WRANGLER_TOML, "w", encoding="utf-8").write(new_txt)
            print(f"  ✓ Patched wrangler.toml database_id -> {db_id}", flush=True)
        else:
            print(f"  ✓ Confirmed wrangler.toml database_id -> {db_id}", flush=True)

    if is_r2_configured_in_toml():
        run_step(
            [WRANGLER_BIN, "r2", "bucket", "create", bucket_name, *extra_flags],
            timeout=30.0,
            capture=True,
        )
    else:
        print("  ℹ R2 bucket binding optional/commented in wrangler.toml -> skipping R2 bucket creation", flush=True)
    return db_id


def build_mega_sql_batches(chunk_files: List[str], max_bytes: int = 1_600_000) -> List[str]:
    """Coalesce 65KB chunks into ~1.6MB batch files so D1 /import completes in ~35s instead of 18m."""
    batch_dir = os.path.join(EXPORT_DIR, "d1_mega_batches")
    os.makedirs(batch_dir, exist_ok=True)
    for old_f in glob.glob(os.path.join(batch_dir, "mega_*.sql")):
        os.remove(old_f)

    mega_files: List[str] = []
    buf: List[str] = []
    cur_bytes = 0

    def _flush() -> None:
        nonlocal buf, cur_bytes
        if not buf:
            return
        out_path = os.path.join(batch_dir, f"mega_{len(mega_files) + 1:03d}.sql")
        with open(out_path, "w", encoding="utf-8") as wf:
            wf.write("\n".join(buf) + "\n")
        mega_files.append(out_path)
        buf = []
        cur_bytes = 0

    for cf in chunk_files:
        txt = open(cf, encoding="utf-8").read().strip()
        if not txt:
            continue
        b_len = len(txt.encode("utf-8"))
        if buf and (cur_bytes + b_len) > max_bytes:
            _flush()
        buf.append(txt)
        cur_bytes += b_len + 1

    _flush()
    return mega_files


def _execute_one_d1_batch(
    idx: int, total: int, fpath: str, extra_flags: List[str]
) -> Tuple[int, bool, str]:
    cmd = [
        WRANGLER_BIN,
        "d1",
        "execute",
        "ship-fast-radar-db",
        "--remote",
        "--yes",
        f"--file={fpath}",
        *extra_flags,
    ]
    for attempt in range(3):
        res = run_step(cmd, timeout=90.0, capture=True)
        if res.returncode == 0:
            return idx, True, os.path.basename(fpath)
        time.sleep(1.5 * (attempt + 1))
    err_snip = ((res.stderr or "") + " " + (res.stdout or "")).strip()[:220]
    return idx, False, f"{os.path.basename(fpath)}: {err_snip}"


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--extra-high-score-apps", type=int, default=110)
    parser.add_argument(
        "--skip-backfill",
        action="store_true",
        help="Skip L5 scraping when SQLite & D1 chunks are already up to date",
    )
    parser.add_argument(
        "--d1-concurrency",
        type=int,
        default=3,
        help="Concurrent mega-batch D1 imports (default: 3)",
    )
    args = parser.parse_args()

    if not args.skip_backfill:
        print("=== [Step 1/5] Python MZStore L5 Backfill: ALL 10 Official ASA (SP 53-63) Tracks ===", flush=True)
        run_step(
            [
                sys.executable,
                "scripts/backfill_l5_top5.py",
                "--asa-only",
                "--top-n",
                "6",
                "--workers",
                "8",
                "--force",
                "--no-sync-d1",
            ]
        )

        if args.extra_high_score_apps > 0:
            print(
                f"=== [Step 2/5] Python MZStore L5 Backfill: High-Score S/A Green-Light Tracks ({args.extra_high_score_apps} apps) ===",
                flush=True,
            )
            run_step(
                [
                    sys.executable,
                    "scripts/backfill_l5_top5.py",
                    "--min-score",
                    "75",
                    "--top-n",
                    "5",
                    "--limit-apps",
                    str(args.extra_high_score_apps),
                    "--workers",
                    "8",
                ]
            )

    extra_flags = detect_auth_flags()
    print(
        f"=== [Step 3/5] Provisioning Cloudflare D1 ({' '.join(extra_flags) or 'User Account'}) ===",
        flush=True,
    )
    new_db_id = provision_d1_and_optional_r2(extra_flags)
    if not new_db_id:
        print("  [Error] Could not provision or resolve D1 database_id.", flush=True)
        return 1

    print("=== [Step 4/5] Building Bundle, Exporting Lossless D1 + Fast Mega-Batch Import ===", flush=True)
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

    chunk_files = sorted(glob.glob(os.path.join(EXPORT_DIR, "d1_chunks", "chunk_*.sql")))
    if not chunk_files or not args.skip_backfill:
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
        chunk_files = sorted(glob.glob(os.path.join(EXPORT_DIR, "d1_chunks", "chunk_*.sql")))

    mega_files = build_mega_sql_batches(chunk_files, max_bytes=1_600_000)
    print(
        f"  Coalesced {len(chunk_files)} chunks -> {len(mega_files)} ~1.6MB mega-batches (concurrency={args.d1_concurrency})...",
        flush=True,
    )

    t_imp = time.time()
    ok_cnt = 0
    fail_cnt = 0
    with concurrent.futures.ThreadPoolExecutor(
        max_workers=max(1, int(args.d1_concurrency))
    ) as pool:
        futs = [
            pool.submit(_execute_one_d1_batch, idx, len(mega_files), mf, extra_flags)
            for idx, mf in enumerate(mega_files, start=1)
        ]
        for fut in concurrent.futures.as_completed(futs):
            idx, ok, msg = fut.result()
            if ok:
                ok_cnt += 1
                if ok_cnt == 1 or ok_cnt % 5 == 0 or ok_cnt == len(mega_files):
                    print(
                        f"  [D1 Mega {ok_cnt}/{len(mega_files)}] ✓ {msg} ({time.time() - t_imp:.1f}s)",
                        flush=True,
                    )
            else:
                fail_cnt += 1
                print(f"  [D1 Mega FAIL #{idx}] {msg}", flush=True)

    print("=== [Step 5/5] Deploying Live Worker & Verifying /api/health + Recalculated MRR ===", flush=True)
    dep = run_step([WRANGLER_BIN, "deploy", *extra_flags], timeout=90.0, capture=True)
    dep_text = (dep.stdout or "") + "\n" + (dep.stderr or "")
    for line in dep_text.splitlines():
        if any(
            k in line
            for k in ("https://", "Version ID", "claim-preview", "Claim", "Deployed", "error", "Error")
        ):
            print(" ", line, flush=True)

    worker_urls = [u for u in re.findall(r"https://[a-zA-Z0-9._-]+\.workers\.dev", dep_text)]
    if worker_urls:
        live_url = worker_urls[0]
        time.sleep(2.0)
        for endpoint in ("/api/health", "/api/opportunities?sort=asa_desc"):
            try:
                req = urllib.request.Request(
                    f"{live_url}{endpoint}",
                    headers={"User-Agent": "shipfast-100x-verifier/1.0"},
                )
                with urllib.request.urlopen(req, timeout=20.0) as resp:
                    payload = json.loads(resp.read().decode("utf-8"))
                if endpoint == "/api/health":
                    print(f"=== Live Health Probe ({live_url}/api/health) ===", flush=True)
                    print(json.dumps(payload, ensure_ascii=False, indent=2), flush=True)
                else:
                    print("=== Live Online Official ASA Tracks (Recalculated MRR) ===", flush=True)
                    for it in (payload.get("items") or [])[:10]:
                        me = it.get("market_estimate") or {}
                        print(
                            f"  {it['keyword']:24s} | SP {it.get('asa_popularity')} | "
                            f"TotalRev ${me.get('total_monthly_revenue_low', 0):,}-${me.get('total_monthly_revenue_high', 0):,} "
                            f"(mid=${me.get('total_monthly_revenue_mid', 0):,}, sub_mrr=${me.get('subscription_mrr_mid', 0):,}, monetized={me.get('monetized_apps', 0)}/5)",
                            flush=True,
                        )
            except Exception as exc:  # noqa: BLE001
                print(f"  [Probe {endpoint}] {exc}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
