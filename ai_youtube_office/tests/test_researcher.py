"""Tests for Agent 1 (Researcher) and LangGraph Stage 1 pipeline.

Run offline deterministic tests:
    pytest -v

Run live integration test (requires valid YOUTUBE_API_KEY in .env):
    pytest -v -m live
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import json
from pathlib import Path

import pytest

from src.agents.researcher import TrendSignal, YouTubeVideoMetric
from src.config import Settings, load_settings
from src.graph import build_office_graph, create_initial_state
from src.utils.logger import RunLogger


class FakeTrendsClient:
    """Deterministic Google Trends stub returning 6 rising India AI topics."""

    def __init__(self, should_fail: bool = False) -> None:
        self.should_fail = should_fail

    def fetch_rising_topics(
        self,
        niche: str,
        region: str,
        hl: str,
        limit: int = 8,
    ) -> list[TrendSignal]:
        if self.should_fail:
            raise RuntimeError("429 Too Many Requests from Google Trends")
        return [
            TrendSignal("LangGraph multi agent tutorial", 5000.0, "Breakout", 96.0),
            TrendSignal("DeepSeek vs Gemini coding benchmark", 420.0, "+420%", 82.0),
            TrendSignal("Python Polars vs Pandas speed tip", 260.0, "+260%", 76.0),
            TrendSignal("RAG evaluation metrics explained", 180.0, "+180%", 71.0),
            TrendSignal("SQL window functions interview trick", 140.0, "+140%", 68.0),
            TrendSignal("Generic AI news roundup", 40.0, "+40%", 48.0),
        ][:limit]


class FakeYouTubeClient:
    """Deterministic YouTube Data API v3 stub returning realistic Shorts velocity."""

    def search_recent_videos(
        self,
        query: str,
        region: str,
        language_iso: str,
        published_after_iso: str,
        max_results: int = 10,
    ) -> list[YouTubeVideoMetric]:
        now = datetime.now(timezone.utc)
        base_views = 24000 if "LangGraph" in query else 9500 if "DeepSeek" in query else 3200
        return [
            YouTubeVideoMetric(
                video_id=f"vid_{abs(hash(query)) % 10000}_{idx}",
                title=f"{query} quick guide #{idx}",
                channel_title=f"DataCraftIN_{idx}",
                published_at=now - timedelta(hours=12 * (idx + 1)),
                view_count=base_views * (idx + 1),
                like_count=int(base_views * 0.06),
            )
            for idx in range(5)
        ]


def _make_test_settings(tmp_path: Path) -> Settings:
    return Settings(
        CHANNEL_NICHE="AI and data science tips",
        CHANNEL_LANGUAGE="English",
        TARGET_REGION="IN",
        OUTPUT_DIR=tmp_path / "output",
        LOGS_DIR=tmp_path / "logs",
    )


def test_researcher_returns_top_5_scored_topics_and_logs(tmp_path: Path) -> None:
    settings = _make_test_settings(tmp_path)
    state = create_initial_state(settings, run_id="test_stage1")
    logger = RunLogger(run_id="test_stage1", logs_dir=settings.logs_dir)

    graph = build_office_graph(
        settings=settings,
        run_logger=logger,
        trends_client=FakeTrendsClient(),
        youtube_client=FakeYouTubeClient(),
        include_writer=False,
    )
    result = graph.invoke(state)

    topics = result["research_topics"]
    assert len(topics) == 5
    # Descending composite score order with 1..5 ranks
    scores = [t["composite_score"] for t in topics]
    assert scores == sorted(scores, reverse=True)
    assert [t["rank"] for t in topics] == [1, 2, 3, 4, 5]

    # Top breakout topic wins
    assert result["selected_topic"]["topic"] == "LangGraph multi agent tutorial"
    assert result["allow_third_party_creator_footage"] is False

    # JSON artifact persisted
    artifact = Path(result["research_artifact_path"])
    assert artifact.exists()
    payload = json.loads(artifact.read_text(encoding="utf-8"))
    assert len(payload["topics"]) == 5

    # Structured JSONL step logs written
    assert logger.log_file.exists()
    log_lines = logger.log_file.read_text(encoding="utf-8").strip().splitlines()
    assert len(log_lines) >= 3


def test_researcher_falls_back_gracefully_when_trends_rate_limits(tmp_path: Path) -> None:
    settings = _make_test_settings(tmp_path)
    state = create_initial_state(settings, run_id="test_fallback")
    logger = RunLogger(run_id="test_fallback", logs_dir=settings.logs_dir)

    graph = build_office_graph(
        settings=settings,
        run_logger=logger,
        trends_client=FakeTrendsClient(should_fail=True),
        youtube_client=FakeYouTubeClient(),
        include_writer=False,
    )
    result = graph.invoke(state)

    assert len(result["research_topics"]) >= 1
    assert any("Google Trends unavailable" in err for err in result["errors"])
    assert result["research_topics"][0]["trends_growth_label"] == "YouTube-only fallback"


@pytest.mark.live
def test_researcher_live_api_smoke() -> None:
    """Optional live test hitting YouTube Data API v3 + Google Trends in India."""
    settings = load_settings()
    settings.require_youtube_api_key()
    state = create_initial_state(settings)
    logger = RunLogger(run_id=state["run_id"], logs_dir=settings.logs_dir)

    graph = build_office_graph(
        settings=settings,
        run_logger=logger,
        include_writer=False,
    )
    result = graph.invoke(state)

    assert len(result["research_topics"]) == 5
    assert result["selected_topic"] is not None
