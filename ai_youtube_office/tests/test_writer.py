"""Tests for Agent 2 (Writer) and 2-agent LangGraph pipeline (Researcher -> Writer).

Run offline deterministic tests:
    pytest -v

Run live integration test (requires YOUTUBE_API_KEY and GEMINI_API_KEY in .env):
    pytest -v -m live
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from src.agents.writer import (
    DraftScriptResponse,
    GroundedFactPack,
    compute_max_ngram_overlap,
    make_writer_node,
)
from src.config import Settings, load_settings
from src.graph import build_office_graph, create_initial_state
from src.state import FactSource, VisualBeat
from src.utils.logger import RunLogger
from tests.test_researcher import FakeTrendsClient, FakeYouTubeClient


ORIGINAL_NARRATION = (
    "Stop rewriting Pandas pipelines when one lazy scan runs ten times faster. "
    "Here is the exact switch I recommend to every Indian data engineer shipping daily jobs. "
    "When you read a huge CSV eagerly, memory spikes before your first filter even starts. "
    "Instead, Polars builds an expression graph and pushes filters straight down to disk. "
    "In official benchmarks, lazy execution avoids loading unused columns and cuts RAM overhead sharply. "
    "Replace read_csv with scan_csv, chain your filter and group_by steps, then finish with collect at the end. "
    "Keep Pandas for tiny notebooks, and use lazy queries whenever tables cross one million rows. "
    "Save this short before your next production pipeline timeout and follow for practical AI engineering tips."
)


class FakeWriterLLMClient:
    """Deterministic stub simulating grounded facts and structured Shorts drafting."""

    def __init__(self, copy_facts_verbatim: bool = False) -> None:
        self.copy_facts_verbatim = copy_facts_verbatim

    def gather_grounded_facts(
        self,
        topic: str,
        niche: str,
        region: str,
    ) -> GroundedFactPack:
        return GroundedFactPack(
            facts_summary=(
                "Polars is written in Rust and uses Apache Arrow columnar memory format. "
                "Its lazy API optimizes queries with predicate pushdown and projection pushdown "
                "before materializing output dataframes."
            ),
            sources=[
                FactSource(
                    claim="Polars uses Apache Arrow columnar memory and a Rust query optimizer.",
                    source_title="Polars User Guide — Lazy API",
                    source_url="https://docs.pola.rs/user-guide/lazy/",
                ),
                FactSource(
                    claim="Projection and predicate pushdown skip unused columns during CSV/Parquet scans.",
                    source_title="Polars Query Optimizations",
                    source_url="https://docs.pola.rs/user-guide/lazy/optimizations/",
                ),
            ],
        )

    def draft_original_script(
        self,
        topic: str,
        language: str,
        creator_angle: str,
        duration_bounds: tuple[int, int],
        fact_pack: GroundedFactPack,
    ) -> DraftScriptResponse:
        script_text = (
            fact_pack.facts_summary + " " + fact_pack.facts_summary
            if self.copy_facts_verbatim
            else ORIGINAL_NARRATION
        )
        return DraftScriptResponse(
            hook_3s="Stop rewriting Pandas pipelines when one lazy scan runs ten times faster.",
            narration_script=script_text,
            visual_beats=[
                VisualBeat(
                    beat_index=1,
                    start_sec=0.0,
                    end_sec=4.0,
                    spoken_line="Stop rewriting Pandas pipelines when one lazy scan runs ten times faster.",
                    on_screen_text="10x Faster Data Pipelines",
                    pexels_search_query="software engineer coding dark screen portrait",
                ),
                VisualBeat(
                    beat_index=2,
                    start_sec=4.0,
                    end_sec=18.0,
                    spoken_line="When you read a huge CSV eagerly, memory spikes before your first filter.",
                    on_screen_text="Eager Read = RAM Spike",
                    pexels_search_query="server room blinking lights vertical",
                ),
                VisualBeat(
                    beat_index=3,
                    start_sec=18.0,
                    end_sec=36.0,
                    spoken_line="Polars builds an expression graph and pushes filters straight down to disk.",
                    on_screen_text="Predicate + Projection Pushdown",
                    pexels_search_query="data analytics graph glowing monitor portrait",
                ),
                VisualBeat(
                    beat_index=4,
                    start_sec=36.0,
                    end_sec=52.0,
                    spoken_line="Replace read_csv with scan_csv, chain filters, then call collect at the end.",
                    on_screen_text="scan_csv() -> filter() -> collect()",
                    pexels_search_query="close up hands typing laptop code vertical",
                ),
            ],
            fact_checks=fact_pack.sources,
            title="One Polars Lazy Scan Trick That Saves Production RAM",
            description="Switch eager CSV loads to lazy scans with predicate pushdown to cut memory overhead.",
            tags=[
                "python",
                "polars",
                "pandas",
                "data engineering",
                "ai tips india",
                "shorts",
            ],
        )


def _make_test_settings(tmp_path: Path, language: str = "English") -> Settings:
    return Settings(
        CHANNEL_NICHE="AI and data science tips",
        CHANNEL_LANGUAGE=language,
        TARGET_REGION="IN",
        OUTPUT_DIR=tmp_path / "output",
        LOGS_DIR=tmp_path / "logs",
    )


def test_writer_produces_original_verified_short_package(tmp_path: Path) -> None:
    settings = _make_test_settings(tmp_path)
    state = create_initial_state(settings, run_id="test_writer_ok")
    state["selected_topic"] = {"topic": "Python Polars vs Pandas speed tip", "rank": 1}
    logger = RunLogger(run_id="test_writer_ok", logs_dir=settings.logs_dir)

    node = make_writer_node(
        settings=settings,
        run_logger=logger,
        llm_client=FakeWriterLLMClient(),
    )
    out = node(state)

    pkg = out["script_package"]
    assert pkg is not None
    assert 40.0 <= pkg["estimated_duration_sec"] <= 65.0
    assert len(pkg["hook_3s"].split()) <= 14
    assert len(pkg["fact_checks"]) >= 2
    assert pkg["originality_max_ngram_overlap"] < 0.20
    assert "Sources:" in pkg["description"]
    assert "#Shorts" in pkg["description"]
    assert len(pkg["visual_beats"]) >= 4

    # Both JSON and human-readable TXT artifacts persisted
    json_artifact = Path(out["script_artifact_path"])
    txt_artifact = json_artifact.parent / "script.txt"
    assert json_artifact.exists()
    assert txt_artifact.exists()
    saved = json.loads(json_artifact.read_text(encoding="utf-8"))
    assert saved["title"] == pkg["title"]


def test_writer_rejects_copied_unoriginal_script(tmp_path: Path) -> None:
    settings = _make_test_settings(tmp_path)
    state = create_initial_state(settings, run_id="test_writer_copy")
    state["selected_topic"] = {"topic": "Python Polars vs Pandas speed tip", "rank": 1}
    logger = RunLogger(run_id="test_writer_copy", logs_dir=settings.logs_dir)

    node = make_writer_node(
        settings=settings,
        run_logger=logger,
        llm_client=FakeWriterLLMClient(copy_facts_verbatim=True),
    )
    out = node(state)

    assert out["script_package"] is None
    assert any("originality ceiling" in err for err in out["errors"])


def test_full_stage2_graph_researcher_to_writer(tmp_path: Path) -> None:
    settings = _make_test_settings(tmp_path, language="Telugu")
    state = create_initial_state(settings, run_id="test_stage2_e2e")
    logger = RunLogger(run_id="test_stage2_e2e", logs_dir=settings.logs_dir)

    graph = build_office_graph(
        settings=settings,
        run_logger=logger,
        trends_client=FakeTrendsClient(),
        youtube_client=FakeYouTubeClient(),
        writer_client=FakeWriterLLMClient(),
        stop_after="writer",
    )
    final_state = graph.invoke(state)

    assert len(final_state["research_topics"]) == 5
    assert final_state["selected_topic"] is not None
    assert final_state["script_package"] is not None
    assert final_state["script_package"]["language"] == "Telugu"
    assert final_state["allow_third_party_creator_footage"] is False
    assert logger.log_file.exists()


def test_ngram_overlap_helper_detects_copying() -> None:
    source = "Polars uses Apache Arrow columnar memory format for fast analytics"
    assert compute_max_ngram_overlap(source, [source], n=4) == 1.0
    assert compute_max_ngram_overlap("Completely distinct opening hook for developers", [source], n=4) == 0.0


@pytest.mark.live
def test_writer_live_gemini_grounding() -> None:
    """Optional live test calling Gemini API + Google Search grounding."""
    settings = load_settings()
    settings.require_gemini_api_key()
    state = create_initial_state(settings)
    state["selected_topic"] = {"topic": "LangGraph multi agent workflow tip", "rank": 1}
    logger = RunLogger(run_id=state["run_id"], logs_dir=settings.logs_dir)

    node = make_writer_node(settings=settings, run_logger=logger)
    result = node(state)

    assert result["script_package"] is not None
    assert len(result["script_package"]["fact_checks"]) >= 2
