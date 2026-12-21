from __future__ import annotations

import hashlib
import secrets
import sqlite3
from datetime import datetime, timedelta, timezone
from typing import Any

import bcrypt
from fastapi import HTTPException, Request, Response, status

try:
    from backend.config import settings
except ModuleNotFoundError:
    from config import settings


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))
    except ValueError:
        return False


def _hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def serialize_user_row(row: sqlite3.Row) -> dict[str, Any]:
    keys = set(row.keys())
    return {
        "id": int(row["id"]),
        "name": str(row["name"]),
        "email": str(row["email"]),
        "auth_provider": str(row["auth_provider"]) if "auth_provider" in keys else "password",
        "email_verified": bool(row["email_verified"]) if "email_verified" in keys else False,
        "university": str(row["university"]),
        "course": str(row["course"]),
        "semester": str(row["semester"]),
        "default_daily_minutes": int(row["default_daily_minutes"]),
        "created_at": str(row["created_at"]),
    }


def create_session(conn: sqlite3.Connection, user_id: int) -> tuple[str, str]:
    raw_token = secrets.token_urlsafe(32)
    token_hash = _hash_token(raw_token)
    now = datetime.now(timezone.utc).replace(microsecond=0)
    expires = now + timedelta(hours=settings.session_ttl_hours)
    conn.execute(
        "INSERT INTO user_sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
        (token_hash, user_id, expires.isoformat(), now.isoformat()),
    )
    conn.commit()
    return raw_token, expires.isoformat()


def delete_session(conn: sqlite3.Connection, raw_token: str | None) -> None:
    if not raw_token:
        return
    conn.execute(
        "DELETE FROM user_sessions WHERE token_hash = ?", (_hash_token(raw_token),)
    )
    conn.commit()


def invalidate_all_user_sessions(conn: sqlite3.Connection, user_id: int) -> None:
    conn.execute("DELETE FROM user_sessions WHERE user_id = ?", (user_id,))
    conn.commit()


def create_auth_token(
    conn: sqlite3.Connection,
    user_id: int,
    purpose: str,
    ttl_hours: int = 24,
) -> str:
    raw_token = secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc).replace(microsecond=0)
    expires = now + timedelta(hours=ttl_hours)
    conn.execute(
        """
        INSERT INTO auth_tokens (token_hash, user_id, purpose, expires_at, used_at, created_at)
        VALUES (?, ?, ?, ?, NULL, ?)
        """,
        (_hash_token(raw_token), user_id, purpose, expires.isoformat(), now.isoformat()),
    )
    conn.commit()
    return raw_token


def consume_auth_token(
    conn: sqlite3.Connection,
    raw_token: str,
    purpose: str,
) -> int | None:
    if not raw_token:
        return None
    token_hash = _hash_token(raw_token.strip())
    row = conn.execute(
        """
        SELECT user_id, expires_at, used_at
        FROM auth_tokens
        WHERE token_hash = ? AND purpose = ?
        """,
        (token_hash, purpose),
    ).fetchone()
    if row is None or row["used_at"] is not None:
        return None
    expires_at = datetime.fromisoformat(str(row["expires_at"]))
    if expires_at <= datetime.now(timezone.utc):
        return None
    conn.execute(
        "UPDATE auth_tokens SET used_at = ? WHERE token_hash = ?",
        (utc_now_iso(), token_hash),
    )
    conn.commit()
    return int(row["user_id"])


def create_oauth_state(conn: sqlite3.Connection) -> str:
    state = secrets.token_urlsafe(24)
    now = datetime.now(timezone.utc).replace(microsecond=0)
    expires = now + timedelta(minutes=15)
    conn.execute(
        "INSERT INTO oauth_states (state, expires_at, created_at) VALUES (?, ?, ?)",
        (state, expires.isoformat(), now.isoformat()),
    )
    conn.commit()
    return state


def consume_oauth_state(conn: sqlite3.Connection, state: str | None) -> bool:
    if not state:
        return False
    row = conn.execute(
        "SELECT expires_at FROM oauth_states WHERE state = ?", (state,)
    ).fetchone()
    if row is None:
        return False
    conn.execute("DELETE FROM oauth_states WHERE state = ?", (state,))
    conn.commit()
    return datetime.fromisoformat(str(row["expires_at"])) > datetime.now(timezone.utc)


def set_session_cookie(response: Response, raw_token: str) -> None:
    response.set_cookie(
        key=settings.session_cookie_name,
        value=raw_token,
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
        max_age=settings.session_ttl_hours * 3600,
        path="/",
    )


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(key=settings.session_cookie_name, path="/")


def get_user_from_token(
    conn: sqlite3.Connection, raw_token: str | None
) -> dict[str, Any] | None:
    if not raw_token:
        return None
    row = conn.execute(
        """
        SELECT u.id, u.name, u.email, u.auth_provider, u.email_verified,
               u.university, u.course, u.semester, u.default_daily_minutes, u.created_at,
               s.expires_at
        FROM user_sessions s
        JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ?
        """,
        (_hash_token(raw_token),),
    ).fetchone()
    if row is None:
        return None
    expires_at = datetime.fromisoformat(row["expires_at"])
    if expires_at <= datetime.now(timezone.utc):
        conn.execute(
            "DELETE FROM user_sessions WHERE token_hash = ?", (_hash_token(raw_token),)
        )
        conn.commit()
        return None
    return serialize_user_row(row)


def extract_token(request: Request) -> str | None:
    cookie_token = request.cookies.get(settings.session_cookie_name)
    if cookie_token:
        return cookie_token
    auth_header = request.headers.get("Authorization", "")
    if auth_header.startswith("Bearer "):
        return auth_header[7:].strip() or None
    return None


def require_user(request: Request, conn: sqlite3.Connection) -> dict[str, Any]:
    user = get_user_from_token(conn, extract_token(request))
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Please sign in.",
        )
    return user
