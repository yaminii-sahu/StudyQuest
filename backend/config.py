from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent
ROOT_DIR = BASE_DIR.parent

load_dotenv(BASE_DIR / ".env")


class Settings:
    def __init__(self) -> None:
        is_vercel = bool(
            os.getenv("VERCEL")
            or os.getenv("VERCEL_ENV")
            or str(BASE_DIR).startswith("/var/task")
        )
        self.is_vercel: bool = is_vercel
        default_db = (
            "/tmp/studyquest.db"
            if is_vercel
            else str(BASE_DIR / "data" / "studyquest.db")
        )
        configured_db = os.getenv("STUDYQUEST_DB_PATH", "").strip()
        if is_vercel and configured_db and not configured_db.startswith("/tmp/"):
            configured_db = ""
        self.db_path: str = configured_db or default_db
        self.port: int = int(os.getenv("STUDYQUEST_PORT", "3005"))
        vercel_url = os.getenv("VERCEL_URL", "").strip()
        default_base_url = (
            f"https://{vercel_url}" if vercel_url else f"http://localhost:{self.port}"
        )
        self.app_base_url: str = os.getenv("APP_BASE_URL", default_base_url).rstrip("/")
        self.session_cookie_name: str = os.getenv(
            "STUDYQUEST_SESSION_COOKIE", "sq_session"
        )
        self.session_ttl_hours: int = int(
            os.getenv("STUDYQUEST_SESSION_TTL_HOURS", "168")
        )
        self.cookie_secure: bool = (
            os.getenv("STUDYQUEST_COOKIE_SECURE", "false").lower() == "true"
        )
        self.session_secret: str = (
            os.getenv("STUDYQUEST_SESSION_SECRET", "").strip()
            or os.getenv("GEMINI_API_KEY", "").strip()
            or "studyquest-local-dev-secret"
        )

        # Google OAuth 2.0
        self.google_client_id: str = os.getenv("GOOGLE_CLIENT_ID", "").strip()
        self.google_client_secret: str = os.getenv("GOOGLE_CLIENT_SECRET", "").strip()
        self.google_redirect_uri: str = os.getenv(
            "GOOGLE_REDIRECT_URI",
            f"{self.app_base_url}/api/auth/google/callback",
        ).strip()
        self.firebase_web_api_key: str = os.getenv(
            "FIREBASE_WEB_API_KEY", "AIzaSyAKYo79VWbpl-U6six5UXPNTQXhdHkObs4"
        ).strip()

        # Optional SMTP for verification & password-reset emails
        self.smtp_host: str = os.getenv("SMTP_HOST", "").strip()
        self.smtp_port: int = int(os.getenv("SMTP_PORT", "587"))
        self.smtp_user: str = os.getenv("SMTP_USER", "").strip()
        self.smtp_password: str = os.getenv("SMTP_PASSWORD", "").strip()
        self.smtp_from: str = os.getenv("SMTP_FROM", "StudyQuest <no-reply@studyquest.local>").strip()
        self.smtp_use_tls: bool = os.getenv("SMTP_USE_TLS", "true").lower() == "true"

        # AI Provider: "auto" (uses Gemini when GEMINI_API_KEY is set, else Ollama), "gemini", or "ollama"
        self.ai_provider: str = os.getenv("AI_PROVIDER", "auto").strip().lstrip("\ufeff").lower()

        # Google Gemini API (backend-only — never exposed to frontend)
        self.gemini_api_key: str = os.getenv("GEMINI_API_KEY", "").strip().lstrip("\ufeff")
        self.gemini_model: str = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip().lstrip("\ufeff")
        self.gemini_timeout_seconds: float = float(
            os.getenv("GEMINI_TIMEOUT_SECONDS", "60")
        )

        # Local Ollama AI
        self.ollama_base_url: str = os.getenv(
            "OLLAMA_BASE_URL", "http://127.0.0.1:11434"
        ).rstrip("/")
        self.ollama_model: str = os.getenv("OLLAMA_MODEL", "qwen2.5:7b")
        self.ollama_timeout_seconds: float = float(
            os.getenv("OLLAMA_TIMEOUT_SECONDS", "60")
        )

        raw_origins = os.getenv(
            "STUDYQUEST_CORS_ORIGINS",
            ",".join(
                [
                    "http://localhost:5173",
                    "http://127.0.0.1:5173",
                    "http://localhost:3005",
                    "http://127.0.0.1:3005",
                    "http://localhost",
                    "https://localhost",
                    "capacitor://localhost",
                    "tauri://localhost",
                    "http://tauri.localhost",
                    "https://tauri.localhost",
                ]
            ),
        )
        self.cors_origins: list[str] = [
            o.strip() for o in raw_origins.split(",") if o.strip()
        ]
        self.client_dist: Path = ROOT_DIR / "client" / "dist"

    @property
    def google_oauth_enabled(self) -> bool:
        return bool(self.google_client_id and self.google_client_secret)

    @property
    def smtp_enabled(self) -> bool:
        return bool(self.smtp_host)


settings = Settings()
