import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  CalendarDays,
  Check,
  CircleCheck,
  Clock3,
  Plus,
  ShieldCheck,
  X,
} from "lucide-react";
import { useAuth } from "../auth/AuthProvider";
import { supabase } from "../lib/supabase";
import { useSessionDraft } from "../lib/useSessionDraft";

type AcademicYear = {
  id: string;
  name: string;
  starts_on: string | null;
  ends_on: string | null;
  is_active: boolean;
};
type SchoolTerm = {
  id: string;
  academic_year_id: string;
  number: "first" | "second" | "third";
  starts_on: string | null;
  ends_on: string | null;
  is_open: boolean;
};
type AcademicYearDraft = { open: boolean; name: string; startsOn: string; endsOn: string; setActive: boolean };
const emptyYearDraft: AcademicYearDraft = { open: false, name: "", startsOn: "", endsOn: "", setActive: false };

function termTitle(number: SchoolTerm["number"]) {
  return `${number.charAt(0).toUpperCase()}${number.slice(1)} Term`;
}

function displayDate(value: string | null) {
  if (!value) return "Not set";
  return new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" }).format(new Date(`${value}T00:00:00`));
}

export function AcademicYearsPage() {
  const { profile } = useAuth();
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [terms, setTerms] = useState<SchoolTerm[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [createDraft, setCreateDraft, clearCreateDraft] = useSessionDraft("academic-years:create", emptyYearDraft);
  const { open: showCreate, name: yearName, startsOn, endsOn, setActive } = createDraft;
  const updateCreateDraft = (patch: Partial<AcademicYearDraft>) => setCreateDraft((current) => ({ ...current, ...patch }));
  const isAdmin = profile?.role === "admin";

  const loadYears = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const yearResult = await supabase
        .from("academic_years")
        .select("id, name, starts_on, ends_on, is_active")
        .order("starts_on", { ascending: false, nullsFirst: false })
        .order("name", { ascending: false });
      if (yearResult.error) throw new Error(yearResult.error.message);
      const yearRows = (yearResult.data ?? []) as AcademicYear[];
      setYears(yearRows);
      if (yearRows.length === 0) {
        setTerms([]);
        return;
      }

      const termResult = await supabase
        .from("terms")
        .select("id, academic_year_id, number, starts_on, ends_on, is_open")
        .in("academic_year_id", yearRows.map((year) => year.id))
        .order("number");
      if (termResult.error) throw new Error(termResult.error.message);
      setTerms((termResult.data ?? []) as SchoolTerm[]);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load academic years.");
      setYears([]);
      setTerms([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadYears();
  }, [loadYears]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const activeYear = years.find((year) => year.is_active) ?? null;
  const openTerm = activeYear
    ? terms.find((term) => term.academic_year_id === activeYear.id && term.is_open) ?? null
    : null;

  function startCreate() {
    setError(null);
    setCreateDraft({ ...emptyYearDraft, open: true, setActive: years.length === 0 });
  }

  function closeCreate() {
    clearCreateDraft();
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isAdmin) return;
    setError(null);
    setBusyId("create");

    try {
      const { error: requestError } = await supabase.rpc("create_academic_year", {
        p_name: yearName.trim(),
        p_starts_on: startsOn || null,
        p_ends_on: endsOn || null,
        p_set_active: setActive,
      });
      if (requestError) {
        setError(requestError.code === "23505"
          ? "An academic year with that name already exists."
          : requestError.message);
        return;
      }
      clearCreateDraft();
      setToast(`Academic year ${yearName.trim()} created with all three terms.`);
      await loadYears();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not create the academic year.");
    } finally {
      setBusyId(null);
    }
  }

  async function activateYear(year: AcademicYear) {
    if (!isAdmin || year.is_active) return;
    if (!window.confirm(`Set ${year.name} as the active academic year? Historical results will remain unchanged.`)) return;
    setError(null);
    setBusyId(year.id);
    try {
      const { error: requestError } = await supabase.rpc("set_active_academic_year", { p_year_id: year.id });
      if (requestError) throw new Error(requestError.message);
      setToast(`${year.name} is now the active academic year.`);
      await loadYears();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not activate this academic year.");
    } finally {
      setBusyId(null);
    }
  }

  async function toggleTerm(term: SchoolTerm, year: AcademicYear) {
    if (!isAdmin) return;
    if (term.is_open && !window.confirm(`Close ${termTitle(term.number)}? Teachers will no longer be able to enter marks.`)) return;
    setError(null);
    setBusyId(term.id);
    try {
      const { error: requestError } = await supabase.rpc("set_term_open", {
        p_term_id: term.id,
        p_is_open: !term.is_open,
      });
      if (requestError) throw new Error(requestError.message);
      setToast(`${termTitle(term.number)} ${term.is_open ? "closed" : "opened"} for ${year.name}.`);
      await loadYears();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not update this term.");
    } finally {
      setBusyId(null);
    }
  }

  if (!profile) return null;

  return (
    <section className="academic-page">
      <div className="page-heading-row catalog-heading">
        <div>
          <p className="eyebrow">{isAdmin ? "SCHOOL SETUP" : "ACADEMIC RECORDS"}</p>
          <h1>Academic years</h1>
          <p className="page-date">Set the active school year and manage its three terms.</p>
        </div>
        {isAdmin && <button className="button button-primary" onClick={startCreate}><Plus size={16} /> Create academic year</button>}
      </div>

      {toast && <div className="student-toast" role="status"><Check size={16} />{toast}</div>}
      {error && (
        <div className="students-error catalog-error" role="alert">
          <div><strong>{showCreate ? "Could not save this academic year" : "Could not load or update academic records"}</strong><p>{error}</p></div>
          {!showCreate && <button className="button button-outline" onClick={() => void loadYears()}>Retry</button>}
        </div>
      )}

      <div className="academic-overview">
        <article className="academic-active-card">
          <span className="academic-card-icon"><CalendarDays size={20} /></span>
          <div>
            <span>Active academic year</span>
            <strong>{loading ? "Loading…" : activeYear?.name ?? "Not set"}</strong>
            <small>{activeYear ? "Current year for school operations" : "Create and activate a year to begin"}</small>
          </div>
          <span className={`academic-state ${activeYear ? "academic-state-active" : ""}`}>
            <i /> {activeYear ? "Active" : "Needs setup"}
          </span>
        </article>
        <article className="academic-term-card">
          <span className="academic-card-icon academic-card-icon-gold"><Clock3 size={20} /></span>
          <div>
            <span>Current term</span>
            <strong>{loading ? "Loading…" : openTerm ? termTitle(openTerm.number) : "No term open"}</strong>
            <small>{openTerm ? `Open in ${activeYear?.name}` : "Open one term in the active year"}</small>
          </div>
        </article>
      </div>

      <div className="panel academic-list-panel">
        <div className="academic-list-heading">
          <div>
            <p className="eyebrow">YEAR &amp; TERM HISTORY</p>
            <h2>School academic calendar</h2>
          </div>
          <span className="record-count">{years.length} {years.length === 1 ? "year" : "years"}</span>
        </div>

        {loading ? (
          <div className="academic-loading"><span className="student-row-skeleton" /><span className="student-row-skeleton" /><span className="student-row-skeleton" /></div>
        ) : years.length ? (
          <div className="academic-year-list">
            {years.map((year) => {
              const yearTerms = terms
                .filter((term) => term.academic_year_id === year.id)
                .sort((left, right) => ["first", "second", "third"].indexOf(left.number) - ["first", "second", "third"].indexOf(right.number));
              return (
                <article className={`academic-year-card ${year.is_active ? "academic-year-card-active" : ""}`} key={year.id}>
                  <div className="academic-year-heading">
                    <span className={`academic-year-icon ${year.is_active ? "academic-year-icon-active" : ""}`}><CalendarDays size={18} /></span>
                    <div className="academic-year-title">
                      <div><h3>{year.name}</h3>{year.is_active && <span className="status-badge status-active">Active year</span>}</div>
                      <p>{displayDate(year.starts_on)} – {displayDate(year.ends_on)}</p>
                    </div>
                    {!year.is_active && isAdmin && (
                      <button className="button button-outline academic-activate" disabled={busyId === year.id} onClick={() => void activateYear(year)}>
                        <CircleCheck size={15} /> {busyId === year.id ? "Updating…" : "Set active"}
                      </button>
                    )}
                  </div>

                  <div className="term-list">
                    {yearTerms.map((term) => (
                      <div className="term-row" key={term.id}>
                        <span className={`term-status-dot ${term.is_open ? "term-status-dot-open" : ""}`} />
                        <div className="term-row-title">
                          <strong>{termTitle(term.number)}</strong>
                          <span>{displayDate(term.starts_on)} – {displayDate(term.ends_on)}</span>
                        </div>
                        <span className={`term-status-label ${term.is_open ? "term-status-label-open" : ""}`}>
                          {term.is_open ? "Open" : "Closed"}
                        </span>
                        {isAdmin && (
                          <button
                            className={`term-action ${term.is_open ? "term-action-close" : ""}`}
                            disabled={busyId === term.id || (!year.is_active && !term.is_open)}
                            onClick={() => void toggleTerm(term, year)}
                          >
                            {busyId === term.id ? "Saving…" : term.is_open ? "Close term" : "Open term"}
                          </button>
                        )}
                      </div>
                    ))}
                    {yearTerms.length === 0 && <p className="muted-copy">No terms have been set up for this year.</p>}
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="academic-empty">
            <span className="empty-icon"><CalendarDays size={21} /></span>
            <strong>No academic years yet</strong>
            <p>Create a year to automatically add First, Second, and Third Term.</p>
            {isAdmin && <button className="button button-primary" onClick={startCreate}><Plus size={15} /> Create first year</button>}
          </div>
        )}
      </div>

      <div className="academic-note">
        <ShieldCheck size={16} />
        <span>Previous years and assessment records are retained for school history.</span>
      </div>

      {showCreate && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && busyId !== "create") closeCreate(); }}>
          <section className="student-modal academic-modal" role="dialog" aria-modal="true" aria-labelledby="create-year-title">
            <header className="modal-header">
              <div>
                <p className="eyebrow">SCHOOL SETUP</p>
                <h2 id="create-year-title">Create academic year</h2>
                <p>Three terms are created automatically. You can set their dates later.</p>
              </div>
              <button className="modal-close" aria-label="Close dialog" disabled={busyId === "create"} onClick={closeCreate}><X size={19} /></button>
            </header>
            <form className="student-form" onSubmit={(event) => void handleCreate(event)}>
              <label className="form-field">
                <span>Academic year name <b>*</b></span>
                <input autoFocus required maxLength={20} placeholder="e.g. 2026/2027" value={yearName} onChange={(event) => updateCreateDraft({ name: event.target.value })} />
              </label>
              <div className="form-grid">
                <label className="form-field"><span>Start date</span><input type="date" value={startsOn} onChange={(event) => updateCreateDraft({ startsOn: event.target.value })} /></label>
                <label className="form-field"><span>End date</span><input type="date" min={startsOn || undefined} value={endsOn} onChange={(event) => updateCreateDraft({ endsOn: event.target.value })} /></label>
              </div>
              <label className="active-year-checkbox">
                <input type="checkbox" checked={setActive} onChange={(event) => updateCreateDraft({ setActive: event.target.checked })} />
                <span><strong>Set as active academic year</strong><small>Only one academic year can be active at a time.</small></span>
              </label>
              <div className="academic-created-terms">
                <span><Check size={14} /> First Term</span>
                <span><Check size={14} /> Second Term</span>
                <span><Check size={14} /> Third Term</span>
              </div>
              {error && <div className="form-alert form-alert-error" role="alert">{error}</div>}
              <footer className="modal-actions">
                <button className="button button-outline" type="button" disabled={busyId === "create"} onClick={closeCreate}>Cancel</button>
                <button className="button button-primary" type="submit" disabled={busyId === "create"}>{busyId === "create" ? "Creating…" : <><Plus size={15} /> Create year</>}</button>
              </footer>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
