from collections.abc import Iterator
import json
import threading
from typing import Any, Optional, Protocol
import uuid

from langchain_core.messages import AIMessage, BaseMessage, HumanMessage, SystemMessage
from langchain_text_splitters import RecursiveCharacterTextSplitter
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.logging import get_logger
from app.db.models import ChatMessage, Document, Summary
from app.services.vector_service import (
    Embedder,
    RetrievedChunk,
    VectorRetrievalError,
    query_document_chunks,
)

logger = get_logger(__name__)

NO_CONTEXT_ANSWER = (
    "I could not find relevant information in this document to answer your question."
)

MAX_HISTORY_MESSAGES = 6
SINGLE_PASS_CHAR_LIMIT = 8000
MAP_CHUNK_SIZE = 6000


class LLMClient(Protocol):
    def invoke(self, messages: list[BaseMessage]) -> Any: ...
    def stream(self, messages: list[BaseMessage]) -> Iterator[Any]: ...


class MissingApiKeyError(RuntimeError):
    """Raised when the configured LLM API key is missing."""


def classify_llm_error(exc: Exception) -> tuple[int, str]:
    if isinstance(exc, MissingApiKeyError):
        return 503, "GROQ_API_KEY is not configured."

    if isinstance(exc, VectorRetrievalError):
        return 503, "Unable to retrieve document context from the vector store."

    status_code = getattr(exc, "status_code", None)
    exc_name = type(exc).__name__
    msg_lower = str(exc).lower()

    if (
        status_code in {401, 403}
        or "AuthenticationError" in exc_name
        or "PermissionDeniedError" in exc_name
        or "invalid api key" in msg_lower
        or "invalid_api_key" in msg_lower
        or "unauthorized" in msg_lower
    ):
        return 502, "Groq API authentication failed. Please verify GROQ_API_KEY."

    if (
        status_code == 429
        or "RateLimitError" in exc_name
        or "rate limit" in msg_lower
        or "rate_limit" in msg_lower
    ):
        return 429, "Groq API rate limit reached. Please wait a moment and try again."

    if (
        status_code == 404
        or "NotFoundError" in exc_name
        or (
            "model" in msg_lower
            and (
                "not found" in msg_lower
                or "does not exist" in msg_lower
                or "decommissioned" in msg_lower
            )
        )
    ):
        return 502, "Configured Groq model is unavailable. Please check GROQ_MODEL."

    if (
        isinstance(exc, (TimeoutError, ConnectionError))
        or "Timeout" in exc_name
        or "ConnectError" in exc_name
        or "APIConnectionError" in exc_name
        or "APITimeoutError" in exc_name
        or "timed out" in msg_lower
        or "connection error" in msg_lower
    ):
        return 504, "Unable to reach the Groq API due to a network or timeout error."

    if isinstance(exc, ValueError):
        if "no extracted text" in msg_lower:
            return 400, "Document has no extracted text to summarize."
        return 502, "AI provider returned an empty or malformed response."

    return 502, "AI provider could not complete the request. Please try again."


_llm_lock = threading.Lock()
_llm_instance: Optional[LLMClient] = None
_llm_key: Optional[tuple[str, str]] = None


def get_llm(settings: Optional[Settings] = None) -> LLMClient:
    global _llm_instance, _llm_key
    cfg = settings or get_settings()
    if not cfg.groq_api_key.strip():
        raise MissingApiKeyError("GROQ_API_KEY is not configured.")

    key = (cfg.groq_api_key, cfg.groq_model)
    if _llm_instance is None or _llm_key != key:
        with _llm_lock:
            if _llm_instance is None or _llm_key != key:
                from langchain_groq import ChatGroq

                _llm_instance = ChatGroq(
                    api_key=cfg.groq_api_key,
                    model=cfg.groq_model,
                )
                _llm_key = key
    return _llm_instance


def reset_llm() -> None:
    global _llm_instance, _llm_key
    _llm_instance = None
    _llm_key = None


def _format_clock(seconds: float) -> str:
    total = max(0, int(seconds))
    mins, secs = divmod(total, 60)
    return f"{mins:02d}:{secs:02d}"


def extract_citations(chunks: list[RetrievedChunk], file_type: str) -> list[dict[str, Any]]:
    citations: list[dict[str, Any]] = []
    if file_type == "pdf":
        seen_pages: set[int] = set()
        for chunk in chunks:
            page = chunk.metadata.get("page_number")
            if page is None:
                continue
            page_num = int(page)
            if page_num in seen_pages:
                continue
            seen_pages.add(page_num)
            citations.append(
                {
                    "start_time": None,
                    "end_time": None,
                    "page_number": page_num,
                    "snippet": chunk.text[:180],
                }
            )
        return citations

    seen_spans: set[tuple[float, float]] = set()
    for chunk in chunks:
        if "start_time" not in chunk.metadata or "end_time" not in chunk.metadata:
            continue
        start = float(chunk.metadata["start_time"])
        end = float(chunk.metadata["end_time"])
        span = (start, end)
        if span in seen_spans:
            continue
        seen_spans.add(span)
        citations.append(
            {
                "start_time": start,
                "end_time": end,
                "page_number": None,
                "snippet": chunk.text[:180],
            }
        )
    citations.sort(key=lambda item: item["start_time"] if item["start_time"] is not None else 0.0)
    return citations


def _format_context(chunks: list[RetrievedChunk], file_type: str) -> str:
    formatted: list[str] = []
    for chunk in chunks:
        meta = chunk.metadata
        if file_type == "pdf" and "page_number" in meta:
            formatted.append(f"[Page {meta['page_number']}] {chunk.text}")
        elif "start_time" in meta and "end_time" in meta:
            label = f"[{_format_clock(float(meta['start_time']))} - {_format_clock(float(meta['end_time']))}]"
            formatted.append(f"{label} {chunk.text}")
        else:
            formatted.append(chunk.text)
    return "\n\n".join(formatted)


def get_recent_history(db: Session, document_id: uuid.UUID, limit: int = MAX_HISTORY_MESSAGES) -> list[ChatMessage]:
    rows = (
        db.query(ChatMessage)
        .filter(ChatMessage.document_id == document_id)
        .order_by(ChatMessage.created_at.desc())
        .limit(limit)
        .all()
    )
    return list(reversed(rows))


def _build_chat_messages(
    question: str,
    context: str,
    history: list[ChatMessage],
) -> list[BaseMessage]:
    messages: list[BaseMessage] = [
        SystemMessage(
            content=(
                "You are a precise assistant answering questions strictly from the provided document or transcript context. "
                "If the context does not contain the answer, state clearly that the provided content does not cover it. "
                "Do not invent facts."
            )
        )
    ]

    for msg in history:
        if msg.role == "user":
            messages.append(HumanMessage(content=msg.content))
        else:
            messages.append(AIMessage(content=msg.content))

    messages.append(
        HumanMessage(
            content=f"Context:\n{context}\n\nQuestion:\n{question}"
        )
    )
    return messages


def _extract_delta_text(chunk: Any) -> str:
    if chunk is None:
        return ""
    content = getattr(chunk, "content", None)
    if isinstance(content, str):
        return content
    return ""


def _persist_turn(
    db: Session,
    document_id: uuid.UUID,
    question: str,
    answer: str,
    citations: list[dict[str, Any]],
) -> tuple[ChatMessage, ChatMessage]:
    user_msg = ChatMessage(
        document_id=document_id,
        role="user",
        content=question,
        citations=[],
    )
    assistant_msg = ChatMessage(
        document_id=document_id,
        role="assistant",
        content=answer,
        citations=citations,
    )
    db.add(user_msg)
    db.add(assistant_msg)
    db.commit()
    db.refresh(user_msg)
    db.refresh(assistant_msg)
    return user_msg, assistant_msg


def answer_question(
    db: Session,
    doc: Document,
    question: str,
    llm: Optional[LLMClient] = None,
    embedder: Optional[Embedder] = None,
    settings: Optional[Settings] = None,
) -> tuple[ChatMessage, ChatMessage]:
    cfg = settings or get_settings()
    cleaned_q = question.strip()
    chunks = query_document_chunks(
        str(doc.id),
        cleaned_q,
        k=4,
        embedder=embedder,
        settings=cfg,
    )

    if not chunks:
        return _persist_turn(db, doc.id, cleaned_q, NO_CONTEXT_ANSWER, [])

    citations = extract_citations(chunks, doc.file_type)
    context = _format_context(chunks, doc.file_type)
    history = get_recent_history(db, doc.id)
    messages = _build_chat_messages(cleaned_q, context, history)

    active_llm = llm or get_llm(cfg)
    response = active_llm.invoke(messages)
    answer_text = _extract_delta_text(response).strip() or NO_CONTEXT_ANSWER

    return _persist_turn(db, doc.id, cleaned_q, answer_text, citations)


def format_sse_event(event_name: str, data: dict[str, Any]) -> str:
    return f"event: {event_name}\ndata: {json.dumps(data)}\n\n"


def stream_question(
    db: Session,
    doc: Document,
    question: str,
    llm: Optional[LLMClient] = None,
    embedder: Optional[Embedder] = None,
    settings: Optional[Settings] = None,
    is_disconnected=None,
) -> Iterator[str]:
    cfg = settings or get_settings()
    cleaned_q = question.strip()

    try:
        chunks = query_document_chunks(
            str(doc.id),
            cleaned_q,
            k=4,
            embedder=embedder,
            settings=cfg,
        )

        if not chunks:
            _, assistant_msg = _persist_turn(db, doc.id, cleaned_q, NO_CONTEXT_ANSWER, [])
            yield format_sse_event("token", {"content": NO_CONTEXT_ANSWER})
            yield format_sse_event(
                "done",
                {
                    "message_id": str(assistant_msg.id),
                    "answer": NO_CONTEXT_ANSWER,
                    "citations": [],
                    "created_at": assistant_msg.created_at.isoformat(),
                },
            )
            return

        citations = extract_citations(chunks, doc.file_type)
        context = _format_context(chunks, doc.file_type)
        history = get_recent_history(db, doc.id)
        messages = _build_chat_messages(cleaned_q, context, history)

        active_llm = llm or get_llm(cfg)
        parts: list[str] = []

        if hasattr(active_llm, "stream"):
            for piece in active_llm.stream(messages):
                if is_disconnected is not None and is_disconnected():
                    logger.info("Client disconnected during SSE stream for document %s", doc.id)
                    return
                delta = _extract_delta_text(piece)
                if delta:
                    parts.append(delta)
                    yield format_sse_event("token", {"content": delta})
            full_answer = "".join(parts).strip()
        else:
            resp = active_llm.invoke(messages)
            full_answer = _extract_delta_text(resp).strip()
            if full_answer:
                yield format_sse_event("token", {"content": full_answer})

        if not full_answer:
            raise ValueError("LLM returned an empty or malformed response stream.")

        _, assistant_msg = _persist_turn(db, doc.id, cleaned_q, full_answer, citations)
        yield format_sse_event(
            "done",
            {
                "message_id": str(assistant_msg.id),
                "answer": full_answer,
                "citations": citations,
                "created_at": assistant_msg.created_at.isoformat(),
            },
        )
    except GeneratorExit:
        logger.info("SSE generator closed early for document %s", doc.id)
        db.rollback()
    except Exception as exc:
        logger.exception("Streaming error for document %s: %s", doc.id, exc)
        db.rollback()
        _, safe_detail = classify_llm_error(exc)
        yield format_sse_event("error", {"detail": safe_detail})


def generate_summary(
    db: Session,
    doc: Document,
    refresh: bool = False,
    llm: Optional[LLMClient] = None,
    settings: Optional[Settings] = None,
) -> Summary:
    if doc.summary is not None and not refresh:
        return doc.summary

    full_text = (doc.extracted_text or "").strip()
    if not full_text:
        raise ValueError("Document has no extracted text to summarize.")

    cfg = settings or get_settings()
    active_llm = llm or get_llm(cfg)

    if len(full_text) <= SINGLE_PASS_CHAR_LIMIT:
        prompt_messages: list[BaseMessage] = [
            SystemMessage(content="You produce accurate, structured summaries strictly from the supplied text."),
            HumanMessage(
                content=(
                    "Summarize the following content clearly. Include main topics, key points, and conclusions.\n\n"
                    f"Content:\n{full_text}"
                )
            ),
        ]
        summary_text = _extract_delta_text(active_llm.invoke(prompt_messages)).strip()
    else:
        splitter = RecursiveCharacterTextSplitter(
            chunk_size=MAP_CHUNK_SIZE,
            chunk_overlap=300,
        )
        sections = [part.strip() for part in splitter.split_text(full_text) if part.strip()]
        section_summaries: list[str] = []

        for idx, section in enumerate(sections, start=1):
            map_messages: list[BaseMessage] = [
                SystemMessage(content="Summarize this section accurately, preserving key facts and topics."),
                HumanMessage(content=f"Section {idx} of {len(sections)}:\n{section}"),
            ]
            piece_summary = _extract_delta_text(active_llm.invoke(map_messages)).strip()
            if piece_summary:
                section_summaries.append(f"Section {idx}: {piece_summary}")

        combined = "\n\n".join(section_summaries)
        reduce_messages: list[BaseMessage] = [
            SystemMessage(content="Combine section summaries into one cohesive, well-structured summary."),
            HumanMessage(
                content=(
                    "Synthesize the following section summaries into a unified summary with main topics, "
                    "key takeaways, and conclusions:\n\n"
                    f"{combined}"
                )
            ),
        ]
        summary_text = _extract_delta_text(active_llm.invoke(reduce_messages)).strip()

    if not summary_text:
        raise ValueError("LLM returned an empty summary.")

    if doc.summary is not None:
        doc.summary.content = summary_text
        doc.summary.model_name = cfg.groq_model
        summary_row = doc.summary
    else:
        summary_row = Summary(
            document_id=doc.id,
            content=summary_text,
            model_name=cfg.groq_model,
        )
        db.add(summary_row)

    db.commit()
    db.refresh(summary_row)
    return summary_row
