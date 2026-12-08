from dataclasses import dataclass
from pathlib import Path

from pypdf import PdfReader

from app.core.logging import get_logger

logger = get_logger(__name__)


@dataclass(frozen=True)
class PageText:
    page_number: int
    text: str


@dataclass(frozen=True)
class PDFExtractionResult:
    pages: list[PageText]
    full_text: str
    page_count: int


def extract_pdf_pages(file_path: Path) -> PDFExtractionResult:
    try:
        reader = PdfReader(str(file_path))
        total_pages = len(reader.pages)
    except Exception as exc:
        logger.warning("Failed reading PDF %s: %s", file_path.name, exc)
        raise ValueError(f"Invalid or corrupted PDF file: {exc}") from exc

    pages: list[PageText] = []
    for idx, page in enumerate(reader.pages, start=1):
        raw_text = page.extract_text() or ""
        cleaned = raw_text.strip()
        if cleaned:
            pages.append(PageText(page_number=idx, text=cleaned))

    if not pages:
        raise ValueError("No extractable text found in PDF.")

    full_text = "\n\n".join(page.text for page in pages)
    return PDFExtractionResult(
        pages=pages,
        full_text=full_text,
        page_count=total_pages,
    )
