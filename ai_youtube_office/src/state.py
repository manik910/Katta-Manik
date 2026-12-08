"""Shared LangGraph state and domain schemas for AI YouTube Office (Agents 1–7)."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Annotated, Any, Literal, TypedDict
import operator

from pydantic import BaseModel, Field


class ScoreBreakdown(BaseModel):
    """Transparent 0–100 sub-scores explaining why a topic was ranked."""

    trend_momentum: float = Field(ge=0, le=100)
    youtube_velocity: float = Field(ge=0, le=100)
    competition_gap: float = Field(ge=0, le=100)
    shorts_fit: float = Field(ge=0, le=100)


class TopicCandidate(BaseModel):
    """A single rising topic discovered and scored by Agent 1 (Researcher)."""

    rank: int = Field(ge=1)
    topic: str
    query_used: str
    region: str = "IN"
    language: str = "English"
    composite_score: float = Field(ge=0, le=100)
    breakdown: ScoreBreakdown
    trends_growth_label: str
    sample_video_count: int = Field(ge=0)
    median_views_per_hour: float = Field(ge=0.0)
    reference_urls: list[str] = Field(default_factory=list)
    rationale: str


class FactSource(BaseModel):
    """A verified factual claim paired with its primary source URL."""

    claim: str
    source_title: str
    source_url: str


class VisualBeat(BaseModel):
    """A timed 9:16 scene beat feeding directly into Agent 4 (Visuals) and Agent 5 (Editor)."""

    beat_index: int = Field(ge=1)
    start_sec: float = Field(ge=0.0)
    end_sec: float = Field(gt=0.0)
    spoken_line: str
    on_screen_text: str
    pexels_search_query: str


class ScriptPackage(BaseModel):
    """Original Shorts script + YouTube metadata produced by Agent 2 (Writer)."""

    topic: str
    language: str
    creator_angle: str
    hook_3s: str
    narration_script: str
    estimated_duration_sec: float = Field(ge=30.0, le=75.0)
    word_count: int = Field(ge=60)
    visual_beats: list[VisualBeat] = Field(min_length=4)
    fact_checks: list[FactSource] = Field(min_length=2)
    title: str = Field(max_length=100)
    description: str
    tags: list[str] = Field(min_length=5, max_length=20)
    originality_max_ngram_overlap: float = Field(ge=0.0, le=1.0)
    uses_synthetic_voice_or_media: bool = True


class VisualClipAsset(BaseModel):
    """A free-license Pexels portrait video clip downloaded by Agent 4 (Visuals)."""

    beat_index: int = Field(ge=1)
    query: str
    source: Literal["pexels"] = "pexels"
    pexels_video_id: int
    pexels_url: str
    photographer: str
    license_type: str = "Pexels License (Free to use)"
    license_verified: bool = True
    duration_sec: float = Field(gt=0.0)
    local_path: str


class ManagerAuditReport(BaseModel):
    """Automated quality/compliance audit produced by Agent 6 (Manager)."""

    automated_passed: bool
    human_approved: bool | None = None
    rejection_reasons: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    reviewer_notes: str = ""


class UploadResult(BaseModel):
    """Private YouTube upload result produced by Agent 7 (Uploader)."""

    video_id: str
    studio_url: str
    watch_url: str
    privacy_status: Literal["private"] = "private"
    contains_synthetic_media: bool
    thumbnail_uploaded: bool
    uploaded_at_utc: str = Field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat()
    )


class StepLogEntry(BaseModel):
    """Audit record appended by every agent node in the LangGraph run."""

    timestamp_utc: str = Field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat()
    )
    agent: str
    step: str
    status: Literal["started", "completed", "warning", "failed"]
    details: dict[str, Any] = Field(default_factory=dict)


class OfficeState(TypedDict, total=False):
    """Shared state flowing across all 7 LangGraph agents."""

    # Run identity & configuration
    run_id: str
    niche: str
    language: str
    region: str
    video_format: str
    target_duration_sec: tuple[int, int]
    creator_angle: str

    # Compliance guardrail tracked across the entire pipeline
    allow_third_party_creator_footage: bool

    # Agent 1: Researcher
    research_topics: list[dict[str, Any]]
    selected_topic: dict[str, Any] | None
    research_artifact_path: str | None

    # Agent 2: Writer
    script_package: dict[str, Any] | None
    script_artifact_path: str | None

    # Agent 3: Voice
    voiceover_path: str | None
    voiceover_duration_sec: float | None
    voice_name: str | None

    # Agent 4: Visuals
    visual_clips: list[dict[str, Any]]
    visual_manifest_path: str | None

    # Agent 5: Editor
    captions_srt_path: str | None
    edited_video_path: str | None
    thumbnail_path: str | None

    # Agent 6: Manager
    manager_audit: dict[str, Any] | None
    manager_approved: bool | None

    # Agent 7: Uploader
    upload_result: dict[str, Any] | None

    # Accumulating audit trail and error ledger
    step_logs: Annotated[list[dict[str, Any]], operator.add]
    errors: Annotated[list[str], operator.add]
