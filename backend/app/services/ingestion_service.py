from pathlib import Path
from typing import Optional
import uuid

from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings, get_settings
from app.core.logging import get_logger
from app.db.models import Document, TranscriptSegment
from app.db.session import get_session_factory
from app.services.pdf_service import extract_pdf_pages
from app.services.vector_service import (
    chunk_pdf_pages,
    chunk_transcript_segments,
    index_document_chunks,
)
from app.services.whisper_service import transcribe_media

logger = get_logger(__name__)


def process_document(
    document_id: uuid.UUID,
    session_factory: Optional[sessionmaker[Session]] = None,
    settings: Optional[Settings] = None,
) -> None:
    cfg = settings or get_settings()
    factory = session_factory or get_session_factory()
    db = factory()

    try:
        doc = db.query(Document).filter(Document.id == document_id).first()
        if doc is None:
            logger.warning("Ingestion skipped: document %s not found", document_id)
            return

        doc.status = "processing"
        doc.error_message = None
        db.commit()

        file_path = Path(cfg.upload_dir) / doc.stored_filename
        if not file_path.exists():
            raise FileNotFoundError(f"Stored file missing on disk: {doc.stored_filename}")

        if doc.file_type == "pdf":
            pdf_result = extract_pdf_pages(file_path)
            doc.extracted_text = pdf_result.full_text
            doc.page_count = pdf_result.page_count
            chunks = chunk_pdf_pages(str(doc.id), pdf_result.pages)
        else:
            tx_result = transcribe_media(file_path, settings=cfg)
            doc.extracted_text = tx_result.full_text
            doc.duration_seconds = tx_result.duration_seconds

            db.query(TranscriptSegment).filter(
                TranscriptSegment.document_id == doc.id
            ).delete()
            for seg in tx_result.segments:
                db.add(
                    TranscriptSegment(
                        document_id=doc.id,
                        segment_index=seg.segment_index,
                        start_time=seg.start_time,
                        end_time=seg.end_time,
                        text=seg.text,
                    )
                )
            chunks = chunk_transcript_segments(
                str(doc.id), doc.file_type, tx_result.segments
            )

        index_document_chunks(chunks, settings=cfg)
        doc.status = "ready"
        doc.error_message = None
        db.commit()
        logger.info("Document %s processed successfully", doc.id)
    except ValueError as exc:
        logger.warning("Ingestion validation failed for document %s: %s", document_id, exc)
        db.rollback()
        failed_doc = db.query(Document).filter(Document.id == document_id).first()
        if failed_doc is not None:
            failed_doc.status = "failed"
            failed_doc.error_message = str(exc)[:500]
            db.commit()
    except Exception as exc:
        logger.exception("Ingestion failed for document %s: %s", document_id, exc)
        db.rollback()
        failed_doc = db.query(Document).filter(Document.id == document_id).first()
        if failed_doc is not None:
            failed_doc.status = "failed"
            failed_doc.error_message = "File processing failed. Please retry or check server logs."
            db.commit()
    finally:
        db.close()
