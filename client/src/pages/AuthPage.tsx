import { useEffect, useState } from 'react';
import { api, type AuthProviders, type User } from '../api.ts';
import { CompassLogo, SleepingCatIllustration, SparkleStar } from '../components/Illustrations.tsx';

interface AuthPageProps {
  onAuthenticated: (
    user: User,
    opts?: { isNewSignup?: boolean; verificationPreviewUrl?: string },
  ) => void;
  initialResetToken?: string | null;
  initialVerifyToken?: string | null;
  initialAuthError?: string | null;
}

type AuthMode = 'signin' | 'signup' | 'forgot' | 'reset';

export function AuthPage({
  onAuthenticated,
  initialResetToken,
  initialVerifyToken,
  initialAuthError,
}: AuthPageProps) {
  const [mode, setMode] = useState<AuthMode>(initialResetToken ? 'reset' : 'signin');
  const [providers, setProviders] = useState<AuthProviders | null>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [loadSample, setLoadSample] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(initialAuthError ?? null);
  const [notice, setNotice] = useState<string | null>(null);
  const [devLink, setDevLink] = useState<string | null>(null);

  useEffect(() => {
    void api.getAuthProviders().then(setProviders).catch(() => setProviders(null));
  }, []);

  useEffect(() => {
    if (!initialVerifyToken) return;
    void api
      .verifyEmail(initialVerifyToken)
      .then(() => {
        setNotice('Email verified successfully! You can now sign in.');
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Verification failed.');
      });
  }, [initialVerifyToken]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    setDevLink(null);
    try {
      if (mode === 'signup') {
        const res = await api.signup({ name, email, password, load_sample: loadSample });
        onAuthenticated(res.user, {
          isNewSignup: true,
          verificationPreviewUrl: res.verification.dev_preview_url || undefined,
        });
      } else if (mode === 'signin') {
        const res = await api.signin({ email, password });
        onAuthenticated(res.user);
      } else if (mode === 'forgot') {
        const res = await api.forgotPassword(email);
        setNotice(res.message);
        if (res.dev_preview_url) setDevLink(res.dev_preview_url);
      } else if (mode === 'reset' && initialResetToken) {
        const res = await api.resetPassword(initialResetToken, newPassword);
        setNotice(res.message);
        setMode('signin');
        setNewPassword('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'grid',
        gridTemplateColumns: 'minmax(280px, 420px) minmax(0, 1fr)',
        background: 'var(--cream)',
      }}
      className="auth-layout"
    >
      <aside
        style={{
          background: 'var(--forest)',
          color: 'var(--cream)',
          padding: '44px 36px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          gap: 24,
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 24 }}>
            <CompassLogo size={46} />
            <div>
              <div style={{ fontSize: 24, fontWeight: 800, color: '#fff' }}>StudyQuest</div>
              <div style={{ fontSize: 13, color: 'var(--sage)' }}>Plan. Study. Achieve.</div>
            </div>
          </div>
          <h1 style={{ fontSize: 30, lineHeight: 1.2, margin: '0 0 12px', color: '#fff' }}>
            Your calm, exam-ready study workspace.
          </h1>
          <p style={{ margin: 0, fontSize: 14, color: 'var(--sage)', lineHeight: 1.6 }}>
            Sign up with any personal or university email — or continue with Google. Keep your
            syllabus, notes, quizzes, and chat history private to your account.
          </p>
        </div>

        <div className="sidebar-cat-card" style={{ margin: 0, minHeight: 240 }}>
          <p className="sidebar-cat-text">You&apos;re doing great!</p>
          <SleepingCatIllustration />
        </div>
      </aside>

      <main
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '32px 24px',
        }}
      >
        <div className="card" style={{ width: '100%', maxWidth: 460, padding: 28 }}>
          <h2 style={{ margin: '0 0 16px', fontSize: 24, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 8 }}>
            <span>
              {mode === 'signin'
                ? 'Welcome back'
                : mode === 'signup'
                  ? 'Create your account'
                  : mode === 'forgot'
                    ? 'Forgot password'
                    : 'Set a new password'}
            </span>
            <SparkleStar size={20} />
          </h2>

          {(mode === 'signin' || mode === 'signup') && (
            <div className="tab-bar" role="tablist" style={{ width: '100%', display: 'grid', gridTemplateColumns: '1fr 1fr' }}>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signin'}
                className={`tab-btn ${mode === 'signin' ? 'active' : ''}`}
                onClick={() => {
                  setMode('signin');
                  setError(null);
                  setNotice(null);
                }}
              >
                Sign In
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signup'}
                className={`tab-btn ${mode === 'signup' ? 'active' : ''}`}
                onClick={() => {
                  setMode('signup');
                  setError(null);
                  setNotice(null);
                }}
              >
                Sign Up
              </button>
            </div>
          )}

          {notice && <div className="banner banner-success">{notice}</div>}
          {error && (
            <div className="banner banner-danger" role="alert">
              {error}
            </div>
          )}
          {devLink && (
            <div className="banner banner-info" style={{ flexDirection: 'column', gap: 4 }}>
              <strong>Local dev link (SMTP not configured):</strong>
              <a href={devLink} style={{ color: 'var(--forest)', wordBreak: 'break-all', fontWeight: 600 }}>
                {devLink}
              </a>
            </div>
          )}

          {/* Continue with Google (shown only when configured on the backend) */}
          {(mode === 'signin' || mode === 'signup') && providers?.google_enabled && (
            <div style={{ marginBottom: 14 }}>
              <a
                href="/api/auth/google/start"
                className="btn btn-secondary"
                style={{ width: '100%', padding: '10px 14px', textDecoration: 'none' }}
              >
                <span>Continue with Google</span>
              </a>
              <div style={{ textAlign: 'center', fontSize: 11.5, color: 'var(--text-muted)', marginTop: 10 }}>
                or use your email and password
              </div>
            </div>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} className="stack" style={{ gap: 12 }}>
            {mode === 'signup' && (
              <div className="field">
                <label htmlFor="auth-name">Full name</label>
                <input
                  id="auth-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Yamini Sharma"
                  required
                />
              </div>
            )}

            {(mode === 'signin' || mode === 'signup' || mode === 'forgot') && (
              <div className="field">
                <label htmlFor="auth-email">Email address</label>
                <input
                  id="auth-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@gmail.com or you@university.edu"
                  autoComplete="email"
                  required
                />
              </div>
            )}

            {(mode === 'signin' || mode === 'signup') && (
              <div className="field">
                <label htmlFor="auth-password">Password</label>
                <input
                  id="auth-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'signup' ? 'At least 8 characters' : 'Your password'}
                  minLength={mode === 'signup' ? 8 : 1}
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  required
                />
              </div>
            )}

            {mode === 'reset' && (
              <div className="field">
                <label htmlFor="auth-new-pw">New password</label>
                <input
                  id="auth-new-pw"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  minLength={8}
                  autoComplete="new-password"
                  required
                />
              </div>
            )}

            {mode === 'signup' && (
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--text-secondary)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={loadSample}
                  onChange={(e) => setLoadSample(e.target.checked)}
                />
                Start with sample subjects (you can edit or clear anytime)
              </label>
            )}

            <button
              type="submit"
              className="btn btn-primary"
              style={{ width: '100%', padding: '12px 16px', marginTop: 4 }}
              disabled={busy}
            >
              {busy
                ? 'Please wait…'
                : mode === 'signin'
                  ? 'Sign In'
                  : mode === 'signup'
                    ? 'Create Account'
                    : mode === 'forgot'
                      ? 'Send Reset Link'
                      : 'Update Password'}
            </button>
          </form>

          <div style={{ marginTop: 14, textAlign: 'center', fontSize: 13 }}>
            {mode === 'signin' && (
              <button
                type="button"
                className="view-link"
                onClick={() => {
                  setMode('forgot');
                  setError(null);
                  setNotice(null);
                }}
              >
                Forgot your password?
              </button>
            )}
            {(mode === 'forgot' || mode === 'reset') && (
              <button
                type="button"
                className="view-link"
                onClick={() => {
                  setMode('signin');
                  setError(null);
                  setNotice(null);
                  setDevLink(null);
                }}
              >
                ← Back to Sign In
              </button>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
