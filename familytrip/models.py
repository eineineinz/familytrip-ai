"""SQLModel database models for FamilyTrip AI."""

from __future__ import annotations

from sqlalchemy import Boolean, CheckConstraint, Column, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlmodel import Field, SQLModel

from familytrip.text_utils import now_vn_iso

PLACE_CATEGORIES = ("an_uong", "tham_quan", "luu_tru", "khac")
VEGETARIAN_OPTIONS = ("yes", "no", "unknown")
PLACE_SOURCES = ("family", "web_search")
PLACE_STATUSES = ("verified", "unverified", "hidden")
USER_ROLES = ("admin", "member")
TRIP_PACES = ("relaxed", "moderate", "full")
TRIP_STATUSES = ("generating", "ready", "failed")
TRIP_STAGES = ("search", "draft", "review")
TRIP_ITEM_SOURCES = ("family", "web_search", "manual")
TRIP_ITEM_SECTIONS = ("timeline", "food_list", "backup")


class User(SQLModel, table=True):
    """Family member or administrator account."""

    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint("role IN ('admin', 'member')", name="ck_users_role"),
    )

    id: int | None = Field(default=None, primary_key=True)
    username: str = Field(
        sa_column=Column(String(64), unique=True, nullable=False, index=True),
    )
    display_name: str = Field(sa_column=Column(String(120), nullable=False))
    password_hash: str = Field(sa_column=Column(String(255), nullable=False))
    role: str = Field(default="member", sa_column=Column(String(16), nullable=False))
    is_active: bool = Field(default=True, sa_column=Column(Boolean, nullable=False))
    created_at: str = Field(default_factory=now_vn_iso, sa_column=Column(String(40), nullable=False))


class Place(SQLModel, table=True):
    """Anonymous shared place library entry (stores no contributor)."""

    __tablename__ = "places"
    __table_args__ = (
        UniqueConstraint("normalized_name", "province", name="uq_places_normalized_name_province"),
        CheckConstraint("category IN ('an_uong', 'tham_quan', 'luu_tru', 'khac')", name="ck_places_category"),
        CheckConstraint("vegetarian_options IN ('yes', 'no', 'unknown')", name="ck_places_vegetarian"),
        CheckConstraint("source IN ('family', 'web_search')", name="ck_places_source"),
        CheckConstraint("status IN ('verified', 'unverified', 'hidden')", name="ck_places_status"),
        CheckConstraint("cost_per_person IS NULL OR cost_per_person >= 0", name="ck_places_cost_nonneg"),
        CheckConstraint("duration_minutes IS NULL OR duration_minutes > 0", name="ck_places_duration_pos"),
    )

    id: int | None = Field(default=None, primary_key=True)
    name: str = Field(sa_column=Column(String(200), nullable=False))
    normalized_name: str = Field(sa_column=Column(String(200), nullable=False, index=True))
    province: str = Field(sa_column=Column(String(80), nullable=False, index=True))
    area: str | None = Field(default=None, sa_column=Column(String(120), nullable=True, index=True))
    address: str | None = Field(default=None, sa_column=Column(Text, nullable=True))
    category: str = Field(default="tham_quan", sa_column=Column(String(24), nullable=False))
    notes: str | None = Field(default=None, sa_column=Column(Text, nullable=True))
    cost_per_person: int | None = Field(default=None, sa_column=Column(Integer, nullable=True))
    opening_hours: str | None = Field(default=None, sa_column=Column(String(200), nullable=True))
    duration_minutes: int | None = Field(default=None, sa_column=Column(Integer, nullable=True))
    kid_friendly: bool | None = Field(default=None, sa_column=Column(Boolean, nullable=True))
    elderly_friendly: bool | None = Field(default=None, sa_column=Column(Boolean, nullable=True))
    vegetarian_options: str = Field(default="unknown", sa_column=Column(String(16), nullable=False))
    reference_url: str | None = Field(default=None, sa_column=Column(Text, nullable=True))
    source: str = Field(default="family", sa_column=Column(String(24), nullable=False))
    status: str = Field(default="verified", sa_column=Column(String(24), nullable=False))
    source_url: str | None = Field(default=None, sa_column=Column(Text, nullable=True))
    last_checked_at: str | None = Field(default=None, sa_column=Column(String(40), nullable=True))
    created_at: str = Field(default_factory=now_vn_iso, sa_column=Column(String(40), nullable=False))
    updated_at: str = Field(default_factory=now_vn_iso, sa_column=Column(String(40), nullable=False))


class Trip(SQLModel, table=True):
    """Family trip header, constraints, and step-by-step AI generation state."""

    __tablename__ = "trips"
    __table_args__ = (
        CheckConstraint("days >= 1 AND days <= 10", name="ck_trips_days_range"),
        CheckConstraint("adults >= 1", name="ck_trips_adults_min"),
        CheckConstraint("children >= 0", name="ck_trips_children_nonneg"),
        CheckConstraint("elderly >= 0", name="ck_trips_elderly_nonneg"),
        CheckConstraint("budget_total IS NULL OR budget_total >= 0", name="ck_trips_budget_nonneg"),
        CheckConstraint("pace IN ('relaxed', 'moderate', 'full')", name="ck_trips_pace"),
        CheckConstraint("status IN ('generating', 'ready', 'failed')", name="ck_trips_status"),
        CheckConstraint("stage IS NULL OR stage IN ('search', 'draft', 'review')", name="ck_trips_stage"),
    )

    id: int | None = Field(default=None, primary_key=True)
    title: str = Field(sa_column=Column(String(200), nullable=False))
    province: str = Field(sa_column=Column(String(80), nullable=False, index=True))
    area: str | None = Field(default=None, sa_column=Column(String(120), nullable=True))
    start_date: str = Field(sa_column=Column(String(16), nullable=False))
    days: int = Field(sa_column=Column(Integer, nullable=False))
    arrival_time: str = Field(default="09:00", sa_column=Column(String(10), nullable=False))
    departure_time: str = Field(default="17:00", sa_column=Column(String(10), nullable=False))
    departure_from: str | None = Field(default=None, sa_column=Column(String(120), nullable=True))
    transport: str | None = Field(default=None, sa_column=Column(String(40), nullable=True))
    adults: int = Field(default=2, sa_column=Column(Integer, nullable=False))
    children: int = Field(default=0, sa_column=Column(Integer, nullable=False))
    elderly: int = Field(default=0, sa_column=Column(Integer, nullable=False))
    budget_total: int | None = Field(default=None, sa_column=Column(Integer, nullable=True))
    pace: str = Field(default="moderate", sa_column=Column(String(24), nullable=False))
    lodging: str | None = Field(default=None, sa_column=Column(Text, nullable=True))
    preferences_json: str = Field(default="{}", sa_column=Column(Text, nullable=False))
    status: str = Field(default="generating", sa_column=Column(String(24), nullable=False))
    stage: str | None = Field(default="search", sa_column=Column(String(24), nullable=True))
    working_json: str | None = Field(default=None, sa_column=Column(Text, nullable=True))
    error_message: str | None = Field(default=None, sa_column=Column(Text, nullable=True))
    created_by: int | None = Field(
        default=None,
        sa_column=Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True),
    )
    created_at: str = Field(default_factory=now_vn_iso, sa_column=Column(String(40), nullable=False))
    updated_at: str = Field(default_factory=now_vn_iso, sa_column=Column(String(40), nullable=False))


class TripItem(SQLModel, table=True):
    """Individual scheduled activity/meal/lodging item within a trip day."""

    __tablename__ = "trip_items"
    __table_args__ = (
        CheckConstraint("day_number >= 1", name="ck_trip_items_day_min"),
        CheckConstraint("category IN ('an_uong', 'tham_quan', 'luu_tru', 'khac')", name="ck_trip_items_category"),
        CheckConstraint("cost_total IS NULL OR cost_total >= 0", name="ck_trip_items_cost_nonneg"),
        CheckConstraint("source IN ('family', 'web_search', 'manual')", name="ck_trip_items_source"),
        CheckConstraint("version >= 1", name="ck_trip_items_version_min"),
    )

    id: int | None = Field(default=None, primary_key=True)
    trip_id: int = Field(
        sa_column=Column(Integer, ForeignKey("trips.id", ondelete="CASCADE"), nullable=False, index=True),
    )
    day_number: int = Field(sa_column=Column(Integer, nullable=False))
    start_time: str = Field(sa_column=Column(String(10), nullable=False))
    end_time: str = Field(sa_column=Column(String(10), nullable=False))
    place_id: int | None = Field(
        default=None,
        sa_column=Column(Integer, ForeignKey("places.id", ondelete="SET NULL"), nullable=True),
    )
    place_name: str = Field(sa_column=Column(String(200), nullable=False))
    address: str | None = Field(default=None, sa_column=Column(Text, nullable=True))
    category: str = Field(default="tham_quan", sa_column=Column(String(24), nullable=False))
    cost_total: int | None = Field(default=None, sa_column=Column(Integer, nullable=True))
    notes: str | None = Field(default=None, sa_column=Column(Text, nullable=True))
    travel_note: str | None = Field(default=None, sa_column=Column(Text, nullable=True))
    source: str = Field(default="manual", sa_column=Column(String(24), nullable=False))
    item_section: str = Field(default="timeline", sa_column=Column(String(24), nullable=False))
    is_checked: bool = Field(default=False, sa_column=Column(Boolean, nullable=False))
    sort_order: int = Field(default=0, sa_column=Column(Integer, nullable=False))
    version: int = Field(default=1, sa_column=Column(Integer, nullable=False))
    updated_at: str = Field(default_factory=now_vn_iso, sa_column=Column(String(40), nullable=False))


class LoginAttempt(SQLModel, table=True):
    """Failed login timestamp log used to enforce temporary 15-minute lockout."""

    __tablename__ = "login_attempts"

    id: int | None = Field(default=None, primary_key=True)
    normalized_username: str = Field(sa_column=Column(String(64), nullable=False, index=True))
    attempted_at: str = Field(default_factory=now_vn_iso, sa_column=Column(String(40), nullable=False, index=True))


class AppMeta(SQLModel, table=True):
    """Small key-value metadata store (e.g. last daily backup date)."""

    __tablename__ = "app_meta"

    key: str = Field(sa_column=Column(String(64), primary_key=True))
    value: str = Field(sa_column=Column(Text, nullable=False))
    updated_at: str = Field(default_factory=now_vn_iso, sa_column=Column(String(40), nullable=False))
