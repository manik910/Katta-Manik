"""Agent 5: Editor

Assembles the vertical 9:16 (1080x1920) YouTube Short using:
- FFmpeg: normalizes & concatenates Pexels clips, trims to voiceover duration, muxes audio
- faster-whisper: transcribes the voiceover into timed SRT captions burned into the Short
- Pillow (PIL): renders a crisp 1080x1920 Shorts thumbnail with a high-contrast headline
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
import shutil
import subprocess
import textwrap
from typing import Any, Protocol

from PIL import Image, ImageDraw, ImageFont

from src.config import Settings
from src.state import OfficeState
from src.utils.logger import RunLogger


@dataclass(frozen=True)
class CaptionCue:
    """Single timed caption segment for SRT generation."""

    index: int
    start_sec: float
    end_sec: float
    text: str


class MediaEngineProtocol(Protocol):
    """Injectable media processing engine so tests run offline without FFmpeg/Whisper weights."""

    def transcribe_to_cues(self, audio_path: Path, language_iso: str) -> list[CaptionCue]: ...

    def render_vertical_short(
        self,
        clip_paths: list[Path],
        audio_path: Path,
        srt_path: Path,
        output_video_path: Path,
        target_duration_sec: float,
    ) -> None: ...

    def extract_preview_frame(self, video_path: Path, frame_path: Path) -> bool: ...


def format_srt_timestamp(seconds: float) -> str:
    """Format seconds into SRT HH:MM:SS,mmm timestamp."""
    total_ms = max(0, int(round(seconds * 1000)))
    hours, rem = divmod(total_ms, 3_600_000)
    minutes, rem = divmod(rem, 60_000)
    secs, ms = divmod(rem, 1_000)
    return f"{hours:02d}:{minutes:02d}:{secs:02d},{ms:03d}"


def write_srt_file(cues: list[CaptionCue], srt_path: Path) -> Path:
    """Serialize caption cues into a UTF-8 SubRip (.srt) file."""
    srt_path.parent.mkdir(parents=True, exist_ok=True)
    blocks = []
    for cue in cues:
        start_ts = format_srt_timestamp(cue.start_sec)
        end_ts = format_srt_timestamp(max(cue.end_sec, cue.start_sec + 0.25))
        blocks.append(f"{cue.index}\n{start_ts} --> {end_ts}\n{cue.text.strip()}\n")
    srt_path.write_text("\n".join(blocks), encoding="utf-8")
    return srt_path


def render_thumbnail_image(
    title_text: str,
    accent_kicker: str,
    output_path: Path,
    background_frame_path: Path | None = None,
    channel_name: str = "",
) -> Path:
    """Create a 1080x1920 vertical Shorts thumbnail with high-contrast typography."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    width, height = 1080, 1920

    if background_frame_path and background_frame_path.exists():
        base = Image.open(background_frame_path).convert("RGBA").resize((width, height))
    else:
        base = Image.new("RGBA", (width, height), (15, 23, 42, 255))

    # Dark gradient scrim for guaranteed legibility over any footage
    overlay = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    ov_draw = ImageDraw.Draw(overlay)
    for y in range(height):
        alpha = int(115 + (y / height) * 115)
        ov_draw.line([(0, y), (width, y)], fill=(10, 15, 28, alpha))

    composed = Image.alpha_composite(base, overlay).convert("RGB")
    draw = ImageDraw.Draw(composed)

    try:
        title_font = ImageFont.truetype("DejaVuSans-Bold.ttf", 84)
        kicker_font = ImageFont.truetype("DejaVuSans-Bold.ttf", 40)
        brand_font = ImageFont.truetype("DejaVuSans-Bold.ttf", 36)
    except OSError:
        title_font = ImageFont.load_default()
        kicker_font = ImageFont.load_default()
        brand_font = ImageFont.load_default()

    # Accent kicker line
    draw.text((88, 620), accent_kicker[:40], fill=(96, 165, 250), font=kicker_font)

    # Wrapped main headline
    wrapped_lines = textwrap.wrap(title_text.strip(), width=18)[:4]
    y_cursor = 700
    for line in wrapped_lines:
        draw.text((88, y_cursor), line, fill=(248, 250, 252), font=title_font)
        y_cursor += 108

    # Channel branding footer
    brand_label = f"@{channel_name.strip()} · 9:16 Shorts" if channel_name.strip() else "9:16 Shorts"
    draw.text((88, height - 120), brand_label[:48], fill=(226, 232, 240), font=brand_font)

    composed.save(output_path, format="JPEG", quality=92)
    return output_path


class FFmpegWhisperEngine:
    """Production Editor engine backed by FFmpeg and faster-whisper."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    def transcribe_to_cues(self, audio_path: Path, language_iso: str) -> list[CaptionCue]:
        from faster_whisper import WhisperModel

        model = WhisperModel(
            self._settings.whisper_model_size,
            device=self._settings.whisper_device,
            compute_type=self._settings.whisper_compute_type,
        )
        segments, _ = model.transcribe(
            str(audio_path),
            language=language_iso,
            vad_filter=True,
        )
        cues: list[CaptionCue] = []
        for idx, seg in enumerate(segments, start=1):
            text = (seg.text or "").strip()
            if text:
                cues.append(
                    CaptionCue(
                        index=idx,
                        start_sec=float(seg.start),
                        end_sec=float(seg.end),
                        text=text,
                    )
                )
        return cues

    def render_vertical_short(
        self,
        clip_paths: list[Path],
        audio_path: Path,
        srt_path: Path,
        output_video_path: Path,
        target_duration_sec: float,
    ) -> None:
        if not shutil.which("ffmpeg"):
            raise RuntimeError("FFmpeg binary not found on PATH. Install FFmpeg to render video.")

        work_dir = output_video_path.parent / "tmp_edit"
        work_dir.mkdir(parents=True, exist_ok=True)

        per_clip_sec = max(3.0, target_duration_sec / max(len(clip_paths), 1))
        normalized_paths: list[Path] = []

        # Step 1: Normalize each Pexels clip to 1080x1920 30fps H.264 without source audio
        for idx, clip in enumerate(clip_paths, start=1):
            norm_path = work_dir / f"norm_{idx:02d}.mp4"
            subprocess.run(
                [
                    "ffmpeg",
                    "-y",
                    "-stream_loop",
                    "-1",
                    "-i",
                    str(clip),
                    "-t",
                    f"{per_clip_sec:.2f}",
                    "-vf",
                    "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,format=yuv420p",
                    "-an",
                    "-c:v",
                    "libx264",
                    "-preset",
                    "veryfast",
                    "-crf",
                    "22",
                    str(norm_path),
                ],
                check=True,
                capture_output=True,
                shell=False,
            )
            normalized_paths.append(norm_path)

        # Step 2: Concatenate normalized video segments
        concat_list = work_dir / "concat.txt"
        concat_list.write_text(
            "\n".join(f"file '{p.resolve().as_posix()}'" for p in normalized_paths) + "\n",
            encoding="utf-8",
        )
        concat_video = work_dir / "concat_silent.mp4"
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-f",
                "concat",
                "-safe",
                "0",
                "-i",
                str(concat_list),
                "-c",
                "copy",
                str(concat_video),
            ],
            check=True,
            capture_output=True,
            shell=False,
        )

        # Step 3: Mux voiceover + burn Shorts-styled captions
        escaped_srt = (
            srt_path.resolve().as_posix().replace(":", r"\:").replace("'", r"\'")
        )
        subtitle_filter = (
            f"subtitles='{escaped_srt}':force_style="
            "'FontName=DejaVu Sans,FontSize=15,PrimaryColour=&H00FFFFFF,"
            "OutlineColour=&H00000000,BorderStyle=1,Outline=2,Alignment=2,MarginV=120'"
        )
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-i",
                str(concat_video),
                "-i",
                str(audio_path),
                "-vf",
                subtitle_filter,
                "-map",
                "0:v:0",
                "-map",
                "1:a:0",
                "-c:v",
                "libx264",
                "-preset",
                "medium",
                "-crf",
                "20",
                "-c:a",
                "aac",
                "-b:a",
                "192k",
                "-shortest",
                "-movflags",
                "+faststart",
                str(output_video_path),
            ],
            check=True,
            capture_output=True,
            shell=False,
        )

    def extract_preview_frame(self, video_path: Path, frame_path: Path) -> bool:
        if not shutil.which("ffmpeg") or not video_path.exists():
            return False
        try:
            subprocess.run(
                [
                    "ffmpeg",
                    "-y",
                    "-ss",
                    "00:00:02",
                    "-i",
                    str(video_path),
                    "-frames:v",
                    "1",
                    str(frame_path),
                ],
                check=True,
                capture_output=True,
                shell=False,
            )
            return frame_path.exists()
        except Exception:
            return False


def make_editor_node(
    settings: Settings,
    run_logger: RunLogger,
    media_engine: MediaEngineProtocol | None = None,
):
    """Factory returning the LangGraph node function for Agent 5 (Editor)."""

    def editor_node(state: OfficeState) -> dict[str, Any]:
        step_logs: list[dict[str, Any]] = []
        errors: list[str] = []

        voiceover_str = state.get("voiceover_path")
        clips = state.get("visual_clips") or []
        script_pkg = state.get("script_package") or {}

        if not voiceover_str or not clips:
            msg = "Editor skipped: requires both voiceover_path and visual_clips."
            errors.append(msg)
            step_logs.append(
                run_logger.log_step(
                    agent="editor",
                    step="validate_input",
                    status="failed",
                    details={"error": msg},
                )
            )
            return {
                "captions_srt_path": None,
                "edited_video_path": None,
                "thumbnail_path": None,
                "step_logs": step_logs,
                "errors": errors,
            }

        run_id = state["run_id"]
        run_dir = settings.output_dir / run_id
        audio_path = Path(voiceover_str)
        clip_paths = [Path(c["local_path"]) for c in clips]
        srt_path = run_dir / "captions.srt"
        output_video = run_dir / "final_short.mp4"
        frame_path = run_dir / "thumb_frame.jpg"
        thumbnail_path = run_dir / "thumbnail.jpg"

        target_duration = float(
            state.get("voiceover_duration_sec")
            or script_pkg.get("estimated_duration_sec")
            or 52.0
        )

        step_logs.append(
            run_logger.log_step(
                agent="editor",
                step="start_edit",
                status="started",
                details={"clip_count": len(clip_paths), "target_duration_sec": target_duration},
            )
        )

        engine = media_engine or FFmpegWhisperEngine(settings=settings)

        # Step 1: faster-whisper transcription -> SRT
        try:
            cues = engine.transcribe_to_cues(audio_path=audio_path, language_iso=settings.language_iso)
            if not cues:
                # Safe fallback caption from hook if audio had no recognized segments
                cues = [
                    CaptionCue(
                        index=1,
                        start_sec=0.0,
                        end_sec=min(4.0, target_duration),
                        text=str(script_pkg.get("hook_3s") or script_pkg.get("title") or ""),
                    )
                ]
            write_srt_file(cues, srt_path)
            step_logs.append(
                run_logger.log_step(
                    agent="editor",
                    step="generate_captions",
                    status="completed",
                    details={"cue_count": len(cues), "srt_path": str(srt_path)},
                )
            )
        except Exception as exc:
            err_msg = f"Caption generation failed (faster-whisper): {exc}"
            errors.append(err_msg)
            step_logs.append(
                run_logger.log_step(
                    agent="editor",
                    step="generate_captions",
                    status="failed",
                    details={"error": str(exc)},
                )
            )
            return {
                "captions_srt_path": None,
                "edited_video_path": None,
                "thumbnail_path": None,
                "step_logs": step_logs,
                "errors": errors,
            }

        # Step 2: FFmpeg vertical 9:16 render + burned captions
        try:
            engine.render_vertical_short(
                clip_paths=clip_paths,
                audio_path=audio_path,
                srt_path=srt_path,
                output_video_path=output_video,
                target_duration_sec=target_duration,
            )
            step_logs.append(
                run_logger.log_step(
                    agent="editor",
                    step="render_short_video",
                    status="completed",
                    details={"edited_video_path": str(output_video)},
                )
            )
        except Exception as exc:
            err_msg = f"FFmpeg video render failed: {exc}"
            errors.append(err_msg)
            step_logs.append(
                run_logger.log_step(
                    agent="editor",
                    step="render_short_video",
                    status="failed",
                    details={"error": str(exc)},
                )
            )
            return {
                "captions_srt_path": str(srt_path),
                "edited_video_path": None,
                "thumbnail_path": None,
                "step_logs": step_logs,
                "errors": errors,
            }

        # Step 3: Render 1080x1920 thumbnail via Pillow
        has_frame = engine.extract_preview_frame(output_video, frame_path)
        render_thumbnail_image(
            title_text=str(script_pkg.get("title") or script_pkg.get("topic") or "AI Tip"),
            accent_kicker=str(state.get("niche") or settings.channel_niche),
            output_path=thumbnail_path,
            background_frame_path=frame_path if has_frame else None,
            channel_name=settings.channel_name,
        )

        step_logs.append(
            run_logger.log_step(
                agent="editor",
                step="render_thumbnail",
                status="completed",
                details={"thumbnail_path": str(thumbnail_path)},
            )
        )

        return {
            "captions_srt_path": str(srt_path),
            "edited_video_path": str(output_video),
            "thumbnail_path": str(thumbnail_path),
            "step_logs": step_logs,
            "errors": errors,
        }

    return editor_node
