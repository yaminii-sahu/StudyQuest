import { useEffect, useState } from 'react';
import { Icon } from './Illustrations.tsx';

export type TimerMode = 'pomodoro' | 'short_break' | 'long_break';

const MODE_SECONDS: Record<TimerMode, { label: string; seconds: number; sub: string }> = {
  pomodoro: { label: 'Pomodoro', seconds: 25 * 60, sub: 'Focus Time' },
  short_break: { label: 'Short Break', seconds: 5 * 60, sub: 'Rest Break' },
  long_break: { label: 'Long Break', seconds: 15 * 60, sub: 'Deep Rest' },
};

const STORAGE_KEY = 'studyquest_pomodoro_v3';

interface PomodoroPersisted {
  mode: TimerMode;
  remainingSeconds: number;
  running: boolean;
  lastTickMs: number;
  chapterId: number | null;
  chapterTitle: string | null;
  startedAtIso: string | null;
}

function readStored(): PomodoroPersisted {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PomodoroPersisted;
      if (parsed && MODE_SECONDS[parsed.mode]) {
        if (parsed.running) {
          const elapsed = Math.floor((Date.now() - parsed.lastTickMs) / 1000);
          const nextRemaining = Math.max(0, parsed.remainingSeconds - elapsed);
          return {
            ...parsed,
            remainingSeconds: nextRemaining,
            running: nextRemaining > 0,
            lastTickMs: Date.now(),
          };
        }
        return parsed;
      }
    }
  } catch {
    // ignore storage failures
  }
  return {
    mode: 'pomodoro',
    remainingSeconds: MODE_SECONDS.pomodoro.seconds,
    running: false,
    lastTickMs: Date.now(),
    chapterId: null,
    chapterTitle: null,
    startedAtIso: null,
  };
}

interface PomodoroTimerProps {
  externalChapter: { id: number; title: string; nonce: number } | null;
  onSessionComplete: (input: {
    chapter_id: number;
    started_at: string;
    ended_at: string;
    minutes: number;
  }) => void;
}

export function PomodoroTimer({
  externalChapter,
  onSessionComplete,
}: PomodoroTimerProps) {
  const [state, setState] = useState<PomodoroPersisted>(() => readStored());
  const [lastHandledNonce, setLastHandledNonce] = useState<number>(0);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore quota failures
    }
  }, [state]);

  useEffect(() => {
    if (!externalChapter || externalChapter.nonce === lastHandledNonce) return;
    setLastHandledNonce(externalChapter.nonce);
    setState((prev) => {
      if (prev.chapterId === externalChapter.id && prev.running) {
        return { ...prev, running: false, lastTickMs: Date.now() };
      }
      if (prev.chapterId === externalChapter.id && !prev.running && prev.remainingSeconds > 0) {
        return { ...prev, running: true, lastTickMs: Date.now() };
      }
      return {
        mode: 'pomodoro',
        remainingSeconds: MODE_SECONDS.pomodoro.seconds,
        running: true,
        lastTickMs: Date.now(),
        chapterId: externalChapter.id,
        chapterTitle: externalChapter.title,
        startedAtIso: new Date().toISOString(),
      };
    });
  }, [externalChapter, lastHandledNonce]);

  useEffect(() => {
    if (!state.running) return;
    const id = window.setInterval(() => {
      setState((prev) => {
        if (!prev.running) return prev;
        const next = Math.max(0, prev.remainingSeconds - 1);
        if (next === 0) {
          if (prev.mode === 'pomodoro' && prev.chapterId && prev.startedAtIso) {
            onSessionComplete({
              chapter_id: prev.chapterId,
              started_at: prev.startedAtIso,
              ended_at: new Date().toISOString(),
              minutes: Math.round(MODE_SECONDS.pomodoro.seconds / 60),
            });
          }
          return { ...prev, remainingSeconds: 0, running: false, lastTickMs: Date.now() };
        }
        return { ...prev, remainingSeconds: next, lastTickMs: Date.now() };
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [state.running, onSessionComplete]);

  const totalSeconds = MODE_SECONDS[state.mode].seconds;
  const elapsedFraction = Math.min(1, Math.max(0, (totalSeconds - state.remainingSeconds) / totalSeconds));
  const ringProgress = state.remainingSeconds === totalSeconds ? 0.38 : Math.max(0.04, elapsedFraction);
  const size = 156;
  const stroke = 10;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - ringProgress * circumference;

  const mins = String(Math.floor(state.remainingSeconds / 60)).padStart(2, '0');
  const secs = String(state.remainingSeconds % 60).padStart(2, '0');

  return (
    <div className="card timer-card-body">
      <div className="card-header" style={{ width: '100%', marginBottom: 4 }}>
        <h2 className="card-title-row">
          <span className="card-title-icon">
            <Icon name="timer" size={18} />
          </span>
          <span>Focus Timer</span>
        </h2>
        <label htmlFor="timer-mode" className="sr-only">
          Timer mode
        </label>
        <select
          id="timer-mode"
          className="timer-mode-select"
          value={state.mode}
          onChange={(e) => {
            const mode = e.target.value as TimerMode;
            setState({
              mode,
              remainingSeconds: MODE_SECONDS[mode].seconds,
              running: false,
              lastTickMs: Date.now(),
              chapterId: state.chapterId,
              chapterTitle: state.chapterTitle,
              startedAtIso: null,
            });
          }}
        >
          <option value="pomodoro">Pomodoro</option>
          <option value="short_break">Short Break</option>
          <option value="long_break">Long Break</option>
        </select>
      </div>

      <div className="timer-ring-wrap">
        <svg className="timer-rays" width="28" height="36" viewBox="0 0 28 36" fill="none" aria-hidden="true">
          <path d="M22 8L10 3" stroke="#F4BC62" strokeWidth="3" strokeLinecap="round" />
          <path d="M20 18L4 18" stroke="#F4BC62" strokeWidth="3" strokeLinecap="round" />
          <path d="M22 28L12 33" stroke="#F4BC62" strokeWidth="3" strokeLinecap="round" />
        </svg>

        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
          <circle cx={size / 2} cy={size / 2} r={radius} fill="#F6F3EC" stroke="#B8D1BC" strokeWidth={stroke} />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="#36765D"
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
            style={{ transition: 'stroke-dashoffset 0.3s linear' }}
          />
        </svg>

        <div className="timer-center-text" aria-live="polite">
          <div className="timer-digits">{mins}:{secs}</div>
          <div className="timer-sublabel">{MODE_SECONDS[state.mode].sub}</div>
        </div>
      </div>

      {state.chapterTitle && (
        <div className="timer-topic-tag" title={state.chapterTitle}>
          Focusing on: {state.chapterTitle}
        </div>
      )}

      <div className="timer-actions">
        <button
          type="button"
          className="btn-timer-primary"
          onClick={() =>
            setState((prev) => ({
              ...prev,
              running: !prev.running,
              remainingSeconds: prev.remainingSeconds === 0 ? MODE_SECONDS[prev.mode].seconds : prev.remainingSeconds,
              startedAtIso: prev.startedAtIso ?? new Date().toISOString(),
              lastTickMs: Date.now(),
            }))
          }
        >
          <Icon name={state.running ? 'pause' : 'play'} size={14} />
          <span>{state.running ? 'Pause' : 'Start'}</span>
        </button>
        <button
          type="button"
          className="btn-timer-secondary"
          onClick={() =>
            setState((prev) => ({
              ...prev,
              remainingSeconds: MODE_SECONDS[prev.mode].seconds,
              running: false,
              lastTickMs: Date.now(),
              startedAtIso: null,
            }))
          }
        >
          <Icon name="reset" size={14} />
          <span>Reset</span>
        </button>
      </div>
    </div>
  );
}
