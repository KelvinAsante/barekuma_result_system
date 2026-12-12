import { useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "./AuthProvider";
import { supabase } from "../lib/supabase";

export function LoadingScreen() {
  return (
    <main className="loading-screen" aria-live="polite">
      <span className="loading-mark">B</span>
      <span className="spinner" />
      <p>Loading your school workspace…</p>
    </main>
  );
}

export function RequireAuth() {
  const { session, profile, loading, profileLoading, error } = useAuth();
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const location = useLocation();

  if (loading || (session && profileLoading)) {
    return <LoadingScreen />;
  }

  if (!session) {
    return <Navigate to="/login" replace />;
  }

  if (error || !profile) {
    async function handleSignOut() {
      try {
        const { error: requestError } = await supabase.auth.signOut();
        if (requestError) setSignOutError(requestError.message);
      } catch (requestError) {
        setSignOutError(requestError instanceof Error ? requestError.message : "Could not sign out.");
      }
    }

    return (
      <main className="access-screen">
        <section className="access-card">
          <span className="brand-mark">B</span>
          <p className="eyebrow">BAREKUMA D/A J.H.S</p>
          <h1>We couldn’t load your school profile</h1>
          <p>{error ?? "Ask a school administrator to check your account."}</p>
          {signOutError && <p className="form-alert form-alert-error" role="alert">{signOutError}</p>}
          <button className="button button-primary" onClick={() => void handleSignOut()}>Sign out</button>
        </section>
      </main>
    );
  }

  if (!profile.is_active) {
    async function handleSignOut() {
      try {
        const { error: requestError } = await supabase.auth.signOut();
        if (requestError) setSignOutError(requestError.message);
      } catch (requestError) {
        setSignOutError(requestError instanceof Error ? requestError.message : "Could not sign out.");
      }
    }

    return (
      <main className="access-screen">
        <section className="access-card">
          <span className="brand-mark">B</span>
          <p className="eyebrow">BAREKUMA D/A J.H.S</p>
          <h1>Your account is inactive</h1>
          <p>Please contact the school administrator for help accessing the portal.</p>
          {signOutError && <p className="form-alert form-alert-error" role="alert">{signOutError}</p>}
          <button className="button button-primary" onClick={() => void handleSignOut()}>Sign out</button>
        </section>
      </main>
    );
  }

  const mustChangePassword = session.user.app_metadata.must_change_password === true;
  if (mustChangePassword && location.pathname !== "/change-password") {
    return <Navigate to="/change-password" replace />;
  }
  if (!mustChangePassword && location.pathname === "/change-password") {
    return <Navigate to="/" replace />;
  }

  return <Outlet />;
}
