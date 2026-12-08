import hashlib
from pathlib import Path

import pytest

from app.core.config import clear_settings_cache
from app.db.session import reset_db_engine
from app.services.chroma_client import reset_chroma_client
from app.services.rag_service import reset_llm
from app.services.vector_service import reset_embedder
from app.services.whisper_service import reset_whisper_model


class HashEmbedder:
    """Deterministic lightweight embedder for fast unit and integration tests."""

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        vectors: list[list[float]] = []
        for text in texts:
            digest = hashlib.sha256(text.lower().encode("utf-8")).digest()
            vectors.append([(b - 128) / 128.0 for b in digest[:16]])
        return vectors

    def embed_query(self, text: str) -> list[float]:
        return self.embed_documents([text])[0]


@pytest.fixture(autouse=True)
def isolated_environment(tmp_path: Path, monkeypatch):
    db_file = tmp_path / "data" / "test.db"
    chroma_dir = tmp_path / "chroma_data"
    upload_dir = tmp_path / "uploads"

    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db_file.as_posix()}")
    monkeypatch.setenv("CHROMA_PERSIST_DIR", str(chroma_dir))
    monkeypatch.setenv("CHROMA_COLLECTION_NAME", "test_chunks")
    monkeypatch.setenv("UPLOAD_DIR", str(upload_dir))
    monkeypatch.setenv("ENVIRONMENT", "test")
    monkeypatch.setenv("GROQ_API_KEY", "")
    monkeypatch.setenv("OPENAI_API_KEY", "")

    clear_settings_cache()
    reset_db_engine()
    reset_chroma_client()
    reset_embedder()
    reset_whisper_model()
    reset_llm()

    yield

    reset_db_engine()
    reset_chroma_client()
    reset_embedder()
    reset_whisper_model()
    reset_llm()
    clear_settings_cache()
