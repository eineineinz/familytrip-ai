"""Comprehensive tests for Phase 1: Foundation, SQLite PRAGMAs, Schema, Migrations, and Seed Admin."""

from __future__ import annotations

from pathlib import Path
import sqlite3

import pytest
from sqlalchemy.exc import IntegrityError
from sqlmodel import select

from familytrip import create_app
from familytrip.db import build_engine, get_session, inspect_pragmas
from familytrip.migrations import LATEST_SCHEMA_VERSION, MIGRATIONS, apply_migrations, get_user_version
from familytrip.models import Place, Trip, TripItem, User
from familytrip.provinces import get_provinces, is_valid_province, resolve_destination, suggest_destinations
from familytrip.security import PasswordPolicyError, hash_password, verify_password
from familytrip.seed_admin import ensure_admin_user
from familytrip.text_utils import build_google_maps_url, normalize_text


def test_normalize_text_handles_vietnamese_diacritics_and_d_stroke():
    assert normalize_text("  Đà   Lạt  ") == "da lat"
    assert normalize_text("Đắk Lắk - Đồng Tháp") == "dak lak - dong thap"
    assert normalize_text("Phở   Bò   Gia   Truyền") == "pho bo gia truyen"
    assert normalize_text("") == ""


def test_34_provinces_and_alias_resolution():
    provinces = get_provinces()
    assert len(provinces) == 34
    assert is_valid_province("Lâm Đồng")
    assert is_valid_province("TP. Hồ Chí Minh")
    assert not is_valid_province("Đà Lạt")  # Area inside Lâm Đồng, not a province

    assert resolve_destination("Đà Lạt") == ("Lâm Đồng", "Đà Lạt")
    assert resolve_destination("da lat") == ("Lâm Đồng", "Đà Lạt")
    assert resolve_destination("Vũng Tàu") == ("TP. Hồ Chí Minh", "Vũng Tàu")
    assert resolve_destination("Bình Thuận") == ("Lâm Đồng", "Bình Thuận")
    assert resolve_destination("Phú Quốc") == ("An Giang", "Phú Quốc")
    assert resolve_destination("Hội An") == ("Đà Nẵng", "Hội An")
    assert resolve_destination("Thừa Thiên Huế") == ("Huế", None)
    assert resolve_destination("Hà Nội") == ("Hà Nội", None)

    suggestions = suggest_destinations("vung tau")
    assert any(s["province"] == "TP. Hồ Chí Minh" and s["area"] == "Vũng Tàu" for s in suggestions)


def test_google_maps_url_builder():
    url = build_google_maps_url("Vườn hoa thành phố Đà Lạt", "2 Trần Nhân Tông", "Lâm Đồng")
    assert url.startswith("https://www.google.com/maps/search/?api=1&query=")
    assert "%C4%90%C3%A0%20L%E1%BA%A1t" in url


def test_sqlite_pragmas_wal_delete_and_invalid_mode(tmp_path: Path):
    wal_db = tmp_path / "wal_test.db"
    wal_engine = build_engine(wal_db, "WAL")
    try:
        pragmas = inspect_pragmas(wal_engine)
        assert pragmas["journal_mode"] == "WAL"
        assert pragmas["foreign_keys"] == 1
        assert pragmas["busy_timeout"] == 5000
    finally:
        wal_engine.dispose()

    del_db = tmp_path / "delete_test.db"
    del_engine = build_engine(del_db, "DELETE")
    try:
        pragmas = inspect_pragmas(del_engine)
        assert pragmas["journal_mode"] == "DELETE"
        assert pragmas["foreign_keys"] == 1
        assert pragmas["busy_timeout"] == 5000
    finally:
        del_engine.dispose()

    with pytest.raises(ValueError, match="SQLITE_JOURNAL_MODE"):
        build_engine(tmp_path / "bad.db", "MEMORY")


def test_bcrypt_password_policy_bounds():
    with pytest.raises(PasswordPolicyError, match="8 ký tự"):
        hash_password("short7!")

    # 25 multi-byte Vietnamese chars ('ă' is 2 bytes; 'ệ' is 3 bytes -> 25 * 3 = 75 bytes > 72 bytes)
    oversized_utf8 = "ệ" * 25
    assert len(oversized_utf8.encode("utf-8")) == 75
    with pytest.raises(PasswordPolicyError, match="72 byte"):
        hash_password(oversized_utf8)

    valid_hash = hash_password("GiaDinhViet2026!")
    assert valid_hash.startswith("$2b$")
    assert verify_password("GiaDinhViet2026!", valid_hash) is True
    assert verify_password("WrongPass2026!", valid_hash) is False
    assert verify_password(oversized_utf8, valid_hash) is False


def test_schema_constraints_anonymous_places_and_foreign_key_behaviors(tmp_path: Path):
    db_file = tmp_path / "schema_check.db"
    engine = build_engine(db_file, "WAL")
    try:
        version = apply_migrations(engine)
        assert version == LATEST_SCHEMA_VERSION

        # Verify places table stores no contributor column
        with engine.connect() as raw:
            cols = [row[1] for row in raw.exec_driver_sql("PRAGMA table_info(places);").fetchall()]
        for forbidden_col in ("created_by", "user_id", "contributor", "author_id"):
            assert forbidden_col not in cols

        # Seed a member user, a place, a trip, and a trip_item
        with get_session(engine) as session:
            member = User(
                username="colan",
                display_name="Cô Lan",
                password_hash=hash_password("MatKhauAnToan88"),
                role="member",
            )
            session.add(member)
            session.commit()
            session.refresh(member)
            member_id = member.id

            p1 = Place(
                name="Bánh căn Lệ",
                normalized_name=normalize_text("Bánh căn Lệ"),
                province="Lâm Đồng",
                area="Đà Lạt",
                category="an_uong",
                cost_per_person=60000,
                source="family",
                status="verified",
            )
            session.add(p1)
            session.commit()
            session.refresh(p1)
            place_id = p1.id

            # Duplicate (normalized_name, province) must fail
            dup = Place(
                name="banh   can   le",
                normalized_name=normalize_text("banh   can   le"),
                province="Lâm Đồng",
                category="an_uong",
            )
            session.add(dup)
            with pytest.raises(IntegrityError):
                session.commit()
            session.rollback()

            trip = Trip(
                title="Đà Lạt gia đình Tết",
                province="Lâm Đồng",
                area="Đà Lạt",
                start_date="2027-02-10",
                days=3,
                adults=4,
                children=1,
                elderly=2,
                budget_total=15000000,
                status="ready",
                stage=None,
                created_by=member_id,
            )
            session.add(trip)
            session.commit()
            session.refresh(trip)
            trip_id = trip.id

            item = TripItem(
                trip_id=trip_id,
                day_number=1,
                start_time="08:00",
                end_time="09:00",
                place_id=place_id,
                place_name="Bánh căn Lệ",
                category="an_uong",
                cost_total=420000,
                source="family",
                sort_order=1,
            )
            session.add(item)
            session.commit()

        # Deleting the user MUST keep their trip (created_by becomes NULL)
        with get_session(engine) as session:
            user_obj = session.get(User, member_id)
            assert user_obj is not None
            session.delete(user_obj)
            session.commit()

            surviving_trip = session.get(Trip, trip_id)
            assert surviving_trip is not None
            assert surviving_trip.created_by is None

        # Deleting the trip MUST cascade delete its trip_items
        with get_session(engine) as session:
            trip_obj = session.get(Trip, trip_id)
            assert trip_obj is not None
            session.delete(trip_obj)
            session.commit()

            remaining_items = session.exec(select(TripItem).where(TripItem.trip_id == trip_id)).all()
            assert remaining_items == []
    finally:
        engine.dispose()


def test_pragma_user_version_upgrade_never_deletes_data(tmp_path: Path):
    db_file = tmp_path / "upgrade_test.db"
    engine = build_engine(db_file, "DELETE")
    try:
        assert get_user_version(engine) == 0
        assert apply_migrations(engine) == LATEST_SCHEMA_VERSION

        user, created = ensure_admin_user(
            engine,
            username="admin",
            display_name="Minh Quản Trị",
            password="AdminStrongPassword99!",
        )
        assert created is True
        assert user.id is not None

        # Idempotent re-seed keeps existing user untouched
        same_user, created_again = ensure_admin_user(
            engine,
            username="admin",
            display_name="Tên khác",
            password="AnotherPassword99!",
        )
        assert created_again is False
        assert same_user.display_name == "Minh Quản Trị"
        assert verify_password("AdminStrongPassword99!", same_user.password_hash) is True

        # Simulate a future migration above LATEST_SCHEMA_VERSION and confirm existing data survives intact
        def _migration_next_add_place_phone(cursor: sqlite3.Cursor) -> None:
            cursor.execute("ALTER TABLE places ADD COLUMN contact_phone VARCHAR(40);")

        next_ver = LATEST_SCHEMA_VERSION + 1
        extended_steps = (*MIGRATIONS, (next_ver, "Add optional contact_phone", _migration_next_add_place_phone))
        assert apply_migrations(engine, steps=extended_steps) == next_ver
        assert get_user_version(engine) == next_ver

        with get_session(engine) as session:
            admins = session.exec(select(User).where(User.username == "admin")).all()
            assert len(admins) == 1
            assert admins[0].display_name == "Minh Quản Trị"
    finally:
        engine.dispose()


def test_flask_app_survives_restart_with_persisted_data(tmp_path: Path):
    db_file = tmp_path / "restart_check.db"
    overrides = {
        "DB_PATH": str(db_file),
        "SQLITE_JOURNAL_MODE": "WAL",
        "FLASK_SECRET_KEY": "a" * 64,
        "APP_ENV": "development",
    }

    # Boot #1: create app, seed admin + place, verify /api/health, then shut down engine
    app1 = create_app(overrides)
    engine1 = app1.extensions["db_engine"]
    try:
        ensure_admin_user(
            engine1,
            username="admin",
            display_name="Quản trị viên",
            password="AdminRestartPassword2026!",
        )
        with get_session(engine1) as session:
            session.add(
                Place(
                    name="Hồ Xuân Hương",
                    normalized_name=normalize_text("Hồ Xuân Hương"),
                    province="Lâm Đồng",
                    area="Đà Lạt",
                    category="tham_quan",
                )
            )
            session.commit()

        res1 = app1.test_client().get("/api/health")
        assert res1.status_code == 200
        j1 = res1.get_json()
        assert j1["journal_mode"] == "WAL"
        assert j1["schema_version"] == LATEST_SCHEMA_VERSION
        assert j1["counts"] == {"users": 1, "places": 1, "trips": 0}
    finally:
        engine1.dispose()

    # Boot #2: fresh Flask app + fresh SQLite engine pointing at same DB_PATH
    app2 = create_app(overrides)
    engine2 = app2.extensions["db_engine"]
    try:
        res2 = app2.test_client().get("/api/health")
        assert res2.status_code == 200
        j2 = res2.get_json()
        assert j2["journal_mode"] == "WAL"
        assert j2["foreign_keys"] == 1
        assert j2["busy_timeout"] == 5000
        assert j2["counts"] == {"users": 1, "places": 1, "trips": 0}

        home_res = app2.test_client().get("/")
        assert home_res.status_code == 200
        assert "FamilyTrip AI" in home_res.get_data(as_text=True)
    finally:
        engine2.dispose()
