@echo off
cd /d "%~dp0"
echo Starting StudyQuest local AI (Ollama) and Python backend on http://localhost:3005 ...

REM Start Ollama in background if not already listening
powershell -NoProfile -Command "try { Invoke-WebRequest -UseBasicParsing http://127.0.0.1:11434/api/tags -TimeoutSec 2 | Out-Null; exit 0 } catch { exit 1 }"
if errorlevel 1 (
  start "StudyQuest Ollama" /min cmd /c "ollama serve"
  timeout /t 2 /nobreak >nul
)

REM Start StudyQuest FastAPI backend
start "StudyQuest Backend" /min cmd /c "python -m uvicorn backend.main:app --host 127.0.0.1 --port 3005"
timeout /t 2 /nobreak >nul
start http://localhost:3005
