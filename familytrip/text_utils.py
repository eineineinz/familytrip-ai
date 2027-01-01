"""Text normalization, Vietnam timezone timestamps, and URL safety helpers."""

from __future__ import annotations

from datetime import datetime
import unicodedata
from urllib.parse import quote, urlparse
from zoneinfo import ZoneInfo

VN_TZ = ZoneInfo("Asia/Ho_Chi_Minh")


def now_vn() -> datetime:
    """Return timezone-aware current datetime in Asia/Ho_Chi_Minh."""
    return datetime.now(VN_TZ)


def now_vn_iso() -> str:
    """Return current ISO-8601 timestamp string in Asia/Ho_Chi_Minh."""
    return now_vn().isoformat(timespec="seconds")


def today_vn_str() -> str:
    """Return current YYYY-MM-DD date string in Asia/Ho_Chi_Minh."""
    return now_vn().strftime("%Y-%m-%d")


def normalize_text(value: str) -> str:
    """Lowercase, remove Vietnamese diacritics (handling đ->d explicitly), collapse whitespace."""
    if not value:
        return ""
    replaced = value.replace("đ", "d").replace("Đ", "d").lower()
    decomposed = unicodedata.normalize("NFD", replaced)
    stripped = "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")
    return " ".join(stripped.split())


def sanitize_http_url(url: str | None) -> str | None:
    """Return trimmed URL only if scheme is http or https and host is non-empty."""
    if not url or not isinstance(url, str):
        return None
    candidate = url.strip()
    parsed = urlparse(candidate)
    if parsed.scheme in ("http", "https") and parsed.netloc:
        return candidate
    return None


def build_google_maps_url(place_name: str, address: str | None = None, province: str | None = None) -> str:
    """Build a free Google Maps search URL without requiring any API key."""
    parts = [p.strip() for p in (place_name, address or "", province or "") if p and p.strip()]
    encoded = quote(" ".join(parts))
    return f"https://www.google.com/maps/search/?api=1&query={encoded}"
