"""Automated unit tests for the updated Phase 0 Flask + Gemini + Tavily risk spike."""

from __future__ import annotations

import json
from pathlib import Path
from types import SimpleNamespace

from google.genai import errors as genai_errors
import pytest

from spike.app import create_spike_app
from spike.providers import (
    DEFAULT_GEMINI_MODEL,
    GeminiStructuredProvider,
    ProviderConfigError,
    QuotaExhaustedError,
    SpikePlaceVerification,
    TavilySearchProvider,
    resolve_gemini_model,
    run_phase0_spike,
    sanitize_http_url,
)


def test_default_and_deprecated_models(monkeypatch):
    monkeypatch.setenv("GEMINI_MODEL", "")
    assert resolve_gemini_model(None) == DEFAULT_GEMINI_MODEL
    assert resolve_gemini_model("gemini-3.8-flash") == "gemini-3.8-flash"
    for bad_model in ("gemini-2.5-flash", "gemini-2.0-flash", "gemini-1.5-pro", "gpt-4o-mini", "gpt-6-luna"):
        with pytest.raises(ProviderConfigError):
            resolve_gemini_model(bad_model)


def test_sanitize_http_url_accepts_only_http_and_https():
    assert sanitize_http_url("https://lamdong.gov.vn/vuon-hoa") == "https://lamdong.gov.vn/vuon-hoa"
    assert sanitize_http_url("http://example.com/place") == "http://example.com/place"
    assert sanitize_http_url("javascript:alert(1)") is None
    assert sanitize_http_url("data:text/html,<h1>x</h1>") is None
    assert sanitize_http_url("ftp://files.example.com/a") is None
    assert sanitize_http_url("") is None


def test_template_never_uses_innerhtml_and_shows_privacy_notice():
    template_path = Path(__file__).resolve().parent.parent / "spike" / "templates" / "index.html"
    html = template_path.read_text(encoding="utf-8")
    assert "innerHTML" not in html
    assert "textContent" in html
    assert "Lưu ý quyền riêng tư" in html
    assert "OpenAI" not in html


def test_tavily_provider_basic_depth_and_url_sanitization():
    captured = {}

    class FakeResponse:
        status_code = 200

        @staticmethod
        def json():
            return {
                "results": [
                    {
                        "title": "Cổng TTĐT Lâm Đồng",
                        "url": "https://lamdong.gov.vn/vuon-hoa",
                        "content": "Địa chỉ Trần Quốc Toản, mở cửa 07:30 - 18:00.",
                    },
                    {
                        "title": "Unsafe link",
                        "url": "javascript:alert(1)",
                        "content": "Should be dropped",
                    },
                ]
            }

    class FakeSession:
        def post(self, url, headers=None, json=None, timeout=None):
            captured["url"] = url
            captured["headers"] = headers
            captured["json"] = json
            captured["timeout"] = timeout
            return FakeResponse()

    provider = TavilySearchProvider(api_key="tvly-test-key", session=FakeSession())
    hits, duration = provider.search("Vườn hoa thành phố Đà Lạt", max_results=5)

    assert captured["url"] == "https://api.tavily.com/search"
    assert captured["headers"]["Authorization"] == "Bearer tvly-test-key"
    assert captured["json"]["search_depth"] == "basic"
    assert captured["json"]["max_results"] == 5
    assert len(hits) == 1
    assert hits[0].url == "https://lamdong.gov.vn/vuon-hoa"
    assert duration >= 0.0


def test_tavily_provider_handles_quota_429():
    class Fake429Response:
        status_code = 429

    class FakeSession:
        def post(self, *args, **kwargs):
            return Fake429Response()

    provider = TavilySearchProvider(api_key="tvly-test-key", session=FakeSession())
    with pytest.raises(QuotaExhaustedError, match="Tavily"):
        provider.search("Đà Lạt")


def test_gemini_provider_uses_interactions_json_schema_without_grounding():
    captured = {}

    class FakeInteractions:
        def create(self, **kwargs):
            captured.update(kwargs)
            payload = {
                "place_name": "Vườn hoa thành phố Đà Lạt",
                "province": "Lâm Đồng",
                "area": "Đà Lạt",
                "address": "Trần Quốc Toản, Đà Lạt, Lâm Đồng",
                "opening_hours": "07:30 - 18:00",
                "notes_vi": "Đường đi bằng phẳng, phù hợp người lớn tuổi và trẻ nhỏ.",
                "source_url": "https://lamdong.gov.vn/vuon-hoa",
            }
            return SimpleNamespace(output_text=json.dumps(payload, ensure_ascii=False))

    fake_client = SimpleNamespace(interactions=FakeInteractions())
    provider = GeminiStructuredProvider(model="gemini-3.8-flash", client=fake_client)

    parsed, model_used, duration = provider.generate_structured(
        system_instruction="Chỉ dùng dữ liệu được cung cấp.",
        data_payload={"web_results": []},
        schema_cls=SpikePlaceVerification,
    )

    assert model_used == "gemini-3.8-flash"
    assert duration >= 0.0
    assert parsed.place_name == "Vườn hoa thành phố Đà Lạt"
    assert captured["store"] is False
    assert captured["timeout"] == 90.0
    assert captured["generation_config"] == {"thinking_level": "low"}
    assert "tools" not in captured  # Must NOT enable paid Google Search grounding
    assert captured["response_format"]["type"] == "text"
    assert captured["response_format"]["mime_type"] == "application/json"
    assert "properties" in captured["response_format"]["schema"]


def test_gemini_provider_maps_interactions_429_and_503():
    class Fake429Error(Exception):
        status_code = 429

    class Fake503Error(Exception):
        status_code = 503

    class FakeInteractions429:
        def create(self, **kwargs):
            raise Fake429Error("RESOURCE_EXHAUSTED")

    class FakeInteractions503:
        def create(self, **kwargs):
            raise Fake503Error("service_unavailable: high demand")

    p429 = GeminiStructuredProvider(model="gemini-3.8-flash", client=SimpleNamespace(interactions=FakeInteractions429()))
    with pytest.raises(QuotaExhaustedError, match="429"):
        p429.generate_structured(system_instruction="sys", data_payload={}, schema_cls=SpikePlaceVerification)

    p503 = GeminiStructuredProvider(model="gemini-3.8-flash", client=SimpleNamespace(interactions=FakeInteractions503()))
    with pytest.raises(Exception, match="503"):
        p503.generate_structured(system_instruction="sys", data_payload={}, schema_cls=SpikePlaceVerification)


def test_run_phase0_spike_enforces_tavily_url_provenance():
    class StubSearch:
        def search(self, query: str, *, max_results: int = 5):
            from spike.providers import SearchHit

            return (
                [
                    SearchHit(
                        title="Nguồn thật từ Tavily",
                        url="https://dulich.lamdong.gov.vn/vuon-hoa",
                        content="Mở cửa 7h30 - 18h00",
                    )
                ],
                0.42,
            )

    class StubModelHallucinatedUrl:
        def generate_structured(self, *, system_instruction, data_payload, schema_cls):
            obj = SpikePlaceVerification(
                place_name="Vườn hoa thành phố Đà Lạt",
                province="Lâm Đồng",
                area="Đà Lạt",
                address="Trần Quốc Toản, Đà Lạt",
                opening_hours="07:30 - 18:00",
                notes_vi="Phù hợp gia đình.",
                source_url="https://invented-domain.example.org/not-from-tavily",
            )
            return obj, "gemini-3.8-flash", 1.15

    result = run_phase0_spike(
        search_provider=StubSearch(),
        model_provider=StubModelHallucinatedUrl(),
    )
    assert result["source_url_matched_tavily"] is False
    # Server must replace unverified URL with an actual Tavily URL
    assert result["data"]["source_url"] == "https://dulich.lamdong.gov.vn/vuon-hoa"
    assert result["tavily_duration_seconds"] == 0.42
    assert result["gemini_duration_seconds"] == 1.15


def test_flask_routes_origin_check_and_quota_429(monkeypatch):
    monkeypatch.setenv("GEMINI_MODEL", "")
    app = create_spike_app()
    client = app.test_client()

    # GET / and GET /api/spike/health
    res_index = client.get("/")
    assert res_index.status_code == 200
    assert "gemini-3.8-flash" in res_index.get_data(as_text=True)

    res_health = client.get("/api/spike/health")
    assert res_health.status_code == 200
    assert res_health.get_json()["gemini_model"] == DEFAULT_GEMINI_MODEL

    # POST without Origin -> 403
    assert client.post("/api/spike/run", json={}).status_code == 403
    # POST with foreign Origin -> 403
    assert (
        client.post(
            "/api/spike/run",
            json={},
            headers={"Origin": "https://attacker.example.com"},
        ).status_code
        == 403
    )

    # POST with valid Origin and simulated 429 quota error
    def raise_quota():
        raise QuotaExhaustedError("Đã chạm giới hạn hạn mức miễn phí của Gemini API (HTTP 429).")

    monkeypatch.setattr("spike.app.run_phase0_spike", raise_quota)
    res_429 = client.post("/api/spike/run", json={}, headers={"Origin": "http://localhost"})
    assert res_429.status_code == 429
    assert "429" in res_429.get_json()["error"]
