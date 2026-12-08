from uuid import UUID

from pydantic import BaseModel, Field


class TimestampSearchRequest(BaseModel):
    topic: str = Field(..., min_length=1, max_length=500)
    limit: int = Field(default=8, ge=1, le=50)


class TimestampMatchResponse(BaseModel):
    document_id: UUID
    start_time: float
    end_time: float
    text: str
    score: float


class TimestampSearchResponse(BaseModel):
    results: list[TimestampMatchResponse]
