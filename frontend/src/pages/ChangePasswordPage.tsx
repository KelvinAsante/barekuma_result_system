import { useState, type FormEvent } from "react";
import { ArrowRight, LockKeyhole } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { BrandMark } from "../components/Brand";
import { supabase } from "../lib/supabase";

export function ChangePasswordPage() {
  const navigate = useNavigate();
  const { profile } = useAuth();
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
      const { error: completionError } = await supabase.functions.invoke("complete-password-change", { body: {} });
      if (completionError) {
        let message = completionError.message;
        if (completionError.context instanceof Response) {
          const responseBody = await completionError.context.clone().json().catch(() => null) as { error?: unknown } | null;
          if (typeof responseBody?.error === "string") message = responseBody.error;
        }
        throw new Error(message);
      }
      const { error: refreshError } = await supabase.auth.refreshSession();
      if (refreshError) throw refreshError;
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
            <h1>Your account is ready.</h1>
            <p>Your new password is saved. Continue to your school workspace.</p>
            <button className="button button-primary" onClick={() => navigate("/", { replace: true })}>
              Continue
              <ArrowRight size={17} />
            </button>
          </>
        ) : (
          <>
            <span className="eyebrow">SECURE YOUR ACCOUNT</span>
            <h1>Choose a new password</h1>
            <p>Your administrator created a temporary sign-in password. Choose a new password to continue{profile?.email ? `, ${profile.email}` : ""}.</p>
            <form className="auth-form" onSubmit={(event) => void handleSubmit(event)}>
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
              <button className="button button-primary auth-submit" type="submit" disabled={busy}>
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
