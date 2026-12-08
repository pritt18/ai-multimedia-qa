from types import SimpleNamespace

from app.core.config import clear_settings_cache
from app.db import session as db_session
from app.db.models import ChatMessage, Document, Summary, TranscriptSegment


def test_orm_models_relationships_and_cascade_delete():
    db_session.init_db()

    gen = db_session.get_db()
    db = next(gen)
    try:
        doc = Document(
            filename="lecture.mp4",
            stored_filename="uuid_lecture.mp4",
            file_type="video",
            mime_type="video/mp4",
            file_size=1024,
            status="ready",
            extracted_text="Transcript text",
            duration_seconds=12.5,
        )
        doc.segments.append(
            TranscriptSegment(segment_index=0, start_time=0.0, end_time=4.5, text="Intro")
        )
        doc.summary = Summary(content="Video summary", model_name="llama-3.1-8b-instant")
        doc.chat_messages.append(
            ChatMessage(
                role="user",
                content="What is covered?",
                citations=[],
            )
        )
        doc.chat_messages.append(
            ChatMessage(
                role="assistant",
                content="An intro to the topic.",
                citations=[{"start_time": 0.0, "end_time": 4.5, "page_number": None, "snippet": "Intro"}],
            )
        )

        db.add(doc)
        db.commit()
        db.refresh(doc)

        assert len(doc.segments) == 1
        assert doc.summary is not None
        assert doc.summary.content == "Video summary"
        assert len(doc.chat_messages) == 2

        db.delete(doc)
        db.commit()

        assert db.query(Document).count() == 0
        assert db.query(TranscriptSegment).count() == 0
        assert db.query(Summary).count() == 0
        assert db.query(ChatMessage).count() == 0
    finally:
        gen.close()


def test_db_health_and_postgres_engine_branch(monkeypatch):
    db_session.init_db()
    assert db_session.check_db_health() is True

    monkeypatch.setenv("DATABASE_URL", "postgresql+psycopg2://user:pass@localhost:5432/db")
    clear_settings_cache()
    db_session.reset_db_engine()

    captured = {}

    def fake_create_engine(url, **kwargs):
        captured["url"] = url
        captured["kwargs"] = kwargs
        return SimpleNamespace(dispose=lambda: None, connect=lambda: (_ for _ in ()).throw(RuntimeError("offline")))

    monkeypatch.setattr(db_session, "create_engine", fake_create_engine)
    db_session.get_engine()
    assert captured["url"].startswith("postgresql+psycopg2://")
    assert captured["kwargs"].get("pool_pre_ping") is True
    assert db_session.check_db_health() is False

    monkeypatch.setenv("DATABASE_URL", "postgres://user:pass@render-db:5432/db")
    clear_settings_cache()
    db_session.reset_db_engine()
    db_session.get_engine()
    assert captured["url"].startswith("postgresql://")
