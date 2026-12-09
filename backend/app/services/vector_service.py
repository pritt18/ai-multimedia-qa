from dataclasses import dataclass
import math
import re
import threading
from typing import Any, Callable, Optional, Protocol

from langchain_text_splitters import RecursiveCharacterTextSplitter

from app.core.config import Settings, get_settings
from app.core.logging import get_logger
from app.services.chroma_client import get_knowledge_collection
from app.services.pdf_service import PageText
from app.services.whisper_service import TranscriptSegmentData

logger = get_logger(__name__)


class VectorRetrievalError(RuntimeError):
    """Raised when querying the vector store fails."""


class Embedder(Protocol):
    def embed_documents(self, texts: list[str]) -> list[list[float]]: ...
    def embed_query(self, text: str) -> list[float]: ...


@dataclass(frozen=True)
class TextChunk:
    chunk_index: int
    text: str
    metadata: dict[str, Any]


@dataclass(frozen=True)
class RetrievedChunk:
    text: str
    metadata: dict[str, Any]
    score: float


@dataclass(frozen=True)
class TimestampMatch:
    document_id: str
    start_time: float
    end_time: float
    text: str
    score: float


class LocalSentenceEmbedder:
    def __init__(self, model_name: str, prefer_onnx: bool = False):
        self._model = None
        self._onnx_ef = None
        if prefer_onnx and model_name == "all-MiniLM-L6-v2":
            try:
                from chromadb.utils.embedding_functions import ONNXMiniLM_L6_V2

                logger.info(
                    "Using lightweight ChromaDB ONNXMiniLM_L6_V2 embeddings for production"
                )
                self._onnx_ef = ONNXMiniLM_L6_V2()
                return
            except Exception as exc:
                logger.warning(
                    "ONNXMiniLM_L6_V2 unavailable (%s); falling back to SentenceTransformer",
                    exc,
                )

        try:
            from sentence_transformers import SentenceTransformer

            try:
                self._model = SentenceTransformer(model_name, local_files_only=True)
            except Exception:
                logger.info("Downloading SentenceTransformer model '%s'", model_name)
                self._model = SentenceTransformer(model_name)
        except ModuleNotFoundError:
            from chromadb.utils.embedding_functions import ONNXMiniLM_L6_V2

            logger.info(
                "sentence-transformers unavailable; using ChromaDB ONNXMiniLM_L6_V2 embeddings"
            )
            self._onnx_ef = ONNXMiniLM_L6_V2()

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        if self._onnx_ef is not None:
            vectors = self._onnx_ef(texts)
            return [[float(x) for x in vec] for vec in vectors]
        vectors = self._model.encode(texts, normalize_embeddings=True)
        return vectors.tolist()

    def embed_query(self, text: str) -> list[float]:
        return self.embed_documents([text])[0]


class OpenAIEmbedder:
    _BATCH_SIZE = 100

    def __init__(self, api_key: str, model: str = "text-embedding-3-small"):
        cleaned_key = (api_key or "").strip()
        if not cleaned_key:
            raise RuntimeError("OpenAI embedding provider requires OPENAI_API_KEY.")
        from openai import OpenAI

        try:
            self._client = OpenAI(api_key=cleaned_key, timeout=25.0, max_retries=1)
        except TypeError:
            self._client = OpenAI(api_key=cleaned_key)
        self._model = model

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        embeddings: list[list[float]] = []
        for start in range(0, len(texts), self._BATCH_SIZE):
            batch = texts[start : start + self._BATCH_SIZE]
            resp = self._client.embeddings.create(model=self._model, input=batch)
            embeddings.extend([float(x) for x in item.embedding] for item in resp.data)
        return embeddings

    def embed_query(self, text: str) -> list[float]:
        return self.embed_documents([text])[0]


_embedder_lock = threading.Lock()
_embedder_instance: Optional[Embedder] = None
_embedder_key: Optional[tuple[str, str]] = None


def get_embedder(settings: Optional[Settings] = None) -> Embedder:
    global _embedder_instance, _embedder_key
    cfg = settings or get_settings()
    prefer_onnx = cfg.environment.lower() == "production"
    key = (cfg.embedding_provider, cfg.embedding_model)

    if _embedder_instance is None or _embedder_key != key:
        with _embedder_lock:
            if _embedder_instance is None or _embedder_key != key:
                if cfg.embedding_provider == "openai":
                    _embedder_instance = OpenAIEmbedder(cfg.openai_api_key)
                else:
                    _embedder_instance = LocalSentenceEmbedder(
                        cfg.embedding_model,
                        prefer_onnx=prefer_onnx,
                    )
                _embedder_key = key
    return _embedder_instance


def reset_embedder() -> None:
    global _embedder_instance, _embedder_key
    _embedder_instance = None
    _embedder_key = None


def chunk_pdf_pages(
    document_id: str,
    pages: list[PageText],
    chunk_size: int = 600,
    chunk_overlap: int = 100,
) -> list[TextChunk]:
    splitter = RecursiveCharacterTextSplitter(
        chunk_size=chunk_size,
        chunk_overlap=chunk_overlap,
    )
    chunks: list[TextChunk] = []

    for page in pages:
        for piece in splitter.split_text(page.text):
            cleaned = piece.strip()
            if not cleaned:
                continue
            idx = len(chunks)
            chunks.append(
                TextChunk(
                    chunk_index=idx,
                    text=cleaned,
                    metadata={
                        "document_id": document_id,
                        "file_type": "pdf",
                        "page_number": page.page_number,
                        "chunk_index": idx,
                    },
                )
            )
    return chunks


def chunk_transcript_segments(
    document_id: str,
    file_type: str,
    segments: list[TranscriptSegmentData],
    max_chars: int = 500,
) -> list[TextChunk]:
    chunks: list[TextChunk] = []
    buffer: list[TranscriptSegmentData] = []
    buffer_len = 0

    def flush(group: list[TranscriptSegmentData]) -> None:
        idx = len(chunks)
        chunks.append(
            TextChunk(
                chunk_index=idx,
                text=" ".join(seg.text for seg in group),
                metadata={
                    "document_id": document_id,
                    "file_type": file_type,
                    "start_time": group[0].start_time,
                    "end_time": group[-1].end_time,
                    "chunk_index": idx,
                },
            )
        )

    for seg in segments:
        text = seg.text.strip()
        if not text:
            continue
        if buffer and buffer_len + len(text) + 1 > max_chars:
            flush(buffer)
            last_seg = buffer[-1]
            if len(buffer) > 1 and len(last_seg.text) + len(text) + 1 <= max_chars:
                buffer = [last_seg, seg]
                buffer_len = len(last_seg.text) + len(text) + 1
            else:
                buffer = [seg]
                buffer_len = len(text)
        else:
            buffer.append(seg)
            buffer_len += len(text) + (1 if len(buffer) > 1 else 0)

    if buffer:
        flush(buffer)

    return chunks


def build_chunks_from_document(doc: Any) -> list[TextChunk]:
    """Rebuild indexable TextChunk objects from persisted database document content."""
    doc_id = str(doc.id)
    if getattr(doc, "file_type", None) == "pdf":
        extracted = (getattr(doc, "extracted_text", None) or "").strip()
        if not extracted:
            return []
        raw_blocks = [block.strip() for block in extracted.split("\n\n") if block.strip()]
        page_cap = getattr(doc, "page_count", None)
        pages = [
            PageText(
                page_number=min(idx, int(page_cap)) if page_cap else idx,
                text=block,
            )
            for idx, block in enumerate(raw_blocks, start=1)
        ]
        return chunk_pdf_pages(doc_id, pages)

    raw_segments = getattr(doc, "segments", None) or []
    if raw_segments:
        seg_data = [
            TranscriptSegmentData(
                segment_index=int(getattr(seg, "segment_index", idx)),
                start_time=float(getattr(seg, "start_time", 0.0)),
                end_time=float(getattr(seg, "end_time", 0.0)),
                text=str(getattr(seg, "text", "")),
            )
            for idx, seg in enumerate(raw_segments)
        ]
        return chunk_transcript_segments(doc_id, str(doc.file_type), seg_data)

    extracted = (getattr(doc, "extracted_text", None) or "").strip()
    if not extracted:
        return []
    duration = float(getattr(doc, "duration_seconds", 0.0) or 0.0)
    return chunk_transcript_segments(
        doc_id,
        str(doc.file_type),
        [TranscriptSegmentData(segment_index=0, start_time=0.0, end_time=duration, text=extracted)],
    )


def index_document_chunks(
    chunks: list[TextChunk],
    embedder: Optional[Embedder] = None,
    settings: Optional[Settings] = None,
) -> int:
    if not chunks:
        raise ValueError("No text chunks available for vector indexing.")

    active_embedder = embedder or get_embedder(settings)
    texts = [chunk.text for chunk in chunks]
    embeddings = active_embedder.embed_documents(texts)
    ids = [f"{chunk.metadata['document_id']}_chunk_{chunk.chunk_index}" for chunk in chunks]
    metadatas = [chunk.metadata for chunk in chunks]

    collection = get_knowledge_collection()
    collection.upsert(
        ids=ids,
        embeddings=embeddings,
        documents=texts,
        metadatas=metadatas,
    )
    logger.info(
        "Indexed %d chunks in ChromaDB for document %s",
        len(chunks),
        chunks[0].metadata["document_id"],
    )
    return len(chunks)


def query_document_chunks(
    document_id: str,
    query: str,
    k: int = 4,
    embedder: Optional[Embedder] = None,
    settings: Optional[Settings] = None,
    fallback_reindex: Optional[Callable[[], list[TextChunk]]] = None,
) -> list[RetrievedChunk]:
    cleaned_query = query.strip()
    if not cleaned_query:
        return []

    try:
        collection = get_knowledge_collection()
        existing = collection.get(where={"document_id": document_id}, include=[])
        doc_count = len(existing.get("ids") or [])
        if doc_count == 0 and fallback_reindex is not None:
            rebuilt_chunks = fallback_reindex()
            if rebuilt_chunks:
                doc_count = index_document_chunks(
                    rebuilt_chunks,
                    embedder=embedder,
                    settings=settings,
                )
        if doc_count == 0:
            return []

        active_embedder = embedder or get_embedder(settings)
        query_vec = active_embedder.embed_query(cleaned_query)

        results = collection.query(
            query_embeddings=[query_vec],
            n_results=min(k, doc_count),
            where={"document_id": document_id},
            include=["documents", "metadatas", "distances"],
        )
    except Exception as exc:
        logger.exception("Vector retrieval failed for document %s: %s", document_id, exc)
        raise VectorRetrievalError("Unable to retrieve document context from the vector store.") from exc

    docs = (results.get("documents") or [[]])[0]
    metas = (results.get("metadatas") or [[]])[0]
    distances = (results.get("distances") or [[]])[0]

    chunks: list[RetrievedChunk] = []
    for text, meta, dist in zip(docs, metas, distances):
        score = round(1.0 / (1.0 + max(0.0, float(dist))), 4)
        chunks.append(RetrievedChunk(text=text, metadata=meta or {}, score=score))

    return chunks


def _tokenize(text: str) -> set[str]:
    return set(re.findall(r"[a-z0-9]+", text.lower()))


def _cosine_similarity(vec_a: list[float], vec_b: list[float]) -> float:
    dot = sum(a * b for a, b in zip(vec_a, vec_b))
    norm_a = math.sqrt(sum(a * a for a in vec_a))
    norm_b = math.sqrt(sum(b * b for b in vec_b))
    if norm_a == 0.0 or norm_b == 0.0:
        return 0.0
    return dot / (norm_a * norm_b)


def search_document_timestamps(
    document_id: str,
    topic: str,
    segments: list[Any],
    limit: int = 8,
    embedder: Optional[Embedder] = None,
    settings: Optional[Settings] = None,
) -> list[TimestampMatch]:
    cleaned_topic = topic.strip()
    if not cleaned_topic or not segments:
        return []

    topic_lower = cleaned_topic.lower()
    topic_tokens = _tokenize(cleaned_topic)

    active_embedder = embedder or get_embedder(settings)
    segment_texts = [seg.text for seg in segments]
    query_vec = active_embedder.embed_query(cleaned_topic)
    seg_vecs = active_embedder.embed_documents(segment_texts)

    scored: list[TimestampMatch] = []
    for seg, seg_vec in zip(segments, seg_vecs):
        seg_text = seg.text.strip()
        if not seg_text:
            continue
        exact_bonus = 1.0 if topic_lower in seg_text.lower() else 0.0
        seg_tokens = _tokenize(seg_text)
        overlap = len(topic_tokens & seg_tokens) / max(1, len(topic_tokens))
        semantic = max(0.0, _cosine_similarity(query_vec, seg_vec))
        score = round(exact_bonus + 0.5 * overlap + 0.5 * semantic, 4)

        if exact_bonus > 0.0 or overlap >= 0.4 or semantic >= 0.45:
            scored.append(
                TimestampMatch(
                    document_id=document_id,
                    start_time=float(seg.start_time),
                    end_time=float(seg.end_time),
                    text=seg_text,
                    score=score,
                )
            )

    scored.sort(key=lambda item: (-item.score, item.start_time))
    return scored[:limit]


def delete_document_vectors(document_id: str) -> None:
    try:
        collection = get_knowledge_collection()
        collection.delete(where={"document_id": document_id})
        logger.info("Deleted ChromaDB vectors for document %s", document_id)
    except Exception as exc:
        logger.warning("Failed deleting vectors for document %s: %s", document_id, exc)
