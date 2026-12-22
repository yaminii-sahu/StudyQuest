import { useEffect, useRef, useState } from 'react';
import type { Allocation, PlanResponse, ProgressResponse, Subject } from '../api.ts';
import {
  FilledCalendarIcon,
  HeaderWatercolorWash,
  Icon,
  MountainMotivationCard,
  SleepingCatIllustration,
  SparkleStar,
  StudyDeskIllustration,
} from '../components/Illustrations.tsx';
import { PomodoroTimer } from '../components/PomodoroTimer.tsx';
import { ProgressRing } from '../components/ProgressRing.tsx';
import type { PageId } from '../components/Sidebar.tsx';
import { formatMinutes, formatShortDate } from '../utils/format.ts';

interface DashboardPageProps {
  studentName: string;
  plan: PlanResponse;
  progress: ProgressResponse;
  subjects: Subject[];
  busy: boolean;
  onNavigate: (page: PageId) => void;
  onOpenSyllabusSetup: () => void;
  onOpenChapter: (chapterId: number) => void;
  onOpenReplan: (fromDate?: string) => void;
  onGeneratePlan: (fromDate?: string) => void;
  onToggleChapterComplete: (chapterId: number, completed: boolean) => Promise<void>;
  onSaveSession: (input: {
    chapter_id: number;
    started_at: string;
    ended_at: string;
    minutes: number;
  }) => Promise<void>;
}

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good Morning';
  if (hour < 17) return 'Good Afternoon';
  return 'Good Evening';
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'SQ';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function DashboardPage({
  studentName,
  plan,
  progress,
  subjects,
  busy,
  onNavigate,
  onOpenSyllabusSetup,
  onOpenChapter,
  onOpenReplan,
  onGeneratePlan,
  onToggleChapterComplete,
  onSaveSession,
}: DashboardPageProps) {
  const [focusChapter, setFocusChapter] = useState<{
    id: number;
    title: string;
    nonce: number;
  } | null>(null);
  const [activeChapterId, setActiveChapterId] = useState<number | null>(null);
  const [completingIds, setCompletingIds] = useState<Record<number, boolean>>({});
  const [exitingIds, setExitingIds] = useState<Record<number, boolean>>({});
  const [enteringIds, setEnteringIds] = useState<Record<number, boolean>>({});
  const [showTodayDetails, setShowTodayDetails] = useState(false);
  const prevVisibleIdsRef = useRef<number[]>([]);

  const todayLoggedMinutes = progress.recent_sessions
    .filter((s) => s.ended_at.slice(0, 10) === plan.today)
    .reduce((sum, s) => sum + s.minutes, 0);

  const upcomingExams = progress.subjects
    .filter((s) => s.days_until_exam >= 0)
    .sort((a, b) => a.days_until_exam - b.days_until_exam);
  const nextExam = upcomingExams[0] ?? progress.subjects[0] ?? null;

  const todayAllocations = plan.allocations.filter((a) => a.date === plan.today);
  const incompleteToday = todayAllocations.filter((a) => a.chapter_status !== 'completed');
  const visibleToday = incompleteToday.slice(0, 3);
  const visibleKey = visibleToday.map((t) => t.id).join(',');

  useEffect(() => {
    const currentIds = visibleToday.map((t) => t.id);
    const prevIds = prevVisibleIdsRef.current;
    if (prevIds.length > 0) {
      const newlyAdded = currentIds.filter((id) => !prevIds.includes(id));
      if (newlyAdded.length > 0) {
        const nextMap: Record<number, boolean> = {};
        newlyAdded.forEach((id) => {
          nextMap[id] = true;
        });
        setEnteringIds(nextMap);
        const timer = window.setTimeout(() => setEnteringIds({}), 320);
        prevVisibleIdsRef.current = currentIds;
        return () => window.clearTimeout(timer);
      }
    }
    prevVisibleIdsRef.current = currentIds;
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleKey]);

  async function handleCompleteTask(task: Allocation, animateRemoval: boolean) {
    const isDone = task.chapter_status === 'completed';
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!animateRemoval || isDone || reducedMotion) {
      await onToggleChapterComplete(task.chapter_id, !isDone);
      return;
    }

    setCompletingIds((prev) => ({ ...prev, [task.id]: true }));
    window.setTimeout(() => {
      setExitingIds((prev) => ({ ...prev, [task.id]: true }));
    }, 220);
    window.setTimeout(() => {
      void onToggleChapterComplete(task.chapter_id, true).finally(() => {
        setCompletingIds((prev) => {
          const copy = { ...prev };
          delete copy[task.id];
          return copy;
        });
        setExitingIds((prev) => {
          const copy = { ...prev };
          delete copy[task.id];
          return copy;
        });
      });
    }, 520);
  }

  function renderPlanRow(task: Allocation, animateRemoval: boolean) {
    const isCompleting = Boolean(completingIds[task.id]);
    const isExiting = Boolean(exitingIds[task.id]);
    const isEntering = animateRemoval && Boolean(enteringIds[task.id]);
    const isActive = activeChapterId === task.chapter_id || task.chapter_status === 'in_progress';
    const isDone = task.chapter_status === 'completed' || isCompleting;

    return (
      <div
        key={task.id}
        className={`plan-row ${isActive && !isDone ? 'active' : ''} ${isDone ? 'completed' : ''} ${isExiting ? 'plan-row-exiting' : ''} ${isEntering ? 'plan-row-entering' : ''}`}
      >
        <button
          type="button"
          className={`plan-check-btn ${isDone ? 'completed' : isActive ? 'in-progress' : ''}`}
          aria-label={
            isDone
              ? `Mark ${task.chapter_title} incomplete`
              : `Mark ${task.chapter_title} complete`
          }
          disabled={busy || isCompleting}
          onClick={() => void handleCompleteTask(task, animateRemoval)}
        >
          {isDone && <Icon name="check" size={12} />}
        </button>

        <button
          type="button"
          className="plan-row-title"
          style={{ background: 'none', border: 'none', textAlign: 'left', padding: 0, cursor: 'pointer', fontFamily: 'inherit' }}
          title="Open chapter AI chat, notes & quiz"
          onClick={() => {
            setShowTodayDetails(false);
            onOpenChapter(task.chapter_id);
          }}
        >
          {task.subject_name} – {task.chapter_title}
        </button>

        <div className="plan-row-meta">
          {isActive && !isDone ? (
            <span className="status-pill-green">In Progress</span>
          ) : (
            <span className="plan-duration">{formatMinutes(task.minutes)}</span>
          )}
          <button
            type="button"
            className={`play-circle-btn ${activeChapterId === task.chapter_id ? 'active' : ''}`}
            aria-label={`Start focus session for ${task.chapter_title}`}
            onClick={() => {
              setActiveChapterId((prev) => (prev === task.chapter_id ? null : task.chapter_id));
              setFocusChapter({ id: task.chapter_id, title: task.chapter_title, nonce: Date.now() });
            }}
          >
            <Icon name={activeChapterId === task.chapter_id ? 'pause' : 'play'} size={12} />
          </button>
        </div>
      </div>
    );
  }

  const upcomingDays = plan.days
    .filter((d) => d.date > plan.today)
    .map((d) => ({
      date: d.date,
      items: plan.allocations.filter((a) => a.date === d.date),
    }))
    .filter((d) => d.items.length > 0)
    .slice(0, 4);

  const displayName = studentName.trim() || 'Student';

  return (
    <div className="dashboard-shell">
      <HeaderWatercolorWash />
      <header className="dashboard-header">
        <div className="mobile-top-brand">StudyQuest</div>
        <div className="greeting-block">
          <h1 className="greeting-title">
            <span>
              {getGreeting()}, {displayName}!
            </span>
            <SparkleStar size={26} />
          </h1>
          <p className="greeting-subtitle">Keep going — your goals are within reach.</p>
        </div>

        <div className="header-right">
          <StudyDeskIllustration />
          <div className="header-actions-group">
            <button
              type="button"
              className="icon-circle-btn"
              aria-label={
                progress.backlog.length > 0
                  ? `${progress.backlog.length} backlog alerts — view plan`
                  : 'View schedule alerts'
              }
              onClick={() => onNavigate('plan')}
            >
              <Icon name="bell" size={19} />
              {progress.backlog.length > 0 && <span className="notif-dot" aria-hidden="true" />}
            </button>
            <button
              type="button"
              className="avatar-circle"
              aria-label={`Profile settings for ${displayName}`}
              title={`Profile: ${displayName}`}
              onClick={() => onNavigate('settings')}
            >
              {getInitials(displayName)}
            </button>
          </div>
        </div>
      </header>

      {subjects.length === 0 && (
        <div className="banner banner-info" role="status" style={{ position: 'relative', zIndex: 1, alignItems: 'center' }}>
          <div>
            <strong>No syllabus uploaded yet.</strong> Upload your university syllabus PDF(s) to
            generate your daily study plan, notes, quizzes, and doubt-assistant context.
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={onOpenSyllabusSetup}>
            Upload syllabus
          </button>
        </div>
      )}

      {progress.backlog.length > 0 && (
        <div className="banner banner-warning" role="status" style={{ position: 'relative', zIndex: 1 }}>
          <div>
            <strong>
              {progress.backlog.length} chapter{progress.backlog.length === 1 ? '' : 's'} need attention
            </strong>{' '}
            — some remaining work cannot fit before the exam with the current daily limit.
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpenReplan(plan.today)}>
            Replan Now
          </button>
        </div>
      )}

      {/* Row 1: 4 Summary Cards */}
      <section className="summary-grid" aria-label="Study summary">
        <div className="summary-card">
          <div className="summary-top">
            <div className="summary-icon-badge" aria-hidden="true">
              <Icon name="book" size={20} />
            </div>
            <div>
              <div className="summary-value">{progress.completion_percent}%</div>
              <div className="summary-label">Syllabus Completed</div>
            </div>
          </div>
          <div className="progress-track" role="progressbar" aria-valuenow={progress.completion_percent} aria-valuemin={0} aria-valuemax={100}>
            <div className="progress-fill" style={{ width: `${progress.completion_percent}%` }} />
          </div>
        </div>

        <div className="summary-card">
          {todayLoggedMinutes > 0 && <span className="summary-pill">+{todayLoggedMinutes}m</span>}
          <div className="summary-top">
            <div className="summary-icon-badge soft" aria-hidden="true">
              <Icon name="clock" size={22} />
            </div>
            <div>
              <div className="summary-value">{todayLoggedMinutes > 0 ? formatMinutes(todayLoggedMinutes) : '0m'}</div>
              <div className="summary-label">Study Time Today</div>
            </div>
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Daily limit: {formatMinutes(plan.default_daily_minutes)}
          </div>
        </div>

        <div className="summary-card">
          <div className="summary-top">
            <div className="summary-icon-badge halo" aria-hidden="true">
              <Icon name="check" size={22} />
            </div>
            <div>
              <div className="summary-value">
                {progress.completed_chapters} / {progress.total_chapters}
              </div>
              <div className="summary-label">Topics Done</div>
            </div>
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            {Math.max(0, progress.total_chapters - progress.completed_chapters)} remaining
          </div>
        </div>

        {nextExam && (
          <div className="summary-card">
            <div className="summary-top">
              <div className="summary-calendar-icon" aria-hidden="true">
                <FilledCalendarIcon size={44} />
              </div>
              <div>
                <div className="summary-label" style={{ marginTop: 0, fontWeight: 600 }}>
                  Exam in
                </div>
                <div className="summary-value">
                  {nextExam.days_until_exam <= 0
                    ? 'Today'
                    : `${nextExam.days_until_exam} Day${nextExam.days_until_exam === 1 ? '' : 's'}`}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                  {nextExam.subject_name}
                </div>
              </div>
            </div>
            <div className="exam-underline" aria-hidden="true" />
          </div>
        )}
      </section>

      {/* Row 2: Today's Plan | Focus Timer | Motivation Card */}
      <section className="middle-grid">
        <div className="card today-plan-card">
          <div className="card-header">
            <h2 className="card-title-row">
              <span className="card-title-icon">
                <Icon name="calendar" size={18} />
              </span>
              <span>Today&apos;s Plan</span>
            </h2>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              <span className="plan-date-pill">{formatShortDate(plan.today)}</span>
              <button
                type="button"
                className="view-link"
                onClick={() => setShowTodayDetails(true)}
              >
                View Details →
              </button>
            </div>
          </div>

          {todayAllocations.length === 0 ? (
            <div className="empty-state" style={{ padding: '24px 16px', flex: 1, display: 'grid', placeItems: 'center' }}>
              <div>
                <p style={{ margin: '0 0 10px', color: 'var(--text-secondary)', fontSize: 14 }}>
                  {subjects.length === 0
                    ? 'Import a syllabus to build your daily study schedule.'
                    : 'All tasks for today are complete or unscheduled.'}
                </p>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={busy}
                  onClick={() => (subjects.length === 0 ? onNavigate('syllabus') : onGeneratePlan(plan.today))}
                >
                  {subjects.length === 0 ? 'Go to Syllabus' : 'Generate Plan'}
                </button>
              </div>
            </div>
          ) : visibleToday.length === 0 ? (
            <div className="empty-state" style={{ padding: '24px 16px', flex: 1, display: 'grid', placeItems: 'center' }}>
              <div>
                <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 40, height: 40, borderRadius: '50%', background: 'var(--sage-soft)', color: 'var(--forest)', marginBottom: 8 }}>
                  <Icon name="check" size={20} />
                </div>
                <p style={{ margin: 0, fontWeight: 700, fontSize: 15, color: 'var(--forest)' }}>
                  All done for today!
                </p>
              </div>
            </div>
          ) : (
            <div className="plan-rows">
              {visibleToday.map((task) => renderPlanRow(task, true))}
            </div>
          )}

          <div className="replan-btn-wrap">
            <button type="button" className="btn-replan" disabled={busy} onClick={() => onOpenReplan(plan.today)}>
              <Icon name="reset" size={15} />
              <span>Replan Schedule</span>
            </button>
          </div>
        </div>

        <PomodoroTimer
          externalChapter={focusChapter}
          onSessionComplete={(payload) => void onSaveSession(payload)}
        />

        <MountainMotivationCard />
      </section>

      {/* Row 3: Subject Progress | Upcoming Schedule | Quick Actions */}
      <section className="bottom-grid">
        <div className="card" style={{ overflow: 'hidden' }}>
          <div className="card-header">
            <h2 className="card-title-row">
              <span className="card-title-icon">
                <Icon name="chart" size={18} />
              </span>
              <span>Subject Progress</span>
            </h2>
            <button type="button" className="view-link" onClick={() => onNavigate('progress')}>
              View Details →
            </button>
          </div>

          {(() => {
            const ringSubjects =
              progress.subjects.length > 0
                ? progress.subjects
                : subjects.map((s) => {
                    const total = s.chapters.reduce((sum, c) => sum + c.estimated_minutes, 0);
                    const done = s.chapters.reduce(
                      (sum, c) => sum + Math.max(0, c.estimated_minutes - c.remaining_minutes),
                      0,
                    );
                    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
                    return {
                      subject_id: s.id,
                      subject_name: s.name,
                      completion_percent: pct,
                    };
                  });
            return ringSubjects.length === 0 ? (
              <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
                Add subjects in Syllabus to view progress rings.
              </p>
            ) : (
              <div className="rings-row">
                {ringSubjects.slice(0, 3).map((sub) => (
                  <ProgressRing key={sub.subject_id} percent={sub.completion_percent} label={sub.subject_name} />
                ))}
              </div>
            );
          })()}
        </div>

        <div className="card">
          <div className="card-header">
            <h2 className="card-title-row">
              <span className="card-title-icon">
                <Icon name="calendar" size={18} />
              </span>
              <span>Upcoming Schedule</span>
            </h2>
          </div>

          {upcomingDays.length === 0 ? (
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
              No upcoming sessions scheduled yet.
            </p>
          ) : (
            <div className="timeline">
              {upcomingDays.slice(0, 3).map((d) => (
                <div key={d.date} className="timeline-item">
                  <span className="timeline-dot" aria-hidden="true" />
                  <span className="timeline-date">{formatShortDate(d.date)}</span>
                  <div className="timeline-content">
                    <div className="timeline-subject">{d.items[0].subject_name}</div>
                    <div className="timeline-sub">
                      {d.items[0].chapter_title}
                      {d.items.length > 1 ? ` +${d.items.length - 1} more` : ''}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <h2 className="card-title-row">
              <span className="card-title-icon">
                <Icon name="bolt" size={17} />
              </span>
              <span>Quick Actions</span>
            </h2>
          </div>
          <div className="quick-actions">
            <button type="button" className="quick-btn quick-btn-primary" disabled={busy} onClick={() => onGeneratePlan(plan.today)}>
              <SparkleStar size={14} color="#F4BC62" />
              <span>Generate Plan</span>
            </button>
            <button type="button" className="quick-btn quick-btn-secondary" onClick={() => onNavigate('syllabus')}>
              <Icon name="plus" size={15} />
              <span>Add Subject</span>
            </button>
            <button type="button" className="quick-btn quick-btn-secondary" onClick={() => onNavigate('plan')}>
              <Icon name="calendar" size={15} />
              <span>View Calendar</span>
            </button>
          </div>
        </div>
      </section>

      <div className="mobile-cat-card" aria-label="Encouragement">
        <p className="mobile-cat-text">You&apos;re doing great!</p>
        <SleepingCatIllustration />
      </div>

      {showTodayDetails && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="today-details-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowTodayDetails(false);
          }}
        >
          <div className="modal-panel">
            <div className="modal-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <div>
                <h2 id="today-details-title">Today&apos;s Full Schedule</h2>
                <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
                  {formatShortDate(plan.today)} · {todayAllocations.length - incompleteToday.length}/{todayAllocations.length} completed
                </p>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setShowTodayDetails(false)}
              >
                Close
              </button>
            </div>
            <div className="modal-body">
              {todayAllocations.length === 0 ? (
                <p style={{ margin: 0, fontSize: 14, color: 'var(--text-secondary)' }}>
                  No tasks scheduled for today yet.
                </p>
              ) : (
                <div className="plan-rows">
                  {todayAllocations.map((task) => renderPlanRow(task, false))}
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setShowTodayDetails(false);
                  onNavigate('plan');
                }}
              >
                Open My Plan
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setShowTodayDetails(false)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
