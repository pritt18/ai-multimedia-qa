import logging

from app.core.config import get_settings
from app.core.logging import configure_logging, get_logger


def test_settings_defaults_and_directories(monkeypatch):
    settings = get_settings()
    settings.ensure_directories()

    assert settings.app_name == "Multimodal AI Knowledge Assistant"
    assert settings.environment == "test"
    assert settings.upload_dir.exists()
    assert settings.chroma_persist_dir.exists()
    assert "http://localhost:5173" in settings.cors_origin_list

    from app.core.config import clear_settings_cache

    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.setenv("CORS_ORIGINS", "*, https://app.example.com/")
    monkeypatch.setenv("GROQ_API_KEY", "  gsk-trimmed-key  ")
    clear_settings_cache()
    prod_settings = get_settings()
    assert prod_settings.cors_origin_list == ["https://app.example.com"]
    assert prod_settings.groq_api_key == "gsk-trimmed-key"


def test_configure_logging():
    configure_logging("DEBUG")
    logger = get_logger("app.test")
    assert logger.getEffectiveLevel() == logging.DEBUG
