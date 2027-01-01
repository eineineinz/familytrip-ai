"""Execute 3 real end-to-end AI trip generation runs (young children, elderly, allergy) and record durations."""

from __future__ import annotations

import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
import time

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from dotenv import load_dotenv

from familytrip import create_app
from familytrip.seed_admin import ensure_admin_user

ORIGIN = {"Origin": "http://localhost"}


def _pick_live_working_model() -> str:
    """Use configured GEMINI_MODEL if responsive, falling back to gemini-3.5-flash-lite on 503 high demand."""
    from familytrip.ai_providers import GeminiStructuredProvider, ProviderCallError
    from pydantic import BaseModel

    class PingSchema(BaseModel):
        ok: bool

    configured = (os.getenv("GEMINI_MODEL") or "gemini-3.8-flash").strip()
    candidates = [configured]
    for fallback in ("gemini-3.6-flash", "gemini-3.5-flash-lite"):
        if fallback not in candidates:
            candidates.append(fallback)

    for candidate in candidates:
        try:
            prov = GeminiStructuredProvider(model=candidate, thinking_level="low", timeout_seconds=25.0)
            _, used, dt = prov.generate_structured(
                system_instruction="Return ok=true.",
                data_payload={"ping": 1},
                schema_cls=PingSchema,
            )
            print(f"[Model Check] '{used}' responded 200 OK in {dt}s", flush=True)
            return used
        except ProviderCallError as exc:
            print(f"[Model Check] '{candidate}' unavailable ({exc}); trying fallback...", flush=True)
    raise RuntimeError("No free-tier Gemini model responded 200 OK.")


def main() -> int:
    load_dotenv(PROJECT_ROOT / ".env")
    active_model = _pick_live_working_model()

    tmp_dir = Path(tempfile.mkdtemp(prefix="ft_phase3_real_"))
    try:
        app = create_app(
            {
                "DB_PATH": str(tmp_dir / "real_runs.db"),
                "BACKUP_DIR": str(tmp_dir / "backups"),
                "SQLITE_JOURNAL_MODE": "WAL",
                "FLASK_SECRET_KEY": "f" * 64,
                "APP_ENV": "development",
                "GEMINI_MODEL": active_model,
                "GEMINI_THINKING_LEVEL": "low",
            }
        )
        os.environ["GEMINI_MODEL"] = active_model
        os.environ["GEMINI_THINKING_LEVEL"] = "low"

        engine = app.extensions["db_engine"]
        ensure_admin_user(
            engine,
            username="admin",
            display_name="Quản trị viên",
            password="AdminRealRunPassword2027!",
        )

        client = app.test_client()
        login_res = client.post(
            "/api/auth/login",
            json={"username": "admin", "password": "AdminRealRunPassword2027!"},
            headers=ORIGIN,
        )
        assert login_res.status_code == 200

        # Seed a few family library places across Lâm Đồng (Đà Lạt) and Huế so hybrid mode runs
        seed_places = [
            {
                "name": "Vườn hoa thành phố Đà Lạt",
                "province": "Lâm Đồng",
                "area": "Đà Lạt",
                "address": "2 Trần Nhân Tông, Đà Lạt",
                "category": "tham_quan",
                "cost_per_person": 100_000,
                "opening_hours": "06:30 - 18:00",
                "kid_friendly": True,
                "elderly_friendly": True,
                "notes": "Đường bằng phẳng, dễ đẩy xe nôi cho bé.",
            },
            {
                "name": "Bánh căn Nhà Chung",
                "province": "Lâm Đồng",
                "area": "Đà Lạt",
                "address": "13 Nhà Chung, Đà Lạt",
                "category": "an_uong",
                "cost_per_person": 50_000,
                "opening_hours": "07:00 - 21:00",
                "kid_friendly": True,
                "notes": "Bánh căn trứng cút nóng, bé nhỏ rất thích.",
            },
            {
                "name": "Đại Nội Huế",
                "province": "Huế",
                "address": "Đường 23/8, Phú Hậu, Huế",
                "category": "tham_quan",
                "cost_per_person": 200_000,
                "opening_hours": "07:00 - 17:30",
                "elderly_friendly": True,
                "notes": "Có xe điện nội khu phục vụ ông bà hạn chế đi bộ xa.",
            },
        ]
        for sp in seed_places:
            r = client.post("/api/places", json=sp, headers=ORIGIN)
            assert r.status_code == 201

        scenarios = [
            (
                "1_YOUNG_CHILDREN",
                {
                    "destination": "Đà Lạt",
                    "start_date": "2027-03-20",
                    "days": 2,
                    "arrival_time": "09:30",
                    "departure_time": "16:30",
                    "transport": "own_car",
                    "adults": 2,
                    "children": 2,
                    "children_ages": [2, 5],
                    "elderly": 0,
                    "motion_sickness": True,
                    "budget_total": 5_000_000,
                    "pace": "relaxed",
                    "lodging": "Khách sạn khu Hòa Bình trung tâm Đà Lạt",
                    "interests": ["vườn thú thân thiện", "không gian thoáng mát"],
                    "notes": "Có bé 2 tuổi cần ngủ trưa đều đặn mỗi ngày.",
                },
            ),
            (
                "2_ELDERLY_MOBILITY_VEGETARIAN",
                {
                    "destination": "Huế",
                    "start_date": "2027-04-05",
                    "days": 2,
                    "arrival_time": "10:00",
                    "departure_time": "16:00",
                    "transport": "train",
                    "adults": 2,
                    "children": 0,
                    "elderly": 2,
                    "limited_mobility": True,
                    "avoid_climbing": True,
                    "vegetarian": True,
                    "budget_total": 6_000_000,
                    "pace": "relaxed",
                    "lodging": "Khách sạn ven sông Hương trung tâm Huế",
                    "interests": ["di tích bằng phẳng", "ẩm thực chay cung đình"],
                    "notes": "Ông bà 73 tuổi đau khớp gối, không leo nhiều bậc thang cao.",
                },
            ),
            (
                "3_SEVERE_ALLERGY",
                {
                    "destination": "Nha Trang",
                    "start_date": "2027-05-12",
                    "days": 2,
                    "arrival_time": "09:00",
                    "departure_time": "17:00",
                    "transport": "plane",
                    "adults": 3,
                    "children": 1,
                    "children_ages": [8],
                    "elderly": 0,
                    "allergies": "Dị ứng cấp tính với tôm, cua, hải sản có vỏ và đậu phộng",
                    "food_to_avoid": "Mọi món ốc, ghẹ, tôm hùm, sốt bơ đậu phộng",
                    "budget_total": 7_000_000,
                    "pace": "moderate",
                    "lodging": "Khách sạn đường Trần Phú, Nha Trang",
                    "interests": ["dạo biển nhẹ nhàng", "bảo tàng văn hóa"],
                },
            ),
        ]

        summary_report: list[dict] = []

        for label, payload in scenarios:
            print(f"\n================ RUNNING SCENARIO {label} ================", flush=True)
            wall_start = time.monotonic()

            gen_res = client.post("/api/trips/generate", json=payload, headers=ORIGIN)
            assert gen_res.status_code == 201, f"Generate failed: {gen_res.get_data(as_text=True)}"
            trip_id = gen_res.get_json()["trip_id"]

            for step_num in (1, 2, 3):
                adv_res = client.post(f"/api/trips/{trip_id}/advance", json={}, headers=ORIGIN)
                if adv_res.status_code != 200:
                    print(f"ERROR on step {step_num}: {adv_res.status_code} {adv_res.get_data(as_text=True)}", flush=True)
                    return 1
                adv_json = adv_res.get_json()
                print(
                    f"  Step {step_num} -> completed={adv_json['completed']} next_stage={adv_json['next_stage']}",
                    flush=True,
                )

            wall_s = round(time.monotonic() - wall_start, 3)
            detail = client.get(f"/api/trips/{trip_id}").get_json()["trip"]
            assert detail["status"] == "ready"

            durations = detail["ai_meta"]["durations"]
            search_count = detail["ai_meta"]["search_count"]
            items = detail["items"]

            print(f"  Title:        {detail['title']}", flush=True)
            print(f"  Model:        {detail['ai_meta']['model']}", flush=True)
            print(f"  Search count: {search_count}", flush=True)
            print(f"  Durations:    {json.dumps(durations)} (wall={wall_s}s)", flush=True)
            print(f"  Total Cost:   {detail['computed_total_cost']:,} VND / Budget {detail['budget_total']:,} VND", flush=True)
            print(f"  Items ({len(items)}):", flush=True)
            for it in items:
                print(
                    f"    [Day {it['day_number']} {it['start_time']}-{it['end_time']}] "
                    f"{it['place_name']} ({it['category']}, src={it['source']}, cost={it['cost_total']} VND) "
                    f"-- {it['notes']}",
                    flush=True,
                )

            summary_report.append(
                {
                    "scenario": label,
                    "title": detail["title"],
                    "model": detail["ai_meta"]["model"],
                    "search_count": search_count,
                    "durations": durations,
                    "wall_seconds": wall_s,
                    "items_count": len(items),
                    "computed_total_cost": detail["computed_total_cost"],
                    "over_budget": detail["over_budget"],
                }
            )

        places_after = client.get("/api/places?status=all").get_json()["places"]
        web_added = [p for p in places_after if p["source"] == "web_search"]
        print(f"\n=== ALL 3 REAL RUNS SUCCEEDED (New unverified web places saved: {len(web_added)}) ===", flush=True)
        print(json.dumps(summary_report, ensure_ascii=False, indent=2), flush=True)
        engine.dispose()
        return 0
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


if __name__ == "__main__":
    raise SystemExit(main())
