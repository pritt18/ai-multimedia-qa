import sys
from types import SimpleNamespace
import types

import pytest

from app.core.config import clear_settings_cache, get_settings
from app.services import pdf_service, whisper_service


def test_extract_pdf_pages_success_blank_and_corrupt(tmp_path, monkeypatch):
    class FakePage:
        def __init__(self, text):
            self._text = text

        def extract_text(self):
            return self._text

    class FakeReader:
        def __init__(self, _path):
            self.pages = [FakePage("Page one content."), FakePage(None), FakePage("  Page three content.  ")]

    monkeypatch.setattr(pdf_service, "PdfReader", FakeReader)
    result = pdf_service.extract_pdf_pages(tmp_path / "doc.pdf")
    assert result.page_count == 3
    assert len(result.pages) == 2
    assert result.pages[0].page_number == 1
    assert result.pages[1].page_number == 3
    assert result.full_text == "Page one content.\n\nPage three content."

    class EmptyReader:
        def __init__(self, _path):
            self.pages = [FakePage("   "), FakePage(None)]

    monkeypatch.setattr(pdf_service, "PdfReader", EmptyReader)
    with pytest.raises(ValueError, match="No extractable text"):
        pdf_service.extract_pdf_pages(tmp_path / "empty.pdf")

    monkeypatch.setattr(
        pdf_service,
        "PdfReader",
        lambda _path: (_ for _ in ()).throw(RuntimeError("corrupt stream")),
    )
    with pytest.raises(ValueError, match="Invalid or corrupted PDF"):
        pdf_service.extract_pdf_pages(tmp_path / "corrupt.pdf")


def test_whisper_local_mode_and_empty_error(tmp_path, monkeypatch):
    created_models = []

    class FakeWhisperModel:
        def __init__(self, model_name, compute_type="int8"):
            created_models.append((model_name, compute_type))

        def transcribe(self, _path):
            return (
                [
                    SimpleNamespace(start=0.0, end=3.25, text=" Hello world "),
                    SimpleNamespace(start=3.25, end=4.0, text="   "),
                    SimpleNamespace(start=4.0, end=7.5, text="Second segment."),
                ],
                SimpleNamespace(duration=7.5),
            )

    monkeypatch.setitem(sys.modules, "faster_whisper", types.SimpleNamespace(WhisperModel=FakeWhisperModel))

    media_path = tmp_path / "audio.mp3"
    media_path.write_bytes(b"ID3")

    res = whisper_service.transcribe_media(media_path)
    assert res.full_text == "Hello world Second segment."
    assert res.duration_seconds == 7.5
    assert len(res.segments) == 2
    assert res.segments[0].start_time == 0.0
    assert res.segments[1].end_time == 7.5

    # Singleton reuse on second call
    whisper_service.transcribe_media(media_path)
    assert len(created_models) == 1

    # Empty speech raises ValueError
    whisper_service.reset_whisper_model()

    class SilentWhisperModel:
        def __init__(self, model_name, compute_type="int8"):
            pass

        def transcribe(self, _path):
            return ([SimpleNamespace(start=0.0, end=1.0, text="   ")], SimpleNamespace(duration=1.0))

    monkeypatch.setitem(sys.modules, "faster_whisper", types.SimpleNamespace(WhisperModel=SilentWhisperModel))
    with pytest.raises(ValueError, match="No speech detected"):
        whisper_service.transcribe_media(media_path)


def test_whisper_api_mode_groq_openai_and_missing_key(tmp_path, monkeypatch):
    media_path = tmp_path / "clip.mp4"
    media_path.write_bytes(b"mp4bytes")

    monkeypatch.setenv("WHISPER_MODE", "api")
    clear_settings_cache()

    with pytest.raises(RuntimeError, match="requires GROQ_API_KEY or OPENAI_API_KEY"):
        whisper_service.transcribe_media(media_path, settings=get_settings())

    calls = []

    class FakeOpenAI:
        def __init__(self, api_key, base_url=None):
            calls.append((api_key, base_url))
            self.audio = SimpleNamespace(
                transcriptions=SimpleNamespace(
                    create=lambda **kwargs: SimpleNamespace(
                        text="Groq speech text",
                        duration=5.0,
                        segments=[{"start": 0.0, "end": 5.0, "text": "Groq speech text"}],
                    )
                )
            )

    monkeypatch.setitem(sys.modules, "openai", types.SimpleNamespace(OpenAI=FakeOpenAI))
    monkeypatch.setenv("GROQ_API_KEY", "gsk-test")
    clear_settings_cache()

    res_groq = whisper_service.transcribe_media(media_path, settings=get_settings())
    assert calls[-1] == ("gsk-test", "https://api.groq.com/openai/v1")
    assert res_groq.segments[0].text == "Groq speech text"

    # OpenAI fallback when only OPENAI_API_KEY is set and no segments array returned
    class FakeOpenAITextOnly:
        def __init__(self, api_key, base_url=None):
            calls.append((api_key, base_url))
            self.audio = SimpleNamespace(
                transcriptions=SimpleNamespace(
                    create=lambda **kwargs: SimpleNamespace(
                        text="OpenAI full text",
                        duration=4.2,
                        segments=None,
                    )
                )
            )

    monkeypatch.setitem(sys.modules, "openai", types.SimpleNamespace(OpenAI=FakeOpenAITextOnly))
    monkeypatch.setenv("GROQ_API_KEY", "")
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    clear_settings_cache()

    res_openai = whisper_service.transcribe_media(media_path, settings=get_settings())
    assert calls[-1] == ("sk-test", None)
    assert res_openai.segments[0].end_time == 4.2
