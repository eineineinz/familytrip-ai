"""Command-line runner to execute one real Phase 0 Tavily + Gemini Structured Output check."""

from __future__ import annotations

import json
import logging
from pathlib import Path
import sys

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from dotenv import load_dotenv

from spike.providers import ProviderCallError, ProviderConfigError, QuotaExhaustedError, run_phase0_spike


def main() -> int:
    load_dotenv()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")

    try:
        result = run_phase0_spike()
    except (ProviderConfigError, QuotaExhaustedError, ProviderCallError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    print("\n=== PHASE 0 TAVILY + GEMINI SPIKE PASSED ===")
    print(f"Gemini model:           {result['model']}")
    print(f"Tavily results count:   {result['tavily_results_count']} (search_count={result['search_count']})")
    print(f"Tavily call duration:   {result['tavily_duration_seconds']}s")
    print(f"Gemini call duration:   {result['gemini_duration_seconds']}s")
    print(f"Total duration:         {result['total_duration_seconds']}s")
    print(f"URL matched Tavily set: {result['source_url_matched_tavily']}")
    print("Validated Structured Output:")
    print(json.dumps(result["data"], ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
