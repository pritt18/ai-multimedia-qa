from dataclasses import dataclass
from pathlib import Path
import threading
from typing import Optional

from app.core.config import Settings, get_settings
from app.core.logging import get_logger

logger = get_logger(__name__)

_model_lock = threading.Lock()
_local_whisper_model = None
_loaded_model_name: Optional[str] = None


@dataclass(frozen=True)
class TranscriptSegmentData:
    segment_index: int
    start_time: float
    end_time: float
    text: str


@dataclass(frozen=True)
class TranscriptionResult:
    full_text: str
    segments: list[TranscriptSegmentData]
    duration_seconds: Optional[float]


def get_local_whisper_model(model_name: str):
    global _local_whisper_model, _loaded_model_name
    if _local_whisper_model is None or _loaded_model_name != model_name:
        with _model_lock:
            if _local_whisper_model is None or _loaded_model_name != model_name:
                from faster_whisper import WhisperModel

                logger.info("Loading local faster-whisper model '%s'", model_name)
                _local_whisper_model = WhisperModel(model_name, compute_type="int8")
                _loaded_model_name = model_name
    return _local_whisper_model


def reset_whisper_model() -> None:
    global _local_whisper_model, _loaded_model_name
    _local_whisper_model = None
    _loaded_model_name = None


def _transcribe_local(file_path: Path, settings: Settings) -> TranscriptionResult:
    model = get_local_whisper_model(settings.whisper_model)
    raw_segments, info = model.transcribe(str(file_path))

    segments: list[TranscriptSegmentData] = []
    for seg in raw_segments:
        text = (getattr(seg, "text", "") or "").strip()
        if not text:
            continue
        start = round(float(getattr(seg, "start", 0.0)), 2)
        end = round(float(getattr(seg, "end", start)), 2)
        segments.append(
            TranscriptSegmentData(
                segment_index=len(segments),
                start_time=start,
                end_time=end,
                text=text,
            )
        )

    if not segments:
        raise ValueError("No speech detected in media file.")

    duration = getattr(info, "duration", None)
    if duration is None:
        duration = segments[-1].end_time

    full_text = " ".join(s.text for s in segments)
    return TranscriptionResult(
        full_text=full_text,
        segments=segments,
        duration_seconds=round(float(duration), 2),
    )


def _transcribe_api(file_path: Path, settings: Settings) -> TranscriptionResult:
    from openai import OpenAI

    if settings.groq_api_key:
        client = OpenAI(
            api_key=settings.groq_api_key,
            base_url="https://api.groq.com/openai/v1",
        )
        model_name = "whisper-large-v3-turbo"
    elif settings.openai_api_key:
        client = OpenAI(api_key=settings.openai_api_key)
        model_name = "whisper-1"
    else:
        raise RuntimeError(
            "Whisper API mode requires GROQ_API_KEY or OPENAI_API_KEY to be configured."
        )

    with open(file_path, "rb") as media_file:
        response = client.audio.transcriptions.create(
            model=model_name,
            file=media_file,
            response_format="verbose_json",
        )

    raw_segments = getattr(response, "segments", None) or []
    segments: list[TranscriptSegmentData] = []
    for seg in raw_segments:
        text = (
            seg.get("text", "") if isinstance(seg, dict) else getattr(seg, "text", "")
        ).strip()
        if not text:
            continue
        start = float(seg.get("start", 0.0) if isinstance(seg, dict) else getattr(seg, "start", 0.0))
        end = float(seg.get("end", start) if isinstance(seg, dict) else getattr(seg, "end", start))
        segments.append(
            TranscriptSegmentData(
                segment_index=len(segments),
                start_time=round(start, 2),
                end_time=round(end, 2),
                text=text,
            )
        )

    full_text = (getattr(response, "text", "") or "").strip()
    if not segments and full_text:
        duration_val = float(getattr(response, "duration", 0.0) or 0.0)
        segments.append(
            TranscriptSegmentData(
                segment_index=0,
                start_time=0.0,
                end_time=round(duration_val, 2),
                text=full_text,
            )
        )

    if not segments:
        raise ValueError("No speech detected in media file.")

    duration = getattr(response, "duration", None) or segments[-1].end_time
    return TranscriptionResult(
        full_text=full_text or " ".join(s.text for s in segments),
        segments=segments,
        duration_seconds=round(float(duration), 2),
    )


def transcribe_media(
    file_path: Path, settings: Optional[Settings] = None
) -> TranscriptionResult:
    cfg = settings or get_settings()
    if cfg.whisper_mode == "api":
        return _transcribe_api(file_path, cfg)
    return _transcribe_local(file_path, cfg)
