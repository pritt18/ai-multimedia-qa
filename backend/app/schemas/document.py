from datetime import datetime
from typing import Literal, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict


class TranscriptSegmentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    segment_index: int
    start_time: float
    end_time: float
    text: str


class DocumentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    filename: str
    file_type: Literal["pdf", "audio", "video"]
    mime_type: str
    file_size: int
    status: Literal["pending", "processing", "ready", "failed"]
    error_message: Optional[str] = None
    page_count: Optional[int] = None
    duration_seconds: Optional[float] = None
    segment_count: int = 0
    media_url: Optional[str] = None
    created_at: datetime
    updated_at: datetime


class DocumentDetailResponse(DocumentResponse):
    extracted_text: Optional[str] = None
    segments: list[TranscriptSegmentResponse] = []


class DocumentStatusResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    status: Literal["pending", "processing", "ready", "failed"]
    error_message: Optional[str] = None
    updated_at: datetime


class DocumentListResponse(BaseModel):
    items: list[DocumentResponse]
