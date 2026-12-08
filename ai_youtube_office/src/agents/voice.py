"""Agent 3: Voice

Generates a crisp voiceover MP3 for the 45-60s Shorts narration using `edge-tts`
with Indian neural voices for English, Telugu, and Hindi.
"""

from __future__ import annotations

import asyncio
from pathlib import Path
import shutil
import subprocess
from typing import Any, Protocol

import edge_tts

from src.config import DEFAULT_EDGE_TTS_VOICES, Settings
from src.state import OfficeState
from src.utils.logger import RunLogger
from src.utils.retry import build_retry_decorator


class TTSClientProtocol(Protocol):
    """Injectable TTS client for offline deterministic tests."""

    def synthesize(
        self,
        text: str,
        voice: str,
        rate: str,
        output_path: Path,
    ) -> float: ...


def probe_audio_duration_sec(audio_path: Path, fallback_sec: float = 50.0) -> float:
    """Measure exact MP3 duration via ffprobe when available."""
    if not shutil.which("ffprobe") or not audio_path.exists():
        return fallback_sec
    try:
        proc = subprocess.run(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                str(audio_path),
            ],
            capture_output=True,
            text=True,
            check=True,
            shell=False,
        )
        return round(float(proc.stdout.strip()), 2)
    except Exception:
        return fallback_sec


class EdgeTTSClient:
    """Live Microsoft edge-tts neural voice synthesizer with tenacity retries."""

    def __init__(self, max_retries: int = 3, base_delay_sec: float = 2.0) -> None:
        self._retry = build_retry_decorator(
            max_attempts=max_retries,
            base_delay_sec=base_delay_sec,
        )

    def synthesize(
        self,
        text: str,
        voice: str,
        rate: str,
        output_path: Path,
    ) -> float:
        output_path.parent.mkdir(parents=True, exist_ok=True)

        @self._retry
        def _run() -> float:
            async def _save() -> None:
                communicate = edge_tts.Communicate(text=text, voice=voice, rate=rate)
                await communicate.save(str(output_path))

            asyncio.run(_save())
            if not output_path.exists() or output_path.stat().st_size == 0:
                raise RuntimeError("edge-tts produced an empty audio file.")
            return probe_audio_duration_sec(output_path)

        return _run()


def make_voice_node(
    settings: Settings,
    run_logger: RunLogger,
    tts_client: TTSClientProtocol | None = None,
):
    """Factory returning the LangGraph node function for Agent 3 (Voice)."""

    def voice_node(state: OfficeState) -> dict[str, Any]:
        step_logs: list[dict[str, Any]] = []
        errors: list[str] = []

        script_pkg = state.get("script_package")
        if not script_pkg or not script_pkg.get("narration_script"):
            msg = "Voice skipped: no script_package present in OfficeState."
            errors.append(msg)
            step_logs.append(
                run_logger.log_step(
                    agent="voice",
                    step="validate_input",
                    status="failed",
                    details={"error": msg},
                )
            )
            return {
                "voiceover_path": None,
                "voiceover_duration_sec": None,
                "step_logs": step_logs,
                "errors": errors,
            }

        language = state.get("language") or settings.channel_language
        voice_name = settings.edge_tts_voice.strip() or DEFAULT_EDGE_TTS_VOICES.get(
            language, "en-IN-PrabhatNeural"
        )
        run_id = state["run_id"]
        narration_text = str(script_pkg["narration_script"]).strip()
        output_path = settings.output_dir / run_id / "voiceover.mp3"

        step_logs.append(
            run_logger.log_step(
                agent="voice",
                step="synthesize_voiceover",
                status="started",
                details={"voice": voice_name, "language": language, "rate": settings.edge_tts_rate},
            )
        )

        active_tts = tts_client or EdgeTTSClient(
            max_retries=settings.max_retries,
            base_delay_sec=settings.retry_base_delay_sec,
        )

        try:
            duration_sec = active_tts.synthesize(
                text=narration_text,
                voice=voice_name,
                rate=settings.edge_tts_rate,
                output_path=output_path,
            )
        except Exception as exc:
            err_msg = f"Voice synthesis failed via edge-tts: {exc}"
            errors.append(err_msg)
            step_logs.append(
                run_logger.log_step(
                    agent="voice",
                    step="synthesize_voiceover",
                    status="failed",
                    details={"error": str(exc)},
                )
            )
            return {
                "voiceover_path": None,
                "voiceover_duration_sec": None,
                "step_logs": step_logs,
                "errors": errors,
            }

        step_logs.append(
            run_logger.log_step(
                agent="voice",
                step="synthesize_voiceover",
                status="completed",
                details={
                    "voiceover_path": str(output_path),
                    "duration_sec": duration_sec,
                    "voice": voice_name,
                },
            )
        )

        return {
            "voiceover_path": str(output_path),
            "voiceover_duration_sec": duration_sec,
            "voice_name": voice_name,
            "step_logs": step_logs,
            "errors": errors,
        }

    return voice_node
