"""Environment-driven settings for AI YouTube Office (Agents 1–7).

All API keys, OAuth secret paths, and runtime preferences are loaded strictly from `.env`.
"""

from __future__ import annotations

from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

SupportedLanguage = Literal["English", "Telugu", "Hindi"]

LANGUAGE_ISO_MAP: dict[str, str] = {
    "English": "en",
    "Telugu": "te",
    "Hindi": "hi",
}

LANGUAGE_TRENDS_HL_MAP: dict[str, str] = {
    "English": "en-IN",
    "Telugu": "te-IN",
    "Hindi": "hi-IN",
}

DEFAULT_EDGE_TTS_VOICES: dict[str, str] = {
    "English": "en-IN-PrabhatNeural",
    "Telugu": "te-IN-MohanNeural",
    "Hindi": "hi-IN-MadhurNeural",
}


class Settings(BaseSettings):
    """Application settings loaded from environment variables or `.env`."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Channel preferences
    channel_name: str = Field(default="Katta Manik", alias="CHANNEL_NAME")
    channel_niche: str = Field(default="AI and data science tips", alias="CHANNEL_NICHE")
    channel_language: SupportedLanguage = Field(default="English", alias="CHANNEL_LANGUAGE")
    target_region: str = Field(default="IN", alias="TARGET_REGION")
    video_format: str = Field(default="shorts_9_16", alias="VIDEO_FORMAT")
    target_duration_min_sec: int = Field(default=45, alias="TARGET_DURATION_MIN_SEC")
    target_duration_max_sec: int = Field(default=60, alias="TARGET_DURATION_MAX_SEC")

    # Agent 1: Researcher
    youtube_api_key: SecretStr = Field(default=SecretStr(""), alias="YOUTUBE_API_KEY")

    # Agent 2: Writer
    gemini_api_key: SecretStr = Field(default=SecretStr(""), alias="GEMINI_API_KEY")
    gemini_model: str = Field(default="gemini-4-hydrogen", alias="GEMINI_MODEL")
    creator_angle: str = Field(
        default="Practical Indian AI & data engineer sharing one immediately usable production tip",
        alias="CREATOR_ANGLE",
    )

    # Agent 3: Voice (edge-tts)
    edge_tts_voice: str = Field(default="", alias="EDGE_TTS_VOICE")
    edge_tts_rate: str = Field(default="+4%", alias="EDGE_TTS_RATE")

    # Agent 4: Visuals (Pexels)
    pexels_api_key: SecretStr = Field(default=SecretStr(""), alias="PEXELS_API_KEY")

    # Agent 5: Editor (FFmpeg + faster-whisper)
    whisper_model_size: str = Field(default="base", alias="WHISPER_MODEL_SIZE")
    whisper_device: str = Field(default="cpu", alias="WHISPER_DEVICE")
    whisper_compute_type: str = Field(default="int8", alias="WHISPER_COMPUTE_TYPE")

    # Agent 6: Manager
    topic_repeat_cooldown_days: int = Field(default=30, ge=1, alias="TOPIC_REPEAT_COOLDOWN_DAYS")
    history_file: Path = Field(default=Path("output/published_history.json"), alias="HISTORY_FILE")

    # Agent 7: Uploader (YouTube Data API v3 OAuth 2.0)
    youtube_oauth_client_secrets_file: Path = Field(
        default=Path("secrets/client_secret.json"),
        alias="YOUTUBE_OAUTH_CLIENT_SECRETS_FILE",
    )
    youtube_oauth_token_file: Path = Field(
        default=Path("secrets/youtube_token.json"),
        alias="YOUTUBE_OAUTH_TOKEN_FILE",
    )
    youtube_category_id: str = Field(default="28", alias="YOUTUBE_CATEGORY_ID")

    # Runtime & reliability
    log_level: str = Field(default="INFO", alias="LOG_LEVEL")
    max_retries: int = Field(default=3, ge=1, le=8, alias="MAX_RETRIES")
    retry_base_delay_sec: float = Field(default=2.0, ge=0.2, alias="RETRY_BASE_DELAY_SEC")
    output_dir: Path = Field(default=Path("output"), alias="OUTPUT_DIR")
    logs_dir: Path = Field(default=Path("logs"), alias="LOGS_DIR")
    database_path: Path = Field(
        default=Path("database/ai_youtube_office.db"), alias="DATABASE_PATH"
    )

    @property
    def language_iso(self) -> str:
        return LANGUAGE_ISO_MAP[self.channel_language]

    @property
    def trends_hl(self) -> str:
        return LANGUAGE_TRENDS_HL_MAP[self.channel_language]

    @property
    def resolved_tts_voice(self) -> str:
        return self.edge_tts_voice.strip() or DEFAULT_EDGE_TTS_VOICES[self.channel_language]

    def require_youtube_api_key(self) -> str:
        key = self.youtube_api_key.get_secret_value().strip()
        if not key or key == "YOUR_YOUTUBE_DATA_API_V3_KEY":
            raise ValueError("YOUTUBE_API_KEY is missing in .env.")
        return key

    def require_gemini_api_key(self) -> str:
        key = self.gemini_api_key.get_secret_value().strip()
        if not key or key == "YOUR_GEMINI_API_KEY":
            raise ValueError("GEMINI_API_KEY is missing in .env.")
        return key

    def require_pexels_api_key(self) -> str:
        key = self.pexels_api_key.get_secret_value().strip()
        if not key or key == "YOUR_PEXELS_API_KEY":
            raise ValueError("PEXELS_API_KEY is missing in .env.")
        return key


def load_settings() -> Settings:
    """Load settings and ensure output/log directories exist."""
    settings = Settings()
    settings.output_dir.mkdir(parents=True, exist_ok=True)
    settings.logs_dir.mkdir(parents=True, exist_ok=True)
    return settings
