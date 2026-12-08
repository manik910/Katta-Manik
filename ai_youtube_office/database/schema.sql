-- AI YouTube Office — SQLite 3 Production Database Schema
-- Stores channels, video runs, timed visual beats, fact checks,
-- topic-developed 3D characters, VFX choreography, published history, and audit logs.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS channels (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    channel_name TEXT NOT NULL UNIQUE,
    niche TEXT NOT NULL,
    language TEXT NOT NULL DEFAULT 'English',
    creator_angle TEXT NOT NULL DEFAULT '',
    custom_prompt TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS video_runs (
    run_id TEXT PRIMARY KEY,
    channel_name TEXT NOT NULL,
    topic TEXT NOT NULL,
    title TEXT NOT NULL,
    hook_3s TEXT NOT NULL,
    narration_script TEXT NOT NULL,
    description TEXT NOT NULL,
    tags_json TEXT NOT NULL DEFAULT '[]',
    language TEXT NOT NULL DEFAULT 'English',
    word_count INTEGER NOT NULL DEFAULT 0,
    estimated_duration_sec REAL NOT NULL DEFAULT 50.0,
    originality_overlap REAL NOT NULL DEFAULT 0.0,
    manager_status TEXT NOT NULL DEFAULT 'pending',
    privacy_status TEXT NOT NULL DEFAULT 'private',
    contains_synthetic_media INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS visual_beats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL,
    beat_index INTEGER NOT NULL,
    start_sec REAL NOT NULL,
    end_sec REAL NOT NULL,
    spoken_line TEXT NOT NULL,
    on_screen_text TEXT NOT NULL,
    pexels_search_query TEXT NOT NULL DEFAULT '',
    FOREIGN KEY (run_id) REFERENCES video_runs(run_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS fact_checks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL,
    claim TEXT NOT NULL,
    source_title TEXT NOT NULL,
    source_url TEXT NOT NULL,
    FOREIGN KEY (run_id) REFERENCES video_runs(run_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS characters_3d (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT,
    topic TEXT NOT NULL,
    name TEXT NOT NULL,
    role_title TEXT NOT NULL,
    archetype TEXT NOT NULL,
    prop_type TEXT NOT NULL,
    motion TEXT NOT NULL,
    camera_mode TEXT NOT NULL,
    primary_color TEXT NOT NULL,
    secondary_color TEXT NOT NULL,
    accent_color TEXT NOT NULL,
    skin_tone TEXT NOT NULL,
    scale REAL NOT NULL DEFAULT 1.0,
    full_3d_stage INTEGER NOT NULL DEFAULT 0,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS vfx_configs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT,
    ai_style_label TEXT NOT NULL DEFAULT 'Studio Neural Pulse',
    camera_motion TEXT NOT NULL,
    transition TEXT NOT NULL,
    vfx_overlay TEXT NOT NULL,
    color_grade TEXT NOT NULL,
    caption_anim TEXT NOT NULL,
    accent_color TEXT NOT NULL,
    vfx_intensity INTEGER NOT NULL DEFAULT 70,
    motion_speed REAL NOT NULL DEFAULT 1.0,
    show_waveform INTEGER NOT NULL DEFAULT 1,
    scene_overrides_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS published_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL,
    topic TEXT NOT NULL,
    title TEXT NOT NULL,
    channel_name TEXT NOT NULL,
    privacy_status TEXT NOT NULL DEFAULT 'private',
    contains_synthetic_media INTEGER NOT NULL DEFAULT 1,
    uploaded_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT,
    log_time TEXT NOT NULL,
    agent TEXT NOT NULL,
    step TEXT NOT NULL,
    status TEXT NOT NULL,
    detail TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_video_runs_channel ON video_runs(channel_name);
CREATE INDEX IF NOT EXISTS idx_published_history_topic ON published_history(topic);
CREATE INDEX IF NOT EXISTS idx_characters_3d_topic ON characters_3d(topic);
CREATE INDEX IF NOT EXISTS idx_audit_logs_run_id ON audit_logs(run_id);
