"""Pydantic validation schemas for 3-step trip input, trip/item edits, and AI structured output."""

from __future__ import annotations

from datetime import date
import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

TIME_HHMM_RE = re.compile(r"^(?:[01]\d|2[0-3]):[0-5]\d$")

TransportKind = Literal["own_car", "plane", "coach", "train"]
PaceKind = Literal["relaxed", "moderate", "full"]
PlaceCategory = Literal["an_uong", "tham_quan", "luu_tru", "khac"]
ItemSource = Literal["family", "web_search", "manual"]
ItemSection = Literal["timeline", "food_list", "backup"]


def parse_hhmm_to_minutes(hhmm: str) -> int:
    """Validate HH:MM 24-hour string and return minutes since midnight (0..1439)."""
    cleaned = (hhmm or "").strip()
    if not TIME_HHMM_RE.match(cleaned):
        raise ValueError(f"Giờ '{hhmm}' không đúng định dạng HH:MM (00:00 - 23:59).")
    hours, minutes = cleaned.split(":")
    return int(hours) * 60 + int(minutes)


class TripGenerateInput(BaseModel):
    """3-step trip generation form payload (validated on server)."""

    model_config = ConfigDict(extra="forbid")

    # Step 1: Where and when
    destination: str | None = Field(default=None, max_length=120)
    province: str | None = Field(default=None, max_length=80)
    area: str | None = Field(default=None, max_length=120)
    title: str | None = Field(default=None, max_length=200)
    start_date: str = Field(min_length=10, max_length=10)
    days: int = Field(ge=1, le=10)
    departure_from: str | None = Field(default=None, max_length=120)
    arrival_time: str = Field(default="09:00", max_length=5)
    departure_time: str = Field(default="17:00", max_length=5)
    transport: TransportKind | None = None

    # Step 2: Who
    adults: int = Field(default=2, ge=1, le=30)
    children: int = Field(default=0, ge=0, le=20)
    children_ages: list[int] = Field(default_factory=list, max_length=20)
    elderly: int = Field(default=0, ge=0, le=20)
    limited_mobility: bool = False
    avoid_climbing: bool = False
    motion_sickness: bool = False
    vegetarian: bool = False
    allergies: str | None = Field(default=None, max_length=300)
    food_to_avoid: str | None = Field(default=None, max_length=300)

    # Step 3: Preferences
    budget_total: int | None = Field(default=None, ge=0, le=5_000_000_000)
    pace: PaceKind = "moderate"
    interests: list[str] = Field(default_factory=list, max_length=12)
    lodging: str | None = Field(default=None, max_length=300)
    must_visit: str | None = Field(default=None, max_length=500)
    avoid_places: str | None = Field(default=None, max_length=500)
    notes: str | None = Field(default=None, max_length=1000)

    @field_validator("start_date")
    @classmethod
    def _validate_start_date(cls, v: str) -> str:
        cleaned = v.strip()
        try:
            date.fromisoformat(cleaned)
        except ValueError as exc:
            raise ValueError("Ngày bắt đầu không đúng định dạng YYYY-MM-DD.") from exc
        return cleaned

    @field_validator("arrival_time", "departure_time")
    @classmethod
    def _validate_times(cls, v: str) -> str:
        cleaned = v.strip()
        parse_hhmm_to_minutes(cleaned)
        return cleaned

    @field_validator("children_ages")
    @classmethod
    def _validate_children_ages(cls, ages: list[int]) -> list[int]:
        for age in ages:
            if age < 0 or age > 17:
                raise ValueError("Tuổi trẻ em phải nằm trong khoảng 0 đến 17.")
        return ages

    @field_validator("interests")
    @classmethod
    def _validate_interests(cls, chips: list[str]) -> list[str]:
        cleaned_list: list[str] = []
        for chip in chips:
            s = " ".join((chip or "").split())
            if not s:
                continue
            if len(s) > 60:
                raise ValueError("Mỗi sở thích không được vượt quá 60 ký tự.")
            if s not in cleaned_list:
                cleaned_list.append(s)
        return cleaned_list

    @model_validator(mode="after")
    def _validate_cross_fields(self) -> TripGenerateInput:
        if self.days == 1:
            arr = parse_hhmm_to_minutes(self.arrival_time)
            dep = parse_hhmm_to_minutes(self.departure_time)
            if arr >= dep:
                raise ValueError("Với chuyến đi 1 ngày, giờ đến phải sớm hơn giờ rời đi.")
        if self.children == 0 and self.children_ages:
            self.children_ages = []
        return self


class TripUpdateInput(BaseModel):
    """Partial update schema for trip header fields."""

    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=200)
    start_date: str | None = Field(default=None, min_length=10, max_length=10)
    arrival_time: str | None = Field(default=None, max_length=5)
    departure_time: str | None = Field(default=None, max_length=5)
    departure_from: str | None = Field(default=None, max_length=120)
    transport: TransportKind | None = None
    budget_total: int | None = Field(default=None, ge=0, le=5_000_000_000)
    lodging: str | None = Field(default=None, max_length=300)

    @field_validator("start_date")
    @classmethod
    def _check_date(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        date.fromisoformat(cleaned)
        return cleaned

    @field_validator("arrival_time", "departure_time")
    @classmethod
    def _check_time(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        parse_hhmm_to_minutes(cleaned)
        return cleaned


class TripItemCreateInput(BaseModel):
    """Input payload for manually adding an item to timeline, food_list, or backup."""

    model_config = ConfigDict(extra="forbid")

    item_section: ItemSection = "timeline"
    day_number: int = Field(default=1, ge=1, le=10)
    start_time: str = Field(default="00:00", max_length=5)
    end_time: str = Field(default="23:59", max_length=5)
    place_id: int | None = Field(default=None, ge=1)
    place_name: str = Field(min_length=1, max_length=200)
    address: str | None = Field(default=None, max_length=500)
    category: PlaceCategory = "tham_quan"
    cost_total: int | None = Field(default=None, ge=0, le=5_000_000_000)
    notes: str | None = Field(default=None, max_length=1500)
    travel_note: str | None = Field(default=None, max_length=500)
    is_checked: bool = False
    source: ItemSource | None = None
    sort_order: int | None = Field(default=None, ge=0, le=100_000)

    @model_validator(mode="after")
    def _check_time_range(self) -> TripItemCreateInput:
        if self.item_section != "timeline":
            self.start_time = "00:00"
            self.end_time = "23:59"
            return self
        s_min = parse_hhmm_to_minutes(self.start_time)
        e_min = parse_hhmm_to_minutes(self.end_time)
        if s_min >= e_min:
            raise ValueError("Giờ kết thúc phải sau giờ bắt đầu.")
        self.start_time = self.start_time.strip()
        self.end_time = self.end_time.strip()
        return self


class TripItemUpdateInput(BaseModel):
    """Optimistic-locking update payload for a trip item (requires current version)."""

    model_config = ConfigDict(extra="forbid")

    version: int = Field(ge=1)
    item_section: ItemSection | None = None
    is_checked: bool | None = None
    day_number: int | None = Field(default=None, ge=1, le=10)
    start_time: str | None = Field(default=None, max_length=5)
    end_time: str | None = Field(default=None, max_length=5)
    place_name: str | None = Field(default=None, min_length=1, max_length=200)
    address: str | None = Field(default=None, max_length=500)
    category: PlaceCategory | None = None
    cost_total: int | None = Field(default=None, ge=0, le=5_000_000_000)
    notes: str | None = Field(default=None, max_length=1500)
    travel_note: str | None = Field(default=None, max_length=500)


class TripItemCheckInput(BaseModel):
    """Fast checkbox toggle payload for checklist items."""

    model_config = ConfigDict(extra="forbid")

    is_checked: bool


class TripItemPromoteInput(BaseModel):
    """Move or swap a backup place onto a specific day and time slot on the timeline."""

    model_config = ConfigDict(extra="forbid")

    day_number: int = Field(ge=1, le=10)
    start_time: str = Field(max_length=5)
    end_time: str = Field(max_length=5)
    replace_item_id: int | None = Field(default=None, ge=1)

    @model_validator(mode="after")
    def _validate_times(self) -> TripItemPromoteInput:
        s_min = parse_hhmm_to_minutes(self.start_time)
        e_min = parse_hhmm_to_minutes(self.end_time)
        if s_min >= e_min:
            raise ValueError("Giờ kết thúc phải sau giờ bắt đầu.")
        self.start_time = self.start_time.strip()
        self.end_time = self.end_time.strip()
        return self


class TripItemReorderInput(BaseModel):
    """Move a trip item up or down within its day."""

    model_config = ConfigDict(extra="forbid")

    direction: Literal["up", "down"]


# --- Gemini Structured Outputs JSON Schemas (flat non-union types for fast decoding) ---


class GeneratedWebPlace(BaseModel):
    """A new place discovered from Tavily web_results during itinerary generation."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(description="Official Vietnamese name of the place.")
    area: str = Field(description="Sub-area or city name (e.g. Đà Lạt), or empty string.")
    address: str = Field(description="Verified street address, or 'cần gọi xác nhận' if uncertain.")
    category: PlaceCategory = Field(description="One of: an_uong, tham_quan, luu_tru, khac.")
    cost_per_person: int = Field(description="Estimated VND per person (>= 0); 0 if free or uncertain.")
    opening_hours: str = Field(description="Opening hours, or 'cần gọi xác nhận' if uncertain.")
    notes: str = Field(description="Short Vietnamese note for family suitability.")
    source_url: str = Field(description="Exact URL copied verbatim from web_results.")


class GeneratedTripItem(BaseModel):
    """One scheduled stop/meal/rest block in the generated family itinerary."""

    model_config = ConfigDict(extra="forbid")

    day_number: int = Field(description="Day number from 1 to days.")
    start_time: str = Field(description="24h HH:MM start time, e.g. 09:00.")
    end_time: str = Field(description="24h HH:MM end time, strictly greater than start_time.")
    family_place_id: int = Field(description="Exact id from family_places when source is 'family', else 0.")
    place_name: str = Field(description="Vietnamese name of the place or rest activity.")
    address: str = Field(description="Address or 'cần gọi xác nhận' if uncertain.")
    category: PlaceCategory = Field(description="One of: an_uong, tham_quan, luu_tru, khac.")
    cost_total: int = Field(description="Estimated total cost in integer VND for the whole group (>= 0).")
    notes: str = Field(description="Helpful Vietnamese note (dishes, allergy confirmation reminder, rest tip).")
    travel_note: str = Field(description="Short Vietnamese routing/distance note from the previous stop.")
    source: ItemSource = Field(description="'family' for family_places, 'web_search' for web_results, 'manual' for hotel/rest.")
    source_url: str = Field(description="Exact URL from web_results when source is 'web_search', else empty string.")


class GeneratedExtraPlaceItem(BaseModel):
    """An isolated Food/Cafe list entry or Backup sightseeing place for the trip."""

    model_config = ConfigDict(extra="forbid")

    family_place_id: int = Field(description="Exact id from family_places when source is 'family', else 0.")
    place_name: str = Field(description="Vietnamese name of the restaurant, cafe, or backup sightseeing spot.")
    address: str = Field(description="Address or 'cần gọi xác nhận' if uncertain.")
    category: PlaceCategory = Field(description="'an_uong' for food/cafe list; 'tham_quan' or 'khac' for backup list.")
    cost_total: int = Field(description="Estimated total cost in VND for the whole group (>= 0) if visited.")
    notes: str = Field(description="Dish/drink specialty, allergy warning, or backup trigger note (e.g. rainy day).")
    travel_note: str = Field(description="Area or tag, e.g. 'Cà phê view đẹp · Khu trung tâm' or 'Ăn trưa/tối'.")
    source: ItemSource = Field(description="'family' for family_places, 'web_search' for web_results.")
    source_url: str = Field(description="Exact URL from web_results when source is 'web_search', else empty string.")


class GeneratedItineraryPayload(BaseModel):
    """Top-level structured output returned by Gemini in both draft and review stages."""

    model_config = ConfigDict(extra="forbid")

    title: str = Field(description="Natural Vietnamese trip title.")
    items: list[GeneratedTripItem] = Field(
        description="Chronological daily timeline (sightseeing/lodging/rest + open meal/coffee time slots only)."
    )
    food_places: list[GeneratedExtraPlaceItem] = Field(
        default_factory=list,
        description="Separate Food & Cafe list (restaurants, local snacks, cafes) isolated from the timeline.",
    )
    backup_places: list[GeneratedExtraPlaceItem] = Field(
        default_factory=list,
        description="Separate Backup sightseeing places in case a primary spot closes, rains, or is overcrowded.",
    )
    new_web_places: list[GeneratedWebPlace] = Field(description="New places taken from web_results (empty list if none).")
    warnings: list[str] = Field(description="Important Vietnamese notes or constraint warnings for the family.")
