from typing import Optional

import chromadb
from chromadb.api import ClientAPI
from chromadb.api.models.Collection import Collection

from app.core.config import get_settings
from app.core.logging import get_logger

logger = get_logger(__name__)

_chroma_client: Optional[ClientAPI] = None


def get_chroma_client() -> ClientAPI:
    global _chroma_client
    if _chroma_client is None:
        settings = get_settings()
        settings.ensure_directories()
        _chroma_client = chromadb.PersistentClient(path=str(settings.chroma_persist_dir))
    return _chroma_client


def get_knowledge_collection() -> Collection:
    settings = get_settings()
    client = get_chroma_client()
    return client.get_or_create_collection(name=settings.chroma_collection_name)


def check_vector_store_health() -> bool:
    try:
        client = get_chroma_client()
        client.heartbeat()
        get_knowledge_collection()
        return True
    except Exception as exc:
        logger.warning("ChromaDB health check failed: %s", exc)
        return False


def reset_chroma_client() -> None:
    global _chroma_client
    _chroma_client = None
