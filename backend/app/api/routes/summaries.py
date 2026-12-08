from uuid import UUID

from fastapi import APIRouter, Body, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.logging import get_logger
from app.db.models import Document
from app.db.session import get_db
from app.schemas.summary import SummaryRequest, SummaryResponse
from app.services.rag_service import generate_summary

logger = get_logger(__name__)
router = APIRouter(prefix="/documents", tags=["summaries"])


@router.post("/{document_id}/summary", response_model=SummaryResponse)
def summarize_document(
    document_id: UUID,
    payload: SummaryRequest = Body(default_factory=SummaryRequest),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> SummaryResponse:
    doc = db.query(Document).filter(Document.id == document_id).first()
    if doc is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Document not found.",
        )
    if doc.status != "ready":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Document is not ready for summarization (current status: {doc.status}).",
        )
    if not (doc.extracted_text or "").strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Document has no extracted text to summarize.",
        )

    try:
        summary = generate_summary(
            db, doc, refresh=payload.refresh, settings=settings
        )
    except RuntimeError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc
    except Exception as exc:
        logger.exception("Summary generation failed for document %s: %s", document_id, exc)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="AI provider failed to generate summary.",
        ) from exc

    return SummaryResponse.model_validate(summary)
