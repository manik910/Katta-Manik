"""Complete 7-Agent LangGraph StateGraph orchestrator for AI YouTube Office.

Pipeline topology:
    START
      -> researcher  (Agent 1: Google Trends India + YouTube Data API v3)
      -> writer      (Agent 2: Grounded facts + original 45-60s Shorts script)
      -> voice       (Agent 3: edge-tts neural voiceover in EN/TE/HI)
      -> visuals     (Agent 4: Pexels free-license 9:16 portrait clips)
      -> editor      (Agent 5: FFmpeg 1080x1920 + faster-whisper captions + thumbnail)
      -> manager     (Agent 6: Automated audit + LangGraph interrupt() human approval)
      -> uploader    (Agent 7: Private YouTube upload + synthetic media disclosure)
      -> END
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Literal
import uuid

from langgraph.checkpoint.memory import MemorySaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import Command

from src.agents.editor import MediaEngineProtocol, make_editor_node
from src.agents.manager import make_manager_node
from src.agents.researcher import (
    TrendsClientProtocol,
    YouTubeClientProtocol,
    make_researcher_node,
)
from src.agents.uploader import YouTubeUploaderProtocol, make_uploader_node
from src.agents.visuals import PexelsClientProtocol, make_visuals_node
from src.agents.voice import TTSClientProtocol, make_voice_node
from src.agents.writer import WriterLLMClientProtocol, make_writer_node
from src.config import Settings, load_settings
from src.state import OfficeState
from src.utils.logger import RunLogger


def _route_after_research(state: OfficeState) -> Literal["writer", "__end__"]:
    return "writer" if state.get("selected_topic") else "__end__"


def _route_after_writer(state: OfficeState) -> Literal["voice", "__end__"]:
    return "voice" if state.get("script_package") else "__end__"


def _route_after_voice(state: OfficeState) -> Literal["visuals", "__end__"]:
    return "visuals" if state.get("voiceover_path") else "__end__"


def _route_after_visuals(state: OfficeState) -> Literal["editor", "__end__"]:
    return "editor" if state.get("visual_clips") else "__end__"


def _route_after_editor(state: OfficeState) -> Literal["manager", "__end__"]:
    return "manager" if state.get("edited_video_path") else "__end__"


def _route_after_manager(state: OfficeState) -> Literal["uploader", "__end__"]:
    return "uploader" if state.get("manager_approved") is True else "__end__"


def build_office_graph(
    settings: Settings,
    run_logger: RunLogger,
    *,
    trends_client: TrendsClientProtocol | None = None,
    youtube_client: YouTubeClientProtocol | None = None,
    writer_client: WriterLLMClientProtocol | None = None,
    tts_client: TTSClientProtocol | None = None,
    pexels_client: PexelsClientProtocol | None = None,
    media_engine: MediaEngineProtocol | None = None,
    uploader_client: YouTubeUploaderProtocol | None = None,
    include_writer: bool = True,
    stop_after: Literal["researcher", "writer", "full"] = "full",
    checkpointer: MemorySaver | None = None,
):
    """Compile the full 7-agent LangGraph workflow (or a prefix for isolated testing)."""
    workflow = StateGraph(OfficeState)

    workflow.add_node(
        "researcher",
        make_researcher_node(
            settings=settings,
            run_logger=run_logger,
            trends_client=trends_client,
            youtube_client=youtube_client,
        ),
    )
    workflow.add_edge(START, "researcher")

    if not include_writer or stop_after == "researcher":
        workflow.add_edge("researcher", END)
        return workflow.compile(checkpointer=checkpointer)

    workflow.add_node(
        "writer",
        make_writer_node(
            settings=settings,
            run_logger=run_logger,
            llm_client=writer_client,
        ),
    )
    workflow.add_conditional_edges(
        "researcher",
        _route_after_research,
        {"writer": "writer", "__end__": END},
    )

    if stop_after == "writer":
        workflow.add_edge("writer", END)
        return workflow.compile(checkpointer=checkpointer)

    workflow.add_node(
        "voice",
        make_voice_node(
            settings=settings,
            run_logger=run_logger,
            tts_client=tts_client,
        ),
    )
    workflow.add_node(
        "visuals",
        make_visuals_node(
            settings=settings,
            run_logger=run_logger,
            pexels_client=pexels_client,
        ),
    )
    workflow.add_node(
        "editor",
        make_editor_node(
            settings=settings,
            run_logger=run_logger,
            media_engine=media_engine,
        ),
    )
    workflow.add_node(
        "manager",
        make_manager_node(
            settings=settings,
            run_logger=run_logger,
            use_langgraph_interrupt=True,
        ),
    )
    workflow.add_node(
        "uploader",
        make_uploader_node(
            settings=settings,
            run_logger=run_logger,
            uploader_client=uploader_client,
        ),
    )

    workflow.add_conditional_edges("writer", _route_after_writer, {"voice": "voice", "__end__": END})
    workflow.add_conditional_edges("voice", _route_after_voice, {"visuals": "visuals", "__end__": END})
    workflow.add_conditional_edges("visuals", _route_after_visuals, {"editor": "editor", "__end__": END})
    workflow.add_conditional_edges("editor", _route_after_editor, {"manager": "manager", "__end__": END})
    workflow.add_conditional_edges("manager", _route_after_manager, {"uploader": "uploader", "__end__": END})
    workflow.add_edge("uploader", END)

    active_checkpointer = checkpointer if checkpointer is not None else MemorySaver()
    return workflow.compile(checkpointer=active_checkpointer)


def create_initial_state(settings: Settings, run_id: str | None = None) -> OfficeState:
    """Create a fresh typed state dictionary for a 7-agent pipeline run."""
    generated_id = run_id or (
        datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S") + "_" + uuid.uuid4().hex[:6]
    )
    return {
        "run_id": generated_id,
        "niche": settings.channel_niche,
        "language": settings.channel_language,
        "region": settings.target_region,
        "video_format": settings.video_format,
        "target_duration_sec": (
            settings.target_duration_min_sec,
            settings.target_duration_max_sec,
        ),
        "creator_angle": settings.creator_angle,
        "allow_third_party_creator_footage": False,
        "research_topics": [],
        "selected_topic": None,
        "research_artifact_path": None,
        "script_package": None,
        "script_artifact_path": None,
        "voiceover_path": None,
        "voiceover_duration_sec": None,
        "voice_name": None,
        "visual_clips": [],
        "visual_manifest_path": None,
        "captions_srt_path": None,
        "edited_video_path": None,
        "thumbnail_path": None,
        "manager_audit": None,
        "manager_approved": None,
        "upload_result": None,
        "step_logs": [],
        "errors": [],
    }


def main() -> None:
    """Interactive CLI runner for the full 7-agent AI YouTube Office."""
    settings = load_settings()
    initial_state = create_initial_state(settings)
    run_id = initial_state["run_id"]
    run_logger = RunLogger(run_id=run_id, logs_dir=settings.logs_dir, level=settings.log_level)

    app = build_office_graph(settings=settings, run_logger=run_logger)
    config = {"configurable": {"thread_id": run_id}}

    state = app.invoke(initial_state, config=config)

    # If Manager paused via interrupt(), prompt the human reviewer in terminal
    snapshot = app.get_state(config)
    if snapshot.interrupts:
        review = snapshot.interrupts[0].value
        print("\n================ MANAGER APPROVAL REQUIRED ================")
        print(f"Title:      {review.get('title')}")
        print(f"Hook (3s):  {review.get('hook_3s')}")
        print(f"Duration:   {review.get('duration_sec')}s | Language: {review.get('language')}")
        print(f"Video:      {review.get('edited_video_path')}")
        print(f"Thumbnail:  {review.get('thumbnail_path')}")
        print(f"Sources:    {', '.join(review.get('sources') or [])}")
        print(f"Synthetic:  {review.get('contains_synthetic_media')} | Upload as: PRIVATE")
        print("===========================================================")
        answer = input("Approve private upload to YouTube? [y/N]: ").strip().lower()
        notes = input("Optional reviewer notes: ").strip()
        state = app.invoke(
            Command(resume={"approved": answer in {"y", "yes"}, "notes": notes}),
            config=config,
        )

    if state.get("upload_result"):
        up = state["upload_result"]
        print(f"\nUploaded as PRIVATE: {up['studio_url']} (synthetic={up['contains_synthetic_media']})")
    else:
        print("\nPipeline stopped before upload. Errors:", state.get("errors"))
    print(f"Structured log: {run_logger.log_file}")


if __name__ == "__main__":
    main()
