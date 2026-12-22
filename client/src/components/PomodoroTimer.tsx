import { useEffect, useState } from 'react';
import { Icon } from './Illustrations.tsx';
import {
  cancelTimerEndNotification,
  fireForegroundTimerNotification,
  scheduleTimerEndNotification,
} from '../utils/native.ts';

export type TimerMode = 'focus' | 'short_break' | 'long_break' | 'custom';

const MODE_SECONDS: Record<Exclude<TimerMode, 'custom'>, { label: string; seconds: number; sub: string }> = {
  focus: { label: 'Focus (25m)', seconds: 25 * 60, sub: 'Focus Time' },
  short_break: { label: 'Short Break (5m)', seconds: 5 * 60, sub: 'Rest Break' },
  long_break: { label: 'Long Break (15m)', seconds: 15 * 60, sub: 'Deep Rest' },
};

const STORAGE_KEY = 'studyquest_focus_timer_v4';
const DEFAULT_CUSTOM_MINUTES = 45;

interface TimerPersisted {
  mode: TimerMode;
  customMinutes: number;
  remainingSeconds: number;
  running: boolean;
  lastTickMs: number;
  targetEndMs: number | null;
  chapterId: number | null;
  chapterTitle: string | null;
  startedAtIso: string | null;
}

function getModeTotalSeconds(mode: TimerMode, customMinutes: number): number {
  if (mode === 'custom') {
    const clamped = Math.min(180, Math.max(1, Math.round(customMinutes || DEFAULT_CUSTOM_MINUTES)));
    return clamped * 60;
  }
  return MODE_SECONDS[mode].seconds;
}

function getModeSublabel(mode: TimerMode): string {
  return mode === 'custom' ? 'Custom Timer' : MODE_SECONDS[mode].sub;
}

function isValidMode(mode: unknown): mode is TimerMode {
  return mode === 'focus' || mode === 'short_break' || mode === 'long_break' || mode === 'custom';
}

function readStored(): TimerPersisted {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as TimerPersisted;
      if (parsed && isValidMode(parsed.mode)) {
        const customMinutes = Math.min(180, Math.max(1, Number(parsed.customMinutes) || DEFAULT_CUSTOM_MINUTES));
        if (parsed.running) {
          const now = Date.now();
          const nextRemaining = parsed.targetEndMs
            ? Math.max(0, Math.ceil((parsed.targetEndMs - now) / 1000))
            : Math.max(0, parsed.remainingSeconds - Math.floor((now - parsed.lastTickMs) / 1000));
          return {
            ...parsed,
            customMinutes,
            remainingSeconds: nextRemaining,
            running: nextRemaining > 0,
            lastTickMs: now,
            targetEndMs: nextRemaining > 0 ? (parsed.targetEndMs ?? now + nextRemaining * 1000) : null,
          };
        }
        return { ...parsed, customMinutes, targetEndMs: null };
      }
    }
  } catch {
    // ignore storage failures
  }
  return {
    mode: 'focus',
    customMinutes: DEFAULT_CUSTOM_MINUTES,
    remainingSeconds: MODE_SECONDS.focus.seconds,
    running: false,
    lastTickMs: Date.now(),
    targetEndMs: null,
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
  const [state, setState] = useState<TimerPersisted>(() => readStored());
  const [customInput, setCustomInput] = useState<string>(() => String(readStored().customMinutes));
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
      const now = Date.now();
      if (prev.chapterId === externalChapter.id && prev.running) {
        const rem = prev.targetEndMs
          ? Math.max(0, Math.ceil((prev.targetEndMs - now) / 1000))
          : prev.remainingSeconds;
        return { ...prev, remainingSeconds: rem, running: false, lastTickMs: now, targetEndMs: null };
      }
      if (prev.chapterId === externalChapter.id && !prev.running && prev.remainingSeconds > 0) {
        return {
          ...prev,
          running: true,
          lastTickMs: now,
          targetEndMs: now + prev.remainingSeconds * 1000,
        };
      }
      const nextMode = prev.mode === 'custom' ? 'custom' : 'focus';
      const total = getModeTotalSeconds(nextMode, prev.customMinutes);
      return {
        ...prev,
        mode: nextMode,
        remainingSeconds: total,
        running: true,
        lastTickMs: now,
        targetEndMs: now + total * 1000,
        chapterId: externalChapter.id,
        chapterTitle: externalChapter.title,
        startedAtIso: new Date().toISOString(),
      };
    });
  }, [externalChapter, lastHandledNonce]);

  useEffect(() => {
    if (state.running && state.targetEndMs) {
      const title =
        state.mode === 'short_break' || state.mode === 'long_break'
          ? 'Break Finished!'
          : 'Focus Session Complete!';
      const body = state.chapterTitle
        ? `Great work on ${state.chapterTitle}.`
        : 'Time is up! Take a breather or log your progress.';
      void scheduleTimerEndNotification(state.targetEndMs, title, body);
    } else if (!state.running) {
      void cancelTimerEndNotification();
    }
  }, [state.running, state.targetEndMs, state.mode, state.chapterTitle]);

  useEffect(() => {
    if (!state.running) return;
    const syncFromTimestamp = () => {
      setState((prev) => {
        if (!prev.running) return prev;
        const now = Date.now();
        const endMs = prev.targetEndMs ?? now + prev.remainingSeconds * 1000;
        const next = Math.max(0, Math.ceil((endMs - now) / 1000));
        if (next === 0) {
          const doneTitle =
            prev.mode === 'short_break' || prev.mode === 'long_break'
              ? 'Break Finished!'
              : 'Focus Session Complete!';
          const doneBody = prev.chapterTitle
            ? `Great work on ${prev.chapterTitle}.`
            : 'Time is up! Take a breather or log your progress.';
          fireForegroundTimerNotification(doneTitle, doneBody);
          if ((prev.mode === 'focus' || prev.mode === 'custom') && prev.chapterId && prev.startedAtIso) {
            onSessionComplete({
              chapter_id: prev.chapterId,
              started_at: prev.startedAtIso,
              ended_at: new Date().toISOString(),
              minutes: Math.round(getModeTotalSeconds(prev.mode, prev.customMinutes) / 60),
            });
          }
          return { ...prev, remainingSeconds: 0, running: false, lastTickMs: now, targetEndMs: null };
        }
        return { ...prev, remainingSeconds: next, lastTickMs: now, targetEndMs: endMs };
      });
    };
    const id = window.setInterval(syncFromTimestamp, 500);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') syncFromTimestamp();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', syncFromTimestamp);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', syncFromTimestamp);
    };
  }, [state.running, onSessionComplete]);

  const totalSeconds = getModeTotalSeconds(state.mode, state.customMinutes);
  const elapsedFraction = Math.min(1, Math.max(0, (totalSeconds - state.remainingSeconds) / totalSeconds));
  const ringProgress = state.remainingSeconds === totalSeconds ? 0.38 : Math.max(0.04, elapsedFraction);
  const size = 156;
  const stroke = 10;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - ringProgress * circumference;

  const mins = String(Math.floor(state.remainingSeconds / 60)).padStart(2, '0');
  const secs = String(state.remainingSeconds % 60).padStart(2, '0');

  function applyCustomMinutes() {
    const parsed = parseInt(customInput, 10);
    const clamped = Number.isFinite(parsed) ? Math.min(180, Math.max(1, parsed)) : DEFAULT_CUSTOM_MINUTES;
    setCustomInput(String(clamped));
    setState((prev) => ({
      ...prev,
      mode: 'custom',
      customMinutes: clamped,
      remainingSeconds: clamped * 60,
      running: false,
      lastTickMs: Date.now(),
      targetEndMs: null,
      startedAtIso: null,
    }));
  }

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
            setState((prev) => ({
              ...prev,
              mode,
              remainingSeconds: getModeTotalSeconds(mode, prev.customMinutes),
              running: false,
              lastTickMs: Date.now(),
              targetEndMs: null,
              startedAtIso: null,
            }));
          }}
        >
          <option value="focus">Focus (25m)</option>
          <option value="short_break">Short Break (5m)</option>
          <option value="long_break">Long Break (15m)</option>
          <option value="custom">Custom</option>
        </select>
      </div>

      {state.mode === 'custom' && (
        <form
          className="timer-custom-row"
          onSubmit={(e) => {
            e.preventDefault();
            applyCustomMinutes();
          }}
        >
          <label htmlFor="custom-timer-minutes" className="sr-only">
            Custom timer minutes
          </label>
          <input
            id="custom-timer-minutes"
            type="number"
            min={1}
            max={180}
            className="timer-custom-input"
            value={customInput}
            onChange={(e) => setCustomInput(e.target.value)}
            aria-label="Custom minutes (1 to 180)"
          />
          <span className="timer-custom-unit">min</span>
          <button type="submit" className="timer-custom-set-btn">
            Set
          </button>
        </form>
      )}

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
          <div className="timer-sublabel">{getModeSublabel(state.mode)}</div>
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
            setState((prev) => {
              const now = Date.now();
              if (prev.running) {
                const rem = prev.targetEndMs
                  ? Math.max(0, Math.ceil((prev.targetEndMs - now) / 1000))
                  : prev.remainingSeconds;
                return { ...prev, remainingSeconds: rem, running: false, lastTickMs: now, targetEndMs: null };
              }
              const rem =
                prev.remainingSeconds === 0
                  ? getModeTotalSeconds(prev.mode, prev.customMinutes)
                  : prev.remainingSeconds;
              return {
                ...prev,
                running: true,
                remainingSeconds: rem,
                startedAtIso: prev.startedAtIso ?? new Date().toISOString(),
                lastTickMs: now,
                targetEndMs: now + rem * 1000,
              };
            })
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
              remainingSeconds: getModeTotalSeconds(prev.mode, prev.customMinutes),
              running: false,
              lastTickMs: Date.now(),
              targetEndMs: null,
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
