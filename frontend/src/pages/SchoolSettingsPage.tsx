import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Check, Plus, RefreshCw, SlidersHorizontal, ToggleLeft, ToggleRight } from "lucide-react";
import { useAuth } from "../auth/AuthProvider";
import { supabase } from "../lib/supabase";
import { useSessionDraft } from "../lib/useSessionDraft";

type GradeScale = {
  id: string;
  grade: string;
  min_mark: number;
  max_mark: number;
  remark: string;
  is_active: boolean;
};

type GradeForm = { grade: string; minMark: string; maxMark: string; remark: string };
type GradeDraft = { form: GradeForm; editingId: string | null };
const emptyForm: GradeForm = { grade: "", minMark: "", maxMark: "", remark: "" };
const emptyGradeDraft: GradeDraft = { form: emptyForm, editingId: null };

export function SchoolSettingsPage() {
  const { profile } = useAuth();
  const [scales, setScales] = useState<GradeScale[]>([]);
  const [gradeDraft, setGradeDraft, clearGradeDraft] = useSessionDraft("settings:grade-form", emptyGradeDraft);
  const { form, editingId } = gradeDraft;
  const updateGradeDraft = (patch: Partial<GradeDraft>) => setGradeDraft((current) => ({ ...current, ...patch }));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const isAdmin = profile?.role === "admin";

  const loadScales = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: loadError } = await supabase.from("grading_scales")
      .select("id, grade, min_mark, max_mark, remark, is_active")
      .order("min_mark");
    if (loadError) {
      setError(loadError.message);
      setScales([]);
    } else {
      setScales((data ?? []) as GradeScale[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => { void loadScales(); }, [loadScales]);

  function resetForm() {
    clearGradeDraft();
  }

  function editScale(scale: GradeScale) {
    setError(null);
    setNotice(null);
    setGradeDraft({
      editingId: scale.id,
      form: {
        grade: scale.grade,
        minMark: String(scale.min_mark),
        maxMark: String(scale.max_mark),
        remark: scale.remark,
      },
    });
  }

  async function saveScale(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isAdmin) return;
    const grade = form.grade.trim();
    const minMark = Number(form.minMark);
    const maxMark = Number(form.maxMark);
    if (!grade || !Number.isFinite(minMark) || !Number.isFinite(maxMark) || minMark < 0 || maxMark > 100 || minMark > maxMark) {
      setError("Enter a grade label and a valid range from 0 to 100.");
      return;
    }
    const overlaps = scales.some((scale) => scale.is_active && scale.id !== editingId
      && minMark <= Number(scale.max_mark) && Number(scale.min_mark) <= maxMark);
    const editingScale = editingId ? scales.find((scale) => scale.id === editingId) : undefined;
    if (overlaps && (editingScale?.is_active ?? true)) {
      setError("This range overlaps an active grade. Adjust the boundary or deactivate the other grade first.");
      return;
    }

    setSaving(true);
    setError(null);
    setNotice(null);
    const values = { grade, min_mark: minMark, max_mark: maxMark, remark: form.remark.trim(), is_active: editingScale?.is_active ?? true };
    const result = editingId
      ? await supabase.from("grading_scales").update(values).eq("id", editingId)
      : await supabase.from("grading_scales").insert(values);
    setSaving(false);
    if (result.error) {
      setError(result.error.code === "23505" ? "That grade label is already in use." : result.error.message);
      return;
    }
    setNotice(`Grade ${grade} ${editingId ? "updated" : "added"}.`);
    resetForm();
    await loadScales();
  }

  async function toggleScale(scale: GradeScale) {
    if (!isAdmin) return;
    setError(null);
    setNotice(null);
    const { error: updateError } = await supabase.from("grading_scales")
      .update({ is_active: !scale.is_active })
      .eq("id", scale.id);
    if (updateError) {
      setError(updateError.code === "23514" ? "That active grade range overlaps another active grade." : updateError.message);
      return;
    }
    setNotice(`Grade ${scale.grade} ${scale.is_active ? "deactivated" : "activated"}.`);
    await loadScales();
  }

  if (!profile) return null;

  return (
    <section className="settings-page">
      <div className="page-heading-row catalog-heading">
        <div><p className="eyebrow">{isAdmin ? "ADMINISTRATION" : "SCHOOL SETTINGS"}</p><h1>School settings</h1><p className="page-date">Configure the approved grade bands used by SBA results.</p></div>
      </div>
      {notice && <div className="student-toast" role="status"><Check size={16} />{notice}</div>}
      {error && <div className="students-error catalog-error" role="alert"><div><strong>Grade boundaries</strong><p>{error}</p></div>{!saving && <button className="button button-outline" onClick={() => setError(null)}>Dismiss</button>}</div>}

      <div className="panel settings-grade-panel">
        <div className="students-toolbar">
          <div className="students-toolbar-title"><span className="student-summary-icon student-summary-icon-lilac"><SlidersHorizontal size={17} /></span><div><p className="eyebrow">RESULT PROCESSING</p><h2>Grade boundaries</h2></div></div>
          <span className="record-count">{scales.filter((scale) => scale.is_active).length} active</span>
        </div>
        <p className="settings-grade-guidance">No grade boundaries are assumed. Add the ranges approved by the school; grades are then assigned automatically from each overall result. Active ranges cannot overlap.</p>
        {isAdmin && <form className="settings-grade-form" onSubmit={(event) => void saveScale(event)}>
          <label className="form-field"><span>Grade label <b>*</b></span><input required maxLength={20} placeholder="e.g. A1" value={form.grade} onChange={(event) => updateGradeDraft({ form: { ...form, grade: event.target.value } })} /></label>
          <label className="form-field"><span>Minimum mark <b>*</b></span><input required type="number" min="0" max="100" step="0.01" value={form.minMark} onChange={(event) => updateGradeDraft({ form: { ...form, minMark: event.target.value } })} /></label>
          <label className="form-field"><span>Maximum mark <b>*</b></span><input required type="number" min="0" max="100" step="0.01" value={form.maxMark} onChange={(event) => updateGradeDraft({ form: { ...form, maxMark: event.target.value } })} /></label>
          <label className="form-field"><span>Remark</span><input maxLength={100} placeholder="Optional description" value={form.remark} onChange={(event) => updateGradeDraft({ form: { ...form, remark: event.target.value } })} /></label>
          <div className="settings-grade-form-actions">
            {editingId && <button className="button button-outline" type="button" disabled={saving} onClick={resetForm}>Cancel</button>}
            <button className="button button-primary" type="submit" disabled={saving}>{saving ? "Saving…" : editingId ? "Update grade" : <><Plus size={15} /> Add grade</>}</button>
          </div>
        </form>}
        <div className="table-scroll">
          <table className="simple-table settings-grade-table">
            <thead><tr><th>Grade</th><th>Minimum</th><th>Maximum</th><th>Remark</th><th>Status</th>{isAdmin && <th>Action</th>}</tr></thead>
            <tbody>{loading ? <tr><td colSpan={isAdmin ? 6 : 5}><span className="student-row-skeleton" /></td></tr>
              : scales.length ? scales.map((scale) => <tr key={scale.id}>
                <td><strong>{scale.grade}</strong></td><td>{Number(scale.min_mark).toFixed(2)}</td><td>{Number(scale.max_mark).toFixed(2)}</td><td>{scale.remark || "—"}</td>
                <td><span className={`status-badge status-${scale.is_active ? "active" : "inactive"}`}>{scale.is_active ? "Active" : "Inactive"}</span></td>
                {isAdmin && <td><button className="catalog-toggle" onClick={() => editScale(scale)}>Edit</button><button className={`catalog-toggle ${scale.is_active ? "" : "catalog-toggle-active"}`} onClick={() => void toggleScale(scale)}>{scale.is_active ? <><ToggleLeft size={16} /> Deactivate</> : <><ToggleRight size={16} /> Activate</>}</button></td>}
              </tr>) : <tr><td colSpan={isAdmin ? 6 : 5}><div className="students-empty"><span className="empty-icon"><SlidersHorizontal size={20} /></span><strong>No grade boundaries configured</strong><p>An administrator must add the school's approved grading ranges before grades will appear in results.</p></div></td></tr>}
            </tbody>
          </table>
        </div>
        <div className="exam-table-footer"><span>Each active grade interval must be unique and fall within 0–100.</span><button className="pagination-button" onClick={() => void loadScales()} disabled={loading}><RefreshCw size={13} /> Refresh</button></div>
      </div>
    </section>
  );
}
