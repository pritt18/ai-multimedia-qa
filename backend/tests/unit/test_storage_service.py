from io import BytesIO

from fastapi import HTTPException, UploadFile
import pytest
from starlette.datastructures import Headers

from app.core.config import get_settings
from app.services.storage_service import (
    delete_stored_file,
    sanitize_filename,
    save_upload_file,
    validate_file_metadata,
)


def _make_upload(filename: str, content: bytes, content_type: str) -> UploadFile:
    return UploadFile(
        file=BytesIO(content),
        filename=filename,
        headers=Headers({"content-type": content_type}),
    )


def test_sanitize_filename_prevents_traversal_and_special_chars():
    assert sanitize_filename("../../etc/passwd.pdf") == "passwd.pdf"
    assert sanitize_filename(r"C:\Users\demo\my (report)!.pdf") == "my__report__.pdf"

    for bad in ("", "..", ".", "..."):
        with pytest.raises(HTTPException) as exc:
            sanitize_filename(bad)
        assert exc.value.status_code == 400


def test_validate_file_metadata_extensions_and_mimes():
    name, ftype, mime = validate_file_metadata("lecture.mp4", "video/mp4")
    assert (name, ftype, mime) == ("lecture.mp4", "video", "video/mp4")

    for bad_name, bad_mime in (
        (None, "application/pdf"),
        ("noextension", "application/pdf"),
        ("malware.exe", "application/octet-stream"),
        ("notes.pdf", "text/plain"),
        ("clip.mp3", "video/mp4"),
    ):
        with pytest.raises(HTTPException) as exc:
            validate_file_metadata(bad_name, bad_mime)
        assert exc.value.status_code == 400


@pytest.mark.anyio
async def test_save_and_delete_upload_file(monkeypatch):
    settings = get_settings()

    # Valid PDF upload
    stored = await save_upload_file(
        _make_upload("paper.pdf", b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\n", "application/pdf"),
        settings,
    )
    assert stored.file_path.exists()
    assert stored.stored_filename.startswith(str(stored.document_id))
    assert stored.file_type == "pdf"

    delete_stored_file(stored.stored_filename, settings)
    assert not stored.file_path.exists()

    # Traversal attempt on delete is ignored safely
    delete_stored_file("../outside.txt", settings)

    # Empty file rejected
    with pytest.raises(HTTPException) as empty_exc:
        await save_upload_file(_make_upload("empty.pdf", b"", "application/pdf"), settings)
    assert empty_exc.value.status_code == 400

    # Malformed PDF header rejected and cleaned up
    with pytest.raises(HTTPException) as bad_pdf_exc:
        await save_upload_file(_make_upload("fake.pdf", b"not really a pdf", "application/pdf"), settings)
    assert bad_pdf_exc.value.status_code == 400
    assert list(settings.upload_dir.iterdir()) == []

    # Oversized file rejected (413) and cleaned up
    monkeypatch.setenv("MAX_FILE_SIZE_MB", "1")
    from app.core.config import clear_settings_cache

    clear_settings_cache()
    small_limit_settings = get_settings()
    oversized = b"%PDF-1.4" + (b"x" * (1024 * 1024 + 64))
    with pytest.raises(HTTPException) as size_exc:
        await save_upload_file(_make_upload("big.pdf", oversized, "application/pdf"), small_limit_settings)
    assert size_exc.value.status_code == 413
    assert list(small_limit_settings.upload_dir.iterdir()) == []
