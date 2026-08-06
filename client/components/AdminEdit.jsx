'use client';
import React, { useState } from "react";
import { Masthead, ResultRecord, Eyebrow } from "./ResultViewer";

export default function AdminEdit({ onBack }) {
  const [rollno, setRollno] = useState("");
  const [student, setStudent] = useState(null);
  const [loading, setLoading] = useState(false);
  const [notfound, setNotfound] = useState(false);
  const [error, setError] = useState(false);
  const [flash, setFlash] = useState(null);

  async function handleSearch(e) {
    e.preventDefault();
    const roll = rollno.trim();
    if (!roll) return;
    setLoading(true);
    setNotfound(false);
    setError(false);
    setStudent(null);
    setFlash(null);
    try {
      const res = await fetch(`/api/result/${roll}`);
      if (res.status === 404) {
        setNotfound(true);
        return;
      }
      if (!res.ok) {
        setError(true);
        return;
      }
      const data = await res.json();
      setStudent(data.student);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }

  async function postEdit(payload, okMsg) {
    try {
      const res = await fetch("/api/admin/edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!data.ok) return { error: data.error || "Save failed" };
      setStudent(data.student);
      setFlash(okMsg);
      return {};
    } catch (e) {
      return { error: e.message };
    }
  }

  const edit = {
    onStudent: (field, value) =>
      postEdit(
        { op: "student", roll_number: student.roll_number, field, value },
        `Updated ${field.replace("_", " ")}.`
      ),
    onResult: (resultId, fields) =>
      postEdit(
        { op: "result", resultId, fields },
        "Marks updated · SGPA and CGPA recomputed."
      ),
  };

  return (
    <main className="bg-paper text-ink lg:h-dvh lg:overflow-hidden">
      <div className="mx-auto flex h-full w-full max-w-[96rem] flex-col px-6 py-6 sm:px-10 lg:py-6">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="mb-3 shrink-0 self-start font-sans text-[11px] font-medium uppercase tracking-[0.16em] text-ink-3 underline-offset-4 hover:text-ink hover:underline"
          >
            ← Console
          </button>
        )}

        <Masthead className="shrink-0" />

        <form onSubmit={handleSearch} className="mt-6 shrink-0">
          <label htmlFor="edit-roll" className="block">
            <Eyebrow>Enrollment number</Eyebrow>
          </label>
          <div className="mt-1.5 flex max-w-xl items-stretch gap-3">
            <input
              id="edit-roll"
              value={rollno}
              onChange={(e) => setRollno(e.target.value)}
              placeholder="e.g. 12120803123"
              inputMode="numeric"
              autoComplete="off"
              required
              className="w-full border-0 border-b border-rule-2 bg-transparent py-2 font-mono text-base tracking-wide text-ink outline-none transition-colors placeholder:text-ink-3/60 focus:border-accent"
            />
            <button
              type="submit"
              disabled={loading}
              className="shrink-0 rounded-[2px] bg-accent px-5 py-2.5 font-sans text-[11px] font-medium uppercase tracking-[0.18em] text-paper transition-colors hover:bg-accent-2 disabled:opacity-60"
            >
              {loading ? "Searching" : "Find student"}
            </button>
          </div>
          <p className="mt-2 font-sans text-[12px] text-ink-3">
            Click a field or paper to edit it. Every change asks you to type
            “confirm” before it is written.
          </p>
        </form>

        {notfound && (
          <p className="mt-6 shrink-0 font-sans text-sm text-ink-2">
            No record found for that enrollment number.
          </p>
        )}
        {error && (
          <p className="mt-6 shrink-0 font-sans text-sm text-fail">
            Something went wrong reaching the database. Try again.
          </p>
        )}

        {flash && student && (
          <p className="mt-5 shrink-0 rounded-[2px] border-l-2 border-accent bg-surface px-3 py-2 font-sans text-[13px] text-accent">
            {flash}
          </p>
        )}

        {student && <ResultRecord student={student} edit={edit} />}
      </div>
    </main>
  );
}
