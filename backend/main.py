from __future__ import annotations

import json
import sqlite3
from datetime import date
from pathlib import Path
from typing import Any

import secrets
from urllib.parse import urlencode

import httpx
from fastapi import Depends, FastAPI, File, HTTPException, Query, Request, Response, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

try:
    from backend.auth import (
        clear_session_cookie,
        consume_auth_token,
        consume_oauth_state,
        create_auth_token,
        create_oauth_state,
        create_session,
        delete_session,
        extract_token,
        hash_password,
        invalidate_all_user_sessions,
        require_user,
        serialize_user_row,
        set_session_cookie,
        utc_now_iso,
        verify_password,
    )
    from backend.config import settings
    from backend.db import connect, init_schema
    from backend.extractor import (
        PdfExtractionError,
        extract_pages_from_upload,
        extract_text_from_upload,
        infer_subject_name,
        parse_marking_scheme_text,
        parse_pages_deterministically,
        parse_syllabus_preview,
    )
    from backend.mailer import send_auth_email
    from backend.ollama_client import (
        OllamaUnavailableError,
        ask_doubt_assistant,
        check_ollama_status,
        generate_chapter_quiz,
        generate_exam_notes,
        parse_syllabus_image_with_ai,
        parse_syllabus_pages_with_ai,
    )
    from backend.sample_data import load_sample_data_for_user
    from backend.scheduler import (
        add_days_iso,
        build_replan_summary,
        diff_days_iso,
        generate_schedule,
        local_today_iso,
    )
except ModuleNotFoundError:
    from auth import (
        clear_session_cookie,
        consume_auth_token,
        consume_oauth_state,
        create_auth_token,
        create_oauth_state,
        create_session,
        delete_session,
        extract_token,
        hash_password,
        invalidate_all_user_sessions,
        require_user,
        serialize_user_row,
        set_session_cookie,
        utc_now_iso,
        verify_password,
    )
    from config import settings
    from db import connect, init_schema
    from extractor import (
        PdfExtractionError,
        extract_pages_from_upload,
        extract_text_from_upload,
        infer_subject_name,
        parse_marking_scheme_text,
        parse_pages_deterministically,
        parse_syllabus_preview,
    )
    from mailer import send_auth_email
    from ollama_client import (
        OllamaUnavailableError,
        ask_doubt_assistant,
        check_ollama_status,
        generate_chapter_quiz,
        generate_exam_notes,
        parse_syllabus_image_with_ai,
        parse_syllabus_pages_with_ai,
    )
    from sample_data import load_sample_data_for_user
    from scheduler import (
        add_days_iso,
        build_replan_summary,
        diff_days_iso,
        generate_schedule,
        local_today_iso,
    )


# --- Pydantic Schemas ---


class SignUpBody(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    email: str = Field(min_length=5, max_length=254)
    password: str = Field(min_length=8, max_length=128)
    university: str = Field(default="", max_length=160)
    course: str = Field(default="", max_length=160)
    semester: str = Field(default="", max_length=80)
    load_sample: bool = True


class SignInBody(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=128)


class TokenBody(BaseModel):
    token: str = Field(min_length=10, max_length=256)


class ForgotPasswordBody(BaseModel):
    email: str = Field(min_length=3, max_length=254)


class ResetPasswordBody(BaseModel):
    token: str = Field(min_length=10, max_length=256)
    new_password: str = Field(min_length=8, max_length=128)


class ProfilePatchBody(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    university: str | None = Field(default=None, max_length=160)
    course: str | None = Field(default=None, max_length=160)
    semester: str | None = Field(default=None, max_length=80)
    default_daily_minutes: int | None = Field(default=None, ge=0, le=960)


class SubjectCreateBody(BaseModel):
    name: str = Field(min_length=1, max_length=140)
    university: str = Field(default="", max_length=160)
    course: str = Field(default="", max_length=160)
    semester: str = Field(default="", max_length=80)
    exam_date: str
    daily_study_limit: int | None = Field(default=None, ge=0, le=960)


class SubjectPatchBody(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=140)
    university: str | None = Field(default=None, max_length=160)
    course: str | None = Field(default=None, max_length=160)
    semester: str | None = Field(default=None, max_length=80)
    exam_date: str | None = None
    daily_study_limit: int | None = Field(default=None, ge=0, le=960)


class MarkingSchemeEntry(BaseModel):
    question_type: str = Field(min_length=1, max_length=80)
    marks_per_question: int = Field(ge=1, le=100)
    question_count: int = Field(default=1, ge=1, le=200)


class MarkingSchemeBody(BaseModel):
    entries: list[MarkingSchemeEntry] = Field(min_length=1)
    raw_text: str = Field(default="")


class SyllabusPreviewBody(BaseModel):
    raw_text: str = Field(min_length=1)


class SyllabusTopicDraft(BaseModel):
    title: str = Field(min_length=1, max_length=240)
    source_pages: list[int] = Field(default_factory=list)
    ambiguous: bool = False
    ambiguity_reason: str = ""


class SyllabusChapterDraft(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    syllabus_excerpt: str = Field(default="")
    estimated_minutes: int = Field(default=60, ge=5, le=1200)
    difficulty: int = Field(default=2, ge=1, le=3)
    source_pages: list[int] = Field(default_factory=list)
    ambiguous: bool = False
    ambiguity_reason: str = ""
    topics: list[SyllabusTopicDraft] = Field(default_factory=list)


class SyllabusUnitDraft(BaseModel):
    number: str = Field(default="")
    title: str = Field(min_length=1, max_length=200)
    source_pages: list[int] = Field(default_factory=list)
    ambiguous: bool = False
    ambiguity_reason: str = ""
    chapters: list[SyllabusChapterDraft] = Field(default_factory=list)
    topics: list[SyllabusTopicDraft] = Field(default_factory=list)


class SyllabusSaveBody(BaseModel):
    raw_text: str = Field(default="")
    units: list[SyllabusUnitDraft]
    replace_existing: bool = False


class OnboardingSubjectDraft(BaseModel):
    name: str = Field(min_length=1, max_length=140)
    subject_code: str = Field(default="", max_length=40)
    source_pages: list[int] = Field(default_factory=list)
    exam_date: str
    daily_study_limit: int | None = Field(default=None, ge=0, le=960)
    raw_text: str = Field(default="")
    marking_scheme: list[MarkingSchemeEntry] = Field(default_factory=list)
    units: list[SyllabusUnitDraft] = Field(default_factory=list)


class OnboardingSaveBody(BaseModel):
    university: str = Field(default="", max_length=160)
    course: str = Field(default="", max_length=160)
    semester: str = Field(default="", max_length=80)
    default_daily_minutes: int = Field(default=180, ge=0, le=960)
    replace_existing: bool = False
    subjects: list[OnboardingSubjectDraft] = Field(min_length=1)


class ChapterCreateBody(BaseModel):
    subject_id: int
    unit_id: int | None = None
    title: str = Field(min_length=1, max_length=200)
    syllabus_excerpt: str = Field(default="")
    estimated_minutes: int = Field(default=60, ge=5, le=1200)
    difficulty: int = Field(default=2, ge=1, le=3)


class ChapterPatchBody(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    syllabus_excerpt: str | None = None
    estimated_minutes: int | None = Field(default=None, ge=5, le=1200)
    remaining_minutes: int | None = Field(default=None, ge=0, le=1200)
    difficulty: int | None = Field(default=None, ge=1, le=3)
    status: str | None = None


class AvailabilityOverrideItem(BaseModel):
    date: str
    minutes: int | None = Field(default=None, ge=0, le=960)


class AvailabilityPutBody(BaseModel):
    default_daily_minutes: int | None = Field(default=None, ge=0, le=960)
    date: str | None = None
    minutes: int | None = Field(default=None, ge=0, le=960)
    overrides: list[AvailabilityOverrideItem] | None = None


class PlanActionBody(BaseModel):
    from_date: str | None = None
    exclude_exam_day: bool = True


class AllocationPatchBody(BaseModel):
    completed: bool


class StudySessionCreateBody(BaseModel):
    chapter_id: int
    started_at: str
    ended_at: str
    minutes: int = Field(ge=1, le=960)
    mark_complete: bool = False


class NotesSaveBody(BaseModel):
    content_markdown: str
    is_ai_assisted: bool | None = None


class ChatAskBody(BaseModel):
    question: str = Field(min_length=1, max_length=2000)


class QuizGenerateBody(BaseModel):
    num_questions: int = Field(default=5, ge=1, le=10)


class QuizSubmitBody(BaseModel):
    answers: list[int]


def _validate_iso_date(value: str) -> str:
    try:
        date.fromisoformat(value)
    except ValueError as exc:
        raise HTTPException(
            status_code=400, detail=f"Invalid date '{value}'. Expected YYYY-MM-DD."
        ) from exc
    return value


def _validate_email(email: str) -> str:
    normalized = email.strip().lower()
    if "@" not in normalized or "." not in normalized.split("@")[-1]:
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")
    return normalized


def create_app(db_path: str | None = None) -> FastAPI:
    app = FastAPI(title="StudyQuest API", version="2.0.0")

    init_conn = connect(db_path)
    init_schema(init_conn)
    init_conn.close()

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    def db_dep():
        conn = connect(db_path)
        try:
            yield conn
        finally:
            conn.close()

    def user_dep(request: Request, conn: sqlite3.Connection = Depends(db_dep)):
        return require_user(request, conn)

    def _get_subject_or_404(conn: sqlite3.Connection, user_id: int, subject_id: int) -> sqlite3.Row:
        row = conn.execute(
            "SELECT * FROM subjects WHERE id = ? AND user_id = ?",
            (subject_id, user_id),
        ).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Subject not found.")
        return row

    def _get_chapter_or_404(conn: sqlite3.Connection, user_id: int, chapter_id: int) -> sqlite3.Row:
        row = conn.execute(
            """
            SELECT c.*, s.name AS subject_name, s.exam_date, s.university, s.course, s.semester,
                   s.syllabus_text, s.marking_scheme_json, s.marking_scheme_raw
            FROM chapters c
            JOIN subjects s ON s.id = c.subject_id
            WHERE c.id = ? AND c.user_id = ?
            """,
            (chapter_id, user_id),
        ).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Chapter not found.")
        return row

    def _serialize_subject(conn: sqlite3.Connection, row: sqlite3.Row) -> dict[str, Any]:
        sid = int(row["id"])
        units_rows = conn.execute(
            "SELECT * FROM units WHERE subject_id = ? ORDER BY order_index ASC, id ASC",
            (sid,),
        ).fetchall()
        chapters_rows = conn.execute(
            "SELECT * FROM chapters WHERE subject_id = ? ORDER BY order_index ASC, id ASC",
            (sid,),
        ).fetchall()
        topics_rows = conn.execute(
            "SELECT * FROM topics WHERE subject_id = ? ORDER BY order_index ASC, id ASC",
            (sid,),
        ).fetchall()
        scheme = json.loads(row["marking_scheme_json"]) if row["marking_scheme_json"] else None
        topics = [
            {
                "id": int(t["id"]),
                "subject_id": sid,
                "unit_id": int(t["unit_id"]) if t["unit_id"] is not None else None,
                "chapter_id": int(t["chapter_id"]) if t["chapter_id"] is not None else None,
                "title": str(t["title"]),
                "source_pages": json.loads(t["source_pages_json"]) if t["source_pages_json"] else [],
            }
            for t in topics_rows
        ]
        chapters = [
            {
                "id": int(c["id"]),
                "subject_id": int(c["subject_id"]),
                "unit_id": int(c["unit_id"]) if c["unit_id"] is not None else None,
                "title": str(c["title"]),
                "syllabus_excerpt": str(c["syllabus_excerpt"]),
                "estimated_minutes": int(c["estimated_minutes"]),
                "remaining_minutes": int(c["remaining_minutes"]),
                "difficulty": int(c["difficulty"]),
                "status": str(c["status"]),
                "order_index": int(c["order_index"]),
                "source_pages": json.loads(c["source_pages_json"]) if "source_pages_json" in c.keys() and c["source_pages_json"] else [],
                "topics": [t for t in topics if t["chapter_id"] == int(c["id"])],
            }
            for c in chapters_rows
        ]
        units = [
            {
                "id": int(u["id"]),
                "subject_id": sid,
                "number": str(u["unit_number"]) if "unit_number" in u.keys() else "",
                "title": str(u["title"]),
                "order_index": int(u["order_index"]),
                "source_pages": json.loads(u["source_pages_json"]) if "source_pages_json" in u.keys() and u["source_pages_json"] else [],
                "chapters": [c for c in chapters if c["unit_id"] == int(u["id"])],
                "topics": [t for t in topics if t["unit_id"] == int(u["id"]) and t["chapter_id"] is None],
            }
            for u in units_rows
        ]
        return {
            "id": sid,
            "name": str(row["name"]),
            "subject_code": str(row["subject_code"]) if "subject_code" in row.keys() else "",
            "source_pages": json.loads(row["source_pages_json"]) if "source_pages_json" in row.keys() and row["source_pages_json"] else [],
            "university": str(row["university"]),
            "course": str(row["course"]),
            "semester": str(row["semester"]),
            "exam_date": str(row["exam_date"]),
            "daily_study_limit": int(row["daily_study_limit"]) if row["daily_study_limit"] is not None else None,
            "syllabus_text": str(row["syllabus_text"]),
            "marking_scheme": scheme,
            "marking_scheme_raw": str(row["marking_scheme_raw"]),
            "units": units,
            "chapters": chapters,
        }

    def _get_availability_map(conn: sqlite3.Connection, user_id: int) -> dict[str, int]:
        rows = conn.execute(
            "SELECT date, minutes FROM availability WHERE user_id = ? ORDER BY date ASC",
            (user_id,),
        ).fetchall()
        return {str(r["date"]): int(r["minutes"]) for r in rows}

    def _get_effective_daily_limit(conn: sqlite3.Connection, user: dict[str, Any]) -> int:
        return int(user["default_daily_minutes"])

    def _build_plan_response(conn: sqlite3.Connection, user: dict[str, Any], active_today: str) -> dict[str, Any]:
        uid = int(user["id"])
        default_limit = _get_effective_daily_limit(conn, user)
        avail_map = _get_availability_map(conn, uid)
        alloc_rows = conn.execute(
            """
            SELECT a.id, a.chapter_id, a.date, a.minutes, a.completed,
                   c.title AS chapter_title, c.subject_id, s.name AS subject_name,
                   s.exam_date, c.difficulty, c.status AS chapter_status, c.remaining_minutes
            FROM allocations a
            JOIN chapters c ON c.id = a.chapter_id
            JOIN subjects s ON s.id = c.subject_id
            WHERE a.user_id = ?
            ORDER BY a.date ASC, s.exam_date ASC, c.difficulty DESC, c.id ASC
            """,
            (uid,),
        ).fetchall()
        allocations = [
            {
                "id": int(r["id"]),
                "chapter_id": int(r["chapter_id"]),
                "date": str(r["date"]),
                "minutes": int(r["minutes"]),
                "completed": bool(r["completed"]),
                "chapter_title": str(r["chapter_title"]),
                "subject_id": int(r["subject_id"]),
                "subject_name": str(r["subject_name"]),
                "exam_date": str(r["exam_date"]),
                "difficulty": int(r["difficulty"]),
                "chapter_status": str(r["chapter_status"]),
                "remaining_minutes": int(r["remaining_minutes"]),
            }
            for r in alloc_rows
        ]

        alloc_by_date: dict[str, int] = {}
        min_date = active_today
        max_date = add_days_iso(active_today, 6)
        scheduled_by_chapter: dict[int, int] = {}
        for a in allocations:
            alloc_by_date[a["date"]] = alloc_by_date.get(a["date"], 0) + a["minutes"]
            if a["date"] < min_date:
                min_date = a["date"]
            if a["date"] > max_date:
                max_date = a["date"]
            if a["date"] >= active_today:
                scheduled_by_chapter[a["chapter_id"]] = (
                    scheduled_by_chapter.get(a["chapter_id"], 0) + a["minutes"]
                )

        subj_rows = conn.execute(
            "SELECT exam_date FROM subjects WHERE user_id = ?", (uid,)
        ).fetchall()
        for s in subj_rows:
            if str(s["exam_date"]) > max_date:
                max_date = str(s["exam_date"])

        span = min(max(diff_days_iso(min_date, max_date), 0), 120)
        days = []
        for i in range(span + 1):
            d = add_days_iso(min_date, i)
            cap = avail_map.get(d, default_limit)
            used = alloc_by_date.get(d, 0)
            days.append(
                {
                    "date": d,
                    "capacity": cap,
                    "allocated": used,
                    "remaining_capacity": max(0, cap - used),
                    "is_past": d < active_today,
                }
            )

        ch_rows = conn.execute(
            """
            SELECT c.id, c.subject_id, c.title, s.name AS subject_name, s.exam_date,
                   c.remaining_minutes, c.difficulty, c.status
            FROM chapters c
            JOIN subjects s ON s.id = c.subject_id
            WHERE c.user_id = ?
            """,
            (uid,),
        ).fetchall()
        backlog = []
        for ch in ch_rows:
            if ch["status"] == "completed" or int(ch["remaining_minutes"]) <= 0:
                continue
            unscheduled = max(0, int(ch["remaining_minutes"]) - scheduled_by_chapter.get(int(ch["id"]), 0))
            if unscheduled > 0:
                overdue = add_days_iso(str(ch["exam_date"]), -1) < active_today
                backlog.append(
                    {
                        "chapter_id": int(ch["id"]),
                        "subject_id": int(ch["subject_id"]),
                        "chapter_title": str(ch["title"]),
                        "subject_name": str(ch["subject_name"]),
                        "exam_date": str(ch["exam_date"]),
                        "difficulty": int(ch["difficulty"]),
                        "unscheduled_minutes": unscheduled,
                        "reason": "overdue" if overdue else "insufficient_capacity",
                        "message": (
                            f'"{ch["title"]}" ({ch["subject_name"]}) exam is on {ch["exam_date"]} '
                            "with no study days left before the exam."
                            if overdue
                            else f'{unscheduled} min of "{ch["title"]}" ({ch["subject_name"]}) is not scheduled before {ch["exam_date"]}.'
                        ),
                    }
                )

        return {
            "today": active_today,
            "default_daily_minutes": default_limit,
            "overrides": [{"date": d, "minutes": m} for d, m in avail_map.items()],
            "allocations": allocations,
            "days": days,
            "backlog": backlog,
        }

    def _build_plan_preview(
        conn: sqlite3.Connection,
        user: dict[str, Any],
        from_date: str,
        exclude_exam_day: bool,
    ) -> dict[str, Any]:
        uid = int(user["id"])
        default_limit = _get_effective_daily_limit(conn, user)
        avail_map = _get_availability_map(conn, uid)
        ch_rows = conn.execute(
            """
            SELECT c.id, c.subject_id, c.title, s.name AS subject_name, s.exam_date,
                   c.remaining_minutes, c.difficulty, c.status
            FROM chapters c
            JOIN subjects s ON s.id = c.subject_id
            WHERE c.user_id = ?
            ORDER BY c.id ASC
            """,
            (uid,),
        ).fetchall()
        sched = generate_schedule(
            from_date=from_date,
            default_daily_minutes=default_limit,
            availability_by_date=avail_map,
            chapters=[dict(r) for r in ch_rows],
            exclude_exam_day=exclude_exam_day,
        )
        past_count = conn.execute(
            "SELECT COUNT(*) AS cnt FROM allocations WHERE user_id = ? AND date < ?",
            (uid, from_date),
        ).fetchone()["cnt"]
        before_rows = conn.execute(
            """
            SELECT a.chapter_id, c.title AS chapter_title, s.name AS subject_name, a.date, a.minutes
            FROM allocations a
            JOIN chapters c ON c.id = a.chapter_id
            JOIN subjects s ON s.id = c.subject_id
            WHERE a.user_id = ? AND a.date >= ?
            """,
            (uid, from_date),
        ).fetchall()
        summary = build_replan_summary(
            from_date=from_date,
            unchanged_past_count=int(past_count),
            before_future=[dict(r) for r in before_rows],
            after_future=sched["allocations"],
            backlog=sched["backlog"],
        )
        return {
            "from_date": from_date,
            "proposed_allocations": sched["allocations"],
            "backlog": sched["backlog"],
            "warnings": sched["warnings"],
            "days": sched["days"],
            "summary": summary,
        }

    # --- Health & AI Status ---

    @app.get("/api/health")
    def health():
        return {"status": "ok", "today": local_today_iso()}

    @app.get("/api/ai/status")
    def ai_status():
        return check_ollama_status()

    # --- Authentication ---

    @app.get("/api/auth/providers")
    def auth_providers():
        return {
            "google_enabled": settings.google_oauth_enabled,
            "google_message": (
                "Google sign-in is configured."
                if settings.google_oauth_enabled
                else "Google sign-in is not configured yet. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in backend/.env to enable Continue with Google."
            ),
            "email_delivery_mode": "smtp" if settings.smtp_enabled else "dev_log",
        }

    @app.get("/api/auth/google/start")
    def google_oauth_start(conn: sqlite3.Connection = Depends(db_dep)):
        if not settings.google_oauth_enabled:
            raise HTTPException(
                status_code=503,
                detail="Google sign-in is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in backend/.env.",
            )
        state = create_oauth_state(conn)
        params = {
            "client_id": settings.google_client_id,
            "redirect_uri": settings.google_redirect_uri,
            "response_type": "code",
            "scope": "openid email profile",
            "state": state,
            "prompt": "select_account",
        }
        return RedirectResponse(
            url=f"https://accounts.google.com/o/oauth2/v2/auth?{urlencode(params)}",
            status_code=302,
        )

    @app.get("/api/auth/google/callback")
    def google_oauth_callback(
        code: str | None = None,
        state: str | None = None,
        error: str | None = None,
        conn: sqlite3.Connection = Depends(db_dep),
    ):
        if error:
            return RedirectResponse(
                url=f"{settings.app_base_url}/?auth_error={urlencode({'m': error})[2:]}",
                status_code=302,
            )
        if not settings.google_oauth_enabled or not code or not consume_oauth_state(conn, state):
            return RedirectResponse(
                url=f"{settings.app_base_url}/?auth_error=Invalid+or+expired+Google+sign-in+session",
                status_code=302,
            )
        try:
            with httpx.Client(timeout=12.0) as client:
                token_resp = client.post(
                    "https://oauth2.googleapis.com/token",
                    data={
                        "code": code,
                        "client_id": settings.google_client_id,
                        "client_secret": settings.google_client_secret,
                        "redirect_uri": settings.google_redirect_uri,
                        "grant_type": "authorization_code",
                    },
                )
                token_resp.raise_for_status()
                access_token = token_resp.json().get("access_token")
                profile_resp = client.get(
                    "https://www.googleapis.com/oauth2/v3/userinfo",
                    headers={"Authorization": f"Bearer {access_token}"},
                )
                profile_resp.raise_for_status()
                profile = profile_resp.json()
        except Exception as exc:
            return RedirectResponse(
                url=f"{settings.app_base_url}/?auth_error=Google+sign-in+failed",
                status_code=302,
            )

        email = str(profile.get("email", "")).strip().lower()
        sub = str(profile.get("sub", "")).strip()
        full_name = str(profile.get("name", "")).strip() or email.split("@")[0]
        if not email or not sub:
            return RedirectResponse(
                url=f"{settings.app_base_url}/?auth_error=Google+account+did+not+return+an+email",
                status_code=302,
            )

        existing = conn.execute(
            "SELECT * FROM users WHERE google_sub = ? OR email = ?",
            (sub, email),
        ).fetchone()
        is_new_google_user = existing is None
        if is_new_google_user:
            cur = conn.execute(
                """
                INSERT INTO users (
                    name, email, password_hash, auth_provider, google_sub, email_verified,
                    university, course, semester, default_daily_minutes, created_at
                ) VALUES (?, ?, ?, 'google', ?, 1, '', '', '', 180, ?)
                """,
                (full_name, email, hash_password(secrets.token_urlsafe(32)), sub, utc_now_iso()),
            )
            user_id = int(cur.lastrowid)
            conn.commit()
        else:
            user_id = int(existing["id"])
            conn.execute(
                "UPDATE users SET google_sub = ?, email_verified = 1 WHERE id = ?",
                (sub, user_id),
            )
            conn.commit()

        raw_token, _ = create_session(conn, user_id)
        target_url = (
            f"{settings.app_base_url}/?setup_syllabus=1"
            if is_new_google_user
            else f"{settings.app_base_url}/?auth=google_ok"
        )
        redirect = RedirectResponse(url=target_url, status_code=302)
        set_session_cookie(redirect, raw_token)
        return redirect

    @app.post("/api/auth/signup", status_code=201)
    def signup(body: SignUpBody, response: Response, conn: sqlite3.Connection = Depends(db_dep)):
        email = _validate_email(body.email)
        name = body.name.strip()
        if not name:
            raise HTTPException(status_code=400, detail="Name is required.")
        existing = conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
        if existing is not None:
            raise HTTPException(status_code=409, detail="An account with this email already exists.")

        pw_hash = hash_password(body.password)
        cur = conn.execute(
            """
            INSERT INTO users (
                name, email, password_hash, auth_provider, email_verified,
                university, course, semester, default_daily_minutes, created_at
            ) VALUES (?, ?, ?, 'password', 0, ?, ?, ?, 180, ?)
            """,
            (name, email, pw_hash, body.university.strip(), body.course.strip(), body.semester.strip(), utc_now_iso()),
        )
        user_id = int(cur.lastrowid)
        conn.commit()

        if body.load_sample:
            load_sample_data_for_user(conn, user_id)

        verify_token = create_auth_token(conn, user_id, "verify_email", ttl_hours=24)
        verify_url = f"{settings.app_base_url}/?verify_token={verify_token}"
        email_info = send_auth_email(
            to_email=email,
            subject="Verify your StudyQuest email",
            body_text="Welcome to StudyQuest! Verify your email address using the link below:",
            action_url=verify_url,
        )

        token, _ = create_session(conn, user_id)
        set_session_cookie(response, token)

        user_row = conn.execute(
            "SELECT id, name, email, auth_provider, email_verified, university, course, semester, default_daily_minutes, created_at FROM users WHERE id = ?",
            (user_id,),
        ).fetchone()
        return {
            "user": serialize_user_row(user_row),
            "verification": {
                "sent": True,
                "mode": email_info["mode"],
                "dev_preview_url": email_info["dev_preview_url"],
            },
        }

    @app.post("/api/auth/verify-email")
    def verify_email(body: TokenBody, conn: sqlite3.Connection = Depends(db_dep)):
        user_id = consume_auth_token(conn, body.token, "verify_email")
        if user_id is None:
            raise HTTPException(status_code=400, detail="Verification link is invalid or expired.")
        conn.execute("UPDATE users SET email_verified = 1 WHERE id = ?", (user_id,))
        conn.commit()
        return {"verified": True}

    @app.post("/api/auth/resend-verification")
    def resend_verification(
        user: dict[str, Any] = Depends(user_dep),
        conn: sqlite3.Connection = Depends(db_dep),
    ):
        if user.get("email_verified"):
            return {"sent": False, "already_verified": True, "dev_preview_url": ""}
        verify_token = create_auth_token(conn, int(user["id"]), "verify_email", ttl_hours=24)
        verify_url = f"{settings.app_base_url}/?verify_token={verify_token}"
        email_info = send_auth_email(
            to_email=str(user["email"]),
            subject="Verify your StudyQuest email",
            body_text="Click the link below to verify your email address:",
            action_url=verify_url,
        )
        return {
            "sent": True,
            "mode": email_info["mode"],
            "dev_preview_url": email_info["dev_preview_url"],
        }

    @app.post("/api/auth/forgot-password")
    def forgot_password(body: ForgotPasswordBody, conn: sqlite3.Connection = Depends(db_dep)):
        email = _validate_email(body.email)
        row = conn.execute(
            "SELECT id, email, auth_provider FROM users WHERE email = ?", (email,)
        ).fetchone()
        dev_url = ""
        mode = "smtp" if settings.smtp_enabled else "dev_log"
        # Always return a generic message to avoid revealing whether an account exists
        if row is not None and str(row["auth_provider"]) == "password":
            reset_token = create_auth_token(conn, int(row["id"]), "reset_password", ttl_hours=2)
            reset_url = f"{settings.app_base_url}/?reset_token={reset_token}"
            info = send_auth_email(
                to_email=str(row["email"]),
                subject="Reset your StudyQuest password",
                body_text="Use the link below to reset your StudyQuest password (valid for 2 hours):",
                action_url=reset_url,
            )
            dev_url = str(info["dev_preview_url"])
        return {
            "message": "If a password-based account exists for that email, a reset link has been sent.",
            "mode": mode,
            "dev_preview_url": dev_url,
        }

    @app.post("/api/auth/reset-password")
    def reset_password(body: ResetPasswordBody, conn: sqlite3.Connection = Depends(db_dep)):
        user_id = consume_auth_token(conn, body.token, "reset_password")
        if user_id is None:
            raise HTTPException(status_code=400, detail="Reset link is invalid or expired.")
        conn.execute(
            "UPDATE users SET password_hash = ?, auth_provider = 'password' WHERE id = ?",
            (hash_password(body.new_password), user_id),
        )
        invalidate_all_user_sessions(conn, user_id)
        conn.commit()
        return {"reset": True, "message": "Password updated. Please sign in with your new password."}

    @app.post("/api/auth/signin")
    def signin(body: SignInBody, response: Response, conn: sqlite3.Connection = Depends(db_dep)):
        email = _validate_email(body.email)
        row = conn.execute(
            "SELECT * FROM users WHERE email = ?", (email,)
        ).fetchone()
        if row is None or not verify_password(body.password, str(row["password_hash"])):
            raise HTTPException(status_code=401, detail="Invalid email or password.")

        token, _ = create_session(conn, int(row["id"]))
        set_session_cookie(response, token)
        return {"user": serialize_user_row(row)}

    @app.post("/api/auth/signout")
    def signout(request: Request, response: Response, conn: sqlite3.Connection = Depends(db_dep)):
        delete_session(conn, extract_token(request))
        clear_session_cookie(response)
        return {"signed_out": True}

    @app.get("/api/auth/me")
    def get_me(user: dict[str, Any] = Depends(user_dep)):
        return {"user": user}

    @app.patch("/api/auth/me")
    def patch_me(
        body: ProfilePatchBody,
        user: dict[str, Any] = Depends(user_dep),
        conn: sqlite3.Connection = Depends(db_dep),
    ):
        uid = int(user["id"])
        next_name = body.name.strip() if body.name is not None else user["name"]
        next_uni = body.university.strip() if body.university is not None else user["university"]
        next_course = body.course.strip() if body.course is not None else user["course"]
        next_sem = body.semester.strip() if body.semester is not None else user["semester"]
        next_daily = (
            body.default_daily_minutes
            if body.default_daily_minutes is not None
            else user["default_daily_minutes"]
        )
        conn.execute(
            """
            UPDATE users
            SET name = ?, university = ?, course = ?, semester = ?, default_daily_minutes = ?
            WHERE id = ?
            """,
            (next_name, next_uni, next_course, next_sem, next_daily, uid),
        )
        conn.commit()
        row = conn.execute(
            "SELECT id, name, email, auth_provider, email_verified, university, course, semester, default_daily_minutes, created_at FROM users WHERE id = ?",
            (uid,),
        ).fetchone()
        return {"user": serialize_user_row(row)}

    # --- Subjects & Syllabus ---

    @app.get("/api/subjects")
    def list_subjects(user: dict[str, Any] = Depends(user_dep), conn: sqlite3.Connection = Depends(db_dep)):
        rows = conn.execute(
            "SELECT * FROM subjects WHERE user_id = ? ORDER BY exam_date ASC, id ASC",
            (int(user["id"]),),
        ).fetchall()
        return [_serialize_subject(conn, r) for r in rows]

    @app.post("/api/subjects", status_code=201)
    def create_subject(
        body: SubjectCreateBody,
        user: dict[str, Any] = Depends(user_dep),
        conn: sqlite3.Connection = Depends(db_dep),
    ):
        _validate_iso_date(body.exam_date)
        uid = int(user["id"])
        cur = conn.execute(
            """
            INSERT INTO subjects (user_id, name, university, course, semester, exam_date, daily_study_limit, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                uid,
                body.name.strip(),
                body.university.strip() or user["university"],
                body.course.strip() or user["course"],
                body.semester.strip() or user["semester"],
                body.exam_date,
                body.daily_study_limit,
                utc_now_iso(),
            ),
        )
        conn.commit()
        row = _get_subject_or_404(conn, uid, int(cur.lastrowid))
        return _serialize_subject(conn, row)

    @app.patch("/api/subjects/{subject_id}")
    def update_subject(
        subject_id: int,
        body: SubjectPatchBody,
        user: dict[str, Any] = Depends(user_dep),
        conn: sqlite3.Connection = Depends(db_dep),
    ):
        uid = int(user["id"])
        existing = _get_subject_or_404(conn, uid, subject_id)
        next_exam = _validate_iso_date(body.exam_date) if body.exam_date is not None else str(existing["exam_date"])
        conn.execute(
            """
            UPDATE subjects
            SET name = ?, university = ?, course = ?, semester = ?, exam_date = ?, daily_study_limit = ?
            WHERE id = ? AND user_id = ?
            """,
            (
                body.name.strip() if body.name is not None else str(existing["name"]),
                body.university.strip() if body.university is not None else str(existing["university"]),
                body.course.strip() if body.course is not None else str(existing["course"]),
                body.semester.strip() if body.semester is not None else str(existing["semester"]),
                next_exam,
                body.daily_study_limit if body.daily_study_limit is not None else existing["daily_study_limit"],
                subject_id,
                uid,
            ),
        )
        conn.commit()
        return _serialize_subject(conn, _get_subject_or_404(conn, uid, subject_id))

    @app.delete("/api/subjects/{subject_id}")
    def delete_subject(
        subject_id: int,
        user: dict[str, Any] = Depends(user_dep),
        conn: sqlite3.Connection = Depends(db_dep),
    ):
        uid = int(user["id"])
        _get_subject_or_404(conn, uid, subject_id)
        conn.execute("DELETE FROM subjects WHERE id = ? AND user_id = ?", (subject_id, uid))
        conn.commit()
        return {"deleted": True, "id": subject_id}

    @app.post("/api/syllabus/preview")
    def preview_syllabus_text(
        body: SyllabusPreviewBody,
        user: dict[str, Any] = Depends(user_dep),
    ):
        units = parse_syllabus_preview(body.raw_text)
        return {"raw_text": body.raw_text, "units": units}

    @app.post("/api/syllabus/text-preview")
    def preview_syllabus_text_structured(
        body: SyllabusPreviewBody,
        user: dict[str, Any] = Depends(user_dep),
    ):
        pages = [{"page": 1, "text": body.raw_text.strip()}]
        parser_mode = "ai"
        parser_notice = ""
        try:
            parsed = parse_syllabus_pages_with_ai(pages=pages, filename="pasted_syllabus.txt")
        except OllamaUnavailableError as exc:
            parsed = parse_pages_deterministically(pages=pages, filename="pasted_syllabus.txt")
            parser_mode = "local_fallback"
            parser_notice = (
                f"Extracted using local built-in parser ({exc}). Review and edit before confirming."
            )
        subjects = parsed.get("subjects", [])
        if not subjects:
            raise HTTPException(
                status_code=400,
                detail="No units, chapters, or topics could be extracted from the pasted text.",
            )
        return {
            "filename": "Pasted Syllabus",
            "page_count": 1,
            "pages": pages,
            "raw_text": body.raw_text.strip(),
            "subjects": subjects,
            "marking_scheme": parsed.get("marking_scheme", []),
            "exam_pattern_notes": parsed.get("exam_pattern_notes", ""),
            "parser_mode": parser_mode,
            "parser_notice": parser_notice,
        }

    @app.post("/api/syllabus/upload-preview")
    async def preview_syllabus_upload(
        file: UploadFile = File(...),
        user: dict[str, Any] = Depends(user_dep),
    ):
        content = await file.read()
        if len(content) > 15 * 1024 * 1024:
            raise HTTPException(status_code=413, detail="File size exceeds 15 MB limit.")

        fname = (file.filename or "syllabus.pdf").lower()
        image_exts = {
            ".png": "image/png",
            ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg",
            ".webp": "image/webp",
        }
        matched_ext = next((ext for ext in image_exts if fname.endswith(ext)), None)
        if matched_ext is not None:
            try:
                parsed = parse_syllabus_image_with_ai(
                    image_bytes=content,
                    mime_type=image_exts[matched_ext],
                    filename=file.filename or "syllabus.png",
                )
            except OllamaUnavailableError as exc:
                raise HTTPException(status_code=503, detail=str(exc)) from exc
            except ValueError as exc:
                raise HTTPException(status_code=400, detail=str(exc)) from exc

            subjects = parsed.get("subjects", [])
            if not subjects:
                raise HTTPException(
                    status_code=400,
                    detail="No syllabus items were detected in this image. Try a clearer photo, upload a PDF, or add manually.",
                )
            return {
                "filename": file.filename,
                "page_count": 1,
                "pages": [{"page": 1, "text": ""}],
                "raw_text": f"[Image upload: {file.filename}]",
                "subjects": subjects,
                "marking_scheme": parsed.get("marking_scheme", []),
                "exam_pattern_notes": parsed.get("exam_pattern_notes", ""),
                "parser_mode": "ai_vision",
                "parser_notice": "",
            }

        try:
            pages = extract_pages_from_upload(file.filename or "syllabus.pdf", content)
        except PdfExtractionError as exc:
            raise HTTPException(status_code=400, detail=exc.message) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        if not pages:
            raise HTTPException(
                status_code=400,
                detail="No searchable text was extracted from this PDF. Nothing was sent to the AI parser.",
            )

        raw_text = "\n\n".join(f"[Page {p['page']}]\n{p['text']}" for p in pages)
        parser_mode = "ai"
        parser_notice = ""
        try:
            parsed = parse_syllabus_pages_with_ai(
                pages=pages,
                filename=file.filename or "syllabus.pdf",
            )
        except OllamaUnavailableError as exc:
            # Always work locally even if Ollama is offline or model isn't pulled:
            parsed = parse_pages_deterministically(
                pages=pages,
                filename=file.filename or "syllabus.pdf",
            )
            parser_mode = "local_fallback"
            parser_notice = (
                f"Extracted using local built-in parser (Ollama unavailable: {exc}). "
                "Please review the tree below and edit any headings before confirming."
            )

        subjects = parsed.get("subjects", [])
        if not subjects:
            raise HTTPException(
                status_code=400,
                detail="No subjects, units, or chapters were detected in this PDF. Try a clearer syllabus PDF or add items manually.",
            )

        return {
            "filename": file.filename,
            "page_count": len(pages),
            "pages": pages,
            "raw_text": raw_text,
            "subjects": subjects,
            "marking_scheme": parsed.get("marking_scheme", []),
            "exam_pattern_notes": parsed.get("exam_pattern_notes", ""),
            "parser_mode": parser_mode,
            "parser_notice": parser_notice,
        }

    @app.delete("/api/syllabus/current")
    def remove_current_syllabus(
        user: dict[str, Any] = Depends(user_dep),
        conn: sqlite3.Connection = Depends(db_dep),
    ):
        uid = int(user["id"])
        with conn:
            conn.execute("DELETE FROM chat_messages WHERE user_id = ?", (uid,))
            conn.execute("DELETE FROM quiz_attempts WHERE user_id = ?", (uid,))
            conn.execute("DELETE FROM chapter_notes WHERE user_id = ?", (uid,))
            conn.execute("DELETE FROM study_sessions WHERE user_id = ?", (uid,))
            conn.execute("DELETE FROM allocations WHERE user_id = ?", (uid,))
            conn.execute("DELETE FROM topics WHERE user_id = ?", (uid,))
            conn.execute("DELETE FROM chapters WHERE user_id = ?", (uid,))
            conn.execute("DELETE FROM units WHERE user_id = ?", (uid,))
            conn.execute("DELETE FROM subjects WHERE user_id = ?", (uid,))
        return {"removed": True}

    @app.post("/api/syllabus/onboarding/save", status_code=201)
    def save_onboarding_syllabus(
        body: OnboardingSaveBody,
        user: dict[str, Any] = Depends(user_dep),
        conn: sqlite3.Connection = Depends(db_dep),
    ):
        uid = int(user["id"])

        def count_subject_items(subj: OnboardingSubjectDraft) -> int:
            total = 0
            for u in subj.units:
                total += len(u.chapters) + len(u.topics)
            return total

        total_items = sum(count_subject_items(s) for s in body.subjects)
        if total_items == 0:
            raise HTTPException(
                status_code=400,
                detail="Cannot save an empty syllabus. Please include at least one subject with units and chapters or topics.",
            )

        for subj in body.subjects:
            _validate_iso_date(subj.exam_date)

        now = utc_now_iso()
        active_today = local_today_iso()
        created_ids: list[int] = []
        chapters_created = 0
        topics_created = 0

        with conn:
            if body.replace_existing:
                conn.execute("DELETE FROM chat_messages WHERE user_id = ?", (uid,))
                conn.execute("DELETE FROM quiz_attempts WHERE user_id = ?", (uid,))
                conn.execute("DELETE FROM chapter_notes WHERE user_id = ?", (uid,))
                conn.execute("DELETE FROM study_sessions WHERE user_id = ?", (uid,))
                conn.execute("DELETE FROM allocations WHERE user_id = ?", (uid,))
                conn.execute("DELETE FROM topics WHERE user_id = ?", (uid,))
                conn.execute("DELETE FROM chapters WHERE user_id = ?", (uid,))
                conn.execute("DELETE FROM units WHERE user_id = ?", (uid,))
                conn.execute("DELETE FROM subjects WHERE user_id = ?", (uid,))

            conn.execute(
                """
                UPDATE users
                SET university = COALESCE(NULLIF(?, ''), university),
                    course = COALESCE(NULLIF(?, ''), course),
                    semester = COALESCE(NULLIF(?, ''), semester),
                    default_daily_minutes = ?
                WHERE id = ?
                """,
                (
                    body.university.strip(),
                    body.course.strip(),
                    body.semester.strip(),
                    body.default_daily_minutes,
                    uid,
                ),
            )

            for subj in body.subjects:
                scheme_entries = [e.model_dump() for e in subj.marking_scheme]
                scheme_json = json.dumps(scheme_entries) if scheme_entries else None
                scheme_raw = "\n".join(
                    f"{e['question_type']}: {e['marks_per_question']} marks x {e['question_count']}"
                    for e in scheme_entries
                )
                s_cur = conn.execute(
                    """
                    INSERT INTO subjects (
                        user_id, name, subject_code, source_pages_json,
                        university, course, semester, exam_date,
                        daily_study_limit, syllabus_text, marking_scheme_json, marking_scheme_raw, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        uid,
                        subj.name.strip(),
                        subj.subject_code.strip(),
                        json.dumps(subj.source_pages),
                        body.university.strip() or user["university"],
                        body.course.strip() or user["course"],
                        body.semester.strip() or user["semester"],
                        subj.exam_date,
                        subj.daily_study_limit,
                        subj.raw_text.strip(),
                        scheme_json,
                        scheme_raw,
                        now,
                    ),
                )
                subject_id = int(s_cur.lastrowid)
                created_ids.append(subject_id)

                for u_idx, unit in enumerate(subj.units):
                    if not unit.chapters and not unit.topics:
                        continue
                    u_cur = conn.execute(
                        """
                        INSERT INTO units (subject_id, user_id, unit_number, title, source_pages_json, order_index)
                        VALUES (?, ?, ?, ?, ?, ?)
                        """,
                        (
                            subject_id,
                            uid,
                            unit.number.strip(),
                            unit.title.strip() or f"Unit {u_idx + 1}",
                            json.dumps(unit.source_pages),
                            u_idx,
                        ),
                    )
                    unit_id = int(u_cur.lastrowid)

                    # Explicit chapters (with nested topics)
                    for c_idx, ch in enumerate(unit.chapters):
                        topic_lines = [f"- {t.title.strip()}" for t in ch.topics if t.title.strip()]
                        excerpt = ch.syllabus_excerpt.strip() or "\n".join(topic_lines) or ch.title.strip()
                        c_cur = conn.execute(
                            """
                            INSERT INTO chapters (
                                subject_id, unit_id, user_id, title, syllabus_excerpt,
                                source_pages_json, is_explicit_chapter,
                                estimated_minutes, remaining_minutes, difficulty, status, order_index
                            ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 'todo', ?)
                            """,
                            (
                                subject_id,
                                unit_id,
                                uid,
                                ch.title.strip(),
                                excerpt,
                                json.dumps(ch.source_pages),
                                ch.estimated_minutes,
                                ch.estimated_minutes,
                                ch.difficulty,
                                c_idx,
                            ),
                        )
                        chapter_id = int(c_cur.lastrowid)
                        chapters_created += 1

                        for t_idx, t in enumerate(ch.topics):
                            conn.execute(
                                """
                                INSERT INTO topics (subject_id, unit_id, chapter_id, user_id, title, source_pages_json, order_index)
                                VALUES (?, ?, ?, ?, ?, ?, ?)
                                """,
                                (subject_id, unit_id, chapter_id, uid, t.title.strip(), json.dumps(t.source_pages), t_idx),
                            )
                            topics_created += 1

                    # Direct unit-level topics when no explicit chapters exist:
                    # Create a unit study module in `chapters` so it can be scheduled, studied, quizzed, and chatted on.
                    if unit.topics:
                        unit_excerpt = "\n".join(f"- {t.title.strip()}" for t in unit.topics if t.title.strip())
                        c_cur = conn.execute(
                            """
                            INSERT INTO chapters (
                                subject_id, unit_id, user_id, title, syllabus_excerpt,
                                source_pages_json, is_explicit_chapter,
                                estimated_minutes, remaining_minutes, difficulty, status, order_index
                            ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, 2, 'todo', ?)
                            """,
                            (
                                subject_id,
                                unit_id,
                                uid,
                                f"{unit.title.strip()} (Unit Topics)",
                                unit_excerpt,
                                json.dumps(unit.source_pages),
                                max(30, len(unit.topics) * 30),
                                max(30, len(unit.topics) * 30),
                                len(unit.chapters),
                            ),
                        )
                        unit_chapter_id = int(c_cur.lastrowid)
                        chapters_created += 1

                        for t_idx, t in enumerate(unit.topics):
                            conn.execute(
                                """
                                INSERT INTO topics (subject_id, unit_id, chapter_id, user_id, title, source_pages_json, order_index)
                                VALUES (?, ?, ?, ?, ?, ?, ?)
                                """,
                                (subject_id, unit_id, unit_chapter_id, uid, t.title.strip(), json.dumps(t.source_pages), t_idx),
                            )
                            topics_created += 1

            # Generate study plan from all incomplete chapters
            ch_rows = conn.execute(
                """
                SELECT c.id, c.subject_id, c.title, s.name AS subject_name, s.exam_date,
                       c.remaining_minutes, c.difficulty, c.status
                FROM chapters c
                JOIN subjects s ON s.id = c.subject_id
                WHERE c.user_id = ?
                ORDER BY c.id ASC
                """,
                (uid,),
            ).fetchall()
            sched = generate_schedule(
                from_date=active_today,
                default_daily_minutes=body.default_daily_minutes,
                availability_by_date=_get_availability_map(conn, uid),
                chapters=[dict(r) for r in ch_rows],
            )
            conn.execute(
                "DELETE FROM allocations WHERE user_id = ? AND date >= ?",
                (uid, active_today),
            )
            for a in sched["allocations"]:
                conn.execute(
                    "INSERT INTO allocations (user_id, chapter_id, date, minutes, completed) VALUES (?, ?, ?, ?, 0)",
                    (uid, a["chapter_id"], a["date"], a["minutes"]),
                )

        fresh_user = conn.execute(
            "SELECT id, name, email, auth_provider, email_verified, university, course, semester, default_daily_minutes, created_at FROM users WHERE id = ?",
            (uid,),
        ).fetchone()
        return {
            "saved": True,
            "subjects_created": len(created_ids),
            "chapters_created": chapters_created,
            "topics_created": topics_created,
            "allocations_created": len(sched["allocations"]),
            "backlog": sched["backlog"],
            "user": serialize_user_row(fresh_user),
        }

    @app.post("/api/subjects/{subject_id}/syllabus/save")
    def save_syllabus_preview(
        subject_id: int,
        body: SyllabusSaveBody,
        user: dict[str, Any] = Depends(user_dep),
        conn: sqlite3.Connection = Depends(db_dep),
    ):
        uid = int(user["id"])
        _get_subject_or_404(conn, uid, subject_id)
        with conn:
            if body.replace_existing:
                conn.execute("DELETE FROM chapters WHERE subject_id = ? AND user_id = ?", (subject_id, uid))
                conn.execute("DELETE FROM units WHERE subject_id = ? AND user_id = ?", (subject_id, uid))
            if body.raw_text.strip():
                conn.execute(
                    "UPDATE subjects SET syllabus_text = ? WHERE id = ? AND user_id = ?",
                    (body.raw_text.strip(), subject_id, uid),
                )
            for u_idx, unit in enumerate(body.units):
                u_cur = conn.execute(
                    "INSERT INTO units (subject_id, user_id, title, order_index) VALUES (?, ?, ?, ?)",
                    (subject_id, uid, unit.title.strip(), u_idx),
                )
                unit_id = int(u_cur.lastrowid)
                for c_idx, ch in enumerate(unit.chapters):
                    conn.execute(
                        """
                        INSERT INTO chapters (
                            subject_id, unit_id, user_id, title, syllabus_excerpt,
                            estimated_minutes, remaining_minutes, difficulty, status, order_index
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'todo', ?)
                        """,
                        (
                            subject_id,
                            unit_id,
                            uid,
                            ch.title.strip(),
                            ch.syllabus_excerpt.strip() or ch.title.strip(),
                            ch.estimated_minutes,
                            ch.estimated_minutes,
                            ch.difficulty,
                            c_idx,
                        ),
                    )
        return _serialize_subject(conn, _get_subject_or_404(conn, uid, subject_id))

    @app.put("/api/subjects/{subject_id}/marking-scheme")
    def save_marking_scheme(
        subject_id: int,
        body: MarkingSchemeBody,
        user: dict[str, Any] = Depends(user_dep),
        conn: sqlite3.Connection = Depends(db_dep),
    ):
        uid = int(user["id"])
        _get_subject_or_404(conn, uid, subject_id)
        entries = [e.model_dump() for e in body.entries]
        raw = body.raw_text.strip() or "\n".join(
            f"{e['question_type']}: {e['marks_per_question']} marks x {e['question_count']}"
            for e in entries
        )
        conn.execute(
            "UPDATE subjects SET marking_scheme_json = ?, marking_scheme_raw = ? WHERE id = ? AND user_id = ?",
            (json.dumps(entries), raw, subject_id, uid),
        )
        conn.commit()
        return _serialize_subject(conn, _get_subject_or_404(conn, uid, subject_id))

    @app.post("/api/subjects/{subject_id}/marking-scheme/upload")
    async def upload_marking_scheme(
        subject_id: int,
        file: UploadFile = File(...),
        user: dict[str, Any] = Depends(user_dep),
        conn: sqlite3.Connection = Depends(db_dep),
    ):
        uid = int(user["id"])
        _get_subject_or_404(conn, uid, subject_id)
        content = await file.read()
        try:
            text = extract_text_from_upload(file.filename or "scheme.txt", content)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        entries = parse_marking_scheme_text(text)
        return {"raw_text": text, "entries": entries}

    # --- Chapters ---

    @app.get("/api/chapters/{chapter_id}")
    def get_chapter(
        chapter_id: int,
        user: dict[str, Any] = Depends(user_dep),
        conn: sqlite3.Connection = Depends(db_dep),
    ):
        uid = int(user["id"])
        row = _get_chapter_or_404(conn, uid, chapter_id)
        scheme = json.loads(row["marking_scheme_json"]) if row["marking_scheme_json"] else None
        return {
            "id": int(row["id"]),
            "subject_id": int(row["subject_id"]),
            "subject_name": str(row["subject_name"]),
            "exam_date": str(row["exam_date"]),
            "university": str(row["university"]),
            "course": str(row["course"]),
            "semester": str(row["semester"]),
            "title": str(row["title"]),
            "syllabus_excerpt": str(row["syllabus_excerpt"]),
            "estimated_minutes": int(row["estimated_minutes"]),
            "remaining_minutes": int(row["remaining_minutes"]),
            "difficulty": int(row["difficulty"]),
            "status": str(row["status"]),
            "marking_scheme": scheme,
        }

    @app.post("/api/chapters", status_code=201)
    def create_chapter(
        body: ChapterCreateBody,
        user: dict[str, Any] = Depends(user_dep),
        conn: sqlite3.Connection = Depends(db_dep),
    ):
        uid = int(user["id"])
        _get_subject_or_404(conn, uid, body.subject_id)
        cur = conn.execute(
            """
            INSERT INTO chapters (
                subject_id, unit_id, user_id, title, syllabus_excerpt,
                estimated_minutes, remaining_minutes, difficulty, status, order_index
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'todo', 0)
            """,
            (
                body.subject_id,
                body.unit_id,
                uid,
                body.title.strip(),
                body.syllabus_excerpt.strip() or body.title.strip(),
                body.estimated_minutes,
                body.estimated_minutes,
                body.difficulty,
            ),
        )
        conn.commit()
        return get_chapter(int(cur.lastrowid), user=user, conn=conn)

    @app.patch("/api/chapters/{chapter_id}")
    def update_chapter(
        chapter_id: int,
        body: ChapterPatchBody,
        user: dict[str, Any] = Depends(user_dep),
        conn: sqlite3.Connection = Depends(db_dep),
    ):
        uid = int(user["id"])
        existing = _get_chapter_or_404(conn, uid, chapter_id)
        next_title = body.title.strip() if body.title is not None else str(existing["title"])
        next_excerpt = body.syllabus_excerpt if body.syllabus_excerpt is not None else str(existing["syllabus_excerpt"])
        next_est = body.estimated_minutes if body.estimated_minutes is not None else int(existing["estimated_minutes"])
        next_rem = body.remaining_minutes if body.remaining_minutes is not None else int(existing["remaining_minutes"])
        next_diff = body.difficulty if body.difficulty is not None else int(existing["difficulty"])
        next_status = body.status if body.status is not None else str(existing["status"])

        if next_status not in ("todo", "in_progress", "completed"):
            raise HTTPException(status_code=400, detail="status must be 'todo', 'in_progress', or 'completed'.")

        if body.status == "completed" and body.remaining_minutes is None:
            next_rem = 0
        elif (
            body.status is not None
            and body.status != "completed"
            and existing["status"] == "completed"
            and body.remaining_minutes is None
        ):
            next_rem = next_est
        elif next_rem == 0 and body.status is None:
            next_status = "completed"

        with conn:
            conn.execute(
                """
                UPDATE chapters
                SET title = ?, syllabus_excerpt = ?, estimated_minutes = ?,
                    remaining_minutes = ?, difficulty = ?, status = ?
                WHERE id = ? AND user_id = ?
                """,
                (next_title, next_excerpt, next_est, next_rem, next_diff, next_status, chapter_id, uid),
            )
            if next_status == "completed":
                conn.execute(
                    "UPDATE allocations SET completed = 1 WHERE chapter_id = ? AND user_id = ? AND date <= ?",
                    (chapter_id, uid, local_today_iso()),
                )
                conn.execute(
                    "DELETE FROM allocations WHERE chapter_id = ? AND user_id = ? AND date > ?",
                    (chapter_id, uid, local_today_iso()),
                )
        return get_chapter(chapter_id, user=user, conn=conn)

    @app.delete("/api/chapters/{chapter_id}")
    def delete_chapter(
        chapter_id: int,
        user: dict[str, Any] = Depends(user_dep),
        conn: sqlite3.Connection = Depends(db_dep),
    ):
        uid = int(user["id"])
        _get_chapter_or_404(conn, uid, chapter_id)
        conn.execute("DELETE FROM chapters WHERE id = ? AND user_id = ?", (chapter_id, uid))
        conn.commit()
        return {"deleted": True, "id": chapter_id}

    # --- Availability & Planner ---

    @app.get("/api/availability")
    def get_availability(user: dict[str, Any] = Depends(user_dep), conn: sqlite3.Connection = Depends(db_dep)):
        avail_map = _get_availability_map(conn, int(user["id"]))
        return {
            "default_daily_minutes": int(user["default_daily_minutes"]),
            "overrides": [{"date": d, "minutes": m} for d, m in avail_map.items()],
        }

    @app.put("/api/availability")
    def put_availability(
        body: AvailabilityPutBody,
        user: dict[str, Any] = Depends(user_dep),
        conn: sqlite3.Connection = Depends(db_dep),
    ):
        uid = int(user["id"])
        with conn:
            if body.default_daily_minutes is not None:
                conn.execute(
                    "UPDATE users SET default_daily_minutes = ? WHERE id = ?",
                    (body.default_daily_minutes, uid),
                )
            if body.date is not None:
                _validate_iso_date(body.date)
                if body.minutes is None:
                    conn.execute("DELETE FROM availability WHERE user_id = ? AND date = ?", (uid, body.date))
                else:
                    conn.execute(
                        """
                        INSERT INTO availability (user_id, date, minutes) VALUES (?, ?, ?)
                        ON CONFLICT(user_id, date) DO UPDATE SET minutes = excluded.minutes
                        """,
                        (uid, body.date, body.minutes),
                    )
            if body.overrides is not None:
                for ov in body.overrides:
                    _validate_iso_date(ov.date)
                    if ov.minutes is None:
                        conn.execute("DELETE FROM availability WHERE user_id = ? AND date = ?", (uid, ov.date))
                    else:
                        conn.execute(
                            """
                            INSERT INTO availability (user_id, date, minutes) VALUES (?, ?, ?)
                            ON CONFLICT(user_id, date) DO UPDATE SET minutes = excluded.minutes
                            """,
                            (uid, ov.date, ov.minutes),
                        )
        fresh_user = conn.execute(
            "SELECT id, default_daily_minutes FROM users WHERE id = ?", (uid,)
        ).fetchone()
        avail_map = _get_availability_map(conn, uid)
        return {
            "default_daily_minutes": int(fresh_user["default_daily_minutes"]),
            "overrides": [{"date": d, "minutes": m} for d, m in avail_map.items()],
        }

    @app.get("/api/plan")
    def get_plan(
        today: str | None = Query(default=None),
        user: dict[str, Any] = Depends(user_dep),
        conn: sqlite3.Connection = Depends(db_dep),
    ):
        active_today = _validate_iso_date(today) if today else local_today_iso()
        return _build_plan_response(conn, user, active_today)

    @app.post("/api/plan/preview")
    def preview_plan(
        body: PlanActionBody,
        today: str | None = Query(default=None),
        user: dict[str, Any] = Depends(user_dep),
        conn: sqlite3.Connection = Depends(db_dep),
    ):
        active_today = _validate_iso_date(today) if today else local_today_iso()
        from_date = _validate_iso_date(body.from_date) if body.from_date else active_today
        return _build_plan_preview(conn, user, from_date, body.exclude_exam_day)

    @app.post("/api/plan/commit")
    def commit_plan(
        body: PlanActionBody,
        today: str | None = Query(default=None),
        user: dict[str, Any] = Depends(user_dep),
        conn: sqlite3.Connection = Depends(db_dep),
    ):
        uid = int(user["id"])
        active_today = _validate_iso_date(today) if today else local_today_iso()
        from_date = _validate_iso_date(body.from_date) if body.from_date else active_today
        with conn:
            preview = _build_plan_preview(conn, user, from_date, body.exclude_exam_day)
            conn.execute(
                "DELETE FROM allocations WHERE user_id = ? AND date >= ?",
                (uid, from_date),
            )
            for a in preview["proposed_allocations"]:
                conn.execute(
                    "INSERT INTO allocations (user_id, chapter_id, date, minutes, completed) VALUES (?, ?, ?, ?, 0)",
                    (uid, a["chapter_id"], a["date"], a["minutes"]),
                )
        return {
            "committed": True,
            "from_date": from_date,
            "summary": preview["summary"],
            "backlog": preview["backlog"],
            "warnings": preview["warnings"],
            "plan": _build_plan_response(conn, user, active_today),
        }

    @app.patch("/api/allocations/{allocation_id}")
    def patch_allocation(
        allocation_id: int,
        body: AllocationPatchBody,
        user: dict[str, Any] = Depends(user_dep),
        conn: sqlite3.Connection = Depends(db_dep),
    ):
        uid = int(user["id"])
        row = conn.execute(
            "SELECT * FROM allocations WHERE id = ? AND user_id = ?",
            (allocation_id, uid),
        ).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Allocation not found.")
        conn.execute(
            "UPDATE allocations SET completed = ? WHERE id = ? AND user_id = ?",
            (1 if body.completed else 0, allocation_id, uid),
        )
        conn.commit()
        return {"id": allocation_id, "completed": body.completed}

    # --- Study Sessions & Progress ---

    @app.get("/api/sessions")
    def list_sessions(user: dict[str, Any] = Depends(user_dep), conn: sqlite3.Connection = Depends(db_dep)):
        rows = conn.execute(
            """
            SELECT se.id, se.chapter_id, c.title AS chapter_title, s.name AS subject_name,
                   se.started_at, se.ended_at, se.minutes
            FROM study_sessions se
            JOIN chapters c ON c.id = se.chapter_id
            JOIN subjects s ON s.id = c.subject_id
            WHERE se.user_id = ?
            ORDER BY se.id DESC
            """,
            (int(user["id"]),),
        ).fetchall()
        return [dict(r) for r in rows]

    @app.post("/api/sessions", status_code=201)
    def log_study_session(
        body: StudySessionCreateBody,
        user: dict[str, Any] = Depends(user_dep),
        conn: sqlite3.Connection = Depends(db_dep),
    ):
        uid = int(user["id"])
        ch = _get_chapter_or_404(conn, uid, body.chapter_id)
        with conn:
            cur = conn.execute(
                """
                INSERT INTO study_sessions (user_id, chapter_id, started_at, ended_at, minutes)
                VALUES (?, ?, ?, ?, ?)
                """,
                (uid, body.chapter_id, body.started_at, body.ended_at, body.minutes),
            )
            next_rem = 0 if body.mark_complete else max(0, int(ch["remaining_minutes"]) - body.minutes)
            next_status = "completed" if (body.mark_complete or next_rem == 0) else "in_progress"
            conn.execute(
                "UPDATE chapters SET remaining_minutes = ?, status = ? WHERE id = ? AND user_id = ?",
                (next_rem, next_status, body.chapter_id, uid),
            )
        return {
            "session": {
                "id": int(cur.lastrowid),
                "chapter_id": body.chapter_id,
                "started_at": body.started_at,
                "ended_at": body.ended_at,
                "minutes": body.minutes,
            },
            "chapter": get_chapter(body.chapter_id, user=user, conn=conn),
        }

    @app.get("/api/progress")
    def get_progress(
        today: str | None = Query(default=None),
        user: dict[str, Any] = Depends(user_dep),
        conn: sqlite3.Connection = Depends(db_dep),
    ):
        uid = int(user["id"])
        active_today = _validate_iso_date(today) if today else local_today_iso()
        subjects = conn.execute(
            "SELECT id, name, exam_date FROM subjects WHERE user_id = ? ORDER BY exam_date ASC, id ASC",
            (uid,),
        ).fetchall()
        chapters = conn.execute(
            "SELECT * FROM chapters WHERE user_id = ? ORDER BY id ASC", (uid,)
        ).fetchall()
        logged_rows = conn.execute(
            "SELECT chapter_id, SUM(minutes) AS total FROM study_sessions WHERE user_id = ? GROUP BY chapter_id",
            (uid,),
        ).fetchall()
        logged_map = {int(r["chapter_id"]): int(r["total"]) for r in logged_rows}

        total_est = 0
        total_rem = 0
        total_logged = 0
        total_done = 0
        subject_stats = []
        for s in subjects:
            sid = int(s["id"])
            s_chs = [c for c in chapters if int(c["subject_id"]) == sid]
            est = sum(int(c["estimated_minutes"]) for c in s_chs)
            rem = sum(0 if c["status"] == "completed" else int(c["remaining_minutes"]) for c in s_chs)
            done = sum(1 for c in s_chs if c["status"] == "completed")
            logged = sum(logged_map.get(int(c["id"]), 0) for c in s_chs)
            completed_mins = max(0, est - rem)
            pct = round((completed_mins / est) * 100) if est > 0 else 0
            total_est += est
            total_rem += rem
            total_logged += logged
            total_done += done
            subject_stats.append(
                {
                    "subject_id": sid,
                    "subject_name": str(s["name"]),
                    "exam_date": str(s["exam_date"]),
                    "days_until_exam": diff_days_iso(active_today, str(s["exam_date"])),
                    "total_chapters": len(s_chs),
                    "completed_chapters": done,
                    "estimated_minutes": est,
                    "remaining_minutes": rem,
                    "logged_minutes": logged,
                    "completion_percent": min(100, max(0, pct)),
                }
            )

        sessions = conn.execute(
            """
            SELECT se.id, se.chapter_id, c.title AS chapter_title, s.name AS subject_name,
                   se.started_at, se.ended_at, se.minutes
            FROM study_sessions se
            JOIN chapters c ON c.id = se.chapter_id
            JOIN subjects s ON s.id = c.subject_id
            WHERE se.user_id = ?
            ORDER BY se.id DESC
            LIMIT 20
            """,
            (uid,),
        ).fetchall()

        revision_rows = conn.execute(
            """
            SELECT qa.id, qa.chapter_id, c.title AS chapter_title, s.name AS subject_name,
                   qa.score, qa.total_questions, qa.completed_at
            FROM quiz_attempts qa
            JOIN chapters c ON c.id = qa.chapter_id
            JOIN subjects s ON s.id = c.subject_id
            WHERE qa.user_id = ? AND qa.needs_revision = 1 AND qa.completed_at IS NOT NULL
            ORDER BY qa.id DESC
            LIMIT 10
            """,
            (uid,),
        ).fetchall()

        plan_data = _build_plan_response(conn, user, active_today)
        overall_done_mins = max(0, total_est - total_rem)
        overall_pct = round((overall_done_mins / total_est) * 100) if total_est > 0 else 0

        return {
            "today": active_today,
            "total_subjects": len(subjects),
            "total_chapters": len(chapters),
            "completed_chapters": total_done,
            "total_estimated_minutes": total_est,
            "total_remaining_minutes": total_rem,
            "total_logged_minutes": total_logged,
            "completion_percent": min(100, max(0, overall_pct)),
            "subjects": subject_stats,
            "backlog": plan_data["backlog"],
            "recent_sessions": [dict(r) for r in sessions],
            "needs_revision": [dict(r) for r in revision_rows],
        }

    # --- Exam-Oriented Notes ---

    @app.get("/api/chapters/{chapter_id}/notes")
    def get_chapter_notes(
        chapter_id: int,
        user: dict[str, Any] = Depends(user_dep),
        conn: sqlite3.Connection = Depends(db_dep),
    ):
        uid = int(user["id"])
        _get_chapter_or_404(conn, uid, chapter_id)
        row = conn.execute(
            "SELECT * FROM chapter_notes WHERE chapter_id = ? AND user_id = ?",
            (chapter_id, uid),
        ).fetchone()
        if row is None:
            return {
                "chapter_id": chapter_id,
                "content_markdown": "",
                "sections": [],
                "is_ai_assisted": False,
                "updated_at": None,
            }
        return {
            "chapter_id": chapter_id,
            "content_markdown": str(row["content_markdown"]),
            "sections": json.loads(row["sections_json"]) if row["sections_json"] else [],
            "is_ai_assisted": bool(row["is_ai_assisted"]),
            "updated_at": str(row["updated_at"]),
        }

    @app.put("/api/chapters/{chapter_id}/notes")
    def save_chapter_notes(
        chapter_id: int,
        body: NotesSaveBody,
        user: dict[str, Any] = Depends(user_dep),
        conn: sqlite3.Connection = Depends(db_dep),
    ):
        uid = int(user["id"])
        _get_chapter_or_404(conn, uid, chapter_id)
        existing = conn.execute(
            "SELECT is_ai_assisted FROM chapter_notes WHERE chapter_id = ? AND user_id = ?",
            (chapter_id, uid),
        ).fetchone()
        is_ai = (
            (1 if body.is_ai_assisted else 0)
            if body.is_ai_assisted is not None
            else (int(existing["is_ai_assisted"]) if existing else 0)
        )
        now = utc_now_iso()
        conn.execute(
            """
            INSERT INTO chapter_notes (user_id, chapter_id, content_markdown, is_ai_assisted, updated_at)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(chapter_id) DO UPDATE SET
              content_markdown = excluded.content_markdown,
              is_ai_assisted = excluded.is_ai_assisted,
              updated_at = excluded.updated_at
            """,
            (uid, chapter_id, body.content_markdown, is_ai, now),
        )
        conn.commit()
        return get_chapter_notes(chapter_id, user=user, conn=conn)

    @app.post("/api/chapters/{chapter_id}/notes/generate")
    def generate_notes_endpoint(
        chapter_id: int,
        user: dict[str, Any] = Depends(user_dep),
        conn: sqlite3.Connection = Depends(db_dep),
    ):
        uid = int(user["id"])
        ch = _get_chapter_or_404(conn, uid, chapter_id)
        if not ch["marking_scheme_json"]:
            raise HTTPException(
                status_code=400,
                detail=(
                    "No university marking scheme has been supplied for this subject yet. "
                    "Please enter or upload the marking scheme in Syllabus before generating exam-oriented notes."
                ),
            )
        scheme = json.loads(ch["marking_scheme_json"])
        try:
            result = generate_exam_notes(
                subject_name=str(ch["subject_name"]),
                chapter_title=str(ch["title"]),
                syllabus_excerpt=str(ch["syllabus_excerpt"]),
                marking_scheme=scheme,
            )
        except OllamaUnavailableError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc

        now = utc_now_iso()
        conn.execute(
            """
            INSERT INTO chapter_notes (user_id, chapter_id, content_markdown, sections_json, is_ai_assisted, updated_at)
            VALUES (?, ?, ?, ?, 1, ?)
            ON CONFLICT(chapter_id) DO UPDATE SET
              content_markdown = excluded.content_markdown,
              sections_json = excluded.sections_json,
              is_ai_assisted = 1,
              updated_at = excluded.updated_at
            """,
            (uid, chapter_id, result["content_markdown"], json.dumps(result["sections"]), now),
        )
        conn.commit()
        return get_chapter_notes(chapter_id, user=user, conn=conn)

    # --- AI Doubt Assistant Chat ---

    @app.get("/api/chapters/{chapter_id}/chat")
    def get_chat_history(
        chapter_id: int,
        user: dict[str, Any] = Depends(user_dep),
        conn: sqlite3.Connection = Depends(db_dep),
    ):
        uid = int(user["id"])
        _get_chapter_or_404(conn, uid, chapter_id)
        rows = conn.execute(
            """
            SELECT id, role, content, source_passage, supported, created_at
            FROM chat_messages
            WHERE chapter_id = ? AND user_id = ?
            ORDER BY id ASC
            """,
            (chapter_id, uid),
        ).fetchall()
        return [
            {
                "id": int(r["id"]),
                "role": str(r["role"]),
                "content": str(r["content"]),
                "source_passage": str(r["source_passage"]),
                "supported": bool(r["supported"]),
                "created_at": str(r["created_at"]),
            }
            for r in rows
        ]

    @app.post("/api/chapters/{chapter_id}/chat")
    def post_chat_message(
        chapter_id: int,
        body: ChatAskBody,
        user: dict[str, Any] = Depends(user_dep),
        conn: sqlite3.Connection = Depends(db_dep),
    ):
        uid = int(user["id"])
        ch = _get_chapter_or_404(conn, uid, chapter_id)
        prior_rows = conn.execute(
            "SELECT role, content FROM chat_messages WHERE chapter_id = ? AND user_id = ? ORDER BY id ASC",
            (chapter_id, uid),
        ).fetchall()
        history = [{"role": str(r["role"]), "content": str(r["content"])} for r in prior_rows]

        try:
            reply = ask_doubt_assistant(
                subject_name=str(ch["subject_name"]),
                chapter_title=str(ch["title"]),
                syllabus_excerpt=str(ch["syllabus_excerpt"]),
                full_syllabus_text=str(ch["syllabus_text"]),
                question=body.question.strip(),
                history=history,
            )
        except OllamaUnavailableError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc

        now = utc_now_iso()
        with conn:
            conn.execute(
                """
                INSERT INTO chat_messages (user_id, chapter_id, role, content, source_passage, supported, created_at)
                VALUES (?, ?, 'user', ?, '', 1, ?)
                """,
                (uid, chapter_id, body.question.strip(), now),
            )
            conn.execute(
                """
                INSERT INTO chat_messages (user_id, chapter_id, role, content, source_passage, supported, created_at)
                VALUES (?, ?, 'assistant', ?, ?, ?, ?)
                """,
                (
                    uid,
                    chapter_id,
                    reply["answer"],
                    reply["source_passage"],
                    1 if reply["supported"] else 0,
                    now,
                ),
            )
        return {"reply": reply, "messages": get_chat_history(chapter_id, user=user, conn=conn)}

    @app.delete("/api/chapters/{chapter_id}/chat")
    def clear_chat(
        chapter_id: int,
        user: dict[str, Any] = Depends(user_dep),
        conn: sqlite3.Connection = Depends(db_dep),
    ):
        uid = int(user["id"])
        _get_chapter_or_404(conn, uid, chapter_id)
        conn.execute("DELETE FROM chat_messages WHERE chapter_id = ? AND user_id = ?", (chapter_id, uid))
        conn.commit()
        return {"cleared": True}

    # --- Chapter Quizzes ---

    @app.get("/api/chapters/{chapter_id}/quizzes")
    def list_chapter_quizzes(
        chapter_id: int,
        user: dict[str, Any] = Depends(user_dep),
        conn: sqlite3.Connection = Depends(db_dep),
    ):
        uid = int(user["id"])
        _get_chapter_or_404(conn, uid, chapter_id)
        rows = conn.execute(
            """
            SELECT * FROM quiz_attempts
            WHERE chapter_id = ? AND user_id = ?
            ORDER BY id DESC
            """,
            (chapter_id, uid),
        ).fetchall()
        return [
            {
                "id": int(r["id"]),
                "chapter_id": int(r["chapter_id"]),
                "questions": json.loads(r["questions_json"]),
                "answers": json.loads(r["answers_json"]) if r["answers_json"] else None,
                "score": int(r["score"]) if r["score"] is not None else None,
                "total_questions": int(r["total_questions"]),
                "needs_revision": bool(r["needs_revision"]),
                "created_at": str(r["created_at"]),
                "completed_at": str(r["completed_at"]) if r["completed_at"] else None,
            }
            for r in rows
        ]

    @app.post("/api/chapters/{chapter_id}/quizzes/generate", status_code=201)
    def generate_quiz_endpoint(
        chapter_id: int,
        body: QuizGenerateBody,
        user: dict[str, Any] = Depends(user_dep),
        conn: sqlite3.Connection = Depends(db_dep),
    ):
        uid = int(user["id"])
        ch = _get_chapter_or_404(conn, uid, chapter_id)
        try:
            questions = generate_chapter_quiz(
                subject_name=str(ch["subject_name"]),
                chapter_title=str(ch["title"]),
                syllabus_excerpt=str(ch["syllabus_excerpt"]),
                num_questions=body.num_questions,
            )
        except OllamaUnavailableError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc

        now = utc_now_iso()
        cur = conn.execute(
            """
            INSERT INTO quiz_attempts (user_id, chapter_id, questions_json, total_questions, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (uid, chapter_id, json.dumps(questions), len(questions), now),
        )
        conn.commit()
        return {
            "id": int(cur.lastrowid),
            "chapter_id": chapter_id,
            "questions": questions,
            "answers": None,
            "score": None,
            "total_questions": len(questions),
            "needs_revision": False,
            "created_at": now,
            "completed_at": None,
        }

    @app.post("/api/quizzes/{attempt_id}/submit")
    def submit_quiz_attempt(
        attempt_id: int,
        body: QuizSubmitBody,
        user: dict[str, Any] = Depends(user_dep),
        conn: sqlite3.Connection = Depends(db_dep),
    ):
        uid = int(user["id"])
        row = conn.execute(
            "SELECT * FROM quiz_attempts WHERE id = ? AND user_id = ?",
            (attempt_id, uid),
        ).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Quiz attempt not found.")
        questions = json.loads(row["questions_json"])
        if len(body.answers) != len(questions):
            raise HTTPException(
                status_code=400,
                detail=f"Expected {len(questions)} answers, got {len(body.answers)}.",
            )
        score = sum(
            1 for q, ans in zip(questions, body.answers) if int(ans) == int(q["correct_index"])
        )
        weak_topics = sorted(
            {
                str(q.get("topic", "General"))
                for q, ans in zip(questions, body.answers)
                if int(ans) != int(q["correct_index"])
            }
        )
        ratio = score / len(questions) if questions else 1.0
        needs_revision = ratio < 0.7
        now = utc_now_iso()
        conn.execute(
            """
            UPDATE quiz_attempts
            SET answers_json = ?, score = ?, needs_revision = ?, completed_at = ?
            WHERE id = ? AND user_id = ?
            """,
            (json.dumps(body.answers), score, 1 if needs_revision else 0, now, attempt_id, uid),
        )
        conn.commit()
        return {
            "id": attempt_id,
            "score": score,
            "total_questions": len(questions),
            "percent": round(ratio * 100),
            "needs_revision": needs_revision,
            "weak_topics": weak_topics,
            "questions": questions,
            "answers": body.answers,
            "completed_at": now,
        }

    # --- Sample Data & Reset (scoped strictly to current user) ---

    @app.post("/api/sample-data")
    def load_sample(user: dict[str, Any] = Depends(user_dep), conn: sqlite3.Connection = Depends(db_dep)):
        return {"loaded": True, **load_sample_data_for_user(conn, int(user["id"]))}

    @app.post("/api/reset")
    def reset_user_data(user: dict[str, Any] = Depends(user_dep), conn: sqlite3.Connection = Depends(db_dep)):
        uid = int(user["id"])
        with conn:
            conn.execute("DELETE FROM chat_messages WHERE user_id = ?", (uid,))
            conn.execute("DELETE FROM quiz_attempts WHERE user_id = ?", (uid,))
            conn.execute("DELETE FROM chapter_notes WHERE user_id = ?", (uid,))
            conn.execute("DELETE FROM study_sessions WHERE user_id = ?", (uid,))
            conn.execute("DELETE FROM allocations WHERE user_id = ?", (uid,))
            conn.execute("DELETE FROM chapters WHERE user_id = ?", (uid,))
            conn.execute("DELETE FROM units WHERE user_id = ?", (uid,))
            conn.execute("DELETE FROM subjects WHERE user_id = ?", (uid,))
            conn.execute("DELETE FROM availability WHERE user_id = ?", (uid,))
        return {"reset": True}

    # --- Serve Built React Frontend ---

    dist = settings.client_dist
    if dist.exists():
        assets_dir = dist / "assets"
        if assets_dir.exists():
            app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

        @app.get("/{full_path:path}")
        def serve_spa(full_path: str):
            if full_path.startswith("api/"):
                return JSONResponse(status_code=404, content={"detail": "API route not found."})
            target = (dist / full_path).resolve()
            if str(target).startswith(str(dist.resolve())) and target.is_file():
                return FileResponse(str(target))
            index = dist / "index.html"
            if index.is_file():
                return FileResponse(str(index))
            return JSONResponse(status_code=404, content={"detail": "Frontend build not found."})

    return app


app = create_app()
