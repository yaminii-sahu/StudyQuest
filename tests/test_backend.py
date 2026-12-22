from __future__ import annotations

from pathlib import Path
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from backend.extractor import chunk_pages_with_overlap, parse_marking_scheme_text, parse_syllabus_preview
from backend.main import create_app
from backend.ollama_client import (
    OllamaUnavailableError,
    merge_parsed_syllabi,
    validate_parsed_syllabus,
    validate_quiz_questions,
)
from backend.scheduler import generate_schedule


@pytest.fixture()
def client(tmp_path: Path):
    db_file = str(tmp_path / "test_studyquest.db")
    app = create_app(db_file)
    return TestClient(app)


def _signup(client: TestClient, name: str, email: str, password: str = "StudyPass123!", load_sample: bool = False):
    return client.post(
        "/api/auth/signup",
        json={
            "name": name,
            "email": email,
            "password": password,
            "university": "Test Uni",
            "course": "CS",
            "semester": "Sem 3",
            "load_sample": load_sample,
        },
    )


def test_auth_signup_signin_signout_and_protection(client: TestClient):
    # Unauthenticated requests are blocked
    assert client.get("/api/subjects").status_code == 401
    assert client.get("/api/auth/me").status_code == 401

    # Sign up
    r = _signup(client, "Aarav", "aarav@example.edu")
    assert r.status_code == 201
    assert r.json()["user"]["email"] == "aarav@example.edu"

    # Duplicate email rejected
    dup = _signup(client, "Aarav2", "aarav@example.edu")
    assert dup.status_code == 409

    # Authenticated access works
    assert client.get("/api/auth/me").status_code == 200
    assert client.get("/api/subjects").status_code == 200

    # Sign out clears session
    assert client.post("/api/auth/signout").status_code == 200
    assert client.get("/api/auth/me").status_code == 401

    # Wrong password rejected
    bad = client.post("/api/auth/signin", json={"email": "aarav@example.edu", "password": "wrong"})
    assert bad.status_code == 401

    # Valid sign in sends 6-digit OTP and does NOT log user in until verified
    sent_otps: list[str] = []

    def fake_send_otp(*, to_email: str, code: str, purpose: str) -> None:
        sent_otps.append(code)

    with patch("backend.main.send_otp_email", side_effect=fake_send_otp):
        ok = client.post("/api/auth/signin", json={"email": "  AARAV@example.edu ", "password": "StudyPass123!"})
    assert ok.status_code == 200
    assert ok.json()["otp_required"] is True
    assert client.get("/api/auth/me").status_code == 401  # Not logged in yet!

    # Verify OTP logs user in and marks email verified
    verified = client.post(
        "/api/auth/signin/verify-otp",
        json={"email": "aarav@example.edu", "otp": sent_otps[-1]},
    )
    assert verified.status_code == 200
    assert verified.json()["user"]["email_verified"] is True
    assert client.get("/api/auth/me").status_code == 200


def test_account_isolation_between_students(tmp_path: Path):
    db_file = str(tmp_path / "isolation.db")
    app = create_app(db_file)
    alice = TestClient(app)
    bob = TestClient(app)

    assert _signup(alice, "Alice", "alice@example.edu", load_sample=False).status_code == 201
    assert _signup(bob, "Bob", "bob@example.edu", load_sample=False).status_code == 201

    # Alice creates a subject and chapter
    subj = alice.post(
        "/api/subjects",
        json={"name": "Alice Secret Math", "exam_date": "2026-12-30", "daily_study_limit": 90},
    )
    assert subj.status_code == 201
    sid = subj.json()["id"]

    ch = alice.post(
        "/api/chapters",
        json={"subject_id": sid, "title": "Private Proofs", "estimated_minutes": 60, "difficulty": 3},
    )
    assert ch.status_code == 201
    cid = ch.json()["id"]

    # Bob sees zero subjects and cannot read/edit/delete Alice's data
    assert bob.get("/api/subjects").json() == []
    assert bob.patch(f"/api/subjects/{sid}", json={"name": "Hacked"}).status_code == 404
    assert bob.delete(f"/api/subjects/{sid}").status_code == 404
    assert bob.get(f"/api/chapters/{cid}").status_code == 404
    assert bob.get(f"/api/chapters/{cid}/notes").status_code == 404
    assert bob.get(f"/api/chapters/{cid}/chat").status_code == 404
    assert bob.get(f"/api/chapters/{cid}/quizzes").status_code == 404


def test_syllabus_preview_marking_scheme_enforcement_and_save(client: TestClient):
    _signup(client, "Diya", "diya@example.edu", load_sample=False)
    subj = client.post(
        "/api/subjects",
        json={"name": "Databases", "university": "NU", "course": "B.Tech", "semester": "4", "exam_date": "2027-01-20"},
    )
    sid = subj.json()["id"]

    raw = """
    Unit 1: Relational Model
    1. Keys and Constraints
    2. Relational Algebra
    Unit 2: Normalization
    1. Functional Dependencies
    2. BCNF and 3NF
    """
    prev = client.post("/api/syllabus/preview", json={"raw_text": raw})
    assert prev.status_code == 200
    units = prev.json()["units"]
    assert len(units) == 2
    assert len(units[0]["chapters"]) == 2
    assert len(units[1]["chapters"]) == 2

    saved = client.post(
        f"/api/subjects/{sid}/syllabus/save",
        json={"raw_text": raw, "units": units, "replace_existing": True},
    )
    assert saved.status_code == 200
    assert len(saved.json()["chapters"]) == 4
    first_cid = saved.json()["chapters"][0]["id"]

    # Generating notes WITHOUT marking scheme MUST be refused with 400
    no_scheme = client.post(f"/api/chapters/{first_cid}/notes/generate")
    assert no_scheme.status_code == 400
    assert "marking scheme" in no_scheme.json()["detail"].lower()

    # Upload/save marking scheme
    parsed_scheme = parse_marking_scheme_text("Short Answer: 1 mark x 10\nAnalytical: 4 marks x 5\nEssay: 8 marks x 2")
    assert [e["marks_per_question"] for e in parsed_scheme] == [1, 4, 8]
    ms = client.put(f"/api/subjects/{sid}/marking-scheme", json={"entries": parsed_scheme})
    assert ms.status_code == 200
    assert len(ms.json()["marking_scheme"]) == 3


def test_scheduler_respects_daily_limit_and_exam_day_and_backlog():
    chapters = [
        {
            "id": 1,
            "subject_id": 1,
            "title": "Math",
            "subject_name": "Math",
            "exam_date": "2026-10-16",
            "remaining_minutes": 90,
            "difficulty": 2,
            "status": "todo",
        },
        {
            "id": 2,
            "subject_id": 2,
            "title": "Physics",
            "subject_name": "Physics",
            "exam_date": "2026-10-17",
            "remaining_minutes": 60,
            "difficulty": 2,
            "status": "todo",
        },
    ]
    res = generate_schedule(from_date="2026-10-12", default_daily_minutes=60, chapters=chapters)
    assert res["backlog"] == []
    assert [(a["date"], a["subject_name"], a["minutes"]) for a in res["allocations"]] == [
        ("2026-10-12", "Math", 60),
        ("2026-10-13", "Math", 30),
        ("2026-10-13", "Physics", 30),
        ("2026-10-14", "Physics", 30),
    ]
    assert all(d["allocated"] <= d["capacity"] for d in res["days"])

    # Insufficient capacity produces visible backlog
    tight = generate_schedule(from_date="2026-10-15", default_daily_minutes=40, chapters=chapters)
    assert len(tight["backlog"]) > 0
    assert any(b["reason"] == "insufficient_capacity" for b in tight["backlog"])


def test_quiz_validation_rejects_bad_questions():
    valid = validate_quiz_questions(
        [
            {
                "question": "What is the time complexity of binary search?",
                "options": ["O(1)", "O(log n)", "O(n)", "O(n log n)"],
                "correct_index": 1,
                "explanation": "Binary search halves the search space each iteration.",
                "topic": "Searching",
            }
        ]
    )
    assert len(valid) == 1

    with pytest.raises(ValueError):
        validate_quiz_questions([{"question": "Too few opts", "options": ["A", "B"], "correct_index": 0, "explanation": "Because."}])

    with pytest.raises(ValueError):
        validate_quiz_questions(
            [
                {
                    "question": "Duplicate options test?",
                    "options": ["Same", "same", "C", "D"],
                    "correct_index": 0,
                    "explanation": "Invalid options.",
                }
            ]
        )


def test_ollama_unavailable_returns_clear_503_message(client: TestClient):
    _signup(client, "Kabir", "kabir@example.edu", load_sample=True)
    subjects = client.get("/api/subjects").json()
    cid = subjects[0]["chapters"][0]["id"]

    with patch("backend.main.ask_doubt_assistant", side_effect=OllamaUnavailableError("Ollama is offline. Run `ollama serve`.")):
        resp = client.post(f"/api/chapters/{cid}/chat", json={"question": "Explain eigenvalues"})
        assert resp.status_code == 503
        assert "ollama" in resp.json()["detail"].lower()

    with patch("backend.main.generate_chapter_quiz", side_effect=OllamaUnavailableError("Model not pulled.")):
        qresp = client.post(f"/api/chapters/{cid}/quizzes/generate", json={"num_questions": 3})
        assert qresp.status_code == 503
        assert "model" in qresp.json()["detail"].lower()


def test_full_quiz_submission_and_revision_flag(client: TestClient):
    _signup(client, "Meera", "meera@example.edu", load_sample=True)
    subjects = client.get("/api/subjects").json()
    cid = subjects[0]["chapters"][0]["id"]

    mock_questions = [
        {
            "id": 1,
            "question": "Which equation defines eigenvalues of matrix A?",
            "options": ["det(A - λI) = 0", "det(A + I) = 1", "A = 0", "trace(A) = 0"],
            "correct_index": 0,
            "explanation": "Eigenvalues satisfy det(A - λI) = 0.",
            "topic": "Characteristic Polynomial",
        },
        {
            "id": 2,
            "question": "An eigenvector must be which of the following?",
            "options": ["Zero vector", "Non-zero vector", "Unit scalar", "Symmetric matrix"],
            "correct_index": 1,
            "explanation": "Eigenvectors are non-zero vectors by definition.",
            "topic": "Eigenvectors",
        },
    ]

    with patch("backend.main.generate_chapter_quiz", return_value=mock_questions):
        created = client.post(f"/api/chapters/{cid}/quizzes/generate", json={"num_questions": 2})
        assert created.status_code == 201
        attempt_id = created.json()["id"]

    # Submit 1/2 (50% < 70%) -> flagged as needs_revision
    sub = client.post(f"/api/quizzes/{attempt_id}/submit", json={"answers": [0, 0]})
    assert sub.status_code == 200
    assert sub.json()["score"] == 1
    assert sub.json()["needs_revision"] is True
    assert "Eigenvectors" in sub.json()["weak_topics"]

    prog = client.get("/api/progress").json()
    assert len(prog["needs_revision"]) == 1


def test_personal_email_verification_and_forgot_reset_password(client: TestClient):
    # Sign up with personal Gmail address (no university email required)
    r = client.post(
        "/api/auth/signup",
        json={
            "name": "Riya",
            "email": "riya.student@gmail.com",
            "password": "OldPassword123!",
            "load_sample": False,
        },
    )
    assert r.status_code == 201
    data = r.json()
    assert data["user"]["email_verified"] is False
    verify_url = data["verification"]["dev_preview_url"]
    assert "verify_token=" in verify_url
    verify_token = verify_url.split("verify_token=")[1]

    # Verify email using token
    v = client.post("/api/auth/verify-email", json={"token": verify_token})
    assert v.status_code == 200
    assert client.get("/api/auth/me").json()["user"]["email_verified"] is True

    # Token cannot be reused
    assert client.post("/api/auth/verify-email", json={"token": verify_token}).status_code == 400

    # Forgot password (returns generic message even for unknown email when SMTP is configured)
    sent_reset_otps: list[str] = []

    def fake_send_otp(*, to_email: str, code: str, purpose: str) -> None:
        sent_reset_otps.append(code)

    with patch("backend.main.send_otp_email", side_effect=fake_send_otp):
        from backend.config import settings
        with patch.object(settings, "smtp_host", "smtp.gmail.com"), \
             patch.object(settings, "smtp_user", "test@gmail.com"), \
             patch.object(settings, "smtp_password", "app-pass"):
            unknown = client.post("/api/auth/forgot-password", json={"email": "nobody@gmail.com"})
            assert unknown.status_code == 200
            assert len(sent_reset_otps) == 0

            fp = client.post("/api/auth/forgot-password", json={"email": "riya.student@gmail.com"})
            assert fp.status_code == 200
            assert fp.json()["otp_sent"] is True
            assert len(sent_reset_otps) == 1

    # Reset password via OTP invalidates existing sessions
    rp = client.post(
        "/api/auth/reset-password-otp",
        json={
            "email": "riya.student@gmail.com",
            "otp": sent_reset_otps[0],
            "new_password": "NewPassword456!",
        },
    )
    assert rp.status_code == 200
    assert client.get("/api/auth/me").status_code == 401

    # Old password fails; new password triggers OTP
    assert client.post("/api/auth/signin", json={"email": "riya.student@gmail.com", "password": "OldPassword123!"}).status_code == 401
    with patch("backend.main.send_otp_email", side_effect=fake_send_otp):
        s_ok = client.post("/api/auth/signin", json={"email": "riya.student@gmail.com", "password": "NewPassword456!"})
    assert s_ok.status_code == 200
    assert s_ok.json()["otp_required"] is True


def test_google_oauth_unconfigured_reports_clear_status(client: TestClient):
    providers = client.get("/api/auth/providers")
    assert providers.status_code == 200
    assert providers.json()["google_enabled"] is False
    assert "GOOGLE_CLIENT_ID" in providers.json()["google_message"]

    start = client.get("/api/auth/google/start", follow_redirects=False)
    assert start.status_code == 503
    assert "google" in start.json()["detail"].lower()


def test_onboarding_pdf_upload_error_handling_and_isolation(tmp_path: Path):
    db_file = str(tmp_path / "onboarding.db")
    app = create_app(db_file)
    alice = TestClient(app)
    bob = TestClient(app)

    assert _signup(alice, "Alice", "alice.onboard@gmail.com", load_sample=False).status_code == 201
    assert _signup(bob, "Bob", "bob.onboard@gmail.com", load_sample=False).status_code == 201

    # Unreadable/invalid PDF is rejected clearly (never silently saved)
    bad_pdf = alice.post(
        "/api/syllabus/upload-preview",
        files={"file": ("broken.pdf", b"NOT_A_REAL_PDF_FILE", "application/pdf")},
    )
    assert bad_pdf.status_code == 400
    assert "pdf" in bad_pdf.json()["detail"].lower()

    # Completely empty subjects list cannot be saved
    empty_save = alice.post(
        "/api/syllabus/onboarding/save",
        json={
            "default_daily_minutes": 120,
            "subjects": [],
        },
    )
    assert empty_save.status_code == 422

    # Upload readable multi-subject syllabus file with AI parser mocked on backend
    syllabus_bytes = (
        "--- Page 1 ---\n"
        "CS301 Operating Systems\n"
        "Unit 1: Processes & Threads\n"
        "1. Process Scheduling Algorithms\n"
        "2. Deadlocks and Bankers Algorithm\n"
        "--- Page 2 ---\n"
        "CS302 Computer Networks\n"
        "Unit 1: OSI & TCP/IP\n"
        "TCP congestion control\n"
        "Short Answer: 2 marks x 5\n"
        "Long Essay: 10 marks x 2\n"
    ).encode("utf-8")

    mocked_ai_result = {
        "subjects": [
            {
                "name": "Operating Systems",
                "subject_code": "CS301",
                "source_pages": [1],
                "ambiguous": False,
                "ambiguity_reason": "",
                "units": [
                    {
                        "number": "1",
                        "title": "Processes & Threads",
                        "source_pages": [1],
                        "ambiguous": False,
                        "ambiguity_reason": "",
                        "chapters": [
                            {
                                "title": "Process Scheduling Algorithms",
                                "source_pages": [1],
                                "ambiguous": False,
                                "ambiguity_reason": "",
                                "topics": [
                                    {"title": "FCFS and Round Robin", "source_pages": [1], "ambiguous": False}
                                ],
                            }
                        ],
                        "topics": [],
                    }
                ],
            },
            {
                "name": "Computer Networks",
                "subject_code": "CS302",
                "source_pages": [2],
                "ambiguous": True,
                "ambiguity_reason": "No explicit chapter headings",
                "units": [
                    {
                        "number": "1",
                        "title": "OSI & TCP/IP",
                        "source_pages": [2],
                        "ambiguous": False,
                        "ambiguity_reason": "",
                        "chapters": [],
                        "topics": [
                            {"title": "TCP congestion control", "source_pages": [2], "ambiguous": False}
                        ],
                    }
                ],
            },
        ],
        "marking_scheme": [
            {"question_type": "Short Answer", "marks_per_question": 2, "question_count": 5},
            {"question_type": "Long Essay", "marks_per_question": 10, "question_count": 2},
        ],
        "exam_pattern_notes": "",
    }

    with patch("backend.main.parse_syllabus_pages_with_ai", return_value=mocked_ai_result):
        prev = alice.post(
            "/api/syllabus/upload-preview",
            files={"file": ("multi_subject.txt", syllabus_bytes, "text/plain")},
        )
    assert prev.status_code == 200
    p = prev.json()
    assert p["page_count"] == 2
    assert len(p["subjects"]) == 2
    assert p["subjects"][0]["subject_code"] == "CS301"
    assert p["subjects"][1]["units"][0]["topics"][0]["title"] == "TCP congestion control"
    assert [m["marks_per_question"] for m in p["marking_scheme"]] == [2, 10]

    # Confirm and save both subjects (including direct unit topics without chapters)
    saved = alice.post(
        "/api/syllabus/onboarding/save",
        json={
            "university": "State University",
            "course": "B.Tech CS",
            "semester": "5",
            "default_daily_minutes": 120,
            "subjects": [
                {
                    "name": s["name"],
                    "subject_code": s["subject_code"],
                    "source_pages": s["source_pages"],
                    "exam_date": "2027-02-01",
                    "raw_text": p["raw_text"],
                    "marking_scheme": p["marking_scheme"],
                    "units": s["units"],
                }
                for s in p["subjects"]
            ],
        },
    )
    assert saved.status_code == 201
    assert saved.json()["subjects_created"] == 2
    assert saved.json()["chapters_created"] == 2
    assert saved.json()["topics_created"] == 2
    assert saved.json()["allocations_created"] > 0

    # Alice has her subjects and plan; Bob CANNOT see any of Alice's syllabus
    alice_subjects = alice.get("/api/subjects").json()
    assert len(alice_subjects) == 2
    alice_sid = alice_subjects[0]["id"]
    assert bob.get("/api/subjects").json() == []
    assert bob.patch(f"/api/subjects/{alice_sid}", json={"name": "Nope"}).status_code == 404
    assert bob.delete(f"/api/subjects/{alice_sid}").status_code == 404

    # Alice can remove her current syllabus cleanly without affecting Bob
    rem = alice.delete("/api/syllabus/current")
    assert rem.status_code == 200
    assert alice.get("/api/subjects").json() == []


def test_long_pdf_overlapping_chunk_merge_and_validation():
    pages = [{"page": i, "text": f"Page {i}"} for i in range(1, 8)]
    windows = chunk_pages_with_overlap(pages, chunk_size=4, overlap=1)
    assert [[p["page"] for p in w] for w in windows] == [
        [1, 2, 3, 4],
        [4, 5, 6, 7],
    ]

    c1 = validate_parsed_syllabus(
        {
            "subjects": [
                {
                    "name": "Algorithms",
                    "subject_code": "CS401",
                    "source_pages": [1, 2, 3, 4],
                    "units": [
                        {
                            "number": "1",
                            "title": "Divide & Conquer",
                            "source_pages": [1, 4],
                            "topics": [{"title": "Merge Sort", "source_pages": [4]}],
                        }
                    ],
                }
            ]
        },
        [1, 2, 3, 4],
    )
    c2 = validate_parsed_syllabus(
        {
            "subjects": [
                {
                    "name": "Algorithms",
                    "source_pages": [4, 5],
                    "subject_code": "CS401",
                    "units": [
                        {
                            "number": "1",
                            "title": "Divide & Conquer",
                            "source_pages": [4, 5],
                            "topics": [
                                {"title": "Merge Sort", "source_pages": [4]},
                                {"title": "Quick Sort", "source_pages": [5]},
                            ],
                        }
                    ],
                }
            ]
        },
        [4, 5, 6, 7],
    )
    merged = merge_parsed_syllabi([c1, c2])
    assert len(merged["subjects"]) == 1
    assert merged["subjects"][0]["source_pages"] == [1, 2, 3, 4, 5]
    unit_topics = merged["subjects"][0]["units"][0]["topics"]
    assert [t["title"] for t in unit_topics] == ["Merge Sort", "Quick Sort"]


def test_gemini_status_and_chat_routing(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    from backend.config import settings
    from backend import ollama_client

    monkeypatch.setattr(settings, "ai_provider", "gemini")
    monkeypatch.setattr(settings, "gemini_api_key", "")
    st_missing = client.get("/api/ai/status").json()
    assert st_missing["available"] is False
    assert st_missing["provider"] == "gemini"
    assert "GEMINI_API_KEY" in st_missing["message"]

    monkeypatch.setattr(settings, "gemini_api_key", "test-key-123")
    st_ok = client.get("/api/ai/status").json()
    assert st_ok["available"] is True
    assert st_ok["provider"] == "gemini"

    with patch.object(ollama_client, "_chat_gemini", return_value='{"answer": "Hello from Gemini", "source_passage": "p.1", "supported": true}') as mock_gem:
        out = ollama_client._chat_ollama([{"role": "user", "content": "Hi"}], json_mode=True)
        assert "Gemini" in out
        mock_gem.assert_called_once()


def test_pasted_text_and_image_upload_preview(client: TestClient):
    _signup(client, "Nina", "nina@gmail.com", load_sample=False)

    # Pasted text extraction works locally even without AI
    tp = client.post(
        "/api/syllabus/text-preview",
        json={"raw_text": "Subject: Physics\nUnit 1: Optics\n1. Wave Interference\n2. Diffraction"},
    )
    assert tp.status_code == 200
    assert tp.json()["subjects"][0]["name"] == "Physics"

    # Image upload calls image parser cleanly
    mocked_img = {
        "subjects": [
            {
                "name": "Chemistry",
                "subject_code": "CH101",
                "source_pages": [1],
                "ambiguous": False,
                "ambiguity_reason": "",
                "units": [
                    {
                        "number": "1",
                        "title": "Atomic Structure",
                        "source_pages": [1],
                        "ambiguous": False,
                        "ambiguity_reason": "",
                        "chapters": [],
                        "topics": [{"title": "Bohr Model", "source_pages": [1], "ambiguous": False}],
                    }
                ],
            }
        ],
        "marking_scheme": [],
        "exam_pattern_notes": "",
    }
    with patch("backend.main.parse_syllabus_image_with_ai", return_value=mocked_img):
        img_resp = client.post(
            "/api/syllabus/upload-preview",
            files={"file": ("notes.png", b"\x89PNG\r\n\x1a\nfake", "image/png")},
        )
    assert img_resp.status_code == 200
    assert img_resp.json()["subjects"][0]["name"] == "Chemistry"


def test_vercel_stateless_session_survives_across_instances(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    from backend.config import settings

    monkeypatch.setattr(settings, "is_vercel", True)
    monkeypatch.setattr(settings, "session_secret", "test-vercel-secret")

    app1 = create_app(db_path=str(tmp_path / "instance1.db"))
    c1 = TestClient(app1)
    signup = c1.post(
        "/api/auth/signup",
        json={
            "name": "Vercel Student",
            "email": "vercel.student@example.com",
            "password": "Password123!",
        },
    )
    assert signup.status_code == 201
    cookie_val = c1.cookies.get(settings.session_cookie_name)
    assert cookie_val and cookie_val.startswith("v1.")

    # Simulate a second serverless instance with a fresh /tmp SQLite DB
    app2 = create_app(db_path=str(tmp_path / "instance2.db"))
    c2 = TestClient(app2)
    c2.cookies.set(settings.session_cookie_name, cookie_val)

    me = c2.get("/api/auth/me")
    assert me.status_code == 200
    assert me.json()["user"]["email"] == "vercel.student@example.com"

    subjects = c2.get("/api/subjects")
    assert subjects.status_code == 200
    assert subjects.json() == []


def test_signin_otp_limits_expiry_resend_and_smtp_error(tmp_path: Path):
    from datetime import datetime, timedelta, timezone
    from backend.db import connect

    db_file = str(tmp_path / "otp_tests.db")
    app = create_app(db_path=db_file)
    c = TestClient(app)

    r = _signup(c, "OTP Student", "otp.user@gmail.com")
    assert r.status_code == 201
    c.post("/api/auth/signout")

    # 1. Missing SMTP configuration returns a clear 503 error (no fake/console-only OTP)
    no_smtp = c.post("/api/auth/signin", json={"email": "otp.user@gmail.com", "password": "StudyPass123!"})
    assert no_smtp.status_code == 503
    assert "SMTP" in no_smtp.json()["detail"]

    # 2. Valid sign-in sends OTP, enforces 60s resend cooldown, and 5 wrong attempts lock out
    codes: list[str] = []

    def fake_send(*, to_email: str, code: str, purpose: str) -> None:
        codes.append(code)

    with patch("backend.main.send_otp_email", side_effect=fake_send):
        s1 = c.post("/api/auth/signin", json={"email": "otp.user@gmail.com", "password": "StudyPass123!"})
        assert s1.status_code == 200
        assert len(codes) == 1

        # Resend within 60s is blocked with 429
        resend_early = c.post("/api/auth/signin/resend-otp", json={"email": "otp.user@gmail.com", "password": "StudyPass123!"})
        assert resend_early.status_code == 429

    # 5 wrong OTP attempts lock out
    wrong_code = "000000" if codes[0] != "000000" else "999999"
    for i in range(4):
        w = c.post("/api/auth/signin/verify-otp", json={"email": "otp.user@gmail.com", "otp": wrong_code})
        assert w.status_code == 400
    w5 = c.post("/api/auth/signin/verify-otp", json={"email": "otp.user@gmail.com", "otp": wrong_code})
    assert w5.status_code == 429

    # Even the real code is now rejected after 5 failed attempts
    after_lock = c.post("/api/auth/signin/verify-otp", json={"email": "otp.user@gmail.com", "otp": codes[0]})
    assert after_lock.status_code == 429

    # 3. After 60s cooldown, resend succeeds; expired OTP is rejected
    conn = connect(db_file)
    old_ts = (datetime.now(timezone.utc) - timedelta(seconds=65)).replace(microsecond=0).isoformat()
    conn.execute("UPDATE email_otps SET created_at = ?", (old_ts,))
    conn.commit()

    with patch("backend.main.send_otp_email", side_effect=fake_send):
        resend_ok = c.post("/api/auth/signin/resend-otp", json={"email": "otp.user@gmail.com", "password": "StudyPass123!"})
    assert resend_ok.status_code == 200
    assert len(codes) == 2

    # Force expiry on second OTP
    expired_ts = (datetime.now(timezone.utc) - timedelta(minutes=1)).replace(microsecond=0).isoformat()
    conn.execute("UPDATE email_otps SET expires_at = ? WHERE used_at IS NULL", (expired_ts,))
    conn.commit()
    exp_res = c.post("/api/auth/signin/verify-otp", json={"email": "otp.user@gmail.com", "otp": codes[1]})
    assert exp_res.status_code == 400
    assert "expired" in exp_res.json()["detail"].lower()

    # 4. Fresh OTP works once and cannot be reused
    conn.execute("UPDATE email_otps SET created_at = ?", (old_ts,))
    conn.commit()
    conn.close()
    with patch("backend.main.send_otp_email", side_effect=fake_send):
        resend_ok2 = c.post("/api/auth/signin/resend-otp", json={"email": "otp.user@gmail.com", "password": "StudyPass123!"})
    assert resend_ok2.status_code == 200
    assert len(codes) == 3

    v_ok = c.post("/api/auth/signin/verify-otp", json={"email": "otp.user@gmail.com", "otp": codes[2]})
    assert v_ok.status_code == 200
    assert v_ok.json()["user"]["email_verified"] is True

    # Single use: reusing the same OTP fails
    c.post("/api/auth/signout")
    reuse = c.post("/api/auth/signin/verify-otp", json={"email": "otp.user@gmail.com", "otp": codes[2]})
    assert reuse.status_code == 400


def test_firebase_auth_token_exchange(tmp_path: Path):
    db_file = str(tmp_path / "firebase_auth.db")
    app = create_app(db_path=db_file)
    c = TestClient(app)

    class FakeResp:
        status_code = 200

        def json(self):
            return {
                "users": [
                    {
                        "localId": "fb_uid_123",
                        "email": "fb.student@gmail.com",
                        "emailVerified": True,
                        "displayName": "Firebase Student",
                    }
                ]
            }

    with patch("backend.main.httpx.post", return_value=FakeResp()):
        res = c.post(
            "/api/auth/firebase",
            json={"id_token": "x" * 30, "name": "Firebase Student", "load_sample": False},
        )
    assert res.status_code == 200
    assert res.json()["user"]["email"] == "fb.student@gmail.com"
    assert res.json()["user"]["email_verified"] is True
    assert c.get("/api/auth/me").status_code == 200


def test_onboarding_allows_no_exam_date_and_empty_units_then_update(client: TestClient):
    _signup(client, "NoDate Student", "nodate@example.com")
    save = client.post(
        "/api/syllabus/onboarding/save",
        json={
            "subjects": [
                {
                    "name": "Operating Systems",
                    "exam_date": "",
                    "units": [],
                }
            ]
        },
    )
    assert save.status_code == 201
    subs = client.get("/api/subjects").json()
    sub_id = subs[0]["id"]
    assert subs[0]["exam_date"] == ""

    prog = client.get("/api/progress")
    assert prog.status_code == 200
    # Unscheduled subject with no allocations stays in subjects list, not in progress
    assert prog.json()["subjects"] == []

    upd = client.patch(f"/api/subjects/{sub_id}", json={"exam_date": "2027-02-15"})
    assert upd.status_code == 200
    assert upd.json()["exam_date"] == "2027-02-15"


def test_workspace_restore_across_instances(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    from backend.config import settings

    monkeypatch.setattr(settings, "is_vercel", True)
    monkeypatch.setattr(settings, "session_secret", "test-restore-secret")

    app1 = create_app(db_path=str(tmp_path / "inst_a.db"))
    c1 = TestClient(app1)
    signup = _signup(c1, "Restore Student", "restore@example.com", load_sample=False)
    assert signup.status_code == 201
    cookie_val = c1.cookies.get(settings.session_cookie_name)

    save = c1.post(
        "/api/syllabus/onboarding/save",
        json={
            "subjects": [
                {
                    "name": "Algorithms",
                    "exam_date": "2027-03-01",
                    "units": [
                        {
                            "number": "1",
                            "title": "Divide & Conquer",
                            "chapters": [{"title": "Merge Sort", "estimated_minutes": 60, "difficulty": 2}],
                        }
                    ],
                }
            ]
        },
    )
    assert save.status_code == 201
    subs_from_a = c1.get("/api/subjects").json()
    assert len(subs_from_a) == 1

    # Fresh instance B (empty DB) restores from snapshot
    app2 = create_app(db_path=str(tmp_path / "inst_b.db"))
    c2 = TestClient(app2)
    c2.cookies.set(settings.session_cookie_name, cookie_val)
    assert c2.get("/api/subjects").json() == []

    restored = c2.post(
        "/api/workspace/restore",
        json={"default_daily_minutes": 180, "overrides": [], "subjects": subs_from_a, "recent_sessions": []},
    )
    assert restored.status_code == 200
    assert restored.json()["restored"] is True
    subs_from_b = c2.get("/api/subjects").json()
    assert len(subs_from_b) == 1
    assert subs_from_b[0]["name"] == "Algorithms"
    assert subs_from_b[0]["chapters"][0]["title"] == "Merge Sort"


def test_unscheduled_subjects_excluded_from_progress_and_backlog(client: TestClient):
    _signup(client, "Selective Planner", "selective@example.com")
    # Create two subjects with chapters
    s1 = client.post(
        "/api/subjects",
        json={"name": "Scheduled Math", "exam_date": "2027-04-01"},
    ).json()
    s2 = client.post(
        "/api/subjects",
        json={"name": "Unscheduled History", "exam_date": "2027-04-05"},
    ).json()
    c1 = client.post(
        "/api/chapters",
        json={"subject_id": s1["id"], "title": "Linear Algebra", "estimated_minutes": 60, "difficulty": 2},
    ).json()
    client.post(
        "/api/chapters",
        json={"subject_id": s2["id"], "title": "World War I", "estimated_minutes": 90, "difficulty": 2},
    )

    # Commit plan ONLY for s1
    commit = client.post(
        "/api/plan/commit",
        json={"from_date": "2026-12-22", "subject_ids": [s1["id"]]},
    )
    assert commit.status_code == 200

    # Both stay in /api/subjects
    all_subs = client.get("/api/subjects").json()
    assert len(all_subs) == 2

    # Progress counts ONLY s1
    prog = client.get("/api/progress?today=2026-12-22").json()
    assert prog["total_subjects"] == 1
    assert prog["total_chapters"] == 1
    assert len(prog["subjects"]) == 1
    assert prog["subjects"][0]["subject_id"] == s1["id"]
    assert prog["subjects"][0]["subject_name"] == "Scheduled Math"

    # Plan allocations contain ONLY s1
    plan = client.get("/api/plan?today=2026-12-22").json()
    assert all(a["subject_id"] == s1["id"] for a in plan["allocations"])
    assert plan["backlog"] == []

    # Complete c1 -> 100% progress (not 50%)
    client.patch(f"/api/chapters/{c1['id']}", json={"status": "completed", "remaining_minutes": 0})
    prog_after = client.get("/api/progress?today=2026-12-22").json()
    assert prog_after["completed_chapters"] == 1
    assert prog_after["completion_percent"] == 100


def test_backlog_only_past_due_deduplicated_and_removed_on_complete(client: TestClient):
    _signup(client, "Backlog Student", "backlog@example.com")
    s = client.post(
        "/api/subjects",
        json={"name": "Physics", "exam_date": "2027-01-15"},
    ).json()
    ch_past = client.post(
        "/api/chapters",
        json={"subject_id": s["id"], "title": "Kinematics", "estimated_minutes": 120, "difficulty": 2},
    ).json()
    ch_future = client.post(
        "/api/chapters",
        json={"subject_id": s["id"], "title": "Optics", "estimated_minutes": 60, "difficulty": 2},
    ).json()

    # Plan starting 2026-12-20 with 60 min/day so Kinematics spans 2 past days (Dec 20, Dec 21)
    client.patch("/api/auth/me", json={"default_daily_minutes": 60})
    commit = client.post(
        "/api/plan/commit",
        json={"from_date": "2026-12-20", "subject_ids": [s["id"]]},
    )
    assert commit.status_code == 200

    # Query on today=2026-12-22: Kinematics has 2 past incomplete allocations -> deduplicated to 1 backlog item!
    # Optics (2026-12-22) is today/future -> NOT in backlog!
    plan = client.get("/api/plan?today=2026-12-22").json()
    assert len(plan["backlog"]) == 1
    item = plan["backlog"][0]
    assert item["chapter_id"] == ch_past["id"]
    assert item["subject_name"] == "Physics"
    assert item["original_date"] == "2026-12-20"
    assert item["chapter_id"] != ch_future["id"]

    # Completing the chapter removes it from backlog and updates progress
    client.patch(f"/api/chapters/{ch_past['id']}", json={"status": "completed", "remaining_minutes": 0})
    plan_after = client.get("/api/plan?today=2026-12-22").json()
    assert plan_after["backlog"] == []
    prog_after = client.get("/api/progress?today=2026-12-22").json()
    assert prog_after["completed_chapters"] == 1


def test_daily_study_limit_rebuilds_future_and_saves_profile(client: TestClient):
    _signup(client, "Profile Student", "profile@example.com")
    s = client.post(
        "/api/subjects",
        json={"name": "Chemistry", "exam_date": "2027-02-01"},
    ).json()
    c1 = client.post(
        "/api/chapters",
        json={"subject_id": s["id"], "title": "Thermodynamics", "estimated_minutes": 120, "difficulty": 2},
    ).json()
    c2 = client.post(
        "/api/chapters",
        json={"subject_id": s["id"], "title": "Kinetics", "estimated_minutes": 120, "difficulty": 2},
    ).json()

    # Commit initial plan with default 180 min/day starting 2026-12-22
    client.post("/api/plan/commit", json={"from_date": "2026-12-22", "subject_ids": [s["id"]]})
    initial_plan = client.get("/api/plan?today=2026-12-22").json()
    # Mark first allocation completed
    first_alloc = initial_plan["allocations"][0]
    client.patch(f"/api/allocations/{first_alloc['id']}", json={"completed": True})

    # Empty name rejected with 400
    bad = client.patch("/api/auth/me", json={"name": "   "})
    assert bad.status_code == 400

    # Save profile + new daily limit (60 min/day)
    upd = client.patch(
        "/api/auth/me?today=2026-12-22",
        json={
            "name": "Profile Student Updated",
            "university": "MIT",
            "course": "B.Tech CSE",
            "semester": "Sem 4",
            "default_daily_minutes": 60,
        },
    )
    assert upd.status_code == 200
    u = upd.json()["user"]
    assert u["university"] == "MIT"
    assert u["course"] == "B.Tech CSE"
    assert u["semester"] == "Sem 4"
    assert u["default_daily_minutes"] == 60

    # Reload /api/auth/me persists values
    me = client.get("/api/auth/me").json()["user"]
    assert me["university"] == "MIT"
    assert me["default_daily_minutes"] == 60

    # Plan rebuilt: completed allocation preserved, remaining incomplete allocations respect 60 min/day
    rebuilt_plan = client.get("/api/plan?today=2026-12-22").json()
    assert rebuilt_plan["default_daily_minutes"] == 60
    completed_allocs = [a for a in rebuilt_plan["allocations"] if a["completed"]]
    assert len(completed_allocs) == 1
    future_incomplete_by_day: dict[str, int] = {}
    for a in rebuilt_plan["allocations"]:
        if not a["completed"] and a["date"] >= "2026-12-22":
            future_incomplete_by_day[a["date"]] = future_incomplete_by_day.get(a["date"], 0) + a["minutes"]
    assert future_incomplete_by_day
    assert all(mins <= 60 for mins in future_incomplete_by_day.values())
    assert c1["id"] != c2["id"]


def test_exam_date_planning_far_near_multiple_and_none(client: TestClient):
    _signup(client, "Exam Planner", "examplan@example.com")

    # 1. Reject past exam date
    past_res = client.post(
        "/api/subjects?today=2026-12-22",
        json={"name": "Past Subject", "exam_date": "2026-12-21"},
    )
    assert past_res.status_code == 400

    # 2. Far exam (20 days out: 2027-01-11) -> reserves 3 revision days (Jan 8, 9, 10)
    s_far = client.post(
        "/api/subjects?today=2026-12-22",
        json={"name": "Far Exam Math", "exam_date": "2027-01-11"},
    ).json()
    c_far = client.post(
        "/api/chapters",
        json={"subject_id": s_far["id"], "title": "Calculus", "estimated_minutes": 120, "difficulty": 2},
    ).json()

    prev_far = client.post(
        "/api/plan/preview?today=2026-12-22",
        json={"from_date": "2026-12-22", "subject_ids": [s_far["id"]]},
    ).json()
    assert prev_far["shortage_minutes"] == 0
    assert prev_far["revision_buffers"][0]["revision_days"] == 3
    assert all(a["date"] <= "2027-01-07" for a in prev_far["proposed_allocations"])

    # 3. Near exam with not enough time -> shortage reported, raising limit or prioritizing resolves/reorders
    s_near = client.post(
        "/api/subjects?today=2026-12-22",
        json={"name": "Near Exam OS", "exam_date": "2026-12-24"},
    ).json()
    c_near_1 = client.post(
        "/api/chapters",
        json={"subject_id": s_near["id"], "title": "Deadlocks", "estimated_minutes": 180, "difficulty": 1},
    ).json()
    c_near_2 = client.post(
        "/api/chapters",
        json={"subject_id": s_near["id"], "title": "Paging", "estimated_minutes": 180, "difficulty": 1},
    ).json()
    # 2 days (Dec 22, Dec 23) * 180 min/day = 360 min total, but if daily limit is 120 min/day -> 240 min capacity, 120 min short!
    client.patch("/api/auth/me?today=2026-12-22", json={"default_daily_minutes": 120})
    prev_short = client.post(
        "/api/plan/preview?today=2026-12-22",
        json={"from_date": "2026-12-22", "subject_ids": [s_near["id"]]},
    ).json()
    assert prev_short["shortage_minutes"] == 120
    assert len(prev_short["backlog"]) > 0

    # Prioritizing c_near_2 schedules c_near_2 first
    prev_prio = client.post(
        "/api/plan/preview?today=2026-12-22",
        json={
            "from_date": "2026-12-22",
            "subject_ids": [s_near["id"]],
            "prioritized_chapter_ids": [c_near_2["id"]],
        },
    ).json()
    assert prev_prio["proposed_allocations"][0]["chapter_id"] == c_near_2["id"]

    # Raising daily limit to 180 resolves the shortage
    client.patch("/api/auth/me?today=2026-12-22", json={"default_daily_minutes": 180})
    prev_fit = client.post(
        "/api/plan/preview?today=2026-12-22",
        json={"from_date": "2026-12-22", "subject_ids": [s_near["id"]]},
    ).json()
    assert prev_fit["shortage_minutes"] == 0

    # 4. Multiple exams + no exam date + auto-replan on exam_date change
    s_none = client.post(
        "/api/subjects?today=2026-12-22",
        json={"name": "No Exam Elective", "exam_date": ""},
    ).json()
    c_none = client.post(
        "/api/chapters",
        json={"subject_id": s_none["id"], "title": "Ethics", "estimated_minutes": 90, "difficulty": 2},
    ).json()

    # Commit all three subjects
    commit = client.post(
        "/api/plan/commit?today=2026-12-22",
        json={"from_date": "2026-12-22", "subject_ids": [s_far["id"], s_near["id"], s_none["id"]]},
    ).json()
    allocs = commit["plan"]["allocations"]
    # Near exam (2026-12-24) is scheduled before Far exam (2027-01-11), which is before No Exam
    assert allocs[0]["subject_id"] == s_near["id"]
    assert all(a["date"] < "2026-12-24" for a in allocs if a["subject_id"] == s_near["id"])
    assert any(a["chapter_id"] == c_none["id"] for a in allocs)

    # Progress reports nearest upcoming exam (2 days until 2026-12-24)
    prog = client.get("/api/progress?today=2026-12-22").json()
    exam_days = [s["days_until_exam"] for s in prog["subjects"] if s["days_until_exam"] >= 0]
    assert min(exam_days) == 2
    assert any(s["subject_id"] == s_none["id"] and s["days_until_exam"] == -1 for s in prog["subjects"])

    # Mark first allocation completed, then change Far Exam date -> auto-replans while keeping completed
    first_id = allocs[0]["id"]
    client.patch(f"/api/allocations/{first_id}", json={"completed": True})
    upd_sub = client.patch(
        f"/api/subjects/{s_far['id']}?today=2026-12-22",
        json={"exam_date": "2026-12-30"},
    )
    assert upd_sub.status_code == 200
    assert upd_sub.json()["exam_date"] == "2026-12-30"
    plan_after = client.get("/api/plan?today=2026-12-22").json()
    assert any(a["id"] == first_id and a["completed"] for a in plan_after["allocations"])
    assert all(a["date"] < "2026-12-30" for a in plan_after["allocations"] if a["subject_id"] == s_far["id"])
    assert c_far["id"] != c_near_1["id"]


def test_ai_study_plan_validation_retry_fallback_privacy_and_rate_limit(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
):
    import json
    from backend import ollama_client

    _signup(client, "Secret Student Name", "secret.email@example.com")
    client.patch(
        "/api/auth/me?today=2026-12-22",
        json={"university": "Secret Univ", "course": "Secret Course", "default_daily_minutes": 120},
    )
    s = client.post(
        "/api/subjects?today=2026-12-22",
        json={"name": "Algorithms", "exam_date": "2026-12-26"},
    ).json()
    ch = client.post(
        "/api/chapters",
        json={"subject_id": s["id"], "title": "Sorting Basics", "estimated_minutes": 60, "difficulty": 1},
    ).json()

    captured_prompts: list[str] = []
    calls = {"count": 0}

    def mock_chat(messages, *, json_mode=False):
        calls["count"] += 1
        captured_prompts.append(json.dumps(messages))
        if calls["count"] == 1:
            # First attempt invalid: exceeds daily limit & uses exam date
            return json.dumps(
                {
                    "allocations": [
                        {"date": "2026-12-26", "subject": "Algorithms", "topic_id": ch["id"], "duration_minutes": 150}
                    ]
                }
            )
        # Retry succeeds with valid JSON
        return json.dumps(
            {
                "allocations": [
                    {"date": "2026-12-22", "subject": "Algorithms", "topic_id": ch["id"], "duration_minutes": 60}
                ],
                "revision_days": [{"date": "2026-12-25", "subject": "Algorithms", "note": "Final review"}],
            }
        )

    monkeypatch.setattr(ollama_client, "_chat_ollama", mock_chat)

    res1 = client.post(
        "/api/plan/ai-preview?today=2026-12-22",
        json={"from_date": "2026-12-22", "subject_ids": [s["id"]]},
    )
    assert res1.status_code == 200
    data1 = res1.json()
    assert calls["count"] == 2  # retried once!
    assert data1["planner_mode"] == "ai"
    assert len(data1["proposed_allocations"]) == 1
    assert data1["ai_revision_days"][0]["date"] == "2026-12-25"

    # Privacy check: no personal details sent to AI
    joined_prompts = "\n".join(captured_prompts)
    assert "Secret Student Name" not in joined_prompts
    assert "secret.email@example.com" not in joined_prompts
    assert "Secret Univ" not in joined_prompts
    assert "Secret Course" not in joined_prompts

    # Accept saves the AI-generated allocations
    commit = client.post(
        "/api/plan/commit?today=2026-12-22",
        json={
            "from_date": "2026-12-22",
            "subject_ids": [s["id"]],
            "proposed_allocations": data1["proposed_allocations"],
        },
    )
    assert commit.status_code == 200
    assert commit.json()["plan"]["allocations"][0]["chapter_id"] == ch["id"]

    # Reject invalid proposed_allocations on commit (e.g. unknown topic_id)
    bad_commit = client.post(
        "/api/plan/commit?today=2026-12-22",
        json={
            "from_date": "2026-12-22",
            "subject_ids": [s["id"]],
            "proposed_allocations": [
                {"date": "2026-12-22", "subject": "Algorithms", "topic_id": 999999, "duration_minutes": 30}
            ],
        },
    )
    assert bad_commit.status_code == 400

    # If AI fails both attempts -> falls back to deterministic planner
    def mock_always_bad(messages, *, json_mode=False):
        return json.dumps(
            {"allocations": [{"date": "2020-01-01", "subject": "Algorithms", "topic_id": ch["id"], "duration_minutes": 60}]}
        )

    monkeypatch.setattr(ollama_client, "_chat_ollama", mock_always_bad)
    res2 = client.post(
        "/api/plan/ai-preview?today=2026-12-22",
        json={"from_date": "2026-12-22", "subject_ids": [s["id"]]},
    )
    assert res2.status_code == 200
    assert res2.json()["planner_mode"] == "fallback"
    assert len(res2.json()["proposed_allocations"]) == 1

    # Rate limit triggers 429 after 5 requests in 60s (we already made 2)
    for _ in range(3):
        r = client.post("/api/plan/ai-preview?today=2026-12-22", json={"from_date": "2026-12-22", "subject_ids": [s["id"]]})
        assert r.status_code == 200
    limited = client.post("/api/plan/ai-preview?today=2026-12-22", json={"from_date": "2026-12-22", "subject_ids": [s["id"]]})
    assert limited.status_code == 429


def test_plan_starts_from_today_and_persists_identically_across_reload_and_signin(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    import json
    from backend import ollama_client

    db_file = str(tmp_path / "persist.db")
    app = create_app(db_path=db_file)
    c = TestClient(app)
    _signup(c, "Persist Planner", "persist@example.com", password="Password123!")

    s = c.post(
        "/api/subjects?today=2026-12-22",
        json={"name": "Networks", "exam_date": "2026-12-26"},
    ).json()
    c_adv = c.post(
        "/api/chapters",
        json={"subject_id": s["id"], "title": "Routing (Advanced)", "estimated_minutes": 60, "difficulty": 3},
    ).json()
    c_basic = c.post(
        "/api/chapters",
        json={"subject_id": s["id"], "title": "OSI Model (Basics)", "estimated_minutes": 60, "difficulty": 1},
    ).json()

    ai_calls = {"count": 0}

    def mock_ai(messages, *, json_mode=False):
        ai_calls["count"] += 1
        if ai_calls["count"] == 1:
            # First attempt skips today (2026-12-22) -> must be rejected!
            return json.dumps(
                {
                    "allocations": [
                        {"date": "2026-12-23", "subject": "Networks", "topic_id": c_basic["id"], "duration_minutes": 60},
                        {"date": "2026-12-24", "subject": "Networks", "topic_id": c_adv["id"], "duration_minutes": 60},
                    ]
                }
            )
        # Retry starts from today (2026-12-22) with basics first, no gaps, and revision day before exam
        return json.dumps(
            {
                "allocations": [
                    {"date": "2026-12-22", "subject": "Networks", "topic_id": c_basic["id"], "duration_minutes": 60},
                    {"date": "2026-12-22", "subject": "Networks", "topic_id": c_adv["id"], "duration_minutes": 60},
                ],
                "revision_days": [{"date": "2026-12-25", "subject": "Networks", "note": "Revision"}],
            }
        )

    monkeypatch.setattr(ollama_client, "_chat_ollama", mock_ai)

    prev = c.post(
        "/api/plan/ai-preview?today=2026-12-22",
        json={"from_date": "2026-12-22", "subject_ids": [s["id"]]},
    ).json()
    assert ai_calls["count"] == 2
    assert prev["planner_mode"] == "ai"

    commit = c.post(
        "/api/plan/commit?today=2026-12-22",
        json={
            "from_date": "2026-12-22",
            "subject_ids": [s["id"]],
            "proposed_allocations": prev["proposed_allocations"],
            "revision_days": prev["ai_revision_days"],
        },
    ).json()
    saved_plan = commit["plan"]
    # Exact order preserved (basics before advanced even though advanced has higher difficulty!)
    assert [a["chapter_id"] for a in saved_plan["allocations"]] == [c_basic["id"], c_adv["id"]]
    assert saved_plan["revision_days"] == [{"date": "2026-12-25", "subject": "Networks", "note": "Revision"}]

    # Mark first task completed
    first_alloc_id = saved_plan["allocations"][0]["id"]
    c.patch(f"/api/allocations/{first_alloc_id}", json={"completed": True})

    # Make sure AI is NOT called on reload or sign-in
    def fail_if_called(*args, **kwargs):
        raise AssertionError("AI must not be called on reload/login!")

    monkeypatch.setattr(ollama_client, "_chat_ollama", fail_if_called)

    # Reload
    reloaded = c.get("/api/plan?today=2026-12-22").json()
    assert [(a["date"], a["chapter_id"], a["minutes"], a["completed"]) for a in reloaded["allocations"]] == [
        ("2026-12-22", c_basic["id"], 60, True),
        ("2026-12-22", c_adv["id"], 60, False),
    ]
    assert reloaded["revision_days"] == saved_plan["revision_days"]

    # Sign out and sign back in (mocking OTP email capture)
    from backend import main as main_mod
    captured_otp: dict[str, str] = {}
    monkeypatch.setattr(
        main_mod,
        "send_otp_email",
        lambda *, to_email, code, purpose: captured_otp.update({"code": code}),
    )
    c.post("/api/auth/signout")
    si = c.post("/api/auth/signin", json={"email": "persist@example.com", "password": "Password123!"})
    assert si.status_code == 200
    vo = c.post(
        "/api/auth/signin/verify-otp",
        json={"email": "persist@example.com", "otp": captured_otp["code"], "challenge_token": si.json()["challenge_token"]},
    )
    assert vo.status_code == 200
    after_login = c.get("/api/plan?today=2026-12-22").json()
    assert [(a["date"], a["chapter_id"], a["minutes"], a["completed"]) for a in after_login["allocations"]] == [
        ("2026-12-22", c_basic["id"], 60, True),
        ("2026-12-22", c_adv["id"], 60, False),
    ]
    assert after_login["revision_days"] == saved_plan["revision_days"]

    # Also test workspace/restore on a fresh instance preserves exact allocations & revision_days
    app2 = create_app(db_path=str(tmp_path / "fresh_instance.db"))
    c2 = TestClient(app2)
    _signup(c2, "Persist Planner", "persist2@example.com")
    # Re-create session via fresh app restore using exported data
    subs_payload = [
        {
            "name": "Networks",
            "exam_date": "2026-12-26",
            "chapters": [
                {"title": "Routing (Advanced)", "estimated_minutes": 60, "remaining_minutes": 60, "difficulty": 3, "status": "todo"},
                {"title": "OSI Model (Basics)", "estimated_minutes": 60, "remaining_minutes": 60, "difficulty": 1, "status": "todo"},
            ],
        }
    ]
    restored = c2.post(
        "/api/workspace/restore",
        json={
            "today": "2026-12-23",
            "default_daily_minutes": 180,
            "overrides": [],
            "subjects": subs_payload,
            "allocations": [
                {"subject_name": "Networks", "chapter_title": "OSI Model (Basics)", "date": "2026-12-22", "minutes": 60, "completed": True},
                {"subject_name": "Networks", "chapter_title": "Routing (Advanced)", "date": "2026-12-22", "minutes": 60, "completed": False},
            ],
            "revision_days": [{"date": "2026-12-25", "subject": "Networks", "note": "Revision"}],
            "recent_sessions": [],
        },
    ).json()
    restored_plan = restored["plan"]
    # On new day (2026-12-23), plan is NOT regenerated; exact dates, order, and completion preserved; missed incomplete task moves to backlog!
    assert [(a["date"], a["chapter_title"], a["minutes"], a["completed"]) for a in restored_plan["allocations"]] == [
        ("2026-12-22", "OSI Model (Basics)", 60, True),
        ("2026-12-22", "Routing (Advanced)", 60, False),
    ]
    assert restored_plan["revision_days"] == [{"date": "2026-12-25", "subject": "Networks", "note": "Revision"}]
    assert len(restored_plan["backlog"]) == 1
    assert restored_plan["backlog"][0]["chapter_title"] == "Routing (Advanced)"
