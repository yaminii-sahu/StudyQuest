import type { PlanResponse } from '../api.ts';
import { Icon } from '../components/Illustrations.tsx';
import { difficultyLabel, formatMinutes, formatShortDate } from '../utils/format.ts';

interface MyPlanPageProps {
  plan: PlanResponse;
  busy: boolean;
  onPreviewReplan: (fromDate: string) => void;
  onToggleAllocation: (id: number, completed: boolean) => Promise<void>;
  onCompleteBacklogChapter: (chapterId: number) => Promise<void>;
  onOpenChapter: (chapterId: number) => void;
  onOpenSyllabus: () => void;
}

function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export function MyPlanPage({
  plan,
  busy,
  onPreviewReplan,
  onToggleAllocation,
  onCompleteBacklogChapter,
  onOpenChapter,
  onOpenSyllabus,
}: MyPlanPageProps) {
  const tomorrow = addDays(plan.today, 1);

  return (
    <section className="stack">
      <div className="page-header" style={{ marginBottom: 4 }}>
        <div>
          <h1>My Plan</h1>
          <p>
            Daily study limit: {formatMinutes(plan.default_daily_minutes)}/day · Click any chapter to open AI chat, notes &amp; quiz.
          </p>
        </div>
        <div className="header-actions">
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => onPreviewReplan(tomorrow)}>
            Missed Today? Replan
          </button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => onPreviewReplan(plan.today)}>
            <Icon name="reset" size={14} />
            <span>Generate / Replan</span>
          </button>
        </div>
      </div>

      {plan.revision_days && plan.revision_days.length > 0 && (
        <div className="card">
          <div className="card-header" style={{ marginBottom: 8 }}>
            <div>
              <h2 className="card-title-row">Saved Revision Days ({plan.revision_days.length})</h2>
              <p className="card-subtitle">Dedicated revision days reserved before your exams.</p>
            </div>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {plan.revision_days.map((rd, idx) => (
              <span key={`${rd.date}-${rd.subject}-${idx}`} className="badge badge-primary">
                {formatShortDate(rd.date)} — {rd.subject}
              </span>
            ))}
          </div>
        </div>
      )}

      {(plan.shortage_minutes ?? 0) > 0 && (
        <div className="banner banner-warning" style={{ marginBottom: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', width: '100%' }}>
            <div>
              <strong>
                Not enough time before exam — short by {((plan.shortage_minutes ?? 0) / 60).toFixed(1).replace(/\.0$/, '')} hr(s) ({formatMinutes(plan.shortage_minutes ?? 0)})
              </strong>
              <div style={{ fontSize: 13, marginTop: 2 }}>
                Raise your daily study limit in Settings or click Generate / Replan to prioritize topics.
              </div>
            </div>
            <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => onPreviewReplan(plan.today)}>
              Adjust Plan
            </button>
          </div>
        </div>
      )}

      {plan.backlog.length > 0 && (
        <div className="card" style={{ borderColor: 'var(--danger-border)' }}>
          <div className="card-header">
            <div>
              <h2 className="card-title-row" style={{ color: 'var(--danger)' }}>
                Backlog ({plan.backlog.length})
              </h2>
              <p className="card-subtitle">
                Scheduled tasks still incomplete after their planned date has passed.
              </p>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenSyllabus}>
              Update Syllabus / Exam Dates
            </button>
          </div>
          <div className="list">
            {plan.backlog.map((item) => (
              <div key={`backlog-${item.chapter_id}`} className="list-row">
                <div className="list-row-main">
                  <div className="list-row-title">
                    <span>{item.subject_name} — {item.chapter_title}</span>
                    <span className="badge badge-danger">
                      {item.original_date ? `Planned ${formatShortDate(item.original_date)}` : 'Missed'}
                    </span>
                  </div>
                  <div className="list-row-meta">{item.message}</div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
                  <strong className="mono" style={{ color: 'var(--danger)' }}>
                    {formatMinutes(item.unscheduled_minutes)}
                  </strong>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={busy}
                    onClick={() => void onCompleteBacklogChapter(item.chapter_id)}
                  >
                    Mark Complete
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {plan.days.length === 0 ? (
        <div className="empty-state">
          <p>Add subjects and chapters in Syllabus, then generate your plan.</p>
          <button type="button" className="btn btn-primary" onClick={onOpenSyllabus}>
            Go to Syllabus
          </button>
        </div>
      ) : (
        <div className="planner-grid">
          {plan.days.map((day) => {
            const isToday = day.date === plan.today;
            const dayAllocs = plan.allocations.filter((a) => a.date === day.date);
            const pct = day.capacity > 0 ? Math.min(100, Math.round((day.allocated / day.capacity) * 100)) : 0;
            return (
              <div key={day.date} className={`day-card ${isToday ? 'today' : ''} ${day.is_past ? 'past' : ''}`}>
                <div className="day-card-header">
                  <div>
                    <div className="day-card-date">
                      {formatShortDate(day.date)}{' '}
                      {isToday && <span className="badge badge-primary">Today</span>}
                      {day.is_past && <span className="badge badge-neutral">Past</span>}
                    </div>
                    <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      {day.date}
                    </div>
                  </div>
                  <div className="day-card-cap">
                    {day.allocated}/{day.capacity}m
                  </div>
                </div>
                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${pct}%` }} />
                </div>
                {dayAllocs.length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    {day.capacity === 0 ? 'Rest day (0m)' : 'Open capacity'}
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {dayAllocs.map((a) => (
                      <div key={a.id} className="alloc-chip" style={{ opacity: a.completed ? 0.65 : 1 }}>
                        <div className="alloc-chip-top">
                          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', flex: 1 }}>
                            <input
                              type="checkbox"
                              checked={a.completed}
                              onChange={(e) => void onToggleAllocation(a.id, e.target.checked)}
                            />
                            <button
                              type="button"
                              onClick={() => onOpenChapter(a.chapter_id)}
                              style={{
                                background: 'none',
                                border: 'none',
                                padding: 0,
                                textAlign: 'left',
                                fontWeight: 700,
                                color: 'var(--text)',
                                cursor: 'pointer',
                                textDecoration: a.completed ? 'line-through' : 'none',
                                fontFamily: 'inherit',
                                fontSize: 12,
                              }}
                            >
                              {a.chapter_title}
                            </button>
                          </label>
                          <span className="mono">{a.minutes}m</span>
                        </div>
                        <div className="alloc-chip-sub">
                          {a.subject_name} · {difficultyLabel(a.difficulty)}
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
