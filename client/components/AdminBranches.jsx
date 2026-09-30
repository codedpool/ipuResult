'use client';
import React, { useEffect, useState } from "react";
import { Eyebrow, Masthead } from "./ResultViewer";

export default function AdminBranches({ onBack }) {
  const [programmes, setProgrammes] = useState([]);
  const [branches, setBranches] = useState([]);
  const [programmeId, setProgrammeId] = useState("");
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    fetch("/api/admin/branch-options")
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || data.error || "Could not load programmes");
        setProgrammes(data.programmes || []);
        setBranches(data.branches || []);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/branches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ programme_id: Number(programmeId), name }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || data.detail || "Could not add branch");
      setBranches((current) => [...current, data.branch].sort((a, b) =>
        `${a.programme.name} ${a.name}`.localeCompare(`${b.programme.name} ${b.name}`)
      ));
      setName("");
      setNotice(`Added ${data.branch.name} to ${data.branch.programme.name}.`);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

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
          <h2 className="mt-1 font-display text-2xl text-ink">Add a branch</h2>
          <p className="mt-1 max-w-xl font-sans text-sm text-ink-2">
            Add a branch under a programme. New branches are available to future result uploads.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 grid max-w-2xl gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <label className="block">
            <Eyebrow>Programme</Eyebrow>
            <select
              required
              value={programmeId}
              onChange={(e) => setProgrammeId(e.target.value)}
              disabled={loading || programmes.length === 0}
              className="mt-1 w-full border-0 border-b border-rule-2 bg-paper py-2 font-sans text-sm text-ink outline-none focus:border-accent"
            >
              <option value="">Select programme</option>
              {programmes.map((programme) => (
                <option key={programme.id} value={programme.id}>
                  {programme.name} ({programme.code})
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <Eyebrow>Branch name</Eyebrow>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="off"
              className="mt-1 w-full border-0 border-b border-rule-2 bg-transparent py-2 font-sans text-sm text-ink outline-none focus:border-accent"
            />
          </label>
          <button
            type="submit"
            disabled={saving || loading || !programmeId}
            className="rounded-[2px] bg-accent px-4 py-2.5 font-sans text-[10px] font-medium uppercase tracking-[0.16em] text-paper disabled:opacity-50"
          >
            {saving ? "Saving" : "Add branch"}
          </button>
        </form>
        {error && <p className="mt-3 font-sans text-[12px] text-fail">{error}</p>}
        {notice && <p className="mt-3 font-sans text-[12px] text-accent">{notice}</p>}
        {!loading && programmes.length === 0 && !error && (
          <p className="mt-3 font-sans text-sm text-ink-3">No programmes are available yet.</p>
        )}

        <section className="mt-8 max-w-3xl">
          <Eyebrow>Branches</Eyebrow>
          <div className="mt-2 divide-y divide-rule border-y border-rule">
            {branches.map((branch) => (
              <div key={branch.id} className="flex flex-wrap justify-between gap-2 py-2.5">
                <span className="font-sans text-sm text-ink">{branch.name}</span>
                <span className="font-sans text-[12px] text-ink-3">
                  {branch.programme.name} · {branch.programme.code}
                </span>
              </div>
            ))}
            {!loading && branches.length === 0 && (
              <p className="py-3 font-sans text-sm text-ink-3">No branches have been added yet.</p>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
