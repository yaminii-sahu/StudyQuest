import { useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  getAdditionalUserInfo,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { api, type AuthProviders, type User } from '../api.ts';
import { CompassLogo, SleepingCatIllustration, SparkleStar } from '../components/Illustrations.tsx';
import { auth } from '../firebase.ts';

function formatFirebaseError(err: unknown): string {
  const code = (err as { code?: string })?.code ?? '';
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return 'Invalid email or password.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'An account with this email already exists.';
  }
  if (code === 'auth/weak-password') {
    return 'Password must be at least 8 characters.';
  }
  if (code === 'auth/invalid-email') {
    return 'Please enter a valid email address.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'This domain is not authorized in Firebase Console (Authentication → Settings → Authorized domains).';
  }
  return err instanceof Error ? err.message : 'Authentication failed.';
}

interface AuthPageProps {
  onAuthenticated: (
    user: User,
    opts?: { isNewSignup?: boolean; verificationPreviewUrl?: string },
  ) => void;
  initialResetToken?: string | null;
  initialVerifyToken?: string | null;
  initialAuthError?: string | null;
}

type AuthMode = 'signin' | 'signin_otp' | 'signup' | 'forgot' | 'forgot_otp' | 'reset';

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
  const [otpCode, setOtpCode] = useState('');
  const [otpEmail, setOtpEmail] = useState('');
  const [otpChallenge, setOtpChallenge] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [loadSample, setLoadSample] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(initialAuthError ?? null);
  const [notice, setNotice] = useState<string | null>(null);
  const [needsEmailVerify, setNeedsEmailVerify] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [cooldown]);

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
    setNeedsEmailVerify(false);
    const trimmedEmail = email.trim().toLowerCase();
    try {
      if (mode === 'signup') {
        const trimmedName = name.trim();
        if (!trimmedName) {
          throw new Error('Full name is required.');
        }
        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        await updateProfile(cred.user, { displayName: trimmedName });
        await sendEmailVerification(cred.user);
        const idToken = await cred.user.getIdToken(true);
        const res = await api.firebaseAuth({
          id_token: idToken,
          name: trimmedName,
          load_sample: loadSample,
        });
        onAuthenticated(res.user, { isNewSignup: true });
      } else if (mode === 'signin') {
        const cred = await signInWithEmailAndPassword(auth, trimmedEmail, password);
        await cred.user.reload();
        if (!cred.user.emailVerified) {
          setNeedsEmailVerify(true);
          setCooldown(0);
          setError(
            'Please verify your email first. Check your inbox (and spam folder) for the Firebase verification link, then click Sign In again.',
          );
          return;
        }
        const idToken = await cred.user.getIdToken(true);
        const res = await api.firebaseAuth({ id_token: idToken });
        onAuthenticated(res.user);
      } else if (mode === 'signin_otp') {
        const res = await api.verifySigninOtp({
          email: otpEmail || trimmedEmail,
          otp: otpCode,
          challenge_token: otpChallenge,
        });
        onAuthenticated(res.user);
      } else if (mode === 'forgot') {
        await sendPasswordResetEmail(auth, trimmedEmail);
        setNotice(
          `Password reset email sent to ${trimmedEmail}. Check your inbox (and spam folder), then sign in with your new password.`,
        );
        setMode('signin');
      } else if (mode === 'forgot_otp') {
        const res = await api.resetPasswordOtp({
          email: otpEmail || trimmedEmail,
          otp: otpCode,
          new_password: newPassword,
          challenge_token: otpChallenge,
        });
        setNotice(res.message);
        setMode('signin');
        setNewPassword('');
        setOtpCode('');
      } else if (mode === 'reset' && initialResetToken) {
        const res = await api.resetPassword(initialResetToken, newPassword);
        setNotice(res.message);
        setMode('signin');
        setNewPassword('');
      }
    } catch (err) {
      setError(formatFirebaseError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogleSignIn() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    setNeedsEmailVerify(false);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const cred = await signInWithPopup(auth, provider);
      const info = getAdditionalUserInfo(cred);
      const idToken = await cred.user.getIdToken(true);
      const res = await api.firebaseAuth({
        id_token: idToken,
        name: cred.user.displayName || '',
        load_sample: loadSample,
      });
      onAuthenticated(res.user, { isNewSignup: Boolean(info?.isNewUser) });
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        setError(formatFirebaseError(err));
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleResendVerificationEmail() {
    if (cooldown > 0 || busy) return;
    const current = auth.currentUser;
    if (!current) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await sendEmailVerification(current);
      setCooldown(60);
      setNotice(`Verification email resent to ${current.email}. Check your inbox or spam folder.`);
    } catch (err) {
      setError(formatFirebaseError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleResendOtp() {
    if (cooldown > 0 || busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (mode === 'signin_otp') {
        const res = await api.resendSigninOtp({ email: otpEmail || email, password });
        setOtpChallenge(res.challenge_token || '');
        setCooldown(res.cooldown_seconds || 60);
        setNotice(res.message);
      } else if (mode === 'forgot_otp') {
        const res = await api.forgotPassword(otpEmail || email);
        setOtpChallenge(res.challenge_token || '');
        setCooldown(res.cooldown_seconds || 60);
        setNotice(res.message);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to resend OTP.');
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
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 8, marginBottom: 24 }}>
            <CompassLogo size={56} />
            <div style={{ fontSize: 24, fontWeight: 800, color: '#fff' }}>StudyQuest</div>
            <div style={{ fontSize: 13, color: 'var(--sage)' }}>Plan. Study. Achieve.</div>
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
          {needsEmailVerify && (
            <div style={{ marginBottom: 12, textAlign: 'center' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={busy || cooldown > 0}
                onClick={() => void handleResendVerificationEmail()}
              >
                {cooldown > 0 ? `Resend verification email (${cooldown}s)` : 'Resend verification email'}
              </button>
            </div>
          )}

          {/* Continue with Google (Firebase Auth) */}
          {(mode === 'signin' || mode === 'signup') && (
            <div style={{ marginBottom: 14 }}>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy}
                onClick={() => void handleGoogleSignIn()}
                style={{
                  width: '100%',
                  padding: '10px 14px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 10,
                }}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                  <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
                  <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
                  <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
                </svg>
                <span>Continue with Google</span>
              </button>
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

            {(mode === 'signin_otp' || mode === 'forgot_otp') && (
              <div className="field">
                <label htmlFor="auth-otp">6-digit verification code sent to {otpEmail || email}</label>
                <input
                  id="auth-otp"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Enter 6-digit OTP"
                  autoComplete="one-time-code"
                  required
                />
              </div>
            )}

            {(mode === 'reset' || mode === 'forgot_otp') && (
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
                  : mode === 'signin_otp'
                    ? 'Verify & Sign In'
                    : mode === 'signup'
                      ? 'Create Account'
                      : mode === 'forgot'
                        ? 'Send Reset Email'
                        : mode === 'forgot_otp'
                          ? 'Verify OTP & Reset Password'
                          : 'Update Password'}
            </button>
          </form>

          {(mode === 'signin_otp' || mode === 'forgot_otp') && (
            <div style={{ marginTop: 10, textAlign: 'center' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={busy || cooldown > 0}
                onClick={() => void handleResendOtp()}
              >
                {cooldown > 0 ? `Resend OTP (${cooldown}s)` : 'Resend OTP'}
              </button>
            </div>
          )}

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
            {(mode === 'forgot' || mode === 'forgot_otp' || mode === 'reset' || mode === 'signin_otp') && (
              <button
                type="button"
                className="view-link"
                onClick={() => {
                  setMode('signin');
                  setError(null);
                  setNotice(null);
                  setOtpCode('');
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
