import type { ProgressResponse } from '../api.ts';
import { Icon } from '../components/Illustrations.tsx';
import { ProgressRing } from '../components/ProgressRing.tsx';
import { formatMinutes, formatShortDate, getDaysLabel } from '../utils/format.ts';

interface ProgressPageProps {
  progress: ProgressResponse;
  onOpenSyllabus: () => void;
  onOpenChapter: (chapterId: number) => void;
}

export function ProgressPage({ progress, onOpenSyllabus, onOpenChapter }: ProgressPageProps) {
  return (
    <section className="stack">
      <div className="page-header" style={{ marginBottom: 4 }}>
        <div>
          <h1>Progress</h1>
          <p>Syllabus completion, logged study time, exam countdowns, and quiz revision flags.</p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={onOpenSyllabus}>
          Manage Syllabus
        </button>
      </div>

      <div className="summary-grid" style={{ marginBottom: 4 }}>
        <div className="summary-card">
          <div className="summary-top">
            <div className="summary-icon-badge" aria-hidden="true">
              <Icon name="book" size={20} />
            </div>
            <div>
              <div className="summary-value">{progress.completion_percent}%</div>
              <div className="summary-label">Overall Completion</div>
            </div>
          </div>
        </div>

        <div className="summary-card">
          <div className="summary-top">
            <div className="summary-icon-badge soft" aria-hidden="true">
              <Icon name="clock" size={20} />
            </div>
            <div>
              <div className="summary-value">{formatMinutes(progress.total_logged_minutes)}</div>
              <div className="summary-label">Total Logged</div>
            </div>
          </div>
        </div>

        <div className="summary-card">
          <div className="summary-top">
            <div className="summary-icon-badge halo" aria-hidden="true">
              <Icon name="check" size={20} />
            </div>
            <div>
              <div className="summary-value">
                {progress.completed_chapters} / {progress.total_chapters}
              </div>
              <div className="summary-label">Chapters Completed</div>
            </div>
          </div>
        </div>

        <div className="summary-card">
          <div className="summary-top">
            <div className="summary-icon-badge soft" aria-hidden="true">
              <Icon name="calendar" size={20} />
            </div>
            <div>
              <div className="summary-value">{formatMinutes(progress.total_remaining_minutes)}</div>
              <div className="summary-label">Work Remaining</div>
            </div>
          </div>
        </div>
      </div>

      {progress.needs_revision.length > 0 && (
        <div className="card" style={{ borderColor: 'var(--warning-border)' }}>
          <div className="card-header">
            <div>
              <h2 className="card-title-row" style={{ color: 'var(--warning)' }}>
                Chapters Needing Revision ({progress.needs_revision.length})
              </h2>
              <p className="card-subtitle">Flagged automatically when a chapter quiz score is below 70%.</p>
            </div>
          </div>
          <div className="list">
            {progress.needs_revision.map((item) => (
              <div key={item.id} className="list-row">
                <div className="list-row-main">
                  <div className="list-row-title">
                    <span>{item.chapter_title}</span>
                    <span className="badge badge-warning">
                      Quiz: {item.score}/{item.total_questions}
                    </span>
                  </div>
                  <div className="list-row-meta">{item.subject_name}</div>
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpenChapter(item.chapter_id)}>
                  Revise Now →
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-header">
          <h2 className="card-title-row">
            <span className="card-title-icon">
              <Icon name="chart" size={18} />
            </span>
            <span>Subject Progress Rings</span>
          </h2>
        </div>

        {progress.subjects.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
            No subjects yet. Add subjects in Syllabus to track progress.
          </p>
        ) : (
          <>
            <div className="rings-row" style={{ marginBottom: 20 }}>
              {progress.subjects.map((sub) => (
                <ProgressRing key={sub.subject_id} percent={sub.completion_percent} label={sub.subject_name} size={112} strokeWidth={11} />
              ))}
            </div>
            <div className="list">
              {progress.subjects.map((sub) => (
                <div key={sub.subject_id} className="list-row">
                  <div className="list-row-main">
                    <div className="list-row-title">
                      <span>{sub.subject_name}</span>
                      <span className={`badge ${sub.days_until_exam < 0 ? 'badge-neutral' : sub.days_until_exam === 0 ? 'badge-danger' : sub.days_until_exam <= 5 ? 'badge-warning' : 'badge-primary'}`}>
                        {sub.days_until_exam < 0 ? 'No exam date' : getDaysLabel(sub.days_until_exam)}
                      </span>
                    </div>
                    <div className="list-row-meta">
                      <span>Exam: {sub.exam_date ? formatShortDate(sub.exam_date) : 'Not set'}</span>
                      <span>{sub.completed_chapters}/{sub.total_chapters} chapters done</span>
                      <span>Logged: {formatMinutes(sub.logged_minutes)}</span>
                      <span>Remaining: {formatMinutes(sub.remaining_minutes)}</span>
                    </div>
                  </div>
                  <strong className="mono" style={{ color: 'var(--forest)' }}>{sub.completion_percent}%</strong>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="card">
        <div className="card-header">
          <h2 className="card-title-row">
            <span className="card-title-icon">
              <Icon name="clock" size={18} />
            </span>
            <span>Recent Study Sessions</span>
          </h2>
        </div>

        {progress.recent_sessions.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
            No completed sessions logged yet. Start a Focus timer on the Dashboard!
          </p>
        ) : (
          <div className="list">
            {progress.recent_sessions.map((se) => (
              <div key={se.id} className="list-row">
                <div className="list-row-main">
                  <div className="list-row-title">{se.chapter_title}</div>
                  <div className="list-row-meta">
                    <span>{se.subject_name}</span>
                    <span>{new Date(se.ended_at).toLocaleDateString()}</span>
                  </div>
                </div>
                <span className="badge badge-success mono">+{formatMinutes(se.minutes)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
