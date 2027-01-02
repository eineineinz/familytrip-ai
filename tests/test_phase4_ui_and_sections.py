"""Phase 4 tests: UI security/static assets, schema v1->v2 migration, 3-section trip structure, checklist & backup promote."""

from __future__ import annotations

from pathlib import Path
import re

import pytest

from familytrip import create_app
from familytrip.ai_providers import WebSearchHit
from familytrip.db import build_engine
from familytrip.migrations import MIGRATIONS, apply_migrations, get_user_version
from familytrip.seed_admin import ensure_admin_user, prune_other_users
from familytrip.trips_schemas import (
    GeneratedExtraPlaceItem,
    GeneratedItineraryPayload,
    GeneratedTripItem,
    GeneratedWebPlace,
)

PROJECT_ROOT = Path(__file__).resolve().parents[1]
ORIGIN = {"Origin": "http://localhost"}


@pytest.fixture()
def phase4_env(tmp_path: Path):
    db_file = tmp_path / "phase4.db"
    backup_dir = tmp_path / "backups"
    app = create_app(
        {
            "DB_PATH": str(db_file),
            "BACKUP_DIR": str(backup_dir),
            "SQLITE_JOURNAL_MODE": "WAL",
            "FLASK_SECRET_KEY": "f" * 64,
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


def _strip_js_comments(src: str) -> str:
    """Remove // line comments and /* */ block comments before scanning for unsafe DOM APIs."""
    no_block = re.sub(r"/\*[\s\S]*?\*/", "", src)
    return re.sub(r"//[^\n]*", "", no_block)


def test_frontend_static_assets_no_cdn_and_zero_innerhtml(phase4_env):
    """Verify compiled Tailwind CSS, self-hosted fonts, PWA manifest, no CDN, and zero innerHTML."""
    client = phase4_env["app"].test_client()

    home_res = client.get("/")
    assert home_res.status_code == 200
    html = home_res.get_data(as_text=True)
    assert 'lang="vi"' in html
    assert 'rel="preload"' in html
    assert "/static/fonts/google-sans-vietnamese-1.woff2" in html
    assert "/static/css/app.css" in html
    assert "/static/fonts/fonts.css" in html
    assert "/static/manifest.webmanifest" in html
    assert "cdn.tailwindcss.com" not in html
    assert "fonts.googleapis.com" not in html
    assert "innerHTML" not in html

    for asset_url in (
        "/static/css/app.css",
        "/static/fonts/fonts.css",
        "/static/manifest.webmanifest",
        "/static/icon.svg",
    ):
        res = client.get(asset_url)
        assert res.status_code == 200, f"Asset failed: {asset_url}"
        assert len(res.data) > 100
        res.close()

    js_dir = PROJECT_ROOT / "familytrip" / "static" / "js"
    js_files = sorted(js_dir.glob("*.js"))
    assert len(js_files) >= 6

    forbidden_dom_sinks = ("innerHTML", "outerHTML", "insertAdjacentHTML", "document.write")
    for js_file in js_files:
        code = _strip_js_comments(js_file.read_text(encoding="utf-8"))
        for sink in forbidden_dom_sinks:
            assert sink not in code, f"Unsafe DOM sink '{sink}' found in {js_file.name}"


def test_forward_migration_v1_to_v2_preserves_existing_trip_items(tmp_path: Path):
    """Verify upgrading a v1 database to v2 preserves existing trip_items as timeline items."""
    db_file = tmp_path / "legacy_v1.db"
    engine = build_engine(db_file, "WAL")
    try:
        v1_only = [step for step in MIGRATIONS if step[0] == 1]
        assert apply_migrations(engine, steps=v1_only) == 1
        assert get_user_version(engine) == 1

        raw_conn = engine.raw_connection()
        try:
            cur = raw_conn.driver_connection.cursor()
            cur.execute(
                """
                INSERT INTO trips (title, province, start_date, days, created_at, updated_at)
                VALUES ('Chuyến Đà Lạt cũ', 'Lâm Đồng', '2026-08-01', 2, '2026-07-01T00:00:00+07:00', '2026-07-01T00:00:00+07:00');
                """
            )
            trip_id = cur.lastrowid
            cur.execute(
                """
                INSERT INTO trip_items (trip_id, day_number, start_time, end_time, place_name, category, source, sort_order, version, updated_at)
                VALUES (?, 1, '09:00', '11:00', 'Hồ Xuân Hương', 'tham_quan', 'manual', 10, 1, '2026-07-01T00:00:00+07:00');
                """,
                (trip_id,),
            )
            raw_conn.driver_connection.commit()
        finally:
            raw_conn.close()

        # Now apply full migrations -> upgrades to v2 non-destructively
        assert apply_migrations(engine) == 2
        assert get_user_version(engine) == 2

        raw_conn2 = engine.raw_connection()
        try:
            row = raw_conn2.driver_connection.execute(
                "SELECT place_name, item_section, is_checked FROM trip_items;"
            ).fetchone()
            assert row is not None
            assert row[0] == "Hồ Xuân Hương"
            assert row[1] == "timeline"
            assert int(row[2]) == 0
        finally:
            raw_conn2.close()
    finally:
        engine.dispose()


def test_three_section_trip_checklist_and_backup_promote_swap(phase4_env):
    """Verify isolated meal slots + food_list + backup_items, checkbox toggle, and backup promote/swap."""
    app = phase4_env["app"]
    client = app.test_client()

    login_res = client.post(
        "/api/auth/login",
        json={"username": "admin", "password": "AdminPassword2027!"},
        headers=ORIGIN,
    )
    assert login_res.status_code == 200

    web_url = "https://vnexpress.net/cam-nang-du-lich-da-lat-2026.html"

    class FakeSearch:
        def search(self, query: str, *, max_results: int = 4):
            return (
                [
                    WebSearchHit(
                        title="Cẩm nang Đà Lạt",
                        url=web_url,
                        content="Điểm tham quan, quán ăn và cà phê Đà Lạt.",
                    )
                ],
                0.05,
            )

    class FakePlanner:
        def generate_structured(self, *, system_instruction, data_payload, schema_cls):
            payload = GeneratedItineraryPayload(
                title="Đà Lạt 2 ngày tách quán ăn & dự phòng",
                items=[
                    GeneratedTripItem(
                        day_number=1,
                        start_time="09:30",
                        end_time="11:30",
                        family_place_id=0,
                        place_name="Đồi chè Cầu Đất",
                        address="Cầu Đất, Đà Lạt",
                        category="tham_quan",
                        cost_total=200_000,
                        notes="Đi buổi sáng trời nắng đẹp.",
                        travel_note="Cách trung tâm 22 km.",
                        source="web_search",
                        source_url=web_url,
                    ),
                    GeneratedTripItem(
                        day_number=1,
                        start_time="11:30",
                        end_time="13:00",
                        family_place_id=0,
                        place_name="Khung giờ ăn trưa",
                        address="",
                        category="an_uong",
                        cost_total=400_000,
                        notes="Chọn tự do 1 quán trong danh sách Ăn uống & Cà phê.",
                        travel_note="Khu trung tâm.",
                        source="manual",
                        source_url="",
                    ),
                    GeneratedTripItem(
                        day_number=1,
                        start_time="15:00",
                        end_time="16:30",
                        family_place_id=0,
                        place_name="Khung giờ cà phê chiều",
                        address="",
                        category="an_uong",
                        cost_total=200_000,
                        notes="Chọn quán cà phê hợp tâm trạng.",
                        travel_note="Quanh đồi thông.",
                        source="manual",
                        source_url="",
                    ),
                    GeneratedTripItem(
                        day_number=2,
                        start_time="09:00",
                        end_time="11:00",
                        family_place_id=0,
                        place_name="Dinh III Bảo Đại",
                        address="1 Triệu Việt Vương, Đà Lạt",
                        category="tham_quan",
                        cost_total=160_000,
                        notes="Khuôn viên mát mẻ.",
                        travel_note="Cách chợ 2.5 km.",
                        source="web_search",
                        source_url=web_url,
                    ),
                    GeneratedTripItem(
                        day_number=2,
                        start_time="11:30",
                        end_time="13:00",
                        family_place_id=0,
                        place_name="Khung giờ ăn trưa ngày về",
                        address="",
                        category="an_uong",
                        cost_total=350_000,
                        notes="Chọn quán ăn thuận đường ra đèo Prenn.",
                        travel_note="Trung tâm Đà Lạt.",
                        source="manual",
                        source_url="",
                    ),
                ],
                food_places=[
                    GeneratedExtraPlaceItem(
                        family_place_id=0,
                        place_name="Bánh căn Nhà Chung",
                        address="13 Nhà Chung, Đà Lạt",
                        category="an_uong",
                        cost_total=240_000,
                        notes="Ăn sáng hoặc xế nhẹ.",
                        travel_note="Ăn sáng · Khu trung tâm",
                        source="web_search",
                        source_url=web_url,
                    ),
                    GeneratedExtraPlaceItem(
                        family_place_id=0,
                        place_name="Tiệm cà phê Túi Mơ To",
                        address="Hẻm 31 Sào Nam, Đà Lạt",
                        category="an_uong",
                        cost_total=220_000,
                        notes="View nhà lồng cúc họa mi.",
                        travel_note="Cà phê · Trại Mát",
                        source="web_search",
                        source_url=web_url,
                    ),
                ],
                backup_places=[
                    GeneratedExtraPlaceItem(
                        family_place_id=0,
                        place_name="Bảo tàng Lâm Đồng",
                        address="4 Hùng Vương, Đà Lạt",
                        category="tham_quan",
                        cost_total=100_000,
                        notes="Dự phòng trong nhà khi Cầu Đất mưa lớn.",
                        travel_note="Khu Hùng Vương",
                        source="web_search",
                        source_url=web_url,
                    )
                ],
                new_web_places=[
                    GeneratedWebPlace(
                        name="Đồi chè Cầu Đất",
                        area="Đà Lạt",
                        address="Cầu Đất, Đà Lạt",
                        category="tham_quan",
                        cost_per_person=50_000,
                        opening_hours="07:00 - 17:00",
                        notes="Đồi chè thoáng đãng.",
                        source_url=web_url,
                    ),
                    GeneratedWebPlace(
                        name="Dinh III Bảo Đại",
                        area="Đà Lạt",
                        address="1 Triệu Việt Vương, Đà Lạt",
                        category="tham_quan",
                        cost_per_person=40_000,
                        opening_hours="07:00 - 17:30",
                        notes="Tham quan nhẹ nhàng.",
                        source_url=web_url,
                    ),
                    GeneratedWebPlace(
                        name="Bánh căn Nhà Chung",
                        area="Đà Lạt",
                        address="13 Nhà Chung, Đà Lạt",
                        category="an_uong",
                        cost_per_person=60_000,
                        opening_hours="06:30 - 11:30",
                        notes="Bánh căn nóng.",
                        source_url=web_url,
                    ),
                    GeneratedWebPlace(
                        name="Tiệm cà phê Túi Mơ To",
                        area="Đà Lạt",
                        address="Hẻm 31 Sào Nam, Đà Lạt",
                        category="an_uong",
                        cost_per_person=55_000,
                        opening_hours="07:45 - 21:30",
                        notes="Quán cà phê vườn.",
                        source_url=web_url,
                    ),
                    GeneratedWebPlace(
                        name="Bảo tàng Lâm Đồng",
                        area="Đà Lạt",
                        address="4 Hùng Vương, Đà Lạt",
                        category="tham_quan",
                        cost_per_person=25_000,
                        opening_hours="07:30 - 16:30",
                        notes="Trong nhà, hợp ngày mưa.",
                        source_url=web_url,
                    ),
                ],
                warnings=[],
            )
            return payload, "fake-gemini", 0.05

    app.extensions["search_provider"] = FakeSearch()
    app.extensions["model_provider"] = FakePlanner()

    gen_res = client.post(
        "/api/trips/generate",
        json={
            "destination": "Đà Lạt",
            "start_date": "2027-02-10",
            "days": 2,
            "arrival_time": "09:00",
            "departure_time": "17:00",
            "adults": 4,
        },
        headers=ORIGIN,
    )
    assert gen_res.status_code == 201
    trip_id = gen_res.get_json()["trip_id"]

    # Advance 3 synchronous steps: search -> draft -> review
    for _ in range(3):
        adv = client.post(f"/api/trips/{trip_id}/advance", json={}, headers=ORIGIN)
        assert adv.status_code == 200

    trip_data = client.get(f"/api/trips/{trip_id}").get_json()["trip"]
    assert trip_data["status"] == "ready"
    assert len(trip_data["items"]) == 5
    assert len(trip_data["food_items"]) == 2
    assert len(trip_data["backup_items"]) == 1

    # Verify meal slots are flagged with is_meal_slot=True and computed_total_cost sums timeline only
    meal_slots = [it for it in trip_data["items"] if it["is_meal_slot"]]
    assert len(meal_slots) == 3
    assert trip_data["computed_total_cost"] == (200_000 + 400_000 + 200_000 + 160_000 + 350_000)

    # Toggle checklist checkbox on a food_list item
    food_id = trip_data["food_items"][0]["id"]
    chk_res = client.patch(
        f"/api/trip-items/{food_id}/check",
        json={"is_checked": True},
        headers=ORIGIN,
    )
    assert chk_res.status_code == 200
    assert chk_res.get_json()["item"]["is_checked"] is True

    # Promote backup item onto Day 1, swapping out "Đồi chè Cầu Đất" (which had rainy weather)
    primary_spot = next(it for it in trip_data["items"] if it["place_name"] == "Đồi chè Cầu Đất")
    backup_spot = trip_data["backup_items"][0]

    prom_res = client.post(
        f"/api/trip-items/{backup_spot['id']}/promote",
        json={
            "day_number": 1,
            "start_time": "09:30",
            "end_time": "11:30",
            "replace_item_id": primary_spot["id"],
        },
        headers=ORIGIN,
    )
    assert prom_res.status_code == 200
    updated_trip = prom_res.get_json()["trip"]

    timeline_names = [it["place_name"] for it in updated_trip["items"] if it["day_number"] == 1]
    backup_names = [it["place_name"] for it in updated_trip["backup_items"]]

    assert "Bảo tàng Lâm Đồng" in timeline_names
    assert "Đồi chè Cầu Đất" not in timeline_names
    assert "Đồi chè Cầu Đất" in backup_names


def test_self_register_with_only_username_and_password_and_login(phase4_env):
    """Verify POST /api/auth/register works with only username and password and logs in immediately."""
    client = phase4_env["app"].test_client()

    # Short password rejected
    bad_pw = client.post(
        "/api/auth/register",
        json={"username": "minh_tre", "password": "123"},
        headers=ORIGIN,
    )
    assert bad_pw.status_code == 400

    # Valid registration with ONLY username + password -> 201 and active session cookie
    reg_res = client.post(
        "/api/auth/register",
        json={"username": "Minh_Tre", "password": "UserPass2027!"},
        headers=ORIGIN,
    )
    assert reg_res.status_code == 201
    reg_user = reg_res.get_json()["user"]
    assert reg_user["username"] == "minh_tre"
    assert reg_user["display_name"] == "minh_tre"
    assert reg_user["role"] == "member"

    me_res = client.get("/api/auth/me")
    assert me_res.status_code == 200
    assert me_res.get_json()["user"]["username"] == "minh_tre"

    # Duplicate username rejected with 409
    dup_res = client.post(
        "/api/auth/register",
        json={"username": "minh_tre", "password": "AnotherPass2027!"},
        headers=ORIGIN,
    )
    assert dup_res.status_code == 409

    # Logout and sign back in with username + password
    assert client.post("/api/auth/logout", json={}, headers=ORIGIN).status_code == 200
    assert client.get("/api/auth/me").status_code == 401

    login_res = client.post(
        "/api/auth/login",
        json={"username": "minh_tre", "password": "UserPass2027!"},
        headers=ORIGIN,
    )
    assert login_res.status_code == 200
    assert login_res.get_json()["user"]["username"] == "minh_tre"


def test_zero_en_or_em_dashes_across_web_application():
    """Enforce user rule: zero en-dash (\\u2013) or em-dash (\\u2014) anywhere in familytrip/."""
    app_root = PROJECT_ROOT / "familytrip"
    checked_exts = {".py", ".html", ".css", ".js", ".json", ".webmanifest"}
    offenders = []
    for path in sorted(app_root.rglob("*")):
        if not path.is_file() or path.suffix not in checked_exts or path.name == "app.css":
            continue
        content = path.read_text(encoding="utf-8")
        if "\u2013" in content or "\u2014" in content:
            offenders.append(str(path.relative_to(PROJECT_ROOT)))
    assert offenders == [], f"Found forbidden en/em dash in: {offenders}"


def test_chronological_insert_time_slot_reorder_and_undo_restore(phase4_env):
    """Verify timeline inserts sort by start_time, reorder swaps clock slots, and Undo restores source & sort_order."""
    client = phase4_env["app"].test_client()
    assert (
        client.post(
            "/api/auth/login",
            json={"username": "admin", "password": "AdminPassword2027!"},
            headers=ORIGIN,
        ).status_code
        == 200
    )

    create_res = client.post(
        "/api/trips/generate",
        json={
            "destination": "Đà Lạt",
            "start_date": "2027-03-10",
            "days": 2,
            "adults": 2,
        },
        headers=ORIGIN,
    )
    assert create_res.status_code == 201
    trip_id = create_res.get_json()["trip_id"]

    # Add 10:00 stop first, then 08:00 stop -> 08:00 must sort before 10:00 automatically
    r1 = client.post(
        f"/api/trips/{trip_id}/items",
        json={
            "item_section": "timeline",
            "day_number": 1,
            "start_time": "10:00",
            "end_time": "11:30",
            "place_name": "Vườn hoa thành phố",
            "category": "tham_quan",
        },
        headers=ORIGIN,
    )
    assert r1.status_code == 201

    r2 = client.post(
        f"/api/trips/{trip_id}/items",
        json={
            "item_section": "timeline",
            "day_number": 1,
            "start_time": "08:00",
            "end_time": "09:30",
            "place_name": "Đồi chè Cầu Đất",
            "category": "tham_quan",
        },
        headers=ORIGIN,
    )
    assert r2.status_code == 201
    items = client.get(f"/api/trips/{trip_id}").get_json()["trip"]["items"]
    assert [it["place_name"] for it in items] == ["Đồi chè Cầu Đất", "Vườn hoa thành phố"]

    # Reorder second item ("Vườn hoa thành phố") up -> places swap positions AND clock slots remain chronological
    second_id = items[1]["id"]
    reorder_res = client.post(
        f"/api/trip-items/{second_id}/reorder",
        json={"direction": "up"},
        headers=ORIGIN,
    )
    assert reorder_res.status_code == 200
    reordered = client.get(f"/api/trips/{trip_id}").get_json()["trip"]["items"]
    assert [it["place_name"] for it in reordered] == ["Vườn hoa thành phố", "Đồi chè Cầu Đất"]
    assert reordered[0]["start_time"] == "08:00"
    assert reordered[1]["start_time"] == "10:00"

    # Simulate Undo restoration with explicit sort_order and source="web_search"
    undo_res = client.post(
        f"/api/trips/{trip_id}/items",
        json={
            "item_section": "food_list",
            "day_number": 1,
            "place_name": "Bánh ướt lòng gà Trang",
            "category": "an_uong",
            "source": "web_search",
            "sort_order": 5,
        },
        headers=ORIGIN,
    )
    assert undo_res.status_code == 201
    restored = undo_res.get_json()["item"]
    assert restored["source"] == "web_search"
    assert restored["sort_order"] == 5


def test_seed_admin_reset_and_prune_other_users_preserves_trips(phase4_env):
    """Verify resetting admin password and pruning all other users keeps existing trips intact."""
    app = phase4_env["app"]
    engine = phase4_env["engine"]
    client = app.test_client()

    reg = client.post(
        "/api/auth/register",
        json={"username": "other_member", "password": "MemberUnitPass2027!"},
        headers=ORIGIN,
    )
    assert reg.status_code == 201

    trip_res = client.post(
        "/api/trips/generate",
        json={
            "destination": "Đà Lạt",
            "start_date": "2027-04-10",
            "days": 2,
            "adults": 2,
        },
        headers=ORIGIN,
    )
    assert trip_res.status_code == 201
    created_trip_id = trip_res.get_json()["trip_id"]
    client.post("/api/auth/logout", json={}, headers=ORIGIN)

    admin_user, _ = ensure_admin_user(
        engine,
        username="admin",
        display_name="admin",
        password="NewAdminUnitPass2027!",
        reset_password=True,
    )
    assert admin_user.id is not None
    pruned = prune_other_users(engine, keep_user_id=admin_user.id)
    assert pruned == 1

    # Deleted user can no longer log in
    assert (
        client.post(
            "/api/auth/login",
            json={"username": "other_member", "password": "MemberUnitPass2027!"},
            headers=ORIGIN,
        ).status_code
        == 401
    )

    # Only admin logs in with the new password, and the family trip is still preserved
    assert (
        client.post(
            "/api/auth/login",
            json={"username": "admin", "password": "NewAdminUnitPass2027!"},
            headers=ORIGIN,
        ).status_code
        == 200
    )
    users_list = client.get("/api/admin/users").get_json()["users"]
    assert [u["username"] for u in users_list] == ["admin"]
    assert client.get(f"/api/trips/{created_trip_id}").status_code == 200
