from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict


class SummaryRequest(BaseModel):
    refresh: bool = False


class SummaryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    document_id: UUID
    content: str
    model_name: str
    updated_at: datetime
