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
  const [dragging, setDragging] = useState(false);
  const [uploads, setUploads] = useState<UploadStatus[]>([]);
  const [parsedSubjects, setParsedSubjects] = useState<ParsedSubjectDraft[]>([]);

  const [university, setUniversity] = useState(user.university || '');
  const [course, setCourse] = useState(user.course || '');
  const [semester, setSemester] = useState(user.semester || '');
  const [dailyLimit, setDailyLimit] = useState(String(user.default_daily_minutes || 180));

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [parserNotice, setParserNotice] = useState<string | null>(null);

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

  async function handleConfirmSave() {
    setFormError(null);
    if (parsedSubjects.length === 0) {
      setFormError('Upload and extract at least one syllabus PDF before confirming.');
      return;
    }
    for (const sub of parsedSubjects) {
      if (!sub.name.trim()) {
        setFormError('Every subject must have a name.');
        return;
      }
      if (!sub.exam_date) {
        setFormError(`Please choose an exam date for "${sub.name}".`);
        return;
      }
      const itemCount = sub.units.reduce(
        (sum, u) => sum + u.chapters.length + (u.topics?.length ?? 0),
        0,
      );
      if (itemCount === 0) {
        setFormError(`"${sub.name}" has no chapters or topics. Add at least one before saving.`);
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
          units: s.units,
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
            We extract subjects, units, chapters, and topics page-by-page with source page numbers.
            Review the tree and confirm before saving.
          </div>
        </div>

        <div className="sidebar-cat-card" style={{ margin: 0, minHeight: 230 }}>
          <p className="sidebar-cat-text">You&apos;re doing great!</p>
          <SleepingCatIllustration />
        </div>
      </aside>

      <main style={{ padding: '28px 36px 48px', maxWidth: 1040, width: '100%', margin: '0 auto' }}>
        <div className="page-header" style={{ marginBottom: 18 }}>
          <div>
            <h1 style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span>{replaceMode ? 'Replace syllabus with new PDF' : 'Set up your syllabus'}</span>
              <SparkleStar size={24} />
            </h1>
            <p>
              Upload one or more syllabus PDFs (supports multiple subjects in one PDF). Edit the
              extracted hierarchy before confirming.
            </p>
          </div>
          <button type="button" className="btn btn-ghost" onClick={onSkip}>
            {replaceMode ? 'Cancel' : 'Skip for now'}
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

        {/* Drag-and-drop PDF Upload Area */}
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
            Drag &amp; drop syllabus PDF(s) here
          </h2>
          <p style={{ margin: '0 0 14px', fontSize: 13.5, color: 'var(--text-secondary)' }}>
            Extracts text page-by-page using the backend AI parser (.pdf, .txt, or .md · up to 15 MB)
          </p>
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.txt,.md"
            multiple
            className="sr-only"
            aria-label="Choose syllabus PDF files"
            onChange={(e) => handleFiles(e.target.files)}
          />
          <button type="button" className="btn btn-primary" onClick={() => fileInputRef.current?.click()}>
            {uploads.length > 0 ? 'Upload another PDF' : 'Choose PDF'}
          </button>
        </div>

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
                        ? `Extracted (${u.pageCount ?? 1} pages)`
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
              Review Extracted Syllabus ({parsedSubjects.length} subject{parsedSubjects.length === 1 ? '' : 's'})
            </h2>
            <SyllabusTreeEditor subjects={parsedSubjects} onChange={setParsedSubjects} />
          </div>
        )}

        {/* Bottom Actions */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div className="header-actions">
            <button type="button" className="btn btn-secondary" onClick={onSkip} disabled={saving}>
              {replaceMode ? 'Cancel' : 'Skip for now'}
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => fileInputRef.current?.click()} disabled={saving}>
              Upload another PDF
            </button>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            style={{ padding: '12px 24px', fontSize: 14 }}
            disabled={saving || parsedSubjects.length === 0}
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
