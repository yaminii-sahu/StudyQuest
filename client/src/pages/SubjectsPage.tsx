import { useState } from 'react';
import type { Difficulty, Subject, SubjectWithTopics, Topic, TopicStatus } from '../../../shared/types.ts';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { difficultyLabel, formatMinutes, formatShortDate } from '../utils/format.ts';

interface SubjectsPageProps {
  subjects: SubjectWithTopics[];
  onCreateSubject: (input: { name: string; exam_date: string }) => Promise<void>;
  onUpdateSubject: (id: number, input: { name: string; exam_date: string }) => Promise<void>;
  onDeleteSubject: (id: number) => Promise<void>;
  onCreateTopic: (input: {
    subject_id: number;
    title: string;
    estimated_minutes: number;
    difficulty: Difficulty;
  }) => Promise<void>;
  onUpdateTopic: (
    id: number,
    input: Partial<{
      title: string;
      estimated_minutes: number;
      remaining_minutes: number;
      difficulty: Difficulty;
      status: TopicStatus;
    }>,
  ) => Promise<void>;
  onDeleteTopic: (id: number) => Promise<void>;
}

type ConfirmTarget =
  | { kind: 'subject'; subject: Subject }
  | { kind: 'topic'; topic: Topic }
  | null;

export function SubjectsPage({
  subjects,
  onCreateSubject,
  onUpdateSubject,
  onDeleteSubject,
  onCreateTopic,
  onUpdateTopic,
  onDeleteTopic,
}: SubjectsPageProps) {
  const [newSubName, setNewSubName] = useState('');
  const [newSubDate, setNewSubDate] = useState('');
  const [editingSubjectId, setEditingSubjectId] = useState<number | null>(null);
  const [editSubName, setEditSubName] = useState('');
  const [editSubDate, setEditSubDate] = useState('');

  const [topicDrafts, setTopicDrafts] = useState<
    Record<number, { title: string; minutes: string; difficulty: Difficulty }>
  >({});
  const [editingTopicId, setEditingTopicId] = useState<number | null>(null);
  const [editTopicTitle, setEditTopicTitle] = useState('');
  const [editTopicRemaining, setEditTopicRemaining] = useState('');
  const [editTopicDifficulty, setEditTopicDifficulty] = useState<Difficulty>(2);

  const [confirmTarget, setConfirmTarget] = useState<ConfirmTarget>(null);
  const [busy, setBusy] = useState(false);

  async function handleAddSubject(e: React.FormEvent) {
    e.preventDefault();
    if (!newSubName.trim() || !newSubDate) return;
    setBusy(true);
    try {
      await onCreateSubject({ name: newSubName.trim(), exam_date: newSubDate });
      setNewSubName('');
      setNewSubDate('');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveSubjectEdit(id: number) {
    if (!editSubName.trim() || !editSubDate) return;
    setBusy(true);
    try {
      await onUpdateSubject(id, { name: editSubName.trim(), exam_date: editSubDate });
      setEditingSubjectId(null);
    } finally {
      setBusy(false);
    }
  }

  function getDraft(subjectId: number) {
    return (
      topicDrafts[subjectId] ?? { title: '', minutes: '45', difficulty: 2 as Difficulty }
    );
  }

  async function handleAddTopic(e: React.FormEvent, subjectId: number) {
    e.preventDefault();
    const draft = getDraft(subjectId);
    const mins = Number(draft.minutes);
    if (!draft.title.trim() || !Number.isInteger(mins) || mins <= 0) return;
    setBusy(true);
    try {
      await onCreateTopic({
        subject_id: subjectId,
        title: draft.title.trim(),
        estimated_minutes: mins,
        difficulty: draft.difficulty,
      });
      setTopicDrafts((prev) => ({
        ...prev,
        [subjectId]: { title: '', minutes: '45', difficulty: 2 },
      }));
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveTopicEdit(topic: Topic) {
    const rem = Number(editTopicRemaining);
    if (!editTopicTitle.trim() || !Number.isInteger(rem) || rem < 0) return;
    setBusy(true);
    try {
      await onUpdateTopic(topic.id, {
        title: editTopicTitle.trim(),
        remaining_minutes: rem,
        difficulty: editTopicDifficulty,
        status: rem === 0 ? 'completed' : topic.status === 'completed' ? 'todo' : topic.status,
      });
      setEditingTopicId(null);
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmDelete() {
    if (!confirmTarget) return;
    setBusy(true);
    try {
      if (confirmTarget.kind === 'subject') {
        await onDeleteSubject(confirmTarget.subject.id);
      } else {
        await onDeleteTopic(confirmTarget.topic.id);
      }
      setConfirmTarget(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="stack">
      <div className="page-header" style={{ marginBottom: 4 }}>
        <div>
          <h1>Subjects &amp; Topics</h1>
          <p>Manage exam dates, study estimates, remaining minutes, and difficulty (1–3).</p>
        </div>
      </div>

      {/* Add Subject Form */}
      <div className="card">
        <h2 className="card-title" style={{ marginBottom: 12 }}>
          Add Subject
        </h2>
        <form className="form-grid" onSubmit={handleAddSubject}>
          <div className="field">
            <label htmlFor="new-subject-name">Subject name</label>
            <input
              id="new-subject-name"
              type="text"
              placeholder="e.g. Organic Chemistry"
              value={newSubName}
              onChange={(e) => setNewSubName(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="new-subject-date">Exam date</label>
            <input
              id="new-subject-date"
              type="date"
              value={newSubDate}
              onChange={(e) => setNewSubDate(e.target.value)}
              required
            />
          </div>
          <div>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              Add Subject
            </button>
          </div>
        </form>
      </div>

      {subjects.length === 0 ? (
        <div className="empty-state">
          <h3>No subjects yet</h3>
          <p>Add your first subject above with its exam date, then add syllabus topics.</p>
        </div>
      ) : (
        subjects.map((subject) => {
          const draft = getDraft(subject.id);
          const isEditingSubject = editingSubjectId === subject.id;

          return (
            <div key={subject.id} className="card">
              <div className="card-header">
                {isEditingSubject ? (
                  <div className="form-grid" style={{ flex: 1 }}>
                    <div className="field">
                      <label htmlFor={`edit-sub-name-${subject.id}`}>Subject name</label>
                      <input
                        id={`edit-sub-name-${subject.id}`}
                        type="text"
                        value={editSubName}
                        onChange={(e) => setEditSubName(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor={`edit-sub-date-${subject.id}`}>Exam date</label>
                      <input
                        id={`edit-sub-date-${subject.id}`}
                        type="date"
                        value={editSubDate}
                        onChange={(e) => setEditSubDate(e.target.value)}
                      />
                    </div>
                    <div className="header-actions">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={busy}
                        onClick={() => handleSaveSubjectEdit(subject.id)}
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setEditingSubjectId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div>
                      <h2 className="card-title">{subject.name}</h2>
                      <p className="card-subtitle">
                        Exam: {formatShortDate(subject.exam_date)} ({subject.exam_date}) ·{' '}
                        {subject.topics.length} topic
                        {subject.topics.length === 1 ? '' : 's'}
                      </p>
                    </div>
                    <div className="header-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setEditingSubjectId(subject.id);
                          setEditSubName(subject.name);
                          setEditSubDate(subject.exam_date);
                        }}
                      >
                        Edit Subject
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger-outline btn-sm"
                        onClick={() => setConfirmTarget({ kind: 'subject', subject })}
                      >
                        Delete
                      </button>
                    </div>
                  </>
                )}
              </div>

              {/* Topics list */}
              {subject.topics.length > 0 && (
                <div className="list" style={{ marginBottom: 14 }}>
                  {subject.topics.map((topic) => {
                    const isEditing = editingTopicId === topic.id;
                    if (isEditing) {
                      return (
                        <div key={topic.id} className="list-row">
                          <div className="form-grid" style={{ flex: 1 }}>
                            <div className="field">
                              <label htmlFor={`edit-topic-title-${topic.id}`}>Title</label>
                              <input
                                id={`edit-topic-title-${topic.id}`}
                                type="text"
                                value={editTopicTitle}
                                onChange={(e) => setEditTopicTitle(e.target.value)}
                              />
                            </div>
                            <div className="field">
                              <label htmlFor={`edit-topic-rem-${topic.id}`}>
                                Remaining (min)
                              </label>
                              <input
                                id={`edit-topic-rem-${topic.id}`}
                                type="number"
                                min={0}
                                value={editTopicRemaining}
                                onChange={(e) => setEditTopicRemaining(e.target.value)}
                              />
                            </div>
                            <div className="field">
                              <label htmlFor={`edit-topic-diff-${topic.id}`}>
                                Difficulty
                              </label>
                              <select
                                id={`edit-topic-diff-${topic.id}`}
                                value={editTopicDifficulty}
                                onChange={(e) =>
                                  setEditTopicDifficulty(Number(e.target.value) as Difficulty)
                                }
                              >
                                <option value={1}>1 — Easy</option>
                                <option value={2}>2 — Medium</option>
                                <option value={3}>3 — Hard</option>
                              </select>
                            </div>
                            <div className="header-actions">
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={busy}
                                onClick={() => handleSaveTopicEdit(topic)}
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => setEditingTopicId(null)}
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={topic.id}
                        className={`list-row ${topic.status === 'completed' ? 'completed' : ''}`}
                      >
                        <div className="list-row-main">
                          <div className="list-row-title">
                            <span
                              style={{
                                textDecoration:
                                  topic.status === 'completed' ? 'line-through' : 'none',
                              }}
                            >
                              {topic.title}
                            </span>
                            <span className={`badge diff-${topic.difficulty}`}>
                              {difficultyLabel(topic.difficulty)} ({topic.difficulty})
                            </span>
                            <span
                              className={`badge ${
                                topic.status === 'completed'
                                  ? 'badge-success'
                                  : topic.status === 'in_progress'
                                    ? 'badge-primary'
                                    : 'badge-neutral'
                              }`}
                            >
                              {topic.status === 'completed'
                                ? 'Completed'
                                : topic.status === 'in_progress'
                                  ? 'In Progress'
                                  : 'To Do'}
                            </span>
                          </div>
                          <div className="list-row-meta">
                            <span>Estimated: {formatMinutes(topic.estimated_minutes)}</span>
                            <span>Remaining: {formatMinutes(topic.remaining_minutes)}</span>
                          </div>
                        </div>
                        <div className="list-row-actions">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={busy}
                            onClick={() =>
                              onUpdateTopic(topic.id, {
                                status:
                                  topic.status === 'completed' ? 'todo' : 'completed',
                              })
                            }
                          >
                            {topic.status === 'completed' ? 'Reopen' : 'Complete'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => {
                              setEditingTopicId(topic.id);
                              setEditTopicTitle(topic.title);
                              setEditTopicRemaining(String(topic.remaining_minutes));
                              setEditTopicDifficulty(topic.difficulty);
                            }}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger-outline btn-sm"
                            onClick={() => setConfirmTarget({ kind: 'topic', topic })}
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Add Topic Form */}
              <form
                className="form-grid"
                onSubmit={(e) => handleAddTopic(e, subject.id)}
                style={{
                  paddingTop: 12,
                  borderTop: '1px solid var(--border)',
                }}
              >
                <div className="field">
                  <label htmlFor={`topic-title-${subject.id}`}>New topic</label>
                  <input
                    id={`topic-title-${subject.id}`}
                    type="text"
                    placeholder="e.g. Integration by parts"
                    value={draft.title}
                    onChange={(e) =>
                      setTopicDrafts((prev) => ({
                        ...prev,
                        [subject.id]: { ...draft, title: e.target.value },
                      }))
                    }
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor={`topic-mins-${subject.id}`}>Est. minutes</label>
                  <input
                    id={`topic-mins-${subject.id}`}
                    type="number"
                    min={1}
                    max={1200}
                    value={draft.minutes}
                    onChange={(e) =>
                      setTopicDrafts((prev) => ({
                        ...prev,
                        [subject.id]: { ...draft, minutes: e.target.value },
                      }))
                    }
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor={`topic-diff-${subject.id}`}>Difficulty (1–3)</label>
                  <select
                    id={`topic-diff-${subject.id}`}
                    value={draft.difficulty}
                    onChange={(e) =>
                      setTopicDrafts((prev) => ({
                        ...prev,
                        [subject.id]: {
                          ...draft,
                          difficulty: Number(e.target.value) as Difficulty,
                        },
                      }))
                    }
                  >
                    <option value={1}>1 — Easy</option>
                    <option value={2}>2 — Medium</option>
                    <option value={3}>3 — Hard</option>
                  </select>
                </div>
                <div>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                    + Add Topic
                  </button>
                </div>
              </form>
            </div>
          );
        })
      )}

      <ConfirmDialog
        open={confirmTarget !== null}
        title={
          confirmTarget?.kind === 'subject'
            ? `Delete "${confirmTarget.subject.name}"?`
            : `Delete "${confirmTarget?.topic.title ?? ''}"?`
        }
        description={
          confirmTarget?.kind === 'subject'
            ? 'This will permanently delete the subject along with all its topics, allocations, and logged sessions.'
            : 'This will permanently delete this topic along with its allocations and logged sessions.'
        }
        confirmLabel="Delete"
        busy={busy}
        onConfirm={handleConfirmDelete}
        onCancel={() => setConfirmTarget(null)}
      />
    </section>
  );
}
