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

    # Valid sign in works
    ok = client.post("/api/auth/signin", json={"email": "aarav@example.edu", "password": "StudyPass123!"})
    assert ok.status_code == 200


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

    # Forgot password (returns generic message even for unknown email)
    unknown = client.post("/api/auth/forgot-password", json={"email": "nobody@gmail.com"})
    assert unknown.status_code == 200
    assert unknown.json()["dev_preview_url"] == ""

    fp = client.post("/api/auth/forgot-password", json={"email": "riya.student@gmail.com"})
    assert fp.status_code == 200
    reset_url = fp.json()["dev_preview_url"]
    assert "reset_token=" in reset_url
    reset_token = reset_url.split("reset_token=")[1]

    # Reset password invalidates existing sessions
    rp = client.post(
        "/api/auth/reset-password",
        json={"token": reset_token, "new_password": "NewPassword456!"},
    )
    assert rp.status_code == 200
    assert client.get("/api/auth/me").status_code == 401

    # Old password fails; new password works
    assert client.post("/api/auth/signin", json={"email": "riya.student@gmail.com", "password": "OldPassword123!"}).status_code == 401
    assert client.post("/api/auth/signin", json={"email": "riya.student@gmail.com", "password": "NewPassword456!"}).status_code == 200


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

    # Empty syllabus cannot be saved
    empty_save = alice.post(
        "/api/syllabus/onboarding/save",
        json={
            "default_daily_minutes": 120,
            "subjects": [{"name": "Empty", "exam_date": "2027-01-15", "units": []}],
        },
    )
    assert empty_save.status_code == 400
    assert "empty" in empty_save.json()["detail"].lower()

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
