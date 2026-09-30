'use client';
import React, { useEffect, useState } from "react";
import { Eyebrow, Masthead } from "./ResultViewer";

const EMPTY_OPTIONS = { colleges: [], branches: [], batches: [], sections: [] };

export default function AdminSections({ onBack }) {
  const [options, setOptions] = useState(EMPTY_OPTIONS);
  const [sectionName, setSectionName] = useState("");
  const [collegeId, setCollegeId] = useState("");
  const [branchId, setBranchId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [rolls, setRolls] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [assignmentErrors, setAssignmentErrors] = useState([]);

  async function refreshOptions() {
    const res = await fetch("/api/admin/section-options");
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || data.error || "Could not load section data");
    setOptions({ ...EMPTY_OPTIONS, ...data });
  }

  useEffect(() => {
    refreshOptions()
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  async function handleCreate(e) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/sections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: sectionName,
          college_id: Number(collegeId),
          branch_id: Number(branchId),
          batch_id: Number(batchId),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || data.detail || "Could not create section");
      setNotice(`Created section ${data.section.name}.`);
      setSectionName("");
      await refreshOptions();
      setSectionId(String(data.section.id));
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleAssign(e) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    setAssignmentErrors([]);
    try {
      const roll_numbers = rolls.split(/[\n,;]+/).map((r) => r.trim()).filter(Boolean);
      const res = await fetch("/api/admin/sections/assign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ section_id: Number(sectionId), roll_numbers }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || data.detail || "Could not assign students");
      setNotice(`Assigned ${data.assigned} student(s) to the section.`);
      setAssignmentErrors(data.errors || []);
      setRolls("");
      await refreshOptions();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  const visibleBranches = options.branches;
  const visibleBatches = options.batches;

  return (
    <main className="min-h-dvh bg-paper text-ink">
      <div className="mx-auto w-full max-w-[72rem] px-6 py-6 sm:px-10">
        <button
          type="button"
          onClick={onBack}
          className="mb-4 font-sans text-[11px] font-medium uppercase tracking-[0.16em] text-ink-3 underline-offset-4 hover:text-ink hover:underline"
        >
          ← Console
        </button>
        <Masthead />
        <div className="mt-7">
          <Eyebrow>Administration</Eyebrow>
          <h2 className="mt-1 font-display text-2xl text-ink">Sections and assignments</h2>
          <p className="mt-1 max-w-2xl font-sans text-sm text-ink-2">
            Create a section for a college, branch and batch, then paste enrollment numbers to assign students.
          </p>
        </div>

        <section className="mt-7 max-w-4xl border-t border-rule-2 pt-4">
          <Eyebrow>Create section</Eyebrow>
          <form onSubmit={handleCreate} className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
            <label className="block">
              <Eyebrow>College</Eyebrow>
              <select required value={collegeId} onChange={(e) => setCollegeId(e.target.value)} disabled={loading} className="mt-1 w-full border-0 border-b border-rule-2 bg-paper py-2 font-sans text-sm outline-none focus:border-accent">
                <option value="">Select college</option>
                {options.colleges.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.code})</option>)}
              </select>
            </label>
            <label className="block">
              <Eyebrow>Branch</Eyebrow>
              <select required value={branchId} onChange={(e) => setBranchId(e.target.value)} disabled={loading} className="mt-1 w-full border-0 border-b border-rule-2 bg-paper py-2 font-sans text-sm outline-none focus:border-accent">
                <option value="">Select branch</option>
                {visibleBranches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </label>
            <label className="block">
              <Eyebrow>Batch</Eyebrow>
              <select required value={batchId} onChange={(e) => setBatchId(e.target.value)} disabled={loading} className="mt-1 w-full border-0 border-b border-rule-2 bg-paper py-2 font-sans text-sm outline-none focus:border-accent">
                <option value="">Select batch</option>
                {visibleBatches.map((b) => <option key={b.id} value={b.id}>{b.year}</option>)}
              </select>
            </label>
            <label className="block">
              <Eyebrow>Section name</Eyebrow>
              <input required value={sectionName} onChange={(e) => setSectionName(e.target.value)} autoComplete="off" className="mt-1 w-full border-0 border-b border-rule-2 bg-transparent py-2 font-sans text-sm outline-none focus:border-accent" />
            </label>
            <button type="submit" disabled={saving || loading} className="rounded-[2px] bg-accent px-4 py-2.5 font-sans text-[10px] font-medium uppercase tracking-[0.16em] text-paper disabled:opacity-50 sm:col-span-2 lg:col-span-1">
              {saving ? "Saving" : "Create section"}
            </button>
          </form>
        </section>

        <section className="mt-8 max-w-4xl border-t border-rule-2 pt-4">
          <Eyebrow>Assign students</Eyebrow>
          <form onSubmit={handleAssign} className="mt-3 grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] sm:items-end">
            <label className="block">
              <Eyebrow>Section</Eyebrow>
              <select required value={sectionId} onChange={(e) => setSectionId(e.target.value)} disabled={loading || options.sections.length === 0} className="mt-1 w-full border-0 border-b border-rule-2 bg-paper py-2 font-sans text-sm outline-none focus:border-accent">
                <option value="">Select section</option>
                {options.sections.map((s) => <option key={s.id} value={s.id}>{s.name} · {options.colleges.find((c) => c.id === s.college_id)?.code} · {options.batches.find((b) => b.id === s.batch_id)?.year}</option>)}
              </select>
            </label>
            <label className="block">
              <Eyebrow>Enrollment numbers (one per line, comma or semicolon separated)</Eyebrow>
              <textarea required rows={3} value={rolls} onChange={(e) => setRolls(e.target.value)} className="mt-1 w-full rounded-[2px] border border-rule-2 bg-paper p-2 font-mono text-[12px] text-ink outline-none focus:border-accent" />
            </label>
            <button type="submit" disabled={saving || loading || !sectionId} className="rounded-[2px] bg-accent px-4 py-2.5 font-sans text-[10px] font-medium uppercase tracking-[0.16em] text-paper disabled:opacity-50">
              {saving ? "Saving" : "Assign"}
            </button>
          </form>
        </section>

        {error && <p className="mt-3 font-sans text-[12px] text-fail">{error}</p>}
        {notice && <p className="mt-3 font-sans text-[12px] text-accent">{notice}</p>}
        {assignmentErrors.length > 0 && (
          <ul className="mt-2 space-y-1 font-sans text-[12px] text-fail">
            {assignmentErrors.map((item) => <li key={item.roll_number}>{item.roll_number}: {item.error}</li>)}
          </ul>
        )}

        <section className="mt-8 max-w-4xl">
          <Eyebrow>Sections</Eyebrow>
          <div className="mt-2 divide-y divide-rule border-y border-rule">
            {options.sections.map((s) => (
              <div key={s.id} className="flex flex-wrap justify-between gap-2 py-2.5">
                <span className="font-sans text-sm text-ink">{s.name}</span>
                <span className="font-sans text-[12px] text-ink-3">
                  {options.colleges.find((c) => c.id === s.college_id)?.name} · {options.branches.find((b) => b.id === s.branch_id)?.name} · {options.batches.find((b) => b.id === s.batch_id)?.year} · {s.students} students
                </span>
              </div>
            ))}
            {!loading && options.sections.length === 0 && <p className="py-3 font-sans text-sm text-ink-3">No sections have been created yet.</p>}
          </div>
        </section>
      </div>
    </main>
  );
}
