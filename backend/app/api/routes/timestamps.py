from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.db.models import Document
from app.db.session import get_db
from app.schemas.timestamp import TimestampMatchResponse, TimestampSearchRequest, TimestampSearchResponse
from app.services.vector_service import search_document_timestamps

router = APIRouter(prefix="/documents", tags=["timestamps"])


@router.post("/{document_id}/timestamps/search", response_model=TimestampSearchResponse)
def search_timestamps(
    document_id: UUID,
    payload: TimestampSearchRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> TimestampSearchResponse:
    topic = payload.topic.strip()
    if not topic:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Topic cannot be empty.",
        )

    doc = db.query(Document).filter(Document.id == document_id).first()
    if doc is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Document not found.",
        )
    if doc.status != "ready":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Document is not ready for timestamp search (current status: {doc.status}).",
        )
    if doc.file_type not in {"audio", "video"}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Timestamp search is only available for audio and video files.",
        )

    matches = search_document_timestamps(
        document_id=str(doc.id),
        topic=topic,
        segments=doc.segments,
        limit=payload.limit,
        settings=settings,
    )
    return TimestampSearchResponse(
        results=[
            TimestampMatchResponse(
                document_id=doc.id,
                start_time=m.start_time,
                end_time=m.end_time,
                text=m.text,
                score=m.score,
            )
            for m in matches
        ]
    )
