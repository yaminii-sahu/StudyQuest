import { useCallback, useEffect, useState } from 'react';
import {
  api,
  type PlanPreviewResponse,
  type PlanResponse,
  type ProgressResponse,
  type Subject,
  type User,
} from './api.ts';
import { ReplanModal } from './components/ReplanModal.tsx';
import { Sidebar, type PageId } from './components/Sidebar.tsx';
import { AuthPage } from './pages/AuthPage.tsx';
import { ChapterPage } from './pages/ChapterPage.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { MyPlanPage } from './pages/MyPlanPage.tsx';
import { ProgressPage } from './pages/ProgressPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';
import { SetupSyllabusPage } from './pages/SetupSyllabusPage.tsx';
import { SyllabusPage } from './pages/SyllabusPage.tsx';

export function App() {
  const [authChecked, setAuthChecked] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [activePage, setActivePage] = useState<PageId>('dashboard');
  const [activeChapterId, setActiveChapterId] = useState<number | null>(null);

  const [showSyllabusSetup, setShowSyllabusSetup] = useState(false);
  const [replaceSyllabusMode, setReplaceSyllabusMode] = useState(false);
  const [verifyPreviewUrl, setVerifyPreviewUrl] = useState<string | null>(null);
  const [verifyMsg, setVerifyMsg] = useState<string | null>(null);

  const urlParams = new URLSearchParams(window.location.search);
  const initialResetToken = urlParams.get('reset_token');
  const initialVerifyToken = urlParams.get('verify_token');
  const initialAuthError = urlParams.get('auth_error');
  const initialSetupSyllabus = urlParams.get('setup_syllabus') === '1';

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [availability, setAvailability] = useState<{
    default_daily_minutes: number;
    overrides: Array<{ date: string; minutes: number }>;
  }>({ default_daily_minutes: 180, overrides: [] });
  const [plan, setPlan] = useState<PlanResponse | null>(null);
  const [progress, setProgress] = useState<ProgressResponse | null>(null);

  const [replanPreview, setReplanPreview] = useState<PlanPreviewResponse | null>(null);
  const [committingReplan, setCommittingReplan] = useState(false);

  const refreshWorkspace = useCallback(async (showLoader = false) => {
    if (showLoader) setLoading(true);
    setError(null);
    try {
      const [subs, avail, pl, prog] = await Promise.all([
        api.getSubjects(),
        api.getAvailability(),
        api.getPlan(),
        api.getProgress(),
      ]);
      setSubjects(subs);
      setAvailability(avail);
      setPlan(pl);
      setProgress(prog);
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status === 401) {
        setUser(null);
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to load workspace.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function initAuth() {
      if (initialVerifyToken) {
        try {
          await api.verifyEmail(initialVerifyToken);
          if (!cancelled) setVerifyMsg('Your email address is now verified!');
        } catch {
          // ignore invalid/already-used token
        } finally {
          if (window.location.search.includes('verify_token=')) {
            window.history.replaceState({}, '', window.location.pathname);
          }
        }
      }
      try {
        const res = await api.me();
        if (!cancelled) {
          setUser(res.user);
          if (initialSetupSyllabus) {
            setShowSyllabusSetup(true);
            window.history.replaceState({}, '', window.location.pathname);
          }
        }
      } catch {
        if (!cancelled) setUser(null);
      } finally {
        if (!cancelled) setAuthChecked(true);
      }
    }
    void initAuth();
    return () => {
      cancelled = true;
    };
  }, [initialVerifyToken, initialSetupSyllabus]);

  useEffect(() => {
    if (user) {
      void refreshWorkspace(true);
    }
  }, [user, refreshWorkspace]);

  async function runAction<T>(fn: () => Promise<T>, reload = true): Promise<T | undefined> {
    setBusy(true);
    setError(null);
    try {
      const res = await fn();
      if (reload) await refreshWorkspace(false);
      return res;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  async function handleOpenReplan(fromDate?: string) {
    const res = await runAction(() => api.previewPlan(fromDate), false);
    if (res) setReplanPreview(res);
  }

  async function handleCommitReplan() {
    if (!replanPreview) return;
    setCommittingReplan(true);
    setError(null);
    try {
      await api.commitPlan(replanPreview.from_date);
      setReplanPreview(null);
      await refreshWorkspace(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save plan.');
    } finally {
      setCommittingReplan(false);
    }
  }

  async function handleSignOut() {
    await api.signout().catch(() => undefined);
    setUser(null);
    setSubjects([]);
    setPlan(null);
    setProgress(null);
    setActivePage('dashboard');
    setActiveChapterId(null);
  }

  function handleOpenChapter(chapterId: number) {
    setActiveChapterId(chapterId);
    setActivePage('chapter');
  }

  if (!authChecked) {
    return <div className="loading-state">Loading StudyQuest…</div>;
  }

  if (!user || initialResetToken) {
    return (
      <AuthPage
        initialResetToken={initialResetToken}
        initialVerifyToken={initialVerifyToken}
        initialAuthError={initialAuthError}
        onAuthenticated={(u, opts) => {
          setUser(u);
          if (opts?.verificationPreviewUrl) {
            setVerifyPreviewUrl(opts.verificationPreviewUrl);
          }
          if (opts?.isNewSignup) {
            setShowSyllabusSetup(true);
          }
          if (window.location.search) {
            window.history.replaceState({}, '', window.location.pathname);
          }
        }}
      />
    );
  }

  if (showSyllabusSetup) {
    return (
      <SetupSyllabusPage
        user={user}
        replaceMode={replaceSyllabusMode}
        onComplete={async (updatedUser) => {
          setUser(updatedUser);
          setShowSyllabusSetup(false);
          setReplaceSyllabusMode(false);
          setActivePage('dashboard');
          await refreshWorkspace(false);
        }}
        onSkip={() => {
          setShowSyllabusSetup(false);
          setReplaceSyllabusMode(false);
          setActivePage('dashboard');
        }}
      />
    );
  }

  return (
    <div className="app-shell">
      <Sidebar
        activePage={activePage}
        onSelectPage={(page) => setActivePage(page)}
        backlogCount={plan ? plan.backlog.length : 0}
        userEmail={user.email}
        onSignOut={() => void handleSignOut()}
      />

      <main className="main-content" id="main-content">
        {verifyMsg && <div className="banner banner-success">{verifyMsg}</div>}

        {user.auth_provider === 'password' && !user.email_verified && (
          <div className="banner banner-warning" role="status">
            <div>
              <strong>Please verify your email ({user.email}).</strong>{' '}
              {verifyPreviewUrl && (
                <a
                  href={verifyPreviewUrl}
                  style={{ color: 'var(--forest)', fontWeight: 700, marginLeft: 4 }}
                >
                  Open dev verification link →
                </a>
              )}
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={async () => {
                const res = await api.resendVerification();
                if (res.already_verified) {
                  setUser((prev) => (prev ? { ...prev, email_verified: true } : prev));
                  setVerifyPreviewUrl(null);
                  setVerifyMsg('Your email address is already verified!');
                  return;
                }
                if (res.dev_preview_url) setVerifyPreviewUrl(res.dev_preview_url);
                setVerifyMsg(
                  res.dev_preview_url
                    ? 'Verification link generated (SMTP not configured — use the link in the banner).'
                    : 'Verification email sent!',
                );
              }}
            >
              Resend Link
            </button>
          </div>
        )}

        {error && (
          <div className="banner banner-danger" role="alert">
            <div>
              <strong>Error:</strong> {error}
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void refreshWorkspace(false)}>
              Retry
            </button>
          </div>
        )}

        {loading || !plan || !progress ? (
          <div className="loading-state">Loading your workspace…</div>
        ) : (
          <>
            {activePage === 'dashboard' && (
              <DashboardPage
                studentName={user.name}
                plan={plan}
                progress={progress}
                subjects={subjects}
                busy={busy}
                onNavigate={setActivePage}
                onOpenSyllabusSetup={() => setShowSyllabusSetup(true)}
                onOpenChapter={handleOpenChapter}
                onOpenReplan={(d) => void handleOpenReplan(d)}
                onToggleChapterComplete={async (chapterId, completed) => {
                  await runAction(() =>
                    api.updateChapter(chapterId, { status: completed ? 'completed' : 'todo' }),
                  );
                }}
                onSaveSession={async (input) => {
                  await runAction(() => api.createSession(input));
                }}
              />
            )}

            {activePage === 'plan' && (
              <MyPlanPage
                plan={plan}
                busy={busy}
                onPreviewReplan={(d) => void handleOpenReplan(d)}
                onToggleAllocation={async (id, completed) => {
                  await runAction(() => api.toggleAllocation(id, completed));
                }}
                onOpenChapter={handleOpenChapter}
                onOpenSyllabus={() => setActivePage('syllabus')}
              />
            )}

            {activePage === 'syllabus' && (
              <SyllabusPage
                subjects={subjects}
                defaultUniversity={user.university}
                defaultCourse={user.course}
                defaultSemester={user.semester}
                onRefresh={() => refreshWorkspace(false)}
                onOpenChapter={handleOpenChapter}
                onOpenUploadNewSyllabus={(replaceExisting) => {
                  setReplaceSyllabusMode(replaceExisting);
                  setShowSyllabusSetup(true);
                }}
              />
            )}

            {activePage === 'chapter' && activeChapterId !== null && (
              <ChapterPage
                chapterId={activeChapterId}
                onBack={() => setActivePage('syllabus')}
                onChapterUpdated={() => refreshWorkspace(false)}
                onOpenSyllabus={() => setActivePage('syllabus')}
              />
            )}

            {activePage === 'progress' && (
              <ProgressPage
                progress={progress}
                onOpenSyllabus={() => setActivePage('syllabus')}
                onOpenChapter={handleOpenChapter}
              />
            )}

            {activePage === 'settings' && (
              <SettingsPage
                user={user}
                availability={availability}
                onUpdateProfile={async (input) => {
                  const res = await runAction(() => api.updateProfile(input));
                  if (res) setUser(res.user);
                }}
                onUpsertOverride={async (date, minutes) => {
                  await runAction(() => api.updateAvailability({ date, minutes }));
                }}
                onLoadSampleData={async () => {
                  await runAction(() => api.loadSampleData());
                }}
                onResetAllData={async () => {
                  await runAction(() => api.resetData());
                }}
                onSignOut={() => void handleSignOut()}
              />
            )}
          </>
        )}
      </main>

      <ReplanModal
        preview={replanPreview}
        committing={committingReplan}
        onConfirm={() => void handleCommitReplan()}
        onCancel={() => setReplanPreview(null)}
      />
    </div>
  );
}
