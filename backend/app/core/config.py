from functools import lru_cache
import logging
from pathlib import Path
from typing import Literal

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BASE_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Multimodal AI Knowledge Assistant"
    environment: str = "development"
    log_level: str = "INFO"

    database_url: str = f"sqlite:///{(BASE_DIR / 'data' / 'assistant.db').as_posix()}"
    chroma_persist_dir: Path = BASE_DIR / "chroma_data"
    chroma_collection_name: str = "knowledge_chunks"
    upload_dir: Path = BASE_DIR / "uploads"
    max_file_size_mb: int = 100

    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000"

    groq_api_key: str = ""
    groq_model: str = "openai/gpt-oss-20b"

    whisper_mode: Literal["local", "api"] = "local"
    whisper_model: str = "base"

    embedding_provider: Literal["local", "openai"] = "local"
    embedding_model: str = "all-MiniLM-L6-v2"
    openai_api_key: str = ""

    @field_validator("groq_api_key", "openai_api_key", "groq_model", mode="before")
    @classmethod
    def _strip_string_values(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip()
        return value

    @property
    def cors_origin_list(self) -> list[str]:
        origins = [
            origin.strip().rstrip("/")
            for origin in self.cors_origins.split(",")
            if origin.strip().rstrip("/")
        ]
        if self.environment.lower() == "production":
            origins = [origin for origin in origins if origin != "*"]
        return origins

    def ensure_directories(self) -> None:
        self.upload_dir = _ensure_dir_with_fallback(
            self.upload_dir, BASE_DIR / "uploads", "upload"
        )
        self.chroma_persist_dir = _ensure_dir_with_fallback(
            self.chroma_persist_dir, BASE_DIR / "chroma_data", "chroma"
        )
        if self.database_url.startswith("sqlite:///"):
            raw_path = self.database_url.removeprefix("sqlite:///")
            if raw_path != ":memory:":
                Path(raw_path).parent.mkdir(parents=True, exist_ok=True)


def _ensure_dir_with_fallback(target: Path, fallback: Path, label: str) -> Path:
    try:
        target.mkdir(parents=True, exist_ok=True)
        return target
    except OSError as exc:
        if target.resolve(strict=False) == fallback.resolve(strict=False):
            raise
        logging.getLogger(__name__).warning(
            "Unable to initialize %s directory '%s' (%s); falling back to '%s'.",
            label,
            target,
            exc,
            fallback,
        )
        fallback.mkdir(parents=True, exist_ok=True)
        return fallback


@lru_cache
def get_settings() -> Settings:
    return Settings()


def clear_settings_cache() -> None:
    get_settings.cache_clear()
