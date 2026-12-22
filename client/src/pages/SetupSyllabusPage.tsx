import { useRef, useState } from 'react';
import {
  api,
  type ParsedSubjectDraft,
  type User,
} from '../api.ts';
import { CompassLogo, Icon, SleepingCatIllustration, SparkleStar } from '../components/Illustrations.tsx';
import { SyllabusTreeEditor } from '../components/SyllabusTreeEditor.tsx';

interface UploadStatus {
  id: string;
  file: File;
  filename: string;
  progress: number;
  status: 'uploading' | 'ready' | 'error';
  error?: string;
  pageCount?: number;
}

interface SetupSyllabusPageProps {
  user: User;
  replaceMode?: boolean;
  onComplete: (updatedUser: User) => Promise<void>;
  onSkip: () => void;
}

type InputMode = 'upload' | 'paste' | 'manual';

function makeId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function SetupSyllabusPage({
  user,
  replaceMode = false,
  onComplete,
  onSkip,
}: SetupSyllabusPageProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [inputMode, setInputMode] = useState<InputMode>('upload');
  const [dragging, setDragging] = useState(false);
  const [uploads, setUploads] = useState<UploadStatus[]>([]);
  const [parsedSubjects, setParsedSubjects] = useState<ParsedSubjectDraft[]>([]);

  const [pastedText, setPastedText] = useState('');
  const [extractingPaste, setExtractingPaste] = useState(false);

  const [manualName, setManualName] = useState('');
  const [manualCode, setManualCode] = useState('');
  const [manualExamDate, setManualExamDate] = useState('');
  const [manualUnitTitle, setManualUnitTitle] = useState('Unit 1: Core Topics');
  const [manualChapterTitle, setManualChapterTitle] = useState('');

  const [university, setUniversity] = useState(user.university || '');
  const [course, setCourse] = useState(user.course || '');
  const [semester, setSemester] = useState(user.semester || '');
  const [dailyLimit, setDailyLimit] = useState(String(user.default_daily_minutes || 180));

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [parserNotice, setParserNotice] = useState<string | null>(null);

  function appendExtractedResult(res: {
    raw_text: string;
    subjects: Array<{
      name: string;
      subject_code: string;
      source_pages: number[];
      ambiguous?: boolean;
      ambiguity_reason?: string;
      units: ParsedSubjectDraft['units'];
    }>;
    marking_scheme: ParsedSubjectDraft['marking_scheme'];
    parser_notice?: string;
  }) {
    const newDrafts: ParsedSubjectDraft[] = res.subjects.map((sub) => ({
      name: sub.name,
      subject_code: sub.subject_code || '',
      source_pages: sub.source_pages || [],
      ambiguous: sub.ambiguous,
      ambiguity_reason: sub.ambiguity_reason,
      exam_date: '',
      daily_study_limit: Number(dailyLimit) || 180,
      raw_text: res.raw_text,
      marking_scheme: res.marking_scheme || [],
      units: sub.units.map((u) => ({
        number: u.number || '',
        title: u.title,
        source_pages: u.source_pages || [],
        ambiguous: u.ambiguous,
        ambiguity_reason: u.ambiguity_reason,
        chapters: (u.chapters || []).map((c) => ({
          title: c.title,
          syllabus_excerpt: c.syllabus_excerpt || '',
          estimated_minutes: c.estimated_minutes || 60,
          difficulty: c.difficulty || 2,
          source_pages: c.source_pages || [],
          ambiguous: c.ambiguous,
          ambiguity_reason: c.ambiguity_reason,
          topics: c.topics || [],
        })),
        topics: u.topics || [],
      })),
    }));

    setParsedSubjects((prev) => [...prev, ...newDrafts]);
    if (res.parser_notice) {
      setParserNotice(res.parser_notice);
    }
  }

  async function processFile(file: File, existingId?: string) {
    const id = existingId ?? makeId();
    const initial: UploadStatus = {
      id,
      file,
      filename: file.name,
      progress: 12,
      status: 'uploading',
    };
    setUploads((prev) =>
      existingId ? prev.map((u) => (u.id === existingId ? initial : u)) : [...prev, initial],
    );

    try {
      const res = await api.previewSyllabusFile(file, (pct) => {
        setUploads((prev) =>
          prev.map((u) => (u.id === id ? { ...u, progress: Math.max(12, pct) } : u)),
        );
      });

      appendExtractedResult(res);
      setUploads((prev) =>
        prev.map((u) =>
          u.id === id
            ? { ...u, progress: 100, status: 'ready', pageCount: res.page_count, error: undefined }
            : u,
        ),
      );
    } catch (err) {
      setUploads((prev) =>
        prev.map((u) =>
          u.id === id
            ? {
                ...u,
                progress: 100,
                status: 'error',
                error: err instanceof Error ? err.message : 'Extraction failed. Please retry.',
              }
            : u,
        ),
      );
    }
  }

  function handleFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setFormError(null);
    Array.from(fileList).forEach((f) => void processFile(f));
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  async function handleExtractPaste() {
    if (!pastedText.trim()) return;
    setFormError(null);
    setExtractingPaste(true);
    try {
      const res = await api.previewSyllabusTextStructured(pastedText);
      appendExtractedResult(res);
      setPastedText('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not extract pasted syllabus.');
    } finally {
      setExtractingPaste(false);
    }
  }

  function handleAddManualSubject(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!manualName.trim()) {
      setFormError('Please enter a subject name.');
      return;
    }
    const newSubject: ParsedSubjectDraft = {
      name: manualName.trim(),
      subject_code: manualCode.trim(),
      source_pages: [],
      exam_date: manualExamDate,
      daily_study_limit: Number(dailyLimit) || 180,
      raw_text: '',
      marking_scheme: [],
      units: [
        {
          number: '1',
          title: manualUnitTitle.trim() || 'Unit 1: Core Topics',
          source_pages: [],
          chapters: manualChapterTitle.trim()
            ? [
                {
                  title: manualChapterTitle.trim(),
                  syllabus_excerpt: manualChapterTitle.trim(),
                  estimated_minutes: 60,
                  difficulty: 2,
                  source_pages: [],
                  topics: [],
                },
              ]
            : [],
          topics: [],
        },
      ],
    };
    setParsedSubjects((prev) => [...prev, newSubject]);
    setManualName('');
    setManualCode('');
    setManualExamDate('');
    setManualChapterTitle('');
  }

  async function handleConfirmSave() {
    setFormError(null);
    if (parsedSubjects.length === 0) {
      setFormError('Upload a PDF/image, paste text, or add at least one subject manually before confirming.');
      return;
    }
    for (const sub of parsedSubjects) {
      if (!sub.name.trim()) {
        setFormError('Every subject must have a name.');
        return;
      }
    }

    setSaving(true);
    try {
      const res = await api.saveOnboardingSyllabus({
        university: university.trim(),
        course: course.trim(),
        semester: semester.trim(),
        default_daily_minutes: Number(dailyLimit) || 180,
        replace_existing: replaceMode,
        subjects: parsedSubjects.map((s) => ({
          name: s.name.trim(),
          subject_code: s.subject_code.trim(),
          source_pages: s.source_pages,
          exam_date: s.exam_date,
          daily_study_limit: Number(dailyLimit) || 180,
          raw_text: s.raw_text,
          marking_scheme: s.marking_scheme.filter((m) => m.question_type.trim() && m.marks_per_question > 0),
          units: s.units
            .filter((u) => u.title.trim().length > 0)
            .map((u) => ({
              ...u,
              title: u.title.trim().slice(0, 400),
              chapters: u.chapters
                .filter((c) => c.title.trim().length > 0)
                .map((c) => ({
                  ...c,
                  title: c.title.trim().slice(0, 400),
                  topics: (c.topics ?? [])
                    .filter((t) => t.title.trim().length > 0)
                    .map((t) => ({ ...t, title: t.title.trim().slice(0, 500) })),
                })),
              topics: (u.topics ?? [])
                .filter((t) => t.title.trim().length > 0)
                .map((t) => ({ ...t, title: t.title.trim().slice(0, 500) })),
            })),
        })),
      });
      await onComplete(res.user);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save confirmed syllabus.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'grid',
        gridTemplateColumns: 'minmax(240px, 280px) minmax(0, 1fr)',
        background: 'var(--cream)',
      }}
      className="auth-layout"
    >
      <aside
        style={{
          background: 'var(--forest)',
          color: 'var(--cream)',
          padding: '28px 20px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          gap: 20,
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 24 }}>
            <CompassLogo size={40} />
            <div>
              <div style={{ fontSize: 19, fontWeight: 800, color: '#fff' }}>StudyQuest</div>
              <div style={{ fontSize: 12, color: 'var(--sage)' }}>Plan. Study. Achieve.</div>
            </div>
          </div>
          <div style={{ fontSize: 13, lineHeight: 1.55, color: 'var(--sage)' }}>
            <strong style={{ color: '#fff', display: 'block', marginBottom: 6 }}>
              {replaceMode ? 'Upload New Syllabus' : `Welcome, ${user.name}!`}
            </strong>
            Upload a syllabus PDF or photo, paste text, or build your subject tree manually.
            Review everything before confirming.
          </div>
        </div>

        <div className="sidebar-cat-card" style={{ margin: 0, minHeight: 230 }}>
          <p className="sidebar-cat-text">You&apos;re doing great!</p>
          <SleepingCatIllustration />
        </div>
      </aside>

      <main style={{ padding: '28px 36px 48px', maxWidth: 1040, width: '100%', margin: '0 auto' }}>
        <div className="page-header" style={{ marginBottom: 14 }}>
          <div>
            <h1 style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span>{replaceMode ? 'Replace syllabus with new syllabus' : 'Set up your syllabus'}</span>
              <SparkleStar size={24} />
            </h1>
            <p>
              Choose how you&apos;d like to add your syllabus: upload a PDF or image, paste syllabus
              text, or add subjects manually.
            </p>
          </div>
          <button type="button" className="btn btn-ghost" onClick={onSkip}>
            {replaceMode ? 'Cancel' : 'Skip for now'}
          </button>
        </div>

        {/* Mode Selector Tabs */}
        <div className="tab-bar" role="tablist" aria-label="Syllabus input method">
          <button
            type="button"
            role="tab"
            aria-selected={inputMode === 'upload'}
            className={`tab-btn ${inputMode === 'upload' ? 'active' : ''}`}
            onClick={() => setInputMode('upload')}
          >
            Upload PDF or Image
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={inputMode === 'paste'}
            className={`tab-btn ${inputMode === 'paste' ? 'active' : ''}`}
            onClick={() => setInputMode('paste')}
          >
            Paste Text
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={inputMode === 'manual'}
            className={`tab-btn ${inputMode === 'manual' ? 'active' : ''}`}
            onClick={() => setInputMode('manual')}
          >
            Add Manually
          </button>
        </div>

        {parserNotice && (
          <div className="banner banner-info" role="status">
            {parserNotice}
          </div>
        )}

        {formError && (
          <div className="banner banner-danger" role="alert">
            {formError}
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.md"
          multiple
          className="sr-only"
          aria-label="Choose syllabus PDF or image files"
          onChange={(e) => handleFiles(e.target.files)}
        />

        {/* TAB 1: Drag-and-drop PDF or Image Upload */}
        {inputMode === 'upload' && (
          <div
            className="card"
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              handleFiles(e.dataTransfer.files);
            }}
            style={{
              border: `2px dashed ${dragging ? 'var(--forest)' : 'var(--sage)'}`,
              background: dragging ? 'var(--sage-soft)' : 'var(--card)',
              textAlign: 'center',
              padding: '30px 24px',
              marginBottom: 18,
            }}
          >
            <div style={{ margin: '0 auto 10px', width: 50, height: 50, borderRadius: 999, background: 'var(--sage-soft)', color: 'var(--forest)', display: 'grid', placeItems: 'center' }}>
              <Icon name="book" size={24} />
            </div>
            <h2 style={{ margin: '0 0 6px', fontSize: 18, fontWeight: 700 }}>
              Drag &amp; drop syllabus PDF or image(s) here
            </h2>
            <p style={{ margin: '0 0 14px', fontSize: 13.5, color: 'var(--text-secondary)' }}>
              Supports <strong>.pdf</strong>, <strong>.png / .jpg / .webp</strong> (images), or <strong>.txt / .md</strong> · up to 15 MB each
            </p>
            <button type="button" className="btn btn-primary" onClick={() => fileInputRef.current?.click()}>
              {uploads.length > 0 ? 'Choose PDF or Image' : 'Choose PDF or Image'}
            </button>
          </div>
        )}

        {/* TAB 2: Paste Syllabus Text */}
        {inputMode === 'paste' && (
          <div className="card" style={{ marginBottom: 18 }}>
            <h2 className="card-title-row" style={{ marginBottom: 8, fontSize: 16 }}>
              Paste Syllabus Text
            </h2>
            <div className="field" style={{ marginBottom: 12 }}>
              <label htmlFor="paste-syllabus-box">Syllabus content</label>
              <textarea
                id="paste-syllabus-box"
                rows={6}
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                placeholder={'Subject: Data Structures (CS201)\nUnit 1: Linear Structures\n1. Arrays and Linked Lists\n2. Stacks and Queues'}
                style={{ fontFamily: 'inherit', fontSize: 13, padding: 10, borderRadius: 10, border: '1px solid var(--border-strong)' }}
              />
            </div>
            <button
              type="button"
              className="btn btn-primary"
              disabled={extractingPaste || !pastedText.trim()}
              onClick={() => void handleExtractPaste()}
            >
              {extractingPaste ? 'Extracting…' : 'Extract Syllabus Structure'}
            </button>
          </div>
        )}

        {/* TAB 3: Add Manually */}
        {inputMode === 'manual' && (
          <div className="card" style={{ marginBottom: 18 }}>
            <h2 className="card-title-row" style={{ marginBottom: 10, fontSize: 16 }}>
              Add Subject Manually
            </h2>
            <form className="form-grid" onSubmit={handleAddManualSubject}>
              <div className="field">
                <label htmlFor="man-name">Subject name *</label>
                <input id="man-name" value={manualName} onChange={(e) => setManualName(e.target.value)} placeholder="e.g. Operating Systems" required />
              </div>
              <div className="field">
                <label htmlFor="man-code">Subject code</label>
                <input id="man-code" value={manualCode} onChange={(e) => setManualCode(e.target.value)} placeholder="e.g. CS301" />
              </div>
              <div className="field">
                <label htmlFor="man-exam">Exam date</label>
                <input id="man-exam" type="date" value={manualExamDate} onChange={(e) => setManualExamDate(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="man-unit">First unit title</label>
                <input id="man-unit" value={manualUnitTitle} onChange={(e) => setManualUnitTitle(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="man-chap">First chapter title</label>
                <input id="man-chap" value={manualChapterTitle} onChange={(e) => setManualChapterTitle(e.target.value)} placeholder="e.g. Process Scheduling" />
              </div>
              <div>
                <button type="submit" className="btn btn-primary">
                  + Add to Tree
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Upload status & retry cards */}
        {uploads.length > 0 && (
          <div className="stack" style={{ marginBottom: 18, gap: 10 }}>
            {uploads.map((u) => (
              <div key={u.id} className="card" style={{ padding: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <div>
                    <strong style={{ fontSize: 14 }}>{u.filename}</strong>{' '}
                    <span className={`badge ${u.status === 'ready' ? 'badge-success' : u.status === 'error' ? 'badge-danger' : 'badge-primary'}`}>
                      {u.status === 'ready'
                        ? `Extracted (${u.pageCount ?? 1} page${u.pageCount === 1 ? '' : 's'})`
                        : u.status === 'error'
                          ? 'Extraction failed'
                          : `Processing ${u.progress}%`}
                    </span>
                  </div>
                  <div className="header-actions">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => void processFile(u.file, u.id)}
                    >
                      Retry extraction
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger-outline btn-sm"
                      onClick={() => setUploads((prev) => prev.filter((item) => item.id !== u.id))}
                    >
                      Remove
                    </button>
                  </div>
                </div>
                {u.status === 'uploading' && (
                  <div className="progress-track" style={{ marginTop: 10 }}>
                    <div className="progress-fill" style={{ width: `${u.progress}%` }} />
                  </div>
                )}
                {u.status === 'error' && u.error && (
                  <div className="banner banner-danger" role="alert" style={{ marginTop: 10, marginBottom: 0 }}>
                    {u.error}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Study Profile Details */}
        <div className="card" style={{ marginBottom: 18 }}>
          <h2 className="card-title-row" style={{ marginBottom: 10, fontSize: 15 }}>
            Study Profile &amp; Daily Limit (optional)
          </h2>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="setup-uni">University</label>
              <input id="setup-uni" value={university} onChange={(e) => setUniversity(e.target.value)} placeholder="e.g. State University" />
            </div>
            <div className="field">
              <label htmlFor="setup-course">Course</label>
              <input id="setup-course" value={course} onChange={(e) => setCourse(e.target.value)} placeholder="e.g. B.Sc. Computer Science" />
            </div>
            <div className="field">
              <label htmlFor="setup-sem">Semester</label>
              <input id="setup-sem" value={semester} onChange={(e) => setSemester(e.target.value)} placeholder="e.g. Semester 3" />
            </div>
            <div className="field">
              <label htmlFor="setup-daily">Daily study limit (min)</label>
              <input id="setup-daily" type="number" min={0} max={960} value={dailyLimit} onChange={(e) => setDailyLimit(e.target.value)} />
            </div>
          </div>
        </div>

        {/* Expandable Editable Tree Preview */}
        {parsedSubjects.length > 0 && (
          <div style={{ marginBottom: 20 }}>
            <h2 style={{ margin: '0 0 10px', fontSize: 17, fontWeight: 700 }}>
              Review Syllabus ({parsedSubjects.length} subject{parsedSubjects.length === 1 ? '' : 's'})
            </h2>
            <SyllabusTreeEditor subjects={parsedSubjects} onChange={setParsedSubjects} />
          </div>
        )}

        {formError && (
          <div className="banner banner-danger" role="alert" style={{ marginBottom: 14 }}>
            {formError}
          </div>
        )}

        {/* Bottom Actions */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div className="header-actions">
            <button type="button" className="btn btn-secondary" onClick={onSkip} disabled={saving}>
              {replaceMode ? 'Cancel' : 'Skip for now'}
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => fileInputRef.current?.click()} disabled={saving}>
              Upload PDF / Image
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setInputMode('manual')} disabled={saving}>
              Add Manually
            </button>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            style={{ padding: '12px 24px', fontSize: 14 }}
            disabled={saving}
            onClick={() => void handleConfirmSave()}
          >
            <SparkleStar size={14} color="#F4BC62" />
            <span>{saving ? 'Saving & generating plan…' : 'Confirm syllabus'}</span>
          </button>
        </div>
      </main>
    </div>
  );
}
