from datetime import datetime
from typing import Literal, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class CitationSchema(BaseModel):
    start_time: Optional[float] = None
    end_time: Optional[float] = None
    page_number: Optional[int] = None
    snippet: str


class ChatRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=4000)


class ChatMessageResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    role: Literal["user", "assistant"]
    content: str
    citations: list[CitationSchema] = []
    created_at: datetime


class ChatResponse(BaseModel):
    message: ChatMessageResponse
    citations: list[CitationSchema] = []


class ChatHistoryResponse(BaseModel):
    items: list[ChatMessageResponse]
