import json
import sys
from types import SimpleNamespace
import types
import uuid

import pytest

from app.core.config import clear_settings_cache, get_settings
from app.db import session as db_session
from app.db.models import ChatMessage, Document, TranscriptSegment
from app.services import rag_service, vector_service
from app.services.pdf_service import PageText
from app.services.whisper_service import TranscriptSegmentData
from tests.conftest import HashEmbedder


class FakeLLM:
    def __init__(self, answer="Grounded answer", stream_chunks=None, raise_on_invoke=None, raise_on_stream=None):
        self.answer = answer
        self.stream_chunks = stream_chunks
        self.raise_on_invoke = raise_on_invoke
        self.raise_on_stream = raise_on_stream
        self.calls = []

    def invoke(self, messages):
        self.calls.append(messages)
        if self.raise_on_invoke is not None:
            raise self.raise_on_invoke
        return SimpleNamespace(content=self.answer)

    def stream(self, messages):
        self.calls.append(messages)
        if self.raise_on_stream is not None:
            raise self.raise_on_stream
        chunks = self.stream_chunks if self.stream_chunks is not None else [
            SimpleNamespace(content=word + " ") for word in self.answer.split(" ")
        ]
        for ch in chunks:
            yield ch


def test_retrieval_filtering_by_document_id_and_timestamp_search():
    embedder = HashEmbedder()
    chunks_a = vector_service.chunk_pdf_pages("doc-a", [PageText(1, "PostgreSQL stores relational metadata.")])
    chunks_b = vector_service.chunk_pdf_pages("doc-b", [PageText(1, "MongoDB stores JSON documents.")])
    vector_service.index_document_chunks(chunks_a, embedder=embedder)
    vector_service.index_document_chunks(chunks_b, embedder=embedder)

    res_a = vector_service.query_document_chunks("doc-a", "relational metadata", k=4, embedder=embedder)
    assert len(res_a) == 1
    assert res_a[0].metadata["document_id"] == "doc-a"
    assert vector_service.query_document_chunks("doc-a", "   ", embedder=embedder) == []
    assert vector_service.query_document_chunks("missing-doc", "anything", embedder=embedder) == []

    segs = [
        TranscriptSegmentData(0, 0.0, 4.0, "Welcome to FastAPI backend design."),
        TranscriptSegmentData(1, 4.0, 9.0, "ChromaDB handles vector retrieval cleanly."),
        TranscriptSegmentData(2, 9.0, 12.0, "   "),
    ]
    matches = vector_service.search_document_timestamps("doc-vid", "ChromaDB vector", segs, embedder=embedder)
    assert len(matches) >= 1
    assert matches[0].start_time == 4.0
    assert matches[0].document_id == "doc-vid"
    assert vector_service.search_document_timestamps("doc-vid", "   ", segs, embedder=embedder) == []


def test_get_llm_config_and_citations(monkeypatch):
    with pytest.raises(RuntimeError, match="GROQ_API_KEY is not configured"):
        rag_service.get_llm(get_settings())

    monkeypatch.setenv("GROQ_API_KEY", "gsk-test")
    clear_settings_cache()
    monkeypatch.setitem(
        sys.modules,
        "langchain_groq",
        types.SimpleNamespace(ChatGroq=lambda **kw: SimpleNamespace(kind="groq", **kw)),
    )
    llm = rag_service.get_llm(get_settings())
    assert llm.kind == "groq"

    # Categorized LLM and retrieval error mapping (never leaks secrets)
    assert rag_service.classify_llm_error(rag_service.MissingApiKeyError("GROQ_API_KEY is not configured."))[0] == 503
    assert rag_service.classify_llm_error(vector_service.VectorRetrievalError("chroma fail"))[0] == 503

    auth_err = type("AuthenticationError", (Exception,), {"status_code": 401})("invalid api key gsk-secret")
    code, msg = rag_service.classify_llm_error(auth_err)
    assert code == 502 and "authentication" in msg.lower() and "gsk-secret" not in msg

    rate_err = type("RateLimitError", (Exception,), {"status_code": 429})("rate limit exceeded")
    assert rag_service.classify_llm_error(rate_err)[0] == 429

    model_err = type("NotFoundError", (Exception,), {"status_code": 404})("model not found")
    code_m, msg_m = rag_service.classify_llm_error(model_err)
    assert code_m == 502 and "model" in msg_m.lower()

    assert rag_service.classify_llm_error(TimeoutError("request timed out"))[0] == 504
    code_g, msg_g = rag_service.classify_llm_error(Exception("secret_token_xyz trace"))
    assert code_g == 502 and "secret_token_xyz" not in msg_g

    pdf_chunks = [
        vector_service.RetrievedChunk("Page 2 snippet", {"page_number": 2}, 0.9),
        vector_service.RetrievedChunk("Page 2 dup", {"page_number": 2}, 0.8),
        vector_service.RetrievedChunk("Page 1 snippet", {"page_number": 1}, 0.7),
    ]
    pdf_cites = rag_service.extract_citations(pdf_chunks, "pdf")
    assert [c["page_number"] for c in pdf_cites] == [2, 1]

    vid_chunks = [
        vector_service.RetrievedChunk("Later", {"start_time": 10.0, "end_time": 15.0}, 0.9),
        vector_service.RetrievedChunk("Earlier", {"start_time": 2.0, "end_time": 6.0}, 0.8),
        vector_service.RetrievedChunk("Dup", {"start_time": 2.0, "end_time": 6.0}, 0.7),
    ]
    vid_cites = rag_service.extract_citations(vid_chunks, "video")
    assert [(c["start_time"], c["end_time"]) for c in vid_cites] == [(2.0, 6.0), (10.0, 15.0)]


def test_rag_chat_history_empty_context_streaming_and_summary():
    db_session.init_db()
    db = db_session.get_session_factory()()
    embedder = HashEmbedder()

    try:
        # Document with NO vectors -> empty context fallback
        empty_doc = Document(
            id=uuid.uuid4(),
            filename="empty.pdf",
            stored_filename="empty.pdf",
            file_type="pdf",
            mime_type="application/pdf",
            file_size=10,
            status="ready",
            extracted_text="",
        )
        db.add(empty_doc)
        db.commit()

        _, msg_empty = rag_service.answer_question(db, empty_doc, "What is inside?", llm=FakeLLM(), embedder=embedder)
        assert msg_empty.content == rag_service.NO_CONTEXT_ANSWER
        assert msg_empty.citations == []

        stream_empty = list(rag_service.stream_question(db, empty_doc, "Empty stream?", llm=FakeLLM(), embedder=embedder))
        assert stream_empty[0].startswith("event: token")
        assert stream_empty[1].startswith("event: done")

        # Video document with indexed chunks
        vid_doc = Document(
            id=uuid.uuid4(),
            filename="talk.mp4",
            stored_filename="talk.mp4",
            file_type="video",
            mime_type="video/mp4",
            file_size=500,
            status="ready",
            extracted_text="First section about FastAPI. " * 20,
        )
        db.add(vid_doc)
        db.commit()

        vid_chunks = vector_service.chunk_transcript_segments(
            str(vid_doc.id),
            "video",
            [TranscriptSegmentData(0, 5.0, 11.0, "FastAPI provides fast async routes.")],
        )
        vector_service.index_document_chunks(vid_chunks, embedder=embedder)

        llm = FakeLLM(answer="FastAPI supports async routes.")
        _, first_reply = rag_service.answer_question(db, vid_doc, "What does FastAPI do?", llm=llm, embedder=embedder)
        assert first_reply.content == "FastAPI supports async routes."
        assert first_reply.citations[0]["start_time"] == 5.0

        # Second turn includes prior conversation history in prompt messages
        rag_service.answer_question(db, vid_doc, "Tell me more.", llm=llm, embedder=embedder)
        assert len(llm.calls[-1]) >= 4  # system + prior user + prior assistant + current human

        # Streaming with malformed delta chunks ignored cleanly
        malformed_ok_llm = FakeLLM(
            stream_chunks=[
                SimpleNamespace(content=None),
                SimpleNamespace(content=["bad"]),
                SimpleNamespace(content="Streamed "),
                SimpleNamespace(content="reply."),
            ]
        )
        events = list(rag_service.stream_question(db, vid_doc, "Stream?", llm=malformed_ok_llm, embedder=embedder))
        done_payload = json.loads(events[-1].split("data: ", 1)[1])
        assert done_payload["answer"] == "Streamed reply."
        assert done_payload["citations"][0]["start_time"] == 5.0

        # Invoke-only fallback LLM
        class InvokeOnlyLLM:
            def invoke(self, messages):
                return SimpleNamespace(content="Fallback stream answer")

        fallback_events = list(rag_service.stream_question(db, vid_doc, "Fallback?", llm=InvokeOnlyLLM(), embedder=embedder))
        assert "Fallback stream answer" in fallback_events[-1]

        # Malformed empty stream & provider error do NOT persist broken turns
        before_count = db.query(ChatMessage).filter(ChatMessage.document_id == vid_doc.id).count()
        err_events = list(
            rag_service.stream_question(
                db,
                vid_doc,
                "Broken?",
                llm=FakeLLM(stream_chunks=[SimpleNamespace(content=None)]),
                embedder=embedder,
            )
        )
        assert err_events[-1].startswith("event: error")

        provider_err_events = list(
            rag_service.stream_question(
                db,
                vid_doc,
                "Fail?",
                llm=FakeLLM(raise_on_stream=TimeoutError("Groq timeout")),
                embedder=embedder,
            )
        )
        assert "network or timeout error" in provider_err_events[-1]
        assert db.query(ChatMessage).filter(ChatMessage.document_id == vid_doc.id).count() == before_count

        # Disconnect aborts cleanly without persisting
        disc_events = list(
            rag_service.stream_question(
                db,
                vid_doc,
                "Disconnect?",
                llm=FakeLLM(answer="one two"),
                embedder=embedder,
                is_disconnected=lambda: True,
            )
        )
        assert disc_events == []
        assert db.query(ChatMessage).filter(ChatMessage.document_id == vid_doc.id).count() == before_count

        # Summarization: single pass, cached, refresh, and long map-reduce
        with pytest.raises(ValueError, match="no extracted text"):
            rag_service.generate_summary(db, empty_doc, llm=FakeLLM())

        sum_llm = FakeLLM(answer="Concise summary.")
        s1 = rag_service.generate_summary(db, vid_doc, llm=sum_llm)
        assert s1.content == "Concise summary."
        assert len(sum_llm.calls) == 1

        # Cached hit does not call LLM again
        s2 = rag_service.generate_summary(db, vid_doc, refresh=False, llm=sum_llm)
        assert s2.id == s1.id
        assert len(sum_llm.calls) == 1

        # Refresh regenerates
        sum_llm.answer = "Refreshed summary."
        s3 = rag_service.generate_summary(db, vid_doc, refresh=True, llm=sum_llm)
        assert s3.content == "Refreshed summary."
        assert len(sum_llm.calls) == 2

        # Long document triggers map-reduce (2 sections + 1 reduce = 3 calls)
        long_doc = Document(
            id=uuid.uuid4(),
            filename="long.pdf",
            stored_filename="long.pdf",
            file_type="pdf",
            mime_type="application/pdf",
            file_size=10000,
            status="ready",
            extracted_text=("Long detailed paragraph about distributed systems. " * 220),
        )
        db.add(long_doc)
        db.commit()

        mr_llm = FakeLLM(answer="Synthesized summary.")
        s_long = rag_service.generate_summary(db, long_doc, llm=mr_llm)
        assert s_long.content == "Synthesized summary."
        assert len(mr_llm.calls) >= 3
    finally:
        db.close()
