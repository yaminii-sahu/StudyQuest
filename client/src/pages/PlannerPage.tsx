import type { PlanResponse } from '../../../shared/types.ts';
import { addDaysIso } from '../../../shared/validation.ts';
import { ProgressBar } from '../components/ProgressBar.tsx';
import {
  difficultyLabel,
  formatMinutes,
  formatShortDate,
} from '../utils/format.ts';

interface PlannerPageProps {
  plan: PlanResponse;
  busy: boolean;
  onPreviewReplan: (fromDate: string) => void;
  onNavigateSubjects: () => void;
}

export function PlannerPage({
  plan,
  busy,
  onPreviewReplan,
  onNavigateSubjects,
}: PlannerPageProps) {
  const tomorrow = addDaysIso(plan.today, 1);

  return (
    <section className="stack">
      <div className="page-header" style={{ marginBottom: 4 }}>
        <div>
          <h1>Planner</h1>
          <p>
            Default capacity: {formatMinutes(plan.default_daily_minutes)}/day · Exam days
            are excluded by default.
          </p>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy}
            onClick={() => onPreviewReplan(tomorrow)}
          >
            Missed Today? Replan from Tomorrow
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => onPreviewReplan(plan.today)}
          >
            Generate / Replan from Today
          </button>
        </div>
      </div>

      {plan.backlog.length > 0 && (
        <div className="card" style={{ borderColor: 'var(--danger-border)' }}>
          <div className="card-header">
            <div>
              <h2 className="card-title" style={{ color: 'var(--danger)' }}>
                Unscheduled Backlog ({plan.backlog.length})
              </h2>
              <p className="card-subtitle">
                Overdue topics are flagged for a new deadline rather than silently scheduled
                after the exam.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onNavigateSubjects}
            >
              Update Deadlines
            </button>
          </div>
          <div className="list">
            {plan.backlog.map((item) => (
              <div key={`${item.topic_id}-${item.reason}`} className="list-row">
                <div className="list-row-main">
                  <div className="list-row-title">
                    <span>{item.topic_title}</span>
                    <span
                      className={`badge ${
                        item.reason === 'overdue' ? 'badge-danger' : 'badge-warning'
                      }`}
                    >
                      {item.reason === 'overdue' ? 'Overdue' : 'Insufficient Capacity'}
                    </span>
                  </div>
                  <div className="list-row-meta">{item.message}</div>
                </div>
                <strong className="mono" style={{ color: 'var(--danger)' }}>
                  {formatMinutes(item.unscheduled_minutes)}
                </strong>
              </div>
            ))}
          </div>
        </div>
      )}

      {plan.days.length === 0 ? (
        <div className="empty-state">
          <h3>No schedule days to display yet</h3>
          <p>Create a subject and topics, then click Generate / Replan from Today.</p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={onNavigateSubjects}
          >
            Go to Subjects
          </button>
        </div>
      ) : (
        <div className="planner-grid">
          {plan.days.map((day) => {
            const isToday = day.date === plan.today;
            const dayAllocs = plan.allocations.filter((a) => a.date === day.date);
            const pct =
              day.capacity > 0
                ? Math.min(100, Math.round((day.allocated / day.capacity) * 100))
                : day.allocated > 0
                  ? 100
                  : 0;
            const tone =
              day.allocated > day.capacity
                ? 'danger'
                : pct === 100
                  ? 'success'
                  : 'primary';

            return (
              <div
                key={day.date}
                className={`day-card ${isToday ? 'today' : ''} ${day.is_past ? 'past' : ''}`}
              >
                <div className="day-card-header">
                  <div>
                    <div className="day-card-date">
                      {formatShortDate(day.date)}{' '}
                      {isToday && <span className="badge badge-primary">Today</span>}
                      {day.is_past && <span className="badge badge-neutral">Past</span>}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }} className="mono">
                      {day.date}
                    </div>
                  </div>
                  <div className="day-card-cap">
                    {day.allocated}/{day.capacity}m
                  </div>
                </div>

                <ProgressBar
                  percent={pct}
                  tone={tone}
                  label={`Capacity used on ${day.date}`}
                />

                {dayAllocs.length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '6px 0' }}>
                    {day.capacity === 0 ? 'No study capacity (0m)' : 'Open capacity'}
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {dayAllocs.map((a) => (
                      <div key={a.id} className="alloc-chip">
                        <div className="alloc-chip-top">
                          <span>{a.topic_title}</span>
                          <span className="mono">{a.minutes}m</span>
                        </div>
                        <div className="alloc-chip-sub">
                          {a.subject_name} · {difficultyLabel(a.difficulty)} · Exam{' '}
                          {a.exam_date}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
