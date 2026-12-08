from fastapi.testclient import TestClient

from app.api.routes import health as health_route
from app.main import create_app


def test_root_and_health_ok():
    with TestClient(create_app()) as client:
        root_res = client.get("/")
        assert root_res.status_code == 200
        assert root_res.json()["status"] == "running"

        health_res = client.get("/api/health")
        assert health_res.status_code == 200
        payload = health_res.json()
        assert payload["status"] == "ok"
        assert payload["database"] == "ok"
        assert payload["vector_store"] == "ok"


def test_health_degraded_returns_503(monkeypatch):
    with TestClient(create_app()) as client:
        monkeypatch.setattr(health_route, "check_db_health", lambda: False)
        res = client.get("/api/health")
        assert res.status_code == 503
        assert res.json()["status"] == "degraded"
        assert res.json()["database"] == "error"
