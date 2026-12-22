import { useState } from 'react';
import type { ParsedSubjectDraft, SyllabusChapterDraft, SyllabusTopicDraft, SyllabusUnitDraft } from '../api.ts';

interface SyllabusTreeEditorProps {
  subjects: ParsedSubjectDraft[];
  onChange: (next: ParsedSubjectDraft[]) => void;
}

function formatPagesBadge(pages?: number[]): string {
  if (!pages || pages.length === 0) return '';
  const sorted = Array.from(new Set(pages)).sort((a, b) => a - b);
  if (sorted.length === 1) return `p. ${sorted[0]}`;
  return `pp. ${sorted[0]}–${sorted[sorted.length - 1]}`;
}

function moveItem<T>(arr: T[], from: number, to: number): T[] {
  if (to < 0 || to >= arr.length) return arr;
  const copy = [...arr];
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item);
  return copy;
}

export function SyllabusTreeEditor({ subjects, onChange }: SyllabusTreeEditorProps) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  function toggle(key: string) {
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function updateSubject(sIdx: number, patch: Partial<ParsedSubjectDraft>) {
    onChange(subjects.map((s, i) => (i === sIdx ? { ...s, ...patch } : s)));
  }

  function updateUnit(sIdx: number, uIdx: number, patch: Partial<SyllabusUnitDraft>) {
    const sub = subjects[sIdx];
    const nextUnits = sub.units.map((u, i) => (i === uIdx ? { ...u, ...patch } : u));
    updateSubject(sIdx, { units: nextUnits });
  }

  function updateChapter(sIdx: number, uIdx: number, cIdx: number, patch: Partial<SyllabusChapterDraft>) {
    const unit = subjects[sIdx].units[uIdx];
    const nextChapters = unit.chapters.map((c, i) => (i === cIdx ? { ...c, ...patch } : c));
    updateUnit(sIdx, uIdx, { chapters: nextChapters });
  }

  return (
    <div className="stack" style={{ gap: 14 }}>
      {subjects.map((sub, sIdx) => {
        const sKey = `s-${sIdx}`;
        const isSubOpen = !collapsed[sKey];

        return (
          <div key={sKey} className="card" style={{ padding: 16, borderColor: sub.ambiguous ? 'var(--warning-border)' : 'var(--border)' }}>
            {/* Subject Header */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                aria-expanded={isSubOpen}
                aria-label={`${isSubOpen ? 'Collapse' : 'Expand'} subject ${sub.name}`}
                onClick={() => toggle(sKey)}
              >
                {isSubOpen ? '▾' : '▸'}
              </button>
              <input
                aria-label="Subject name"
                value={sub.name}
                onChange={(e) => updateSubject(sIdx, { name: e.target.value })}
                style={{ flex: 1, minWidth: 160, fontWeight: 700, padding: '7px 10px', borderRadius: 8, border: '1px solid var(--border-strong)' }}
              />
              <input
                aria-label="Subject code"
                value={sub.subject_code}
                onChange={(e) => updateSubject(sIdx, { subject_code: e.target.value })}
                placeholder="Code (e.g. CS201)"
                style={{ width: 130, padding: '7px 10px', borderRadius: 8, border: '1px solid var(--border-strong)', fontSize: 12.5 }}
              />
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <input
                  aria-label={`Exam date for ${sub.name}`}
                  type="date"
                  value={sub.exam_date}
                  onChange={(e) => updateSubject(sIdx, { exam_date: e.target.value })}
                  style={{ padding: '7px 10px', borderRadius: 8, border: '1px solid var(--border-strong)', fontSize: 12.5 }}
                />
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, color: 'var(--text-secondary)', cursor: 'pointer', whiteSpace: 'nowrap' }}>
                  <input
                    type="checkbox"
                    checked={!sub.exam_date}
                    onChange={(e) => {
                      if (e.target.checked) updateSubject(sIdx, { exam_date: '' });
                    }}
                  />
                  No expected date
                </label>
              </div>
              {formatPagesBadge(sub.source_pages) && (
                <span className="badge badge-neutral mono">{formatPagesBadge(sub.source_pages)}</span>
              )}
              {sub.ambiguous && (
                <span className="badge badge-warning" title={sub.ambiguity_reason || 'Review heading'}>
                  Ambiguous — review
                </span>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() =>
                  updateSubject(sIdx, {
                    units: [
                      ...sub.units,
                      {
                        number: String(sub.units.length + 1),
                        title: `Unit ${sub.units.length + 1}`,
                        source_pages: sub.source_pages,
                        chapters: [],
                        topics: [],
                      },
                    ],
                  })
                }
              >
                + Unit
              </button>
              <button
                type="button"
                className="btn btn-danger-outline btn-sm"
                onClick={() => onChange(subjects.filter((_, i) => i !== sIdx))}
                aria-label={`Delete subject ${sub.name}`}
              >
                Delete
              </button>
            </div>

            {isSubOpen && (
              <div className="stack" style={{ gap: 10, paddingLeft: 16, borderLeft: '2px solid var(--sage)' }}>
                {/* Marking scheme per subject */}
                <div style={{ padding: 10, borderRadius: 10, background: 'var(--cream)', border: '1px solid var(--border)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, flexWrap: 'wrap', gap: 6 }}>
                    <strong style={{ fontSize: 12.5 }}>
                      Marking Scheme{' '}
                      {sub.marking_scheme.length > 0 ? (
                        <span className="badge badge-success">Detected — please confirm</span>
                      ) : (
                        <span className="badge badge-warning">None detected — enter or add later</span>
                      )}
                    </strong>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() =>
                        updateSubject(sIdx, {
                          marking_scheme: [
                            ...sub.marking_scheme,
                            { question_type: 'Short Answer', marks_per_question: 2, question_count: 5 },
                          ],
                        })
                      }
                    >
                      + Mark Rule
                    </button>
                  </div>
                  {sub.marking_scheme.map((ms, mIdx) => (
                    <div key={mIdx} className="form-grid" style={{ gridTemplateColumns: 'minmax(0, 1.4fr) 85px 85px auto', alignItems: 'center', marginTop: 6 }}>
                      <input
                        aria-label="Question type"
                        value={ms.question_type}
                        onChange={(e) => {
                          const next = [...sub.marking_scheme];
                          next[mIdx] = { ...ms, question_type: e.target.value };
                          updateSubject(sIdx, { marking_scheme: next });
                        }}
                        style={{ padding: '6px 8px', borderRadius: 8, border: '1px solid var(--border-strong)', fontSize: 12.5 }}
                      />
                      <input
                        aria-label="Marks per question"
                        type="number"
                        min={1}
                        value={ms.marks_per_question}
                        onChange={(e) => {
                          const next = [...sub.marking_scheme];
                          next[mIdx] = { ...ms, marks_per_question: Number(e.target.value) || 1 };
                          updateSubject(sIdx, { marking_scheme: next });
                        }}
                        style={{ padding: '6px 8px', borderRadius: 8, border: '1px solid var(--border-strong)', fontSize: 12.5 }}
                      />
                      <input
                        aria-label="Question count"
                        type="number"
                        min={1}
                        value={ms.question_count}
                        onChange={(e) => {
                          const next = [...sub.marking_scheme];
                          next[mIdx] = { ...ms, question_count: Number(e.target.value) || 1 };
                          updateSubject(sIdx, { marking_scheme: next });
                        }}
                        style={{ padding: '6px 8px', borderRadius: 8, border: '1px solid var(--border-strong)', fontSize: 12.5 }}
                      />
                      <button
                        type="button"
                        className="btn btn-danger-outline btn-sm"
                        onClick={() =>
                          updateSubject(sIdx, {
                            marking_scheme: sub.marking_scheme.filter((_, i) => i !== mIdx),
                          })
                        }
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>

                {/* Units */}
                {sub.units.map((unit, uIdx) => {
                  const uKey = `${sKey}-u-${uIdx}`;
                  const isUnitOpen = !collapsed[uKey];
                  return (
                    <div key={uKey} style={{ padding: 12, borderRadius: 12, background: '#fff', border: `1px solid ${unit.ambiguous ? 'var(--warning-border)' : 'var(--border)'}` }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          aria-expanded={isUnitOpen}
                          aria-label={`${isUnitOpen ? 'Collapse' : 'Expand'} unit ${unit.title}`}
                          onClick={() => toggle(uKey)}
                        >
                          {isUnitOpen ? '▾' : '▸'}
                        </button>
                        <input
                          aria-label="Unit number"
                          value={unit.number ?? ''}
                          onChange={(e) => updateUnit(sIdx, uIdx, { number: e.target.value })}
                          placeholder="#"
                          style={{ width: 52, padding: '6px 8px', borderRadius: 8, border: '1px solid var(--border-strong)', fontSize: 12.5 }}
                        />
                        <input
                          aria-label="Unit title"
                          value={unit.title}
                          onChange={(e) => updateUnit(sIdx, uIdx, { title: e.target.value })}
                          style={{ flex: 1, minWidth: 150, fontWeight: 700, padding: '6px 10px', borderRadius: 8, border: '1px solid var(--border-strong)', fontSize: 13 }}
                        />
                        {formatPagesBadge(unit.source_pages) && (
                          <span className="badge badge-neutral mono">{formatPagesBadge(unit.source_pages)}</span>
                        )}
                        {unit.ambiguous && (
                          <span className="badge badge-warning" title={unit.ambiguity_reason || 'Ambiguous unit heading'}>
                            Ambiguous
                          </span>
                        )}
                        <button type="button" className="btn btn-ghost btn-sm" aria-label="Move unit up" disabled={uIdx === 0} onClick={() => updateSubject(sIdx, { units: moveItem(sub.units, uIdx, uIdx - 1) })}>↑</button>
                        <button type="button" className="btn btn-ghost btn-sm" aria-label="Move unit down" disabled={uIdx === sub.units.length - 1} onClick={() => updateSubject(sIdx, { units: moveItem(sub.units, uIdx, uIdx + 1) })}>↓</button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() =>
                            updateUnit(sIdx, uIdx, {
                              chapters: [
                                ...unit.chapters,
                                {
                                  title: 'New Chapter',
                                  syllabus_excerpt: '',
                                  estimated_minutes: 60,
                                  difficulty: 2,
                                  source_pages: unit.source_pages,
                                  topics: [],
                                },
                              ],
                            })
                          }
                        >
                          + Chapter
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() =>
                            updateUnit(sIdx, uIdx, {
                              topics: [
                                ...(unit.topics ?? []),
                                { title: 'New Topic', source_pages: unit.source_pages ?? [1] },
                              ],
                            })
                          }
                        >
                          + Topic
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger-outline btn-sm"
                          onClick={() => updateSubject(sIdx, { units: sub.units.filter((_, i) => i !== uIdx) })}
                        >
                          Delete
                        </button>
                      </div>

                      {isUnitOpen && (
                        <div className="stack" style={{ gap: 8, paddingLeft: 18, borderLeft: '2px solid var(--sage-soft)' }}>
                          {/* Explicit Chapters */}
                          {unit.chapters.map((ch, cIdx) => {
                            const cKey = `${uKey}-c-${cIdx}`;
                            const isChapOpen = !collapsed[cKey];
                            const chTopics = ch.topics ?? [];
                            return (
                              <div key={cKey} style={{ padding: 10, borderRadius: 10, background: 'var(--cream)', border: `1px solid ${ch.ambiguous ? 'var(--warning-border)' : 'var(--border)'}` }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    aria-expanded={isChapOpen}
                                    aria-label={`${isChapOpen ? 'Collapse' : 'Expand'} chapter ${ch.title}`}
                                    onClick={() => toggle(cKey)}
                                  >
                                    {isChapOpen ? '▾' : '▸'}
                                  </button>
                                  <input
                                    aria-label="Chapter title"
                                    value={ch.title}
                                    onChange={(e) => updateChapter(sIdx, uIdx, cIdx, { title: e.target.value })}
                                    style={{ flex: 1, minWidth: 140, fontWeight: 600, padding: '6px 8px', borderRadius: 8, border: '1px solid var(--border-strong)', fontSize: 12.5 }}
                                  />
                                  <input
                                    aria-label="Estimated minutes"
                                    type="number"
                                    min={5}
                                    max={600}
                                    value={ch.estimated_minutes}
                                    onChange={(e) => updateChapter(sIdx, uIdx, cIdx, { estimated_minutes: Number(e.target.value) || 60 })}
                                    style={{ width: 68, padding: '6px 8px', borderRadius: 8, border: '1px solid var(--border-strong)', fontSize: 12 }}
                                  />
                                  <select
                                    aria-label="Difficulty"
                                    value={ch.difficulty}
                                    onChange={(e) => updateChapter(sIdx, uIdx, cIdx, { difficulty: Number(e.target.value) as 1 | 2 | 3 })}
                                    style={{ padding: '6px 8px', borderRadius: 8, border: '1px solid var(--border-strong)', fontSize: 12 }}
                                  >
                                    <option value={1}>Easy</option>
                                    <option value={2}>Medium</option>
                                    <option value={3}>Hard</option>
                                  </select>
                                  {formatPagesBadge(ch.source_pages) && (
                                    <span className="badge badge-neutral mono">{formatPagesBadge(ch.source_pages)}</span>
                                  )}
                                  {ch.ambiguous && <span className="badge badge-warning">Ambiguous</span>}
                                  <button type="button" className="btn btn-ghost btn-sm" aria-label="Move chapter up" disabled={cIdx === 0} onClick={() => updateUnit(sIdx, uIdx, { chapters: moveItem(unit.chapters, cIdx, cIdx - 1) })}>↑</button>
                                  <button type="button" className="btn btn-ghost btn-sm" aria-label="Move chapter down" disabled={cIdx === unit.chapters.length - 1} onClick={() => updateUnit(sIdx, uIdx, { chapters: moveItem(unit.chapters, cIdx, cIdx + 1) })}>↓</button>
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    onClick={() =>
                                      updateChapter(sIdx, uIdx, cIdx, {
                                        topics: [...chTopics, { title: 'New Topic', source_pages: ch.source_pages ?? [1] }],
                                      })
                                    }
                                  >
                                    + Topic
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-danger-outline btn-sm"
                                    onClick={() => updateUnit(sIdx, uIdx, { chapters: unit.chapters.filter((_, i) => i !== cIdx) })}
                                  >
                                    Delete
                                  </button>
                                </div>

                                {isChapOpen && chTopics.length > 0 && (
                                  <div className="stack" style={{ gap: 6, marginTop: 8, paddingLeft: 20 }}>
                                    {chTopics.map((topic: SyllabusTopicDraft, tIdx: number) => (
                                      <div key={tIdx} style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                        <input
                                          aria-label={`Topic ${tIdx + 1}`}
                                          value={topic.title}
                                          onChange={(e) => {
                                            const next = [...chTopics];
                                            next[tIdx] = { ...topic, title: e.target.value };
                                            updateChapter(sIdx, uIdx, cIdx, { topics: next });
                                          }}
                                          style={{ flex: 1, minWidth: 140, padding: '5px 8px', borderRadius: 8, border: '1px solid var(--border-strong)', fontSize: 12.5 }}
                                        />
                                        {formatPagesBadge(topic.source_pages) && (
                                          <span className="badge badge-neutral mono">{formatPagesBadge(topic.source_pages)}</span>
                                        )}
                                        <button type="button" className="btn btn-ghost btn-sm" aria-label="Move topic up" disabled={tIdx === 0} onClick={() => updateChapter(sIdx, uIdx, cIdx, { topics: moveItem(chTopics, tIdx, tIdx - 1) })}>↑</button>
                                        <button type="button" className="btn btn-ghost btn-sm" aria-label="Move topic down" disabled={tIdx === chTopics.length - 1} onClick={() => updateChapter(sIdx, uIdx, cIdx, { topics: moveItem(chTopics, tIdx, tIdx + 1) })}>↓</button>
                                        <button
                                          type="button"
                                          className="btn btn-danger-outline btn-sm"
                                          onClick={() => updateChapter(sIdx, uIdx, cIdx, { topics: chTopics.filter((_, i) => i !== tIdx) })}
                                        >
                                          Delete
                                        </button>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })}

                          {/* Direct Unit Topics (when syllabus has no chapter headings) */}
                          {(unit.topics ?? []).length > 0 && (
                            <div className="stack" style={{ gap: 6, padding: 8, borderRadius: 10, background: 'var(--cream)', border: '1px solid var(--border)' }}>
                              <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-muted)' }}>
                                Unit Topics (no chapter headings in PDF)
                              </div>
                              {(unit.topics ?? []).map((topic, tIdx) => (
                                <div key={tIdx} style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                  <input
                                    aria-label={`Unit topic ${tIdx + 1}`}
                                    value={topic.title}
                                    onChange={(e) => {
                                      const next = [...(unit.topics ?? [])];
                                      next[tIdx] = { ...topic, title: e.target.value };
                                      updateUnit(sIdx, uIdx, { topics: next });
                                    }}
                                    style={{ flex: 1, minWidth: 140, padding: '5px 8px', borderRadius: 8, border: '1px solid var(--border-strong)', fontSize: 12.5 }}
                                  />
                                  {formatPagesBadge(topic.source_pages) && (
                                    <span className="badge badge-neutral mono">{formatPagesBadge(topic.source_pages)}</span>
                                  )}
                                  <button type="button" className="btn btn-ghost btn-sm" aria-label="Move unit topic up" disabled={tIdx === 0} onClick={() => updateUnit(sIdx, uIdx, { topics: moveItem(unit.topics ?? [], tIdx, tIdx - 1) })}>↑</button>
                                  <button type="button" className="btn btn-ghost btn-sm" aria-label="Move unit topic down" disabled={tIdx === (unit.topics ?? []).length - 1} onClick={() => updateUnit(sIdx, uIdx, { topics: moveItem(unit.topics ?? [], tIdx, tIdx + 1) })}>↓</button>
                                  <button
                                    type="button"
                                    className="btn btn-danger-outline btn-sm"
                                    onClick={() => updateUnit(sIdx, uIdx, { topics: (unit.topics ?? []).filter((_, i) => i !== tIdx) })}
                                  >
                                    Delete
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
