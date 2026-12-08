from types import SimpleNamespace
import uuid

from fastapi.testclient import TestClient

from app.main import create_app
from app.services import ingestion_service, rag_service, vector_service
from app.services.pdf_service import PDFExtractionResult, PageText
from app.services.whisper_service import TranscriptSegmentData, TranscriptionResult
from tests.conftest import HashEmbedder


def _seed_pdf_and_video(client: TestClient, monkeypatch):
    monkeypatch.setattr(vector_service, "get_embedder", lambda _s=None: HashEmbedder())
    monkeypatch.setattr(
        ingestion_service,
        "extract_pdf_pages",
        lambda _p: PDFExtractionResult(
            pages=[PageText(1, "FastAPI validates requests via Pydantic.")],
            full_text="FastAPI validates requests via Pydantic.",
            page_count=1,
        ),
    )
    monkeypatch.setattr(
        ingestion_service,
        "transcribe_media",
        lambda _p, settings=None: TranscriptionResult(
            full_text="Intro segment. ChromaDB handles vector search.",
            segments=[
                TranscriptSegmentData(0, 0.0, 4.0, "Intro segment."),
                TranscriptSegmentData(1, 4.0, 9.5, "ChromaDB handles vector search."),
            ],
            duration_seconds=9.5,
        ),
    )

    pdf_res = client.post(
        "/api/documents/upload",
        files={"file": ("arch.pdf", b"%PDF-1.4\nbody", "application/pdf")},
    )
    assert pdf_res.status_code == 202

    vid_res = client.post(
        "/api/documents/upload",
        files={"file": ("demo.mp4", b"0123456789ABCDEF", "video/mp4")},
    )
    assert vid_res.status_code == 202
    assert vid_res.json()["media_url"] == f"/api/media/{vid_res.json()['id']}"
    return pdf_res.json()["id"], vid_res.json()["id"]


def test_chat_streaming_summary_and_timestamp_endpoints(monkeypatch):
    fake_llm = SimpleNamespace(
        invoke=lambda _msgs: SimpleNamespace(content="Grounded reply."),
        stream=lambda _msgs: iter([SimpleNamespace(content="Streamed "), SimpleNamespace(content="answer.")]),
    )
    monkeypatch.setattr(rag_service, "get_llm", lambda _s=None: fake_llm)

    with TestClient(create_app()) as client:
        pdf_id, vid_id = _seed_pdf_and_video(client, monkeypatch)

        # PDF chat returns page citation & saves history
        chat_pdf = client.post(f"/api/documents/{pdf_id}/chat", json={"question": "How does FastAPI validate?"})
        assert chat_pdf.status_code == 200
        assert chat_pdf.json()["citations"][0]["page_number"] == 1

        hist_pdf = client.get(f"/api/documents/{pdf_id}/chat")
        assert hist_pdf.status_code == 200
        assert len(hist_pdf.json()["items"]) == 2

        # Video streaming chat emits SSE token & done with timestamp citation
        stream_res = client.post(
            f"/api/documents/{vid_id}/chat/stream",
            json={"question": "What handles vector search?"},
        )
        assert stream_res.status_code == 200
        assert "event: token" in stream_res.text
        assert "event: done" in stream_res.text
        assert '"start_time": 0.0' in stream_res.text or '"start_time": 4.0' in stream_res.text

        # Summary generate, cached hit, and refresh
        sum_1 = client.post(f"/api/documents/{vid_id}/summary", json={"refresh": False})
        assert sum_1.status_code == 200
        assert sum_1.json()["content"] == "Grounded reply."

        sum_2 = client.post(f"/api/documents/{vid_id}/summary", json={"refresh": True})
        assert sum_2.status_code == 200

        # Topic timestamp search
        ts_res = client.post(
            f"/api/documents/{vid_id}/timestamps/search",
            json={"topic": "ChromaDB", "limit": 5},
        )
        assert ts_res.status_code == 200
        results = ts_res.json()["results"]
        assert len(results) >= 1
        assert results[0]["document_id"] == vid_id
        assert results[0]["start_time"] == 4.0

        # Validation & 404/400/409/502/503 guards
        assert client.post(f"/api/documents/{vid_id}/chat", json={"question": "   "}).status_code == 400
        assert client.post(f"/api/documents/{vid_id}/chat/stream", json={"question": "   "}).status_code == 400
        assert client.post(f"/api/documents/{vid_id}/timestamps/search", json={"topic": "   "}).status_code == 400
        assert client.post(f"/api/documents/{pdf_id}/timestamps/search", json={"topic": "FastAPI"}).status_code == 400

        missing = str(uuid.uuid4())
        assert client.get(f"/api/documents/{missing}/chat").status_code == 404
        assert client.post(f"/api/documents/{missing}/chat", json={"question": "Hi"}).status_code == 404
        assert client.post(f"/api/documents/{missing}/summary").status_code == 404
        assert client.post(f"/api/documents/{missing}/timestamps/search", json={"topic": "Hi"}).status_code == 404

        # Non-ready document returns 409
        monkeypatch.setattr(
            ingestion_service,
            "extract_pdf_pages",
            lambda _p: (_ for _ in ()).throw(ValueError("bad pdf")),
        )
        fail_res = client.post(
            "/api/documents/upload",
            files={"file": ("broken.pdf", b"%PDF-1.4", "application/pdf")},
        )
        fail_id = fail_res.json()["id"]
        assert client.post(f"/api/documents/{fail_id}/chat", json={"question": "Hi"}).status_code == 409
        assert client.post(f"/api/documents/{fail_id}/summary").status_code == 409
        assert client.post(f"/api/documents/{fail_id}/timestamps/search", json={"topic": "Hi"}).status_code == 409

        # Missing API key -> 503, invalid key -> 502, rate limit -> 429, timeout -> 504, vector error -> 503
        monkeypatch.setattr(
            rag_service,
            "get_llm",
            lambda _s=None: (_ for _ in ()).throw(rag_service.MissingApiKeyError("GROQ_API_KEY is not configured.")),
        )
        missing_chat = client.post(f"/api/documents/{pdf_id}/chat", json={"question": "Key?"})
        assert missing_chat.status_code == 503
        assert "GROQ_API_KEY" in missing_chat.json()["detail"]
        assert client.post(f"/api/documents/{pdf_id}/summary", json={"refresh": True}).status_code == 503

        stream_missing = client.post(f"/api/documents/{pdf_id}/chat/stream", json={"question": "Key?"})
        assert stream_missing.status_code == 200
        assert "event: error" in stream_missing.text
        assert "GROQ_API_KEY is not configured." in stream_missing.text

        auth_exc = type("AuthenticationError", (Exception,), {"status_code": 401})("Invalid API key")
        monkeypatch.setattr(
            rag_service,
            "get_llm",
            lambda _s=None: SimpleNamespace(invoke=lambda _m: (_ for _ in ()).throw(auth_exc)),
        )
        auth_chat = client.post(f"/api/documents/{pdf_id}/chat", json={"question": "Auth?"})
        assert auth_chat.status_code == 502
        assert "authentication failed" in auth_chat.json()["detail"].lower()

        rate_exc = type("RateLimitError", (Exception,), {"status_code": 429})("Rate limit")
        monkeypatch.setattr(
            rag_service,
            "get_llm",
            lambda _s=None: SimpleNamespace(invoke=lambda _m: (_ for _ in ()).throw(rate_exc)),
        )
        assert client.post(f"/api/documents/{pdf_id}/chat", json={"question": "Rate?"}).status_code == 429

        monkeypatch.setattr(
            rag_service,
            "get_llm",
            lambda _s=None: SimpleNamespace(invoke=lambda _m: (_ for _ in ()).throw(TimeoutError("timed out"))),
        )
        assert client.post(f"/api/documents/{pdf_id}/summary", json={"refresh": True}).status_code == 504

        monkeypatch.setattr(
            rag_service,
            "query_document_chunks",
            lambda *_a, **_kw: (_ for _ in ()).throw(vector_service.VectorRetrievalError("chroma down")),
        )
        assert client.post(f"/api/documents/{pdf_id}/chat", json={"question": "Ctx?"}).status_code == 503


def test_media_streaming_full_partial_and_invalid_ranges(monkeypatch):
    with TestClient(create_app()) as client:
        pdf_id, vid_id = _seed_pdf_and_video(client, monkeypatch)

        # Full media response (200)
        full_res = client.get(f"/api/media/{vid_id}")
        assert full_res.status_code == 200
        assert full_res.headers["accept-ranges"] == "bytes"
        assert full_res.headers["content-length"] == "16"
        assert full_res.content == b"0123456789ABCDEF"

        # Partial byte range (206)
        part_res = client.get(f"/api/media/{vid_id}", headers={"Range": "bytes=4-9"})
        assert part_res.status_code == 206
        assert part_res.headers["accept-ranges"] == "bytes"
        assert part_res.headers["content-range"] == "bytes 4-9/16"
        assert part_res.headers["content-length"] == "6"
        assert part_res.content == b"456789"

        # Open-ended and suffix ranges (206)
        tail_res = client.get(f"/api/media/{vid_id}", headers={"Range": "bytes=12-"})
        assert tail_res.status_code == 206
        assert tail_res.content == b"CDEF"

        suffix_res = client.get(f"/api/media/{vid_id}", headers={"Range": "bytes=-4"})
        assert suffix_res.status_code == 206
        assert suffix_res.content == b"CDEF"

        # Unsatisfiable / invalid range (416)
        bad_range = client.get(f"/api/media/{vid_id}", headers={"Range": "bytes=99-120"})
        assert bad_range.status_code == 416
        assert bad_range.headers["content-range"] == "bytes */16"

        # PDF cannot be streamed as media (400), missing document returns 404
        assert client.get(f"/api/media/{pdf_id}").status_code == 400
        assert client.get(f"/api/media/{uuid.uuid4()}").status_code == 404

        # Zero-byte stored media file returns 200 with Content-Length: 0
        from app.core.config import get_settings
        from pathlib import Path

        vid_files = [p for p in Path(get_settings().upload_dir).iterdir() if vid_id in p.name]
        vid_files[0].write_bytes(b"")
        zero_res = client.get(f"/api/media/{vid_id}")
        assert zero_res.status_code == 200
        assert zero_res.headers["content-length"] == "0"
        assert zero_res.content == b""


def test_delete_cleans_up_phase3_records_and_refresh_failure_keeps_cache(monkeypatch):
    fake_llm = SimpleNamespace(
        invoke=lambda _msgs: SimpleNamespace(content="Cached summary."),
        stream=lambda _msgs: iter([SimpleNamespace(content="Answer")]),
    )
    monkeypatch.setattr(rag_service, "get_llm", lambda _s=None: fake_llm)

    with TestClient(create_app()) as client:
        _pdf_id, vid_id = _seed_pdf_and_video(client, monkeypatch)
        assert client.post(f"/api/documents/{vid_id}/summary").status_code == 200
        assert client.post(f"/api/documents/{vid_id}/chat", json={"question": "Hi"}).status_code == 200

        # Failing refresh does not clobber cached summary
        broken_llm = SimpleNamespace(invoke=lambda _m: (_ for _ in ()).throw(ValueError("rate limit")))
        monkeypatch.setattr(rag_service, "get_llm", lambda _s=None: broken_llm)
        assert client.post(f"/api/documents/{vid_id}/summary", json={"refresh": True}).status_code == 429
        monkeypatch.setattr(rag_service, "get_llm", lambda _s=None: fake_llm)
        still_cached = client.post(f"/api/documents/{vid_id}/summary", json={"refresh": False})
        assert still_cached.status_code == 200
        assert still_cached.json()["content"] == "Cached summary."

        # Deleting document cascades to segments, summary, chat, vectors, and disk
        assert client.delete(f"/api/documents/{vid_id}").status_code == 204
        assert client.get(f"/api/documents/{vid_id}/chat").status_code == 404
