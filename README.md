# StudyQuest

A local-first, responsive university study planner built with **React + TypeScript**, **Python FastAPI**, **SQLite**, and optional **local Ollama (Qwen)** AI assistance.

## Features

1. **Authentication & Account Isolation**
   - Sign up, sign in, and sign out with `bcrypt` password hashing and `HttpOnly`, `SameSite=Lax` session cookies stored in SQLite.
   - Every subject, unit, chapter, note, quiz attempt, chat message, allocation, and session is scoped strictly to the signed-in student.
2. **Syllabus Management & Marking Schemes**
   - Add subjects with university, course, semester, exam date, and daily study limit.
   - Paste syllabus text or upload `.pdf`, `.txt`, or `.md` files.
   - Extracts units and chapters into an **editable preview** so students can correct mistakes before saving.
   - Enter or upload a university **marking scheme** (question types & marks per question). AI note generation refuses to invent a scheme if none is supplied.
3. **Study Planner**
   - Generates a daily schedule from unfinished chapters, exam dates, estimated study time, and difficulty (`1–3`).
   - Respects daily capacity and per-date overrides, excludes exam day by default, lets students mark sessions complete, and replans missed work with a before/after diff confirmation modal.
   - Flags overdue chapters and unschedulable overflow in a visible backlog.
4. **AI Doubt Assistant (Local Ollama + Qwen)**
   - Chapter-level chat grounded in the selected chapter and syllabus excerpt.
   - Explains concepts in simple language with examples and cites the source passage; flags unsupported questions.
   - Shows a clear status banner when Ollama or the configured Qwen model is unavailable.
5. **Chapter Quizzes**
   - Generates validated multiple-choice questions (4 distinct options, valid answer index, explanation).
   - Saves attempts in SQLite, computes scores, identifies weak topics, and flags chapters scoring below 70% for revision on the Progress page.
6. **Exam-Oriented Notes**
   - Organizes AI-assisted notes strictly by the marks in the student's supplied marking scheme (e.g., 1-, 4-, and 8-mark answers).
   - Labels generated notes as **AI-assisted** and lets students edit and save them locally.
7. **Responsive Dashboard**
   - Forest-green (`#193D35`) sidebar, warm cream (`#F6F1E8`) background, sage (`#B8D1BC`) highlights, gold (`#F4BC62`) accents, custom illustrated study desk, sleeping cat encouragement card, and mountain motivation card.
   - Summary cards, Today's Plan, 25-minute circular Pomodoro timer, subject progress rings, upcoming timeline, and quick actions.
   - Collapses cleanly on mobile viewports.

## Setup & Running Locally

### Prerequisites
- Python `3.11+`
- Node.js `20+`
- Optional: [Ollama](https://ollama.com/) for local AI features

### 1. Install Backend Dependencies
```bash
python -m pip install -r backend/requirements.txt
```

### 2. Configure Environment (Optional)
Copy `backend/.env.example` to `backend/.env` and customize as needed:

```env
STUDYQUEST_DB_PATH=backend/data/studyquest.db
STUDYQUEST_PORT=3005
APP_BASE_URL=http://localhost:3005
STUDYQUEST_COOKIE_SECURE=false

# Google OAuth 2.0 ("Continue with Google")
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REDIRECT_URI=http://localhost:3005/api/auth/google/callback

# Optional SMTP (Email verification & Forgot Password)
SMTP_HOST=
SMTP_PORT=587
SMTP_USER=
SMTP_PASSWORD=
SMTP_FROM=StudyQuest <no-reply@studyquest.local>

# Local Ollama AI
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_MODEL=qwen2.5:7b
OLLAMA_TIMEOUT_SECONDS=60
```

#### Setting up "Continue with Google"
1. Open [Google Cloud Console](https://console.cloud.google.com/) and create (or select) a project.
2. Go to **APIs & Services → OAuth consent screen**, configure it as **External**, and add your test Gmail account(s).
3. Go to **APIs & Services → Credentials → Create Credentials → OAuth client ID** (Web application).
4. Add Authorized redirect URI:
   - `http://localhost:3005/api/auth/google/callback` (match `GOOGLE_REDIRECT_URI` in `backend/.env`).
5. Copy the **Client ID** and **Client Secret** into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `backend/.env`, then restart the server.
6. If these variables are not set, StudyQuest displays a clear configuration notice on the sign-in screen instead of a broken button.

#### Email Verification & Forgot Password
- Works with **any valid personal or university email address** (no `.edu` email required).
- When `SMTP_HOST` is configured, StudyQuest sends real verification and password-reset emails.
- When `SMTP_HOST` is empty (local development), verification and reset links are logged to the server console and shown directly in the UI as clearly labeled dev links so you can test the full recovery flow immediately.

### 3. Build Frontend
```bash
npm --prefix client install
npm run build
```

### 4. Start the Python Backend (serves API + built frontend)
```bash
python -m uvicorn backend.main:app --host 127.0.0.1 --port 3005
```

Open [http://localhost:3005](http://localhost:3005), create an account (optionally with sample university data), and start planning!

### Running AI Features (Google Gemini or Local Ollama)
All AI calls (syllabus parser, doubt assistant, exam-oriented notes, and chapter quizzes) run on the Python backend — keys are never exposed to the frontend.

#### Option A: Google Gemini API (Recommended when online)
Add your key to `backend/.env`:
```env
AI_PROVIDER=auto
GEMINI_API_KEY=your_google_ai_studio_key
GEMINI_MODEL=gemini-2.5-flash
```
When `GEMINI_API_KEY` is set, StudyQuest automatically uses Gemini.

#### Option B: Local Ollama (Offline / Free)
```bash
ollama serve
ollama pull qwen2.5:7b
```
If `GEMINI_API_KEY` is not set, StudyQuest automatically uses local Ollama (auto-detecting any installed `qwen` model). If neither Gemini nor Ollama is available, PDF syllabus upload still works using the built-in deterministic parser.

## Running Tests

```bash
# Python backend tests (auth, account isolation, syllabus extraction, marking scheme enforcement, scheduling, quiz validation, Ollama errors)
python -m pytest tests/test_backend.py -v

# Frontend TypeScript check & build
npm run build
```

## Current Limitations / Unfinished Items

- **PDF extraction dependency:** Uploading `.pdf` files requires the optional `pypdf` package (`python -m pip install pypdf`). Scanned image-only PDFs are not OCR'd — paste text or upload a text-based PDF instead.
- **Local Ollama not started automatically:** Ollama (`qwen2.5:7b`) must be running separately on your machine for live AI doubt chat, quiz generation, and AI notes generation.
- **Scheduling heuristic:** Greedy sorting by earliest exam date, difficulty, and chapter ID is deterministic and transparent, though not mathematically optimal for complex constraints.
- **Legacy `server/` directory:** The previous Node.js prototype remains in `server/` for reference; the active backend is `backend/` (Python FastAPI).
