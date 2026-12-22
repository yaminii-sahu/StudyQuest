import { useEffect, useState } from 'react';
import type { User } from '../api.ts';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { formatMinutes, formatShortDate } from '../utils/format.ts';

export type AppStatusState = 'checking' | 'online' | 'offline' | 'server_unavailable';

interface SettingsPageProps {
  user: User;
  availability: { default_daily_minutes: number; overrides: Array<{ date: string; minutes: number }> };
  appStatus: AppStatusState;
  onUpdateProfile: (input: Partial<Pick<User, 'name' | 'university' | 'course' | 'semester' | 'default_daily_minutes'>>) => Promise<void>;
  onUpsertOverride: (date: string, minutes: number | null) => Promise<void>;
  onLoadSampleData: () => Promise<void>;
  onResetAllData: () => Promise<void>;
  onSignOut: () => void;
}

export function SettingsPage({
  user,
  availability,
  appStatus,
  onUpdateProfile,
  onUpsertOverride,
  onLoadSampleData,
  onResetAllData,
  onSignOut,
}: SettingsPageProps) {
  const [name, setName] = useState(user.name);
  const [university, setUniversity] = useState(user.university);
  const [course, setCourse] = useState(user.course);
  const [semester, setSemester] = useState(user.semester);
  const [defaultMins, setDefaultMins] = useState(String(availability.default_daily_minutes));
  const [overrideDate, setOverrideDate] = useState('');
  const [overrideMins, setOverrideMins] = useState('0');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmMode, setConfirmMode] = useState<'sample' | 'reset' | null>(null);

  useEffect(() => {
    setName(user.name);
    setUniversity(user.university);
    setCourse(user.course);
    setSemester(user.semester);
  }, [user]);

  useEffect(() => {
    setDefaultMins(String(availability.default_daily_minutes));
  }, [availability.default_daily_minutes]);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    setSaveError(null);
    try {
      await onUpdateProfile({
        name: name.trim(),
        university: university.trim(),
        course: course.trim(),
        semester: semester.trim(),
        default_daily_minutes: Number(defaultMins),
      });
      setFeedback('Saved! Profile and daily study limit updated.');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save profile.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddOverride(e: React.FormEvent) {
    e.preventDefault();
    if (!overrideDate) return;
    setBusy(true);
    setFeedback(null);
    setSaveError(null);
    try {
      await onUpsertOverride(overrideDate, Number(overrideMins));
      setOverrideDate('');
      setOverrideMins('0');
      setFeedback('Saved! Per-date override updated.');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save override.');
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmAction() {
    if (!confirmMode) return;
    setBusy(true);
    setFeedback(null);
    setSaveError(null);
    try {
      if (confirmMode === 'sample') {
        await onLoadSampleData();
        setDefaultMins('240');
        setFeedback('Sample university dataset loaded.');
      } else {
        await onResetAllData();
        setFeedback('Your account data has been cleared.');
      }
      setConfirmMode(null);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="stack">
      <div className="page-header" style={{ marginBottom: 4 }}>
        <div>
          <h1>Settings</h1>
          <p>Account profile, daily study limit, app status, and data management.</p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={onSignOut}>
          Sign Out
        </button>
      </div>

      {feedback && <div className="banner banner-success">{feedback}</div>}
      {saveError && <div className="banner banner-error">{saveError}</div>}

      {/* App Status */}
      <div className="card">
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div>
            <h2 className="card-title-row">App Status</h2>
            <p className="card-subtitle">
              {appStatus === 'online'
                ? 'All systems are connected and ready.'
                : appStatus === 'offline'
                  ? "You're offline. Check your internet connection."
                  : appStatus === 'server_unavailable'
                    ? 'Server unavailable. Your device is online, but the backend could not be reached.'
                    : 'Checking connection…'}
            </p>
          </div>
          <span
            className={`badge ${
              appStatus === 'online'
                ? 'badge-success'
                : appStatus === 'offline'
                  ? 'badge-warning'
                  : appStatus === 'server_unavailable'
                    ? 'badge-danger'
                    : 'badge-neutral'
            }`}
          >
            {appStatus === 'online'
              ? 'Online'
              : appStatus === 'offline'
                ? "You're offline"
                : appStatus === 'server_unavailable'
                  ? 'Server unavailable'
                  : 'Checking…'}
          </span>
        </div>
      </div>

      {/* Profile & Daily Limit */}
      <div className="card">
        <h2 className="card-title-row" style={{ marginBottom: 12 }}>Student Profile &amp; Daily Limit</h2>
        <form className="form-grid" onSubmit={(e) => void handleSaveProfile(e)}>
          <div className="field">
            <label htmlFor="prof-name">Name</label>
            <input id="prof-name" value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="prof-uni">University</label>
            <input id="prof-uni" value={university} onChange={(e) => setUniversity(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="prof-course">Course</label>
            <input id="prof-course" value={course} onChange={(e) => setCourse(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="prof-sem">Semester</label>
            <input id="prof-sem" value={semester} onChange={(e) => setSemester(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="prof-daily">Daily study limit (min)</label>
            <input id="prof-daily" type="number" min={0} max={960} value={defaultMins} onChange={(e) => setDefaultMins(e.target.value)} required />
          </div>
          <div>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              Save Profile
            </button>
          </div>
        </form>
      </div>

      {/* Date-Specific Overrides */}
      <div className="card">
        <h2 className="card-title-row">Date-Specific Overrides</h2>
        <p className="card-subtitle" style={{ marginBottom: 12 }}>Set a busy day to 0m or increase study time on a weekend.</p>
        <form className="form-grid" onSubmit={(e) => void handleAddOverride(e)} style={{ marginBottom: 14 }}>
          <div className="field">
            <label htmlFor="ov-date">Date</label>
            <input id="ov-date" type="date" value={overrideDate} onChange={(e) => setOverrideDate(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="ov-mins">Minutes available</label>
            <input id="ov-mins" type="number" min={0} max={960} value={overrideMins} onChange={(e) => setOverrideMins(e.target.value)} required />
          </div>
          <div>
            <button type="submit" className="btn btn-secondary" disabled={busy}>
              Save Override
            </button>
          </div>
        </form>
        {availability.overrides.length > 0 && (
          <div className="list">
            {availability.overrides.map((ov) => (
              <div key={ov.date} className="list-row">
                <div className="list-row-main">
                  <div className="list-row-title">
                    <span>{formatShortDate(ov.date)}</span>
                    <span className="badge badge-neutral mono">{ov.date}</span>
                  </div>
                </div>
                <div className="list-row-actions">
                  <strong className="mono">{formatMinutes(ov.minutes)}</strong>
                  <button type="button" className="btn btn-danger-outline btn-sm" onClick={() => void onUpsertOverride(ov.date, null)}>
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Sample & Reset */}
      <div className="card">
        <h2 className="card-title-row">Account Data</h2>
        <p className="card-subtitle" style={{ marginBottom: 12 }}>Only affects your signed-in account ({user.email}).</p>
        <div className="header-actions">
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setConfirmMode('sample')}>
            Load Sample Dataset
          </button>
          <button type="button" className="btn btn-danger-outline" disabled={busy} onClick={() => setConfirmMode('reset')}>
            Reset My Data
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={confirmMode !== null}
        title={confirmMode === 'sample' ? 'Load sample dataset?' : 'Reset all your data?'}
        description={
          confirmMode === 'sample'
            ? 'This replaces your subjects, chapters, notes, and schedule with the sample university syllabus.'
            : 'This permanently deletes all subjects, chapters, notes, quizzes, chat history, and sessions for your account.'
        }
        confirmLabel={confirmMode === 'sample' ? 'Load Sample Data' : 'Reset Everything'}
        tone={confirmMode === 'sample' ? 'primary' : 'danger'}
        busy={busy}
        onConfirm={() => void handleConfirmAction()}
        onCancel={() => setConfirmMode(null)}
      />
    </section>
  );
}
