'use client';
import Link from "next/link";
import React, { useState } from "react";
import { Masthead } from "@/components/ResultViewer";
import { Select } from "@/components/ui/Select";

const GRADES = ["O", "A+", "A", "B+", "B", "C", "P", "F"];
const GRADE_POINTS = { O: 10, "A+": 9, A: 8, "B+": 7, B: 6, C: 5, P: 4, F: 0 };

const BTN_PRIMARY =
  "inline-flex items-center justify-center rounded-[2px] bg-accent px-5 py-2.5 font-sans text-[11px] font-medium uppercase tracking-[0.18em] text-paper transition-colors hover:bg-accent-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-50";
const BTN_OUTLINE =
  "inline-flex items-center justify-center rounded-[2px] border border-rule-2 bg-transparent px-3 py-1.5 font-sans text-[11px] font-medium uppercase tracking-[0.16em] text-ink transition-colors hover:border-accent hover:text-accent disabled:pointer-events-none disabled:opacity-50";
/* text-base on mobile so iOS Safari doesn't zoom the page on focus */
const INPUT =
  "w-full rounded-[2px] border border-rule-2 bg-surface px-2.5 py-2 font-mono text-base sm:text-[13px] text-ink outline-none transition-colors placeholder:text-ink-3/60 focus:border-accent";

function Eyebrow({ children, className = "" }) {
  return (
    <span className={`font-sans text-[10.5px] font-medium uppercase tracking-[0.2em] text-ink-3 ${className}`}>
      {children}
    </span>
  );
}

let nextId = 1;
const newPaper = () => ({ id: nextId++, credits: 4, mode: "grade", grade: "A", total_marks: "" });

export default function SimulatorPage() {
  const [rollno, setRollno] = useState("");
  const [papers, setPapers] = useState([newPaper(), newPaper(), newPaper()]);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  function update(id, patch) {
    setPapers((ps) => ps.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  }

  async function simulate() {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const body = {
        roll_number: rollno.trim() || null,
        papers: papers.map((p) => ({
          credits: Number(p.credits) || 0,
          grade: p.mode === "grade" ? p.grade : null,
          total_marks: p.mode === "marks" && p.total_marks !== "" ? Number(p.total_marks) : null,
        })),
      };
      const res = await fetch("/api/cgpa-simulator", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || data.detail?.[0]?.msg || "Simulation failed");
      setResult(data);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-dvh bg-paper text-ink">
      <div className="mx-auto w-full max-w-[64rem] px-6 py-6 sm:px-10">
        <Masthead />
        <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <Eyebrow>What-if planning</Eyebrow>
            <h2 className="mt-1 font-display text-2xl text-ink">CGPA Simulator</h2>
            <p className="mt-1 max-w-xl font-sans text-[13px] leading-relaxed text-ink-2">
              Enter the papers you expect to take with an expected grade (or total marks) and
              see the projected SGPA. Add your enrollment number to combine the projection
              with your existing record into a projected CGPA.
            </p>
          </div>
          <Link href="/" className="font-sans text-[11px] font-medium uppercase tracking-[0.16em] text-ink-3 underline-offset-4 hover:text-ink hover:underline">
            ← Result lookup
          </Link>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_310px]">
          {/* ── paper rows ─────────────────────────────────────── */}
          <section>
            <div className="mb-2">
              <Eyebrow>Enrollment number (optional)</Eyebrow>
              <input
                value={rollno}
                onChange={(e) => setRollno(e.target.value)}
                placeholder="e.g. 12120803123 — for projected CGPA"
                className={`${INPUT} mt-1.5 max-w-sm`}
                inputMode="numeric"
              />
            </div>

            <div className="mt-5 rounded-[3px] border border-rule-2 bg-surface">
              <div className="hidden grid-cols-[80px_minmax(0,1fr)_120px_40px] items-center gap-3 border-b border-rule px-4 py-2 sm:grid">
                {["Credits", "Expected grade", "Or marks", ""].map((h, i) => (
                  <span key={i} className="font-sans text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-3">{h}</span>
                ))}
              </div>
              {papers.map((p) => (
                <div
                  key={p.id}
                  className="grid grid-cols-[72px_minmax(0,1fr)_36px] items-center gap-2 border-b border-rule px-3 py-3 last:border-b-0 sm:grid-cols-[80px_minmax(0,1fr)_120px_40px] sm:gap-3 sm:px-4 sm:py-2.5"
                >
                  <input
                    type="number" min={0} max={40}
                    value={p.credits}
                    onChange={(e) => update(p.id, { credits: e.target.value })}
                    className={INPUT}
                    aria-label="Credits"
                    title="Credits"
                  />
                  <Select
                    value={p.mode === "grade" ? p.grade : "__marks__"}
                    onChange={(v) =>
                      v === "__marks__"
                        ? update(p.id, { mode: "marks" })
                        : update(p.id, { mode: "grade", grade: v })}
                    options={[
                      ...GRADES.map((g) => ({ value: g, label: `${g} (${GRADE_POINTS[g]} points)` })),
                      { value: "__marks__", label: "Use total marks instead" },
                    ]}
                  />
                  <button
                    type="button"
                    onClick={() => setPapers((ps) => ps.filter((x) => x.id !== p.id))}
                    disabled={papers.length <= 1}
                    className="justify-self-center font-sans text-[15px] leading-none text-ink-3 hover:text-fail disabled:opacity-30 sm:order-last"
                    aria-label="Remove paper"
                    title="Remove paper"
                  >
                    ×
                  </button>
                  <input
                    type="number" min={0} max={100}
                    placeholder={p.mode === "marks" ? "Total marks (0–100)" : "0–100"}
                    disabled={p.mode !== "marks"}
                    value={p.total_marks}
                    onChange={(e) => update(p.id, { total_marks: e.target.value })}
                    className={`${INPUT} col-span-3 sm:col-span-1 disabled:opacity-40 ${p.mode === "marks" ? "" : "max-sm:hidden"}`}
                    aria-label="Total marks"
                  />
                </div>
              ))}
            </div>

            <div className="mt-3 flex items-center gap-3">
              <button type="button" className={BTN_OUTLINE}
                      onClick={() => setPapers((ps) => [...ps, newPaper()])}
                      disabled={papers.length >= 30}>
                + Add paper
              </button>
              <button type="button" className={BTN_PRIMARY} onClick={simulate} disabled={busy}>
                {busy ? "Computing…" : "Simulate"}
              </button>
            </div>
            {error && <p className="mt-3 font-sans text-sm text-fail">{error}</p>}
          </section>

          {/* ── projection panel ──────────────────────────────── */}
          <aside className="lg:pt-1">
            <div className="rounded-[3px] border border-rule-2 bg-surface p-5">
              <Eyebrow>Projection</Eyebrow>
              {!result ? (
                <p className="mt-3 font-sans text-[13px] leading-relaxed text-ink-3">
                  Your projected SGPA and CGPA will appear here.
                </p>
              ) : (
                <dl className="mt-3 space-y-4">
                  {result.student_name && (
                    <div>
                      <Eyebrow>Student</Eyebrow>
                      <p className="mt-0.5 font-sans text-sm text-ink">{result.student_name}</p>
                    </div>
                  )}
                  <div className="border-t border-rule pt-3">
                    <Eyebrow>Simulated semester SGPA</Eyebrow>
                    <p className="mt-0.5 font-display text-[2rem] leading-none tabular-nums text-accent">
                      {result.simulated_sgpa.toFixed(2)}
                    </p>
                    <p className="mt-1 font-sans text-[11.5px] text-ink-3">
                      over {result.simulated_credits} credits
                      {result.papers_skipped > 0 && ` · ${result.papers_skipped} paper(s) skipped`}
                    </p>
                  </div>
                  {result.current_cgpa != null && (
                    <div className="border-t border-rule pt-3">
                      <Eyebrow>Current CGPA</Eyebrow>
                      <p className="mt-0.5 font-display text-xl leading-none tabular-nums text-ink">
                        {result.current_cgpa.toFixed(2)}
                      </p>
                      <p className="mt-1 font-sans text-[11.5px] text-ink-3">
                        from {result.prior_credits} earned credits
                      </p>
                    </div>
                  )}
                  <div className="border-t border-rule pt-3">
                    <Eyebrow>Projected CGPA</Eyebrow>
                    <p className="mt-0.5 font-display text-[2rem] leading-none tabular-nums text-ink">
                      {result.projected_cgpa.toFixed(2)}
                    </p>
                    {result.current_cgpa != null && (
                      <p className="mt-1 font-sans text-[11.5px] text-ink-3">
                        {result.projected_cgpa >= result.current_cgpa ? "▲ up" : "▼ down"} from {result.current_cgpa.toFixed(2)}
                      </p>
                    )}
                  </div>
                </dl>
              )}
            </div>
            <p className="mt-3 font-sans text-[11.5px] leading-relaxed text-ink-3">
              Uses the university grade-point scheme (O=10 … F=0; marks fall back to the
              official slabs). A projection, not an official result.
            </p>
          </aside>
        </div>
      </div>
    </main>
  );
}
