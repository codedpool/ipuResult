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
  const [csvFile, setCsvFile] = useState(null);
  const [roster, setRoster] = useState([]);
  const [rosterLoading, setRosterLoading] = useState(false);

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

  useEffect(() => {
    if (!sectionId) { setRoster([]); return; }
    let active = true;
    setRosterLoading(true);
    fetch(`/api/admin/sections/${sectionId}/students`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || "Could not load students");
        if (active) setRoster(data.students || []);
      })
      .catch((e) => { if (active) setError(e.message); })
      .finally(() => { if (active) setRosterLoading(false); });
    return () => { active = false; };
  }, [sectionId, options.sections]);

  async function handleCsvImport(e) {
    e.preventDefault();
    if (!csvFile) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    setAssignmentErrors([]);
    try {
      const body = new FormData();
      body.append("file", csvFile);
      const res = await fetch("/api/admin/sections/import-csv", { method: "POST", body });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || data.detail || "Could not import CSV");
      setNotice(`Mapped ${data.assigned} student(s); created ${data.sections_created} section(s).`);
      setAssignmentErrors(data.errors || []);
      setCsvFile(null);
      e.target.reset();
      await refreshOptions();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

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
            Upload a roster CSV to create or reuse sections and map students. You can also assign enrollment numbers manually.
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
          <Eyebrow>Import roster from CSV</Eyebrow>
          <p className="mt-2 font-sans text-sm text-ink-2">
            Include columns named <span className="font-mono text-[12px]">name, enrollment_number, branch, section</span>. Students must already exist; college and batch come from their records, and the CSV branch must match.
          </p>
          <form onSubmit={handleCsvImport} className="mt-3 flex flex-wrap items-end gap-3">
            <label className="block min-w-0 flex-1 font-sans text-sm">
              <span className="sr-only">Roster CSV file</span>
              <input type="file" accept=".csv,text/csv" required onChange={(e) => setCsvFile(e.target.files?.[0] || null)} className="block w-full text-sm file:mr-3 file:border-0 file:bg-accent file:px-3 file:py-2 file:font-sans file:text-[10px] file:font-medium file:uppercase file:tracking-[0.12em] file:text-paper focus-visible:outline-2 focus-visible:outline-accent" />
            </label>
            <button type="submit" disabled={saving || loading || !csvFile} className="rounded-[2px] bg-accent px-4 py-2.5 font-sans text-[10px] font-medium uppercase tracking-[0.16em] text-paper disabled:opacity-50">
              {saving ? "Importing" : "Import roster"}
            </button>
          </form>
          <pre className="mt-2 overflow-x-auto rounded-[2px] border border-rule bg-surface p-2 font-mono text-[11px] text-ink-3">name,enrollment_number,branch,section{"\n"}Aditi Sharma,012345,INFORMATION TECHNOLOGY,A</pre>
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

        <section className="mt-8 max-w-4xl border-t border-rule-2 pt-4">
          <Eyebrow>Students in a section</Eyebrow>
          <label className="mt-3 block max-w-xl">
            <span className="sr-only">Choose section to view students</span>
            <select value={sectionId} onChange={(e) => setSectionId(e.target.value)} disabled={loading || options.sections.length === 0} className="w-full border-0 border-b border-rule-2 bg-paper py-2 font-sans text-sm outline-none focus:border-accent">
              <option value="">Select section</option>
              {options.sections.map((s) => <option key={s.id} value={s.id}>{s.name} / {options.colleges.find((c) => c.id === s.college_id)?.code} / {options.branches.find((b) => b.id === s.branch_id)?.name} / {options.batches.find((b) => b.id === s.batch_id)?.year}</option>)}
            </select>
          </label>
          {sectionId && <div className="mt-3 overflow-x-auto">
            {rosterLoading ? <p className="py-3 font-sans text-sm text-ink-3">Loading students…</p> : roster.length ? (
              <table className="w-full border-y border-rule text-left font-sans text-sm">
                <thead><tr className="text-[10px] uppercase tracking-[0.12em] text-ink-3"><th className="py-2 pr-4 font-medium">Name</th><th className="py-2 pr-4 font-medium">Enrollment number</th><th className="py-2 pr-4 font-medium">Branch</th><th className="py-2 font-medium">Batch</th></tr></thead>
                <tbody className="divide-y divide-rule">{roster.map((student) => <tr key={student.enrollment_number}><td className="py-2 pr-4">{student.name}</td><td className="py-2 pr-4 font-mono text-[12px]">{student.enrollment_number}</td><td className="py-2 pr-4">{student.branch || "—"}</td><td className="py-2">{student.batch || "—"}</td></tr>)}</tbody>
              </table>
            ) : <p className="py-3 font-sans text-sm text-ink-3">No students are assigned to this section yet.</p>}
          </div>}
        </section>

        {error && <p className="mt-3 font-sans text-[12px] text-fail">{error}</p>}
        {notice && <p className="mt-3 font-sans text-[12px] text-accent">{notice}</p>}
        {assignmentErrors.length > 0 && (
          <ul className="mt-2 space-y-1 font-sans text-[12px] text-fail">
            {assignmentErrors.map((item, index) => <li key={`${item.row || item.roll_number}-${index}`}>{item.row ? `Row ${item.row}` : item.roll_number}: {item.error}</li>)}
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
