import { useState } from "react";
import { LogOut, UserRound } from "lucide-react";
import { useAuth, type UserRole } from "../auth/AuthProvider";
import { supabase } from "../lib/supabase";

function roleTitle(role: UserRole) {
  return role === "admin" ? "Administrator" : role === "headteacher" ? "Headteacher" : "Teacher";
}

export function ProfilePage() {
  const { profile } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!profile) return null;
  const name = profile.full_name || profile.email;
  const initials = name.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("");

  async function signOut() {
    setSigningOut(true);
    setError(null);
    try {
      const { error: signOutError } = await supabase.auth.signOut();
      if (signOutError) throw signOutError;
    } catch (signOutError) {
      setError(signOutError instanceof Error ? signOutError.message : "Could not sign out.");
      setSigningOut(false);
    }
  }

  return (
    <section className="profile-page">
      <div className="page-heading-row">
        <div>
          <p className="eyebrow">ACCOUNT</p>
          <h1>My profile</h1>
          <p className="page-date">Your sign-in and school account details.</p>
        </div>
      </div>

      <div className="panel profile-card">
        <div className="profile-identity">
          <span className="profile-large-avatar">{initials || <UserRound size={23} />}</span>
          <div>
            <p className="eyebrow">SCHOOL ACCOUNT</p>
            <h2>{name}</h2>
            <p>{profile.email}</p>
          </div>
        </div>
        <div className="profile-details">
          <div><span>Account role</span><strong>{roleTitle(profile.role)}</strong></div>
          <div><span>Account status</span><strong>{profile.is_active ? "Active" : "Inactive"}</strong></div>
        </div>
        {error && <div className="form-alert form-alert-error" role="alert">{error}</div>}
        <div className="profile-actions">
          <button className="button button-outline profile-signout" type="button" onClick={() => void signOut()} disabled={signingOut}>
            <LogOut size={15} /> {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </div>
      </div>
    </section>
  );
}
