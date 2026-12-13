import { useEffect, useMemo, useState, type FormEvent } from "react";
import { ArrowLeft, Check, GraduationCap, LockKeyhole, Mail, UserRound } from "lucide-react";
import { Link } from "react-router-dom";
import { BrandMark } from "../components/Brand";
import { supabase } from "../lib/supabase";
import { useSessionDraft } from "../lib/useSessionDraft";

type RegistrationOption = {
  academic_year_id: string;
  academic_year_name: string;
  class_id: string;
  class_name: string;
  subject_id: string;
  subject_name: string;
  subject_code: string;
};

type TeacherSignupResponse = { submitted: boolean; staff_id: string };
type TeacherSignupDraft = { name: string; email: string; staffId: string; phone: string; gender: string; selectedOptions: string[] };
const emptyTeacherSignupDraft: TeacherSignupDraft = { name: "", email: "", staffId: "", phone: "", gender: "", selectedOptions: [] };

function optionKey(option: Pick<RegistrationOption, "class_id" | "subject_id">) {
  return `${option.class_id}:${option.subject_id}`;
}

export function TeacherSignupPage() {
  const [options, setOptions] = useState<RegistrationOption[]>([]);
  const [loadingOptions, setLoadingOptions] = useState(true);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [signupDraft, setSignupDraft, clearSignupDraft] = useSessionDraft("teacher-signup:fields", emptyTeacherSignupDraft);
  const { name, email, staffId = "", phone, gender, selectedOptions } = signupDraft;
  const updateSignupDraft = (patch: Partial<TeacherSignupDraft>) => setSignupDraft((current) => ({ ...current, ...patch }));
  const [generatedStaffId, setGeneratedStaffId] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [submittedName, setSubmittedName] = useState("");

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const { data, error: optionsError } = await supabase.rpc("get_teacher_registration_options");
        if (optionsError) throw new Error(optionsError.message);
        if (active) setOptions((data ?? []) as RegistrationOption[]);
      } catch (loadError) {
        if (active) setOptionsError(loadError instanceof Error ? loadError.message : "Could not load available classes and subjects.");
      } finally {
        if (active) setLoadingOptions(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const classes = useMemo(() => {
    const grouped = new Map<string, { id: string; name: string; subjects: RegistrationOption[] }>();
    for (const option of options) {
      const current = grouped.get(option.class_id) ?? { id: option.class_id, name: option.class_name, subjects: [] };
      current.subjects.push(option);
      grouped.set(option.class_id, current);
    }
    return [...grouped.values()];
  }, [options]);
  const academicYearName = options[0]?.academic_year_name;

  function toggleOption(key: string) {
    updateSignupDraft({
      selectedOptions: selectedOptions.includes(key)
        ? selectedOptions.filter((item) => item !== key)
        : [...selectedOptions, key],
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (password !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }
    const assignments = options
      .filter((option) => selectedOptions.includes(optionKey(option)))
      .map((option) => ({ class_id: option.class_id, subject_id: option.subject_id }));
    if (assignments.length === 0) {
      setError("Select at least one class and subject combination.");
      return;
    }
    if (!options[0]?.academic_year_id) {
      setError("There is no active academic year. Contact the school administrator.");
      return;
    }

    setSaving(true);
    try {
      const { data, error: signupError } = await supabase.functions.invoke<TeacherSignupResponse>("teacher-signup", {
        body: {
          full_name: name.trim(),
          email: email.trim(),
          staff_id: staffId.trim(),
          phone: phone.trim() || null,
          gender,
          password,
          academic_year_id: options[0].academic_year_id,
          assignments,
        },
      });
      if (signupError) {
        let message = signupError.message;
        if (signupError.context instanceof Response) {
          const responseBody = await signupError.context.clone().json().catch(() => null) as { error?: unknown } | null;
          if (typeof responseBody?.error === "string") message = responseBody.error;
        } else if (signupError.message.includes("Failed to send a request")) {
          message = "Could not reach teacher registration. Confirm the teacher-signup Edge Function is deployed and check the network/CORS settings.";
        }
        throw new Error(message);
      }
      if (!data?.submitted) throw new Error("The registration could not be completed. Please try again.");
      setSubmittedName(name.trim().split(/\s+/)[0]);
      setGeneratedStaffId(data.staff_id);
      clearSignupDraft();
      setSubmitted(true);
    } catch (signupError) {
      setError(signupError instanceof Error ? signupError.message : "Could not submit your registration.");
    } finally {
      setSaving(false);
    }
  }

  if (submitted) {
    return (
      <main className="signup-page">
        <section className="signup-card signup-success-card">
          <BrandMark />
          <span className="signup-success-icon"><Check size={23} /></span>
          <p className="eyebrow">REGISTRATION SUBMITTED</p>
          <h1>Thank you, {submittedName}.</h1>
          <p>Your staff ID is <strong>{generatedStaffId}</strong>. Your teacher account and requested teaching assignments are waiting for administrator approval. You can sign in after the administrator activates your account.</p>
          <Link className="button button-primary" to="/login">Back to sign in</Link>
        </section>
      </main>
    );
  }

  return (
    <main className="signup-page">
      <section className="signup-card">
        <Link className="signup-back-link" to="/login"><ArrowLeft size={15} /> Back to sign in</Link>
        <div className="signup-heading">
          <BrandMark />
          <p className="eyebrow">BAREKUMA D/A J.H.S</p>
          <h1>Teacher sign up</h1>
          <p>Enter your details, choose the subjects and classes you teach, and create your password.</p>
        </div>

        <form className="signup-form" onSubmit={(event) => void handleSubmit(event)}>
          <div className="signup-fields">
            <label className="form-field">
              <span>Full name <b>*</b></span>
              <div className="signup-input-wrap"><UserRound size={15} /><input autoComplete="name" required maxLength={120} value={name} onChange={(event) => updateSignupDraft({ name: event.target.value })} /></div>
            </label>
            <label className="form-field">
              <span>Email address <b>*</b></span>
              <div className="signup-input-wrap"><Mail size={15} /><input type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => updateSignupDraft({ email: event.target.value })} /></div>
            </label>
            <label className="form-field">
              <span>Staff ID <b>*</b></span>
              <input autoComplete="off" required maxLength={40} value={staffId} onChange={(event) => updateSignupDraft({ staffId: event.target.value })} />
            </label>
            <label className="form-field"><span>Phone</span><input type="tel" maxLength={30} value={phone} onChange={(event) => updateSignupDraft({ phone: event.target.value })} /></label>
            <label className="form-field"><span>Gender <b>*</b></span><select required value={gender} onChange={(event) => updateSignupDraft({ gender: event.target.value })}><option value="">Choose gender</option><option value="female">Female</option><option value="male">Male</option></select></label>
          </div>

          <section className="signup-assignments" aria-labelledby="signup-assignments-title">
            <div className="signup-assignment-heading">
              <div><p className="eyebrow">TEACHING ASSIGNMENTS</p><h2 id="signup-assignments-title">Choose your classes and subjects</h2></div>
              <span>{academicYearName ?? "Active year"}</span>
            </div>
            <p className="signup-assignment-help">Select each class-subject combination you teach. Combinations already assigned to another teacher are not available.</p>
            {loadingOptions ? <p className="muted-copy">Loading available teaching combinations…</p>
              : optionsError ? <div className="form-alert form-alert-error" role="alert">{optionsError} Make sure the teacher signup migration has been applied.</div>
                : classes.length ? (
                  <div className="signup-class-groups">
                    {classes.map((schoolClass) => (
                      <fieldset className="signup-class-group" key={schoolClass.id}>
                        <legend>{schoolClass.name}</legend>
                        <div className="signup-subject-options">
                          {schoolClass.subjects.map((option) => {
                            const key = optionKey(option);
                            return (
                              <label className={`signup-subject-option${selectedOptions.includes(key) ? " signup-subject-option-selected" : ""}`} key={key}>
                                <input type="checkbox" checked={selectedOptions.includes(key)} onChange={() => toggleOption(key)} />
                                <span>{option.subject_name}</span>
                              </label>
                            );
                          })}
                        </div>
                      </fieldset>
                    ))}
                  </div>
                ) : <p className="signup-no-options">No combinations are currently available. Contact the administrator to activate an academic year or review teaching assignments.</p>}
            {selectedOptions.length > 0 && <p className="signup-selected-count">{selectedOptions.length} class-subject combination{selectedOptions.length === 1 ? "" : "s"} selected</p>}
          </section>

          <div className="signup-fields">
            <div className="form-grid">
              <label className="form-field"><span>Create password <b>*</b></span><div className="signup-input-wrap"><LockKeyhole size={15} /><input type="password" autoComplete="new-password" minLength={8} maxLength={72} required value={password} onChange={(event) => setPassword(event.target.value)} /></div></label>
              <label className="form-field"><span>Confirm password <b>*</b></span><div className="signup-input-wrap"><LockKeyhole size={15} /><input type="password" autoComplete="new-password" minLength={8} maxLength={72} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></div></label>
            </div>
          </div>

          {error && <div className="form-alert form-alert-error" role="alert">{error}</div>}
          <div className="signup-approval-note"><GraduationCap size={16} /><span>Your account will remain inactive until the administrator approves your registration and teaching assignments.</span></div>
          <button className="button button-primary signup-submit" type="submit" disabled={saving || loadingOptions || !!optionsError || options.length === 0}>
            {saving ? "Submitting registration…" : "Submit for approval"}
          </button>
        </form>
      </section>
    </main>
  );
}
