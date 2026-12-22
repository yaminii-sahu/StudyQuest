from __future__ import annotations

import smtplib
from email.message import EmailMessage

try:
    from backend.config import settings
except ModuleNotFoundError:
    from config import settings


class EmailDeliveryError(RuntimeError):
    """Raised when real email delivery fails or SMTP is not configured."""


def send_auth_email(
    *,
    to_email: str,
    subject: str,
    body_text: str,
    action_url: str,
) -> dict[str, str | bool]:
    """
    Sends an email via SMTP when configured; otherwise logs the link to stdout
    for legacy verification/reset link flows.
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


def send_otp_email(*, to_email: str, code: str, purpose: str) -> None:
    """
    Sends a real 6-digit OTP email via configured SMTP (e.g., Gmail SMTP).
    Raises EmailDeliveryError if SMTP is unconfigured or delivery fails.
    """
    if not settings.smtp_host or not settings.smtp_user or not settings.smtp_password:
        raise EmailDeliveryError(
            "Email delivery is not configured on the server. "
            "Set SMTP_HOST, SMTP_PORT, SMTP_USER, and SMTP_PASSWORD (e.g. Gmail App Password)."
        )

    is_reset = purpose == "reset_password"
    subject = (
        "StudyQuest Password Reset Code"
        if is_reset
        else "Your StudyQuest Sign-In Verification Code"
    )
    action_desc = "reset your StudyQuest password" if is_reset else "complete signing in to StudyQuest"
    sender = settings.smtp_from if "no-reply@studyquest.local" not in settings.smtp_from else f"StudyQuest <{settings.smtp_user}>"

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = sender
    msg["To"] = to_email
    msg.set_content(
        f"Your 6-digit StudyQuest verification code is:\n\n"
        f"    {code}\n\n"
        f"Use this code to {action_desc}.\n"
        f"This code expires in 10 minutes and can only be used once.\n\n"
        f"If you did not request this, you can safely ignore this email.\n"
    )

    try:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as smtp:
            if settings.smtp_use_tls:
                smtp.starttls()
            smtp.login(settings.smtp_user, settings.smtp_password)
            smtp.send_message(msg)
    except smtplib.SMTPAuthenticationError as exc:
        raise EmailDeliveryError(
            "SMTP authentication failed. Check SMTP_USER and your Gmail App Password."
        ) from exc
    except Exception as exc:
        raise EmailDeliveryError(f"Failed to send verification email: {exc}") from exc
