"""Offline unit tests for the SQLite 3 OfficeDatabase layer."""

from pathlib import Path

from src.database.db import OfficeDatabase


def test_database_initializes_and_persists_runs_and_characters(tmp_path: Path) -> None:
    db_file = tmp_path / "ai_youtube_office.db"
    db = OfficeDatabase(db_file)

    db.upsert_channel(
        channel_name="DataWithRaj",
        niche="AI and data science tips",
        language="English",
    )
    db.save_video_run(
        run_id="run_test_001",
        script_package={
            "channelName": "DataWithRaj",
            "topic": "Polars vs Pandas",
            "title": "Why Polars Beats Pandas on 10M Rows",
            "hook3s": "Stop waiting 5 minutes on Pandas.",
            "narrationScript": "Polars runs multi-threaded in Rust. Subscribe to DataWithRaj.",
            "description": "Polars benchmark #Shorts",
            "tags": ["polars", "python"],
            "language": "English",
            "wordCount": 120,
            "estimatedDurationSec": 49.0,
            "visualBeats": [
                {
                    "beatIndex": 1,
                    "startSec": 0,
                    "endSec": 12,
                    "spokenLine": "Stop waiting on Pandas.",
                    "onScreenText": "Polars Speed Boost",
                    "pexelsSearchQuery": "data center coding",
                }
            ],
            "factChecks": [
                {
                    "claim": "Polars uses Apache Arrow memory format.",
                    "sourceTitle": "Polars User Guide",
                    "sourceUrl": "https://docs.pola.rs/",
                }
            ],
        },
        manager_status="approved",
    )
    db.save_character_3d(
        run_id="run_test_001",
        topic="Polars vs Pandas",
        character={
            "name": "Dr. Vera",
            "roleTitle": "Data Systems Engineer",
            "archetype": "data-scientist",
            "propType": "data-chart",
            "motion": "presenter-talk",
            "cameraMode": "dynamic-cuts",
        },
    )
    db.record_published_short(
        run_id="run_test_001",
        topic="Polars vs Pandas",
        title="Why Polars Beats Pandas on 10M Rows",
        channel_name="DataWithRaj",
    )

    runs = db.list_recent_runs()
    history = db.list_published_history()
    assert len(runs) == 1
    assert runs[0]["channel_name"] == "DataWithRaj"
    assert len(history) == 1
    assert history[0]["privacy_status"] == "private"
    assert history[0]["contains_synthetic_media"] == 1
