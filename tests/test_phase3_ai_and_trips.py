"""Phase 3 mocked tests for AI pipeline (empty/full library, bad JSON, timeout, 429) and trips/items API."""

from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any

import pytest
from sqlmodel import select

from familytrip import create_app
from familytrip.ai_providers import (
    ProviderBadOutputError,
    ProviderTimeoutError,
    QuotaExhaustedError,
    WebSearchHit,
)
from familytrip.db import get_session
from familytrip.models import Place, Trip
from familytrip.seed_admin import ensure_admin_user
from familytrip.trips_schemas import (
    GeneratedItineraryPayload,
    GeneratedTripItem,
    GeneratedWebPlace,
)

ORIGIN = {"Origin": "http://localhost"}


@pytest.fixture()
def phase3_env(tmp_path: Path):
    db_file = tmp_path / "phase3.db"
    backup_dir = tmp_path / "backups"
    app = create_app(
        {
            "DB_PATH": str(db_file),
            "BACKUP_DIR": str(backup_dir),
            "SQLITE_JOURNAL_MODE": "WAL",
            "FLASK_SECRET_KEY": "e" * 64,
            "APP_ENV": "development",
        }
    )
    engine = app.extensions["db_engine"]
    ensure_admin_user(
        engine,
        username="admin",
        display_name="Minh Quản Trị",
        password="AdminPassword2027!",
    )
    yield {"app": app, "engine": engine}
    engine.dispose()


def _login(client, username: str, password: str):
    res = client.post(
        "/api/auth/login",
        json={"username": username, "password": password},
        headers=ORIGIN,
    )
    assert res.status_code == 200
    return res


def _make_valid_2day_payload(
    *,
    family_place_id: int = 0,
    web_url: str = "",
    high_cost: int = 450_000,
) -> GeneratedItineraryPayload:
    use_web = bool(web_url)
    items = [
        GeneratedTripItem(
            day_number=1,
            start_time="09:30",
            end_time="11:30",
            family_place_id=family_place_id if family_place_id else 0,
            place_name="Vườn hoa thành phố Đà Lạt" if not family_place_id else "Điểm Gia Đình Số 1",
            address="2 Trần Nhân Tông, Đà Lạt",
            category="tham_quan",
            cost_total=high_cost,
            notes="Lối đi bằng phẳng, phù hợp gia đình.",
            travel_note="Cách trung tâm 2 km.",
            source="family" if family_place_id else ("web_search" if use_web else "manual"),
            source_url="" if family_place_id else (web_url if use_web else ""),
        ),
        GeneratedTripItem(
            day_number=1,
            start_time="12:00",
            end_time="13:30",
            family_place_id=0,
            place_name="Quán Cơm Gia Đình Đà Lạt",
            address="cần gọi xác nhận",
            category="an_uong",
            cost_total=high_cost,
            notes="Lưu ý báo kỹ với quán về dị ứng trước khi gọi món.",
            travel_note="Đi bộ 5 phút.",
            source="web_search" if use_web else "manual",
            source_url=web_url if use_web else "",
        ),
        GeneratedTripItem(
            day_number=1,
            start_time="13:30",
            end_time="15:30",
            family_place_id=0,
            place_name="Nghỉ trưa tại khách sạn",
            address="Trung tâm Đà Lạt",
            category="luu_tru",
            cost_total=0,
            notes="Nghỉ ngơi hồi sức buổi trưa.",
            travel_note="Về khách sạn.",
            source="manual",
            source_url="",
        ),
        GeneratedTripItem(
            day_number=2,
            start_time="08:30",
            end_time="11:00",
            family_place_id=0,
            place_name="Hồ Xuân Hương",
            address="Trung tâm Đà Lạt",
            category="tham_quan",
            cost_total=0,
            notes="Đi dạo mát buổi sáng.",
            travel_note="Ngay trung tâm.",
            source="web_search" if use_web else "manual",
            source_url=web_url if use_web else "",
        ),
        GeneratedTripItem(
            day_number=2,
            start_time="11:30",
            end_time="13:30",
            family_place_id=0,
            place_name="Bữa trưa thanh đạm trước giờ về",
            address="cần gọi xác nhận",
            category="an_uong",
            cost_total=high_cost,
            notes="Lưu ý báo kỹ với quán về dị ứng trước khi gọi món.",
            travel_note="Gần bến xe/sân bay.",
            source="manual",
            source_url="",
        ),
    ]
    new_places = (
        [
            GeneratedWebPlace(
                name="Quán Cơm Gia Đình Đà Lạt",
                area="Đà Lạt",
                address="cần gọi xác nhận",
                category="an_uong",
                cost_per_person=120_000,
                opening_hours="10:00 - 21:00",
                notes="Quán cơm truyền thống phù hợp gia đình.",
                source_url=web_url,
            )
        ]
        if use_web
        else []
    )
    return GeneratedItineraryPayload(
        title="Đà Lạt nhẹ nhàng 2 ngày cho gia đình",
        items=items,
        new_web_places=new_places,
        warnings=["Luôn xác nhận trực tiếp thành phần dị ứng với nhà hàng trước khi dùng bữa."],
    )


def test_empty_library_searches_tavily_keeps_allergies_out_of_queries_and_logs_and_saves_web_places(
    phase3_env, caplog
):
    app = phase3_env["app"]
    engine = phase3_env["engine"]
    caplog.set_level(logging.INFO)

    recorded_queries: list[str] = []
    recorded_gemini_inputs: list[dict[str, Any]] = []
    tavily_url = "https://dulich.lamdong.gov.vn/quan-com-gia-dinh"

    class MockSearch:
        def search(self, query: str, *, max_results: int = 5):
            recorded_queries.append(query)
            return (
                [
                    WebSearchHit(
                        title="Quán Cơm Gia Đình Đà Lạt",
                        url=tavily_url,
                        content="Quán cơm truyền thống mở cửa 10:00 - 21:00.",
                        query=query,
                    )
                ],
                0.15,
            )

    class MockModel:
        def generate_structured(self, *, system_instruction, data_payload, schema_cls):
            recorded_gemini_inputs.append(data_payload)
            return _make_valid_2day_payload(web_url=tavily_url, high_cost=900_000), "gemini-3.8-flash", 1.25

    app.extensions["search_provider"] = MockSearch()
    app.extensions["model_provider"] = MockModel()

    client = app.test_client()
    _login(client, "admin", "AdminPassword2027!")

    gen_res = client.post(
        "/api/trips/generate",
        json={
            "destination": "Đà Lạt",
            "start_date": "2027-04-10",
            "days": 2,
            "arrival_time": "09:00",
            "departure_time": "17:00",
            "adults": 2,
            "children": 1,
            "children_ages": [4],
            "elderly": 1,
            "limited_mobility": True,
            "motion_sickness": True,
            "allergies": "dị ứng đậu phộng và tôm biển cấp tính",
            "food_to_avoid": "đồ cay sống",
            "budget_total": 2_000_000,
            "interests": ["vườn hoa", "ẩm thực địa phương"],
        },
        headers=ORIGIN,
    )
    assert gen_res.status_code == 201
    trip_id = gen_res.get_json()["trip_id"]

    # Second simultaneous generating trip for same user -> 409
    dup_gen = client.post(
        "/api/trips/generate",
        json={"destination": "Huế", "start_date": "2027-05-01", "days": 2, "adults": 2},
        headers=ORIGIN,
    )
    assert dup_gen.status_code == 409
    assert dup_gen.get_json()["existing_trip_id"] == trip_id

    # Stage 1: search
    s1 = client.post(f"/api/trips/{trip_id}/advance", json={}, headers=ORIGIN)
    assert s1.status_code == 200
    assert s1.get_json()["next_stage"] == "draft"
    assert 1 <= len(recorded_queries) <= 6
    # Verify NO health, allergy, or personal identity leaked into any Tavily query
    joined_queries = " ".join(recorded_queries).lower()
    for forbidden in ("đậu phộng", "tôm", "dị ứng", "say xe", "hạn chế", "minh", "admin"):
        assert forbidden not in joined_queries

    # Stage 2: draft
    s2 = client.post(f"/api/trips/{trip_id}/advance", json={}, headers=ORIGIN)
    assert s2.status_code == 200
    assert s2.get_json()["next_stage"] == "review"

    # Stage 3: review -> ready
    s3 = client.post(f"/api/trips/{trip_id}/advance", json={}, headers=ORIGIN)
    assert s3.status_code == 200
    s3_json = s3.get_json()
    assert s3_json["completed"] is True
    trip_detail = s3_json["trip"]
    assert trip_detail["status"] == "ready"
    assert trip_detail["stage"] is None

    # Server computed total cost (3 items * 900_000 = 2_700_000 > 2_000_000 budget)
    assert trip_detail["computed_total_cost"] == 2_700_000
    assert trip_detail["over_budget"] is True
    assert "vượt ngân sách" in trip_detail["budget_warning"].lower()

    # Verify personal names were never sent to Gemini
    raw_gemini_dump = json.dumps(recorded_gemini_inputs, ensure_ascii=False)
    assert "Minh Quản Trị" not in raw_gemini_dump

    # Verify operational logs never contain allergy strings
    log_text = "\n".join(rec.getMessage() for rec in caplog.records).lower()
    assert "đậu phộng" not in log_text
    assert "tôm biển" not in log_text

    # Verify new web places were saved to SQLite with source=web_search, status=unverified, and verified source_url
    with get_session(engine) as db:
        saved_places = list(db.exec(select(Place)).all())
        assert len(saved_places) >= 1
        for p in saved_places:
            assert p.source == "web_search"
            assert p.status == "unverified"
            assert p.source_url == tavily_url


def test_full_library_skips_tavily_and_excludes_hidden_places(phase3_env):
    app = phase3_env["app"]
    client = app.test_client()
    _login(client, "admin", "AdminPassword2027!")

    # Seed 4 an_uong + 4 tham_quan + 1 luu_tru + 1 hidden place in Lâm Đồng / Đà Lạt
    created_ids: list[int] = []
    for i in range(1, 5):
        r_food = client.post(
            "/api/places",
            json={"name": f"Quán Gia Đình {i}", "province": "Lâm Đồng", "area": "Đà Lạt", "category": "an_uong"},
            headers=ORIGIN,
        )
        assert r_food.status_code == 201
        created_ids.append(r_food.get_json()["place"]["id"])

        r_sight = client.post(
            "/api/places",
            json={"name": f"Điểm Tham Quan {i}", "province": "Lâm Đồng", "area": "Đà Lạt", "category": "tham_quan"},
            headers=ORIGIN,
        )
        assert r_sight.status_code == 201
        created_ids.append(r_sight.get_json()["place"]["id"])

    r_hotel = client.post(
        "/api/places",
        json={"name": "Khách Sạn Ruột Gia Đình", "province": "Lâm Đồng", "area": "Đà Lạt", "category": "luu_tru"},
        headers=ORIGIN,
    )
    assert r_hotel.status_code == 201

    r_hidden = client.post(
        "/api/places",
        json={
            "name": "Địa Điểm Đã Ẩn Không Được Gửi",
            "province": "Lâm Đồng",
            "area": "Đà Lạt",
            "category": "tham_quan",
            "status": "hidden",
        },
        headers=ORIGIN,
    )
    assert r_hidden.status_code == 201

    class ForbiddenTavily:
        def search(self, query: str, *, max_results: int = 5):
            raise AssertionError("Tavily must NOT be called when family library has no gaps!")

    captured_family_names: list[str] = []

    class MockModelFullLib:
        def generate_structured(self, *, system_instruction, data_payload, schema_cls):
            for fp in data_payload.get("family_places", []):
                captured_family_names.append(fp["name"])
            return _make_valid_2day_payload(family_place_id=created_ids[1], web_url=""), "gemini-3.8-flash", 0.9

    app.extensions["search_provider"] = ForbiddenTavily()
    app.extensions["model_provider"] = MockModelFullLib()

    gen_res = client.post(
        "/api/trips/generate",
        json={"destination": "Đà Lạt", "start_date": "2027-06-01", "days": 2, "adults": 3},
        headers=ORIGIN,
    )
    assert gen_res.status_code == 201
    trip_id = gen_res.get_json()["trip_id"]

    for _ in range(3):
        adv = client.post(f"/api/trips/{trip_id}/advance", json={}, headers=ORIGIN)
        assert adv.status_code == 200

    detail = client.get(f"/api/trips/{trip_id}").get_json()["trip"]
    assert detail["status"] == "ready"
    assert detail["ai_meta"]["search_count"] == 0
    assert "Địa Điểm Đã Ẩn Không Được Gửi" not in captured_family_names
    assert detail["items"][0]["place_id"] == created_ids[1]
    assert detail["items"][0]["source"] == "family"
    assert detail["items"][0]["is_unverified"] is False


def test_bad_json_timeout_and_out_of_quota_429_retry_and_recovery(phase3_env):
    app = phase3_env["app"]
    client = app.test_client()
    _login(client, "admin", "AdminPassword2027!")

    tavily_url = "https://lamdong.gov.vn/info"

    class MockSearch:
        def __init__(self):
            self.calls = 0

        def search(self, query: str, *, max_results: int = 5):
            self.calls += 1
            return ([WebSearchHit(title="Info", url=tavily_url, content="OK")], 0.1)

    search_mock = MockSearch()
    app.extensions["search_provider"] = search_mock

    gen_res = client.post(
        "/api/trips/generate",
        json={"destination": "Đà Lạt", "start_date": "2027-07-01", "days": 2, "adults": 2},
        headers=ORIGIN,
    )
    trip_id = gen_res.get_json()["trip_id"]

    # 1. Search stage succeeds once
    assert client.post(f"/api/trips/{trip_id}/advance", json={}, headers=ORIGIN).status_code == 200
    search_calls_after_stage1 = search_mock.calls
    assert search_calls_after_stage1 >= 1

    # 2. Draft fails with persistent Bad JSON (both initial attempt and 1 automatic retry fail)
    class AlwaysBadJsonModel:
        def __init__(self):
            self.calls = 0

        def generate_structured(self, *, system_instruction, data_payload, schema_cls):
            self.calls += 1
            raise ProviderBadOutputError("Dữ liệu JSON từ Gemini không đúng lược đồ yêu cầu.")

    bad_json_model = AlwaysBadJsonModel()
    app.extensions["model_provider"] = bad_json_model
    res_bad = client.post(f"/api/trips/{trip_id}/advance", json={}, headers=ORIGIN)
    assert res_bad.status_code == 502
    assert bad_json_model.calls == 2  # Verified automatic 1x retry happened!
    assert res_bad.get_json()["trip"]["status"] == "failed"
    assert res_bad.get_json()["trip"]["stage"] == "draft"  # Progress from search preserved!

    # 3. Retry Draft -> fails with Timeout
    class TimeoutModel:
        def generate_structured(self, *, system_instruction, data_payload, schema_cls):
            raise ProviderTimeoutError("Cuộc gọi Gemini vượt quá thời gian chờ 120 giây.")

    app.extensions["model_provider"] = TimeoutModel()
    res_timeout = client.post(f"/api/trips/{trip_id}/advance", json={}, headers=ORIGIN)
    assert res_timeout.status_code == 502
    assert "thời gian chờ" in res_timeout.get_json()["error"].lower()
    assert res_timeout.get_json()["trip"]["stage"] == "draft"

    # 4. Retry Draft -> fails with Out of Quota (HTTP 429)
    class Quota429Model:
        def generate_structured(self, *, system_instruction, data_payload, schema_cls):
            raise QuotaExhaustedError("Đã chạm giới hạn hạn mức miễn phí của Gemini API (HTTP 429).")

    app.extensions["model_provider"] = Quota429Model()
    res_429 = client.post(f"/api/trips/{trip_id}/advance", json={}, headers=ORIGIN)
    assert res_429.status_code == 429
    assert "429" in res_429.get_json()["error"]
    assert res_429.get_json()["trip"]["stage"] == "draft"

    # 5. Retry Draft -> first attempt returns overlapping times, automatic 1x retry fixes it!
    class FlakyThenValidModel:
        def __init__(self):
            self.calls = 0

        def generate_structured(self, *, system_instruction, data_payload, schema_cls):
            self.calls += 1
            valid = _make_valid_2day_payload(web_url=tavily_url)
            if self.calls == 1:
                # Introduce an overlapping time error on Day 1 (09:30-11:30 overlaps 11:00-12:30)
                valid.items[1].start_time = "11:00"
                valid.items[1].end_time = "12:30"
            return valid, "gemini-3.8-flash", 0.8

    flaky_model = FlakyThenValidModel()
    app.extensions["model_provider"] = flaky_model

    res_draft_ok = client.post(f"/api/trips/{trip_id}/advance", json={}, headers=ORIGIN)
    assert res_draft_ok.status_code == 200
    assert res_draft_ok.get_json()["next_stage"] == "review"
    assert flaky_model.calls == 2  # Caught overlapping time & retried once!

    # 6. Review stage completes -> search was NEVER re-executed!
    res_review_ok = client.post(f"/api/trips/{trip_id}/advance", json={}, headers=ORIGIN)
    assert res_review_ok.status_code == 200
    assert res_review_ok.get_json()["completed"] is True
    assert search_mock.calls == search_calls_after_stage1


def test_collaborative_trip_editing_permissions_reorder_last_group_and_version_409(phase3_env):
    app = phase3_env["app"]
    admin_client = app.test_client()
    _login(admin_client, "admin", "AdminPassword2027!")

    # Create two family members: "minh" (trip creator) and "colan" (collaborator)
    for uname, dname in (("minh", "Anh Minh"), ("colan", "Cô Lan")):
        r = admin_client.post(
            "/api/admin/users",
            json={"username": uname, "display_name": dname, "password": "FamilyPassword2027!", "role": "member"},
            headers=ORIGIN,
        )
        assert r.status_code == 201

    minh_client = app.test_client()
    colan_client = app.test_client()
    _login(minh_client, "minh", "FamilyPassword2027!")
    _login(colan_client, "colan", "FamilyPassword2027!")

    app.extensions["search_provider"] = type(
        "S", (), {"search": lambda self, q, max_results=5: ([WebSearchHit(title="T", url="https://ex.com/a", content="C")], 0.1)}
    )()
    app.extensions["model_provider"] = type(
        "M", (), {"generate_structured": lambda self, **kw: (_make_valid_2day_payload(web_url="https://ex.com/a"), "gemini-3.8-flash", 0.5)}
    )()

    # Minh generates a trip with specific family group settings
    gen = minh_client.post(
        "/api/trips/generate",
        json={
            "destination": "Đà Lạt",
            "start_date": "2027-08-15",
            "days": 2,
            "adults": 4,
            "children": 2,
            "children_ages": [3, 7],
            "elderly": 2,
            "avoid_climbing": True,
            "allergies": "dị ứng hải sản có vỏ",
        },
        headers=ORIGIN,
    )
    assert gen.status_code == 201
    trip_id = gen.get_json()["trip_id"]
    for _ in range(3):
        assert minh_client.post(f"/api/trips/{trip_id}/advance", json={}, headers=ORIGIN).status_code == 200

    # Verify "reuse the group from the last trip" endpoint
    last_grp = colan_client.get("/api/trips/last-group").get_json()
    assert last_grp["has_last_group"] is True
    assert last_grp["group"]["adults"] == 4
    assert last_grp["group"]["children_ages"] == [3, 7]
    assert last_grp["group"]["elderly"] == 2
    assert last_grp["group"]["avoid_climbing"] is True
    assert last_grp["group"]["allergies"] == "dị ứng hải sản có vỏ"

    # Cô Lan CAN view, edit trip title, add item, reorder item, and edit items
    assert colan_client.patch(
        f"/api/trips/{trip_id}",
        json={"title": "Đà Lạt đại gia đình tháng 8"},
        headers=ORIGIN,
    ).status_code == 200

    detail = colan_client.get(f"/api/trips/{trip_id}").get_json()["trip"]
    assert detail["can_delete"] is False
    day1_items = [it for it in detail["items"] if it["day_number"] == 1]
    first_item = day1_items[0]
    second_item = day1_items[1]

    # Two-device optimistic locking test on `first_item` (version=1):
    # 1. Minh edits cost_total using version=1 -> succeeds, bumps version to 2
    minh_edit = minh_client.patch(
        f"/api/trip-items/{first_item['id']}",
        json={"version": 1, "cost_total": 555_000, "notes": "Minh đã đặt vé trước"},
        headers=ORIGIN,
    )
    assert minh_edit.status_code == 200
    assert minh_edit.get_json()["item"]["version"] == 2

    # 2. Cô Lan tries to save an edit using stale version=1 -> MUST return 409 + latest_item!
    colan_stale_edit = colan_client.patch(
        f"/api/trip-items/{first_item['id']}",
        json={"version": 1, "cost_total": 100_000, "notes": "Ghi đè cũ"},
        headers=ORIGIN,
    )
    assert colan_stale_edit.status_code == 409
    conflict_body = colan_stale_edit.get_json()
    assert conflict_body["latest_item"]["version"] == 2
    assert conflict_body["latest_item"]["cost_total"] == 555_000
    assert conflict_body["latest_item"]["notes"] == "Minh đã đặt vé trước"

    # 3. Missing version field -> 400
    assert (
        colan_client.patch(
            f"/api/trip-items/{first_item['id']}",
            json={"notes": "Thiếu version"},
            headers=ORIGIN,
        ).status_code
        == 400
    )

    # Reorder: move second_item UP -> becomes first in Day 1
    reorder_res = colan_client.post(
        f"/api/trip-items/{second_item['id']}/reorder",
        json={"direction": "up"},
        headers=ORIGIN,
    )
    assert reorder_res.status_code == 200
    reordered_day1 = [it for it in reorder_res.get_json()["trip"]["items"] if it["day_number"] == 1]
    assert reordered_day1[0]["id"] == second_item["id"]

    # Add manual item & delete item
    add_item_res = colan_client.post(
        f"/api/trips/{trip_id}/items",
        json={
            "day_number": 1,
            "start_time": "19:30",
            "end_time": "20:30",
            "place_name": "Uống sữa đậu nành nóng",
            "category": "an_uong",
            "cost_total": 120_000,
        },
        headers=ORIGIN,
    )
    assert add_item_res.status_code == 201
    added_id = add_item_res.get_json()["item"]["id"]

    del_item_res = colan_client.delete(f"/api/trip-items/{added_id}", headers=ORIGIN)
    assert del_item_res.status_code == 200
    assert del_item_res.get_json()["deleted_item"]["place_name"] == "Uống sữa đậu nành nóng"

    # Cô Lan (not creator, not admin) CANNOT delete Minh's trip -> 403
    assert colan_client.delete(f"/api/trips/{trip_id}", headers=ORIGIN).status_code == 403

    # Minh (creator) CAN delete own trip -> 200
    assert minh_client.delete(f"/api/trips/{trip_id}", headers=ORIGIN).status_code == 200
    assert minh_client.get(f"/api/trips/{trip_id}").status_code == 404
