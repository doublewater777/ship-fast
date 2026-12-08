"""
ShipFast Opportunity Radar — Zero-Dependency Python 3 SDK (`shipfast_client.py`)

Exposes all 24 AI Venture Intelligence tools across 3 capability tiers:
  - Tier A (Decision Conclusions): stats, search_tracks, find_golden_wedges, inspect_track,
    track_precision, track_arena, compare_tracks, pain_clusters, acquisitions, developer_empires
  - Tier B (Raw Warehouse & Live Apple Probes): asa_keywords, live_apple_serp, live_app_probe,
    search_apps, app_trajectory, compare_apps, cross_verify_track, anomalies, movers
  - Tier C (Execution Deliverables & Playbooks): execution_blueprint, venture_memo,
    portfolio_simulator, audit_methodology, decision_playbook

Zero API key, zero Bearer token, and zero third-party pip dependencies required.
"""

from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Optional, Sequence, Union

DEFAULT_BASE_URL = ".".join(
    ["https://ship-fast-radar", "panyang20020203", "workers", "dev"]
)


class ShipFastClient:
    def __init__(
        self,
        base_url: str = DEFAULT_BASE_URL,
        timeout_sec: float = 20.0,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.timeout_sec = float(timeout_sec)

    def _request(
        self,
        path: str,
        method: str = "GET",
        query: Optional[Dict[str, Any]] = None,
        body: Optional[Dict[str, Any]] = None,
        unwrap: bool = True,
        as_text: bool = False,
    ) -> Any:
        params: Dict[str, str] = {}
        if unwrap and not as_text:
            params["raw"] = "1"
        if query:
            for k, v in query.items():
                if v is not None and v != "":
                    if isinstance(v, (list, tuple)):
                        params[k] = ",".join(str(x) for x in v)
                    elif isinstance(v, bool):
                        params[k] = "true" if v else "false"
                    else:
                        params[k] = str(v)
        qs = f"?{urllib.parse.urlencode(params)}" if params else ""
        url = f"{self.base_url}{path}{qs}"

        data_bytes = None
        headers = {
            "Accept": "text/plain" if as_text else "application/json",
            "User-Agent": "ShipFastPythonSDK/2.2",
        }
        if body is not None:
            data_bytes = json.dumps(body, ensure_ascii=False).encode("utf-8")
            headers["Content-Type"] = "application/json; charset=utf-8"

        req = urllib.request.Request(url, data=data_bytes, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=self.timeout_sec) as resp:
                raw = resp.read().decode("utf-8")
                return raw if as_text else json.loads(raw)
        except urllib.error.HTTPError as exc:
            err_body = exc.read().decode("utf-8", errors="ignore")
            raise RuntimeError(f"ShipFast HTTP {exc.code}: {err_body}") from exc

    # ==================== Discovery & Meta ====================
    def list_tools(self, category: str = "") -> Dict[str, Any]:
        return self._request("/api/v1/tools", query={"category": category}, unwrap=False)

    def get_openapi_spec(self) -> Dict[str, Any]:
        return self._request("/api/openapi.json", unwrap=False)

    def get_agent_tools(self, fmt: str = "openai", category: str = "") -> Dict[str, Any]:
        return self._request("/api/v1/agent-kit", query={"format": fmt, "category": category}, unwrap=False)

    def get_llms_txt(self) -> str:
        return self._request("/llms.txt", unwrap=False, as_text=True)

    def get_skill_markdown(self) -> str:
        return self._request("/api/v1/skill.md", unwrap=False, as_text=True)

    def batch(self, calls: List[Dict[str, Any]]) -> Dict[str, Any]:
        return self._request("/api/v1/batch", method="POST", body={"calls": calls}, unwrap=False)

    def call_tool(self, tool_name: str, args: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        safe_tool = urllib.parse.quote(tool_name.strip(), safe="")
        return self._request(f"/api/v1/{safe_tool}", method="POST", body=args or {}, unwrap=True)

    # ==================== Tier A: Decision & Conclusions ====================
    def stats(self, country: str = "US") -> Dict[str, Any]:
        return self._request("/api/v1/stats", query={"country": country})

    def search_tracks(self, **kwargs: Any) -> Dict[str, Any]:
        return self._request("/api/v1/search_tracks", query=kwargs)

    def find_golden_wedges(self, **kwargs: Any) -> Dict[str, Any]:
        return self._request("/api/v1/find_golden_wedges", query=kwargs)

    def inspect_track(self, keyword: str, country: str = "US") -> Dict[str, Any]:
        return self._request("/api/v1/inspect_track", query={"keyword": keyword, "country": country})

    def track_precision(self, keyword: str, **overrides: Any) -> Dict[str, Any]:
        return self._request("/api/v1/track_precision", method="POST", body={"keyword": keyword, **overrides})

    def track_arena(self, keyword: str, days: int = 30, country: str = "US") -> Dict[str, Any]:
        return self._request("/api/v1/track_arena", query={"keyword": keyword, "days": days, "country": country})

    def compare_tracks(self, keywords: Union[str, Sequence[str]], **opts: Any) -> Dict[str, Any]:
        kw_str = ",".join(keywords) if isinstance(keywords, (list, tuple)) else str(keywords)
        return self._request("/api/v1/compare_tracks", method="POST", body={"keywords": kw_str, **opts})

    def pain_clusters(self, **kwargs: Any) -> Dict[str, Any]:
        return self._request("/api/v1/pain_clusters", query=kwargs)

    def acquisitions(self, **kwargs: Any) -> Dict[str, Any]:
        return self._request("/api/v1/acquisitions", query=kwargs)

    def developer_empires(self, **kwargs: Any) -> Dict[str, Any]:
        return self._request("/api/v1/developer_empires", query=kwargs)

    # ==================== Tier B: Raw Warehouse & Live Probes ====================
    def asa_keywords(self, **kwargs: Any) -> Dict[str, Any]:
        return self._request("/api/v1/asa_keywords", query=kwargs)

    def live_apple_serp(self, keyword: str, **kwargs: Any) -> Dict[str, Any]:
        return self._request("/api/v1/live_apple_serp", query={"keyword": keyword, **kwargs})

    def live_app_probe(self, app: Union[str, int], **kwargs: Any) -> Dict[str, Any]:
        return self._request("/api/v1/live_app_probe", query={"app": str(app), **kwargs})

    def search_apps(self, **kwargs: Any) -> Dict[str, Any]:
        return self._request("/api/v1/search_apps", query=kwargs)

    def app_trajectory(self, app_id: Union[str, int], days: int = 30, country: str = "US") -> Dict[str, Any]:
        return self._request("/api/v1/app_trajectory", query={"app_id": str(app_id), "days": days, "country": country})

    def compare_apps(self, app_ids: Union[str, Sequence[Union[str, int]]], country: str = "US") -> Dict[str, Any]:
        id_str = ",".join(str(x) for x in app_ids) if isinstance(app_ids, (list, tuple)) else str(app_ids)
        return self._request("/api/v1/compare_apps", query={"app_ids": id_str, "country": country})

    def cross_verify_track(self, keyword: str, country: str = "US") -> Dict[str, Any]:
        return self._request("/api/v1/cross_verify_track", query={"keyword": keyword, "country": country})

    def anomalies(self, **kwargs: Any) -> Dict[str, Any]:
        return self._request("/api/v1/anomalies", query=kwargs)

    def movers(self, **kwargs: Any) -> Dict[str, Any]:
        return self._request("/api/v1/movers", query=kwargs)

    # ==================== Tier C: Execution Deliverables & Playbooks ====================
    def execution_blueprint(self, keyword: str, **kwargs: Any) -> Dict[str, Any]:
        return self._request("/api/v1/execution_blueprint", query={"keyword": keyword, **kwargs})

    def venture_memo(self, keyword: str, **kwargs: Any) -> Dict[str, Any]:
        return self._request("/api/v1/venture_memo", query={"keyword": keyword, **kwargs})

    def portfolio_simulator(self, **kwargs: Any) -> Dict[str, Any]:
        return self._request("/api/v1/portfolio_simulator", method="POST", body=kwargs)

    def audit_methodology(self, country: str = "US") -> Dict[str, Any]:
        return self._request("/api/v1/audit_methodology", query={"country": country})

    def decision_playbook(self, topic: str = "all") -> Dict[str, Any]:
        return self._request("/api/v1/decision_playbook", query={"topic": topic})


if __name__ == "__main__":
    client = ShipFastClient()
    cat = client.list_tools()
    print(json.dumps({"total_tools": cat.get("total_tools"), "categories": cat.get("categories_summary")}, ensure_ascii=False, indent=2))
