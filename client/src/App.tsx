import { useCallback, useEffect, useState } from 'react';
import { signOut } from 'firebase/auth';
import { auth } from './firebase.ts';
import {
  api,
  localTodayIso,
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
import { hideNativeSplash, registerAndroidBackHandler } from './utils/native.ts';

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
  const [generatePlanOpen, setGeneratePlanOpen] = useState(false);
  const [generatePlanFromDate, setGeneratePlanFromDate] = useState<string | undefined>(undefined);
  const [selectedSubjectIds, setSelectedSubjectIds] = useState<number[]>([]);
  const [planExamDates, setPlanExamDates] = useState<Record<number, string>>({});
  const [planPrioritizedIds, setPlanPrioritizedIds] = useState<number[]>([]);
  const [confirmReplacePlan, setConfirmReplacePlan] = useState(false);
  const [appStatus, setAppStatus] = useState<'checking' | 'online' | 'offline' | 'server_unavailable'>(
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'checking',
  );

  useEffect(() => {
    let cancelled = false;
    let intervalId: number | null = null;

    async function runHealthCheck(retryOnFail = true) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (!cancelled) setAppStatus('offline');
        return;
      }
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 5000);
      try {
        await api.checkHealth(controller.signal);
        if (!cancelled) setAppStatus('online');
      } catch {
        if (retryOnFail && !cancelled && (typeof navigator === 'undefined' || navigator.onLine)) {
          window.clearTimeout(timeoutId);
          await new Promise((r) => window.setTimeout(r, 1200));
          if (!cancelled) await runHealthCheck(false);
          return;
        }
        if (!cancelled) {
          setAppStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'server_unavailable');
        }
      } finally {
        window.clearTimeout(timeoutId);
      }
    }

    function startPolling() {
      if (intervalId !== null) return;
      intervalId = window.setInterval(() => {
        if (document.visibilityState === 'visible') {
          void runHealthCheck();
        }
      }, 30000);
    }

    function stopPolling() {
      if (intervalId !== null) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
    }

    function handleVisibilityChange() {
      if (document.visibilityState === 'visible') {
        void runHealthCheck();
        startPolling();
      } else {
        stopPolling();
      }
    }

    function handleOnline() {
      void runHealthCheck();
    }

    function handleOffline() {
      if (!cancelled) setAppStatus('offline');
    }

    if (document.visibilityState === 'visible') {
      void runHealthCheck();
      startPolling();
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      cancelled = true;
      stopPolling();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (authChecked) {
      void hideNativeSplash();
    }
  }, [authChecked]);

  useEffect(() => {
    let cleanup: () => void = () => {};
    void registerAndroidBackHandler(() => {
      if (replanPreview) {
        setReplanPreview(null);
        return true;
      }
      if (generatePlanOpen) {
        setGeneratePlanOpen(false);
        return true;
      }
      if (showSyllabusSetup) {
        setShowSyllabusSetup(false);
        return true;
      }
      if (activePage === 'chapter') {
        setActivePage('syllabus');
        return true;
      }
      if (activePage !== 'dashboard') {
        setActivePage('dashboard');
        return true;
      }
      return false;
    }).then((fn) => {
      cleanup = fn;
    });
    return () => cleanup();
  }, [replanPreview, generatePlanOpen, showSyllabusSetup, activePage]);

  const refreshWorkspace = useCallback(async (showLoader = false) => {
    if (showLoader) setLoading(true);
    setError(null);
    const snapKey = user ? `studyquest_ws_v1_${user.email.toLowerCase()}` : null;
    try {
      let [subs, avail, pl, prog] = await Promise.all([
        api.getSubjects(),
        api.getAvailability(),
        api.getPlan(),
        api.getProgress(),
      ]);

      if ((subs.length === 0 || pl.allocations.length === 0 || prog.total_chapters === 0) && snapKey) {
        try {
          const rawSnap = localStorage.getItem(snapKey);
          if (rawSnap) {
            const snap = JSON.parse(rawSnap) as {
              default_daily_minutes?: number;
              overrides?: Array<{ date: string; minutes: number }>;
              subjects?: Subject[];
              allocations?: Array<{
                subject_name: string;
                chapter_title: string;
                date: string;
                minutes: number;
                completed: boolean;
              }>;
              revision_days?: Array<{ date: string; subject: string; note: string }>;
              profile?: {
                name?: string;
                university?: string;
                course?: string;
                semester?: string;
                default_daily_minutes?: number;
              };
              recent_sessions?: Array<{
                chapter_title: string;
                subject_name: string;
                started_at: string;
                ended_at: string;
                minutes: number;
              }>;
            };
            const snapHasWork =
              Array.isArray(snap.subjects) &&
              snap.subjects.length > 0 &&
              (subs.length === 0 || (Array.isArray(snap.allocations) && snap.allocations.length > 0 && pl.allocations.length === 0));
            if (snapHasWork) {
              const restored = await api.restoreWorkspace({
                today: localTodayIso(),
                default_daily_minutes: snap.default_daily_minutes ?? 180,
                overrides: snap.overrides ?? [],
                subjects: snap.subjects!,
                allocations: snap.allocations ?? [],
                revision_days: snap.revision_days ?? [],
                recent_sessions: snap.recent_sessions ?? [],
                profile: snap.profile,
              });
              if (restored.subjects && restored.subjects.length > 0) {
                subs = restored.subjects;
                avail = restored.availability;
                pl = restored.plan;
                if (restored.progress) prog = restored.progress;
                if (
                  restored.user &&
                  (restored.user.university !== user?.university ||
                    restored.user.course !== user?.course ||
                    restored.user.semester !== user?.semester ||
                    restored.user.default_daily_minutes !== user?.default_daily_minutes)
                ) {
                  setUser(restored.user);
                }
              } else if (snap.subjects) {
                subs = snap.subjects;
              }
            }
          }
        } catch {
          // ignore snapshot restore errors
        }
      }

      if (snapKey && (subs.length > 0 || user)) {
        try {
          localStorage.setItem(
            snapKey,
            JSON.stringify({
              default_daily_minutes: avail.default_daily_minutes,
              overrides: avail.overrides,
              subjects: subs,
              allocations: pl.allocations.map((a) => ({
                subject_name: a.subject_name,
                chapter_title: a.chapter_title,
                date: a.date,
                minutes: a.minutes,
                completed: a.completed,
              })),
              revision_days: pl.revision_days ?? [],
              profile: user
                ? {
                    name: user.name,
                    university: user.university,
                    course: user.course,
                    semester: user.semester,
                    default_daily_minutes: avail.default_daily_minutes,
                  }
                : undefined,
              recent_sessions: prog.recent_sessions.map((rs) => ({
                chapter_title: rs.chapter_title,
                subject_name: rs.subject_name,
                started_at: rs.started_at,
                ended_at: rs.ended_at,
                minutes: rs.minutes,
              })),
            }),
          );
        } catch {
          // ignore quota errors
        }
      }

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
  }, [user]);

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

  function initPlanModalState(fromDate?: string) {
    setGeneratePlanFromDate(fromDate);
    const schedulableIds = subjects
      .filter((s) => s.chapters.some((c) => c.status !== 'completed' && c.remaining_minutes > 0))
      .map((s) => s.id);
    setSelectedSubjectIds(schedulableIds);
    const initialDates: Record<number, string> = {};
    for (const s of subjects) {
      initialDates[s.id] = s.exam_date || '';
    }
    setPlanExamDates(initialDates);
    setPlanPrioritizedIds([]);
    setConfirmReplacePlan(false);
    setGeneratePlanOpen(true);
  }

  async function handleOpenReplan(fromDate?: string) {
    initPlanModalState(fromDate);
  }

  async function handleGeneratePlan(fromDate?: string) {
    initPlanModalState(fromDate);
  }

  async function handleCreatePlanClick() {
    if (selectedSubjectIds.length === 0) return;
    setError(null);
    const today = localTodayIso();
    for (const sid of selectedSubjectIds) {
      const d = (planExamDates[sid] || '').trim();
      if (d && d < today) {
        setError('Exam date cannot be in the past.');
        return;
      }
    }
    const preview = await runAction(
      () =>
        api.aiPreviewPlan(generatePlanFromDate, selectedSubjectIds, {
          exam_dates: planExamDates,
          prioritized_chapter_ids: planPrioritizedIds,
        }),
      false,
    );
    if (!preview) return;
    if (preview.proposed_allocations.length === 0 && (preview.shortage_minutes ?? 0) === 0) {
      setGeneratePlanOpen(false);
      setConfirmReplacePlan(false);
      setError('Selected subjects have no remaining incomplete chapters to schedule.');
      return;
    }
    setGeneratePlanOpen(false);
    setConfirmReplacePlan(false);
    setReplanPreview(preview);
  }

  async function handleCommitReplan() {
    if (!replanPreview) return;
    setCommittingReplan(true);
    setError(null);
    try {
      const revisionDaysToSave =
        replanPreview.ai_revision_days && replanPreview.ai_revision_days.length > 0
          ? replanPreview.ai_revision_days
          : (replanPreview.revision_buffers ?? []).map((rb) => ({
              date: rb.start_date,
              subject: rb.subject_name,
              note: `Revision (${rb.revision_days}d)`,
            }));

      const res = await api.commitPlan(
        replanPreview.from_date,
        selectedSubjectIds.length > 0 ? selectedSubjectIds : undefined,
        {
          exam_dates: planExamDates,
          prioritized_chapter_ids: planPrioritizedIds,
          ...(replanPreview.planner_mode === 'ai'
            ? { proposed_allocations: replanPreview.proposed_allocations }
            : {}),
          revision_days: revisionDaysToSave,
        },
      );
      setPlan(res.plan);
      if (res.progress) setProgress(res.progress);
      if (user) {
        try {
          const snapKey = `studyquest_ws_v1_${user.email.toLowerCase()}`;
          const rawSnap = localStorage.getItem(snapKey);
          const prevSnap = rawSnap ? (JSON.parse(rawSnap) as Record<string, unknown>) : {};
          localStorage.setItem(
            snapKey,
            JSON.stringify({
              ...prevSnap,
              allocations: res.plan.allocations.map((a) => ({
                subject_name: a.subject_name,
                chapter_title: a.chapter_title,
                date: a.date,
                minutes: a.minutes,
                completed: a.completed,
              })),
              revision_days: res.plan.revision_days ?? [],
            }),
          );
        } catch {
          // ignore storage errors
        }
      }
      setReplanPreview(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save plan.');
    } finally {
      setCommittingReplan(false);
    }
  }

  async function handleSignOut() {
    await signOut(auth).catch(() => undefined);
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
        {appStatus === 'offline' && (
          <div className="banner banner-warning" role="status">
            <div>
              <strong>You&apos;re offline.</strong> Changes require an internet connection to sync with your account.
            </div>
          </div>
        )}
        {appStatus === 'server_unavailable' && (
          <div className="banner banner-warning" role="status">
            <div>
              <strong>Server unavailable.</strong> Your device is online, but StudyQuest&apos;s server could not be reached.
            </div>
          </div>
        )}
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
                onGeneratePlan={(d) => void handleGeneratePlan(d)}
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
                onCompleteBacklogChapter={async (chapterId) => {
                  await runAction(() =>
                    api.updateChapter(chapterId, { status: 'completed', remaining_minutes: 0 }),
                  );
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
                appStatus={appStatus}
                onUpdateProfile={async (input) => {
                  setBusy(true);
                  setError(null);
                  try {
                    const res = await api.updateProfile(input);
                    setUser(res.user);
                    await refreshWorkspace(false);
                  } catch (err) {
                    const msg = err instanceof Error ? err.message : 'Failed to save profile.';
                    setError(msg);
                    throw err;
                  } finally {
                    setBusy(false);
                  }
                }}
                onUpsertOverride={async (date, minutes) => {
                  setBusy(true);
                  setError(null);
                  try {
                    await api.updateAvailability({ date, minutes });
                    await refreshWorkspace(false);
                  } catch (err) {
                    const msg = err instanceof Error ? err.message : 'Failed to update override.';
                    setError(msg);
                    throw err;
                  } finally {
                    setBusy(false);
                  }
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
        dailyLimitMinutes={availability.default_daily_minutes}
        prioritizedChapterIds={planPrioritizedIds}
        onRegenerate={async () => {
          if (!replanPreview) return;
          setCommittingReplan(true);
          setError(null);
          try {
            const next = await api.aiPreviewPlan(
              replanPreview.from_date,
              selectedSubjectIds.length > 0 ? selectedSubjectIds : undefined,
              { exam_dates: planExamDates, prioritized_chapter_ids: planPrioritizedIds },
            );
            setReplanPreview(next);
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not regenerate AI plan.');
          } finally {
            setCommittingReplan(false);
          }
        }}
        onApplyDailyLimit={async (newMinutes) => {
          setCommittingReplan(true);
          try {
            const profRes = await api.updateProfile({ default_daily_minutes: newMinutes });
            setUser(profRes.user);
            setAvailability((prev) => ({ ...prev, default_daily_minutes: newMinutes }));
            if (replanPreview) {
              const next = await api.previewPlan(
                replanPreview.from_date,
                selectedSubjectIds.length > 0 ? selectedSubjectIds : undefined,
                { exam_dates: planExamDates, prioritized_chapter_ids: planPrioritizedIds },
              );
              setReplanPreview(next);
            }
          } finally {
            setCommittingReplan(false);
          }
        }}
        onTogglePrioritize={async (chapterId) => {
          const nextPrio = planPrioritizedIds.includes(chapterId)
            ? planPrioritizedIds.filter((id) => id !== chapterId)
            : [...planPrioritizedIds, chapterId];
          setPlanPrioritizedIds(nextPrio);
          if (replanPreview) {
            setCommittingReplan(true);
            try {
              const next = await api.previewPlan(
                replanPreview.from_date,
                selectedSubjectIds.length > 0 ? selectedSubjectIds : undefined,
                { exam_dates: planExamDates, prioritized_chapter_ids: nextPrio },
              );
              setReplanPreview(next);
            } finally {
              setCommittingReplan(false);
            }
          }
        }}
        onConfirm={() => void handleCommitReplan()}
        onCancel={() => setReplanPreview(null)}
      />

      {generatePlanOpen && (
        <div
          className="modal-backdrop plan-sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="generate-plan-subjects-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) {
              setGeneratePlanOpen(false);
              setConfirmReplacePlan(false);
            }
          }}
        >
          <div className="modal-panel narrow plan-sheet-panel">
            <div className="modal-header">
              <h2 id="generate-plan-subjects-title">What do you want to plan?</h2>
              <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
                {confirmReplacePlan
                  ? 'Confirm replacing your existing schedule.'
                  : 'Choose one or more subjects to include in your study plan.'}
              </p>
            </div>
            <div className="modal-body">
              {subjects.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '16px 8px' }}>
                  <p style={{ margin: '0 0 12px', fontSize: 14, color: 'var(--text-secondary)' }}>
                    You haven&apos;t added any subjects yet. Add a subject to build your study plan.
                  </p>
                </div>
              ) : confirmReplacePlan ? (
                <div className="banner banner-warning" style={{ margin: 0 }}>
                  <div>
                    <strong>Replace existing plan?</strong>
                    <div style={{ marginTop: 4, fontSize: 13 }}>
                      This will update your upcoming schedule for the {selectedSubjectIds.length} selected subject{selectedSubjectIds.length === 1 ? '' : 's'}. Completed tasks and study progress will be kept.
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '8px 12px',
                      marginBottom: 10,
                      borderRadius: 10,
                      background: 'var(--cream)',
                      border: '1px solid var(--border)',
                      cursor: 'pointer',
                      fontSize: 13,
                      fontWeight: 700,
                      color: 'var(--forest)',
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <input
                        type="checkbox"
                        checked={subjects.length > 0 && selectedSubjectIds.length === subjects.length}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedSubjectIds(subjects.map((s) => s.id));
                          } else {
                            setSelectedSubjectIds([]);
                          }
                        }}
                      />
                      Select all
                    </span>
                    <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)' }}>
                      {selectedSubjectIds.length} of {subjects.length}
                    </span>
                  </label>
                  <div className="stack" style={{ gap: 8 }}>
                    {selectedSubjectIds.length > 0 &&
                      subjects
                        .filter((s) => selectedSubjectIds.includes(s.id))
                        .reduce(
                          (sum, s) =>
                            sum + s.chapters.filter((c) => c.status !== 'completed' && c.remaining_minutes > 0).length,
                          0,
                        ) === 0 && (
                        <div className="banner banner-warning" style={{ margin: 0 }}>
                          <div>
                            Selected subjects have no remaining incomplete topics to schedule. Add topics in Syllabus or pick another subject.
                          </div>
                        </div>
                      )}
                    {subjects.map((sub) => {
                      const checked = selectedSubjectIds.includes(sub.id);
                      const incompleteCount = sub.chapters.filter(
                        (c) => c.status !== 'completed' && c.remaining_minutes > 0,
                      ).length;
                      return (
                        <label
                          key={sub.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 10,
                            padding: '10px 12px',
                            borderRadius: 10,
                            border: `1px solid ${checked ? 'var(--green)' : 'var(--border)'}`,
                            background: checked ? 'var(--sage-soft)' : 'var(--card)',
                            cursor: 'pointer',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedSubjectIds((prev) => [...prev, sub.id]);
                              } else {
                                setSelectedSubjectIds((prev) => prev.filter((id) => id !== sub.id));
                              }
                            }}
                          />
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--text)' }}>{sub.name}</div>
                            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                              {incompleteCount} incomplete topic{incompleteCount === 1 ? '' : 's'}
                            </div>
                            <div
                              style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6, flexWrap: 'wrap' }}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <label
                                htmlFor={`plan-exam-date-${sub.id}`}
                                style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}
                              >
                                Exam date (optional):
                              </label>
                              <input
                                id={`plan-exam-date-${sub.id}`}
                                type="date"
                                min={localTodayIso()}
                                value={planExamDates[sub.id] ?? ''}
                                onChange={(e) =>
                                  setPlanExamDates((prev) => ({ ...prev, [sub.id]: e.target.value }))
                                }
                                style={{
                                  padding: '3px 8px',
                                  borderRadius: 6,
                                  border: '1px solid var(--border)',
                                  fontSize: 12,
                                  background: 'var(--card)',
                                  color: 'var(--text)',
                                }}
                              />
                              {planExamDates[sub.id] && (
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  style={{ padding: '2px 8px', fontSize: 11 }}
                                  onClick={() =>
                                    setPlanExamDates((prev) => ({ ...prev, [sub.id]: '' }))
                                  }
                                >
                                  Clear
                                </button>
                              )}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
            <div className="modal-footer">
              {subjects.length === 0 ? (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setGeneratePlanOpen(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      setGeneratePlanOpen(false);
                      setActivePage('syllabus');
                    }}
                  >
                    Add Subject
                  </button>
                </>
              ) : confirmReplacePlan ? (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={busy}
                    onClick={() => setConfirmReplacePlan(false)}
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busy}
                    onClick={() => void handleCreatePlanClick()}
                  >
                    {busy ? 'Creating…' : 'Confirm & Create Plan'}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={busy}
                    onClick={() => setGeneratePlanOpen(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={
                      busy ||
                      selectedSubjectIds.length === 0 ||
                      subjects
                        .filter((s) => selectedSubjectIds.includes(s.id))
                        .reduce(
                          (sum, s) =>
                            sum + s.chapters.filter((c) => c.status !== 'completed' && c.remaining_minutes > 0).length,
                          0,
                        ) === 0
                    }
                    onClick={() => void handleCreatePlanClick()}
                  >
                    {busy ? 'Generating AI Plan…' : 'Generate Plan'}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
