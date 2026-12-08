from fastapi import APIRouter, Response, status

from app.core.config import get_settings
from app.db.session import check_db_health
from app.schemas.health import HealthResponse
from app.services.chroma_client import check_vector_store_health

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse)
def health_check(response: Response) -> HealthResponse:
    settings = get_settings()
    db_ok = check_db_health()
    chroma_ok = check_vector_store_health()
    overall_ok = db_ok and chroma_ok

    if not overall_ok:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE

    return HealthResponse(
        status="ok" if overall_ok else "degraded",
        app_name=settings.app_name,
        environment=settings.environment,
        database="ok" if db_ok else "error",
        vector_store="ok" if chroma_ok else "error",
    )
