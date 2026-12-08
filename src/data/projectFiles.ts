import envExampleRaw from '../../ai_youtube_office/.env.example?raw';
import gitignoreRaw from '../../ai_youtube_office/.gitignore?raw';
import pyprojectRaw from '../../ai_youtube_office/pyproject.toml?raw';
import requirementsRaw from '../../ai_youtube_office/requirements.txt?raw';
import readmeRaw from '../../ai_youtube_office/README.md?raw';
import configPyRaw from '../../ai_youtube_office/src/config.py?raw';
import statePyRaw from '../../ai_youtube_office/src/state.py?raw';
import graphPyRaw from '../../ai_youtube_office/src/graph.py?raw';
import loggerPyRaw from '../../ai_youtube_office/src/utils/logger.py?raw';
import retryPyRaw from '../../ai_youtube_office/src/utils/retry.py?raw';
import researcherPyRaw from '../../ai_youtube_office/src/agents/researcher.py?raw';
import writerPyRaw from '../../ai_youtube_office/src/agents/writer.py?raw';
import voicePyRaw from '../../ai_youtube_office/src/agents/voice.py?raw';
import visualsPyRaw from '../../ai_youtube_office/src/agents/visuals.py?raw';
import editorPyRaw from '../../ai_youtube_office/src/agents/editor.py?raw';
import managerPyRaw from '../../ai_youtube_office/src/agents/manager.py?raw';
import uploaderPyRaw from '../../ai_youtube_office/src/agents/uploader.py?raw';
import testResearcherPyRaw from '../../ai_youtube_office/tests/test_researcher.py?raw';
import testWriterPyRaw from '../../ai_youtube_office/tests/test_writer.py?raw';
import testPipelinePyRaw from '../../ai_youtube_office/tests/test_pipeline_agents.py?raw';
import databaseSchemaSqlRaw from '../../ai_youtube_office/database/schema.sql?raw';
import databasePyRaw from '../../ai_youtube_office/src/database/db.py?raw';
import testDatabasePyRaw from '../../ai_youtube_office/tests/test_database.py?raw';

export interface ProjectFile {
  path: string;
  folder: string;
  name: string;
  role: string;
  stage: number;
  content: string;
}

export interface AgentSpec {
  id: number;
  name: string;
  status: 'Built' | 'Queued';
  modulePath: string;
  filePath: string;
  summary: string;
  inputs: string;
  outputs: string;
  tools: string;
}

export const PROJECT_FILES: ProjectFile[] = [
  {
    path: 'ai_youtube_office/src/graph.py',
    folder: 'src',
    name: 'graph.py',
    role: 'Complete 7-agent LangGraph StateGraph with MemorySaver checkpointing & interactive Manager approval',
    stage: 7,
    content: graphPyRaw,
  },
  {
    path: 'ai_youtube_office/src/agents/researcher.py',
    folder: 'src/agents',
    name: 'researcher.py',
    role: 'Agent 1: Google Trends (IN) + YouTube Data API v3 topic discovery and 0-100 scoring',
    stage: 1,
    content: researcherPyRaw,
  },
  {
    path: 'ai_youtube_office/src/agents/writer.py',
    folder: 'src/agents',
    name: 'writer.py',
    role: 'Agent 2: Gemini Search grounding, 3s hook, 45-60s original script, 4-gram originality check, metadata',
    stage: 2,
    content: writerPyRaw,
  },
  {
    path: 'ai_youtube_office/src/agents/voice.py',
    folder: 'src/agents',
    name: 'voice.py',
    role: 'Agent 3: edge-tts Indian neural voiceover synthesis (English, Telugu, Hindi) + ffprobe duration',
    stage: 3,
    content: voicePyRaw,
  },
  {
    path: 'ai_youtube_office/src/agents/visuals.py',
    folder: 'src/agents',
    name: 'visuals.py',
    role: 'Agent 4: Pexels portrait 9:16 stock clip downloader with license provenance manifest',
    stage: 4,
    content: visualsPyRaw,
  },
  {
    path: 'ai_youtube_office/src/agents/editor.py',
    folder: 'src/agents',
    name: 'editor.py',
    role: 'Agent 5: FFmpeg 1080x1920 vertical render, faster-whisper SRT captions, and Pillow thumbnail',
    stage: 5,
    content: editorPyRaw,
  },
  {
    path: 'ai_youtube_office/src/agents/manager.py',
    folder: 'src/agents',
    name: 'manager.py',
    role: 'Agent 6: Rejects weak/repeated/unverified/unlicensed videos & pauses via LangGraph interrupt()',
    stage: 6,
    content: managerPyRaw,
  },
  {
    path: 'ai_youtube_office/src/agents/uploader.py',
    folder: 'src/agents',
    name: 'uploader.py',
    role: 'Agent 7: Private YouTube Data API v3 OAuth upload with containsSyntheticMedia disclosure',
    stage: 7,
    content: uploaderPyRaw,
  },
  {
    path: 'ai_youtube_office/src/state.py',
    folder: 'src',
    name: 'state.py',
    role: 'Typed OfficeState contract and Pydantic schemas across all 7 agents',
    stage: 7,
    content: statePyRaw,
  },
  {
    path: 'ai_youtube_office/src/config.py',
    folder: 'src',
    name: 'config.py',
    role: 'Typed .env settings loader with strict credential validation for all 7 agents',
    stage: 7,
    content: configPyRaw,
  },
  {
    path: 'ai_youtube_office/src/utils/logger.py',
    folder: 'src/utils',
    name: 'logger.py',
    role: 'Structured JSONL + console step logger writing to logs/run_<id>.jsonl',
    stage: 1,
    content: loggerPyRaw,
  },
  {
    path: 'ai_youtube_office/src/utils/retry.py',
    folder: 'src/utils',
    name: 'retry.py',
    role: 'Exponential backoff with jitter via tenacity for resilient external API calls',
    stage: 1,
    content: retryPyRaw,
  },
  {
    path: 'ai_youtube_office/tests/test_pipeline_agents.py',
    folder: 'tests',
    name: 'test_pipeline_agents.py',
    role: 'Offline unit tests for Agents 3–7 plus full 7-agent interrupt/resume E2E test',
    stage: 7,
    content: testPipelinePyRaw,
  },
  {
    path: 'ai_youtube_office/tests/test_writer.py',
    folder: 'tests',
    name: 'test_writer.py',
    role: 'Offline originality, citation, duration, and Researcher -> Writer graph tests',
    stage: 2,
    content: testWriterPyRaw,
  },
  {
    path: 'ai_youtube_office/tests/test_researcher.py',
    folder: 'tests',
    name: 'test_researcher.py',
    role: 'Deterministic offline pytest suite for Researcher plus live API smoke test',
    stage: 1,
    content: testResearcherPyRaw,
  },
  {
    path: 'ai_youtube_office/database/schema.sql',
    folder: 'database',
    name: 'schema.sql',
    role: 'SQLite 3 relational schema for channels, video runs, 3D characters, VFX, history & audit logs',
    stage: 7,
    content: databaseSchemaSqlRaw,
  },
  {
    path: 'ai_youtube_office/src/database/db.py',
    folder: 'src/database',
    name: 'db.py',
    role: 'Python sqlite3 OfficeDatabase repository writing to database/ai_youtube_office.db',
    stage: 7,
    content: databasePyRaw,
  },
  {
    path: 'ai_youtube_office/tests/test_database.py',
    folder: 'tests',
    name: 'test_database.py',
    role: 'Offline pytest unit tests for SQLite 3 database schema and persistence',
    stage: 7,
    content: testDatabasePyRaw,
  },
  {
    path: 'ai_youtube_office/.env.example',
    folder: 'root',
    name: '.env.example',
    role: 'Complete environment template for all 7 agents',
    stage: 7,
    content: envExampleRaw,
  },
  {
    path: 'ai_youtube_office/requirements.txt',
    folder: 'root',
    name: 'requirements.txt',
    role: 'Complete Python dependencies (LangGraph, google-genai, edge-tts, Pexels/httpx, faster-whisper, Pillow)',
    stage: 7,
    content: requirementsRaw,
  },
  {
    path: 'ai_youtube_office/pyproject.toml',
    folder: 'root',
    name: 'pyproject.toml',
    role: 'Python 3.11+ metadata and pytest live-marker configuration',
    stage: 1,
    content: pyprojectRaw,
  },
  {
    path: 'ai_youtube_office/.gitignore',
    folder: 'root',
    name: '.gitignore',
    role: 'Keeps .env, secrets, virtualenvs, and generated media out of version control',
    stage: 1,
    content: gitignoreRaw,
  },
  {
    path: 'ai_youtube_office/README.md',
    folder: 'root',
    name: 'README.md',
    role: 'Complete setup, FFmpeg/OAuth config, and test instructions',
    stage: 7,
    content: readmeRaw,
  },
];

export const AGENT_ROADMAP: AgentSpec[] = [
  {
    id: 1,
    name: 'Researcher',
    status: 'Built',
    modulePath: 'src/agents/researcher.py',
    filePath: 'ai_youtube_office/src/agents/researcher.py',
    summary: 'Finds 5 rising topics in India this week via Google Trends and YouTube Data API v3, then scores each 0-100.',
    inputs: 'niche, language, region (IN), 7-day window',
    outputs: 'research_topics[5], selected_topic, research_topics.json',
    tools: 'google-api-python-client, pytrends, tenacity',
  },
  {
    id: 2,
    name: 'Writer',
    status: 'Built',
    modulePath: 'src/agents/writer.py',
    filePath: 'ai_youtube_office/src/agents/writer.py',
    summary: 'Grounds facts via Google Search, writes an original 45-60s script with a 3-second hook and creator angle, enforces 4-gram originality, and outputs visual beats + YouTube metadata.',
    inputs: 'selected_topic, language, creator_angle, target_duration_sec',
    outputs: 'script_package, script_package.json, script.txt',
    tools: 'google-genai (gemini-4-hydrogen + GoogleSearch), tenacity',
  },
  {
    id: 3,
    name: 'Voice',
    status: 'Built',
    modulePath: 'src/agents/voice.py',
    filePath: 'ai_youtube_office/src/agents/voice.py',
    summary: 'Synthesizes crisp Indian neural voiceover audio in English, Telugu, or Hindi using Microsoft edge-tts and probes exact MP3 duration.',
    inputs: 'script_package.narration_script, language',
    outputs: 'voiceover_path (.mp3), voiceover_duration_sec, voice_name',
    tools: 'edge-tts, ffprobe, tenacity',
  },
  {
    id: 4,
    name: 'Visuals',
    status: 'Built',
    modulePath: 'src/agents/visuals.py',
    filePath: 'ai_youtube_office/src/agents/visuals.py',
    summary: 'Downloads licensed 9:16 portrait stock clips from Pexels matching each visual beat, deduplicates IDs, and logs license provenance.',
    inputs: 'script_package.visual_beats, allow_third_party_creator_footage=False',
    outputs: 'visual_clips[], visual_manifest.json',
    tools: 'Pexels Video API (httpx), tenacity',
  },
  {
    id: 5,
    name: 'Editor',
    status: 'Built',
    modulePath: 'src/agents/editor.py',
    filePath: 'ai_youtube_office/src/agents/editor.py',
    summary: 'Joins Pexels clips and voiceover at 1080x1920 via FFmpeg, transcribes timed captions with faster-whisper, and renders a high-contrast Pillow thumbnail.',
    inputs: 'visual_clips[], voiceover_path',
    outputs: 'captions.srt, final_short.mp4, thumbnail.jpg',
    tools: 'FFmpeg, faster-whisper, Pillow',
  },
  {
    id: 6,
    name: 'Manager',
    status: 'Built',
    modulePath: 'src/agents/manager.py',
    filePath: 'ai_youtube_office/src/agents/manager.py',
    summary: 'Audits hook strength, sources, originality, Pexels licensing, and 30-day repeat history, then pauses via LangGraph interrupt() for human approval.',
    inputs: 'script_package, visual_clips, edited_video_path, published_history.json',
    outputs: 'manager_approved (bool), manager_audit',
    tools: 'LangGraph interrupt() + MemorySaver checkpointing',
  },
  {
    id: 7,
    name: 'Uploader',
    status: 'Built',
    modulePath: 'src/agents/uploader.py',
    filePath: 'ai_youtube_office/src/agents/uploader.py',
    summary: 'Uploads approved Short strictly as private via YouTube Data API v3 OAuth, sets containsSyntheticMedia=True, uploads thumbnail, and updates topic history.',
    inputs: 'manager_approved == True, edited_video_path, thumbnail_path, metadata',
    outputs: 'upload_result (video_id, studio_url, private), published_history.json',
    tools: 'YouTube Data API v3 OAuth 2.0 (google-auth-oauthlib), tenacity',
  },
];

export const FOLDER_TREE_TEXT = `ai_youtube_office/
├── .env.example
├── .gitignore
├── pyproject.toml
├── requirements.txt
├── README.md
├── database/
│   ├── ai_youtube_office.db    # Live SQLite 3 database (bundled in ZIP)
│   ├── schema.sql              # 8-table relational SQL schema
│   └── studio_export.json      # JSON snapshot of live studio records
├── output/
│   └── .gitkeep
├── logs/
│   └── .gitkeep
├── src/
│   ├── __init__.py
│   ├── config.py
│   ├── state.py
│   ├── graph.py                # Full 7-agent LangGraph StateGraph
│   ├── database/
│   │   ├── __init__.py
│   │   └── db.py               # Python sqlite3 database manager
│   ├── utils/
│   │   ├── __init__.py
│   │   ├── logger.py
│   │   └── retry.py
│   └── agents/
│       ├── __init__.py
│       ├── researcher.py       # Agent 1 (Built)
│       ├── writer.py           # Agent 2 (Built)
│       ├── voice.py            # Agent 3 (Built)
│       ├── visuals.py          # Agent 4 (Built)
│       ├── editor.py           # Agent 5 (Built)
│       ├── manager.py          # Agent 6 (Built)
│       └── uploader.py         # Agent 7 (Built)
└── tests/
    ├── __init__.py
    ├── test_researcher.py
    ├── test_writer.py
    ├── test_pipeline_agents.py
    └── test_database.py`;

export function buildBootstrapScript(): string {
  const lines: string[] = [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    '',
    'mkdir -p ai_youtube_office/src/agents ai_youtube_office/src/utils ai_youtube_office/tests ai_youtube_office/output ai_youtube_office/logs ai_youtube_office/secrets',
    'touch ai_youtube_office/src/__init__.py ai_youtube_office/src/agents/__init__.py ai_youtube_office/src/utils/__init__.py ai_youtube_office/tests/__init__.py ai_youtube_office/output/.gitkeep ai_youtube_office/logs/.gitkeep',
    '',
  ];

  for (const file of PROJECT_FILES) {
    lines.push(`cat <<'EOF_AI_YT_OFFICE' > "${file.path}"`);
    lines.push(file.content.replace(/\n$/, ''));
    lines.push('EOF_AI_YT_OFFICE');
    lines.push('');
  }

  lines.push('echo "Complete 7-agent AI YouTube Office written to ./ai_youtube_office"');
  return lines.join('\n');
}
