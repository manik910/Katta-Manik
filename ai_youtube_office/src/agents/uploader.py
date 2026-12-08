"""Agent 7: Uploader

Uploads an explicitly Manager-approved Short to YouTube via YouTube Data API v3:
- ALWAYS uploads as `privacyStatus = "private"` (never auto-publishes public).
- Marks `containsSyntheticMedia = True` in the YouTube status payload whenever
  synthetic voice (`edge-tts`) or altered media is used.
- Records uploaded topics in `output/published_history.json` so Manager blocks repeats.
"""

from __future__ import annotations

from datetime import datetime, timezone
import json
from pathlib import Path
from typing import Any, Protocol

from google.auth.transport.requests import Request
from google.oauth2.credentials import Credentials
from google_auth_oauthlib.flow import InstalledAppFlow
from googleapiclient.discovery import build
from googleapiclient.http import MediaFileUpload

from src.agents.manager import load_published_history
from src.config import Settings
from src.state import OfficeState, UploadResult
from src.utils.logger import RunLogger
from src.utils.retry import build_retry_decorator

YOUTUBE_UPLOAD_SCOPES = ["https://www.googleapis.com/auth/youtube.upload"]


class YouTubeUploaderProtocol(Protocol):
    """Injectable upload client so unit tests verify payloads deterministically offline."""

    def upload_private_short(
        self,
        video_path: Path,
        thumbnail_path: Path | None,
        title: str,
        description: str,
        tags: list[str],
        category_id: str,
        contains_synthetic_media: bool,
    ) -> UploadResult: ...


class YouTubeOAuthUploader:
    """Live YouTube Data API v3 OAuth 2.0 uploader with retry and synthetic disclosure."""

    def __init__(
        self,
        client_secrets_file: Path,
        token_file: Path,
        max_retries: int = 3,
        base_delay_sec: float = 2.0,
    ) -> None:
        self._client_secrets_file = client_secrets_file
        self._token_file = token_file
        self._retry = build_retry_decorator(
            max_attempts=max_retries,
            base_delay_sec=base_delay_sec,
        )

    def _get_credentials(self) -> Credentials:
        creds: Credentials | None = None
        if self._token_file.exists():
            creds = Credentials.from_authorized_user_file(
                str(self._token_file), YOUTUBE_UPLOAD_SCOPES
            )

        if not creds or not creds.valid:
            if creds and creds.expired and creds.refresh_token:
                creds.refresh(Request())
            else:
                if not self._client_secrets_file.exists():
                    raise FileNotFoundError(
                        f"YouTube OAuth client secrets file not found at {self._client_secrets_file}. "
                        "Download Desktop OAuth credentials from Google Cloud Console."
                    )
                flow = InstalledAppFlow.from_client_secrets_file(
                    str(self._client_secrets_file), YOUTUBE_UPLOAD_SCOPES
                )
                creds = flow.run_local_server(port=0)

            self._token_file.parent.mkdir(parents=True, exist_ok=True)
            self._token_file.write_text(creds.to_json(), encoding="utf-8")

        return creds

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
        @self._retry
        def _execute() -> UploadResult:
            creds = self._get_credentials()
            youtube = build("youtube", "v3", credentials=creds, cache_discovery=False)

            body = {
                "snippet": {
                    "title": title[:100],
                    "description": description,
                    "tags": tags[:15],
                    "categoryId": category_id,
                },
                "status": {
                    "privacyStatus": "private",
                    "selfDeclaredMadeForKids": False,
                    # YouTube Data API v3 altered/synthetic content disclosure
                    "containsSyntheticMedia": bool(contains_synthetic_media),
                },
            }

            media = MediaFileUpload(
                str(video_path),
                mimetype="video/mp4",
                resumable=True,
                chunksize=4 * 1024 * 1024,
            )
            request = youtube.videos().insert(
                part="snippet,status",
                body=body,
                media_body=media,
            )

            response = None
            while response is None:
                _, response = request.next_chunk()

            video_id = str(response["id"])
            thumb_ok = False
            if thumbnail_path and thumbnail_path.exists():
                try:
                    youtube.thumbnails().set(
                        videoId=video_id,
                        media_body=MediaFileUpload(str(thumbnail_path), mimetype="image/jpeg"),
                    ).execute()
                    thumb_ok = True
                except Exception:
                    thumb_ok = False

            return UploadResult(
                video_id=video_id,
                studio_url=f"https://studio.youtube.com/video/{video_id}/edit",
                watch_url=f"https://youtube.com/shorts/{video_id}",
                privacy_status="private",
                contains_synthetic_media=bool(contains_synthetic_media),
                thumbnail_uploaded=thumb_ok,
            )

        return _execute()


def _record_published_history(
    history_path: Path,
    run_id: str,
    topic: str,
    title: str,
    video_id: str,
) -> None:
    history = load_published_history(history_path)
    history.append(
        {
            "run_id": run_id,
            "topic": topic,
            "title": title,
            "video_id": video_id,
            "uploaded_at_utc": datetime.now(timezone.utc).isoformat(),
        }
    )
    history_path.parent.mkdir(parents=True, exist_ok=True)
    history_path.write_text(
        json.dumps(history, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )


def make_uploader_node(
    settings: Settings,
    run_logger: RunLogger,
    uploader_client: YouTubeUploaderProtocol | None = None,
):
    """Factory returning the LangGraph node function for Agent 7 (Uploader)."""

    def uploader_node(state: OfficeState) -> dict[str, Any]:
        step_logs: list[dict[str, Any]] = []
        errors: list[str] = []

        if not state.get("manager_approved"):
            msg = "Uploader blocked: Manager human approval is required before uploading."
            errors.append(msg)
            step_logs.append(
                run_logger.log_step(
                    agent="uploader",
                    step="verify_approval",
                    status="failed",
                    details={"error": msg},
                )
            )
            return {"upload_result": None, "step_logs": step_logs, "errors": errors}

        script_pkg = state.get("script_package") or {}
        video_path = Path(str(state.get("edited_video_path") or ""))
        thumb_raw = state.get("thumbnail_path")
        thumb_path = Path(thumb_raw) if thumb_raw else None

        if not video_path.exists():
            msg = f"Uploader blocked: final video missing at {video_path}."
            errors.append(msg)
            step_logs.append(
                run_logger.log_step(
                    agent="uploader",
                    step="verify_artifacts",
                    status="failed",
                    details={"error": msg},
                )
            )
            return {"upload_result": None, "step_logs": step_logs, "errors": errors}

        contains_synthetic = bool(script_pkg.get("uses_synthetic_voice_or_media", True))
        description = str(script_pkg.get("description") or "").strip()
        if contains_synthetic and "AI-generated voiceover" not in description:
            description += "\n\nDisclosure: Narration uses synthetic AI voiceover (edge-tts)."

        step_logs.append(
            run_logger.log_step(
                agent="uploader",
                step="upload_private_short",
                status="started",
                details={
                    "privacy_status": "private",
                    "contains_synthetic_media": contains_synthetic,
                },
            )
        )

        active_uploader = uploader_client or YouTubeOAuthUploader(
            client_secrets_file=settings.youtube_oauth_client_secrets_file,
            token_file=settings.youtube_oauth_token_file,
            max_retries=settings.max_retries,
            base_delay_sec=settings.retry_base_delay_sec,
        )

        try:
            result = active_uploader.upload_private_short(
                video_path=video_path,
                thumbnail_path=thumb_path,
                title=str(script_pkg.get("title") or "AI Tip Short"),
                description=description,
                tags=list(script_pkg.get("tags") or []),
                category_id=settings.youtube_category_id,
                contains_synthetic_media=contains_synthetic,
            )
        except Exception as exc:
            err_msg = f"YouTube private upload failed: {exc}"
            errors.append(err_msg)
            step_logs.append(
                run_logger.log_step(
                    agent="uploader",
                    step="upload_private_short",
                    status="failed",
                    details={"error": str(exc)},
                )
            )
            return {"upload_result": None, "step_logs": step_logs, "errors": errors}

        run_id = state["run_id"]
        out_path = settings.output_dir / run_id / "upload_result.json"
        out_path.write_text(
            json.dumps(result.model_dump(), indent=2, ensure_ascii=False),
            encoding="utf-8",
        )

        _record_published_history(
            history_path=settings.history_file,
            run_id=run_id,
            topic=str(script_pkg.get("topic") or ""),
            title=str(script_pkg.get("title") or ""),
            video_id=result.video_id,
        )

        step_logs.append(
            run_logger.log_step(
                agent="uploader",
                step="upload_private_short",
                status="completed",
                details={
                    "video_id": result.video_id,
                    "privacy_status": result.privacy_status,
                    "contains_synthetic_media": result.contains_synthetic_media,
                    "studio_url": result.studio_url,
                },
            )
        )

        return {
            "upload_result": result.model_dump(),
            "step_logs": step_logs,
            "errors": errors,
        }

    return uploader_node
