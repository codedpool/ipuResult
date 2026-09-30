'use client';
import React, { useEffect, useState } from "react";
import { Eyebrow, Masthead } from "./ResultViewer";

export default function AdminUsers({ onBack }) {
  const [colleges, setColleges] = useState([]);
  const [admins, setAdmins] = useState([]);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [collegeId, setCollegeId] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    fetch("/api/auth/admin-management-options")
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || "Super admin access is required");
        setColleges(data.colleges || []);
        setAdmins(data.admins || []);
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
      const res = await fetch("/api/auth/college-admins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password, college_id: Number(collegeId) }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.detail || "Could not create admin account");
      setAdmins((current) => [...current, data.admin].sort((a, b) => a.username.localeCompare(b.username)));
      setUsername("");
      setPassword("");
      setNotice(`Created a college admin for ${data.admin.college_name}.`);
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
          <Eyebrow>Super admin</Eyebrow>
          <h2 className="mt-1 font-display text-2xl text-ink">College administrators</h2>
          <p className="mt-1 max-w-xl font-sans text-sm text-ink-2">
            Create an account linked to one college. Passwords must be at least 12 characters.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 grid max-w-4xl gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
          <label className="block">
            <Eyebrow>Username</Eyebrow>
            <input
              required
              minLength={3}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="off"
              className="mt-1 w-full border-0 border-b border-rule-2 bg-transparent py-2 font-sans text-sm text-ink outline-none focus:border-accent"
            />
          </label>
          <label className="block">
            <Eyebrow>Password</Eyebrow>
            <input
              required
              minLength={12}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              className="mt-1 w-full border-0 border-b border-rule-2 bg-transparent py-2 font-sans text-sm text-ink outline-none focus:border-accent"
            />
          </label>
          <label className="block">
            <Eyebrow>College</Eyebrow>
            <select
              required
              value={collegeId}
              onChange={(e) => setCollegeId(e.target.value)}
              disabled={loading || colleges.length === 0}
              className="mt-1 w-full border-0 border-b border-rule-2 bg-paper py-2 font-sans text-sm text-ink outline-none focus:border-accent"
            >
              <option value="">Select college</option>
              {colleges.map((college) => (
                <option key={college.id} value={college.id}>{college.name} ({college.code})</option>
              ))}
            </select>
          </label>
          <button
            type="submit"
            disabled={saving || loading || !collegeId}
            className="rounded-[2px] bg-accent px-4 py-2.5 font-sans text-[10px] font-medium uppercase tracking-[0.16em] text-paper disabled:opacity-50"
          >
            {saving ? "Saving" : "Create admin"}
          </button>
        </form>
        {error && <p className="mt-3 font-sans text-[12px] text-fail">{error}</p>}
        {notice && <p className="mt-3 font-sans text-[12px] text-accent">{notice}</p>}
        {!loading && colleges.length === 0 && !error && (
          <p className="mt-3 font-sans text-sm text-ink-3">No colleges are available.</p>
        )}

        <section className="mt-8 max-w-3xl">
          <Eyebrow>Accounts</Eyebrow>
          <div className="mt-2 divide-y divide-rule border-y border-rule">
            {admins.map((admin) => (
              <div key={admin.username} className="flex flex-wrap justify-between gap-2 py-2.5">
                <span className="font-mono text-sm text-ink">{admin.username}</span>
                <span className="font-sans text-[12px] text-ink-3">
                  {admin.role.replaceAll("_", " ")} · {admin.college_name || "No college"}
                </span>
              </div>
            ))}
            {!loading && admins.length === 0 && (
              <p className="py-3 font-sans text-sm text-ink-3">No college admins have been created yet.</p>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
