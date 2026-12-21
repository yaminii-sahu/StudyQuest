import { useEffect, useState } from 'react';

const STORAGE_KEY = 'studyquest_active_timer_v1';

export interface TimerState {
  topicId: number;
  topicTitle: string;
  subjectName: string;
  startedAt: string; // ISO string of session start
  accumulatedMs: number;
  runningSinceMs: number | null; // epoch ms if actively running
}

function loadTimer(): TimerState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TimerState;
    if (!parsed || typeof parsed.topicId !== 'number') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function useTimer() {
  const [timer, setTimer] = useState<TimerState | null>(() => loadTimer());
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    try {
      if (timer) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(timer));
      } else {
        localStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // Ignore storage quota errors in restricted contexts.
    }
  }, [timer]);

  useEffect(() => {
    if (!timer || timer.runningSinceMs === null) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [timer]);

  const elapsedMs = timer
    ? timer.accumulatedMs +
      (timer.runningSinceMs !== null ? Math.max(0, nowMs - timer.runningSinceMs) : 0)
    : 0;
  const elapsedSeconds = Math.floor(elapsedMs / 1000);
  const isRunning = Boolean(timer && timer.runningSinceMs !== null);

  function start(topicId: number, topicTitle: string, subjectName: string) {
    const now = Date.now();
    setNowMs(now);
    setTimer((prev) => {
      if (prev && prev.topicId === topicId) {
        return prev.runningSinceMs !== null
          ? prev
          : { ...prev, runningSinceMs: now };
      }
      return {
        topicId,
        topicTitle,
        subjectName,
        startedAt: new Date(now).toISOString(),
        accumulatedMs: 0,
        runningSinceMs: now,
      };
    });
  }

  function pause() {
    const now = Date.now();
    setNowMs(now);
    setTimer((prev) => {
      if (!prev || prev.runningSinceMs === null) return prev;
      return {
        ...prev,
        accumulatedMs: prev.accumulatedMs + Math.max(0, now - prev.runningSinceMs),
        runningSinceMs: null,
      };
    });
  }

  function clear() {
    setTimer(null);
  }

  return {
    timer,
    elapsedSeconds,
    isRunning,
    start,
    pause,
    clear,
  };
}
