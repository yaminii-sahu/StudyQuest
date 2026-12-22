from __future__ import annotations

import base64
import hashlib
import hmac
import json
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


def _signing_key() -> bytes:
    return hashlib.sha256(f"studyquest-session:{settings.session_secret}".encode("utf-8")).digest()


def _b64u_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64u_decode(text: str) -> bytes:
    padding = "=" * (-len(text) % 4)
    return base64.urlsafe_b64decode(text + padding)


def _sign_session_payload(payload: dict[str, Any]) -> str:
    raw_json = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    body = _b64u_encode(raw_json)
    sig = hmac.new(_signing_key(), body.encode("ascii"), hashlib.sha256).digest()
    return f"v1.{body}.{_b64u_encode(sig)}"


def _verify_signed_session(raw_token: str) -> dict[str, Any] | None:
    if not raw_token.startswith("v1."):
        return None
    parts = raw_token.split(".")
    if len(parts) != 3:
        return None
    _, body, sig_b64 = parts
    expected_sig = _b64u_encode(
        hmac.new(_signing_key(), body.encode("ascii"), hashlib.sha256).digest()
    )
    if not hmac.compare_digest(sig_b64, expected_sig):
        return None
    try:
        payload = json.loads(_b64u_decode(body).decode("utf-8"))
    except Exception:
        return None
    if not isinstance(payload, dict) or "email" not in payload or "exp" not in payload:
        return None
    if float(payload["exp"]) <= datetime.now(timezone.utc).timestamp():
        return None
    return payload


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
    now = datetime.now(timezone.utc).replace(microsecond=0)
    expires = now + timedelta(hours=settings.session_ttl_hours)
    if settings.is_vercel:
        user_row = conn.execute(
            """
            SELECT id, name, email, auth_provider, email_verified,
                   university, course, semester, default_daily_minutes, created_at
            FROM users WHERE id = ?
            """,
            (user_id,),
        ).fetchone()
        if user_row is not None:
            user_data = serialize_user_row(user_row)
            user_data["exp"] = int(expires.timestamp())
            raw_token = _sign_session_payload(user_data)
        else:
            raw_token = secrets.token_urlsafe(32)
    else:
        raw_token = secrets.token_urlsafe(32)
    token_hash = _hash_token(raw_token)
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
    now = datetime.now(timezone.utc).replace(microsecond=0)
    expires = now + timedelta(hours=ttl_hours)
    if settings.is_vercel:
        payload = {"uid": user_id, "purpose": purpose, "exp": int(expires.timestamp())}
        raw_json = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
        body = _b64u_encode(raw_json)
        sig = hmac.new(_signing_key(), body.encode("ascii"), hashlib.sha256).digest()
        raw_token = f"v1t.{body}.{_b64u_encode(sig)}"
    else:
        raw_token = secrets.token_urlsafe(32)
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
    token_str = raw_token.strip()
    token_hash = _hash_token(token_str)
    row = conn.execute(
        """
        SELECT user_id, expires_at, used_at
        FROM auth_tokens
        WHERE token_hash = ? AND purpose = ?
        """,
        (token_hash, purpose),
    ).fetchone()
    if row is None and token_str.startswith("v1t."):
        parts = token_str.split(".")
        if len(parts) == 3:
            _, body, sig_b64 = parts
            expected_sig = _b64u_encode(
                hmac.new(_signing_key(), body.encode("ascii"), hashlib.sha256).digest()
            )
            if hmac.compare_digest(sig_b64, expected_sig):
                try:
                    payload = json.loads(_b64u_decode(body).decode("utf-8"))
                    if (
                        isinstance(payload, dict)
                        and payload.get("purpose") == purpose
                        and float(payload.get("exp", 0)) > datetime.now(timezone.utc).timestamp()
                    ):
                        return int(payload["uid"])
                except Exception:
                    return None
        return None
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


def _ensure_user_from_payload(
    conn: sqlite3.Connection, payload: dict[str, Any]
) -> dict[str, Any] | None:
    email = str(payload.get("email", "")).strip().lower()
    if not email:
        return None
    row = conn.execute(
        """
        SELECT id, name, email, auth_provider, email_verified,
               university, course, semester, default_daily_minutes, created_at
        FROM users WHERE email = ?
        """,
        (email,),
    ).fetchone()
    if row is None:
        conn.execute(
            """
            INSERT OR IGNORE INTO users (
                name, email, password_hash, auth_provider, email_verified,
                university, course, semester, default_daily_minutes, created_at
            ) VALUES (?, ?, '!stateless!', ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(payload.get("name", "Student")),
                email,
                str(payload.get("auth_provider", "password")),
                1 if payload.get("email_verified") else 0,
                str(payload.get("university", "")),
                str(payload.get("course", "")),
                str(payload.get("semester", "")),
                int(payload.get("default_daily_minutes", 180)),
                str(payload.get("created_at") or utc_now_iso()),
            ),
        )
        conn.commit()
        row = conn.execute(
            """
            SELECT id, name, email, auth_provider, email_verified,
                   university, course, semester, default_daily_minutes, created_at
            FROM users WHERE email = ?
            """,
            (email,),
        ).fetchone()
    return serialize_user_row(row) if row is not None else None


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
        payload = _verify_signed_session(raw_token)
        if payload is None:
            return None
        return _ensure_user_from_payload(conn, payload)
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


OTP_TTL_MINUTES = 10
OTP_MAX_ATTEMPTS = 5
OTP_RESEND_COOLDOWN_SECONDS = 60


def _hash_otp(user_id: int, purpose: str, code: str) -> str:
    return hmac.new(
        _signing_key(),
        f"{user_id}:{purpose}:{code.strip()}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def create_email_otp(
    conn: sqlite3.Connection,
    user_id: int,
    email: str,
    purpose: str,
) -> tuple[str, int, str]:
    """
    Creates a hashed 6-digit OTP (10-min expiry, 5 max attempts) with a 60s resend cooldown.
    Returns (raw_code, otp_row_id, signed_challenge_token).
    """
    normalized_email = email.strip().lower()
    now = datetime.now(timezone.utc).replace(microsecond=0)

    latest = conn.execute(
        """
        SELECT id, created_at
        FROM email_otps
        WHERE email = ? AND purpose = ? AND used_at IS NULL
        ORDER BY id DESC
        LIMIT 1
        """,
        (normalized_email, purpose),
    ).fetchone()
    if latest is not None:
        created_at = datetime.fromisoformat(str(latest["created_at"]))
        elapsed = (now - created_at).total_seconds()
        if elapsed < OTP_RESEND_COOLDOWN_SECONDS:
            wait_sec = max(1, int(OTP_RESEND_COOLDOWN_SECONDS - elapsed))
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Please wait {wait_sec}s before requesting another OTP.",
            )

    code = f"{secrets.randbelow(1000000):06d}"
    otp_hash = _hash_otp(user_id, purpose, code)
    expires = now + timedelta(minutes=OTP_TTL_MINUTES)

    conn.execute(
        "UPDATE email_otps SET used_at = ? WHERE user_id = ? AND purpose = ? AND used_at IS NULL",
        (now.isoformat(), user_id, purpose),
    )
    cur = conn.execute(
        """
        INSERT INTO email_otps (user_id, email, purpose, otp_hash, attempts, max_attempts, expires_at, used_at, created_at)
        VALUES (?, ?, ?, ?, 0, ?, ?, NULL, ?)
        """,
        (user_id, normalized_email, purpose, otp_hash, OTP_MAX_ATTEMPTS, expires.isoformat(), now.isoformat()),
    )
    conn.commit()
    otp_id = int(cur.lastrowid)

    challenge = _sign_session_payload(
        {
            "uid": user_id,
            "email": normalized_email,
            "purpose": purpose,
            "otp_hash": otp_hash,
            "exp": int(expires.timestamp()),
        }
    )
    return code, otp_id, challenge


def mark_email_otp_failed_delivery(conn: sqlite3.Connection, otp_id: int) -> None:
    conn.execute("DELETE FROM email_otps WHERE id = ?", (otp_id,))
    conn.commit()


def verify_email_otp(
    conn: sqlite3.Connection,
    email: str,
    code: str,
    purpose: str,
    challenge_token: str | None = None,
) -> int:
    """
    Verifies a 6-digit OTP. Enforces 10-minute expiry, 5 max attempts, and single use.
    Returns the verified user_id on success or raises HTTPException on failure.
    """
    normalized_email = email.strip().lower()
    cleaned_code = code.strip()
    if len(cleaned_code) != 6 or not cleaned_code.isdigit():
        raise HTTPException(status_code=400, detail="Please enter the 6-digit OTP code.")

    now = datetime.now(timezone.utc)
    row = conn.execute(
        """
        SELECT id, user_id, otp_hash, attempts, max_attempts, expires_at, used_at
        FROM email_otps
        WHERE email = ? AND purpose = ? AND used_at IS NULL
        ORDER BY id DESC
        LIMIT 1
        """,
        (normalized_email, purpose),
    ).fetchone()

    if row is None and challenge_token and settings.is_vercel:
        payload = _verify_signed_session(challenge_token)
        if (
            payload is not None
            and payload.get("email") == normalized_email
            and payload.get("purpose") == purpose
        ):
            uid = int(payload["uid"])
            expected_hash = str(payload["otp_hash"])
            # Ensure replay protection on this instance if already marked used
            replay = conn.execute(
                "SELECT id FROM email_otps WHERE otp_hash = ? AND used_at IS NOT NULL",
                (expected_hash,),
            ).fetchone()
            if replay is not None:
                raise HTTPException(status_code=400, detail="This OTP has already been used. Please request a new code.")
            if not hmac.compare_digest(_hash_otp(uid, purpose, cleaned_code), expected_hash):
                raise HTTPException(status_code=400, detail="Invalid OTP code.")
            conn.execute(
                """
                INSERT INTO email_otps (user_id, email, purpose, otp_hash, attempts, max_attempts, expires_at, used_at, created_at)
                VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?)
                """,
                (uid, normalized_email, purpose, expected_hash, OTP_MAX_ATTEMPTS, now.isoformat(), now.isoformat(), now.isoformat()),
            )
            conn.commit()
            return uid

    if row is None:
        raise HTTPException(status_code=400, detail="No active OTP found. Please request a new code.")

    expires_at = datetime.fromisoformat(str(row["expires_at"]))
    if expires_at <= now:
        conn.execute("UPDATE email_otps SET used_at = ? WHERE id = ?", (now.isoformat(), int(row["id"])))
        conn.commit()
        raise HTTPException(status_code=400, detail="OTP has expired. Please request a new code.")

    attempts = int(row["attempts"])
    max_attempts = int(row["max_attempts"])
    if attempts >= max_attempts:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many failed OTP attempts. Please request a new code.",
        )

    uid = int(row["user_id"])
    expected_hash = str(row["otp_hash"])
    if not hmac.compare_digest(_hash_otp(uid, purpose, cleaned_code), expected_hash):
        next_attempts = attempts + 1
        conn.execute(
            "UPDATE email_otps SET attempts = ? WHERE id = ?",
            (next_attempts, int(row["id"])),
        )
        conn.commit()
        remaining = max(0, max_attempts - next_attempts)
        if remaining == 0:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many failed OTP attempts. Please request a new code.",
            )
        raise HTTPException(
            status_code=400,
            detail=f"Invalid OTP code. {remaining} attempt(s) remaining.",
        )

    conn.execute(
        "UPDATE email_otps SET used_at = ? WHERE id = ?",
        (now.isoformat(), int(row["id"])),
    )
    conn.commit()
    return uid
