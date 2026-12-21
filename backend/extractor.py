from __future__ import annotations

import io
import re
from pathlib import Path
from typing import Any


class PdfExtractionError(ValueError):
    """Structured error for unreadable, scanned, or password-protected PDFs."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def extract_pages_from_upload(filename: str, content: bytes) -> list[dict[str, Any]]:
    """
    Extracts text page-by-page, preserving page numbers (1-indexed) and headings.
    Raises PdfExtractionError for unreadable, scanned, empty, or password-protected PDFs.
    """
    lower = (filename or "").lower()
    if lower.endswith(".txt") or lower.endswith(".md"):
        try:
            text = content.decode("utf-8")
        except UnicodeDecodeError:
            text = content.decode("latin-1", errors="replace")
        if not text.strip():
            raise PdfExtractionError(
                "empty_file",
                "This text file is empty. Please upload a file with syllabus content.",
            )
        # Support explicit page markers if present, otherwise treat as page 1
        page_splits = re.split(r"(?im)^---\s*page\s+(\d+)\s*---\s*$", text)
        if len(page_splits) > 2:
            pages: list[dict[str, Any]] = []
            idx = 1
            while idx < len(page_splits):
                pnum = int(page_splits[idx])
                ptext = page_splits[idx + 1].strip() if idx + 1 < len(page_splits) else ""
                if ptext:
                    pages.append({"page": pnum, "text": ptext})
                idx += 2
            if pages:
                return pages
        return [{"page": 1, "text": text.strip()}]

    if lower.endswith(".pdf"):
        if not content.startswith(b"%PDF"):
            raise PdfExtractionError(
                "unreadable_pdf",
                "This file is not a valid or readable PDF. Please check the file and try again.",
            )
        try:
            from pypdf import PdfReader  # type: ignore[import-not-found]
        except ImportError as exc:
            raise PdfExtractionError(
                "missing_dependency",
                "PDF parsing requires 'pypdf'. Install it with `pip install pypdf`, or upload a .txt file.",
            ) from exc

        try:
            reader = PdfReader(io.BytesIO(content))
            if getattr(reader, "is_encrypted", False):
                raise PdfExtractionError(
                    "password_protected",
                    "This PDF is password-protected. Please remove the password or export an unlocked PDF and try again.",
                )
            pages = []
            for idx, page in enumerate(reader.pages, start=1):
                raw_page = page.extract_text() or ""
                # Preserve line structure & headings cleanly
                cleaned_lines = [ln.rstrip() for ln in raw_page.splitlines()]
                page_text = "\n".join(ln for ln in cleaned_lines if ln.strip()).strip()
                if page_text:
                    pages.append({"page": idx, "text": page_text})

            if not pages:
                raise PdfExtractionError(
                    "scanned_pdf",
                    "No selectable text was found in this PDF — it appears to be scanned images. "
                    "Please upload a searchable (text-based) PDF or run OCR before uploading.",
                )
            return pages
        except PdfExtractionError:
            raise
        except Exception as exc:
            msg = str(exc).lower()
            if "encrypt" in msg or "password" in msg or "decrypt" in msg:
                raise PdfExtractionError(
                    "password_protected",
                    "This PDF is password-protected. Please upload an unlocked PDF and try again.",
                ) from exc
            raise PdfExtractionError(
                "unreadable_pdf",
                f"Could not read this PDF (it may be corrupted or unsupported): {exc}",
            ) from exc

    raise PdfExtractionError(
        "unsupported_type",
        "Unsupported file type. Please upload a .pdf, .txt, or .md file.",
    )


def extract_text_from_upload(filename: str, content: bytes) -> str:
    pages = extract_pages_from_upload(filename, content)
    return "\n\n".join(f"[Page {p['page']}]\n{p['text']}" for p in pages)


def chunk_pages_with_overlap(
    pages: list[dict[str, Any]],
    chunk_size: int = 4,
    overlap: int = 1,
) -> list[list[dict[str, Any]]]:
    """
    Splits long PDFs into overlapping page windows so headings spanning page breaks
    are never lost.
    """
    if not pages:
        return []
    if len(pages) <= chunk_size:
        return [pages]
    step = max(1, chunk_size - overlap)
    chunks: list[list[dict[str, Any]]] = []
    i = 0
    while i < len(pages):
        chunks.append(pages[i : i + chunk_size])
        if i + chunk_size >= len(pages):
            break
        i += step
    return chunks


def infer_subject_name(filename: str, raw_text: str) -> str:
    for line in raw_text.splitlines()[:12]:
        match = re.match(
            r"^\s*(?:subject|course(?:\s+name)?)\s*[:\-–]\s*(.+)$",
            line.strip(),
            re.IGNORECASE,
        )
        if match and 2 <= len(match.group(1).strip()) <= 80:
            return match.group(1).strip()

    stem = Path(filename or "Subject").stem
    cleaned = re.sub(r"[_\-]+", " ", stem)
    cleaned = re.sub(r"\bsyllabus\b", "", cleaned, flags=re.IGNORECASE).strip()
    return cleaned.title() if cleaned else "Untitled Subject"


MARK_PATTERN_RE = re.compile(
    r"(?:^|\n)\s*([A-Za-z][A-Za-z0-9 /\-]{1,45}?)[\s:–\-]+(\d+)\s*(?:marks?|pts?|points?)(?:\s*[x×]\s*(\d+))?",
    re.IGNORECASE,
)


def parse_marking_scheme_text(raw_text: str) -> list[dict[str, Any]]:
    """
    Extracts structured marking scheme entries (question type, marks per question, count)
    from pasted or PDF text. Never invents a scheme if none is present.
    """
    results: list[dict[str, Any]] = []
    seen: set[tuple[str, int]] = set()
    for match in MARK_PATTERN_RE.finditer(raw_text):
        qtype = match.group(1).strip(" :-–•*")
        marks = int(match.group(2))
        count = int(match.group(3)) if match.group(3) else 1
        key = (qtype.lower(), marks)
        if marks > 0 and count > 0 and qtype and key not in seen:
            seen.add(key)
            results.append(
                {
                    "question_type": qtype,
                    "marks_per_question": marks,
                    "question_count": count,
                }
            )
    return results


UNIT_HEADER_RE = re.compile(
    r"^\s*(?:unit|module|section|part)\s*[-–:]?\s*(\d+|[IVXLC]+)?\s*[:.\-–]?\s*(.*)$",
    re.IGNORECASE,
)
CHAPTER_LINE_RE = re.compile(
    r"^\s*(?:chapter|topic|lesson|lecture)?\s*(\d+(?:\.\d+)?|[a-zA-Z]\)|[-•*])\s*[:.\-–)]?\s*(.+)$"
)


def parse_syllabus_preview(raw_text: str) -> list[dict[str, Any]]:
    """
    Lightweight deterministic fallback parser for pasted text preview.
    """
    lines = [ln.strip() for ln in raw_text.splitlines() if ln.strip()]
    if not lines:
        return []
    units: list[dict[str, Any]] = []
    current_unit: dict[str, Any] | None = None

    def ensure_unit(title: str, number: str = "") -> dict[str, Any]:
        nonlocal current_unit
        unit: dict[str, Any] = {
            "number": number,
            "title": title.strip() or "Unit 1",
            "source_pages": [1],
            "ambiguous": False,
            "chapters": [],
            "topics": [],
        }
        units.append(unit)
        current_unit = unit
        return unit

    for line in lines:
        if re.search(r"\b\d+\s*marks?\s*[x×]\s*\d+\b", line, re.IGNORECASE):
            continue
        um = UNIT_HEADER_RE.match(line)
        if um:
            ensure_unit(re.sub(r"\s+", " ", line), str(um.group(1) or ""))
            continue
        if current_unit is None:
            ensure_unit("Unit 1: Core Topics", "1")
        assert current_unit is not None

        cm = CHAPTER_LINE_RE.match(line)
        title_text = cm.group(2).strip() if cm else line
        if len(title_text) < 2:
            continue
        current_unit["chapters"].append(
            {
                "title": title_text[:140],
                "syllabus_excerpt": line,
                "estimated_minutes": 60,
                "difficulty": 2,
                "source_pages": [1],
                "ambiguous": False,
                "topics": [],
            }
        )
    return [u for u in units if u["chapters"] or u["topics"]]


SUBJECT_HEADER_RE = re.compile(
    r"^\s*(?:subject|course(?:\s+name)?)\s*[:\-–]\s*(.+)$",
    re.IGNORECASE,
)
SUBJECT_CODE_LINE_RE = re.compile(
    r"^\s*([A-Z]{2,6}[-\s]?\d{2,4}[A-Z]?)\s*[:\-–\s]+([A-Za-z][A-Za-z0-9 &,\-()]{3,80})$"
)


def parse_pages_deterministically(
    pages: list[dict[str, Any]],
    filename: str = "",
) -> dict[str, Any]:
    """
    Page-by-page deterministic syllabus parser used when local Ollama is offline.
    Extracts Subject (with optional code), Unit, optional Chapter, and Topic
    with accurate source_pages and flags ambiguous headings for review.
    """
    subjects: list[dict[str, Any]] = []
    current_subject: dict[str, Any] | None = None
    current_unit: dict[str, Any] | None = None
    current_chapter: dict[str, Any] | None = None

    def ensure_subject(name: str, code: str = "", page: int = 1, ambiguous: bool = False) -> dict[str, Any]:
        nonlocal current_subject, current_unit, current_chapter
        sub: dict[str, Any] = {
            "name": name.strip() or infer_subject_name(filename, ""),
            "subject_code": code.strip(),
            "source_pages": [page],
            "ambiguous": ambiguous,
            "ambiguity_reason": "Subject heading inferred from filename" if ambiguous else "",
            "units": [],
        }
        subjects.append(sub)
        current_subject = sub
        current_unit = None
        current_chapter = None
        return sub

    def ensure_unit(title: str, number: str = "", page: int = 1) -> dict[str, Any]:
        nonlocal current_unit, current_chapter
        if current_subject is None:
            ensure_subject(infer_subject_name(filename, ""), page=page, ambiguous=True)
        assert current_subject is not None
        unit: dict[str, Any] = {
            "number": number.strip() or str(len(current_subject["units"]) + 1),
            "title": title.strip(),
            "source_pages": [page],
            "ambiguous": False,
            "ambiguity_reason": "",
            "chapters": [],
            "topics": [],
        }
        current_subject["units"].append(unit)
        current_unit = unit
        current_chapter = None
        return unit

    for page_obj in pages:
        pnum = int(page_obj["page"])
        lines = [ln.strip() for ln in str(page_obj["text"]).splitlines() if ln.strip()]
        for line in lines:
            if re.search(r"\b\d+\s*marks?\s*[x×]\s*\d+\b", line, re.IGNORECASE):
                continue

            sm = SUBJECT_HEADER_RE.match(line)
            if sm:
                ensure_subject(sm.group(1), page=pnum)
                continue

            cm_code = SUBJECT_CODE_LINE_RE.match(line)
            if cm_code and not UNIT_HEADER_RE.match(line):
                ensure_subject(cm_code.group(2), code=cm_code.group(1), page=pnum)
                continue

            um = UNIT_HEADER_RE.match(line)
            if um:
                ensure_unit(re.sub(r"\s+", " ", line), number=str(um.group(1) or ""), page=pnum)
                continue

            if current_subject is None:
                ensure_subject(infer_subject_name(filename, page_obj["text"]), page=pnum, ambiguous=True)
            assert current_subject is not None
            if pnum not in current_subject["source_pages"]:
                current_subject["source_pages"].append(pnum)

            if current_unit is None:
                ensure_unit("Unit 1: Core Syllabus", number="1", page=pnum)
            assert current_unit is not None
            if pnum not in current_unit["source_pages"]:
                current_unit["source_pages"].append(pnum)

            explicit_ch = re.match(r"^\s*chapter\s*[-–:]?\s*(?:\d+|[IVXLC]+)?\s*[:.\-–]?\s*(.+)$", line, re.IGNORECASE)
            if explicit_ch:
                chap = {
                    "title": explicit_ch.group(1).strip()[:160],
                    "source_pages": [pnum],
                    "ambiguous": False,
                    "ambiguity_reason": "",
                    "topics": [],
                }
                current_unit["chapters"].append(chap)
                current_chapter = chap
                continue

            # Split semicolon or comma-heavy topic lists cleanly
            parts = [p.strip() for p in re.split(r"\s*[;]\s*", line) if p.strip()]
            for part in parts:
                cleaned = re.sub(r"^\s*(?:\d+(?:\.\d+)?|[a-zA-Z]\)|[-•*])\s*[:.\-–)]?\s*", "", part).strip()
                if len(cleaned) < 2:
                    continue
                topic_obj = {
                    "title": cleaned[:200],
                    "source_pages": [pnum],
                    "ambiguous": False,
                }
                if current_chapter is not None:
                    current_chapter["topics"].append(topic_obj)
                    if pnum not in current_chapter["source_pages"]:
                        current_chapter["source_pages"].append(pnum)
                else:
                    current_unit["topics"].append(topic_obj)

    full_text = "\n".join(str(p["text"]) for p in pages)
    non_empty_subjects = [
        s for s in subjects if any(u["chapters"] or u["topics"] for u in s["units"])
    ]
    return {
        "subjects": non_empty_subjects,
        "marking_scheme": parse_marking_scheme_text(full_text),
        "exam_pattern_notes": "",
    }
