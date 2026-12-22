from __future__ import annotations

import sqlite3
from pathlib import Path
from typing import Iterator

try:
    from backend.config import settings
except ModuleNotFoundError:
    from config import settings


def connect(db_path: str | None = None) -> sqlite3.Connection:
    target = db_path if db_path is not None else settings.db_path
    if target != ":memory:":
        Path(target).parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(target, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    if target != ":memory:" and not target.startswith("/tmp"):
        conn.execute("PRAGMA journal_mode = WAL;")
    return conn


def init_schema(conn: sqlite3.Connection) -> None:
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL CHECK(length(trim(name)) > 0),
            email TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            auth_provider TEXT NOT NULL DEFAULT 'password',
            google_sub TEXT UNIQUE,
            email_verified INTEGER NOT NULL DEFAULT 0,
            university TEXT NOT NULL DEFAULT '',
            course TEXT NOT NULL DEFAULT '',
            semester TEXT NOT NULL DEFAULT '',
            default_daily_minutes INTEGER NOT NULL DEFAULT 180 CHECK(default_daily_minutes >= 0),
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS auth_tokens (
            token_hash TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL,
            purpose TEXT NOT NULL CHECK(purpose IN ('verify_email', 'reset_password')),
            expires_at TEXT NOT NULL,
            used_at TEXT,
            created_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS oauth_states (
            state TEXT PRIMARY KEY,
            expires_at TEXT NOT NULL,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS user_sessions (
            token_hash TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL,
            expires_at TEXT NOT NULL,
            created_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS email_otps (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            email TEXT NOT NULL,
            purpose TEXT NOT NULL,
            otp_hash TEXT NOT NULL,
            attempts INTEGER NOT NULL DEFAULT 0,
            max_attempts INTEGER NOT NULL DEFAULT 5,
            expires_at TEXT NOT NULL,
            used_at TEXT,
            created_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_email_otps_lookup ON email_otps(email, purpose, created_at);

        CREATE TABLE IF NOT EXISTS subjects (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            name TEXT NOT NULL CHECK(length(trim(name)) > 0),
            university TEXT NOT NULL DEFAULT '',
            course TEXT NOT NULL DEFAULT '',
            semester TEXT NOT NULL DEFAULT '',
            exam_date TEXT NOT NULL DEFAULT '' CHECK(exam_date = '' OR length(exam_date) = 10),
            daily_study_limit INTEGER,
            syllabus_text TEXT NOT NULL DEFAULT '',
            marking_scheme_json TEXT,
            marking_scheme_raw TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS units (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            subject_id INTEGER NOT NULL,
            user_id INTEGER NOT NULL,
            title TEXT NOT NULL CHECK(length(trim(title)) > 0),
            order_index INTEGER NOT NULL DEFAULT 0,
            FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS chapters (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            subject_id INTEGER NOT NULL,
            unit_id INTEGER,
            user_id INTEGER NOT NULL,
            title TEXT NOT NULL CHECK(length(trim(title)) > 0),
            syllabus_excerpt TEXT NOT NULL DEFAULT '',
            estimated_minutes INTEGER NOT NULL DEFAULT 60 CHECK(estimated_minutes > 0),
            remaining_minutes INTEGER NOT NULL DEFAULT 60 CHECK(remaining_minutes >= 0),
            difficulty INTEGER NOT NULL DEFAULT 2 CHECK(difficulty IN (1, 2, 3)),
            status TEXT NOT NULL DEFAULT 'todo' CHECK(status IN ('todo', 'in_progress', 'completed')),
            order_index INTEGER NOT NULL DEFAULT 0,
            FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE,
            FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE SET NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS availability (
            user_id INTEGER NOT NULL,
            date TEXT NOT NULL CHECK(length(date) = 10),
            minutes INTEGER NOT NULL CHECK(minutes >= 0),
            PRIMARY KEY (user_id, date),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS allocations (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            chapter_id INTEGER NOT NULL,
            date TEXT NOT NULL CHECK(length(date) = 10),
            minutes INTEGER NOT NULL CHECK(minutes > 0),
            completed INTEGER NOT NULL DEFAULT 0,
            sort_order INTEGER NOT NULL DEFAULT 0,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (chapter_id) REFERENCES chapters(id) ON DELETE CASCADE,
            UNIQUE (user_id, chapter_id, date)
        );

        CREATE TABLE IF NOT EXISTS plan_revision_days (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            date TEXT NOT NULL CHECK(length(date) = 10),
            subject_name TEXT NOT NULL,
            note TEXT NOT NULL DEFAULT 'Revision',
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS study_sessions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            chapter_id INTEGER NOT NULL,
            started_at TEXT NOT NULL,
            ended_at TEXT NOT NULL,
            minutes INTEGER NOT NULL CHECK(minutes > 0),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (chapter_id) REFERENCES chapters(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS chapter_notes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            chapter_id INTEGER NOT NULL UNIQUE,
            content_markdown TEXT NOT NULL DEFAULT '',
            sections_json TEXT,
            is_ai_assisted INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (chapter_id) REFERENCES chapters(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS quiz_attempts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            chapter_id INTEGER NOT NULL,
            questions_json TEXT NOT NULL,
            answers_json TEXT,
            score INTEGER,
            total_questions INTEGER NOT NULL,
            needs_revision INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            completed_at TEXT,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (chapter_id) REFERENCES chapters(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS chat_messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            chapter_id INTEGER NOT NULL,
            role TEXT NOT NULL CHECK(role IN ('user', 'assistant')),
            content TEXT NOT NULL,
            source_passage TEXT NOT NULL DEFAULT '',
            supported INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (chapter_id) REFERENCES chapters(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS topics (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            subject_id INTEGER NOT NULL,
            unit_id INTEGER,
            chapter_id INTEGER,
            user_id INTEGER NOT NULL,
            title TEXT NOT NULL CHECK(length(trim(title)) > 0),
            source_pages_json TEXT NOT NULL DEFAULT '[]',
            order_index INTEGER NOT NULL DEFAULT 0,
            FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE,
            FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE CASCADE,
            FOREIGN KEY (chapter_id) REFERENCES chapters(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_subjects_user ON subjects(user_id);
        CREATE INDEX IF NOT EXISTS idx_units_subject ON units(subject_id);
        CREATE INDEX IF NOT EXISTS idx_chapters_subject ON chapters(subject_id);
        CREATE INDEX IF NOT EXISTS idx_chapters_user ON chapters(user_id);
        CREATE INDEX IF NOT EXISTS idx_allocations_user_date ON allocations(user_id, date);
        CREATE INDEX IF NOT EXISTS idx_sessions_user ON study_sessions(user_id);
        CREATE INDEX IF NOT EXISTS idx_quiz_user_chapter ON quiz_attempts(user_id, chapter_id);
        CREATE INDEX IF NOT EXISTS idx_chat_user_chapter ON chat_messages(user_id, chapter_id);
        """
    )
    # Lightweight migrations for existing local SQLite databases
    existing_cols = {
        str(row["name"])
        for row in conn.execute("PRAGMA table_info(users)").fetchall()
    }
    if "auth_provider" not in existing_cols:
        conn.execute("ALTER TABLE users ADD COLUMN auth_provider TEXT NOT NULL DEFAULT 'password'")
    if "google_sub" not in existing_cols:
        conn.execute("ALTER TABLE users ADD COLUMN google_sub TEXT")
        conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_sub ON users(google_sub) WHERE google_sub IS NOT NULL")
    if "email_verified" not in existing_cols:
        conn.execute("ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0")

    subj_cols = {str(r["name"]) for r in conn.execute("PRAGMA table_info(subjects)").fetchall()}
    if "subject_code" not in subj_cols:
        conn.execute("ALTER TABLE subjects ADD COLUMN subject_code TEXT NOT NULL DEFAULT ''")
    if "source_pages_json" not in subj_cols:
        conn.execute("ALTER TABLE subjects ADD COLUMN source_pages_json TEXT NOT NULL DEFAULT '[]'")

    unit_cols = {str(r["name"]) for r in conn.execute("PRAGMA table_info(units)").fetchall()}
    if "unit_number" not in unit_cols:
        conn.execute("ALTER TABLE units ADD COLUMN unit_number TEXT NOT NULL DEFAULT ''")
    if "source_pages_json" not in unit_cols:
        conn.execute("ALTER TABLE units ADD COLUMN source_pages_json TEXT NOT NULL DEFAULT '[]'")

    chap_cols = {str(r["name"]) for r in conn.execute("PRAGMA table_info(chapters)").fetchall()}
    if "source_pages_json" not in chap_cols:
        conn.execute("ALTER TABLE chapters ADD COLUMN source_pages_json TEXT NOT NULL DEFAULT '[]'")
    if "is_explicit_chapter" not in chap_cols:
        conn.execute("ALTER TABLE chapters ADD COLUMN is_explicit_chapter INTEGER NOT NULL DEFAULT 1")

    alloc_cols = {str(r["name"]) for r in conn.execute("PRAGMA table_info(allocations)").fetchall()}
    if "sort_order" not in alloc_cols:
        conn.execute("ALTER TABLE allocations ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0")

    conn.commit()


def get_connection(db_path: str | None = None) -> Iterator[sqlite3.Connection]:
    conn = connect(db_path)
    try:
        yield conn
    finally:
        conn.close()
