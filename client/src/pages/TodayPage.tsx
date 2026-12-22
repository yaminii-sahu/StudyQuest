import { useState } from 'react';
import type { PlanResponse, SubjectWithTopics } from '../../../shared/types.ts';
import type { TimerState } from '../hooks/useTimer.ts';
import {
  difficultyLabel,
  formatClock,
  formatMinutes,
  formatShortDate,
} from '../utils/format.ts';

interface TodayPageProps {
  plan: PlanResponse;
  subjects: SubjectWithTopics[];
  timer: TimerState | null;
  elapsedSeconds: number;
  isTimerRunning: boolean;
  onStartTimer: (topicId: number, topicTitle: string, subjectName: string) => void;
  onPauseTimer: () => void;
  onClearTimer: () => void;
  onSaveSession: (input: {
    topic_id: number;
    started_at: string;
    ended_at: string;
    minutes: number;
    mark_complete: boolean;
  }) => Promise<void>;
  onMarkComplete: (topicId: number) => Promise<void>;
  onNavigatePlanner: () => void;
}

export function TodayPage({
  plan,
  subjects,
  timer,
  elapsedSeconds,
  isTimerRunning,
  onStartTimer,
  onPauseTimer,
  onClearTimer,
  onSaveSession,
  onMarkComplete,
  onNavigatePlanner,
}: TodayPageProps) {
  const [saving, setSaving] = useState(false);
  const [manualTopicId, setManualTopicId] = useState<string>('');
  const [manualMinutes, setManualMinutes] = useState<string>('25');
  const [manualComplete, setManualComplete] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const todayTasks = plan.allocations.filter((a) => a.date === plan.today);
  const incompleteTopics = subjects.flatMap((s) =>
    s.topics
      .filter((t) => t.status !== 'completed')
      .map((t) => ({ ...t, subject_name: s.name, exam_date: s.exam_date })),
  );

  const timerMinutesRounded = Math.max(1, Math.round(elapsedSeconds / 60));

  async function handleSaveActiveTimer(markComplete: boolean) {
    if (!timer) return;
    setSaving(true);
    setFeedback(null);
    try {
      await onSaveSession({
        topic_id: timer.topicId,
        started_at: timer.startedAt,
        ended_at: new Date().toISOString(),
        minutes: timerMinutesRounded,
        mark_complete: markComplete,
      });
      onClearTimer();
      setFeedback(
        `Saved ${timerMinutesRounded} min for "${timer.topicTitle}"${
          markComplete ? ' and marked it complete.' : '.'
        }`,
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleManualLog(e: React.FormEvent) {
    e.preventDefault();
    const topicId = Number(manualTopicId || incompleteTopics[0]?.id);
    const mins = Number(manualMinutes);
    if (!Number.isInteger(topicId) || topicId <= 0) return;
    if (!Number.isInteger(mins) || mins <= 0) return;

    setSaving(true);
    setFeedback(null);
    try {
      const end = new Date();
      const start = new Date(end.getTime() - mins * 60_000);
      await onSaveSession({
        topic_id: topicId,
        started_at: start.toISOString(),
        ended_at: end.toISOString(),
        minutes: mins,
        mark_complete: manualComplete,
      });
      setFeedback(`Logged ${mins} min session.`);
      setManualComplete(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="stack">
      <div className="page-header" style={{ marginBottom: 4 }}>
        <div>
          <h1>Today&apos;s Focus</h1>
          <p>
            {formatShortDate(plan.today)} · Start a timer, save sessions explicitly, and
            mark completed topics.
          </p>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onNavigatePlanner}
          >
            Open Planner
          </button>
        </div>
      </div>

      {feedback && <div className="banner banner-success">{feedback}</div>}

      {/* Active Study Timer Panel */}
      <div className="timer-card" aria-live="polite">
        <div>
          <div style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#94a3b8' }}>
            {timer ? `Study Timer · ${timer.subjectName}` : 'Study Timer'}
          </div>
          <div className="timer-clock">{formatClock(elapsedSeconds)}</div>
          <div className="timer-meta">
            {timer
              ? `${timer.topicTitle} (${isTimerRunning ? 'Running' : 'Paused'} · saved in browser)`
              : 'Pick a task below and click Start Timer to begin tracking.'}
          </div>
        </div>

        <div className="header-actions">
          {timer ? (
            <>
              {isTimerRunning ? (
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={saving}
                  onClick={onPauseTimer}
                >
                  Pause
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={saving}
                  onClick={() =>
                    onStartTimer(timer.topicId, timer.topicTitle, timer.subjectName)
                  }
                >
                  Resume
                </button>
              )}
              <button
                type="button"
                className="btn btn-success"
                disabled={saving}
                onClick={() => handleSaveActiveTimer(false)}
              >
                Save {timerMinutesRounded}m
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={saving}
                onClick={() => handleSaveActiveTimer(true)}
              >
                Save &amp; Complete
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ color: '#cbd5e1' }}
                disabled={saving}
                onClick={onClearTimer}
              >
                Discard
              </button>
            </>
          ) : null}
        </div>
      </div>

      {/* Ordered Tasks for Today */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Scheduled for Today ({todayTasks.length})</h2>
            <p className="card-subtitle">
              Ordered by earliest exam deadline, highest difficulty, then topic ID
            </p>
          </div>
        </div>

        {todayTasks.length === 0 ? (
          <div className="empty-state" style={{ padding: 28 }}>
            <h3>No tasks scheduled for today</h3>
            <p>
              Either you have completed today&apos;s plan, set today&apos;s capacity to 0, or
              haven&apos;t generated a schedule yet.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={onNavigatePlanner}
            >
              Go to Planner
            </button>
          </div>
        ) : (
          <div className="list">
            {todayTasks.map((task, idx) => {
              const isActive = timer?.topicId === task.topic_id;
              return (
                <div key={task.id} className="list-row">
                  <div className="list-row-main">
                    <div className="list-row-title">
                      <span className="badge badge-neutral mono">#{idx + 1}</span>
                      <span>{task.topic_title}</span>
                      <span className={`badge diff-${task.difficulty}`}>
                        {difficultyLabel(task.difficulty)}
                      </span>
                      {isActive && <span className="badge badge-primary">Active</span>}
                    </div>
                    <div className="list-row-meta">
                      <span>{task.subject_name}</span>
                      <span>Planned today: {formatMinutes(task.minutes)}</span>
                      <span>Total remaining: {formatMinutes(task.remaining_minutes)}</span>
                      <span>Exam: {task.exam_date || 'Not set'}</span>
                    </div>
                  </div>
                  <div className="list-row-actions">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() =>
                        onStartTimer(task.topic_id, task.topic_title, task.subject_name)
                      }
                    >
                      {isActive && isTimerRunning ? 'Running…' : 'Start Timer'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={saving}
                      onClick={() => onMarkComplete(task.topic_id)}
                    >
                      Mark Complete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Manual Session Entry */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Log Study Time Manually</h2>
            <p className="card-subtitle">
              Record time spent away from the browser timer
            </p>
          </div>
        </div>
        {incompleteTopics.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
            All topics are complete — nothing left to log.
          </p>
        ) : (
          <form className="form-grid" onSubmit={handleManualLog}>
            <div className="field">
              <label htmlFor="manual-topic">Topic</label>
              <select
                id="manual-topic"
                value={manualTopicId || String(incompleteTopics[0].id)}
                onChange={(e) => setManualTopicId(e.target.value)}
              >
                {incompleteTopics.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.subject_name} — {t.title} ({t.remaining_minutes}m left)
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="manual-minutes">Minutes studied</label>
              <input
                id="manual-minutes"
                type="number"
                min={1}
                max={600}
                value={manualMinutes}
                onChange={(e) => setManualMinutes(e.target.value)}
                required
              />
            </div>
            <div className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingBottom: 8 }}>
              <input
                id="manual-complete"
                type="checkbox"
                checked={manualComplete}
                onChange={(e) => setManualComplete(e.target.checked)}
              />
              <label htmlFor="manual-complete" style={{ margin: 0 }}>
                Mark topic complete
              </label>
            </div>
            <div>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                Log Session
              </button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
