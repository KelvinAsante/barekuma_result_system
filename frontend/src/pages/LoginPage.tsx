import { useState, type FormEvent } from "react";
import { ArrowRight, Eye, EyeOff, KeyRound, LockKeyhole, Mail } from "lucide-react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { BrandMark } from "../components/Brand";
import { sendPasswordReset, signIn } from "../lib/auth";
import { supabase } from "../lib/supabase";
import { useSessionDraft } from "../lib/useSessionDraft";

type LoginDraft = { mode: "login" | "recovery"; email: string };
const emptyLoginDraft: LoginDraft = { mode: "login", email: "" };

export function LoginPage() {
  const navigate = useNavigate();
  const { session, loading, profileLoading } = useAuth();
  const [loginDraft, setLoginDraft, clearLoginDraft] = useSessionDraft("auth:login", emptyLoginDraft);
  const { mode, email } = loginDraft;
  const updateLoginDraft = (patch: Partial<LoginDraft>) => setLoginDraft((current) => ({ ...current, ...patch }));
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (loading || (session && profileLoading)) {
    return (
      <main className="loading-screen">
        <span className="brand-mark">B</span>
        <span className="spinner" />
        <p>Checking your account…</p>
      </main>
    );
  }
  if (session) {
    return <Navigate to="/" replace />;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);

    try {
      if (mode === "recovery") {
        await sendPasswordReset(email, `${window.location.origin}/reset-password`);
        clearLoginDraft();
        setMessage("If an account exists for that email, a password reset link has been sent.");
      } else {
        await signIn(email, password);
        clearLoginDraft();
        navigate("/", { replace: true });
      }
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-brand-panel">
        <div className="login-brand">
          <BrandMark />
          <div>
            <p className="brand-name">BAREKUMA D/A J.H.S</p>
            <p className="brand-caption">Examination management</p>
          </div>
        </div>
        <div className="login-welcome">
          <span className="eyebrow">SCHOOL PORTAL</span>
          <h1>Learning, progress, all in one place.</h1>
          <div className="login-art" aria-hidden="true">
            <div className="art-sun" />
            <div className="art-card art-card-back" />
            <div className="art-card art-card-front">
              <span className="art-line art-line-wide" />
              <span className="art-line" />
              <span className="art-line art-line-short" />
              <span className="art-check">✓</span>
            </div>
            <div className="art-leaf art-leaf-one" />
            <div className="art-leaf art-leaf-two" />
          </div>
        </div>
        <p className="login-footer">A brighter view of school progress.</p>
      </section>

      <section className="login-form-panel">
        <div className="login-form-wrap">
          <div className="mobile-login-brand">
            <BrandMark />
            <span className="brand-name">BAREKUMA D/A J.H.S</span>
          </div>
          <div className="form-heading">
            <span className="eyebrow">{mode === "login" ? "WELCOME BACK" : "ACCOUNT RECOVERY"}</span>
            <h2>{mode === "login" ? "Sign in to your account" : "Reset your password"}</h2>
            <p>
              {mode === "login"
                ? "Use the school account provided by your administrator."
                : "We’ll send a secure reset link to your school email."}
            </p>
          </div>

          <form className="auth-form" onSubmit={handleSubmit}>
            <label htmlFor="email">Email address</label>
            <div className="input-wrap">
              <Mail size={18} aria-hidden="true" />
              <input
                id="email"
                type="email"
                autoComplete="email"
                placeholder="name@school.edu"
                value={email}
                onChange={(event) => updateLoginDraft({ email: event.target.value })}
                required
              />
            </div>

            {mode === "login" && (
              <>
                <div className="password-label-row">
                  <label htmlFor="password">Password</label>
                  <button
                    className="text-button"
                    type="button"
                    onClick={() => {
                      updateLoginDraft({ mode: "recovery" });
                      setError(null);
                      setMessage(null);
                    }}
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="input-wrap">
                  <LockKeyhole size={18} aria-hidden="true" />
                  <input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                  />
                  <button
                    className="input-action"
                    type="button"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    onClick={() => setShowPassword((visible) => !visible)}
                  >
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
              </>
            )}

            {error && <div className="form-alert form-alert-error" role="alert">{error}</div>}
            {message && <div className="form-alert form-alert-success" role="status">{message}</div>}

            <button className="button button-primary auth-submit" type="submit" disabled={busy}>
              {busy ? "Please wait…" : mode === "login" ? "Sign in" : "Send reset link"}
              {mode === "login" ? <ArrowRight size={17} /> : <KeyRound size={17} />}
            </button>
          </form>

          {mode === "recovery" ? (
            <button
              className="back-link"
              type="button"
              onClick={() => {
                updateLoginDraft({ mode: "login" });
                setError(null);
                setMessage(null);
              }}
            >
              Back to sign in
            </button>
          ) : (
            <p className="login-help">
              Teacher? <Link to="/teacher-signup">Create an account</Link>
            </p>
          )}
          <div className="login-privacy">
            <LockKeyhole size={14} />
            <span>Your school records are protected.</span>
          </div>
        </div>
        <footer className="login-bottom">© {new Date().getFullYear()} BAREKUMA D/A J.H.S</footer>
      </section>
    </main>
  );
}

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [complete, setComplete] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (password.length < 8) {
      setError("Choose a password with at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }

    setBusy(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      setComplete(true);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not update your password.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="reset-page">
      <section className="reset-card">
        <BrandMark />
        {complete ? (
          <>
            <span className="eyebrow">PASSWORD UPDATED</span>
            <h1>You’re all set.</h1>
            <p>Your password has been updated. Sign in with your new password to continue.</p>
            <button className="button button-primary" onClick={() => navigate("/login")}>Go to sign in</button>
          </>
        ) : (
          <>
            <span className="eyebrow">SECURE YOUR ACCOUNT</span>
            <h1>Choose a new password</h1>
            <p>Use at least 8 characters that you haven’t used for another account.</p>
            <form className="auth-form" onSubmit={handleSubmit}>
              <label htmlFor="new-password">New password</label>
              <div className="input-wrap">
                <LockKeyhole size={18} aria-hidden="true" />
                <input
                  id="new-password"
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                  minLength={8}
                />
              </div>
              <label htmlFor="confirm-password">Confirm new password</label>
              <div className="input-wrap">
                <LockKeyhole size={18} aria-hidden="true" />
                <input
                  id="confirm-password"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  required
                />
              </div>
              {error && <div className="form-alert form-alert-error" role="alert">{error}</div>}
              <button className="button button-primary auth-submit" disabled={busy}>
                {busy ? "Updating…" : "Update password"}
                <ArrowRight size={17} />
              </button>
            </form>
          </>
        )}
      </section>
    </main>
  );
}
