from fastapi import HTTPException
import pytest

from app.core.config import get_settings
from app.services.storage_service import get_stored_media_path, parse_range_header


def test_parse_range_header_valid_and_invalid():
    assert parse_range_header("bytes=0-9", 100) == (0, 9)
    assert parse_range_header("bytes=50-", 100) == (50, 99)
    assert parse_range_header("bytes=-10", 100) == (90, 99)
    assert parse_range_header("bytes=90-500", 100) == (90, 99)

    for bad_header, size in (
        ("items=0-5", 100),
        ("bytes=-", 100),
        ("bytes=-0", 100),
        ("bytes=100-120", 100),
        ("bytes=20-10", 100),
        ("bytes=0-1", 0),
    ):
        with pytest.raises(HTTPException) as exc:
            parse_range_header(bad_header, size)
        assert exc.value.status_code == 416
        assert exc.value.headers["Content-Range"] == f"bytes */{size}"


def test_get_stored_media_path_security_and_missing():
    settings = get_settings()
    settings.ensure_directories()

    with pytest.raises(HTTPException) as bad_path:
        get_stored_media_path("../escape.mp4", settings)
    assert bad_path.value.status_code == 400

    with pytest.raises(HTTPException) as missing:
        get_stored_media_path("does_not_exist.mp4", settings)
    assert missing.value.status_code == 404
