from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Response, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.db.models import Document
from app.db.session import get_db
from app.services.storage_service import (
    get_stored_media_path,
    iter_file_range,
    parse_range_header,
)

router = APIRouter(prefix="/media", tags=["media"])


@router.get("/{document_id}")
def stream_media(
    document_id: UUID,
    range_header: str | None = Header(default=None, alias="Range"),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Response:
    doc = db.query(Document).filter(Document.id == document_id).first()
    if doc is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Document not found.",
        )
    if doc.file_type not in {"audio", "video"}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Media streaming is only supported for audio and video files.",
        )

    media_path = get_stored_media_path(doc.stored_filename, settings)
    file_size = media_path.stat().st_size

    if range_header is None:
        if file_size == 0:
            return Response(
                content=b"",
                status_code=status.HTTP_200_OK,
                media_type=doc.mime_type,
                headers={"Accept-Ranges": "bytes", "Content-Length": "0"},
            )
        return StreamingResponse(
            iter_file_range(media_path, 0, file_size - 1),
            status_code=status.HTTP_200_OK,
            media_type=doc.mime_type,
            headers={
                "Accept-Ranges": "bytes",
                "Content-Length": str(file_size),
            },
        )

    start, end = parse_range_header(range_header, file_size)
    content_length = end - start + 1
    return StreamingResponse(
        iter_file_range(media_path, start, end),
        status_code=status.HTTP_206_PARTIAL_CONTENT,
        media_type=doc.mime_type,
        headers={
            "Accept-Ranges": "bytes",
            "Content-Range": f"bytes {start}-{end}/{file_size}",
            "Content-Length": str(content_length),
        },
    )
