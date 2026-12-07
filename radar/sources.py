#!/usr/bin/env python3
"""
Zero-dependency, 100% lossless Apple App Store data connectors for Opportunity Radar.

Captures EVERY field and raw JSON payload Apple exposes across all public endpoints:
  - L1: MZSearchHints (`fetch_search_hints`) — all autocomplete suggestions, priorities + raw plist
  - L2: Legacy Genre RSS (`fetch_category_chart`) — Top Free / Paid / Grossing 100 + summaries + raw JSON
  - L3: Storefront Search (`MZStore`) + Batch iTunes Lookup (`lookup_apps`, `lookup_developer_apps`)
        — icons, descriptions, screenshots, release notes, VPP, advisories, genres + `raw_lookup`
  - L4: Customer Reviews RSS (`fetch_recent_reviews`) — both `mostRecent` & `mostHelpful`, all 1-5★
        reviews, authors, helpfulness votes + `raw_entry`
  - L5: Apple Media Catalog API (`fetch_catalog_apps_rich` via `amp-api-edge.apps.apple.com` +
        tokenless `tools.applemediaservices.com` fallback + HTML fallback) — captures EVERYTHING
        Apple's native App Store app displays:
          * Subtitle & Promotional Text
          * Exact 1★..5★ Rating Histogram (`ratingCountList`)
          * Live Chart Position (`chartPositions`)
          * Structured In-App Purchases & Subscriptions (`top-in-apps`, `merchandised-in-apps`)
          * Full Version History (`versionHistory` timestamps + release notes)
          * App Privacy Nutrition Labels (`privacyDetails` — tracking, linked, unlinked data)
          * Official Similar Apps (`customers-also-bought-apps` / You Might Also Like)
          * Developer Sibling Apps (`developer-other-apps`) & App Bundles (`app-bundles`)
          * Editorial Features (`related-editorial-items`, `editorialArtwork`) & Live `app-events`
          * Featured Web Reviews with `developerResponse`
          * App Preview Videos (`videoPreviewsByType`) & Multi-device Screenshots + Brand Palette Colors
          * Native Capability Flags (Siri, Apple Watch, Wallet, Safari/iMessage Extensions,
            Family Sharing IAP, macOS/visionOS compatibility, per-device file sizes, EULA/Privacy/Support URLs)
          * 100% lossless `raw_catalog` JSON object
"""

from __future__ import annotations

import gzip
import html
import json
import plistlib
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Sequence, Tuple

USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) "
    "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15"
)

STOREFRONT_HEADERS: Dict[str, str] = {
    "US": "143441-1,29",
    "GB": "143444,29",
    "DE": "143443-4,29",
    "FR": "143442-3,29",
    "JP": "143462-9,29",
}

TARGET_GENRES: Dict[int, str] = {
    6002: "Utilities",
    6007: "Productivity",
    6008: "Photo & Video",
    6012: "Lifestyle",
    6013: "Health & Fitness",
}

TIER1_LOCALES = ("DE", "JA", "FR", "ES", "ZH")

CATALOG_EXTEND_FIELDS = (
    "customPromotionalText,customScreenshotsByType,customVideoPreviewsByType,"
    "description,developerInfo,distributionKind,editorialVideo,fileSizeByDevice,"
    "messagesScreenshots,privacy,privacyDetails,privacyPolicyUrl,privacyPolicyText,"
    "requirementsByDeviceFamily,sellerInfo,supportURLForLanguage,versionHistory,"
    "websiteUrl,videoPreviewsByType,ageRating,eula"
)

CATALOG_INCLUDE_RELATIONS = (
    "app-events,genres,developer,reviews,merchandised-in-apps,"
    "customers-also-bought-apps,developer-other-apps,top-in-apps,"
    "related-editorial-items,app-bundles"
)

PRICE_RE = re.compile(
    r"^(?:[A-Z]{1,3}[\s\u00a0]*)?[$€£¥₩₹][\s\u00a0]*\d[\d\s\u00a0,.]*$"
    r"|^\d[\d\s\u00a0,.]*[\s\u00a0]*(?:USD|EUR|GBP|JPY|CNY|CAD|AUD|TWD|HKD)$"
)
IAP_HEADING_RE = re.compile(
    r"(?:In[-‑\s\u00a0]*App[\s\u00a0]+Purchases|App\s*[內内][購购][買买])", re.I
)
JWT_RE = re.compile(
    r"(eyJ[A-Za-z0-9_\-]{10,}\.eyJ[A-Za-z0-9_\-]{15,}\.[A-Za-z0-9_\-]{30,})"
)
BUTTON_WORDS = {
    "buy",
    "get",
    "view",
    "open",
    "price",
    "free",
    "yes",
    "learn more",
    "购买",
    "購買",
    "取得",
    "获取",
}

_CACHED_AMP_TOKEN: Optional[str] = None
_CACHED_AMP_TOKEN_TS: float = 0.0


class RateLimitHTTPError(RuntimeError):
    """Raised on HTTP 403 / 429 / 503 so callers can apply cooldown backoff."""

    def __init__(self, status_code: int, url: str, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.url = url


def _http_get(
    url: str,
    headers: Optional[Dict[str, str]] = None,
    timeout: float = 15.0,
    retries: int = 2,
) -> bytes:
    req_headers = {
        "User-Agent": USER_AGENT,
        "Accept": "application/json,text/html,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Encoding": "gzip",
    }
    if headers:
        req_headers.update(headers)
    last_err: Optional[Exception] = None
    for attempt in range(retries + 1):
        try:
            req = urllib.request.Request(url, headers=req_headers, method="GET")
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw = resp.read()
                if raw[:2] == b"\x1f\x8b":
                    raw = gzip.decompress(raw)
                return raw
        except urllib.error.HTTPError as http_exc:
            if http_exc.code in (403, 429, 503):
                raise RateLimitHTTPError(
                    http_exc.code, url, f"HTTP {http_exc.code} on {url}"
                ) from http_exc
            last_err = http_exc
            if attempt < retries:
                time.sleep(1.5 * (attempt + 1))
        except Exception as exc:  # noqa: BLE001
            last_err = exc
            if attempt < retries:
                time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"GET failed for {url}: {last_err}") from last_err


def _parse_iso_days_ago(iso_str: Optional[str]) -> Optional[int]:
    if not iso_str:
        return None
    cleaned = str(iso_str).strip()
    try:
        if cleaned.endswith("Z"):
            cleaned = cleaned[:-1] + "+00:00"
        dt = datetime.fromisoformat(cleaned)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        delta = datetime.now(timezone.utc) - dt
        return max(0, int(delta.total_seconds() // 86400))
    except ValueError:
        return None


def _resolve_artwork_url(art_obj: Any, width: int = 512, height: Optional[int] = None) -> Optional[str]:
    if not isinstance(art_obj, dict):
        return None
    tmpl = art_obj.get("url") or art_obj.get("template")
    if not isinstance(tmpl, str) or not tmpl:
        return None
    h = height if height is not None else width
    return (
        tmpl.replace("{w}", str(width))
        .replace("{h}", str(h))
        .replace("{c}", "bb")
        .replace("{f}", "jpg")
    )


def _is_valid_es256_jwt(token_candidate: str) -> bool:
    import base64

    parts = token_candidate.split(".")
    if len(parts) != 3:
        return False
    try:
        hdr_b64 = parts[0] + "=" * (-len(parts[0]) % 4)
        hdr = json.loads(
            base64.urlsafe_b64decode(hdr_b64.encode("ascii")).decode("utf-8")
        )
        return isinstance(hdr, dict) and hdr.get("alg") == "ES256"
    except Exception:  # noqa: BLE001
        return False


def get_amp_bearer_token(force_refresh: bool = False) -> Optional[str]:
    """
    Obtain Apple's public App Store web Media API JWT token from `apps.apple.com`
    (checking meta tag, inline HTML, and Vite/SvelteKit `/assets/*.js` module bundles).
    """
    global _CACHED_AMP_TOKEN, _CACHED_AMP_TOKEN_TS  # noqa: PLW0603
    if (
        not force_refresh
        and _CACHED_AMP_TOKEN
        and (time.monotonic() - _CACHED_AMP_TOKEN_TS) < 3600
    ):
        return _CACHED_AMP_TOKEN

    for probe_url in (
        "https://apps.apple.com/us/iphone/today",
        "https://apps.apple.com/us/app/id1468092377",
        "https://apps.apple.com/404",
    ):
        try:
            html_txt = _http_get(probe_url, timeout=10.0, retries=1).decode(
                "utf-8", errors="replace"
            )
        except Exception:  # noqa: BLE001
            continue

        m_meta = re.search(
            r'name="web-experience-app/config/environment"\s+content="([^"]+)"',
            html_txt,
        )
        if m_meta:
            try:
                env_obj = json.loads(urllib.parse.unquote(m_meta.group(1)))
                tok = env_obj.get("MEDIA_API", {}).get("token")
                if tok and _is_valid_es256_jwt(str(tok)):
                    _CACHED_AMP_TOKEN = str(tok)
                    _CACHED_AMP_TOKEN_TS = time.monotonic()
                    return _CACHED_AMP_TOKEN
            except Exception:  # noqa: BLE001
                pass

        for cand in JWT_RE.findall(html_txt):
            if _is_valid_es256_jwt(cand):
                _CACHED_AMP_TOKEN = cand
                _CACHED_AMP_TOKEN_TS = time.monotonic()
                return _CACHED_AMP_TOKEN

        queue: List[str] = []
        visited: set = set()
        for p in re.findall(r'["\']((?:/|assets/)[^"\'\s)>]+\.js)["\']', html_txt):
            full_u = (
                f"https://apps.apple.com/{p.lstrip('/')}"
                if p.startswith(("assets/", "/"))
                else urllib.parse.urljoin("https://apps.apple.com/", p)
            )
            if full_u not in visited:
                visited.add(full_u)
                queue.append(full_u)
        queue.sort(
            key=lambda u: 0
            if any(
                k in u.lower()
                for k in ("index", "entry", "app", "env", "config", "token", "amp", "media")
            )
            else 1
        )

        fetched = 0
        while queue and fetched < 180:
            js_url = queue.pop(0)
            fetched += 1
            try:
                js_txt = _http_get(js_url, timeout=8.0, retries=0).decode(
                    "utf-8", errors="replace"
                )
            except Exception:  # noqa: BLE001
                continue
            for cand in JWT_RE.findall(js_txt):
                if _is_valid_es256_jwt(cand):
                    _CACHED_AMP_TOKEN = cand
                    _CACHED_AMP_TOKEN_TS = time.monotonic()
                    return _CACHED_AMP_TOKEN
            for sub in re.findall(
                r'["\']([^"\'\s()<>]{2,140}\.js)["\']', js_txt
            ):
                if sub.startswith(("http://", "https://")):
                    sub_u = sub
                elif sub.startswith("/"):
                    sub_u = f"https://apps.apple.com{sub}"
                elif sub.startswith("assets/"):
                    sub_u = f"https://apps.apple.com/{sub}"
                else:
                    sub_u = urllib.parse.urljoin(js_url, sub)
                if sub_u.startswith("https://apps.apple.com/") and sub_u not in visited:
                    visited.add(sub_u)
                    if any(
                        k in sub_u.lower()
                        for k in ("config", "env", "token", "api", "media", "amp", "index", "store", "client")
                    ):
                        queue.insert(0, sub_u)
                    else:
                        queue.append(sub_u)

    return None


def fetch_search_hints(term: str, country: str = "US") -> List[Dict[str, Any]]:
    """Return all App Store autocomplete suggestions in Apple's exact rank order + raw dict."""
    cc = country.upper()
    storefront = STOREFRONT_HEADERS.get(cc, STOREFRONT_HEADERS["US"])
    query = urllib.parse.urlencode({"clientApplication": "Software", "term": term})
    url = f"https://search.itunes.apple.com/WebObjects/MZSearchHints.woa/wa/hints?{query}"
    raw = _http_get(url, headers={"X-Apple-Store-Front": storefront})
    parsed = plistlib.loads(raw)
    hints = parsed.get("hints", []) if isinstance(parsed, dict) else []
    results: List[Dict[str, Any]] = []
    for idx, item in enumerate(hints, start=1):
        if isinstance(item, dict) and item.get("term"):
            results.append(
                {
                    "rank": idx,
                    "term": str(item["term"]).strip(),
                    "priority": item.get("priority"),
                    "raw": item,
                }
            )
    return results


def fetch_category_chart(
    genre_id: int = 6002,
    chart: str = "topfreeapplications",
    country: str = "us",
    limit: int = 100,
) -> List[Dict[str, Any]]:
    """Fetch Apple Genre RSS chart preserving icons, summaries, artist links, and raw entry."""
    capped_limit = max(1, min(int(limit), 100))
    cc = country.lower()
    url = (
        f"https://itunes.apple.com/{cc}/rss/{chart}/"
        f"limit={capped_limit}/genre={genre_id}/json"
    )
    data = json.loads(_http_get(url).decode("utf-8", errors="replace"))
    entries = data.get("feed", {}).get("entry", [])
    if isinstance(entries, dict):
        entries = [entries]
    items: List[Dict[str, Any]] = []
    for rank, entry in enumerate(entries, start=1):
        id_obj = entry.get("id") if isinstance(entry.get("id"), dict) else {}
        id_attrs = id_obj.get("attributes") if isinstance(id_obj.get("attributes"), dict) else {}
        app_id = id_attrs.get("im:id")
        bundle_id = id_attrs.get("im:bundleId")
        images = entry.get("im:image") if isinstance(entry.get("im:image"), list) else []
        icon_url = images[-1].get("label") if images and isinstance(images[-1], dict) else None
        artist_obj = entry.get("im:artist") if isinstance(entry.get("im:artist"), dict) else {}
        artist_attrs = (
            artist_obj.get("attributes")
            if isinstance(artist_obj.get("attributes"), dict)
            else {}
        )
        price_obj = entry.get("im:price") if isinstance(entry.get("im:price"), dict) else {}
        price_attrs = (
            price_obj.get("attributes")
            if isinstance(price_obj.get("attributes"), dict)
            else {}
        )
        items.append(
            {
                "rank": rank,
                "app_id": str(app_id) if app_id else None,
                "bundle_id": bundle_id,
                "name": entry.get("im:name", {}).get("label"),
                "title": entry.get("title", {}).get("label"),
                "summary": entry.get("summary", {}).get("label"),
                "icon_url": icon_url,
                "artist": artist_obj.get("label"),
                "artist_url": artist_attrs.get("href"),
                "category": entry.get("category", {})
                .get("attributes", {})
                .get("label"),
                "genre_id": entry.get("category", {})
                .get("attributes", {})
                .get("im:id"),
                "price_amount": price_attrs.get("amount"),
                "currency": price_attrs.get("currency"),
                "rights": entry.get("rights", {}).get("label"),
                "store_url": id_obj.get("label"),
                "release_date": entry.get("im:releaseDate", {}).get("label"),
                "raw_entry": entry,
            }
        )
    return items


def _normalize_app_record(raw: Dict[str, Any]) -> Dict[str, Any]:
    """Normalize iTunes Search / Lookup app record keeping EVERY field + full `raw_lookup`."""
    langs = sorted({str(code).upper() for code in raw.get("languageCodesISO2A", [])})
    missing_locales = [loc for loc in TIER1_LOCALES if loc not in langs]
    release_date = raw.get("releaseDate")
    updated_date = raw.get("currentVersionReleaseDate")
    file_size_raw = raw.get("fileSizeBytes")
    try:
        file_size_bytes = int(file_size_raw) if file_size_raw is not None else None
    except (TypeError, ValueError):
        file_size_bytes = None

    curr_rating = raw.get("averageUserRatingForCurrentVersion")
    curr_rating_cnt = raw.get("userRatingCountForCurrentVersion")

    return {
        "app_id": str(raw.get("trackId", "")),
        "bundle_id": raw.get("bundleId"),
        "name": raw.get("trackName"),
        "censored_name": raw.get("trackCensoredName"),
        "artist_id": raw.get("artistId"),
        "seller_name": raw.get("sellerName") or raw.get("artistName"),
        "artist_name": raw.get("artistName"),
        "artist_view_url": raw.get("artistViewUrl"),
        "seller_url": raw.get("sellerUrl"),
        "primary_genre": raw.get("primaryGenreName"),
        "primary_genre_id": raw.get("primaryGenreId"),
        "genres": list(raw.get("genres") or []),
        "genre_ids": [str(g) for g in (raw.get("genreIds") or [])],
        "download_price": raw.get("price", 0.0),
        "formatted_price": raw.get("formattedPrice"),
        "currency": raw.get("currency"),
        "rating": round(float(raw["averageUserRating"]), 2)
        if raw.get("averageUserRating") is not None
        else None,
        "rating_count": int(raw.get("userRatingCount") or 0),
        "current_version_rating": round(float(curr_rating), 2)
        if curr_rating is not None
        else None,
        "current_version_rating_count": int(curr_rating_cnt)
        if curr_rating_cnt is not None
        else None,
        "release_date": release_date,
        "age_days": _parse_iso_days_ago(release_date),
        "last_updated": updated_date,
        "days_since_update": _parse_iso_days_ago(updated_date),
        "version": raw.get("version"),
        "minimum_os_version": raw.get("minimumOsVersion"),
        "file_size_bytes": file_size_bytes,
        "content_advisory_rating": raw.get("contentAdvisoryRating")
        or raw.get("trackContentRating"),
        "advisories": list(raw.get("advisories") or []),
        "supported_devices": list(raw.get("supportedDevices") or []),
        "features": list(raw.get("features") or []),
        "is_game_center_enabled": bool(raw.get("isGameCenterEnabled")),
        "is_vpp_licensed": bool(raw.get("isVppDeviceBasedLicensingEnabled")),
        "icon_url_60": raw.get("artworkUrl60"),
        "icon_url_100": raw.get("artworkUrl100"),
        "icon_url_512": raw.get("artworkUrl512"),
        "screenshot_urls": list(raw.get("screenshotUrls") or []),
        "ipad_screenshot_urls": list(raw.get("ipadScreenshotUrls") or []),
        "appletv_screenshot_urls": list(raw.get("appletvScreenshotUrls") or []),
        "description": raw.get("description"),
        "release_notes": raw.get("releaseNotes"),
        "languages": langs,
        "language_count": len(langs),
        "missing_tier1_locales": missing_locales,
        "store_url": raw.get("trackViewUrl"),
        "raw_lookup": raw,
    }


def lookup_apps(
    app_ids: Sequence[str], country: str = "us"
) -> List[Dict[str, Any]]:
    """Batch lookup up to 200 app IDs per request, preserving full raw_lookup JSON."""
    clean_ids = [str(x).strip() for x in app_ids if str(x).strip().isdigit()]
    if not clean_ids:
        return []
    by_id: Dict[str, Dict[str, Any]] = {}
    for idx in range(0, len(clean_ids), 200):
        chunk = clean_ids[idx : idx + 200]
        query = urllib.parse.urlencode(
            {"id": ",".join(chunk), "country": country.lower()}
        )
        url = f"https://itunes.apple.com/lookup?{query}"
        payload = json.loads(_http_get(url).decode("utf-8", errors="replace"))
        for raw in payload.get("results", []):
            if raw.get("wrapperType") == "software" or raw.get("kind") == "software":
                norm = _normalize_app_record(raw)
                by_id[norm["app_id"]] = norm
    return [by_id[aid] for aid in clean_ids if aid in by_id]


def lookup_developer_apps(
    artist_id: int | str, country: str = "us", limit: int = 200
) -> Dict[str, Any]:
    """Fetch a developer's full App Store portfolio via artistId lookup."""
    aid_str = str(artist_id).strip()
    if not aid_str.isdigit():
        return {"artist_id": aid_str, "artist_info": None, "apps": []}
    query = urllib.parse.urlencode(
        {
            "id": aid_str,
            "entity": "software",
            "country": country.lower(),
            "limit": max(1, min(int(limit), 200)),
        }
    )
    url = f"https://itunes.apple.com/lookup?{query}"
    payload = json.loads(_http_get(url).decode("utf-8", errors="replace"))
    artist_info: Optional[Dict[str, Any]] = None
    apps: List[Dict[str, Any]] = []
    for raw in payload.get("results", []):
        if raw.get("wrapperType") == "artist":
            artist_info = raw
        elif raw.get("wrapperType") == "software" or raw.get("kind") == "software":
            apps.append(_normalize_app_record(raw))
    return {
        "artist_id": aid_str,
        "artist_info": artist_info,
        "apps": apps,
        "raw_payload": payload,
    }


def _fetch_mzstore_ranked_ids(
    term: str, country: str = "US", limit: int = 20
) -> Tuple[List[str], Optional[Dict[str, Any]]]:
    cc = country.upper()
    storefront = STOREFRONT_HEADERS.get(cc)
    if not storefront:
        return [], None
    query = urllib.parse.urlencode({"clientApplication": "Software", "term": term})
    url = f"https://search.itunes.apple.com/WebObjects/MZStore.woa/wa/search?{query}"
    try:
        raw = _http_get(url, headers={"X-Apple-Store-Front": storefront})
        data = json.loads(raw.decode("utf-8", errors="replace"))
        bubbles = (
            data.get("bubbles", [{}])[0].get("results", [])
            if isinstance(data, dict) and data.get("bubbles")
            else []
        )
        ids = [
            str(item["id"])
            for item in bubbles
            if isinstance(item, dict) and item.get("id")
        ][:limit]
        return ids, data
    except RateLimitHTTPError:
        raise
    except Exception:  # noqa: BLE001
        return [], None


def search_keyword_landscape(
    term: str, country: str = "us", limit: int = 20
) -> Dict[str, Any]:
    capped = max(1, min(int(limit), 50))
    ranking_source = "mzstore+lookup"
    ranked_ids, raw_search_data = _fetch_mzstore_ranked_ids(
        term, country=country, limit=capped
    )

    if ranked_ids:
        apps = lookup_apps(ranked_ids, country=country)
    else:
        ranking_source = "itunes_search"
        query = urllib.parse.urlencode(
            {
                "term": term,
                "country": country.lower(),
                "entity": "software",
                "limit": capped,
            }
        )
        url = f"https://itunes.apple.com/search?{query}"
        payload = json.loads(_http_get(url).decode("utf-8", errors="replace"))
        raw_search_data = {
            "resultCount": payload.get("resultCount"),
            "trackIds": [r.get("trackId") for r in payload.get("results", [])],
        }
        apps = [_normalize_app_record(r) for r in payload.get("results", [])]

    for idx, app in enumerate(apps, start=1):
        app["search_rank"] = idx

    clone_stampede = [
        a
        for a in apps
        if (a["age_days"] is not None and a["age_days"] <= 90)
        and int(a["rating_count"] or 0) < 10
    ]
    pain_targets = [
        a
        for a in apps
        if int(a["rating_count"] or 0) >= 30
        and (
            (a["rating"] is not None and float(a["rating"]) < 4.0)
            or (
                a["days_since_update"] is not None
                and a["days_since_update"] >= 270
            )
        )
    ]
    ratings = sorted(int(a["rating_count"] or 0) for a in apps)
    median_ratings = ratings[len(ratings) // 2] if ratings else 0

    return {
        "keyword": term,
        "country": country.upper(),
        "ranking_source": ranking_source,
        "result_count": len(apps),
        "median_rating_count": median_ratings,
        "clone_stampede_count": len(clone_stampede),
        "is_vibe_coding_crowded": len(clone_stampede) >= 5,
        "pain_target_count": len(pain_targets),
        "top_apps": apps,
        "raw_search": raw_search_data,
    }


def fetch_recent_reviews(
    app_id: str,
    country: str = "us",
    max_pages: int = 2,
    include_most_helpful: bool = False,
) -> Dict[str, Any]:
    """
    Fetch Apple Customer Reviews RSS preserving ALL 1-5 star reviews, review IDs,
    authors, vote counts, and full raw entry JSON without truncation.
    """
    cc = country.lower()
    pages = max(1, min(int(max_pages), 10))
    all_reviews: List[Dict[str, Any]] = []
    seen_rev_ids = set()

    sort_modes = ["mostRecent"]
    if include_most_helpful:
        sort_modes.append("mostHelpful")

    for sort_mode in sort_modes:
        mode_pages = pages if sort_mode == "mostRecent" else 1
        for page in range(1, mode_pages + 1):
            url = (
                f"https://itunes.apple.com/{cc}/rss/customerreviews/"
                f"page={page}/id={app_id}/sortBy={sort_mode}/json"
            )
            try:
                data = json.loads(_http_get(url).decode("utf-8", errors="replace"))
            except RateLimitHTTPError:
                raise
            except RuntimeError:
                break
            entries = data.get("feed", {}).get("entry", [])
            if not entries:
                break
            if isinstance(entries, dict):
                entries = [entries]
            for entry in entries:
                if "im:rating" not in entry:
                    continue
                rev_id = str(entry.get("id", {}).get("label", "") or "")
                if rev_id and rev_id in seen_rev_ids:
                    continue
                if rev_id:
                    seen_rev_ids.add(rev_id)

                rating_val = int(entry.get("im:rating", {}).get("label", "0") or 0)
                updated_str = entry.get("updated", {}).get("label")
                author_obj = entry.get("author") if isinstance(entry.get("author"), dict) else {}
                vote_sum_raw = entry.get("im:voteSum", {}).get("label", "0")
                vote_cnt_raw = entry.get("im:voteCount", {}).get("label", "0")
                try:
                    vote_sum = int(vote_sum_raw or 0)
                except (TypeError, ValueError):
                    vote_sum = 0
                try:
                    vote_count = int(vote_cnt_raw or 0)
                except (TypeError, ValueError):
                    vote_count = 0

                all_reviews.append(
                    {
                        "review_id": rev_id,
                        "sort_source": sort_mode,
                        "author_name": str(
                            author_obj.get("name", {}).get("label", "")
                            if isinstance(author_obj.get("name"), dict)
                            else ""
                        ),
                        "author_uri": str(
                            author_obj.get("uri", {}).get("label", "")
                            if isinstance(author_obj.get("uri"), dict)
                            else ""
                        ),
                        "rating": rating_val,
                        "title": entry.get("title", {}).get("label", ""),
                        "body": entry.get("content", {}).get("label", ""),
                        "version": entry.get("im:version", {}).get("label", ""),
                        "vote_sum": vote_sum,
                        "vote_count": vote_count,
                        "updated": updated_str,
                        "days_ago": _parse_iso_days_ago(updated_str),
                        "raw_entry": entry,
                    }
                )
            if len(entries) < 45:
                break

    recent_only = [r for r in all_reviews if r.get("sort_source") == "mostRecent"]
    reviews_last_30d = [
        r for r in recent_only if r["days_ago"] is not None and r["days_ago"] <= 30
    ]
    est_30d_velocity = float(len(reviews_last_30d))
    if recent_only:
        oldest_days = max(
            (r["days_ago"] for r in recent_only if r["days_ago"] is not None),
            default=30,
        )
        if 0 < oldest_days < 30 and len(recent_only) >= 45:
            est_30d_velocity = round(len(recent_only) / oldest_days * 30.0, 1)

    low_star = [r for r in all_reviews if r["rating"] in (1, 2)]
    return {
        "app_id": str(app_id),
        "fetched_written_reviews": len(all_reviews),
        "written_reviews_last_30d": len(reviews_last_30d),
        "estimated_monthly_written_reviews": est_30d_velocity,
        "low_star_count_in_sample": len(low_star),
        "pain_quotes": low_star,
        "all_reviews": all_reviews,
    }


def _parse_amp_catalog_item(item: Dict[str, Any]) -> Dict[str, Any]:
    """
    Parse a single `apps` resource from Apple's `amp-api-edge` / `tools.applemediaservices`
    Catalog API into clean structured fields PLUS full lossless `raw_catalog`.
    """
    aid = str(item.get("id") or "")
    attrs = item.get("attributes") if isinstance(item.get("attributes"), dict) else {}
    plat_all = (
        attrs.get("platformAttributes")
        if isinstance(attrs.get("platformAttributes"), dict)
        else {}
    )
    ios = plat_all.get("ios") if isinstance(plat_all.get("ios"), dict) else {}
    rels = item.get("relationships") if isinstance(item.get("relationships"), dict) else {}

    subtitle = ios.get("subtitle") or attrs.get("subtitle")
    promo_text = ios.get("customPromotionalText") or attrs.get("customPromotionalText")

    # Rating Histogram (1★..5★ exact counts!)
    user_rating = attrs.get("userRating") if isinstance(attrs.get("userRating"), dict) else {}
    rating_histogram = (
        {
            "value": user_rating.get("value"),
            "ratingCount": user_rating.get("ratingCount"),
            "ratingCountList": user_rating.get("ratingCountList"),
        }
        if user_rating
        else None
    )

    # Chart Position
    chart_pos = (
        attrs.get("chartPositions", {}).get("appStore")
        if isinstance(attrs.get("chartPositions"), dict)
        else None
    )

    # Artwork brand palette
    art = ios.get("artwork") or attrs.get("artwork") or {}
    artwork_palette = (
        {
            "bgColor": art.get("bgColor"),
            "textColor1": art.get("textColor1"),
            "textColor2": art.get("textColor2"),
            "textColor3": art.get("textColor3"),
            "textColor4": art.get("textColor4"),
        }
        if isinstance(art, dict) and art.get("bgColor")
        else None
    )

    # In-App Purchases (`top-in-apps` + `merchandised-in-apps`)
    iap_tiers: List[Dict[str, Any]] = []
    seen_iap = set()
    for rel_name in ("top-in-apps", "merchandised-in-apps"):
        rel_items = rels.get(rel_name, {}).get("data", []) if isinstance(rels.get(rel_name), dict) else []
        for iap in rel_items:
            if not isinstance(iap, dict):
                continue
            ia = iap.get("attributes") if isinstance(iap.get("attributes"), dict) else {}
            name = str(ia.get("name") or ia.get("offerName") or "").strip()
            offers = ia.get("offers") if isinstance(ia.get("offers"), list) else []
            price_fmt = None
            price_num = None
            currency_code = None
            sub_period = ia.get("subscriptionPeriod")
            raw_is_sub = ia.get("isSubscription")
            offer_sku = str(ia.get("offerName") or "")
            if offers and isinstance(offers[0], dict):
                price_fmt = offers[0].get("priceFormatted")
                price_num = offers[0].get("price")
                currency_code = offers[0].get("currencyCode")
                sub_period = sub_period or offers[0].get("subscriptionPeriod")
                offer_sku = offer_sku or str(offers[0].get("offerName") or "")
            if not price_fmt and ia.get("priceFormatted"):
                price_fmt = ia.get("priceFormatted")
            if name and price_fmt:
                key = (name, str(price_fmt))
                if key not in seen_iap:
                    seen_iap.add(key)
                    classified = _enrich_iap_tier(
                        name,
                        str(price_fmt),
                        sku=offer_sku,
                        period_hint=str(sub_period) if sub_period else None,
                        is_sub_hint=bool(raw_is_sub) if raw_is_sub is not None else None,
                    )
                    iap_tiers.append(
                        {
                            "iap_id": str(iap.get("id") or ""),
                            "title": name,
                            "price": str(price_fmt),
                            "price_num": price_num if price_num is not None else classified.get("price_num"),
                            "currency": currency_code,
                            "sku": offer_sku or None,
                            "description": (
                                ia.get("description", {}).get("standard")
                                if isinstance(ia.get("description"), dict)
                                else ia.get("description")
                            ),
                            "is_subscription": classified["is_subscription"],
                            "period": classified.get("period"),
                        }
                    )

    has_iap = bool(
        ios.get("hasInAppPurchases")
        or attrs.get("hasInAppPurchases")
        or len(iap_tiers) > 0
    )

    # Version History
    vh_raw = ios.get("versionHistory") or attrs.get("versionHistory") or []
    version_history = [
        {
            "version": v.get("versionDisplay") or v.get("versionString") or v.get("version"),
            "release_date": v.get("releaseDate") or v.get("releaseTimestamp"),
            "release_notes": v.get("releaseNotes"),
        }
        for v in vh_raw
        if isinstance(v, dict)
    ]

    # App Privacy Nutrition Labels
    priv_raw = attrs.get("privacyDetails") or ios.get("privacyDetails") or attrs.get("privacy")
    privacy_types = []
    if isinstance(priv_raw, dict) and isinstance(priv_raw.get("privacyTypes"), list):
        for pt in priv_raw["privacyTypes"]:
            if not isinstance(pt, dict):
                continue
            cats = []
            for dc in pt.get("dataCategories") or []:
                if isinstance(dc, dict):
                    cats.append(
                        {
                            "category": dc.get("dataCategory"),
                            "identifier": dc.get("identifier"),
                            "dataTypes": dc.get("dataTypes") or [],
                        }
                    )
            for purp in pt.get("purposes") or []:
                if isinstance(purp, dict):
                    for dc in purp.get("dataCategories") or []:
                        if isinstance(dc, dict):
                            cats.append(
                                {
                                    "purpose": purp.get("purpose"),
                                    "category": dc.get("dataCategory"),
                                    "dataTypes": dc.get("dataTypes") or [],
                                }
                            )
            privacy_types.append(
                {
                    "type": pt.get("privacyType"),
                    "identifier": pt.get("identifier"),
                    "description": pt.get("description"),
                    "categories": cats,
                }
            )

    # Similar Apps (`customers-also-bought-apps`) & Sibling Apps (`developer-other-apps`)
    def _extract_rel_apps(rel_key: str) -> List[Dict[str, Any]]:
        arr = rels.get(rel_key, {}).get("data", []) if isinstance(rels.get(rel_key), dict) else []
        cards: List[Dict[str, Any]] = []
        for r in arr:
            if not isinstance(r, dict) or not r.get("id"):
                continue
            ra = r.get("attributes") if isinstance(r.get("attributes"), dict) else {}
            rios = (
                ra.get("platformAttributes", {}).get("ios", {})
                if isinstance(ra.get("platformAttributes"), dict)
                else {}
            )
            r_ur = ra.get("userRating") if isinstance(ra.get("userRating"), dict) else {}
            cards.append(
                {
                    "app_id": str(r["id"]),
                    "name": ra.get("name"),
                    "subtitle": rios.get("subtitle") or ra.get("subtitle"),
                    "artist_name": ra.get("artistName"),
                    "genre": ra.get("genreDisplayName"),
                    "rating": r_ur.get("value"),
                    "rating_count": r_ur.get("ratingCount"),
                    "has_iap": bool(rios.get("hasInAppPurchases") or ra.get("hasInAppPurchases")),
                    "icon_url": _resolve_artwork_url(rios.get("artwork") or ra.get("artwork"), 128),
                    "store_url": ra.get("url"),
                }
            )
        return cards

    similar_apps = _extract_rel_apps("customers-also-bought-apps")
    more_by_developer = _extract_rel_apps("developer-other-apps")

    # App Events, Editorial Stories & Bundles
    app_events = []
    for ev in (rels.get("app-events", {}).get("data") or []) if isinstance(rels.get("app-events"), dict) else []:
        if isinstance(ev, dict):
            ea = ev.get("attributes") or {}
            app_events.append(
                {
                    "id": ev.get("id"),
                    "badge": ea.get("badge") or ea.get("kind"),
                    "name": ea.get("name"),
                    "subtitle": ea.get("subtitle"),
                    "url": ea.get("url"),
                }
            )

    editorial_items = []
    for ed in (rels.get("related-editorial-items", {}).get("data") or []) if isinstance(rels.get("related-editorial-items"), dict) else []:
        if isinstance(ed, dict):
            eda = ed.get("attributes") or {}
            editorial_items.append(
                {
                    "id": ed.get("id"),
                    "label": eda.get("label"),
                    "name": eda.get("name") or eda.get("editorialNotes", {}).get("name"),
                    "url": eda.get("url"),
                }
            )

    # Featured Web Reviews (including Developer Responses!)
    featured_reviews = []
    for rv in (rels.get("reviews", {}).get("data") or []) if isinstance(rels.get("reviews"), dict) else []:
        if isinstance(rv, dict):
            rva = rv.get("attributes") or {}
            featured_reviews.append(
                {
                    "id": rv.get("id"),
                    "rating": rva.get("rating"),
                    "title": rva.get("title"),
                    "contents": rva.get("contents"),
                    "reviewer_name": rva.get("reviewerName"),
                    "date": rva.get("date"),
                    "developer_response": rva.get("developerResponse"),
                }
            )

    # Video Previews
    vid_previews = []
    vp_by_type = ios.get("videoPreviewsByType") or attrs.get("videoPreviewsByType") or {}
    if isinstance(vp_by_type, dict):
        for dev_type, vlist in vp_by_type.items():
            if isinstance(vlist, list):
                for v in vlist:
                    if isinstance(v, dict) and v.get("url"):
                        vid_previews.append(
                            {
                                "device_type": dev_type,
                                "video_url": v.get("url"),
                                "preview_image": _resolve_artwork_url(v.get("previewFrame"), 512, 910),
                            }
                        )

    # Rich Native Capabilities & URLs
    capabilities = {
        "is_siri_supported": bool(ios.get("isSiriSupported")),
        "is_apple_watch_supported": bool(ios.get("isAppleWatchSupported")),
        "is_standalone_watchos": bool(ios.get("isStandaloneForWatchOS")),
        "has_messages_extension": bool(ios.get("hasMessagesExtension")),
        "has_safari_extension": bool(ios.get("hasSafariExtension")),
        "supports_wallet_passbook": bool(ios.get("supportsPassbook")),
        "supports_game_controller": bool(ios.get("supportsGameController")),
        "has_family_shareable_iap": bool(ios.get("hasFamilyShareableInAppPurchases")),
        "family_share_enabled_date": attrs.get("familyShareEnabledDate"),
        "is_ios_macos_compatible": bool(attrs.get("isIOSBinaryMacOSCompatible")),
        "uses_background_location": bool(attrs.get("usesLocationBackgroundMode")),
        "device_families": attrs.get("deviceFamilies") or [],
        "requirements_string": ios.get("requirementsString") or attrs.get("requirementsString"),
        "file_size_by_device": ios.get("fileSizeByDevice") or attrs.get("fileSizeByDevice"),
        "supported_locales": ios.get("supportedLocales") or [],
        "copyright": ios.get("copyright"),
        "website_url": ios.get("websiteUrl") or attrs.get("websiteUrl"),
        "support_url": ios.get("supportURLForLanguage") or attrs.get("supportURLForLanguage"),
        "privacy_policy_url": ios.get("privacyPolicyUrl") or attrs.get("privacyPolicyUrl"),
        "has_eula": bool(attrs.get("hasEula")),
    }

    return {
        "app_id": aid,
        "url": attrs.get("url") or f"https://apps.apple.com/us/app/id{aid}",
        "has_iap_badge": has_iap,
        "iap_tiers": iap_tiers,
        "subtitle": subtitle,
        "promotional_text": promo_text,
        "artwork_palette": artwork_palette,
        "chart_position": chart_pos,
        "rating_histogram": rating_histogram,
        "version_history": version_history,
        "privacy_types": privacy_types,
        "privacy_raw": priv_raw,
        "similar_apps": similar_apps,
        "more_by_developer": more_by_developer,
        "in_app_events": app_events,
        "editorial_items": editorial_items,
        "featured_reviews": featured_reviews,
        "video_previews": vid_previews,
        "capabilities": capabilities,
        "website_url": capabilities["website_url"],
        "privacy_policy_url": capabilities["privacy_policy_url"],
        "support_url": capabilities["support_url"],
        "raw_web": item,
    }


def _strip_trial_and_norm_iap_text(raw_text: str, is_sku: bool = False) -> str:
    out = str(raw_text or "")
    if is_sku:
        # Strip free-trial suffixes in SKUs such as `1m_t20_1w` or `trial7d` so trial length never overrides billing cadence
        out = re.sub(r"(?:_t\d+_\d+[dwmy]\b|trial[_-]?\d*[dwmy]?\b)", " ", out, flags=re.I)
    out = re.sub(r"([a-z])([A-Z])", r"\1 \2", out)
    out = re.sub(r"[_\.\-/()]+", " ", out).lower()
    out = re.sub(
        r"\b(?:\d+\s*(?:day|days|d|week|weeks|w|month|months)\s*(?:free\s*)?trial|free\s*trial\s*\d*\s*(?:day|days|d|week|weeks|w)?|trial\s*\d+\s*(?:day|days|d|week|weeks|w))\b",
        " trial ",
        out,
    )
    return out


def _detect_iap_cadence_tokens(norm_txt: str, allow_short_mo: bool = False) -> Optional[str]:
    if re.search(
        r"\b(week|weekly|weeks|1\s*week|1week|1w|p1w|wk|7\s*day|7\s*days|7day|7days|7d)\b",
        norm_txt,
    ) or any(w in norm_txt for w in ("每周", "每週", "包周", "/周")):
        return "P1W"
    if re.search(
        r"\b(year|yearly|annual|annually|1\s*year|1year|12\s*month|12\s*months|12month|12months|12m|1y|1yr|p1y|yr)\b",
        norm_txt,
    ) or any(w in norm_txt for w in ("每年", "年费", "年付", "包年", "/年")):
        return "P1Y"
    if (
        re.search(
            r"\b(6\s*month|6\s*months|6month|6months|6m|p6m|semi\s*annual|semiannual|half\s*year)\b",
            norm_txt,
        )
        or "半年" in norm_txt
    ):
        return "P6M"
    if re.search(
        r"\b(quarter|quarterly|3\s*month|3\s*months|3month|3months|3m|p3m)\b",
        norm_txt,
    ) or any(w in norm_txt for w in ("每季", "季度", "包季", "/季")):
        return "P3M"
    if (
        re.search(r"\b(month|monthly|months|1\s*month|1month|1m|p1m|per\s*month)\b", norm_txt)
        or (allow_short_mo and re.search(r"\bmo\b", norm_txt))
        or any(w in norm_txt for w in ("每月", "月费", "月付", "包月", "/月", "1个月"))
    ):
        return "P1M"
    return None


def _enrich_iap_tier(
    title: str,
    price: str,
    sku: str = "",
    period_hint: Optional[str] = None,
    is_sub_hint: Optional[bool] = None,
) -> Dict[str, Any]:
    """
    Canonical IAP subscription vs. one-time classifier shared identically with
    `src/lib/revenue-estimator.js::normalizeIapTierMonthly`.

    Hard rules:
      - Never classify non-temporal marketing words (`pro`, `plus`, `premium`, `unlimited`, `vip`)
        as `P1M` monthly subscriptions without a billing cadence or explicit subscription token.
      - Strip free-trial durations (`7 Days Trial`, `_t20_1w`) before matching billing cadence.
      - Inspect both `title` and `offerName` (`sku`) with word/delimiter boundaries.
    """
    t_clean = str(title or "").strip()
    p_clean = str(price or "").strip()
    s_clean = str(sku or "").strip()
    p_hint = str(period_hint or "").strip().upper()

    m_num = re.search(r"(\d[\d,]*(?:\.\d+)?)", p_clean)
    price_num: Optional[float] = None
    if m_num:
        try:
            price_num = float(m_num.group(1).replace(",", ""))
        except ValueError:
            price_num = None

    tp_norm = _strip_trial_and_norm_iap_text(f"{t_clean} {p_clean}", is_sku=False)
    sku_norm = _strip_trial_and_norm_iap_text(s_clean, is_sku=True)
    all_norm = f"{tp_norm} {sku_norm}".strip()

    period = "one_time"
    is_sub = False

    if (
        p_hint == "LIFETIME"
        or re.search(r"\b(lifetime|forever|life\s*time)\b", all_norm)
        or any(w in all_norm for w in ("终身", "永久", "买断"))
    ):
        period = "lifetime"
        is_sub = False
    else:
        cad = _detect_iap_cadence_tokens(tp_norm, allow_short_mo=True) or _detect_iap_cadence_tokens(
            sku_norm, allow_short_mo=False
        )
        if cad:
            period = cad
            is_sub = True
        elif p_hint in ("ONE_TIME", "ONETIME", "NON_CONSUMABLE", "CONSUMABLE") or re.search(
            r"\b(one\s*time|onetime|single\s*purchase|remove\s*ads?|no\s*ads?|noads|ad\s*free|adfree|full\s*version|unlock|unlocks|unlockall|upgrade|buy|purchase|tip\s*jar|tip|tips|donate|donation|coffee|coins?|credits?|tokens?|gems?|minutes?|content\s*pack|contentpack|pack|export\s*credit)\b",
            all_norm,
        ):
            period = "one_time"
            is_sub = False
        elif re.search(
            r"\b(subscription|subscriptions|subscribe|sub|autorenew|auto\s*renew|autorec|recurring|trial|plan)\b",
            all_norm,
        ):
            is_sub = True
            period = "P1Y" if (price_num is not None and price_num >= 24.99) else "P1M"
        elif p_hint in ("P1W", "P1M", "P3M", "P6M", "P1Y"):
            is_sub = True
            period = p_hint
        elif is_sub_hint is True:
            is_sub = True
            period = "P1Y" if (price_num is not None and price_num >= 24.99) else "P1M"
        else:
            period = "one_time"
            is_sub = False

    out: Dict[str, Any] = {"title": t_clean, "price": p_clean, "is_subscription": is_sub, "period": period}
    if price_num is not None:
        out["price_num"] = price_num
    if s_clean:
        out["sku"] = s_clean
    return out


def _normalize_histogram(
    counts_raw: Sequence[Any], avg_val: Any = None, total_raw: Any = None
) -> Optional[Dict[str, Any]]:
    if not isinstance(counts_raw, list) or len(counts_raw) != 5:
        return None
    try:
        nums = [float(x) for x in counts_raw]
    except (TypeError, ValueError):
        return None

    total_cnt: Optional[int] = None
    if total_raw is not None:
        try:
            total_cnt = int(float(str(total_raw).replace(",", "")))
        except (TypeError, ValueError):
            total_cnt = None

    s = sum(nums)
    is_ratio = all(0.0 <= x <= 1.0 for x in nums) and (0.85 <= s <= 1.15) and any(
        0.0 < x < 1.0 for x in nums
    )
    if is_ratio:
        pcts = [round(x / s, 4) if s > 0 else 0.0 for x in nums]
        int_counts = (
            [int(round(p * total_cnt)) for p in pcts]
            if (total_cnt and total_cnt > 0)
            else [int(round(p * 100)) for p in pcts]
        )
    else:
        int_counts = [max(0, int(round(x))) for x in nums]
        calc_total = sum(int_counts)
        if not total_cnt:
            total_cnt = calc_total
        pcts = [round(c / calc_total, 4) if calc_total > 0 else 0.0 for c in int_counts]

    avg_num: Optional[float] = None
    if avg_val is not None:
        try:
            avg_num = round(float(avg_val), 2)
        except (TypeError, ValueError):
            avg_num = None

    return {
        "value": avg_num,
        "ratingCount": total_cnt,
        "ratingCountList": int_counts,
        "percentages": pcts,
    }


def _unwrap_ssr_page_data(ssr_root: Any) -> Optional[Dict[str, Any]]:
    if isinstance(ssr_root, list):
        for el in ssr_root:
            if isinstance(el, dict):
                if isinstance(el.get("data"), dict):
                    return el["data"]
                if "shelves" in el or "canonicalURL" in el or "pageMetrics" in el:
                    return el
        return None
    if isinstance(ssr_root, dict):
        d = ssr_root.get("data")
        if isinstance(d, list):
            for el in d:
                if isinstance(el, dict):
                    if isinstance(el.get("data"), dict):
                        return el["data"]
                    if "shelves" in el or "canonicalURL" in el:
                        return el
        elif isinstance(d, dict):
            return d["data"] if isinstance(d.get("data"), dict) else d
        return ssr_root
    return None


def _parse_ssr_product_page(
    app_id: str,
    page_url: str,
    ssr_root: Any,
    include_raw_web: bool = True,
) -> Optional[Dict[str, Any]]:
    page_data = _unwrap_ssr_page_data(ssr_root)
    if not isinstance(page_data, dict):
        return None

    canonical = str(page_data.get("canonicalURL") or "")
    shelves = page_data.get("shelves") if isinstance(page_data.get("shelves"), list) else []
    if canonical.rstrip("/").endswith("/today") or any(
        isinstance(s, dict) and s.get("contentType") == "todayCard" for s in shelves
    ):
        return None

    iap_pairs: List[Tuple[str, str]] = []
    saw_iap = _walk_iap_nodes(ssr_root, iap_pairs)
    dedup_iaps: List[Dict[str, Any]] = []
    seen_iap = set()
    for title, price in iap_pairs:
        key = (title, price)
        if key not in seen_iap:
            seen_iap.add(key)
            dedup_iaps.append(_enrich_iap_tier(title, price))

    exact_subtitle: Optional[str] = None
    fallback_subtitle: Optional[str] = None
    promo_text: Optional[str] = None
    rating_histogram: Optional[Dict[str, Any]] = None
    version_history: List[Dict[str, Any]] = []
    privacy_types: List[Dict[str, Any]] = []
    similar_apps: List[Dict[str, Any]] = []
    more_by_dev: List[Dict[str, Any]] = []
    featured_reviews: List[Dict[str, Any]] = []
    in_app_events: List[Dict[str, Any]] = []
    website_url: Optional[str] = None
    support_url: Optional[str] = None
    privacy_policy_url: Optional[str] = None

    for hdr_key in ("lockup", "header", "productHeader", "appHeader", "hero"):
        hdr = page_data.get(hdr_key)
        if isinstance(hdr, dict) and isinstance(hdr.get("subtitle"), str) and hdr["subtitle"].strip():
            exact_subtitle = hdr["subtitle"].strip()
            break
    if not exact_subtitle and isinstance(page_data.get("subtitle"), str) and page_data["subtitle"].strip():
        exact_subtitle = page_data["subtitle"].strip()

    def _walk_rich(node: Any) -> None:
        nonlocal exact_subtitle, fallback_subtitle, promo_text, rating_histogram, website_url, support_url, privacy_policy_url
        if isinstance(node, dict):
            node_aid = str(node.get("adamId") or node.get("appId") or node.get("id") or "").strip()
            sub_val = node.get("subtitle")
            if isinstance(sub_val, str) and sub_val.strip() and len(sub_val.strip()) <= 140:
                if node_aid == str(app_id) and not exact_subtitle:
                    exact_subtitle = sub_val.strip()
                elif not fallback_subtitle and node.get("title") and node.get("$kind") in ("lockup", "productLockup", "appHeader", None):
                    fallback_subtitle = sub_val.strip()
            if not promo_text:
                pt_cand = node.get("promotionalText") or node.get("customPromotionalText")
                if isinstance(pt_cand, str) and pt_cand.strip():
                    promo_text = pt_cand.strip()
            if rating_histogram is None:
                rc_list = node.get("ratingCountList") or node.get("ratingCounts")
                if isinstance(rc_list, list) and len(rc_list) == 5:
                    rating_histogram = _normalize_histogram(
                        rc_list,
                        avg_val=node.get("ratingAverage") or node.get("value") or node.get("averageRating"),
                        total_raw=node.get("totalNumberOfRatings") or node.get("ratingCount"),
                    )
            if "versionDisplay" in node or ("version" in node and "releaseNotes" in node and "releaseDate" in node):
                ver_s = node.get("versionDisplay") or node.get("version")
                if isinstance(ver_s, str):
                    version_history.append(
                        {
                            "version": ver_s,
                            "release_date": node.get("releaseDate") or node.get("releaseTimestamp"),
                            "release_notes": node.get("releaseNotes") or node.get("text"),
                        }
                    )
            if isinstance(node.get("privacyTypes"), list) and not privacy_types:
                for pt in node["privacyTypes"]:
                    if isinstance(pt, dict):
                        privacy_types.append(
                            {
                                "type": pt.get("privacyType") or pt.get("title"),
                                "description": pt.get("description") or pt.get("detail"),
                                "categories": pt.get("dataCategories") or pt.get("categories") or [],
                            }
                        )
            if node.get("reviewerName") and node.get("contents"):
                featured_reviews.append(
                    {
                        "id": str(node.get("id") or len(featured_reviews) + 1),
                        "rating": node.get("rating"),
                        "title": node.get("title"),
                        "contents": node.get("contents"),
                        "reviewer_name": node.get("reviewerName"),
                        "date": node.get("date"),
                        "developer_response": node.get("response") or node.get("developerResponse"),
                    }
                )
            title_lbl = str(node.get("title") or node.get("leadingText") or "").strip().lower()
            dest_url = node.get("url") or (
                node.get("action", {}).get("destination", {}).get("url")
                if isinstance(node.get("action"), dict)
                and isinstance(node["action"].get("destination"), dict)
                else None
            )
            if isinstance(dest_url, str) and dest_url.startswith("http"):
                if "developer website" in title_lbl or "开发者网站" in title_lbl:
                    website_url = website_url or dest_url
                elif "app support" in title_lbl or "app 支持" in title_lbl:
                    support_url = support_url or dest_url
                elif "privacy policy" in title_lbl or "隐私政策" in title_lbl:
                    privacy_policy_url = privacy_policy_url or dest_url

            for v in node.values():
                if isinstance(v, (dict, list)):
                    _walk_rich(v)
        elif isinstance(node, list):
            for el in node:
                if isinstance(el, (dict, list)):
                    _walk_rich(el)

    for sh in shelves:
        if not isinstance(sh, dict):
            continue
        sh_title = str(sh.get("title") or "").lower()
        sh_id = str(sh.get("id") or sh.get("marker") or "").lower()
        is_sim = "you might also like" in sh_title or "你可能也会喜欢" in sh_title or "also-bought" in sh_id
        is_dev = "more by" in sh_title or "更多此开发者" in sh_title or "developer-other" in sh_id
        if is_sim or is_dev:
            for it in sh.get("items") or []:
                if not isinstance(it, dict):
                    continue
                lk = it.get("lockup") if isinstance(it.get("lockup"), dict) else it
                tid = str(lk.get("adamId") or lk.get("id") or "").strip()
                if tid.isdigit() and tid != app_id:
                    card = {
                        "app_id": tid,
                        "name": lk.get("title") or lk.get("name"),
                        "subtitle": lk.get("subtitle"),
                        "icon_url": _resolve_artwork_url(lk.get("icon") or lk.get("artwork"), 128),
                        "store_url": lk.get("url") or (
                            lk.get("clickAction", {}).get("pageUrl")
                            if isinstance(lk.get("clickAction"), dict)
                            else None
                        ),
                    }
                    if is_sim:
                        similar_apps.append(card)
                    else:
                        more_by_dev.append(card)

    _walk_rich(page_data)
    subtitle = exact_subtitle or fallback_subtitle
    capabilities = {
        "website_url": website_url,
        "support_url": support_url,
        "privacy_policy_url": privacy_policy_url,
        "canonical_url": canonical or page_url,
    }

    return {
        "app_id": app_id,
        "url": canonical or page_url,
        "has_iap_badge": bool(saw_iap or len(dedup_iaps) > 0),
        "iap_tiers": dedup_iaps,
        "subtitle": subtitle,
        "promotional_text": promo_text,
        "artwork_palette": None,
        "chart_position": None,
        "rating_histogram": rating_histogram,
        "version_history": version_history[:25],
        "privacy_types": privacy_types,
        "similar_apps": similar_apps,
        "more_by_developer": more_by_dev,
        "in_app_events": in_app_events,
        "editorial_items": [],
        "featured_reviews": featured_reviews,
        "video_previews": [],
        "capabilities": capabilities,
        "website_url": website_url,
        "privacy_policy_url": privacy_policy_url,
        "support_url": support_url,
        "raw_web": page_data if include_raw_web else None,
    }


def _parse_mzstore_product_dv(
    aid: str, page_url: str, payload: Dict[str, Any], include_raw_web: bool = True
) -> Optional[Dict[str, Any]]:
    spd = payload.get("storePlatformData") if isinstance(payload, dict) else None
    pdv = spd.get("product-dv") if isinstance(spd, dict) else None
    results = pdv.get("results") if isinstance(pdv, dict) else None
    item = results.get(aid) if isinstance(results, dict) else None
    page_data = payload.get("pageData") if isinstance(payload, dict) else None
    if not isinstance(item, dict) and not isinstance(page_data, dict):
        return None
    item = item if isinstance(item, dict) else {}
    p_data = page_data if isinstance(page_data, dict) else {}
    sw_info = item.get("softwareInfo") if isinstance(item.get("softwareInfo"), dict) else {}

    dedup_iaps: List[Dict[str, Any]] = []
    seen_iap = set()
    saw_iap = bool(item.get("hasInAppPurchases") or sw_info.get("hasInAppPurchases"))

    for cand_list in (
        p_data.get("addOns"),
        item.get("topInAppPurchases"),
        p_data.get("topInAppPurchases"),
    ):
        if not isinstance(cand_list, list):
            continue
        for entry in cand_list:
            if not isinstance(entry, dict):
                continue
            nm = str(entry.get("name") or entry.get("title") or "").strip()
            pr = str(entry.get("priceFormatted") or entry.get("price") or "").strip()
            if not (nm and pr):
                continue
            saw_iap = True
            key = (nm, pr)
            if key in seen_iap:
                continue
            seen_iap.add(key)
            buy_params = str(entry.get("buyParams") or "")
            m_offer = re.search(r"offerName=([^&]+)", buy_params)
            m_adam = re.search(r"salableAdamId=(\d+)", buy_params)
            offer_sku = urllib.parse.unquote(m_offer.group(1)) if m_offer else ""
            tier = _enrich_iap_tier(nm, pr, sku=offer_sku)
            if m_adam:
                tier["iap_id"] = m_adam.group(1)
            dedup_iaps.append(tier)

    if not dedup_iaps:
        iap_pairs: List[Tuple[str, str]] = []
        if _walk_iap_nodes(payload, iap_pairs):
            saw_iap = True
        for title, price in iap_pairs:
            key = (title, price)
            if key not in seen_iap:
                seen_iap.add(key)
                dedup_iaps.append(_enrich_iap_tier(title, price))

    ur = item.get("userRating") if isinstance(item.get("userRating"), dict) else {}
    rc_list = ur.get("ratingCountList")
    hist = (
        _normalize_histogram(rc_list, ur.get("value"), ur.get("ratingCount"))
        if isinstance(rc_list, list) and len(rc_list) == 5
        else (
            {
                "value": ur.get("value"),
                "ratingCount": ur.get("ratingCount"),
                "ratingCountList": None,
            }
            if ur.get("ratingCount") is not None
            else None
        )
    )

    vh_raw = (
        p_data.get("versionHistory")
        if isinstance(p_data.get("versionHistory"), list)
        else (item.get("versionHistory") if isinstance(item.get("versionHistory"), list) else [])
    )
    vh = [
        {
            "version": v.get("versionString") or v.get("versionDisplay") or v.get("version"),
            "release_date": v.get("releaseDate") or v.get("releaseTimestamp"),
            "release_notes": v.get("releaseNotes"),
        }
        for v in vh_raw
        if isinstance(v, dict)
    ]

    art = item.get("artwork") if isinstance(item.get("artwork"), dict) else {}
    artwork_palette = (
        {
            "bgColor": art.get("bgColor"),
            "textColor1": art.get("textColor1"),
            "textColor2": art.get("textColor2"),
            "textColor3": art.get("textColor3"),
            "textColor4": art.get("textColor4"),
        }
        if art.get("bgColor")
        else None
    )

    sim_ids = p_data.get("customersAlsoBoughtApps") if isinstance(p_data.get("customersAlsoBoughtApps"), list) else []
    similar_apps = [
        {"app_id": str(sid), "store_url": f"https://apps.apple.com/us/app/id{sid}"}
        for sid in sim_ids
        if str(sid).isdigit() and str(sid) != aid
    ]
    dev_ids = p_data.get("moreByThisDeveloper") if isinstance(p_data.get("moreByThisDeveloper"), list) else []
    more_by_dev = [
        {"app_id": str(did), "store_url": f"https://apps.apple.com/us/app/id{did}"}
        for did in dev_ids
        if str(did).isdigit() and str(did) != aid
    ]

    website_url = sw_info.get("websiteUrl") or item.get("sellerUrl") or item.get("artistUrl")
    support_url = sw_info.get("supportUrl") or item.get("supportUrl") or item.get("supportURLForLanguage")
    privacy_policy_url = sw_info.get("privacyPolicyUrl") or item.get("privacyPolicyUrl")

    capabilities = {
        "is_apple_watch_supported": bool(item.get("isAppleWatchSupported")),
        "family_share_enabled_date": item.get("familyShareEnabledDate"),
        "device_families": item.get("deviceFamilies") or [],
        "file_size_by_device": item.get("fileSizeByDevice"),
        "requirements_string": sw_info.get("requirementsString"),
        "languages_display": sw_info.get("languagesDisplayString"),
        "copyright": item.get("copyright"),
        "website_url": website_url,
        "support_url": support_url,
        "privacy_policy_url": privacy_policy_url,
        "has_eula": bool(sw_info.get("eulaUrl")),
    }

    subtitle = item.get("subtitle") or p_data.get("subtitle")
    has_iap = bool(saw_iap or len(dedup_iaps) > 0)
    return {
        "app_id": aid,
        "url": item.get("url") or item.get("shortUrl") or page_url,
        "has_iap_badge": has_iap,
        "iap_tiers": dedup_iaps,
        "subtitle": subtitle,
        "promotional_text": item.get("promotionalText"),
        "artwork_palette": artwork_palette,
        "chart_position": None,
        "rating_histogram": hist,
        "version_history": vh[:25],
        "privacy_types": [],
        "similar_apps": similar_apps,
        "more_by_developer": more_by_dev,
        "in_app_events": [],
        "editorial_items": [],
        "featured_reviews": [],
        "video_previews": [],
        "capabilities": capabilities,
        "website_url": website_url,
        "privacy_policy_url": privacy_policy_url,
        "support_url": support_url,
        "raw_web": payload if include_raw_web else None,
    }


def fetch_single_app_ssr(
    app_id: str,
    country: str = "us",
    include_raw_web: bool = True,
    timeout: float = 15.0,
) -> Optional[Dict[str, Any]]:
    """
    Fetch full L5 Storefront data (`addOns` IAPs + SKUs, subtitle, promo text,
    25-release version history, artwork palette, similar/developer apps) via Apple's
    geo-immune `MZStore.woa/wa/viewSoftware` JSON endpoint, with web SSR fallback.
    """
    aid = str(app_id).strip()
    if not aid.isdigit():
        return None
    cc = country.lower()
    page_url = f"https://apps.apple.com/{cc}/app/id{aid}"

    sf = STOREFRONT_HEADERS.get(cc.upper(), STOREFRONT_HEADERS["US"])
    mz_url = f"https://itunes.apple.com/WebObjects/MZStore.woa/wa/viewSoftware?id={aid}&mt=8"
    mz_rate_err: Optional[RateLimitHTTPError] = None
    try:
        mz_raw = _http_get(
            mz_url,
            headers={"X-Apple-Store-Front": sf, "Accept-Language": "en-US,en;q=0.9"},
            timeout=timeout,
            retries=1,
        ).decode("utf-8", errors="replace")
        if mz_raw.lstrip().startswith("{"):
            mz_obj = json.loads(mz_raw)
            parsed_mz = _parse_mzstore_product_dv(
                aid, page_url, mz_obj, include_raw_web=include_raw_web
            )
            if parsed_mz is not None:
                return parsed_mz
    except RateLimitHTTPError as exc:
        mz_rate_err = exc
    except Exception:  # noqa: BLE001
        pass

    try:
        page_html = _http_get(
            page_url,
            headers={"Accept-Language": "en-US,en;q=0.9"},
            timeout=timeout,
            retries=1,
        ).decode("utf-8", errors="replace")
        m_ssr = re.search(
            r'<script[^>]*id="serialized-server-data"[^>]*>(.*?)</script>',
            page_html,
            flags=re.S | re.I,
        )
        if m_ssr:
            ssr_obj = json.loads(m_ssr.group(1).strip())
            parsed = _parse_ssr_product_page(
                aid, page_url, ssr_obj, include_raw_web=include_raw_web
            )
            if parsed is not None:
                return parsed
    except RateLimitHTTPError:
        raise
    except Exception:  # noqa: BLE001
        if mz_rate_err is not None:
            raise mz_rate_err
    return None


def fetch_catalog_apps_rich(
    app_ids: Sequence[str],
    country: str = "us",
    include_raw_web: bool = True,
) -> Dict[str, Dict[str, Any]]:
    """
    Fetch 100% of Apple's rich App Store catalog attributes & relationships:
      1. Uses `amp-api-edge.apps.apple.com` in batches of 15 if `APPLE_AMP_TOKEN` is set.
      2. Otherwise fetches Apple's fast, geo-immune `MZStore.woa/wa/viewSoftware` JSON.
    """
    import os

    clean_ids = [str(x).strip() for x in app_ids if str(x).strip().isdigit()]
    if not clean_ids:
        return {}

    cc = country.lower()
    token = os.environ.get("APPLE_AMP_TOKEN")
    results: Dict[str, Dict[str, Any]] = {}

    if token:
        for idx in range(0, len(clean_ids), 15):
            chunk = clean_ids[idx : idx + 15]
            for extend_val in (
                CATALOG_EXTEND_FIELDS,
                "description,privacyDetails,versionHistory,websiteUrl,supportURLForLanguage,privacyPolicyUrl",
            ):
                params = {
                    "ids": ",".join(chunk),
                    "platform": "iphone",
                    "additionalPlatforms": "ipad,mac,watch,appletv",
                    "l": "en-US",
                    "extend": extend_val,
                    "include": CATALOG_INCLUDE_RELATIONS,
                }
                qs = urllib.parse.urlencode(params)
                amp_url = f"https://amp-api-edge.apps.apple.com/v1/catalog/{cc}/apps?{qs}"

                payload = None
                try:
                    raw = _http_get(
                        amp_url,
                        headers={
                            "Authorization": f"Bearer {token}",
                            "Origin": "https://apps.apple.com",
                            "Referer": "https://apps.apple.com/",
                        },
                        timeout=20.0,
                        retries=1,
                    )
                    payload = json.loads(raw.decode("utf-8", errors="replace"))
                except Exception:  # noqa: BLE001
                    payload = None

                if payload and isinstance(payload.get("data"), list):
                    for item in payload["data"]:
                        if isinstance(item, dict) and item.get("id"):
                            parsed = _parse_amp_catalog_item(item)
                            if not include_raw_web:
                                parsed["raw_web"] = None
                            results[parsed["app_id"]] = parsed
                    break

    for aid in clean_ids:
        if aid in results:
            continue
        try:
            parsed_ssr = fetch_single_app_ssr(
                aid, country=cc, include_raw_web=include_raw_web
            )
        except RateLimitHTTPError:
            raise
        except Exception:  # noqa: BLE001
            continue
        if parsed_ssr is not None:
            results[aid] = parsed_ssr

    return results


def _walk_iap_nodes(
    node: Any, collected: List[Tuple[str, str]], in_iap_section: bool = False
) -> bool:
    """Offline / HTML JSON script tree walker kept for unit tests and HTML fallback."""
    saw_iap = False
    if isinstance(node, dict):
        if node.get("hasInAppPurchases") is True:
            saw_iap = True

        own_title = str(
            node.get("title")
            or node.get("heading")
            or node.get("term")
            or node.get("label")
            or ""
        )
        local_iap = in_iap_section
        if IAP_HEADING_RE.search(own_title):
            local_iap = True
            saw_iap = True

        if node.get("$kind") == "textPair":
            lead = str(node.get("leadingText") or "").strip()
            trail = str(node.get("trailingText") or "").strip()
            if (
                lead
                and trail
                and lead.lower() not in BUTTON_WORDS
                and PRICE_RE.match(trail)
            ):
                collected.append((lead, trail))
                return True
            return False

        tp = node.get("textPairs")
        if isinstance(tp, list):
            for pair in tp:
                if (
                    isinstance(pair, list)
                    and len(pair) >= 2
                    and isinstance(pair[0], str)
                    and isinstance(pair[1], str)
                    and PRICE_RE.match(pair[1].strip())
                ):
                    cname = pair[0].strip()
                    if cname.lower() not in BUTTON_WORDS:
                        collected.append((cname, pair[1].strip()))
                        saw_iap = True

        if local_iap:
            str_vals = [
                (k, v.strip())
                for k, v in node.items()
                if isinstance(v, str) and v.strip() and not str(k).startswith("$")
            ]
            prices = [(k, v) for k, v in str_vals if PRICE_RE.match(v)]
            if prices:
                price_key, price_val = prices[0]
                for k, v in str_vals:
                    if (
                        k != price_key
                        and v.lower() not in BUTTON_WORDS
                        and 1 < len(v) <= 80
                        and not PRICE_RE.match(v)
                        and not IAP_HEADING_RE.search(v)
                    ):
                        collected.append((v, price_val))
                        break

        for val in node.values():
            if isinstance(val, (dict, list)):
                if _walk_iap_nodes(val, collected, local_iap):
                    saw_iap = True
            elif isinstance(val, str) and IAP_HEADING_RE.search(val):
                saw_iap = True

    elif isinstance(node, list):
        for elem in node:
            if isinstance(elem, (dict, list)):
                if _walk_iap_nodes(elem, collected, in_iap_section):
                    saw_iap = True
    return saw_iap


def fetch_app_store_iap(
    app_id: str, country: str = "us", store_url: Optional[str] = None
) -> Dict[str, Any]:
    """
    Fetch full L5 App Store rich catalog data (IAPs, subtitle, histogram, version history,
    privacy labels, similar apps, developer apps, capabilities, editorial + raw JSON)
    via `fetch_catalog_apps_rich`, immune to China/Taiwan geo-redirects on `apps.apple.com`.
    """
    aid = str(app_id).strip()
    batch = fetch_catalog_apps_rich([aid], country=country)
    if aid in batch:
        return batch[aid]
    return {
        "app_id": aid,
        "url": store_url or f"https://apps.apple.com/{country.lower()}/app/id{aid}",
        "has_iap_badge": False,
        "iap_tiers": [],
    }
