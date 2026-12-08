from dataclasses import dataclass
from pathlib import Path
import re
from typing import Literal
import uuid

from fastapi import HTTPException, UploadFile, status

from app.core.config import Settings
from app.core.logging import get_logger

logger = get_logger(__name__)

FileType = Literal["pdf", "audio", "video"]

ALLOWED_EXTENSION_MAP: dict[str, tuple[FileType, set[str]]] = {
    "pdf": ("pdf", {"application/pdf"}),
    "mp3": ("audio", {"audio/mpeg", "audio/mp3"}),
    "wav": ("audio", {"audio/wav", "audio/x-wav", "audio/wave"}),
    "m4a": ("audio", {"audio/mp4", "audio/x-m4a", "audio/m4a", "audio/aac"}),
    "mp4": ("video", {"video/mp4"}),
    "webm": ("video", {"video/webm", "audio/webm"}),
}

CHUNK_READ_SIZE = 1024 * 1024  # 1 MB


@dataclass(frozen=True)
class StoredFile:
    document_id: uuid.UUID
    original_filename: str
    stored_filename: str
    file_type: FileType
    mime_type: str
    file_size: int
    file_path: Path


def sanitize_filename(filename: str) -> str:
    raw_name = Path(filename.replace("\\", "/")).name.strip()
    if not raw_name or raw_name in {".", ".."}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid filename.",
        )
    cleaned = re.sub(r"[^A-Za-z0-9._-]", "_", raw_name)
    cleaned = cleaned.lstrip(".")
    if not cleaned:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid filename.",
        )
    return cleaned[:200]


def validate_file_metadata(filename: str | None, content_type: str | None) -> tuple[str, FileType, str]:
    if not filename or "." not in filename:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported file type. Allowed formats: PDF, MP3, WAV, M4A, MP4, WEBM.",
        )

    sanitized = sanitize_filename(filename)
    if "." not in sanitized:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="File must have a valid extension.",
        )

    ext = sanitized.rsplit(".", 1)[-1].lower()
    if ext not in ALLOWED_EXTENSION_MAP:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported file type. Allowed formats: PDF, MP3, WAV, M4A, MP4, WEBM.",
        )

    file_type, allowed_mimes = ALLOWED_EXTENSION_MAP[ext]
    mime = (content_type or "").split(";")[0].strip().lower()
    if mime not in allowed_mimes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid MIME type '{mime or 'unknown'}' for .{ext} file.",
        )

    return sanitized, file_type, mime


def _resolve_safe_path(upload_dir: Path, stored_filename: str) -> Path:
    base = upload_dir.resolve()
    target = (base / stored_filename).resolve()
    if target.parent != base:
        raise ValueError("Unsafe storage path detected")
    return target


async def save_upload_file(upload_file: UploadFile, settings: Settings) -> StoredFile:
    settings.ensure_directories()
    sanitized, file_type, mime = validate_file_metadata(
        upload_file.filename, upload_file.content_type
    )

    doc_id = uuid.uuid4()
    stored_filename = f"{doc_id}_{sanitized}"
    dest_path = _resolve_safe_path(settings.upload_dir, stored_filename)
    max_bytes = settings.max_file_size_mb * 1024 * 1024

    total_size = 0
    first_bytes = b""

    try:
        with open(dest_path, "wb") as out_file:
            while True:
                chunk = await upload_file.read(CHUNK_READ_SIZE)
                if not chunk:
                    break
                total_size += len(chunk)
                if total_size > max_bytes:
                    raise HTTPException(
                        status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                        detail=f"File exceeds maximum size of {settings.max_file_size_mb} MB.",
                    )
                if len(first_bytes) < 16:
                    needed = 16 - len(first_bytes)
                    first_bytes += chunk[:needed]
                out_file.write(chunk)
    except Exception:
        dest_path.unlink(missing_ok=True)
        raise

    if total_size == 0:
        dest_path.unlink(missing_ok=True)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file is empty.",
        )

    if file_type == "pdf" and not first_bytes.lstrip().startswith(b"%PDF-"):
        dest_path.unlink(missing_ok=True)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Malformed PDF file: invalid PDF header.",
        )

    logger.info("Saved upload %s (%s, %d bytes)", stored_filename, file_type, total_size)
    return StoredFile(
        document_id=doc_id,
        original_filename=sanitized,
        stored_filename=stored_filename,
        file_type=file_type,
        mime_type=mime,
        file_size=total_size,
        file_path=dest_path,
    )


def delete_stored_file(stored_filename: str, settings: Settings) -> None:
    try:
        target = _resolve_safe_path(settings.upload_dir, stored_filename)
        target.unlink(missing_ok=True)
    except Exception as exc:
        logger.warning("Could not delete stored file %s: %s", stored_filename, exc)


def get_stored_media_path(stored_filename: str, settings: Settings) -> Path:
    try:
        target = _resolve_safe_path(settings.upload_dir, stored_filename)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid media path.",
        ) from exc

    if not target.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Media file not found on disk.",
        )
    return target


def parse_range_header(range_header: str, file_size: int) -> tuple[int, int]:
    if file_size <= 0:
        raise HTTPException(
            status_code=status.HTTP_416_RANGE_NOT_SATISFIABLE,
            detail="Requested range is not satisfiable.",
            headers={"Content-Range": f"bytes */{file_size}"},
        )

    match = re.fullmatch(r"bytes=(\d*)-(\d*)", range_header.strip())
    if not match:
        raise HTTPException(
            status_code=status.HTTP_416_RANGE_NOT_SATISFIABLE,
            detail="Invalid Range header format.",
            headers={"Content-Range": f"bytes */{file_size}"},
        )

    start_str, end_str = match.groups()
    if not start_str and not end_str:
        raise HTTPException(
            status_code=status.HTTP_416_RANGE_NOT_SATISFIABLE,
            detail="Invalid Range header values.",
            headers={"Content-Range": f"bytes */{file_size}"},
        )

    if not start_str:
        suffix_len = int(end_str)
        if suffix_len <= 0:
            raise HTTPException(
                status_code=status.HTTP_416_RANGE_NOT_SATISFIABLE,
                detail="Requested range is not satisfiable.",
                headers={"Content-Range": f"bytes */{file_size}"},
            )
        start = max(0, file_size - suffix_len)
        end = file_size - 1
    else:
        start = int(start_str)
        end = int(end_str) if end_str else file_size - 1
        if start >= file_size or start > end:
            raise HTTPException(
                status_code=status.HTTP_416_RANGE_NOT_SATISFIABLE,
                detail="Requested range is not satisfiable.",
                headers={"Content-Range": f"bytes */{file_size}"},
            )
        end = min(end, file_size - 1)

    return start, end


def iter_file_range(file_path: Path, start: int, end: int, chunk_size: int = 65536):
    remaining = end - start + 1
    with open(file_path, "rb") as f:
        f.seek(start)
        while remaining > 0:
            read_size = min(chunk_size, remaining)
            data = f.read(read_size)
            if not data:
                break
            remaining -= len(data)
            yield data
