"""Anonymous shared place library CRUD, diacritic-insensitive search, and province suggestions."""

from __future__ import annotations

from typing import Any, Literal

from flask import Blueprint, current_app, jsonify, request
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import Engine
from sqlalchemy.exc import IntegrityError
from sqlmodel import select

from familytrip.auth import admin_required, login_required
from familytrip.db import get_session
from familytrip.models import Place
from familytrip.provinces import get_provinces, is_valid_province, suggest_destinations
from familytrip.text_utils import build_google_maps_url, normalize_text, now_vn_iso, sanitize_http_url

places_bp = Blueprint("places", __name__, url_prefix="/api")

PlaceCategory = Literal["an_uong", "tham_quan", "luu_tru", "khac"]
VegetarianOption = Literal["yes", "no", "unknown"]
PlaceStatus = Literal["verified", "unverified", "hidden"]


class PlaceCreateInput(BaseModel):
    """Input payload for adding a place (quick add requires only name + province)."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=200)
    province: str = Field(min_length=1, max_length=80)
    area: str | None = Field(default=None, max_length=120)
    address: str | None = Field(default=None, max_length=500)
    category: PlaceCategory = "tham_quan"
    notes: str | None = Field(default=None, max_length=2000)
    cost_per_person: int | None = Field(default=None, ge=0, le=500_000_000)
    opening_hours: str | None = Field(default=None, max_length=200)
    duration_minutes: int | None = Field(default=None, gt=0, le=10_080)
    kid_friendly: bool | None = None
    elderly_friendly: bool | None = None
    vegetarian_options: VegetarianOption = "unknown"
    reference_url: str | None = Field(default=None, max_length=1000)
    status: PlaceStatus = "verified"


class PlaceUpdateInput(BaseModel):
    """Partial update payload for an existing place."""

    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=200)
    province: str | None = Field(default=None, min_length=1, max_length=80)
    area: str | None = Field(default=None, max_length=120)
    address: str | None = Field(default=None, max_length=500)
    category: PlaceCategory | None = None
    notes: str | None = Field(default=None, max_length=2000)
    cost_per_person: int | None = Field(default=None, ge=0, le=500_000_000)
    opening_hours: str | None = Field(default=None, max_length=200)
    duration_minutes: int | None = Field(default=None, gt=0, le=10_080)
    kid_friendly: bool | None = None
    elderly_friendly: bool | None = None
    vegetarian_options: VegetarianOption | None = None
    reference_url: str | None = Field(default=None, max_length=1000)
    source_url: str | None = Field(default=None, max_length=1000)
    status: PlaceStatus | None = None


def _get_engine() -> Engine:
    return current_app.extensions["db_engine"]


def _clean_optional_text(val: str | None) -> str | None:
    if val is None:
        return None
    stripped = val.strip()
    return stripped or None


def _validate_optional_url(raw_url: str | None, field_label: str) -> tuple[str | None, str | None]:
    """Return (cleaned_url, error_message). Empty string clears the URL to None."""
    if raw_url is None:
        return None, None
    stripped = raw_url.strip()
    if not stripped:
        return None, None
    safe = sanitize_http_url(stripped)
    if safe is None:
        return None, f"{field_label} chỉ chấp nhận liên kết bắt đầu bằng http:// hoặc https://."
    return safe, None


def serialize_place(place: Place) -> dict[str, Any]:
    """Serialize an anonymous Place record with its free Google Maps link."""
    return {
        "id": place.id,
        "name": place.name,
        "normalized_name": place.normalized_name,
        "province": place.province,
        "area": place.area,
        "address": place.address,
        "category": place.category,
        "notes": place.notes,
        "cost_per_person": place.cost_per_person,
        "opening_hours": place.opening_hours,
        "duration_minutes": place.duration_minutes,
        "kid_friendly": place.kid_friendly,
        "elderly_friendly": place.elderly_friendly,
        "vegetarian_options": place.vegetarian_options,
        "reference_url": place.reference_url,
        "source": place.source,
        "status": place.status,
        "source_url": place.source_url,
        "last_checked_at": place.last_checked_at,
        "created_at": place.created_at,
        "updated_at": place.updated_at,
        "maps_url": build_google_maps_url(place.name, place.address, place.province),
    }


@places_bp.get("/provinces")
@login_required
def list_provinces():
    query = (request.args.get("q") or "").strip()
    if query:
        return jsonify({"suggestions": suggest_destinations(query, limit=15)}), 200
    return jsonify({"provinces": get_provinces()}), 200


@places_bp.get("/places")
@login_required
def list_places():
    province_filter = (request.args.get("province") or "").strip()
    area_filter = (request.args.get("area") or "").strip()
    category_filter = (request.args.get("category") or "").strip()
    status_filter = (request.args.get("status") or "").strip()
    search_query = (request.args.get("search") or "").strip()

    stmt = select(Place)
    if province_filter:
        stmt = stmt.where(Place.province == province_filter)
    if category_filter:
        stmt = stmt.where(Place.category == category_filter)

    if status_filter == "all":
        pass
    elif status_filter:
        stmt = stmt.where(Place.status == status_filter)
    else:
        # Exclude hidden places by default unless explicitly requested
        stmt = stmt.where(Place.status != "hidden")

    stmt = stmt.order_by(Place.province, Place.name)

    with get_session(_get_engine()) as db:
        candidates = list(db.exec(stmt).all())

    norm_area = normalize_text(area_filter) if area_filter else ""
    norm_search = normalize_text(search_query) if search_query else ""

    filtered: list[Place] = []
    for place in candidates:
        if norm_area:
            place_area_norm = normalize_text(place.area or "")
            if norm_area not in place_area_norm:
                continue
        if norm_search:
            haystack = " ".join(
                [
                    place.normalized_name,
                    normalize_text(place.province),
                    normalize_text(place.area or ""),
                    normalize_text(place.address or ""),
                    normalize_text(place.notes or ""),
                ]
            )
            if norm_search not in haystack:
                continue
        filtered.append(place)

    return jsonify({"places": [serialize_place(p) for p in filtered]}), 200


@places_bp.get("/places/<int:place_id>")
@login_required
def get_place(place_id: int):
    with get_session(_get_engine()) as db:
        place = db.get(Place, place_id)
    if place is None:
        return jsonify({"error": "Không tìm thấy địa điểm."}), 404
    return jsonify({"place": serialize_place(place)}), 200


@places_bp.post("/places")
@login_required
def create_place():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "Dữ liệu địa điểm không hợp lệ."}), 400
    try:
        parsed = PlaceCreateInput.model_validate(body)
    except ValidationError:
        return jsonify({"error": "Thông tin địa điểm không hợp lệ hoặc vượt giới hạn độ dài."}), 400

    clean_name = " ".join(parsed.name.split())
    norm_name = normalize_text(clean_name)
    if not clean_name or not norm_name:
        return jsonify({"error": "Tên địa điểm không được để trống."}), 400

    clean_province = parsed.province.strip()
    if not is_valid_province(clean_province):
        return (
            jsonify({"error": f"Tỉnh/thành '{clean_province}' không nằm trong danh sách 34 tỉnh/thành hợp lệ."}),
            400,
        )

    safe_ref_url, url_err = _validate_optional_url(parsed.reference_url, "Liên kết tham khảo")
    if url_err:
        return jsonify({"error": url_err}), 400

    now_str = now_vn_iso()
    new_place = Place(
        name=clean_name,
        normalized_name=norm_name,
        province=clean_province,
        area=_clean_optional_text(parsed.area),
        address=_clean_optional_text(parsed.address),
        category=parsed.category,
        notes=_clean_optional_text(parsed.notes),
        cost_per_person=parsed.cost_per_person,
        opening_hours=_clean_optional_text(parsed.opening_hours),
        duration_minutes=parsed.duration_minutes,
        kid_friendly=parsed.kid_friendly,
        elderly_friendly=parsed.elderly_friendly,
        vegetarian_options=parsed.vegetarian_options,
        reference_url=safe_ref_url,
        source="family",
        status=parsed.status,
        source_url=None,
        last_checked_at=now_str if parsed.status == "verified" else None,
        created_at=now_str,
        updated_at=now_str,
    )

    with get_session(_get_engine()) as db:
        dup = db.exec(
            select(Place).where(
                Place.normalized_name == norm_name,
                Place.province == clean_province,
            )
        ).first()
        if dup is not None:
            return (
                jsonify(
                    {
                        "error": f"Địa điểm '{dup.name}' tại {clean_province} đã có sẵn trong kho.",
                        "existing_place_id": dup.id,
                    }
                ),
                409,
            )
        db.add(new_place)
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            return (
                jsonify({"error": f"Địa điểm '{clean_name}' tại {clean_province} đã có sẵn trong kho."}),
                409,
            )
        db.refresh(new_place)

    return jsonify({"place": serialize_place(new_place)}), 201


@places_bp.patch("/places/<int:place_id>")
@login_required
def update_place(place_id: int):
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "Dữ liệu cập nhật địa điểm không hợp lệ."}), 400
    try:
        parsed = PlaceUpdateInput.model_validate(body)
    except ValidationError:
        return jsonify({"error": "Thông tin cập nhật địa điểm không hợp lệ."}), 400

    provided_fields = parsed.model_fields_set

    with get_session(_get_engine()) as db:
        place = db.get(Place, place_id)
        if place is None:
            return jsonify({"error": "Không tìm thấy địa điểm."}), 404

        next_name = place.name
        next_norm_name = place.normalized_name
        if "name" in provided_fields and parsed.name is not None:
            next_name = " ".join(parsed.name.split())
            next_norm_name = normalize_text(next_name)
            if not next_name or not next_norm_name:
                return jsonify({"error": "Tên địa điểm không được để trống."}), 400

        next_province = place.province
        if "province" in provided_fields and parsed.province is not None:
            next_province = parsed.province.strip()
            if not is_valid_province(next_province):
                return (
                    jsonify(
                        {"error": f"Tỉnh/thành '{next_province}' không nằm trong danh sách 34 tỉnh/thành hợp lệ."}
                    ),
                    400,
                )

        if (next_norm_name, next_province) != (place.normalized_name, place.province):
            dup = db.exec(
                select(Place).where(
                    Place.normalized_name == next_norm_name,
                    Place.province == next_province,
                    Place.id != place_id,
                )
            ).first()
            if dup is not None:
                return (
                    jsonify(
                        {
                            "error": f"Địa điểm '{dup.name}' tại {next_province} đã tồn tại trong kho.",
                            "existing_place_id": dup.id,
                        }
                    ),
                    409,
                )

        place.name = next_name
        place.normalized_name = next_norm_name
        place.province = next_province

        if "area" in provided_fields:
            place.area = _clean_optional_text(parsed.area)
        if "address" in provided_fields:
            place.address = _clean_optional_text(parsed.address)
        if "category" in provided_fields and parsed.category is not None:
            place.category = parsed.category
        if "notes" in provided_fields:
            place.notes = _clean_optional_text(parsed.notes)
        if "cost_per_person" in provided_fields:
            place.cost_per_person = parsed.cost_per_person
        if "opening_hours" in provided_fields:
            place.opening_hours = _clean_optional_text(parsed.opening_hours)
        if "duration_minutes" in provided_fields:
            place.duration_minutes = parsed.duration_minutes
        if "kid_friendly" in provided_fields:
            place.kid_friendly = parsed.kid_friendly
        if "elderly_friendly" in provided_fields:
            place.elderly_friendly = parsed.elderly_friendly
        if "vegetarian_options" in provided_fields and parsed.vegetarian_options is not None:
            place.vegetarian_options = parsed.vegetarian_options

        if "reference_url" in provided_fields:
            safe_ref, err = _validate_optional_url(parsed.reference_url, "Liên kết tham khảo")
            if err:
                return jsonify({"error": err}), 400
            place.reference_url = safe_ref

        if "source_url" in provided_fields:
            safe_src, err = _validate_optional_url(parsed.source_url, "Liên kết nguồn")
            if err:
                return jsonify({"error": err}), 400
            place.source_url = safe_src

        now_str = now_vn_iso()
        if "status" in provided_fields and parsed.status is not None:
            if parsed.status == "verified" and place.status != "verified":
                place.last_checked_at = now_str
            place.status = parsed.status

        place.updated_at = now_str
        db.add(place)
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            return (
                jsonify({"error": f"Địa điểm '{next_name}' tại {next_province} đã tồn tại trong kho."}),
                409,
            )
        db.refresh(place)
        serialized = serialize_place(place)

    return jsonify({"place": serialized}), 200


@places_bp.delete("/places/<int:place_id>")
@admin_required
def delete_place(place_id: int):
    with get_session(_get_engine()) as db:
        place = db.get(Place, place_id)
        if place is None:
            return jsonify({"error": "Không tìm thấy địa điểm."}), 404
        db.delete(place)
        db.commit()
    return jsonify({"ok": True}), 200
