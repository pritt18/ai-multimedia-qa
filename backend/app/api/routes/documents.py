from uuid import UUID

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    HTTPException,
    Response,
    UploadFile,
    status,
)
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.db.models import Document, TranscriptSegment
from app.db.session import get_db, get_session_factory
from app.schemas.document import (
    DocumentDetailResponse,
    DocumentListResponse,
    DocumentResponse,
    DocumentStatusResponse,
    TranscriptSegmentResponse,
)
from app.services.ingestion_service import process_document
from app.services.storage_service import delete_stored_file, save_upload_file
from app.services.vector_service import delete_document_vectors

router = APIRouter(prefix="/documents", tags=["documents"])


def _media_url_for(doc: Document) -> str | None:
    if doc.file_type in {"audio", "video"}:
        return f"/api/media/{doc.id}"
    return None


def _to_document_response(doc: Document, segment_count: int = 0) -> DocumentResponse:
    return DocumentResponse(
        id=doc.id,
        filename=doc.filename,
        file_type=doc.file_type,
        mime_type=doc.mime_type,
        file_size=doc.file_size,
        status=doc.status,
        error_message=doc.error_message,
        page_count=doc.page_count,
        duration_seconds=doc.duration_seconds,
        segment_count=segment_count,
        media_url=_media_url_for(doc),
        created_at=doc.created_at,
        updated_at=doc.updated_at,
    )


@router.post(
    "/upload",
    response_model=DocumentResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def upload_document(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> DocumentResponse:
    stored = await save_upload_file(file, settings)

    doc = Document(
        id=stored.document_id,
        filename=stored.original_filename,
        stored_filename=stored.stored_filename,
        file_type=stored.file_type,
        mime_type=stored.mime_type,
        file_size=stored.file_size,
        status="pending",
    )
    try:
        db.add(doc)
        db.commit()
        db.refresh(doc)
    except Exception:
        db.rollback()
        delete_stored_file(stored.stored_filename, settings)
        raise

    background_tasks.add_task(
        process_document,
        doc.id,
        get_session_factory(),
        settings,
    )

    return _to_document_response(doc, segment_count=0)


@router.get("", response_model=DocumentListResponse)
def list_documents(db: Session = Depends(get_db)) -> DocumentListResponse:
    counts = dict(
        db.query(TranscriptSegment.document_id, func.count(TranscriptSegment.id))
        .group_by(TranscriptSegment.document_id)
        .all()
    )
    docs = db.query(Document).order_by(Document.created_at.desc()).all()
    items = [_to_document_response(doc, segment_count=counts.get(doc.id, 0)) for doc in docs]
    return DocumentListResponse(items=items)


@router.get("/{document_id}", response_model=DocumentDetailResponse)
def get_document(document_id: UUID, db: Session = Depends(get_db)) -> DocumentDetailResponse:
    doc = db.query(Document).filter(Document.id == document_id).first()
    if doc is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Document not found.",
        )

    segments = [TranscriptSegmentResponse.model_validate(seg) for seg in doc.segments]
    return DocumentDetailResponse(
        id=doc.id,
        filename=doc.filename,
        file_type=doc.file_type,
        mime_type=doc.mime_type,
        file_size=doc.file_size,
        status=doc.status,
        error_message=doc.error_message,
        page_count=doc.page_count,
        duration_seconds=doc.duration_seconds,
        segment_count=len(segments),
        media_url=_media_url_for(doc),
        created_at=doc.created_at,
        updated_at=doc.updated_at,
        extracted_text=doc.extracted_text,
        segments=segments,
    )


@router.get("/{document_id}/status", response_model=DocumentStatusResponse)
def get_document_status(
    document_id: UUID, db: Session = Depends(get_db)
) -> DocumentStatusResponse:
    doc = db.query(Document).filter(Document.id == document_id).first()
    if doc is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Document not found.",
        )
    return DocumentStatusResponse.model_validate(doc)


@router.delete("/{document_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_document(
    document_id: UUID,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Response:
    doc = db.query(Document).filter(Document.id == document_id).first()
    if doc is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Document not found.",
        )

    stored_filename = doc.stored_filename
    db.delete(doc)
    db.commit()
    delete_document_vectors(str(document_id))
    delete_stored_file(stored_filename, settings)

    return Response(status_code=status.HTTP_204_NO_CONTENT)
