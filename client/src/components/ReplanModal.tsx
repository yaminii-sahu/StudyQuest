import { useEffect } from 'react';
import type { PlanPreviewResponse } from '../api.ts';
import { formatMinutes, formatShortDate } from '../utils/format.ts';

interface ReplanModalProps {
  preview: PlanPreviewResponse | null;
  committing: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ReplanModal({
  preview,
  committing,
  onConfirm,
  onCancel,
}: ReplanModalProps) {
  useEffect(() => {
    if (!preview) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !committing) onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [preview, committing, onCancel]);

  if (!preview) return null;

  const { summary, warnings, backlog } = preview;
  const changes = [
    ...summary.added_allocations.map((c) => ({ ...c, kind: 'Added' as const })),
    ...summary.updated_allocations.map((c) => ({ ...c, kind: 'Updated' as const })),
    ...summary.removed_allocations.map((c) => ({ ...c, kind: 'Removed' as const })),
  ].sort((a, b) => (a.date === b.date ? a.chapter_id - b.chapter_id : a.date < b.date ? -1 : 1));

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="replan-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !committing) onCancel();
      }}
    >
      <div className="modal-panel">
        <div className="modal-header">
          <h2 id="replan-modal-title">Review Replan Changes</h2>
          <p style={{ margin: '2px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
            Scheduling from {formatShortDate(preview.from_date)} ({preview.from_date}) · Past days remain untouched
          </p>
        </div>

        <div className="modal-body stack">
          {warnings.length > 0 && (
            <div className="banner banner-warning" style={{ marginBottom: 0 }}>
              <div>
                <strong>Attention needed</strong>
                <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                  {warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
            <div className="summary-card" style={{ minHeight: 'auto', padding: 12 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)' }}>PAST KEPT</div>
              <div style={{ fontSize: 20, fontWeight: 800 }}>{summary.unchanged_past_allocations}</div>
            </div>
            <div className="summary-card" style={{ minHeight: 'auto', padding: 12 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)' }}>TOTAL MINUTES</div>
              <div style={{ fontSize: 18, fontWeight: 800 }}>
                {formatMinutes(summary.total_before_minutes)} → {formatMinutes(summary.total_after_minutes)}
              </div>
            </div>
            <div className="summary-card" style={{ minHeight: 'auto', padding: 12 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)' }}>BACKLOG</div>
              <div style={{ fontSize: 20, fontWeight: 800, color: summary.backlog_minutes > 0 ? 'var(--danger)' : 'var(--green)' }}>
                {formatMinutes(summary.backlog_minutes)}
              </div>
            </div>
          </div>

          <div>
            <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>Before / After Changes ({changes.length})</h3>
            {changes.length === 0 ? (
              <div className="banner banner-info" style={{ marginBottom: 0 }}>
                No changes from the current saved schedule.
              </div>
            ) : (
              <div style={{ border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
                <table className="diff-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Chapter</th>
                      <th>Before</th>
                      <th>After</th>
                      <th>Change</th>
                    </tr>
                  </thead>
                  <tbody>
                    {changes.slice(0, 40).map((c, idx) => (
                      <tr key={`${c.date}-${c.chapter_id}-${idx}`}>
                        <td className="mono">{c.date}</td>
                        <td>
                          <strong>{c.chapter_title}</strong>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{c.subject_name}</div>
                        </td>
                        <td className="mono">{formatMinutes(c.before_minutes)}</td>
                        <td className="mono">{formatMinutes(c.after_minutes)}</td>
                        <td>
                          <span
                            className={`badge ${
                              c.kind === 'Added'
                                ? 'badge-success'
                                : c.kind === 'Removed'
                                  ? 'badge-danger'
                                  : 'badge-primary'
                            }`}
                          >
                            {c.kind}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {backlog.length > 0 && (
            <div className="list">
              {backlog.map((item) => (
                <div key={`${item.chapter_id}-${item.reason}`} className="list-row">
                  <div className="list-row-main">
                    <div className="list-row-title">
                      <span>{item.chapter_title}</span>
                      <span className={`badge ${item.reason === 'overdue' ? 'badge-danger' : 'badge-warning'}`}>
                        {item.reason === 'overdue' ? 'Overdue' : 'Overflow'}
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
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" disabled={committing} onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" disabled={committing} onClick={onConfirm}>
            {committing ? 'Saving…' : 'Confirm & Save Plan'}
          </button>
        </div>
      </div>
    </div>
  );
}
