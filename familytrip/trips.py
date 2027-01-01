"""Trips and Trip-Items REST API endpoints, including step-by-step AI generation and versioned item edits."""

from __future__ import annotations

import json
from typing import Any

from flask import Blueprint, current_app, jsonify, request
from pydantic import ValidationError
from sqlalchemy import Engine
from sqlmodel import select

from familytrip.ai_pipeline import (
    ItineraryValidationError,
    StageLockedError,
    advance_trip_generation,
    compute_budget_summary,
)
from familytrip.ai_providers import ProviderConfigError, ProviderError, ProviderTimeoutError, QuotaExhaustedError
from familytrip.auth import load_authenticated_user, login_required
from familytrip.db import get_session
from familytrip.models import Place, Trip, TripItem, User
from familytrip.provinces import is_valid_province, resolve_destination
from familytrip.trips_schemas import (
    TripGenerateInput,
    TripItemCheckInput,
    TripItemCreateInput,
    TripItemPromoteInput,
    TripItemReorderInput,
    TripItemUpdateInput,
    TripUpdateInput,
    parse_hhmm_to_minutes,
)
from familytrip.text_utils import build_google_maps_url, now_vn_iso

trips_bp = Blueprint("trips", __name__, url_prefix="/api")

STAGE_LABELS_VI = {
    "search": "Đang tìm địa điểm",
    "draft": "Đang dựng lịch trình & quán ăn",
    "review": "Đang rà soát lịch trình",
}


def _get_engine() -> Engine:
    return current_app.extensions["db_engine"]


def _clean_opt(val: str | None) -> str | None:
    if val is None:
        return None
    s = val.strip()
    return s or None


def _resolve_province_and_area(parsed: TripGenerateInput) -> tuple[str, str | None]:
    """Resolve canonical 34-unit province and optional sub-area from TripGenerateInput."""
    explicit_prov = _clean_opt(parsed.province)
    explicit_area = _clean_opt(parsed.area)
    dest_text = _clean_opt(parsed.destination)

    if explicit_prov:
        if is_valid_province(explicit_prov):
            return explicit_prov, explicit_area
        resolved = resolve_destination(explicit_prov)
        if resolved is not None:
            prov, alias_area = resolved
            return prov, explicit_area or alias_area
        raise ValueError(f"Tỉnh/thành '{explicit_prov}' không nằm trong danh sách 34 tỉnh/thành hợp lệ.")

    if dest_text:
        resolved = resolve_destination(dest_text)
        if resolved is not None:
            prov, alias_area = resolved
            return prov, explicit_area or alias_area
        raise ValueError(f"Không nhận diện được điểm đến '{dest_text}'. Vui lòng chọn tỉnh/thành trong danh sách gợi ý.")

    raise ValueError("Vui lòng chọn điểm đến (tỉnh/thành phố).")


def serialize_trip_item(item: TripItem, place_map: dict[int, Place], province: str) -> dict[str, Any]:
    """Serialize a TripItem enriched with linked Place verification/citation metadata and Maps URL."""
    linked_place = place_map.get(item.place_id) if item.place_id is not None else None
    place_status = linked_place.status if linked_place is not None else (
        "unverified" if item.source == "web_search" else "verified"
    )
    source_url = linked_place.source_url if linked_place is not None else None
    reference_url = linked_place.reference_url if linked_place is not None else None
    effective_address = item.address or (linked_place.address if linked_place else None)

    section_val = getattr(item, "item_section", "timeline") or "timeline"
    is_checked_val = bool(getattr(item, "is_checked", False))
    is_meal_slot = bool(section_val == "timeline" and item.category == "an_uong" and item.place_id is None)

    return {
        "id": item.id,
        "trip_id": item.trip_id,
        "item_section": section_val,
        "is_checked": is_checked_val,
        "is_meal_slot": is_meal_slot,
        "day_number": item.day_number,
        "start_time": item.start_time,
        "end_time": item.end_time,
        "place_id": item.place_id,
        "place_name": item.place_name,
        "address": effective_address,
        "category": item.category,
        "cost_total": item.cost_total,
        "notes": item.notes,
        "travel_note": item.travel_note,
        "source": item.source,
        "is_unverified": bool(item.source == "web_search" and place_status != "verified"),
        "place_status": place_status,
        "source_url": source_url,
        "reference_url": reference_url,
        "maps_url": build_google_maps_url(item.place_name, effective_address, province),
        "sort_order": item.sort_order,
        "version": item.version,
        "updated_at": item.updated_at,
    }


def serialize_trip_summary(trip: Trip, current_user: User, items: list[TripItem] | None = None) -> dict[str, Any]:
    """Serialize a Trip summary record."""
    try:
        prefs = json.loads(trip.preferences_json or "{}")
    except ValueError:
        prefs = {}

    try:
        working = json.loads(trip.working_json or "{}") if trip.working_json else {}
    except ValueError:
        working = {}

    budget_info = compute_budget_summary(items or [], trip.budget_total)
    can_delete = bool(current_user.role == "admin" or (trip.created_by is not None and trip.created_by == current_user.id))
    all_list = items or []
    timeline_cnt = sum(1 for it in all_list if getattr(it, "item_section", "timeline") == "timeline")
    food_cnt = sum(1 for it in all_list if getattr(it, "item_section", "timeline") == "food_list")
    backup_cnt = sum(1 for it in all_list if getattr(it, "item_section", "timeline") == "backup")

    return {
        "id": trip.id,
        "title": trip.title,
        "province": trip.province,
        "area": trip.area,
        "start_date": trip.start_date,
        "days": trip.days,
        "arrival_time": trip.arrival_time,
        "departure_time": trip.departure_time,
        "departure_from": trip.departure_from,
        "transport": trip.transport,
        "adults": trip.adults,
        "children": trip.children,
        "elderly": trip.elderly,
        "budget_total": trip.budget_total,
        "computed_total_cost": budget_info["computed_total_cost"],
        "over_budget": budget_info["over_budget"],
        "budget_warning": budget_info["budget_warning"],
        "pace": trip.pace,
        "lodging": trip.lodging,
        "preferences": prefs,
        "status": trip.status,
        "stage": trip.stage,
        "stage_label_vi": STAGE_LABELS_VI.get(trip.stage or "", None),
        "warnings": working.get("warnings", []),
        "ai_meta": {
            "model": working.get("model"),
            "search_count": working.get("search_count", 0),
            "durations": working.get("durations", {}),
        },
        "error_message": trip.error_message,
        "created_by": trip.created_by,
        "can_delete": can_delete,
        "items_count": timeline_cnt,
        "food_count": food_cnt,
        "backup_count": backup_cnt,
        "created_at": trip.created_at,
        "updated_at": trip.updated_at,
    }


def _load_trip_detail_dict(db, trip: Trip, current_user: User) -> dict[str, Any]:
    items = list(
        db.exec(
            select(TripItem)
            .where(TripItem.trip_id == trip.id)
            .order_by(TripItem.day_number, TripItem.sort_order, TripItem.start_time, TripItem.id)
        ).all()
    )
    place_ids = [it.place_id for it in items if it.place_id is not None]
    place_map: dict[int, Place] = {}
    if place_ids:
        places = db.exec(select(Place).where(Place.id.in_(place_ids))).all()  # type: ignore[union-attr]
        place_map = {p.id: p for p in places if p.id is not None}

    detail = serialize_trip_summary(trip, current_user, items=items)
    timeline_serialized: list[dict[str, Any]] = []
    food_serialized: list[dict[str, Any]] = []
    backup_serialized: list[dict[str, Any]] = []

    for it in items:
        s_it = serialize_trip_item(it, place_map, trip.province)
        sec = s_it["item_section"]
        if sec == "food_list":
            food_serialized.append(s_it)
        elif sec == "backup":
            backup_serialized.append(s_it)
        else:
            timeline_serialized.append(s_it)

    detail["items"] = timeline_serialized
    detail["food_items"] = food_serialized
    detail["backup_items"] = backup_serialized
    return detail


@trips_bp.post("/trips/generate")
@login_required
def generate_trip():
    """Validate 3-step input, enforce max 1 generating trip per user, and create a `generating` trip."""
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "Dữ liệu tạo chuyến đi không hợp lệ."}), 400

    try:
        parsed = TripGenerateInput.model_validate(body)
        province, area = _resolve_province_and_area(parsed)
    except ValidationError as exc:
        first_msg = exc.errors()[0].get("msg", "Thông tin chuyến đi chưa hợp lệ.")
        return jsonify({"error": first_msg}), 400
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400

    current_user = load_authenticated_user()
    assert current_user is not None

    engine = _get_engine()
    with get_session(engine) as db:
        active_gen = db.exec(
            select(Trip).where(
                Trip.created_by == current_user.id,
                Trip.status == "generating",
            )
        ).first()
        if active_gen is not None:
            return (
                jsonify(
                    {
                        "error": (
                            "Bạn đang có một chuyến đi đang được AI khởi tạo. "
                            "Vui lòng chờ hoàn tất hoặc mở chuyến đi đó để tiếp tục."
                        ),
                        "existing_trip_id": active_gen.id,
                    }
                ),
                409,
            )

        explicit_title = _clean_opt(parsed.title)
        dest_display = area or province
        auto_title = explicit_title is None
        final_title = explicit_title or f"Chuyến đi {dest_display} ({parsed.days} ngày)"

        preferences_dict = {
            "children_ages": parsed.children_ages,
            "limited_mobility": parsed.limited_mobility,
            "avoid_climbing": parsed.avoid_climbing,
            "motion_sickness": parsed.motion_sickness,
            "vegetarian": parsed.vegetarian,
            "allergies": _clean_opt(parsed.allergies),
            "food_to_avoid": _clean_opt(parsed.food_to_avoid),
            "interests": parsed.interests,
            "must_visit": _clean_opt(parsed.must_visit),
            "avoid_places": _clean_opt(parsed.avoid_places),
            "notes": _clean_opt(parsed.notes),
        }

        now_str = now_vn_iso()
        new_trip = Trip(
            title=final_title,
            province=province,
            area=area,
            start_date=parsed.start_date,
            days=parsed.days,
            arrival_time=parsed.arrival_time,
            departure_time=parsed.departure_time,
            departure_from=_clean_opt(parsed.departure_from),
            transport=parsed.transport,
            adults=parsed.adults,
            children=parsed.children,
            elderly=parsed.elderly,
            budget_total=parsed.budget_total,
            pace=parsed.pace,
            lodging=_clean_opt(parsed.lodging),
            preferences_json=json.dumps(preferences_dict, ensure_ascii=False),
            status="generating",
            stage="search",
            working_json=json.dumps({"auto_title": auto_title}, ensure_ascii=False),
            error_message=None,
            created_by=current_user.id,
            created_at=now_str,
            updated_at=now_str,
        )
        db.add(new_trip)
        db.commit()
        db.refresh(new_trip)
        serialized = serialize_trip_summary(new_trip, current_user, items=[])

    return jsonify({"trip_id": serialized["id"], "trip": serialized}), 201


@trips_bp.post("/trips/<int:trip_id>/advance")
@login_required
def advance_trip(trip_id: int):
    """Run one stage (`search` -> `draft` -> `review`) of the AI trip generation pipeline."""
    current_user = load_authenticated_user()
    assert current_user is not None

    engine = _get_engine()
    search_override = current_app.extensions.get("search_provider")
    model_override = current_app.extensions.get("model_provider")

    try:
        step_result = advance_trip_generation(
            engine,
            trip_id,
            search_provider=search_override,
            model_provider=model_override,
        )
    except KeyError:
        return jsonify({"error": "Không tìm thấy chuyến đi."}), 404
    except StageLockedError as exc:
        return jsonify({"error": str(exc)}), 409
    except QuotaExhaustedError as exc:
        with get_session(engine) as db:
            t = db.get(Trip, trip_id)
            detail = _load_trip_detail_dict(db, t, current_user) if t else None
        return jsonify({"error": str(exc), "trip": detail}), 429
    except ProviderConfigError as exc:
        with get_session(engine) as db:
            t = db.get(Trip, trip_id)
            detail = _load_trip_detail_dict(db, t, current_user) if t else None
        return jsonify({"error": str(exc), "trip": detail}), 400
    except (ProviderTimeoutError, ProviderError, ItineraryValidationError) as exc:
        with get_session(engine) as db:
            t = db.get(Trip, trip_id)
            detail = _load_trip_detail_dict(db, t, current_user) if t else None
        return jsonify({"error": str(exc), "trip": detail}), 502

    with get_session(engine) as db:
        trip = db.get(Trip, trip_id)
        assert trip is not None
        detail = _load_trip_detail_dict(db, trip, current_user)

    return (
        jsonify(
            {
                "completed": step_result["completed"],
                "next_stage": step_result["stage"],
                "trip": detail,
            }
        ),
        200,
    )


@trips_bp.get("/trips")
@login_required
def list_trips():
    current_user = load_authenticated_user()
    assert current_user is not None

    with get_session(_get_engine()) as db:
        trips = list(db.exec(select(Trip).order_by(Trip.start_date.desc(), Trip.id.desc())).all())
        all_items = list(db.exec(select(TripItem)).all())

    items_by_trip: dict[int, list[TripItem]] = {}
    for it in all_items:
        items_by_trip.setdefault(it.trip_id, []).append(it)

    return (
        jsonify(
            {
                "trips": [
                    serialize_trip_summary(t, current_user, items=items_by_trip.get(t.id or 0, []))
                    for t in trips
                ]
            }
        ),
        200,
    )


@trips_bp.get("/trips/last-group")
@login_required
def get_last_trip_group():
    """Return Step 2 group & health/dietary settings from the most recently created trip."""
    with get_session(_get_engine()) as db:
        latest = db.exec(select(Trip).order_by(Trip.id.desc())).first()

    if latest is None:
        return jsonify({"has_last_group": False, "group": None}), 200

    try:
        prefs = json.loads(latest.preferences_json or "{}")
    except ValueError:
        prefs = {}

    return (
        jsonify(
            {
                "has_last_group": True,
                "group": {
                    "adults": latest.adults,
                    "children": latest.children,
                    "children_ages": prefs.get("children_ages", []),
                    "elderly": latest.elderly,
                    "limited_mobility": bool(prefs.get("limited_mobility", False)),
                    "avoid_climbing": bool(prefs.get("avoid_climbing", False)),
                    "motion_sickness": bool(prefs.get("motion_sickness", False)),
                    "vegetarian": bool(prefs.get("vegetarian", False)),
                    "allergies": prefs.get("allergies"),
                    "food_to_avoid": prefs.get("food_to_avoid"),
                },
            }
        ),
        200,
    )


@trips_bp.get("/trips/<int:trip_id>")
@login_required
def get_trip_detail(trip_id: int):
    current_user = load_authenticated_user()
    assert current_user is not None

    with get_session(_get_engine()) as db:
        trip = db.get(Trip, trip_id)
        if trip is None:
            return jsonify({"error": "Không tìm thấy chuyến đi."}), 404
        detail = _load_trip_detail_dict(db, trip, current_user)

    return jsonify({"trip": detail}), 200


@trips_bp.patch("/trips/<int:trip_id>")
@login_required
def update_trip(trip_id: int):
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "Dữ liệu cập nhật chuyến đi không hợp lệ."}), 400
    try:
        parsed = TripUpdateInput.model_validate(body)
    except ValidationError:
        return jsonify({"error": "Thông tin cập nhật chuyến đi không hợp lệ."}), 400

    current_user = load_authenticated_user()
    assert current_user is not None
    fields_set = parsed.model_fields_set

    with get_session(_get_engine()) as db:
        trip = db.get(Trip, trip_id)
        if trip is None:
            return jsonify({"error": "Không tìm thấy chuyến đi."}), 404

        if "title" in fields_set and parsed.title is not None:
            clean_title = " ".join(parsed.title.split())
            if not clean_title:
                return jsonify({"error": "Tên chuyến đi không được để trống."}), 400
            trip.title = clean_title
        if "start_date" in fields_set and parsed.start_date is not None:
            trip.start_date = parsed.start_date
        if "arrival_time" in fields_set and parsed.arrival_time is not None:
            trip.arrival_time = parsed.arrival_time
        if "departure_time" in fields_set and parsed.departure_time is not None:
            trip.departure_time = parsed.departure_time
        if "departure_from" in fields_set:
            trip.departure_from = _clean_opt(parsed.departure_from)
        if "transport" in fields_set:
            trip.transport = parsed.transport
        if "budget_total" in fields_set:
            trip.budget_total = parsed.budget_total
        if "lodging" in fields_set:
            trip.lodging = _clean_opt(parsed.lodging)

        if trip.days == 1 and parse_hhmm_to_minutes(trip.arrival_time) >= parse_hhmm_to_minutes(trip.departure_time):
            return jsonify({"error": "Với chuyến đi 1 ngày, giờ đến phải sớm hơn giờ rời đi."}), 400

        trip.updated_at = now_vn_iso()
        db.add(trip)
        db.commit()
        db.refresh(trip)
        detail = _load_trip_detail_dict(db, trip, current_user)

    return jsonify({"trip": detail}), 200


@trips_bp.delete("/trips/<int:trip_id>")
@login_required
def delete_trip(trip_id: int):
    """Only the trip creator or an admin may delete a trip."""
    current_user = load_authenticated_user()
    assert current_user is not None

    with get_session(_get_engine()) as db:
        trip = db.get(Trip, trip_id)
        if trip is None:
            return jsonify({"error": "Không tìm thấy chuyến đi."}), 404
        is_creator = trip.created_by is not None and trip.created_by == current_user.id
        if current_user.role != "admin" and not is_creator:
            return jsonify({"error": "Chỉ người tạo chuyến đi hoặc quản trị viên mới có quyền xóa chuyến đi này."}), 403
        db.delete(trip)
        db.commit()

    return jsonify({"ok": True}), 200


@trips_bp.post("/trips/<int:trip_id>/items")
@login_required
def add_trip_item(trip_id: int):
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "Dữ liệu thêm mục lịch trình không hợp lệ."}), 400
    try:
        parsed = TripItemCreateInput.model_validate(body)
    except ValidationError as exc:
        msg = exc.errors()[0].get("msg", "Thông tin mục lịch trình không hợp lệ.")
        return jsonify({"error": msg}), 400

    current_user = load_authenticated_user()
    assert current_user is not None

    with get_session(_get_engine()) as db:
        trip = db.get(Trip, trip_id)
        if trip is None:
            return jsonify({"error": "Không tìm thấy chuyến đi."}), 404
        if parsed.item_section == "timeline" and parsed.day_number > trip.days:
            return jsonify({"error": f"Chuyến đi chỉ có {trip.days} ngày."}), 400

        linked_place: Place | None = None
        source_val = parsed.source or "manual"
        if parsed.place_id is not None:
            linked_place = db.get(Place, parsed.place_id)
            if linked_place is None:
                return jsonify({"error": "Không tìm thấy địa điểm được chọn trong kho."}), 404
            source_val = linked_place.source

        effective_day = parsed.day_number if parsed.item_section == "timeline" else 1
        existing_sec_items = list(
            db.exec(
                select(TripItem)
                .where(
                    TripItem.trip_id == trip_id,
                    TripItem.item_section == parsed.item_section,
                    TripItem.day_number == effective_day,
                )
                .order_by(TripItem.sort_order, TripItem.start_time, TripItem.id)
            ).all()
        )
        if parsed.sort_order is not None:
            next_sort_order = parsed.sort_order
        else:
            next_sort_order = (existing_sec_items[-1].sort_order + 10) if existing_sec_items else 10

        now_str = now_vn_iso()
        new_item = TripItem(
            trip_id=trip_id,
            day_number=effective_day,
            start_time=parsed.start_time,
            end_time=parsed.end_time,
            place_id=linked_place.id if linked_place else None,
            place_name=" ".join(parsed.place_name.split()),
            address=_clean_opt(parsed.address) or (linked_place.address if linked_place else None),
            category=parsed.category,
            cost_total=parsed.cost_total,
            notes=_clean_opt(parsed.notes),
            travel_note=_clean_opt(parsed.travel_note),
            source=source_val,
            item_section=parsed.item_section,
            is_checked=parsed.is_checked,
            sort_order=next_sort_order,
            version=1,
            updated_at=now_str,
        )
        db.add(new_item)
        db.flush()

        # Keep timeline items strictly in chronological clock order unless an explicit restore sort_order was sent
        if parsed.item_section == "timeline" and parsed.sort_order is None:
            combined_day = sorted(
                [*existing_sec_items, new_item],
                key=lambda x: (x.start_time, x.sort_order, x.id or 0),
            )
            for idx_order, day_it in enumerate(combined_day, start=1):
                day_it.sort_order = idx_order * 10
                db.add(day_it)

        trip.updated_at = now_str
        db.add(trip)
        db.commit()
        db.refresh(new_item)

        place_map = {linked_place.id: linked_place} if (linked_place and linked_place.id) else {}
        serialized_item = serialize_trip_item(new_item, place_map, trip.province)
        all_items = list(db.exec(select(TripItem).where(TripItem.trip_id == trip_id)).all())
        totals = compute_budget_summary(all_items, trip.budget_total)

    return jsonify({"item": serialized_item, "trip_totals": totals}), 201


@trips_bp.patch("/trip-items/<int:item_id>")
@login_required
def update_trip_item(item_id: int):
    """Update a trip item using optimistic locking (`version`). Returns 409 + latest_item on mismatch."""
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "Dữ liệu sửa mục lịch trình không hợp lệ."}), 400
    if "version" not in body:
        return jsonify({"error": "Thiếu trường version để kiểm tra xung đột chỉnh sửa."}), 400

    try:
        parsed = TripItemUpdateInput.model_validate(body)
    except ValidationError as exc:
        msg = exc.errors()[0].get("msg", "Thông tin sửa mục lịch trình không hợp lệ.")
        return jsonify({"error": msg}), 400

    fields_set = parsed.model_fields_set

    with get_session(_get_engine()) as db:
        item = db.get(TripItem, item_id)
        if item is None:
            return jsonify({"error": "Không tìm thấy mục lịch trình."}), 404

        trip = db.get(Trip, item.trip_id)
        assert trip is not None

        linked_place = db.get(Place, item.place_id) if item.place_id is not None else None
        place_map = {linked_place.id: linked_place} if (linked_place and linked_place.id) else {}

        if item.version != parsed.version:
            return (
                jsonify(
                    {
                        "error": (
                            "Mục này vừa được một thành viên khác chỉnh sửa. "
                            "Hệ thống đã tải nội dung mới nhất để tránh ghi đè."
                        ),
                        "latest_item": serialize_trip_item(item, place_map, trip.province),
                    }
                ),
                409,
            )

        next_section = (
            parsed.item_section
            if ("item_section" in fields_set and parsed.item_section is not None)
            else item.item_section
        )
        next_day = parsed.day_number if ("day_number" in fields_set and parsed.day_number is not None) else item.day_number
        if next_section == "timeline" and next_day > trip.days:
            return jsonify({"error": f"Chuyến đi chỉ có {trip.days} ngày."}), 400

        if next_section == "timeline":
            next_start = parsed.start_time.strip() if ("start_time" in fields_set and parsed.start_time is not None) else item.start_time
            next_end = parsed.end_time.strip() if ("end_time" in fields_set and parsed.end_time is not None) else item.end_time
            try:
                s_min = parse_hhmm_to_minutes(next_start)
                e_min = parse_hhmm_to_minutes(next_end)
            except ValueError as exc:
                return jsonify({"error": str(exc)}), 400
            if s_min >= e_min:
                return jsonify({"error": "Giờ kết thúc phải sau giờ bắt đầu."}), 400
        else:
            next_day = 1
            next_start = "00:00"
            next_end = "23:59"

        if "place_name" in fields_set and parsed.place_name is not None:
            clean_name = " ".join(parsed.place_name.split())
            if not clean_name:
                return jsonify({"error": "Tên địa điểm không được để trống."}), 400
            item.place_name = clean_name

        item.item_section = next_section
        if "is_checked" in fields_set and parsed.is_checked is not None:
            item.is_checked = parsed.is_checked
        item.day_number = next_day
        item.start_time = next_start
        item.end_time = next_end

        if "address" in fields_set:
            item.address = _clean_opt(parsed.address)
        if "category" in fields_set and parsed.category is not None:
            item.category = parsed.category
        if "cost_total" in fields_set:
            item.cost_total = parsed.cost_total
        if "notes" in fields_set:
            item.notes = _clean_opt(parsed.notes)
        if "travel_note" in fields_set:
            item.travel_note = _clean_opt(parsed.travel_note)

        now_str = now_vn_iso()
        item.version = item.version + 1
        item.updated_at = now_str
        trip.updated_at = now_str

        db.add(item)
        db.add(trip)
        db.commit()
        db.refresh(item)

        serialized_item = serialize_trip_item(item, place_map, trip.province)
        all_items = list(db.exec(select(TripItem).where(TripItem.trip_id == trip.id)).all())
        totals = compute_budget_summary(all_items, trip.budget_total)

    return jsonify({"item": serialized_item, "trip_totals": totals}), 200


@trips_bp.delete("/trip-items/<int:item_id>")
@login_required
def delete_trip_item(item_id: int):
    with get_session(_get_engine()) as db:
        item = db.get(TripItem, item_id)
        if item is None:
            return jsonify({"error": "Không tìm thấy mục lịch trình."}), 404
        trip = db.get(Trip, item.trip_id)
        assert trip is not None

        linked_place = db.get(Place, item.place_id) if item.place_id is not None else None
        place_map = {linked_place.id: linked_place} if (linked_place and linked_place.id) else {}
        deleted_snapshot = serialize_trip_item(item, place_map, trip.province)

        db.delete(item)
        trip.updated_at = now_vn_iso()
        db.add(trip)
        db.commit()

        remaining = list(db.exec(select(TripItem).where(TripItem.trip_id == trip.id)).all())
        totals = compute_budget_summary(remaining, trip.budget_total)

    return jsonify({"ok": True, "deleted_item": deleted_snapshot, "trip_totals": totals}), 200


@trips_bp.post("/trip-items/<int:item_id>/reorder")
@login_required
def reorder_trip_item(item_id: int):
    """Move a trip item up or down within its day."""
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "Dữ liệu đổi thứ tự không hợp lệ."}), 400
    try:
        parsed = TripItemReorderInput.model_validate(body)
    except ValidationError:
        return jsonify({"error": "Hướng di chuyển chỉ nhận 'up' hoặc 'down'."}), 400

    with get_session(_get_engine()) as db:
        target = db.get(TripItem, item_id)
        if target is None:
            return jsonify({"error": "Không tìm thấy mục lịch trình."}), 404

        trip = db.get(Trip, target.trip_id)
        assert trip is not None

        day_items = list(
            db.exec(
                select(TripItem)
                .where(
                    TripItem.trip_id == target.trip_id,
                    TripItem.item_section == target.item_section,
                    TripItem.day_number == target.day_number,
                )
                .order_by(TripItem.sort_order, TripItem.start_time, TripItem.id)
            ).all()
        )

        idx = next((i for i, it in enumerate(day_items) if it.id == item_id), None)
        if idx is not None:
            swap_idx = idx - 1 if parsed.direction == "up" else idx + 1
            if 0 <= swap_idx < len(day_items):
                a_item = day_items[idx]
                b_item = day_items[swap_idx]
                if target.item_section == "timeline":
                    a_item.start_time, b_item.start_time = b_item.start_time, a_item.start_time
                    a_item.end_time, b_item.end_time = b_item.end_time, a_item.end_time
                day_items[idx], day_items[swap_idx] = day_items[swap_idx], day_items[idx]

        now_str = now_vn_iso()
        for new_order, it in enumerate(day_items, start=1):
            it.sort_order = new_order * 10
            it.version = it.version + 1
            it.updated_at = now_str
            db.add(it)

        trip.updated_at = now_str
        db.add(trip)
        db.commit()

        current_user = load_authenticated_user()
        assert current_user is not None
        detail = _load_trip_detail_dict(db, trip, current_user)

    return jsonify({"trip": detail}), 200


@trips_bp.patch("/trip-items/<int:item_id>/check")
@login_required
def toggle_trip_item_check(item_id: int):
    """Toggle `is_checked` checkbox state on any timeline, food_list, or backup item."""
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "Dữ liệu đánh dấu không hợp lệ."}), 400
    try:
        parsed = TripItemCheckInput.model_validate(body)
    except ValidationError:
        return jsonify({"error": "Trường is_checked phải là kiểu đúng/sai."}), 400

    with get_session(_get_engine()) as db:
        item = db.get(TripItem, item_id)
        if item is None:
            return jsonify({"error": "Không tìm thấy mục."}), 404
        trip = db.get(Trip, item.trip_id)
        assert trip is not None

        now_str = now_vn_iso()
        item.is_checked = parsed.is_checked
        item.version = item.version + 1
        item.updated_at = now_str
        trip.updated_at = now_str
        db.add(item)
        db.add(trip)
        db.commit()
        db.refresh(item)

        linked_place = db.get(Place, item.place_id) if item.place_id is not None else None
        place_map = {linked_place.id: linked_place} if (linked_place and linked_place.id) else {}
        serialized = serialize_trip_item(item, place_map, trip.province)

    return jsonify({"item": serialized}), 200


@trips_bp.post("/trip-items/<int:item_id>/promote")
@login_required
def promote_backup_item(item_id: int):
    """Move a backup place onto a specific day/time on the timeline (optionally swapping out an impacted item)."""
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "Dữ liệu đưa vào lịch không hợp lệ."}), 400
    try:
        parsed = TripItemPromoteInput.model_validate(body)
    except ValidationError as exc:
        msg = exc.errors()[0].get("msg", "Khung giờ đưa vào lịch không hợp lệ.")
        return jsonify({"error": msg}), 400

    current_user = load_authenticated_user()
    assert current_user is not None

    with get_session(_get_engine()) as db:
        backup_item = db.get(TripItem, item_id)
        if backup_item is None:
            return jsonify({"error": "Không tìm thấy địa điểm dự phòng."}), 404
        trip = db.get(Trip, backup_item.trip_id)
        assert trip is not None

        if parsed.day_number > trip.days:
            return jsonify({"error": f"Chuyến đi chỉ có {trip.days} ngày."}), 400

        now_str = now_vn_iso()
        target_order = 1

        if parsed.replace_item_id is not None:
            replaced = db.get(TripItem, parsed.replace_item_id)
            if replaced is not None and replaced.trip_id == trip.id and replaced.id != backup_item.id:
                target_order = replaced.sort_order
                replaced.item_section = "backup"
                replaced.day_number = 1
                replaced.start_time = "00:00"
                replaced.end_time = "23:59"
                replaced.version = replaced.version + 1
                replaced.updated_at = now_str
                db.add(replaced)
        else:
            existing_day = list(
                db.exec(
                    select(TripItem)
                    .where(
                        TripItem.trip_id == trip.id,
                        TripItem.item_section == "timeline",
                        TripItem.day_number == parsed.day_number,
                    )
                    .order_by(TripItem.sort_order, TripItem.id)
                ).all()
            )
            target_order = (existing_day[-1].sort_order + 1) if existing_day else 1

        backup_item.item_section = "timeline"
        backup_item.day_number = parsed.day_number
        backup_item.start_time = parsed.start_time
        backup_item.end_time = parsed.end_time
        backup_item.sort_order = target_order
        backup_item.version = backup_item.version + 1
        backup_item.updated_at = now_str
        trip.updated_at = now_str

        db.add(backup_item)
        db.flush()

        # Re-normalize chronological order on target day when inserted without replacing
        if parsed.replace_item_id is None:
            day_all = list(
                db.exec(
                    select(TripItem)
                    .where(
                        TripItem.trip_id == trip.id,
                        TripItem.item_section == "timeline",
                        TripItem.day_number == parsed.day_number,
                    )
                ).all()
            )
            day_all.sort(key=lambda x: (x.start_time, x.sort_order, x.id or 0))
            for idx_order, day_it in enumerate(day_all, start=1):
                day_it.sort_order = idx_order * 10
                db.add(day_it)

        db.add(trip)
        db.commit()

        detail = _load_trip_detail_dict(db, trip, current_user)

    return jsonify({"trip": detail}), 200
