# StudyQuest

A responsive university study planner for **Web**, **Desktop (Tauri)**, and **Mobile (Capacitor)** built with **React + TypeScript**, **Python FastAPI**, **SQLite**, and **Google Gemini** (with optional local Ollama) AI assistance.

## Features

1. **Authentication & Account Sync**
   - Email/password sign-up and sign-in with `bcrypt` password hashing, 6-digit email OTP verification, and OTP-based password reset.
   - **Continue with Google** via Firebase Authentication.
   - Secure session cookies and Bearer token support so data syncs seamlessly across web, desktop, and mobile for the same user.
   - Every subject, unit, chapter, note, quiz attempt, chat message, allocation, and study session is strictly scoped to the signed-in student.

2. **Syllabus Management & Marking Schemes**
   - Upload a syllabus **PDF**, **image**, or **add/paste manually** with an editable subject → unit → chapter/topic preview.
   - Set university, course, semester, optional exam dates (no past dates), and daily study limits.
   - Enter or upload a university **marking scheme** (question types & marks per question).
   - Remove or replace an existing syllabus at any time.

3. **AI & Exam-Date Study Planner**
   - Select which subjects to include and set optional exam dates before generating a plan.
   - Uses AI on the backend (anonymized input—no personal details sent) to order topics from basics to advanced, prioritize nearer exams and backlog, and reserve 1–3 revision days before each exam when time permits.
   - Server-side validation checks for unknown topics, duplicates, past dates, daily limit overflow, and tasks on/after exam dates (with automatic retry and deterministic fallback).
   - Interactive preview with **Accept**, **Regenerate**, and **Cancel**, plus shortage alerts with inline **Raise Limit** and **Prioritize** controls.
   - Accepted plans, task order, completion status, and revision days persist identically across reloads and logins; past-due incomplete tasks move to **Backlog**.

4. **AI Doubt Assistant, Chapter Quizzes & Exam Notes**
   - Chapter-level AI Doubt Assistant grounded in the chapter's syllabus excerpt.
   - Validated multiple-choice chapter quizzes with score tracking, explanations, and revision flags for scores below 70%.
   - Exam-oriented notes organized by the supplied marking scheme, editable and saved to the student's account.

5. **Responsive Dashboard, Focus Timer & App Status**
   - Forest-green (`#193D35`) and warm cream (`#F6F1E8`) UI with desktop sidebar and mobile floating bottom pill navigation.
   - Timestamp-accurate **Focus Timer** (`25m`, `5m`, `15m`, or custom duration) with background completion notifications.
   - Settings page with student profile, daily study limit, date-specific overrides, and live **App Status** (`Online`, `You're offline`, or `Server unavailable`) backed by `/api/health`.

## Setup & Running Locally

### Prerequisites
- Python `3.11+`
- Node.js `22+`
- Optional: **Rust** + **C++ Build Tools** (for Tauri desktop installers), **Android SDK / Java 17+** (for Android APK), **Xcode** on macOS (for iOS / macOS builds)

### 1. Install Backend Dependencies
```bash
python -m pip install -r backend/requirements.txt
```

### 2. Configure Environment
Copy `backend/.env.example` to `backend/.env` and configure your keys (kept strictly on the backend):

```env
STUDYQUEST_DB_PATH=backend/data/studyquest.db
STUDYQUEST_PORT=3005
APP_BASE_URL=http://localhost:3005
STUDYQUEST_COOKIE_SECURE=false

# Google Gemini AI (backend-only)
AI_PROVIDER=auto
GEMINI_API_KEY=your_google_ai_studio_key
GEMINI_MODEL=gemini-3.5-flash-lite

# SMTP (Email OTP & Password Reset)
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your-email@gmail.com
SMTP_PASSWORD=your-app-password
SMTP_FROM=StudyQuest <your-email@gmail.com>
```

### 3. Build Frontend & Start Backend
```bash
npm --prefix client install
npm --prefix client run build
python -m uvicorn backend.main:app --host 127.0.0.1 --port 3005
```

Open [http://localhost:3005](http://localhost:3005).

## Cross-Platform Builds (Web, Desktop & Mobile)

Native builds point to the deployed backend (`https://studyquest-tau.vercel.app`) via `client/.env.native`.

### Web (Vercel)
```bash
npm --prefix client run build
vercel deploy --prod --yes
```

### Desktop (Tauri — Windows & macOS)
```bash
npm run tauri:build
```

### Mobile (Capacitor — Android APK & iOS)
```bash
# Sync native web bundle to Android & iOS
npm run cap:sync

# Build Android APK
cd client/android
./gradlew assembleDebug

# Open iOS project in Xcode (macOS)
npx --prefix client cap open ios
```

## Running Tests

```bash
# Python backend test suite (24 tests)
python -m pytest tests/test_backend.py -v

# Frontend TypeScript check & production build
npm --prefix client run build
```
