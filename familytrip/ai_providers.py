"""Swappable WebSearchProvider (Tavily) and StructuredModelProvider (Gemini) interfaces."""

from __future__ import annotations

import json
import os
import time
from typing import Any, Protocol, TypeVar

from google import genai
from pydantic import BaseModel, ConfigDict, ValidationError
import requests

from familytrip.text_utils import sanitize_http_url

DEFAULT_GEMINI_MODEL = "gemini-3.8-flash"
DEFAULT_THINKING_LEVEL = "low"
VALID_THINKING_LEVELS = {"minimal", "low", "medium", "high"}
DEFAULT_MODEL_TIMEOUT_SECONDS = 120.0
TAVILY_SEARCH_URL = "https://api.tavily.com/search"
DEFAULT_TAVILY_TIMEOUT_SECONDS = 30.0

DEPRECATED_MODEL_PREFIXES = (
    "gemini-1.5",
    "gemini-2.0",
    "gemini-2.5",
    "gemini-4-argon",
    "gpt-",
)

TModel = TypeVar("TModel", bound=BaseModel)


class ProviderError(RuntimeError):
    """Base error for external AI and search providers."""


class ProviderConfigError(ProviderError):
    """Raised when API keys or model names are missing or invalid."""


class ProviderCallError(ProviderError):
    """Raised on upstream HTTP or connection failures."""


class ProviderTimeoutError(ProviderCallError):
    """Raised when an upstream call exceeds its configured timeout."""


class ProviderBadOutputError(ProviderCallError):
    """Raised when the model output is empty or fails JSON Schema parsing."""


class QuotaExhaustedError(ProviderCallError):
    """Raised on HTTP 429 or free-tier quota exhaustion."""


class WebSearchHit(BaseModel):
    """Normalized web search result."""

    model_config = ConfigDict(extra="forbid")

    title: str
    url: str
    content: str
    query: str = ""


class WebSearchProvider(Protocol):
    """Small swappable interface for web search providers."""

    def search(self, query: str, *, max_results: int = 5) -> tuple[list[WebSearchHit], float]:
        """Execute one basic web search query and return (sanitized_hits, duration_seconds)."""


class StructuredModelProvider(Protocol):
    """Small swappable interface for JSON Schema structured LLM calls."""

    def generate_structured(
        self,
        *,
        system_instruction: str,
        data_payload: dict[str, Any],
        schema_cls: type[TModel],
    ) -> tuple[TModel, str, float]:
        """Generate validated structured output and return (parsed_obj, model_name, duration_seconds)."""


def resolve_gemini_model(explicit_model: str | None = None) -> str:
    """Resolve GEMINI_MODEL and reject deprecated or forbidden model names."""
    model = (explicit_model or os.getenv("GEMINI_MODEL") or DEFAULT_GEMINI_MODEL).strip()
    if not model:
        model = DEFAULT_GEMINI_MODEL
    lowered = model.lower()
    for prefix in DEPRECATED_MODEL_PREFIXES:
        if lowered.startswith(prefix):
            raise ProviderConfigError(
                f"Mô hình '{model}' đã ngừng hỗ trợ hoặc không được phép sử dụng."
            )
    return model


class TavilySearchProvider:
    """Tavily REST API provider (basic depth, free tier)."""

    def __init__(
        self,
        api_key: str | None = None,
        endpoint: str = TAVILY_SEARCH_URL,
        timeout_seconds: float = DEFAULT_TAVILY_TIMEOUT_SECONDS,
        session: Any | None = None,
    ) -> None:
        resolved_key = (api_key if api_key is not None else os.getenv("TAVILY_API_KEY") or "").strip()
        if not resolved_key or resolved_key.startswith("tvly-replace-"):
            raise ProviderConfigError("Chưa cấu hình khóa TAVILY_API_KEY hợp lệ.")
        self._api_key = resolved_key
        self._endpoint = endpoint
        self._timeout = timeout_seconds
        self._session = session

    def search(self, query: str, *, max_results: int = 5) -> tuple[list[WebSearchHit], float]:
        cleaned = " ".join((query or "").split())
        if not cleaned:
            return [], 0.0

        started = time.monotonic()
        http = self._session or requests
        try:
            resp = http.post(
                self._endpoint,
                headers={
                    "Authorization": f"Bearer {self._api_key}",
                    "Content-Type": "application/json",
                },
                json={
                    "query": cleaned,
                    "search_depth": "basic",
                    "max_results": max_results,
                },
                timeout=self._timeout,
            )
        except requests.Timeout as exc:
            raise ProviderTimeoutError("Tìm kiếm web (Tavily) vượt quá thời gian chờ 30 giây.") from exc
        except requests.RequestException as exc:
            raise ProviderCallError("Không thể kết nối tới dịch vụ tìm kiếm Tavily.") from exc

        duration = round(time.monotonic() - started, 3)

        if resp.status_code in (429, 432):
            raise QuotaExhaustedError(
                "Đã hết hạn mức tìm kiếm miễn phí của Tavily (HTTP "
                f"{resp.status_code}). Tiến độ chuyến đi đã được giữ lại — vui lòng thử lại sau ít phút "
                "hoặc kiểm tra hạn mức tháng."
            )
        if resp.status_code in (401, 403):
            raise ProviderConfigError(
                f"Khóa TAVILY_API_KEY không hợp lệ hoặc bị từ chối (HTTP {resp.status_code})."
            )
        if resp.status_code >= 400:
            raise ProviderCallError(f"Dịch vụ tìm kiếm Tavily trả về lỗi HTTP {resp.status_code}.")

        try:
            payload = resp.json()
        except ValueError as exc:
            raise ProviderBadOutputError("Phản hồi từ Tavily không phải JSON hợp lệ.") from exc

        raw_results = payload.get("results")
        if not isinstance(raw_results, list):
            raise ProviderBadOutputError("Phản hồi từ Tavily thiếu danh sách 'results'.")

        hits: list[WebSearchHit] = []
        seen_urls: set[str] = set()
        for item in raw_results:
            if not isinstance(item, dict):
                continue
            safe_url = sanitize_http_url(item.get("url"))
            if not safe_url or safe_url in seen_urls:
                continue
            seen_urls.add(safe_url)
            hits.append(
                WebSearchHit(
                    title=str(item.get("title") or safe_url).strip()[:300],
                    url=safe_url,
                    content=str(item.get("content") or "").strip()[:1200],
                    query=cleaned,
                )
            )

        return hits, duration


class GeminiStructuredProvider:
    """Gemini Interactions API Structured Outputs provider (free tier, no Google Search grounding)."""

    def __init__(
        self,
        api_key: str | None = None,
        model: str | None = None,
        thinking_level: str | None = None,
        timeout_seconds: float = DEFAULT_MODEL_TIMEOUT_SECONDS,
        client: Any | None = None,
    ) -> None:
        self._model = resolve_gemini_model(model)
        raw_thinking = (
            thinking_level or os.getenv("GEMINI_THINKING_LEVEL") or DEFAULT_THINKING_LEVEL
        ).strip().lower()
        if raw_thinking not in VALID_THINKING_LEVELS:
            raise ProviderConfigError(f"GEMINI_THINKING_LEVEL '{raw_thinking}' không hợp lệ.")
        self._thinking_level = raw_thinking
        self._timeout_seconds = float(timeout_seconds)

        if client is not None:
            self._client = client
        else:
            resolved_key = (api_key if api_key is not None else os.getenv("GEMINI_API_KEY") or "").strip()
            if not resolved_key or resolved_key.startswith("replace-"):
                raise ProviderConfigError("Chưa cấu hình khóa GEMINI_API_KEY hợp lệ.")
            # Disable multi-attempt internal SDK backoff so HTTP 429/503 returns promptly.
            self._client = genai.Client(
                api_key=resolved_key,
                http_options={
                    "timeout": int(self._timeout_seconds * 1000),
                    "retry_options": {"attempts": 1},
                },
            )

    @property
    def model_name(self) -> str:
        return self._model

    def generate_structured(
        self,
        *,
        system_instruction: str,
        data_payload: dict[str, Any],
        schema_cls: type[TModel],
    ) -> tuple[TModel, str, float]:
        started = time.monotonic()
        serialized_input = json.dumps(data_payload, ensure_ascii=False)

        try:
            # Strictly never enable Google Search grounding tools (not free on Gemini 3+).
            interaction = self._client.interactions.create(
                model=self._model,
                system_instruction=system_instruction,
                input=serialized_input,
                generation_config={"thinking_level": self._thinking_level},
                store=False,
                timeout=self._timeout_seconds,
                response_format={
                    "type": "text",
                    "mime_type": "application/json",
                    "schema": schema_cls.model_json_schema(),
                },
            )
        except Exception as exc:
            status_code = getattr(exc, "status_code", None) or getattr(exc, "code", None)
            exc_name = exc.__class__.__name__
            exc_upper = str(exc).upper()

            if status_code == 429 or exc_name == "RateLimitError" or "RESOURCE_EXHAUSTED" in exc_upper:
                raise QuotaExhaustedError(
                    "Đã chạm giới hạn hạn mức miễn phí của Gemini API (HTTP 429). "
                    "Tiến độ chuyến đi đã được giữ lại — vui lòng đợi khoảng 1–2 phút rồi bấm Tiếp tục/Thử lại "
                    "(hoặc thử lại vào ngày mai nếu đã hết hạn mức ngày)."
                ) from exc
            if isinstance(exc, TimeoutError) or "timeout" in exc_name.lower():
                raise ProviderTimeoutError(
                    f"Cuộc gọi Gemini vượt quá thời gian chờ {int(self._timeout_seconds)} giây. "
                    "Bạn có thể bấm Thử lại để chạy lại bước này."
                ) from exc
            if status_code == 503 or "SERVICE_UNAVAILABLE" in exc_upper or "HIGH DEMAND" in exc_upper:
                raise ProviderCallError(
                    f"Máy chủ Gemini cho mô hình '{self._model}' đang quá tải tạm thời (HTTP 503). "
                    "Vui lòng thử lại sau ít phút."
                ) from exc
            if status_code in (400, 401, 403, 404):
                raise ProviderConfigError(
                    f"Lỗi cấu hình hoặc quyền truy cập Gemini API (mô hình '{self._model}', HTTP {status_code})."
                ) from exc
            raise ProviderCallError(f"Không thể hoàn tất cuộc gọi tới Gemini ({exc_name}).") from exc

        duration = round(time.monotonic() - started, 3)
        raw_text = getattr(interaction, "output_text", None)
        if not raw_text or not isinstance(raw_text, str):
            raise ProviderBadOutputError("Gemini không trả về nội dung JSON.")

        try:
            parsed = schema_cls.model_validate_json(raw_text)
        except (ValidationError, ValueError) as exc:
            raise ProviderBadOutputError("Dữ liệu JSON từ Gemini không đúng lược đồ yêu cầu.") from exc

        return parsed, self._model, duration
