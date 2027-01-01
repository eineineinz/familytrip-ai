"""Vietnam 34-province registry and diacritic-insensitive destination alias lookup."""

from __future__ import annotations

from functools import lru_cache
import json
from pathlib import Path
from typing import Any

from familytrip.text_utils import normalize_text

DATA_FILE = Path(__file__).resolve().parent / "data" / "provinces_vn.json"


@lru_cache(maxsize=1)
def _load_registry() -> dict[str, Any]:
    raw = json.loads(DATA_FILE.read_text(encoding="utf-8"))
    provinces: list[str] = raw["provinces"]
    if len(provinces) != 34:
        raise RuntimeError(f"Expected 34 Vietnamese provinces, got {len(provinces)}.")

    province_by_norm: dict[str, str] = {}
    for prov in provinces:
        province_by_norm[normalize_text(prov)] = prov

    alias_by_norm: dict[str, tuple[str, str | None, str]] = {}
    alias_entries: list[dict[str, Any]] = []

    for item in raw.get("aliases", []):
        alias_label = item["alias"]
        target_prov = item["province"]
        target_area = item.get("area")
        if target_prov not in provinces:
            raise RuntimeError(f"Alias '{alias_label}' points to unknown province '{target_prov}'.")
        norm_alias = normalize_text(alias_label)
        alias_by_norm[norm_alias] = (target_prov, target_area, alias_label)
        alias_entries.append(
            {
                "label": f"{alias_label} ({target_prov})" if target_area else f"{alias_label} -> {target_prov}",
                "norm": norm_alias,
                "province": target_prov,
                "area": target_area,
            }
        )

    return {
        "provinces": provinces,
        "province_set": set(provinces),
        "province_by_norm": province_by_norm,
        "alias_by_norm": alias_by_norm,
        "alias_entries": alias_entries,
    }


def get_provinces() -> list[str]:
    """Return the canonical list of 34 Vietnamese provinces (since 2025-07-01)."""
    return list(_load_registry()["provinces"])


def is_valid_province(province: str) -> bool:
    """Return True if province exactly matches one of the 34 canonical province names."""
    return province in _load_registry()["province_set"]


def resolve_destination(raw_name: str) -> tuple[str, str | None] | None:
    """Resolve a province, old province, or tourist city name into (canonical_province, area)."""
    norm = normalize_text(raw_name)
    if not norm:
        return None
    reg = _load_registry()
    if norm in reg["province_by_norm"]:
        return (reg["province_by_norm"][norm], None)
    if norm in reg["alias_by_norm"]:
        prov, area, _ = reg["alias_by_norm"][norm]
        return (prov, area)
    return None


def suggest_destinations(query: str, limit: int = 10) -> list[dict[str, str | None]]:
    """Return diacritic-insensitive destination suggestions matching provinces and aliases."""
    reg = _load_registry()
    norm_q = normalize_text(query)
    results: list[dict[str, str | None]] = []
    seen: set[tuple[str, str | None]] = set()

    for prov in reg["provinces"]:
        norm_p = normalize_text(prov)
        if not norm_q or norm_q in norm_p:
            key = (prov, None)
            if key not in seen:
                seen.add(key)
                results.append({"label": prov, "province": prov, "area": None})
                if len(results) >= limit:
                    return results

    if norm_q:
        for entry in reg["alias_entries"]:
            if norm_q in entry["norm"]:
                key = (entry["province"], entry["area"])
                if key not in seen:
                    seen.add(key)
                    results.append(
                        {
                            "label": entry["label"],
                            "province": entry["province"],
                            "area": entry["area"],
                        }
                    )
                    if len(results) >= limit:
                        return results

    return results
