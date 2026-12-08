"""
ShipFast Opportunity Radar — Zero-Dependency Python 3 SDK (`shipfast_client.py`)

Copy this single file into any Python script, FastAPI service, LangChain / Agno / CrewAI
agent, or Jupyter notebook to query all 11 ShipFast iOS Venture Intelligence tools
over plain HTTPS with ZERO token and ZERO third-party pip packages.
"""

from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Optional

DEFAULT_BASE_URL = ".".join(
    ["https://ship-fast-radar", "panyang20020203", "workers", "dev"]
)


class ShipFastClient:
    def __init__(
        self,
        base_url: str = DEFAULT_BASE_URL,
        timeout_sec: float = 15.0,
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
    ) -> Dict[str, Any]:
        params: Dict[str, str] = {}
        if unwrap:
            params["raw"] = "1"
        if query:
            for k, v in query.items():
                if v is not None and v != "":
                    params[k] = "true" if v is True else ("false" if v is False else str(v))
        qs = f"?{urllib.parse.urlencode(params)}" if params else ""
        url = f"{self.base_url}{path}{qs}"

        data_bytes = None
        headers = {
            "Accept": "application/json",
            "User-Agent": "ShipFastPythonSDK/2.1",
        }
        if body is not None:
            data_bytes = json.dumps(body, ensure_ascii=False).encode("utf-8")
            headers["Content-Type"] = "application/json; charset=utf-8"

        req = urllib.request.Request(url, data=data_bytes, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=self.timeout_sec) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            err_body = exc.read().decode("utf-8", errors="ignore")
            raise RuntimeError(f"ShipFast HTTP {exc.code}: {err_body}") from exc

    def list_tools(self) -> Dict[str, Any]:
        return self._request("/api/v1/tools", unwrap=False)

    def get_openapi_spec(self) -> Dict[str, Any]:
        return self._request("/api/openapi.json", unwrap=False)

    def get_agent_tools(self, fmt: str = "openai") -> Dict[str, Any]:
        return self._request("/api/v1/agent-kit", query={"format": fmt}, unwrap=False)

    def batch(self, calls: List[Dict[str, Any]]) -> Dict[str, Any]:
        return self._request("/api/v1/batch", method="POST", body={"calls": calls}, unwrap=False)

    def call_tool(self, tool_name: str, args: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        safe_tool = urllib.parse.quote(tool_name.strip(), safe="")
        return self._request(f"/api/v1/{safe_tool}", method="POST", body=args or {}, unwrap=True)

    def stats(self, country: str = "US") -> Dict[str, Any]:
        return self._request("/api/v1/stats", query={"country": country})

    def search_tracks(self, **kwargs: Any) -> Dict[str, Any]:
        return self._request("/api/v1/search_tracks", query=kwargs)

    def inspect_track(self, keyword: str, country: str = "US") -> Dict[str, Any]:
        return self._request("/api/v1/inspect_track", query={"keyword": keyword, "country": country})

    def track_precision(self, keyword: str, **overrides: Any) -> Dict[str, Any]:
        return self._request(
            "/api/v1/track_precision",
            method="POST",
            body={"keyword": keyword, **overrides},
        )

    def cross_verify_track(self, keyword: str, country: str = "US") -> Dict[str, Any]:
        return self._request(
            "/api/v1/cross_verify_track",
            query={"keyword": keyword, "country": country},
        )

    def search_apps(self, **kwargs: Any) -> Dict[str, Any]:
        return self._request("/api/v1/search_apps", query=kwargs)

    def app_trajectory(self, app_id: str, days: int = 30, country: str = "US") -> Dict[str, Any]:
        return self._request(
            "/api/v1/app_trajectory",
            query={"app_id": str(app_id), "days": days, "country": country},
        )

    def anomalies(self, **kwargs: Any) -> Dict[str, Any]:
        return self._request("/api/v1/anomalies", query=kwargs)

    def movers(self, **kwargs: Any) -> Dict[str, Any]:
        return self._request("/api/v1/movers", query=kwargs)

    def acquisitions(self, **kwargs: Any) -> Dict[str, Any]:
        return self._request("/api/v1/acquisitions", query=kwargs)

    def audit_methodology(self, country: str = "US") -> Dict[str, Any]:
        return self._request("/api/v1/audit_methodology", query={"country": country})


if __name__ == "__main__":
    client = ShipFastClient()
    top = client.search_tracks(grade="SA", sort="asa_desc", limit=3)
    print(json.dumps({"total_matched": top.get("total_matched"), "sample": [x["keyword"] for x in top.get("items", [])]}, ensure_ascii=False, indent=2))
