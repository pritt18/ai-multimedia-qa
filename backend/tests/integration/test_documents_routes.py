from pathlib import Path
import uuid

from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.main import create_app
from app.services import chroma_client, ingestion_service, vector_service
from app.services.pdf_service import PDFExtractionResult, PageText
from app.services.whisper_service import TranscriptSegmentData, TranscriptionResult
from tests.conftest import HashEmbedder


def test_upload_list_detail_status_and_delete_pdf_and_video(monkeypatch):
    monkeypatch.setattr(vector_service, "get_embedder", lambda _s=None: HashEmbedder())
    monkeypatch.setattr(
        ingestion_service,
        "extract_pdf_pages",
        lambda _p: PDFExtractionResult(
            pages=[PageText(1, "Architecture overview on page 1.")],
            full_text="Architecture overview on page 1.",
            page_count=1,
        ),
    )
    monkeypatch.setattr(
        ingestion_service,
        "transcribe_media",
        lambda _p, settings=None: TranscriptionResult(
            full_text="Welcome to the demo. Vector search runs on ChromaDB.",
            segments=[
                TranscriptSegmentData(0, 0.0, 3.0, "Welcome to the demo."),
                TranscriptSegmentData(1, 3.0, 7.0, "Vector search runs on ChromaDB."),
            ],
            duration_seconds=7.0,
        ),
    )

    with TestClient(create_app()) as client:
        # PDF upload
        pdf_res = client.post(
            "/api/documents/upload",
            files={"file": ("../../guide (v1).pdf", b"%PDF-1.4 sample", "application/pdf")},
        )
        assert pdf_res.status_code == 202
        pdf_data = pdf_res.json()
        pdf_id = pdf_data["id"]
        assert pdf_data["filename"] == "guide__v1_.pdf"

        # Video upload
        vid_res = client.post(
            "/api/documents/upload",
            files={"file": ("demo.mp4", b"fake-mp4-content", "video/mp4")},
        )
        assert vid_res.status_code == 202
        vid_id = vid_res.json()["id"]

        # List endpoint
        list_res = client.get("/api/documents")
        assert list_res.status_code == 200
        items = list_res.json()["items"]
        assert len(items) == 2
        assert all(item["status"] == "ready" for item in items)

        # Detail & status endpoints
        detail_res = client.get(f"/api/documents/{vid_id}")
        assert detail_res.status_code == 200
        detail = detail_res.json()
        assert detail["segment_count"] == 2
        assert len(detail["segments"]) == 2
        assert detail["segments"][1]["start_time"] == 3.0

        status_res = client.get(f"/api/documents/{pdf_id}/status")
        assert status_res.status_code == 200
        assert status_res.json()["status"] == "ready"

        # ChromaDB vectors exist
        assert chroma_client.get_knowledge_collection().count() >= 2

        # Delete video and verify cleanup of DB, ChromaDB, and file on disk
        del_res = client.delete(f"/api/documents/{vid_id}")
        assert del_res.status_code == 204
        assert client.get(f"/api/documents/{vid_id}").status_code == 404
        assert chroma_client.get_knowledge_collection().get(where={"document_id": vid_id})["ids"] == []
        remaining_files = list(Path(get_settings().upload_dir).iterdir())
        assert len(remaining_files) == 1
        assert pdf_id in remaining_files[0].name


def test_upload_validation_errors_ingestion_failure_and_404s(monkeypatch):
    monkeypatch.setattr(vector_service, "get_embedder", lambda _s=None: HashEmbedder())

    with TestClient(create_app()) as client:
        # Unsupported extension & MIME mismatch & empty & malformed PDF
        assert (
            client.post(
                "/api/documents/upload",
                files={"file": ("notes.txt", b"hello", "text/plain")},
            ).status_code
            == 400
        )
        assert (
            client.post(
                "/api/documents/upload",
                files={"file": ("notes.pdf", b"%PDF-1.4", "text/plain")},
            ).status_code
            == 400
        )
        assert (
            client.post(
                "/api/documents/upload",
                files={"file": ("empty.mp3", b"", "audio/mpeg")},
            ).status_code
            == 400
        )
        assert (
            client.post(
                "/api/documents/upload",
                files={"file": ("bad.pdf", b"not-a-pdf", "application/pdf")},
            ).status_code
            == 400
        )

        # Unexpected provider error marks status as failed without leaking internal details
        monkeypatch.setattr(
            ingestion_service,
            "transcribe_media",
            lambda _p, settings=None: (_ for _ in ()).throw(RuntimeError("internal secret key / path")),
        )
        fail_res = client.post(
            "/api/documents/upload",
            files={"file": ("broken.mp3", b"ID3data", "audio/mpeg")},
        )
        assert fail_res.status_code == 202
        fail_id = fail_res.json()["id"]

        status_res = client.get(f"/api/documents/{fail_id}/status")
        assert status_res.status_code == 200
        assert status_res.json()["status"] == "failed"
        assert status_res.json()["error_message"] == "File processing failed. Please retry or check server logs."
        assert "internal secret" not in status_res.json()["error_message"]

        # 404s on unknown UUID
        missing = str(uuid.uuid4())
        assert client.get(f"/api/documents/{missing}").status_code == 404
        assert client.get(f"/api/documents/{missing}/status").status_code == 404
        assert client.delete(f"/api/documents/{missing}").status_code == 404
