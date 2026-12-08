"""Comprehensive offline tests for Agents 3–7 and full 7-agent LangGraph pipeline.

Run entire test suite offline (no API keys required):
    pytest -v
"""

from __future__ import annotations

import json
from pathlib import Path

from langgraph.checkpoint.memory import MemorySaver
from langgraph.types import Command

from src.agents.editor import CaptionCue, format_srt_timestamp, make_editor_node
from src.agents.manager import make_manager_node, run_automated_audit
from src.agents.uploader import make_uploader_node
from src.agents.visuals import make_visuals_node
from src.agents.voice import make_voice_node
from src.config import Settings
from src.graph import build_office_graph, create_initial_state
from src.state import UploadResult, VisualClipAsset
from src.utils.logger import RunLogger
from tests.test_researcher import FakeTrendsClient, FakeYouTubeClient
from tests.test_writer import FakeWriterLLMClient


class FakeTTSClient:
    """Offline edge-tts stub creating a non-empty MP3 file."""

    def synthesize(self, text: str, voice: str, rate: str, output_path: Path) -> float:
        output_path.parent.mkdir(parents=True, exist_ok=True)
        output_path.write_bytes(b"ID3_FAKE_MP3_STREAM_" + text.encode("utf-8")[:64])
        return 52.4


class FakePexelsClient:
    """Offline Pexels API stub downloading unique licensed portrait MP4 stubs."""

    def fetch_portrait_clip(
        self,
        query: str,
        beat_index: int,
        exclude_ids: set[int],
        dest_path: Path,
    ) -> VisualClipAsset:
        dest_path.parent.mkdir(parents=True, exist_ok=True)
        dest_path.write_bytes(b"\x00\x00\x00\x18ftypmp42_pexels_stub")
        vid_id = 1000 + beat_index
        while vid_id in exclude_ids:
            vid_id += 1
        return VisualClipAsset(
            beat_index=beat_index,
            query=query,
            source="pexels",
            pexels_video_id=vid_id,
            pexels_url=f"https://www.pexels.com/video/{vid_id}/",
            photographer="Pexels Test Creator",
            license_type="Pexels License (Free to use)",
            license_verified=True,
            duration_sec=14.0,
            local_path=str(dest_path),
        )


class FakeMediaEngine:
    """Offline FFmpeg + faster-whisper stub producing SRT cues and an MP4 file."""

    def transcribe_to_cues(self, audio_path: Path, language_iso: str) -> list[CaptionCue]:
        return [
            CaptionCue(1, 0.0, 3.0, "Stop rewriting Pandas pipelines"),
            CaptionCue(2, 3.0, 12.0, "Use Polars lazy scan_csv instead"),
            CaptionCue(3, 12.0, 28.0, "Predicate pushdown cuts RAM usage"),
        ]

    def render_vertical_short(
        self,
        clip_paths: list[Path],
        audio_path: Path,
        srt_path: Path,
        output_video_path: Path,
        target_duration_sec: float,
    ) -> None:
        assert len(clip_paths) >= 4
        assert audio_path.exists()
        assert srt_path.exists()
        output_video_path.parent.mkdir(parents=True, exist_ok=True)
        output_video_path.write_bytes(b"\x00\x00\x00\x18ftypmp42_final_1080x1920")

    def extract_preview_frame(self, video_path: Path, frame_path: Path) -> bool:
        return False  # Exercises Pillow clean dark editorial fallback


class FakeYouTubeUploader:
    """Offline YouTube Data API v3 uploader capturing upload parameters."""

    def __init__(self) -> None:
        self.last_call: dict | None = None

    def upload_private_short(
        self,
        video_path: Path,
        thumbnail_path: Path | None,
        title: str,
        description: str,
        tags: list[str],
        category_id: str,
        contains_synthetic_media: bool,
    ) -> UploadResult:
        self.last_call = {
            "video_path": str(video_path),
            "thumbnail_path": str(thumbnail_path) if thumbnail_path else None,
            "title": title,
            "description": description,
            "tags": tags,
            "contains_synthetic_media": contains_synthetic_media,
        }
        return UploadResult(
            video_id="yt_priv_987654",
            studio_url="https://studio.youtube.com/video/yt_priv_987654/edit",
            watch_url="https://youtube.com/shorts/yt_priv_987654",
            privacy_status="private",
            contains_synthetic_media=contains_synthetic_media,
            thumbnail_uploaded=bool(thumbnail_path and thumbnail_path.exists()),
        )


def _make_settings(tmp_path: Path, language: str = "Hindi") -> Settings:
    return Settings(
        CHANNEL_NICHE="AI and data science tips",
        CHANNEL_LANGUAGE=language,
        TARGET_REGION="IN",
        OUTPUT_DIR=tmp_path / "output",
        LOGS_DIR=tmp_path / "logs",
        HISTORY_FILE=tmp_path / "output" / "published_history.json",
    )


def test_srt_timestamp_formatting() -> None:
    assert format_srt_timestamp(0.0) == "00:00:00,000"
    assert format_srt_timestamp(62.45) == "00:01:02,450"


def test_visuals_blocks_third_party_creator_footage(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    state = create_initial_state(settings, run_id="test_policy")
    state["allow_third_party_creator_footage"] = True
    state["script_package"] = {"visual_beats": [{"beat_index": 1, "pexels_search_query": "ai"}]}
    logger = RunLogger("test_policy", settings.logs_dir)

    node = make_visuals_node(settings, logger, pexels_client=FakePexelsClient())
    out = node(state)
    assert out["visual_clips"] == []
    assert any("prohibited" in e for e in out["errors"])


def test_manager_rejects_repeated_unverified_and_unlicensed_videos(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    # Seed published history with recent topic
    settings.history_file.parent.mkdir(parents=True, exist_ok=True)
    settings.history_file.write_text(
        json.dumps([{"topic": "LangGraph multi agent tutorial", "uploaded_at_utc": "2026-12-07T00:00:00+00:00"}]),
        encoding="utf-8",
    )

    bad_state = create_initial_state(settings, run_id="test_reject")
    bad_state["script_package"] = {
        "topic": "LangGraph multi agent tutorial",
        "hook_3s": "",
        "estimated_duration_sec": 20.0,
        "fact_checks": [],
        "originality_max_ngram_overlap": 0.45,
    }
    bad_state["visual_clips"] = [{"beat_index": 1, "source": "youtube_rip", "license_verified": False}]
    bad_state["edited_video_path"] = str(tmp_path / "missing.mp4")

    audit = run_automated_audit(bad_state, settings)
    assert audit.automated_passed is False
    joined = " ".join(audit.rejection_reasons)
    assert "Weak script" in joined
    assert "Unverified script" in joined
    assert "Originality check failed" in joined
    assert "non-Pexels" in joined
    assert "Repeated topic" in joined


def test_uploader_blocks_without_manager_approval(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    state = create_initial_state(settings, run_id="test_no_approval")
    state["manager_approved"] = False
    logger = RunLogger("test_no_approval", settings.logs_dir)

    node = make_uploader_node(settings, logger, uploader_client=FakeYouTubeUploader())
    out = node(state)
    assert out["upload_result"] is None
    assert any("approval is required" in e for e in out["errors"])


def test_full_7_agent_langgraph_interrupt_approve_and_private_upload(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path, language="Hindi")
    state = create_initial_state(settings, run_id="test_full_office")
    logger = RunLogger("test_full_office", settings.logs_dir)
    uploader = FakeYouTubeUploader()

    graph = build_office_graph(
        settings=settings,
        run_logger=logger,
        trends_client=FakeTrendsClient(),
        youtube_client=FakeYouTubeClient(),
        writer_client=FakeWriterLLMClient(),
        tts_client=FakeTTSClient(),
        pexels_client=FakePexelsClient(),
        media_engine=FakeMediaEngine(),
        uploader_client=uploader,
        checkpointer=MemorySaver(),
    )
    config = {"configurable": {"thread_id": "test_full_office"}}

    # Phase 1: Runs Agents 1 -> 2 -> 3 -> 4 -> 5 -> 6 and pauses at Manager interrupt()
    graph.invoke(state, config=config)
    snapshot = graph.get_state(config)
    assert snapshot.interrupts, "Expected Manager node to pause via LangGraph interrupt()"
    review = snapshot.interrupts[0].value
    assert review["privacy_status"] == "private"
    assert review["contains_synthetic_media"] is True
    assert Path(review["edited_video_path"]).exists()
    assert Path(review["thumbnail_path"]).exists()
    assert uploader.last_call is None  # Must NOT upload before human approval

    # Phase 2: Human approves -> resumes into Agent 7 (Uploader)
    final_state = graph.invoke(
        Command(resume={"approved": True, "notes": "Looks sharp, ship as private."}),
        config=config,
    )

    assert final_state["manager_approved"] is True
    assert final_state["voice_name"] == "hi-IN-MadhurNeural"
    assert final_state["upload_result"]["privacy_status"] == "private"
    assert final_state["upload_result"]["contains_synthetic_media"] is True
    assert final_state["upload_result"]["thumbnail_uploaded"] is True
    assert uploader.last_call is not None
    assert "AI-generated voiceover" in uploader.last_call["description"]
    assert settings.history_file.exists()
    assert logger.log_file.exists()
