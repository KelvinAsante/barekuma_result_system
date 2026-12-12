import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";

export type UserRole = "admin" | "teacher" | "headteacher";

export type Profile = {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
};

type AuthContextValue = {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  profileLoading: boolean;
  error: string | null;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setLoading(false);
      setError(null);
    });

    void supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return;
      setSession(data.session);
      setError(sessionError?.message ?? null);
      setLoading(false);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    let active = true;

    if (loading) return;
    if (!session) {
      setProfile(null);
      setProfileLoading(false);
      setError(null);
      return;
    }

    setProfileLoading(true);
    void (async () => {
      try {
        const { data, error: profileError } = await supabase
          .from("profiles")
          .select("id, email, full_name, role, is_active")
          .eq("id", session.user.id)
          .maybeSingle();
        if (!active) return;
        if (profileError) {
          setProfile(null);
          setError(profileError.message);
        } else if (!data) {
          setProfile(null);
          setError("Your school profile is missing. Ask an administrator to check your account.");
        } else {
          setProfile(data as Profile);
          setError(null);
        }
        setProfileLoading(false);
      } catch (profileError) {
        if (!active) return;
        setProfile(null);
        setError(profileError instanceof Error ? profileError.message : "Could not load your profile.");
        setProfileLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [loading, session]);

  const value = useMemo(
    () => ({ session, profile, loading, profileLoading, error }),
    [session, profile, loading, profileLoading, error],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return context;
}
