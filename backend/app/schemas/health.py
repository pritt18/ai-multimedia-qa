from typing import Literal
from pydantic import BaseModel


class HealthResponse(BaseModel):
    status: Literal["ok", "degraded"]
    app_name: str
    environment: str
    database: Literal["ok", "error"]
    vector_store: Literal["ok", "error"]
