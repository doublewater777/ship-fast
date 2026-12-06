#!/usr/bin/env python3
"""
Launch the local Opportunity Radar Web UI reading directly from `data/radar.sqlite`.

Usage:
    python3 scripts/serve_radar.py
    python3 scripts/serve_radar.py --port 8765 --no-open
"""

from __future__ import annotations

import argparse
import os
import sys
import webbrowser

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from radar.web import bootstrap_sqlite_if_needed, create_server  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Start local Opportunity Radar Web UI backed by data/radar.sqlite"
    )
    parser.add_argument("--host", default="127.0.0.1", help="Bind host (default 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8765, help="Bind port (default 8765)")
    parser.add_argument(
        "--db",
        default=os.path.join(REPO_ROOT, "data", "radar.sqlite"),
        help="Path to SQLite database",
    )
    parser.add_argument("--country", default="US", help="Default storefront country")
    parser.add_argument(
        "--no-open",
        action="store_true",
        help="Do not automatically open the default browser",
    )
    args = parser.parse_args()

    seeds_path = os.path.join(REPO_ROOT, "data", "seed_keywords_100.json")
    sample_path = os.path.join(REPO_ROOT, "data", "sample_verification.json")
    ui_html_path = os.path.join(REPO_ROOT, "radar", "ui.html")

    boot_info = bootstrap_sqlite_if_needed(
        db_path=args.db,
        seeds_path=seeds_path,
        sample_json_path=sample_path,
        country=args.country,
    )
    if boot_info["enqueued_seeds"] or boot_info["imported_sample"]:
        print(
            f"[Bootstrap] Initialized {args.db} "
            f"(enqueued_seeds={boot_info['enqueued_seeds']}, "
            f"imported_verified_sample={boot_info['imported_sample']})"
        )

    server = create_server(
        host=args.host,
        port=args.port,
        db_path=args.db,
        ui_html_path=ui_html_path,
        country=args.country,
    )
    url = f"http://{args.host}:{args.port}"
    print(f"ShipFast Opportunity Radar Web UI running at: {url}")
    print(f"SQLite source: {args.db} (Press Ctrl+C to stop)")

    if not args.no_open:
        try:
            webbrowser.open(url)
        except Exception:  # noqa: BLE001
            pass

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down server...")
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
