"""Comprehensive Phase 2 tests: permissions, login lock, diacritic search, duplicates, and backup/restore."""

from __future__ import annotations

from datetime import datetime, timedelta
from pathlib import Path

import pytest
from sqlmodel import select

from familytrip import create_app
from familytrip.backup import list_backup_files, restore_sqlite_backup
from familytrip.db import get_session
from familytrip.models import Place, Trip, TripItem
from familytrip.restore_backup import main as restore_cli_main
from familytrip.seed_admin import ensure_admin_user
from familytrip.text_utils import VN_TZ, normalize_text

ORIGIN_HEADERS = {"Origin": "http://localhost"}


@pytest.fixture()
def phase2_env(tmp_path: Path):
    """Provision an isolated Flask app, SQLite DB, backup dir, controllable clock, and seeded admin."""
    db_file = tmp_path / "data" / "travel.db"
    backup_dir = tmp_path / "backups"
    current_dt = [datetime(2027, 1, 10, 9, 0, 0, tzinfo=VN_TZ)]

    app = create_app(
        {
            "DB_PATH": str(db_file),
            "BACKUP_DIR": str(backup_dir),
            "SQLITE_JOURNAL_MODE": "WAL",
            "FLASK_SECRET_KEY": "c" * 64,
            "APP_ENV": "development",
        }
    )
    app.extensions["clock"] = lambda: current_dt[0]

    engine = app.extensions["db_engine"]
    admin_user, _ = ensure_admin_user(
        engine,
        username="admin",
        display_name="Minh Quản Trị",
        password="AdminPassword2027!",
    )

    yield {
        "app": app,
        "engine": engine,
        "db_file": db_file,
        "backup_dir": backup_dir,
        "clock_ref": current_dt,
        "admin_id": admin_user.id,
    }

    engine.dispose()


def _login(client, username: str, password: str):
    return client.post(
        "/api/auth/login",
        json={"username": username, "password": password},
        headers=ORIGIN_HEADERS,
    )


def test_session_cookie_flags_and_origin_enforcement(tmp_path: Path):
    prod_app = create_app(
        {
            "DB_PATH": str(tmp_path / "prod.db"),
            "BACKUP_DIR": str(tmp_path / "prod_backups"),
            "SQLITE_JOURNAL_MODE": "DELETE",
            "FLASK_SECRET_KEY": "d" * 64,
            "APP_ENV": "production",
        }
    )
    engine = prod_app.extensions["db_engine"]
    try:
        ensure_admin_user(engine, username="admin", display_name="Admin", password="AdminPassword2027!")
        client = prod_app.test_client()

        # Missing Origin on write -> 403
        assert client.post("/api/auth/login", json={"username": "admin", "password": "AdminPassword2027!"}).status_code == 403
        # Foreign Origin on write -> 403
        assert (
            client.post(
                "/api/auth/login",
                json={"username": "admin", "password": "AdminPassword2027!"},
                headers={"Origin": "https://evil.example.org"},
            ).status_code
            == 403
        )

        # Valid HTTPS same-origin login in production sets HttpOnly, SameSite=Lax, Secure, 30-day cookie
        res = client.post(
            "/api/auth/login",
            base_url="https://einz.pythonanywhere.com",
            json={"username": "admin", "password": "AdminPassword2027!"},
            headers={"Origin": "https://einz.pythonanywhere.com"},
        )
        assert res.status_code == 200
        set_cookie = res.headers.get("Set-Cookie", "")
        assert "HttpOnly" in set_cookie
        assert "SameSite=Lax" in set_cookie
        assert "Secure" in set_cookie
        assert "Expires=" in set_cookie
        # Verify permanent session lifetime is configured to 30 days
        assert prod_app.config["PERMANENT_SESSION_LIFETIME"] == timedelta(days=30)
    finally:
        engine.dispose()


def test_login_lockout_after_5_failed_attempts_and_unlock_after_15_minutes(phase2_env):
    app = phase2_env["app"]
    clock_ref = phase2_env["clock_ref"]
    client = app.test_client()

    # 5 failed logins within 15 minutes -> 401 each
    for _ in range(5):
        r = _login(client, "admin", "WrongPassword123")
        assert r.status_code == 401

    # 6th attempt within 15 minutes MUST be locked (429) even with the CORRECT password
    locked_res = _login(client, "admin", "AdminPassword2027!")
    assert locked_res.status_code == 429
    assert "tạm khóa" in locked_res.get_json()["error"].lower()

    # Advance 10 minutes (still within 15-minute window) -> still locked
    clock_ref[0] = clock_ref[0] + timedelta(minutes=10)
    assert _login(client, "admin", "AdminPassword2027!").status_code == 429

    # Advance past 15 minutes total (16 minutes) -> lock expires automatically
    clock_ref[0] = clock_ref[0] + timedelta(minutes=6)
    unlocked_res = _login(client, "admin", "AdminPassword2027!")
    assert unlocked_res.status_code == 200
    assert unlocked_res.get_json()["user"]["username"] == "admin"


def test_permissions_member_vs_admin_and_deleting_user_keeps_trips(phase2_env):
    app = phase2_env["app"]
    engine = phase2_env["engine"]
    admin_id = phase2_env["admin_id"]

    anon_client = app.test_client()
    assert anon_client.get("/api/auth/me").status_code == 401
    assert anon_client.get("/api/places").status_code == 401
    assert anon_client.get("/api/admin/users").status_code == 401
    assert anon_client.get("/api/admin/backup").status_code == 401

    admin_client = app.test_client()
    assert _login(admin_client, "admin", "AdminPassword2027!").status_code == 200

    # Admin creates a member account ("colan")
    create_member_res = admin_client.post(
        "/api/admin/users",
        json={
            "username": "colan",
            "display_name": "Cô Lan",
            "password": "CoLanPassword2027!",
            "role": "member",
        },
        headers=ORIGIN_HEADERS,
    )
    assert create_member_res.status_code == 201
    member_data = create_member_res.get_json()["user"]
    assert "password_hash" not in member_data
    member_id = member_data["id"]

    # Duplicate username returns 409
    dup_user_res = admin_client.post(
        "/api/admin/users",
        json={
            "username": "COLAN",
            "display_name": "Cô Lan 2",
            "password": "CoLanPassword2027!",
            "role": "member",
        },
        headers=ORIGIN_HEADERS,
    )
    assert dup_user_res.status_code == 409

    # Member logs in on two simulated devices
    member_client = app.test_client()
    member_other_device = app.test_client()
    assert _login(member_client, "colan", "CoLanPassword2027!").status_code == 200
    assert _login(member_other_device, "colan", "CoLanPassword2027!").status_code == 200

    # Member changes own password -> current device stays logged in, other device invalidated
    change_pw_res = member_client.post(
        "/api/auth/change-password",
        json={
            "current_password": "CoLanPassword2027!",
            "new_password": "CoLanNewPassword99!",
        },
        headers=ORIGIN_HEADERS,
    )
    assert change_pw_res.status_code == 200
    assert member_client.get("/api/auth/me").status_code == 200
    assert member_other_device.get("/api/auth/me").status_code == 401

    # Member CAN quick-add (only name + province) and edit a place
    add_place_res = member_client.post(
        "/api/places",
        json={"name": "Quán Bánh Căn Cô Chín", "province": "Lâm Đồng"},
        headers=ORIGIN_HEADERS,
    )
    assert add_place_res.status_code == 201
    place_json = add_place_res.get_json()["place"]
    place_id = place_json["id"]
    assert "created_by" not in place_json
    assert "user_id" not in place_json

    edit_place_res = member_client.patch(
        f"/api/places/{place_id}",
        json={"area": "Đà Lạt", "cost_per_person": 55000, "elderly_friendly": True},
        headers=ORIGIN_HEADERS,
    )
    assert edit_place_res.status_code == 200
    assert edit_place_res.get_json()["place"]["cost_per_person"] == 55000

    # Member CANNOT delete places, manage accounts, or download backups (403)
    assert member_client.delete(f"/api/places/{place_id}", headers=ORIGIN_HEADERS).status_code == 403
    assert member_client.get("/api/admin/users").status_code == 403
    assert (
        member_client.post(
            "/api/admin/users",
            json={"username": "x123", "display_name": "X", "password": "Password123!"},
            headers=ORIGIN_HEADERS,
        ).status_code
        == 403
    )
    assert member_client.delete(f"/api/admin/users/{admin_id}", headers=ORIGIN_HEADERS).status_code == 403
    assert member_client.get("/api/admin/backup").status_code == 403

    # Admin cannot self-delete, self-deactivate, or self-demote
    assert admin_client.delete(f"/api/admin/users/{admin_id}", headers=ORIGIN_HEADERS).status_code == 400
    assert (
        admin_client.patch(
            f"/api/admin/users/{admin_id}",
            json={"is_active": False},
            headers=ORIGIN_HEADERS,
        ).status_code
        == 400
    )
    assert (
        admin_client.patch(
            f"/api/admin/users/{admin_id}",
            json={"role": "member"},
            headers=ORIGIN_HEADERS,
        ).status_code
        == 400
    )

    # Create a trip authored by member "colan", then have admin delete "colan" -> trip MUST survive
    with get_session(engine) as db:
        trip = Trip(
            title="Chuyến Đà Lạt của Cô Lan",
            province="Lâm Đồng",
            area="Đà Lạt",
            start_date="2027-03-15",
            days=3,
            status="ready",
            stage=None,
            created_by=member_id,
        )
        db.add(trip)
        db.commit()
        db.refresh(trip)
        trip_id = trip.id

    del_member_res = admin_client.delete(f"/api/admin/users/{member_id}", headers=ORIGIN_HEADERS)
    assert del_member_res.status_code == 200
    # Deleted member's active cookie is immediately invalidated
    assert member_client.get("/api/auth/me").status_code == 401

    with get_session(engine) as db:
        surviving_trip = db.get(Trip, trip_id)
        assert surviving_trip is not None
        assert surviving_trip.title == "Chuyến Đà Lạt của Cô Lan"
        assert surviving_trip.created_by is None

    # Admin CAN delete the place
    assert admin_client.delete(f"/api/places/{place_id}", headers=ORIGIN_HEADERS).status_code == 200
    assert admin_client.get(f"/api/places/{place_id}").status_code == 404


def test_place_library_diacritic_search_filters_duplicates_and_url_safety(phase2_env):
    app = phase2_env["app"]
    client = app.test_client()
    assert _login(client, "admin", "AdminPassword2027!").status_code == 200

    # Reject non-http/https reference_url
    bad_url_res = client.post(
        "/api/places",
        json={
            "name": "Quán Ăn Thử",
            "province": "Hà Nội",
            "reference_url": "javascript:alert(1)",
        },
        headers=ORIGIN_HEADERS,
    )
    assert bad_url_res.status_code == 400

    # Reject unknown province outside 34 canonical provinces
    bad_prov_res = client.post(
        "/api/places",
        json={"name": "Quán Ăn Thử", "province": "Tỉnh Không Tồn Tại"},
        headers=ORIGIN_HEADERS,
    )
    assert bad_prov_res.status_code == 400

    # Seed diverse places
    p_dalat = client.post(
        "/api/places",
        json={
            "name": "Lẩu Rau Lagim Đà Lạt",
            "province": "Lâm Đồng",
            "area": "Đà Lạt",
            "category": "an_uong",
            "notes": "Có nhiều món chay thanh đạm cho ông bà.",
            "vegetarian_options": "yes",
            "reference_url": "https://facebook.com/lauraulagim",
        },
        headers=ORIGIN_HEADERS,
    )
    assert p_dalat.status_code == 201

    p_dongthap = client.post(
        "/api/places",
        json={
            "name": "Làng Hoa Sa Đéc",
            "province": "Đồng Tháp",
            "area": "Sa Đéc",
            "category": "tham_quan",
            "notes": "Đường đi phẳng, nhiều hoa Tết.",
        },
        headers=ORIGIN_HEADERS,
    )
    assert p_dongthap.status_code == 201
    dongthap_id = p_dongthap.get_json()["place"]["id"]

    p_hidden = client.post(
        "/api/places",
        json={
            "name": "Quán Cũ Đã Đóng Cửa",
            "province": "Lâm Đồng",
            "area": "Đà Lạt",
            "category": "an_uong",
            "status": "hidden",
        },
        headers=ORIGIN_HEADERS,
    )
    assert p_hidden.status_code == 201

    # Duplicate check: diacritic/case/whitespace variation in same province -> 409
    dup_res = client.post(
        "/api/places",
        json={"name": "  lau   rau lagim   da lat ", "province": "Lâm Đồng"},
        headers=ORIGIN_HEADERS,
    )
    assert dup_res.status_code == 409
    assert "existing_place_id" in dup_res.get_json()

    # Same name in a DIFFERENT province -> allowed (201)
    same_name_other_prov = client.post(
        "/api/places",
        json={"name": "Lẩu Rau Lagim Đà Lạt", "province": "TP. Hồ Chí Minh"},
        headers=ORIGIN_HEADERS,
    )
    assert same_name_other_prov.status_code == 201

    # Renaming an existing place to collide in the same province -> 409
    p_second_dongthap = client.post(
        "/api/places",
        json={"name": "Nhà Cổ Huỳnh Thủy Lê", "province": "Đồng Tháp", "area": "Sa Đéc"},
        headers=ORIGIN_HEADERS,
    )
    assert p_second_dongthap.status_code == 201
    second_dt_id = p_second_dongthap.get_json()["place"]["id"]

    collide_patch = client.patch(
        f"/api/places/{second_dt_id}",
        json={"name": "lang hoa sa dec"},
        headers=ORIGIN_HEADERS,
    )
    assert collide_patch.status_code == 409
    assert collide_patch.get_json()["existing_place_id"] == dongthap_id

    # Diacritic-insensitive search across name, area, province, and notes (including đ -> d)
    s1 = client.get("/api/places?search=lau rau").get_json()["places"]
    assert len(s1) == 2

    s2 = client.get("/api/places?search=sa dec").get_json()["places"]
    assert len(s2) == 2
    assert all(p["province"] == "Đồng Tháp" for p in s2)

    s3 = client.get("/api/places?search=dong thap").get_json()["places"]
    assert len(s3) == 2

    s4 = client.get("/api/places?search=chay thanh dam").get_json()["places"]
    assert len(s4) == 1
    assert s4[0]["name"] == "Lẩu Rau Lagim Đà Lạt"

    # Filter chips: province + diacritic-insensitive area + category + default excludes hidden
    f_lamdong = client.get("/api/places?province=Lâm Đồng&area=da lat").get_json()["places"]
    assert [p["name"] for p in f_lamdong] == ["Lẩu Rau Lagim Đà Lạt"]

    # Explicit status=hidden & status=all
    f_hidden = client.get("/api/places?province=Lâm Đồng&status=hidden").get_json()["places"]
    assert [p["name"] for p in f_hidden] == ["Quán Cũ Đã Đóng Cửa"]

    f_all = client.get("/api/places?province=Lâm Đồng&status=all").get_json()["places"]
    assert len(f_all) == 2

    # Province suggestions endpoint
    sug_res = client.get("/api/provinces?q=phu quoc")
    assert sug_res.status_code == 200
    assert any(s["province"] == "An Giang" and s["area"] == "Phú Quốc" for s in sug_res.get_json()["suggestions"])


def test_daily_backup_7_copy_retention_and_full_restore_from_backup(phase2_env, tmp_path: Path):
    app = phase2_env["app"]
    engine = phase2_env["engine"]
    db_file = phase2_env["db_file"]
    backup_dir = phase2_env["backup_dir"]
    clock_ref = phase2_env["clock_ref"]

    client = app.test_client()
    assert _login(client, "admin", "AdminPassword2027!").status_code == 200

    # Day 1 already triggered 1 automatic daily backup on the login request;
    # additional requests on the same day must NOT create extra daily backups.
    assert len(list_backup_files(backup_dir)) == 1
    assert client.get("/api/health").status_code == 200
    assert client.get("/api/places").status_code == 200
    assert len(list_backup_files(backup_dir)) == 1

    # Simulate 9 more days (total 10 days) -> retention must cap stored backups at 7 copies
    for _ in range(9):
        clock_ref[0] = clock_ref[0] + timedelta(days=1)
        assert client.get("/api/health").status_code == 200

    stored_backups = list_backup_files(backup_dir)
    assert len(stored_backups) == 7

    # Populate rich family data (place + trip + trip_item), then download backup via /api/admin/backup
    place_res = client.post(
        "/api/places",
        json={
            "name": "Vườn Quốc Gia Cúc Phương",
            "province": "Ninh Bình",
            "category": "tham_quan",
            "cost_per_person": 60000,
            "kid_friendly": True,
        },
        headers=ORIGIN_HEADERS,
    )
    assert place_res.status_code == 201
    saved_place_id = place_res.get_json()["place"]["id"]

    with get_session(engine) as db:
        trip = Trip(
            title="Ninh Bình mùa bướm",
            province="Ninh Bình",
            start_date="2027-05-01",
            days=2,
            adults=3,
            children=2,
            status="ready",
            stage=None,
            created_by=phase2_env["admin_id"],
        )
        db.add(trip)
        db.commit()
        db.refresh(trip)
        db.add(
            TripItem(
                trip_id=trip.id,
                day_number=1,
                start_time="08:30",
                end_time="11:30",
                place_id=saved_place_id,
                place_name="Vườn Quốc Gia Cúc Phương",
                category="tham_quan",
                cost_total=300000,
                source="family",
                sort_order=1,
            )
        )
        db.commit()

    dl_res = client.get("/api/admin/backup")
    assert dl_res.status_code == 200
    backup_bytes = dl_res.data
    assert backup_bytes[:16] == b"SQLite format 3\x00"

    downloaded_backup_file = tmp_path / "downloaded_admin_backup.db"
    downloaded_backup_file.write_bytes(backup_bytes)

    # Retention in backup_dir still strictly <= 7 after admin manual backup
    assert len(list_backup_files(backup_dir)) == 7

    # Simulate catastrophic accidental deletion of all places and trips in live DB
    with get_session(engine) as db:
        for t in db.exec(select(Trip)).all():
            db.delete(t)
        for p in db.exec(select(Place)).all():
            db.delete(p)
        db.commit()

    assert client.get("/api/health").get_json()["counts"] == {"users": 1, "places": 0, "trips": 0}
    engine.dispose()

    # Restore from the downloaded backup using restore_sqlite_backup (and test CLI entry point)
    restore_sqlite_backup(backup_path=downloaded_backup_file, target_db_path=db_file)

    # Also test CLI restore into a separate copy path via env override
    cli_restore_target = tmp_path / "cli_restored" / "travel.db"
    monkey_env_rc = _run_restore_cli_with_env(downloaded_backup_file, cli_restore_target, tmp_path / "cli_bk")
    assert monkey_env_rc == 0
    assert cli_restore_target.exists()

    # Boot a brand-new Flask app on the restored DB_PATH and verify zero data loss!
    restored_app = create_app(
        {
            "DB_PATH": str(db_file),
            "BACKUP_DIR": str(backup_dir),
            "SQLITE_JOURNAL_MODE": "WAL",
            "FLASK_SECRET_KEY": "c" * 64,
            "APP_ENV": "development",
        }
    )
    restored_engine = restored_app.extensions["db_engine"]
    try:
        r_client = restored_app.test_client()
        health = r_client.get("/api/health").get_json()
        assert health["counts"] == {"users": 1, "places": 1, "trips": 1}

        # Admin password hash and place details survived restore intact
        assert _login(r_client, "admin", "AdminPassword2027!").status_code == 200
        places = r_client.get("/api/places?search=cuc phuong").get_json()["places"]
        assert len(places) == 1
        assert places[0]["name"] == "Vườn Quốc Gia Cúc Phương"
        assert places[0]["cost_per_person"] == 60000

        with get_session(restored_engine) as db:
            items = db.exec(select(TripItem)).all()
            assert len(items) == 1
            assert items[0].place_name == "Vườn Quốc Gia Cúc Phương"
            assert items[0].cost_total == 300000
    finally:
        restored_engine.dispose()


def _run_restore_cli_with_env(backup_file: Path, target_db: Path, backup_dir: Path) -> int:
    import os

    old_db = os.environ.get("DB_PATH")
    old_bk = os.environ.get("BACKUP_DIR")
    os.environ["DB_PATH"] = str(target_db)
    os.environ["BACKUP_DIR"] = str(backup_dir)
    try:
        return restore_cli_main([str(backup_file)])
    finally:
        if old_db is None:
            os.environ.pop("DB_PATH", None)
        else:
            os.environ["DB_PATH"] = old_db
        if old_bk is None:
            os.environ.pop("BACKUP_DIR", None)
        else:
            os.environ["BACKUP_DIR"] = old_bk
