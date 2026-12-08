# AI YouTube Office (Python + LangGraph)

Complete 7-agent automated YouTube Shorts (`9:16`, `45–60s`) production pipeline built with LangGraph.

## Implemented Agents (7 / 7)
1. **Researcher (`src/agents/researcher.py`)**: Finds 5 rising topics in India this week via Google Trends + YouTube Data API v3 and scores each 0–100.
2. **Writer (`src/agents/writer.py`)**: Grounds facts with Gemini Google Search, drafts an original 45–60s script in `English`, `Telugu`, or `Hindi` with a 3-second hook, creator angle, visual beats, 4-gram originality check, title, description (with sources), and tags.
3. **Voice (`src/agents/voice.py`)**: Synthesizes Indian neural voiceover MP3 via `edge-tts` (`en-IN`, `te-IN`, `hi-IN`).
4. **Visuals (`src/agents/visuals.py`)**: Downloads free-license 9:16 portrait stock clips from Pexels and writes `visual_manifest.json`. Never reuses other creators' footage.
5. **Editor (`src/agents/editor.py`)**: Joins Pexels clips + audio at `1080x1920` via FFmpeg, burns timed captions from `faster-whisper`, and generates a `1080x1920` Pillow thumbnail.
6. **Manager (`src/agents/manager.py`)**: Rejects weak, repeated (30-day history), unverified, unoriginal, or unlicensed videos, then pauses via LangGraph `interrupt()` waiting for your explicit approval.
7. **Uploader (`src/agents/uploader.py`)**: After approval, uploads to YouTube Data API v3 strictly as **`private`**, sets `containsSyntheticMedia=True`, uploads the thumbnail, and logs the topic in `output/published_history.json`.

## Setup
```bash
cd ai_youtube_office
python3.11 -m venv .venv
source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env
# Install FFmpeg: brew install ffmpeg (macOS) | sudo apt install ffmpeg (Linux)
# Add YOUTUBE_API_KEY, GEMINI_API_KEY, PEXELS_API_KEY to .env
# Place YouTube OAuth Desktop JSON at secrets/client_secret.json
```

## Run & Test
```bash
# Offline deterministic unit + full 7-agent E2E tests (no API keys required)
pytest -v

# Live API smoke tests (uses keys from .env)
pytest -v -m live

# Run the full 7-agent interactive office (pauses at Manager for your [y/N] approval)
python -m src.graph
```
