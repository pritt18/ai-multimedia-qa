from pathlib import Path
import sys
from types import SimpleNamespace
import types
import uuid

import numpy as np
import pytest

from app.core.config import clear_settings_cache, get_settings
from app.db import session as db_session
from app.db.models import Document, TranscriptSegment
from app.services import chroma_client, ingestion_service, vector_service
from app.services.pdf_service import PDFExtractionResult, PageText
from app.services.whisper_service import TranscriptSegmentData, TranscriptionResult
from tests.conftest import HashEmbedder


def test_chunking_preserves_page_and_timestamp_metadata():
    pages = [
        PageText(page_number=1, text="Alpha " * 150),
        PageText(page_number=2, text="Beta " * 50),
    ]
    pdf_chunks = vector_service.chunk_pdf_pages("doc-pdf", pages, chunk_size=300, chunk_overlap=50)
    assert len(pdf_chunks) >= 3
    assert pdf_chunks[0].metadata["page_number"] == 1
    assert pdf_chunks[-1].metadata["page_number"] == 2
    assert all(c.metadata["document_id"] == "doc-pdf" for c in pdf_chunks)

    segments = [
        TranscriptSegmentData(0, 0.0, 4.0, "Intro sentence. " * 15),
        TranscriptSegmentData(1, 4.0, 8.0, "   "),
        TranscriptSegmentData(2, 8.0, 12.0, "Middle explanation. " * 15),
        TranscriptSegmentData(3, 12.0, 16.0, "Closing remarks."),
    ]
    media_chunks = vector_service.chunk_transcript_segments("doc-vid", "video", segments, max_chars=300)
    assert len(media_chunks) >= 2
    assert media_chunks[0].metadata["start_time"] == 0.0
    assert media_chunks[-1].metadata["end_time"] == 16.0


def test_vector_indexing_deletion_and_embedder_providers(monkeypatch):
    with pytest.raises(ValueError, match="No text chunks"):
        vector_service.index_document_chunks([], embedder=HashEmbedder())

    chunks = vector_service.chunk_pdf_pages("doc-1", [PageText(1, "FastAPI and ChromaDB integration.")])
    count = vector_service.index_document_chunks(chunks, embedder=HashEmbedder())
    assert count == 1
    assert chroma_client.get_knowledge_collection().count() == 1

    vector_service.delete_document_vectors("doc-1")
    assert chroma_client.get_knowledge_collection().count() == 0

    # LocalSentenceEmbedder branch
    class FakeST:
        def __init__(self, model_name, local_files_only=False):
            if local_files_only:
                raise RuntimeError("not cached")
            self.model_name = model_name

        def encode(self, texts, normalize_embeddings=True):
            return np.ones((len(texts), 4), dtype=np.float32)

    monkeypatch.setitem(sys.modules, "sentence_transformers", types.SimpleNamespace(SentenceTransformer=FakeST))
    local_emb = vector_service.get_embedder(get_settings())
    assert local_emb.embed_documents([]) == []
    assert len(local_emb.embed_documents(["hello"])) == 1

    # OpenAIEmbedder missing key & valid key
    monkeypatch.setenv("EMBEDDING_PROVIDER", "openai")
    monkeypatch.setenv("OPENAI_API_KEY", "")
    clear_settings_cache()
    vector_service.reset_embedder()
    with pytest.raises(RuntimeError, match="requires OPENAI_API_KEY"):
        vector_service.get_embedder(get_settings())

    class FakeOpenAI:
        def __init__(self, api_key):
            self.embeddings = SimpleNamespace(
                create=lambda model, input: SimpleNamespace(
                    data=[SimpleNamespace(embedding=[0.2, 0.3]) for _ in input]
                )
            )

    monkeypatch.setitem(sys.modules, "openai", types.SimpleNamespace(OpenAI=FakeOpenAI))
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    clear_settings_cache()
    vector_service.reset_embedder()
    openai_emb = vector_service.get_embedder(get_settings())
    assert openai_emb.embed_documents([]) == []
    assert openai_emb.embed_documents(["abc"]) == [[0.2, 0.3]]


def test_process_document_success_and_failure_states(monkeypatch):
    db_session.init_db()
    settings = get_settings()
    settings.ensure_directories()
    factory = db_session.get_session_factory()

    monkeypatch.setattr(vector_service, "get_embedder", lambda _s=None: HashEmbedder())

    # 1. Missing document ID is a clean no-op
    ingestion_service.process_document(uuid.uuid4(), session_factory=factory, settings=settings)

    # 2. Missing file on disk -> failed
    db = factory()
    missing_doc = Document(
        filename="ghost.pdf",
        stored_filename="missing_ghost.pdf",
        file_type="pdf",
        mime_type="application/pdf",
        file_size=10,
        status="pending",
    )
    db.add(missing_doc)
    db.commit()
    missing_id = missing_doc.id
    db.close()

    ingestion_service.process_document(missing_id, session_factory=factory, settings=settings)
    db = factory()
    assert db.query(Document).filter(Document.id == missing_id).first().status == "failed"
    db.close()

    # 3. Successful PDF & Video ingestion
    pdf_stored = "doc_sample.pdf"
    (Path(settings.upload_dir) / pdf_stored).write_bytes(b"%PDF-1.4")
    vid_stored = "doc_video.mp4"
    (Path(settings.upload_dir) / vid_stored).write_bytes(b"mp4")

    db = factory()
    pdf_doc = Document(
        filename="sample.pdf",
        stored_filename=pdf_stored,
        file_type="pdf",
        mime_type="application/pdf",
        file_size=8,
        status="pending",
    )
    vid_doc = Document(
        filename="video.mp4",
        stored_filename=vid_stored,
        file_type="video",
        mime_type="video/mp4",
        file_size=3,
        status="pending",
    )
    db.add_all([pdf_doc, vid_doc])
    db.commit()
    pdf_id, vid_id = pdf_doc.id, vid_doc.id
    db.close()

    monkeypatch.setattr(
        ingestion_service,
        "extract_pdf_pages",
        lambda _p: PDFExtractionResult(
            pages=[PageText(1, "Extracted PDF text")],
            full_text="Extracted PDF text",
            page_count=1,
        ),
    )
    monkeypatch.setattr(
        ingestion_service,
        "transcribe_media",
        lambda _p, settings=None: TranscriptionResult(
            full_text="Video spoken words",
            segments=[TranscriptSegmentData(0, 0.0, 3.0, "Video spoken words")],
            duration_seconds=3.0,
        ),
    )

    ingestion_service.process_document(pdf_id, session_factory=factory, settings=settings)
    ingestion_service.process_document(vid_id, session_factory=factory, settings=settings)

    db = factory()
    refreshed_pdf = db.query(Document).filter(Document.id == pdf_id).first()
    refreshed_vid = db.query(Document).filter(Document.id == vid_id).first()
    assert refreshed_pdf.status == "ready"
    assert refreshed_pdf.page_count == 1
    assert refreshed_vid.status == "ready"
    assert refreshed_vid.duration_seconds == 3.0
    assert db.query(TranscriptSegment).filter(TranscriptSegment.document_id == vid_id).count() == 1
    db.close()
