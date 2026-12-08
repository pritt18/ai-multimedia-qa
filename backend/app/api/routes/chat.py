from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.logging import get_logger
from app.db.models import ChatMessage, Document
from app.db.session import get_db
from app.schemas.chat import (
    ChatHistoryResponse,
    ChatMessageResponse,
    ChatRequest,
    ChatResponse,
)
from app.services.rag_service import answer_question, stream_question

logger = get_logger(__name__)
router = APIRouter(prefix="/documents", tags=["chat"])


def _get_ready_document(db: Session, document_id: UUID) -> Document:
    doc = db.query(Document).filter(Document.id == document_id).first()
    if doc is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Document not found.",
        )
    if doc.status != "ready":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Document is not ready for chat (current status: {doc.status}).",
        )
    return doc


@router.get("/{document_id}/chat", response_model=ChatHistoryResponse)
def get_chat_history(document_id: UUID, db: Session = Depends(get_db)) -> ChatHistoryResponse:
    doc = db.query(Document).filter(Document.id == document_id).first()
    if doc is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Document not found.",
        )

    messages = (
        db.query(ChatMessage)
        .filter(ChatMessage.document_id == document_id)
        .order_by(ChatMessage.created_at.asc())
        .all()
    )
    return ChatHistoryResponse(
        items=[ChatMessageResponse.model_validate(msg) for msg in messages]
    )


@router.post("/{document_id}/chat", response_model=ChatResponse)
def chat_with_document(
    document_id: UUID,
    payload: ChatRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ChatResponse:
    question = payload.question.strip()
    if not question:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Question cannot be empty.",
        )

    doc = _get_ready_document(db, document_id)
    try:
        _, assistant_msg = answer_question(db, doc, question, settings=settings)
    except RuntimeError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc
    except Exception as exc:
        logger.exception("Chat response generation failed for document %s: %s", document_id, exc)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="AI provider failed to generate response.",
        ) from exc

    msg_response = ChatMessageResponse.model_validate(assistant_msg)
    return ChatResponse(message=msg_response, citations=msg_response.citations)


@router.post("/{document_id}/chat/stream")
async def stream_chat_with_document(
    document_id: UUID,
    payload: ChatRequest,
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> StreamingResponse:
    question = payload.question.strip()
    if not question:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Question cannot be empty.",
        )

    doc = _get_ready_document(db, document_id)
    gen = stream_question(db, doc, question, settings=settings)

    async def event_generator():
        try:
            for chunk in gen:
                if await request.is_disconnected():
                    break
                yield chunk
        finally:
            gen.close()

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )
