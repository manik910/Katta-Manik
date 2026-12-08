"""SQLite 3 Database Manager for AI YouTube Office.

Persists channel profiles, generated Shorts runs, visual beats, verified fact checks,
topic-developed 3D characters, VFX choreography presets, 30-day published topic history,
and structured agent audit logs in `database/ai_youtube_office.db`.
"""

from __future__ import annotations

from datetime import datetime, timezone
import json
from pathlib import Path
import sqlite3
from typing import Any

DEFAULT_DB_PATH = Path("database/ai_youtube_office.db")
SCHEMA_PATH = Path(__file__).resolve().parents[2] / "database" / "schema.sql"


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


class OfficeDatabase:
    """Lightweight SQLite 3 repository using Python's built-in sqlite3 module."""

    def __init__(self, db_path: Path | str = DEFAULT_DB_PATH) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.initialize()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        return conn

    def initialize(self) -> None:
        """Create all tables and indexes defined in database/schema.sql."""
        schema_sql = SCHEMA_PATH.read_text(encoding="utf-8")
        with self._connect() as conn:
            conn.executescript(schema_sql)

    def upsert_channel(
        self,
        channel_name: str,
        niche: str,
        language: str = "English",
        creator_angle: str = "",
        custom_prompt: str = "",
    ) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO channels (channel_name, niche, language, creator_angle, custom_prompt, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(channel_name) DO UPDATE SET
                    niche = excluded.niche,
                    language = excluded.language,
                    creator_angle = excluded.creator_angle,
                    custom_prompt = excluded.custom_prompt,
                    updated_at = excluded.updated_at
                """,
                (channel_name, niche, language, creator_angle, custom_prompt, _utc_now()),
            )

    def save_video_run(
        self,
        run_id: str,
        script_package: dict[str, Any],
        manager_status: str = "pending",
    ) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO video_runs (
                    run_id, channel_name, topic, title, hook_3s, narration_script,
                    description, tags_json, language, word_count, estimated_duration_sec,
                    originality_overlap, manager_status, privacy_status,
                    contains_synthetic_media, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    run_id,
                    str(script_package.get("channelName") or script_package.get("channel_name") or "AI Tech Studio"),
                    str(script_package.get("topic") or ""),
                    str(script_package.get("title") or ""),
                    str(script_package.get("hook3s") or script_package.get("hook_3s") or ""),
                    str(script_package.get("narrationScript") or script_package.get("narration_script") or ""),
                    str(script_package.get("description") or ""),
                    json.dumps(script_package.get("tags") or []),
                    str(script_package.get("language") or "English"),
                    int(script_package.get("wordCount") or script_package.get("word_count") or 0),
                    float(script_package.get("estimatedDurationSec") or script_package.get("estimated_duration_sec") or 50.0),
                    float(script_package.get("originalityOverlap") or script_package.get("originality_overlap") or 0.0),
                    manager_status,
                    "private",
                    1,
                    _utc_now(),
                ),
            )

            conn.execute("DELETE FROM visual_beats WHERE run_id = ?", (run_id,))
            for beat in script_package.get("visualBeats") or script_package.get("visual_beats") or []:
                conn.execute(
                    """
                    INSERT INTO visual_beats (
                        run_id, beat_index, start_sec, end_sec, spoken_line, on_screen_text, pexels_search_query
                    ) VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        run_id,
                        int(beat.get("beatIndex") or beat.get("beat_index") or 1),
                        float(beat.get("startSec") or beat.get("start_sec") or 0.0),
                        float(beat.get("endSec") or beat.get("end_sec") or 12.0),
                        str(beat.get("spokenLine") or beat.get("spoken_line") or ""),
                        str(beat.get("onScreenText") or beat.get("on_screen_text") or ""),
                        str(beat.get("pexelsSearchQuery") or beat.get("pexels_search_query") or ""),
                    ),
                )

            conn.execute("DELETE FROM fact_checks WHERE run_id = ?", (run_id,))
            for fc in script_package.get("factChecks") or script_package.get("fact_checks") or []:
                conn.execute(
                    """
                    INSERT INTO fact_checks (run_id, claim, source_title, source_url)
                    VALUES (?, ?, ?, ?)
                    """,
                    (
                        run_id,
                        str(fc.get("claim") or ""),
                        str(fc.get("sourceTitle") or fc.get("source_title") or ""),
                        str(fc.get("sourceUrl") or fc.get("source_url") or ""),
                    ),
                )

    def save_character_3d(
        self,
        topic: str,
        character: dict[str, Any],
        run_id: str | None = None,
    ) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO characters_3d (
                    run_id, topic, name, role_title, archetype, prop_type, motion,
                    camera_mode, primary_color, secondary_color, accent_color,
                    skin_tone, scale, full_3d_stage, enabled, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    run_id,
                    topic,
                    str(character.get("name") or "Aria-9"),
                    str(character.get("roleTitle") or "AI Presenter"),
                    str(character.get("archetype") or "cyber-bot"),
                    str(character.get("propType") or "neural-cube"),
                    str(character.get("motion") or "presenter-talk"),
                    str(character.get("cameraMode") or "dynamic-cuts"),
                    str(character.get("primaryColor") or "#1e293b"),
                    str(character.get("secondaryColor") or "#334155"),
                    str(character.get("accentColor") or "#38bdf8"),
                    str(character.get("skinTone") or "#d4a373"),
                    float(character.get("scale") or 1.0),
                    1 if character.get("full3dStage") else 0,
                    1 if character.get("enabled", True) else 0,
                    _utc_now(),
                ),
            )

    def record_published_short(
        self,
        run_id: str,
        topic: str,
        title: str,
        channel_name: str,
        uploaded_at: str | None = None,
    ) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO published_history (
                    run_id, topic, title, channel_name, privacy_status, contains_synthetic_media, uploaded_at
                ) VALUES (?, ?, ?, ?, 'private', 1, ?)
                """,
                (run_id, topic, title, channel_name, uploaded_at or _utc_now()),
            )

    def list_published_history(self, limit: int = 50) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM published_history ORDER BY id DESC LIMIT ?",
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]

    def list_recent_runs(self, limit: int = 20) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM video_runs ORDER BY created_at DESC LIMIT ?",
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]
