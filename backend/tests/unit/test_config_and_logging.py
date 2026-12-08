import logging
from pathlib import Path

from app.core import config as config_module
from app.core.config import clear_settings_cache, get_settings
from app.core.logging import configure_logging, get_logger


def test_settings_defaults_and_directories(monkeypatch):
    settings = get_settings()
    settings.ensure_directories()

    assert settings.app_name == "Multimodal AI Knowledge Assistant"
    assert settings.environment == "test"
    assert settings.upload_dir.exists()
    assert settings.chroma_persist_dir.exists()
    assert "http://localhost:5173" in settings.cors_origin_list

    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.setenv("CORS_ORIGINS", "*, https://app.example.com/")
    monkeypatch.setenv("GROQ_API_KEY", "  gsk-trimmed-key  ")
    clear_settings_cache()
    prod_settings = get_settings()
    assert prod_settings.cors_origin_list == ["https://app.example.com"]
    assert prod_settings.groq_api_key == "gsk-trimmed-key"


def test_ensure_directories_falls_back_on_permission_error(tmp_path, monkeypatch):
    monkeypatch.setattr(config_module, "BASE_DIR", tmp_path)
    monkeypatch.setenv("UPLOAD_DIR", "/app/storage/uploads")
    monkeypatch.setenv("CHROMA_PERSIST_DIR", "/app/storage/chroma_data")
    clear_settings_cache()

    orig_mkdir = Path.mkdir

    def fake_mkdir(self, *args, **kwargs):
        if str(self).replace("\\", "/").startswith("/app/storage"):
            raise PermissionError(13, "Permission denied", "/app")
        return orig_mkdir(self, *args, **kwargs)

    monkeypatch.setattr(Path, "mkdir", fake_mkdir)
    settings = get_settings()
    settings.ensure_directories()

    assert settings.upload_dir == tmp_path / "uploads"
    assert settings.chroma_persist_dir == tmp_path / "chroma_data"
    assert settings.upload_dir.exists()
    assert settings.chroma_persist_dir.exists()


def test_configure_logging():
    configure_logging("DEBUG")
    logger = get_logger("app.test")
    assert logger.getEffectiveLevel() == logging.DEBUG
