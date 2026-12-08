"""Agent 6: Manager

Quality gate & human-in-the-loop approval node:
1. Automatically rejects weak scripts, repeated topics (within cooldown window),
   unverified facts (< 2 valid http/https sources), unoriginal scripts, or any
   non-Pexels footage.
2. When automated checks pass, presents the final video + thumbnail + metadata
   and pauses via LangGraph `interrupt()` waiting for explicit human approval.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import re
from typing import Any
from urllib.parse import urlparse

from langgraph.types import interrupt

from src.config import Settings
from src.state import ManagerAuditReport, OfficeState
from src.utils.logger import RunLogger


def _normalize_topic(topic: str) -> set[str]:
    return {
        tok
        for tok in re.findall(r"[a-z0-9\u0900-\u097F\u0C00-\u0C7F]+", topic.lower())
        if len(tok) > 2
    }


def _is_valid_http_url(url: str) -> bool:
    parsed = urlparse(url.strip())
    return parsed.scheme in {"http", "https"} and bool(parsed.netloc)


def load_published_history(history_path: Path) -> list[dict[str, Any]]:
    """Load prior uploaded topics from disk."""
    if not history_path.exists():
        return []
    try:
        data = json.loads(history_path.read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except Exception:
        return []


def is_topic_repeated(
    topic: str,
    history: list[dict[str, Any]],
    cooldown_days: int,
    now_utc: datetime | None = None,
) -> tuple[bool, str | None]:
    """Detect whether a topic duplicates one published within `cooldown_days`."""
    now = now_utc or datetime.now(timezone.utc)
    cutoff = now - timedelta(days=cooldown_days)
    cand_tokens = _normalize_topic(topic)
    if not cand_tokens:
        return False, None

    for record in history:
        prev_topic = str(record.get("topic", ""))
        ts_raw = str(record.get("uploaded_at_utc", ""))
        try:
            prev_dt = datetime.fromisoformat(ts_raw.replace("Z", "+00:00"))
        except ValueError:
            prev_dt = now

        if prev_dt < cutoff:
            continue

        prev_tokens = _normalize_topic(prev_topic)
        if not prev_tokens:
            continue
        jaccard = len(cand_tokens & prev_tokens) / max(len(cand_tokens | prev_tokens), 1)
        if jaccard >= 0.70 or topic.strip().lower() == prev_topic.strip().lower():
            return True, prev_topic
    return False, None


def run_automated_audit(state: OfficeState, settings: Settings) -> ManagerAuditReport:
    """Execute deterministic quality, originality, licensing, and repeat checks."""
    reasons: list[str] = []
    warnings: list[str] = []

    script_pkg = state.get("script_package")
    if not script_pkg:
        reasons.append("Missing script_package from Writer.")
        return ManagerAuditReport(automated_passed=False, rejection_reasons=reasons)

    # 1. Weak hook / pacing / duration checks
    hook_words = len(str(script_pkg.get("hook_3s", "")).split())
    if hook_words == 0:
        reasons.append("Weak script: 3-second hook is empty.")
    elif hook_words > 18:
        reasons.append(f"Weak 3-second hook: {hook_words} words is too slow for Shorts retention.")

    duration = float(
        state.get("voiceover_duration_sec")
        or script_pkg.get("estimated_duration_sec")
        or 0.0
    )
    if duration < 35.0 or duration > 65.0:
        reasons.append(
            f"Duration out of Shorts target window: {duration:.1f}s (expected 45-60s, hard bounds 35-65s)."
        )

    # 2. Unverified claims check
    fact_checks = script_pkg.get("fact_checks") or []
    valid_sources = [
        fc for fc in fact_checks if _is_valid_http_url(str(fc.get("source_url", "")))
    ]
    if len(valid_sources) < 2:
        reasons.append(
            f"Unverified script: found {len(valid_sources)} valid source URLs (minimum 2 required)."
        )

    # 3. Originality check
    overlap = float(script_pkg.get("originality_max_ngram_overlap", 1.0))
    if overlap >= 0.20:
        reasons.append(
            f"Originality check failed: 4-gram overlap {overlap:.2f} exceeds 0.20 ceiling."
        )

    # 4. Zero creator-footage reuse check
    if state.get("allow_third_party_creator_footage", False):
        reasons.append("Policy violation: allow_third_party_creator_footage must be False.")

    clips = state.get("visual_clips") or []
    if not clips:
        reasons.append("No licensed Pexels clips recorded.")
    else:
        for clip in clips:
            if clip.get("source") != "pexels" or not clip.get("license_verified"):
                reasons.append(
                    f"Unlicensed or non-Pexels footage detected in beat {clip.get('beat_index')}."
                )

    # 5. Repeated topic check
    topic = str(script_pkg.get("topic") or "")
    history = load_published_history(settings.history_file)
    repeated, prev_match = is_topic_repeated(
        topic=topic,
        history=history,
        cooldown_days=settings.topic_repeat_cooldown_days,
    )
    if repeated:
        reasons.append(
            f"Repeated topic blocked: '{topic}' closely matches recently published '{prev_match}'."
        )

    # 6. Final rendered artifacts exist
    video_path = Path(str(state.get("edited_video_path") or ""))
    thumb_path = Path(str(state.get("thumbnail_path") or ""))
    if not video_path.exists() or video_path.stat().st_size == 0:
        reasons.append("Final rendered Short video file is missing or empty.")
    if not thumb_path.exists() or thumb_path.stat().st_size == 0:
        warnings.append("Thumbnail file is missing; Uploader will skip custom thumbnail.")

    return ManagerAuditReport(
        automated_passed=len(reasons) == 0,
        rejection_reasons=reasons,
        warnings=warnings,
    )


def make_manager_node(
    settings: Settings,
    run_logger: RunLogger,
    use_langgraph_interrupt: bool = True,
):
    """Factory returning the LangGraph node function for Agent 6 (Manager)."""

    def manager_node(state: OfficeState) -> dict[str, Any]:
        step_logs: list[dict[str, Any]] = []
        errors: list[str] = []

        step_logs.append(
            run_logger.log_step(
                agent="manager",
                step="automated_quality_audit",
                status="started",
            )
        )

        audit = run_automated_audit(state, settings)
        if not audit.automated_passed:
            errors.extend(audit.rejection_reasons)
            step_logs.append(
                run_logger.log_step(
                    agent="manager",
                    step="automated_quality_audit",
                    status="failed",
                    details={"rejection_reasons": audit.rejection_reasons},
                )
            )
            return {
                "manager_audit": audit.model_dump(),
                "manager_approved": False,
                "step_logs": step_logs,
                "errors": errors,
            }

        step_logs.append(
            run_logger.log_step(
                agent="manager",
                step="automated_quality_audit",
                status="completed",
                details={"warnings": audit.warnings},
            )
        )

        script_pkg = state.get("script_package") or {}
        review_payload = {
            "action_required": "Approve or reject final YouTube Short before private upload",
            "run_id": state["run_id"],
            "title": script_pkg.get("title"),
            "hook_3s": script_pkg.get("hook_3s"),
            "language": state.get("language"),
            "duration_sec": state.get("voiceover_duration_sec")
            or script_pkg.get("estimated_duration_sec"),
            "edited_video_path": state.get("edited_video_path"),
            "thumbnail_path": state.get("thumbnail_path"),
            "sources": [fc.get("source_url") for fc in script_pkg.get("fact_checks", [])],
            "contains_synthetic_media": bool(
                script_pkg.get("uses_synthetic_voice_or_media", True)
            ),
            "privacy_status": "private",
        }

        step_logs.append(
            run_logger.log_step(
                agent="manager",
                step="await_human_approval",
                status="started",
                details={"video": review_payload["edited_video_path"]},
            )
        )

        if use_langgraph_interrupt:
            # Pauses the LangGraph execution until resumed with Command(resume={"approved": True/False, "notes": "..."})
            decision = interrupt(review_payload)
        else:
            decision = {"approved": False, "notes": "Interactive approval disabled."}

        approved = bool(
            decision.get("approved") if isinstance(decision, dict) else decision
        )
        notes = str(decision.get("notes", "")) if isinstance(decision, dict) else ""

        final_audit = audit.model_copy(
            update={"human_approved": approved, "reviewer_notes": notes}
        )

        step_logs.append(
            run_logger.log_step(
                agent="manager",
                step="await_human_approval",
                status="completed" if approved else "warning",
                details={"approved": approved, "notes": notes},
            )
        )

        return {
            "manager_audit": final_audit.model_dump(),
            "manager_approved": approved,
            "step_logs": step_logs,
            "errors": errors,
        }

    return manager_node
