import { useCallback, useEffect, useState } from 'react';
import {
  api,
  type ChapterDetail,
  type ChapterNotes,
  type ChatMessage,
  type OllamaStatus,
  type QuizAttempt,
  type QuizSubmitResult,
} from '../api.ts';
import { Icon, SparkleStar } from '../components/Illustrations.tsx';
import { difficultyLabel, formatMinutes } from '../utils/format.ts';

interface ChapterPageProps {
  chapterId: number;
  onBack: () => void;
  onChapterUpdated: () => Promise<void>;
  onOpenSyllabus: () => void;
}

export function ChapterPage({
  chapterId,
  onBack,
  onChapterUpdated,
  onOpenSyllabus,
}: ChapterPageProps) {
  const [tab, setTab] = useState<'chat' | 'notes' | 'quiz'>('chat');
  const [chapter, setChapter] = useState<ChapterDetail | null>(null);
  const [aiStatus, setAiStatus] = useState<OllamaStatus | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [notes, setNotes] = useState<ChapterNotes | null>(null);
  const [notesDraft, setNotesDraft] = useState('');
  const [quizzes, setQuizzes] = useState<QuizAttempt[]>([]);
  const [activeAttempt, setActiveAttempt] = useState<QuizAttempt | null>(null);
  const [selectedAnswers, setSelectedAnswers] = useState<number[]>([]);
  const [submitResult, setSubmitResult] = useState<QuizSubmitResult | null>(null);

  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ch, status, chat, noteData, quizList] = await Promise.all([
        api.getChapter(chapterId),
        api.getAiStatus(),
        api.getChat(chapterId),
        api.getNotes(chapterId),
        api.getQuizzes(chapterId),
      ]);
      setChapter(ch);
      setAiStatus(status);
      setMessages(chat);
      setNotes(noteData);
      setNotesDraft(noteData.content_markdown);
      setQuizzes(quizList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load chapter.');
    } finally {
      setLoading(false);
    }
  }, [chapterId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleAsk(e: React.FormEvent) {
    e.preventDefault();
    if (!question.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.sendChat(chapterId, question.trim());
      setMessages(res.messages);
      setQuestion('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI assistant error.');
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerateNotes() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const generated = await api.generateNotes(chapterId);
      setNotes(generated);
      setNotesDraft(generated.content_markdown);
      setNotice('AI-assisted exam notes generated from your supplied marking scheme. Review, edit, and save anytime.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate notes.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveNotes() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await api.saveNotes(chapterId, notesDraft);
      setNotes(saved);
      setNotice('Notes saved locally.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save notes.');
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerateQuiz() {
    setBusy(true);
    setError(null);
    setSubmitResult(null);
    try {
      const attempt = await api.generateQuiz(chapterId, 5);
      setActiveAttempt(attempt);
      setSelectedAnswers(new Array(attempt.questions.length).fill(-1));
      setQuizzes((prev) => [attempt, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate quiz.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitQuiz() {
    if (!activeAttempt) return;
    if (selectedAnswers.some((a) => a < 0)) {
      setError('Please answer every question before submitting.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await api.submitQuiz(activeAttempt.id, selectedAnswers);
      setSubmitResult(result);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit quiz.');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleComplete() {
    if (!chapter) return;
    setBusy(true);
    try {
      const updated = await api.updateChapter(chapter.id, {
        status: chapter.status === 'completed' ? 'todo' : 'completed',
      });
      setChapter(updated);
      await onChapterUpdated();
    } finally {
      setBusy(false);
    }
  }

  if (loading || !chapter) {
    return <div className="loading-state">Loading chapter workspace…</div>;
  }

  return (
    <section className="stack">
      <div className="page-header" style={{ marginBottom: 4 }}>
        <div>
          <button type="button" className="view-link" onClick={onBack} style={{ paddingLeft: 0 }}>
            ← Back
          </button>
          <h1 style={{ marginTop: 4 }}>{chapter.title}</h1>
          <p>
            {chapter.subject_name} · {chapter.exam_date ? `Exam ${chapter.exam_date}` : 'No exam date'} · {difficultyLabel(chapter.difficulty)} ·{' '}
            {formatMinutes(chapter.remaining_minutes)} left
          </p>
        </div>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void handleToggleComplete()}>
          <Icon name="check" size={14} />
          <span>{chapter.status === 'completed' ? 'Completed (Reopen)' : 'Mark Complete'}</span>
        </button>
      </div>

      {aiStatus && !aiStatus.available && (
        <div className="banner banner-warning" role="status">
          <div>
            <strong>Local Ollama Model Unavailable:</strong> {aiStatus.message}
          </div>
        </div>
      )}

      {notice && <div className="banner banner-success">{notice}</div>}
      {error && <div className="banner banner-danger" role="alert">{error}</div>}

      <div className="tab-bar" role="tablist" aria-label="Chapter workspace tabs">
        <button type="button" role="tab" aria-selected={tab === 'chat'} className={`tab-btn ${tab === 'chat' ? 'active' : ''}`} onClick={() => setTab('chat')}>
          AI Doubt Assistant
        </button>
        <button type="button" role="tab" aria-selected={tab === 'notes'} className={`tab-btn ${tab === 'notes' ? 'active' : ''}`} onClick={() => setTab('notes')}>
          Exam-Oriented Notes
        </button>
        <button type="button" role="tab" aria-selected={tab === 'quiz'} className={`tab-btn ${tab === 'quiz' ? 'active' : ''}`} onClick={() => setTab('quiz')}>
          Chapter Quiz ({quizzes.filter((q) => q.completed_at).length})
        </button>
      </div>

      {/* Chapter Syllabus Context Card */}
      <div className="card" style={{ padding: 14, background: '#f2ece0' }}>
        <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 4 }}>
          Syllabus Context Used by AI
        </div>
        <div style={{ fontSize: 13, color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>
          {chapter.syllabus_excerpt || 'No syllabus excerpt added for this chapter yet.'}
        </div>
      </div>

      {/* === TAB 1: AI DOUBT ASSISTANT === */}
      {tab === 'chat' && (
        <div className="card stack">
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div>
              <h2 className="card-title-row">
                <SparkleStar size={16} />
                <span>Doubt Assistant ({aiStatus?.configured_model ?? 'Ollama Qwen'})</span>
              </h2>
              <p className="card-subtitle">Explains concepts using this chapter&apos;s syllabus context and cites the source passage.</p>
            </div>
            {messages.length > 0 && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={async () => {
                  await api.clearChat(chapterId);
                  setMessages([]);
                }}
              >
                Clear Chat
              </button>
            )}
          </div>

          <div
            style={{
              minHeight: 220,
              maxHeight: 420,
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              padding: 12,
              background: 'var(--cream)',
              borderRadius: 12,
              border: '1px solid var(--border)',
            }}
          >
            {messages.length === 0 ? (
              <p style={{ margin: 'auto', color: 'var(--text-muted)', fontSize: 13 }}>
                Ask any doubt about &ldquo;{chapter.title}&rdquo; to get a simple explanation and example.
              </p>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  style={{
                    alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
                    maxWidth: '85%',
                    padding: '10px 14px',
                    borderRadius: 14,
                    background: m.role === 'user' ? 'var(--forest)' : '#ffffff',
                    color: m.role === 'user' ? '#ffffff' : 'var(--text)',
                    border: m.role === 'user' ? 'none' : '1px solid var(--border)',
                    fontSize: 13.5,
                  }}
                >
                  <div style={{ whiteSpace: 'pre-wrap' }}>{m.content}</div>
                  {m.role === 'assistant' && !m.supported && (
                    <div style={{ marginTop: 6, fontSize: 11, fontWeight: 700, color: 'var(--warning)' }}>
                      Not directly supported by the supplied syllabus material
                    </div>
                  )}
                  {m.role === 'assistant' && m.source_passage && (
                    <div
                      style={{
                        marginTop: 8,
                        padding: '6px 8px',
                        borderRadius: 8,
                        background: 'var(--sage-soft)',
                        fontSize: 11.5,
                        color: 'var(--forest)',
                      }}
                    >
                      <strong>Source:</strong> {m.source_passage}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <form onSubmit={(e) => void handleAsk(e)} style={{ display: 'flex', gap: 10 }}>
            <label htmlFor="doubt-input" className="sr-only">Ask a question</label>
            <input
              id="doubt-input"
              type="text"
              placeholder="Ask a doubt about this chapter…"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              style={{
                flex: 1,
                padding: '10px 14px',
                borderRadius: 999,
                border: '1px solid var(--border-strong)',
                fontFamily: 'inherit',
                fontSize: 13.5,
              }}
              required
            />
            <button type="submit" className="btn btn-primary" disabled={busy || !question.trim()}>
              {busy ? 'Thinking…' : 'Ask'}
            </button>
          </form>
        </div>
      )}

      {/* === TAB 2: EXAM-ORIENTED NOTES === */}
      {tab === 'notes' && (
        <div className="card stack">
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div>
              <h2 className="card-title-row">
                <span>Exam-Oriented Notes</span>
                {notes?.is_ai_assisted && <span className="badge badge-primary">AI-Assisted</span>}
              </h2>
              <p className="card-subtitle">
                {chapter.marking_scheme
                  ? `Organized by your supplied marking scheme: ${chapter.marking_scheme.map((m) => `${m.marks_per_question}m`).join(', ')}`
                  : 'No marking scheme supplied yet — add one in Syllabus before generating AI notes.'}
              </p>
            </div>
            <div className="header-actions">
              {!chapter.marking_scheme && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenSyllabus}>
                  Add Marking Scheme
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busy || !chapter.marking_scheme}
                onClick={() => void handleGenerateNotes()}
              >
                <SparkleStar size={13} color="#F4BC62" />
                <span>{busy ? 'Generating…' : 'Generate AI Notes'}</span>
              </button>
            </div>
          </div>

          <div className="field">
            <label htmlFor="notes-editor">Markdown Notes (editable)</label>
            <textarea
              id="notes-editor"
              rows={14}
              value={notesDraft}
              onChange={(e) => setNotesDraft(e.target.value)}
              placeholder="Write your own notes or click Generate AI Notes after supplying your university marking scheme."
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: 13,
                padding: 12,
                borderRadius: 12,
                border: '1px solid var(--border-strong)',
                lineHeight: 1.5,
              }}
            />
          </div>

          <div className="header-actions">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void handleSaveNotes()}>
              Save Notes
            </button>
            {notes?.updated_at && (
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Last saved: {new Date(notes.updated_at).toLocaleString()}
              </span>
            )}
          </div>
        </div>
      )}

      {/* === TAB 3: CHAPTER QUIZ === */}
      {tab === 'quiz' && (
        <div className="card stack">
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div>
              <h2 className="card-title-row">Chapter Quiz</h2>
              <p className="card-subtitle">Multiple-choice questions validated before display, with explanations and revision flags.</p>
            </div>
            <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void handleGenerateQuiz()}>
              <SparkleStar size={13} color="#F4BC62" />
              <span>{busy ? 'Generating…' : 'Generate New Quiz'}</span>
            </button>
          </div>

          {submitResult && (
            <div className={`banner ${submitResult.needs_revision ? 'banner-warning' : 'banner-success'}`}>
              <div>
                <strong>
                  Score: {submitResult.score} / {submitResult.total_questions} ({submitResult.percent}%)
                </strong>{' '}
                {submitResult.needs_revision
                  ? `— Needs revision: ${submitResult.weak_topics.join(', ')}`
                  : '— Great mastery on this chapter!'}
              </div>
            </div>
          )}

          {activeAttempt && !activeAttempt.completed_at && !submitResult && (
            <div className="stack">
              {activeAttempt.questions.map((q, qIdx) => (
                <div key={q.id} style={{ padding: 14, borderRadius: 12, border: '1px solid var(--border)', background: '#fff' }}>
                  <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 8 }}>
                    {qIdx + 1}. {q.question}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {q.options.map((opt, oIdx) => (
                      <label
                        key={oIdx}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          padding: '7px 10px',
                          borderRadius: 8,
                          background: selectedAnswers[qIdx] === oIdx ? 'var(--sage-soft)' : 'var(--cream)',
                          cursor: 'pointer',
                          fontSize: 13.5,
                        }}
                      >
                        <input
                          type="radio"
                          name={`q-${q.id}`}
                          checked={selectedAnswers[qIdx] === oIdx}
                          onChange={() => {
                            const next = [...selectedAnswers];
                            next[qIdx] = oIdx;
                            setSelectedAnswers(next);
                          }}
                        />
                        <span>{opt}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
              <div>
                <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void handleSubmitQuiz()}>
                  Submit Quiz
                </button>
              </div>
            </div>
          )}

          {submitResult && (
            <div className="stack">
              {submitResult.questions.map((q, qIdx) => {
                const chosen = submitResult.answers[qIdx];
                const isCorrect = chosen === q.correct_index;
                return (
                  <div
                    key={q.id}
                    style={{
                      padding: 14,
                      borderRadius: 12,
                      border: `1px solid ${isCorrect ? 'var(--sage)' : 'var(--danger-border)'}`,
                      background: isCorrect ? 'var(--green-soft)' : 'var(--danger-soft)',
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: 14 }}>
                      {qIdx + 1}. {q.question}
                    </div>
                    <div style={{ fontSize: 13, marginTop: 4 }}>
                      Your answer: <strong>{q.options[chosen]}</strong> · Correct: <strong>{q.options[q.correct_index]}</strong>
                    </div>
                    <div style={{ fontSize: 12.5, marginTop: 4, color: 'var(--text-secondary)' }}>
                      {q.explanation}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {quizzes.filter((q) => q.completed_at).length > 0 && (
            <div style={{ paddingTop: 12, borderTop: '1px solid var(--border)' }}>
              <h3 style={{ margin: '0 0 10px', fontSize: 14 }}>Past Attempts</h3>
              <div className="list">
                {quizzes
                  .filter((q) => q.completed_at)
                  .map((attempt) => (
                    <div key={attempt.id} className="list-row">
                      <div className="list-row-main">
                        <div className="list-row-title">
                          <span>
                            Score: {attempt.score} / {attempt.total_questions}
                          </span>
                          <span className={`badge ${attempt.needs_revision ? 'badge-warning' : 'badge-success'}`}>
                            {attempt.needs_revision ? 'Needs Revision' : 'Strong'}
                          </span>
                        </div>
                        <div className="list-row-meta">
                          {attempt.completed_at ? new Date(attempt.completed_at).toLocaleString() : ''}
                        </div>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
