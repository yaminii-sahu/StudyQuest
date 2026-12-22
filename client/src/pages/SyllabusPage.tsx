import { useState } from 'react';
import {
  api,
  localTodayIso,
  type MarkingSchemeEntry,
  type Subject,
  type SyllabusUnitDraft,
} from '../api.ts';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { Icon } from '../components/Illustrations.tsx';
import { difficultyLabel, formatMinutes, formatShortDate } from '../utils/format.ts';

interface SyllabusPageProps {
  subjects: Subject[];
  defaultUniversity: string;
  defaultCourse: string;
  defaultSemester: string;
  onRefresh: () => Promise<void>;
  onOpenChapter: (chapterId: number) => void;
  onOpenUploadNewSyllabus: (replaceExisting: boolean) => void;
}

export function SyllabusPage({
  subjects,
  defaultUniversity,
  defaultCourse,
  defaultSemester,
  onRefresh,
  onOpenChapter,
  onOpenUploadNewSyllabus,
}: SyllabusPageProps) {
  const [selectedSubjectId, setSelectedSubjectId] = useState<number | null>(
    subjects[0]?.id ?? null,
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // New subject form
  const [name, setName] = useState('');
  const [university, setUniversity] = useState(defaultUniversity);
  const [course, setCourse] = useState(defaultCourse);
  const [semester, setSemester] = useState(defaultSemester);
  const [examDate, setExamDate] = useState('');
  const [dailyLimit, setDailyLimit] = useState('180');

  // Syllabus paste/upload & editable preview
  const [rawSyllabus, setRawSyllabus] = useState('');
  const [previewUnits, setPreviewUnits] = useState<SyllabusUnitDraft[] | null>(null);
  const [replaceExisting, setReplaceExisting] = useState(false);

  // Marking scheme editor
  const [schemeEntries, setSchemeEntries] = useState<MarkingSchemeEntry[]>([
    { question_type: 'Short Answer', marks_per_question: 1, question_count: 10 },
    { question_type: 'Analytical', marks_per_question: 4, question_count: 5 },
    { question_type: 'Long Essay', marks_per_question: 8, question_count: 2 },
  ]);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [confirmReplaceAll, setConfirmReplaceAll] = useState(false);

  const selected = subjects.find((s) => s.id === selectedSubjectId) ?? subjects[0] ?? null;

  async function handleCreateSubject(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !examDate) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const created = await api.createSubject({
        name: name.trim(),
        university: university.trim(),
        course: course.trim(),
        semester: semester.trim(),
        exam_date: examDate,
        daily_study_limit: dailyLimit ? Number(dailyLimit) : null,
      });
      await onRefresh();
      setSelectedSubjectId(created.id);
      setName('');
      setExamDate('');
      setMessage(`Created subject "${created.name}". Now paste or upload its syllabus below.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create subject.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePreviewPaste() {
    if (!rawSyllabus.trim()) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await api.previewSyllabusText(rawSyllabus);
      setPreviewUnits(res.units);
      setMessage(`Extracted ${res.units.length} unit(s). Review and edit below before saving.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to extract syllabus.');
    } finally {
      setBusy(false);
    }
  }

  async function handleFileUpload(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await api.previewSyllabusFile(file);
      const extractedUnits = res.subjects[0]?.units ?? [];
      setRawSyllabus(res.raw_text);
      setPreviewUnits(extractedUnits);
      setMessage(`Extracted ${extractedUnits.length} unit(s) from "${res.filename}". Review and edit before saving.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse file.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSavePreview() {
    if (!selected || !previewUnits) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await api.saveSyllabus(selected.id, {
        raw_text: rawSyllabus,
        units: previewUnits,
        replace_existing: replaceExisting,
      });
      setPreviewUnits(null);
      setRawSyllabus('');
      await onRefresh();
      setMessage(`Saved syllabus units and chapters to "${selected.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save syllabus.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveScheme(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await api.saveMarkingScheme(selected.id, { entries: schemeEntries });
      await onRefresh();
      setMessage(`Saved marking scheme for "${selected.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save marking scheme.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSchemeUpload(file: File | undefined) {
    if (!selected || !file) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await api.uploadMarkingScheme(selected.id, file);
      if (res.entries.length > 0) {
        setSchemeEntries(res.entries);
        setMessage(`Parsed ${res.entries.length} marking-scheme row(s). Review and click Save Marking Scheme.`);
      } else {
        setMessage('Uploaded file read, but no mark pattern was auto-detected. Please add rows manually.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload marking scheme.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteSubject() {
    if (confirmDeleteId === null) return;
    setBusy(true);
    setError(null);
    try {
      await api.deleteSubject(confirmDeleteId);
      setConfirmDeleteId(null);
      setSelectedSubjectId(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete subject.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="stack">
      <div className="page-header" style={{ marginBottom: 4 }}>
        <div>
          <h1>Syllabus &amp; Marking Schemes</h1>
          <p>
            Upload a syllabus PDF, review the extracted hierarchy before saving, and supply your
            university&apos;s marking scheme.
          </p>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => onOpenUploadNewSyllabus(false)}
          >
            Upload Syllabus PDF
          </button>
          {subjects.length > 0 && (
            <button
              type="button"
              className="btn btn-danger-outline btn-sm"
              onClick={() => setConfirmReplaceAll(true)}
            >
              Remove Current &amp; Upload New
            </button>
          )}
        </div>
      </div>

      {message && <div className="banner banner-success">{message}</div>}
      {error && <div className="banner banner-danger" role="alert">{error}</div>}

      {/* Create Subject */}
      <div className="card">
        <h2 className="card-title-row" style={{ marginBottom: 12 }}>
          <Icon name="plus" size={16} />
          <span>Add University Subject</span>
        </h2>
        <form className="form-grid" onSubmit={(e) => void handleCreateSubject(e)}>
          <div className="field">
            <label htmlFor="syl-name">Subject name</label>
            <input id="syl-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Data Structures" required />
          </div>
          <div className="field">
            <label htmlFor="syl-uni">University</label>
            <input id="syl-uni" value={university} onChange={(e) => setUniversity(e.target.value)} placeholder="State University" />
          </div>
          <div className="field">
            <label htmlFor="syl-course">Course</label>
            <input id="syl-course" value={course} onChange={(e) => setCourse(e.target.value)} placeholder="B.Sc. CS" />
          </div>
          <div className="field">
            <label htmlFor="syl-sem">Semester</label>
            <input id="syl-sem" value={semester} onChange={(e) => setSemester(e.target.value)} placeholder="Semester 3" />
          </div>
          <div className="field">
            <label htmlFor="syl-exam">Exam date</label>
            <input id="syl-exam" type="date" value={examDate} onChange={(e) => setExamDate(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="syl-limit">Daily limit (min)</label>
            <input id="syl-limit" type="number" min={0} max={960} value={dailyLimit} onChange={(e) => setDailyLimit(e.target.value)} />
          </div>
          <div>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              Add Subject
            </button>
          </div>
        </form>
      </div>

      {subjects.length > 0 && (
        <>
          {/* Subject selector pills */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {subjects.map((sub) => (
              <button
                key={sub.id}
                type="button"
                className={`btn ${selected?.id === sub.id ? 'btn-primary' : 'btn-secondary'} btn-sm`}
                onClick={() => {
                  setSelectedSubjectId(sub.id);
                  setPreviewUnits(null);
                  if (sub.marking_scheme && sub.marking_scheme.length > 0) {
                    setSchemeEntries(sub.marking_scheme);
                  }
                }}
              >
                {sub.name}
              </button>
            ))}
          </div>

          {selected && (
            <div className="stack">
              {/* Subject Details + Chapter List */}
              <div className="card">
                <div className="card-header">
                  <div>
                    <h2 className="card-title-row">{selected.name}</h2>
                    <p className="card-subtitle">
                      {[selected.university, selected.course, selected.semester].filter(Boolean).join(' · ') || 'University details not set'} ·{' '}
                      {selected.exam_date ? `Exam ${formatShortDate(selected.exam_date)} (${selected.exam_date})` : 'Exam date not set'}
                    </p>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                      <label htmlFor="subject-exam-date-edit" style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                        Exam date:
                      </label>
                      <input
                        id="subject-exam-date-edit"
                        type="date"
                        min={localTodayIso()}
                        value={selected.exam_date}
                        onChange={(e) => {
                          const nextDate = e.target.value;
                          void api.updateSubject(selected.id, { exam_date: nextDate }).then(() => onRefresh());
                        }}
                        style={{ padding: '5px 8px', borderRadius: 8, border: '1px solid var(--border-strong)', fontSize: 12.5 }}
                      />
                      {selected.exam_date && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => void api.updateSubject(selected.id, { exam_date: '' }).then(() => onRefresh())}
                        >
                          Clear date
                        </button>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-danger-outline btn-sm"
                    onClick={() => setConfirmDeleteId(selected.id)}
                  >
                    Delete Subject
                  </button>
                </div>

                {selected.chapters.length === 0 ? (
                  <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
                    No chapters yet. Paste or upload a syllabus below to extract units and chapters.
                  </p>
                ) : (
                  <div className="list">
                    {selected.chapters.map((ch) => (
                      <div key={ch.id} className={`list-row ${ch.status === 'completed' ? 'completed' : ''}`}>
                        <div className="list-row-main">
                          <div className="list-row-title">
                            <span>{ch.title}</span>
                            <span className={`badge diff-${ch.difficulty}`}>{difficultyLabel(ch.difficulty)}</span>
                            <span className={`badge ${ch.status === 'completed' ? 'badge-success' : 'badge-neutral'}`}>
                              {ch.status === 'completed' ? 'Done' : ch.status === 'in_progress' ? 'In Progress' : 'To Do'}
                            </span>
                          </div>
                          <div className="list-row-meta">
                            <span>Est. {formatMinutes(ch.estimated_minutes)}</span>
                            <span>Left: {formatMinutes(ch.remaining_minutes)}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => onOpenChapter(ch.id)}
                        >
                          Open Chapter (AI Chat / Notes / Quiz) →
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Paste or Upload Syllabus */}
              <div className="card">
                <h2 className="card-title-row" style={{ marginBottom: 6 }}>
                  <Icon name="book" size={17} />
                  <span>Import Syllabus (Paste or Upload PDF / TXT)</span>
                </h2>
                <p className="card-subtitle" style={{ marginBottom: 12 }}>
                  Units and chapters are extracted into an editable preview so you can fix mistakes before saving.
                </p>

                <div className="field" style={{ marginBottom: 10 }}>
                  <label htmlFor="syllabus-file">Upload PDF / TXT / MD</label>
                  <input
                    id="syllabus-file"
                    type="file"
                    accept=".pdf,.txt,.md"
                    onChange={(e) => void handleFileUpload(e.target.files?.[0])}
                  />
                </div>

                <div className="field" style={{ marginBottom: 12 }}>
                  <label htmlFor="syllabus-paste">Or paste syllabus text</label>
                  <textarea
                    id="syllabus-paste"
                    rows={5}
                    placeholder={'Unit 1: Relational Model\n1. Keys and Constraints\n2. Relational Algebra\nUnit 2: Normalization\n1. Functional Dependencies'}
                    value={rawSyllabus}
                    onChange={(e) => setRawSyllabus(e.target.value)}
                    style={{
                      fontFamily: 'inherit',
                      fontSize: 13,
                      padding: 10,
                      borderRadius: 10,
                      border: '1px solid var(--border-strong)',
                    }}
                  />
                </div>

                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busy || !rawSyllabus.trim()}
                  onClick={() => void handlePreviewPaste()}
                >
                  Extract Editable Preview
                </button>

                {previewUnits && (
                  <div style={{ marginTop: 18, paddingTop: 16, borderTop: '1px solid var(--border)' }} className="stack">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                      <h3 style={{ margin: 0, fontSize: 15 }}>Editable Extraction Preview</h3>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
                        <input
                          type="checkbox"
                          checked={replaceExisting}
                          onChange={(e) => setReplaceExisting(e.target.checked)}
                        />
                        Replace existing chapters
                      </label>
                    </div>

                    {previewUnits.map((unit, uIdx) => (
                      <div key={uIdx} style={{ padding: 12, borderRadius: 12, background: 'var(--cream)', border: '1px solid var(--border)' }}>
                        <div className="field" style={{ marginBottom: 10 }}>
                          <label htmlFor={`u-${uIdx}`}>Unit Title</label>
                          <input
                            id={`u-${uIdx}`}
                            value={unit.title}
                            onChange={(e) => {
                              const next = [...previewUnits];
                              next[uIdx] = { ...unit, title: e.target.value };
                              setPreviewUnits(next);
                            }}
                          />
                        </div>
                        <div className="list">
                          {unit.chapters.map((ch, cIdx) => (
                            <div key={cIdx} className="form-grid" style={{ gridTemplateColumns: 'minmax(0, 1.8fr) 90px 110px auto', alignItems: 'center' }}>
                              <input
                                aria-label={`Chapter ${cIdx + 1} title`}
                                value={ch.title}
                                onChange={(e) => {
                                  const next = [...previewUnits];
                                  const chs = [...unit.chapters];
                                  chs[cIdx] = { ...ch, title: e.target.value };
                                  next[uIdx] = { ...unit, chapters: chs };
                                  setPreviewUnits(next);
                                }}
                                style={{ padding: '7px 10px', borderRadius: 8, border: '1px solid var(--border-strong)' }}
                              />
                              <input
                                aria-label={`Chapter ${cIdx + 1} minutes`}
                                type="number"
                                min={5}
                                max={600}
                                value={ch.estimated_minutes}
                                onChange={(e) => {
                                  const next = [...previewUnits];
                                  const chs = [...unit.chapters];
                                  chs[cIdx] = { ...ch, estimated_minutes: Number(e.target.value) || 60 };
                                  next[uIdx] = { ...unit, chapters: chs };
                                  setPreviewUnits(next);
                                }}
                                style={{ padding: '7px 10px', borderRadius: 8, border: '1px solid var(--border-strong)' }}
                              />
                              <select
                                aria-label={`Chapter ${cIdx + 1} difficulty`}
                                value={ch.difficulty}
                                onChange={(e) => {
                                  const next = [...previewUnits];
                                  const chs = [...unit.chapters];
                                  chs[cIdx] = { ...ch, difficulty: Number(e.target.value) as 1 | 2 | 3 };
                                  next[uIdx] = { ...unit, chapters: chs };
                                  setPreviewUnits(next);
                                }}
                                style={{ padding: '7px 10px', borderRadius: 8, border: '1px solid var(--border-strong)' }}
                              >
                                <option value={1}>Easy (1)</option>
                                <option value={2}>Medium (2)</option>
                                <option value={3}>Hard (3)</option>
                              </select>
                              <button
                                type="button"
                                className="btn btn-danger-outline btn-sm"
                                onClick={() => {
                                  const next = [...previewUnits];
                                  next[uIdx] = { ...unit, chapters: unit.chapters.filter((_, idx) => idx !== cIdx) };
                                  setPreviewUnits(next);
                                }}
                              >
                                Remove
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}

                    <div className="header-actions">
                      <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void handleSavePreview()}>
                        Save Units &amp; Chapters
                      </button>
                      <button type="button" className="btn btn-secondary" onClick={() => setPreviewUnits(null)}>
                        Cancel Preview
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Marking Scheme */}
              <div className="card">
                <h2 className="card-title-row" style={{ marginBottom: 6 }}>
                  <Icon name="chart" size={17} />
                  <span>University Marking Scheme</span>
                </h2>
                <p className="card-subtitle" style={{ marginBottom: 12 }}>
                  {selected.marking_scheme
                    ? 'Exam-oriented notes will be organized strictly by these supplied marks.'
                    : 'No marking scheme saved yet. Supply one below before generating exam-oriented notes.'}
                </p>

                <div className="field" style={{ marginBottom: 12 }}>
                  <label htmlFor="scheme-file">Upload marking scheme file (.pdf / .txt)</label>
                  <input
                    id="scheme-file"
                    type="file"
                    accept=".pdf,.txt,.md"
                    onChange={(e) => void handleSchemeUpload(e.target.files?.[0])}
                  />
                </div>

                <form onSubmit={(e) => void handleSaveScheme(e)} className="stack" style={{ gap: 10 }}>
                  {schemeEntries.map((entry, idx) => (
                    <div key={idx} className="form-grid" style={{ gridTemplateColumns: 'minmax(0, 1.5fr) 110px 110px auto', alignItems: 'end' }}>
                      <div className="field">
                        <label htmlFor={`ms-type-${idx}`}>Question type</label>
                        <input
                          id={`ms-type-${idx}`}
                          value={entry.question_type}
                          onChange={(e) => {
                            const next = [...schemeEntries];
                            next[idx] = { ...entry, question_type: e.target.value };
                            setSchemeEntries(next);
                          }}
                          required
                        />
                      </div>
                      <div className="field">
                        <label htmlFor={`ms-marks-${idx}`}>Marks / Q</label>
                        <input
                          id={`ms-marks-${idx}`}
                          type="number"
                          min={1}
                          max={100}
                          value={entry.marks_per_question}
                          onChange={(e) => {
                            const next = [...schemeEntries];
                            next[idx] = { ...entry, marks_per_question: Number(e.target.value) || 1 };
                            setSchemeEntries(next);
                          }}
                          required
                        />
                      </div>
                      <div className="field">
                        <label htmlFor={`ms-count-${idx}`}># Questions</label>
                        <input
                          id={`ms-count-${idx}`}
                          type="number"
                          min={1}
                          max={100}
                          value={entry.question_count}
                          onChange={(e) => {
                            const next = [...schemeEntries];
                            next[idx] = { ...entry, question_count: Number(e.target.value) || 1 };
                            setSchemeEntries(next);
                          }}
                          required
                        />
                      </div>
                      <button
                        type="button"
                        className="btn btn-danger-outline btn-sm"
                        onClick={() => setSchemeEntries(schemeEntries.filter((_, i) => i !== idx))}
                        disabled={schemeEntries.length <= 1}
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                  <div className="header-actions">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() =>
                        setSchemeEntries([
                          ...schemeEntries,
                          { question_type: 'Short Answer', marks_per_question: 2, question_count: 5 },
                        ])
                      }
                    >
                      + Add Row
                    </button>
                    <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                      Save Marking Scheme
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </>
      )}

      <ConfirmDialog
        open={confirmDeleteId !== null}
        title="Delete subject?"
        description="This permanently deletes the subject, its chapters, notes, quiz history, and scheduled sessions."
        confirmLabel="Delete"
        busy={busy}
        onConfirm={() => void handleDeleteSubject()}
        onCancel={() => setConfirmDeleteId(null)}
      />

      <ConfirmDialog
        open={confirmReplaceAll}
        title="Remove current syllabus and upload a new one?"
        description="This deletes all current subjects, units, chapters, topics, notes, quizzes, and chat history so you can upload a fresh syllabus PDF."
        confirmLabel="Remove & Upload New"
        tone="danger"
        busy={busy}
        onConfirm={async () => {
          setBusy(true);
          try {
            await api.removeCurrentSyllabus();
            setConfirmReplaceAll(false);
            await onRefresh();
            onOpenUploadNewSyllabus(true);
          } finally {
            setBusy(false);
          }
        }}
        onCancel={() => setConfirmReplaceAll(false)}
      />
    </section>
  );
}
