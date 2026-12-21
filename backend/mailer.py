from __future__ import annotations

import smtplib
from email.message import EmailMessage

try:
    from backend.config import settings
except ModuleNotFoundError:
    from config import settings


def send_auth_email(
    *,
    to_email: str,
    subject: str,
    body_text: str,
    action_url: str,
) -> dict[str, str | bool]:
    """
    Sends an email via SMTP when configured; otherwise logs the link to stdout
    and returns a local-development preview URL so verification and password recovery
    can be tested immediately without external SMTP credentials.
    """
    if settings.smtp_enabled:
        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = settings.smtp_from
        msg["To"] = to_email
        msg.set_content(f"{body_text}\n\n{action_url}\n")

        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as smtp:
            if settings.smtp_use_tls:
                smtp.starttls()
            if settings.smtp_user:
                smtp.login(settings.smtp_user, settings.smtp_password)
            smtp.send_message(msg)
        return {"delivered": True, "mode": "smtp", "dev_preview_url": ""}

    print(f"[StudyQuest Dev Email] To: {to_email} | {subject}\n  Link: {action_url}", flush=True)
    return {"delivered": False, "mode": "dev_log", "dev_preview_url": action_url}
