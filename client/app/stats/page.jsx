'use client';
import Link from "next/link";
import React, { useEffect, useState } from "react";
import { Masthead } from "@/components/ResultViewer";
import { Select } from "@/components/ui/Select";

function Eyebrow({ children, className = "" }) {
  return (
    <span className={`font-sans text-[10.5px] font-medium uppercase tracking-[0.2em] text-ink-3 ${className}`}>
      {children}
    </span>
  );
}

function Tile({ label, value, sub }) {
  return (
    <div className="border-t border-rule pt-2">
      <Eyebrow>{label}</Eyebrow>
      <p className="mt-0.5 font-display text-[1.7rem] leading-none tabular-nums text-ink">
        {value ?? "—"}
      </p>
      {sub && <p className="mt-1 font-sans text-[11.5px] text-ink-3">{sub}</p>}
    </div>
  );
}

/* Single-series magnitude bar: quiet track, accent fill, value in ink. */
function BarRow({ label, value, max, display, title }) {
  const w = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className="group flex items-center gap-2 py-[3px] sm:gap-3" title={title}>
      <span className="w-11 shrink-0 text-right font-mono text-[11px] text-ink-2 sm:w-14 sm:text-[12px]">{label}</span>
      <div className="relative h-[10px] flex-1 overflow-hidden rounded-[2px] bg-rule/50">
        <div
          className="absolute inset-y-0 left-0 rounded-[2px] bg-accent transition-colors group-hover:bg-accent-2"
          style={{ width: `${w}%`, minWidth: value > 0 ? "2px" : 0 }}
        />
      </div>
      <span className="w-[5.5rem] shrink-0 font-mono text-[11px] tabular-nums text-ink-2 sm:w-28 sm:text-[12px]">{display}</span>
    </div>
  );
}

function ChartCard({ title, note, children }) {
  return (
    <section className="rounded-[3px] border border-rule-2 bg-surface p-5">
      <Eyebrow>{title}</Eyebrow>
      {note && <p className="mt-1 font-sans text-[11.5px] text-ink-3">{note}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

function PerformerTable({ title, rows }) {
  return (
    <div className="rounded-[3px] border border-rule-2 bg-surface p-4 sm:p-5">
      <Eyebrow>{title}</Eyebrow>
      <div className="overflow-x-auto">
      <table className="mt-2 w-full min-w-[22rem] border-collapse">
        <thead>
          <tr className="text-left text-ink-3">
            <th className="py-1 pr-3 font-sans text-[10px] font-semibold uppercase tracking-[0.14em]">#</th>
            <th className="py-1 pr-3 font-sans text-[10px] font-semibold uppercase tracking-[0.14em]">Enrollment</th>
            <th className="py-1 pr-3 font-sans text-[10px] font-semibold uppercase tracking-[0.14em]">Name</th>
            <th className="py-1 text-right font-sans text-[10px] font-semibold uppercase tracking-[0.14em]">CGPA</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.roll_number} className="border-t border-rule">
              <td className="py-1.5 pr-3 font-mono text-[12px] text-ink-3">{i + 1}</td>
              <td className="py-1.5 pr-3 font-mono text-[12px] text-ink">{r.roll_number}</td>
              <td className="py-1.5 pr-3 font-sans text-[12px] text-ink-2">{r.name}</td>
              <td className="py-1.5 text-right font-mono text-[12px] tabular-nums text-accent">{r.cgpa?.toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  );
}

export default function StatsPage() {
  const [batches, setBatches] = useState([]);
  const [batch, setBatch] = useState("");
  const [colleges, setColleges] = useState([]);
  const [branches, setBranches] = useState([]);
  const [sections, setSections] = useState([]);
  const [collegeId, setCollegeId] = useState("");
  const [branchId, setBranchId] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    // only batches with enough ingested data to be statistically meaningful
    fetch("/api/stats/batches")
      .then((r) => r.json())
      .then((d) => setBatches(d.batches || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    setColleges([]);
    setBranches([]);
    setSections([]);
    setCollegeId("");
    setBranchId("");
    setSectionId("");
    setStats(null);
    if (!batch) return;
    fetch(`/api/stats/filters?batch=${encodeURIComponent(batch)}`)
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || "Failed to load filters");
        setColleges(data.colleges || []);
        setBranches(data.branches || []);
        setSections(data.sections || []);
      })
      .catch(() => {
        setColleges([]);
        setBranches([]);
        setSections([]);
      });
  }, [batch]);

  useEffect(() => {
    if (!batch) return;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ batch });
    if (collegeId) params.set("college_id", collegeId);
    if (branchId) params.set("branch_id", branchId);
    if (sectionId) params.set("section_id", sectionId);
    fetch(`/api/stats?${params.toString()}`)
      .then(async (r) => {
        if (!r.ok) throw new Error((await r.json()).error || "Failed to load statistics");
        return r.json();
      })
      .then(setStats)
      .catch((e) => { setStats(null); setError(e.message); })
      .finally(() => setLoading(false));
  }, [batch, collegeId, branchId, sectionId]);

  const maxSgpa = 10;
  const maxGrade = stats ? Math.max(...stats.grade_distribution.map((g) => g.count), 1) : 1;
  const maxCgpaBin = stats ? Math.max(...stats.cgpa_distribution.map((b) => b.count), 1) : 1;
  const selectedScope = [
    colleges.find((college) => String(college.id) === collegeId)?.code,
    branches.find((branch) => String(branch.id) === branchId)?.name,
    sections.find((section) => String(section.id) === sectionId)?.name,
  ].filter(Boolean).join(" · ");

  return (
    <main className="min-h-dvh bg-paper text-ink">
      <div className="mx-auto w-full max-w-[80rem] px-6 py-6 sm:px-10">
        <Masthead />
        <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
          <div>
            <Eyebrow>Analytics</Eyebrow>
            <h2 className="mt-1 font-display text-2xl text-ink">
              {selectedScope ? `${selectedScope} Statistics` : "Batch Statistics"}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/" className="font-sans text-[11px] font-medium uppercase tracking-[0.16em] text-ink-3 underline-offset-4 hover:text-ink hover:underline">
              ← Result lookup
            </Link>
            <div className="w-44">
              <Select
                id="batch"
                value={batch}
                onChange={(value) => {
                  setBatch(value);
                  setCollegeId("");
                  setBranchId("");
                  setSectionId("");
                  setStats(null);
                }}
                placeholder="Select a batch"
                options={batches.map((b) => ({
                  value: b.year,
                  label: `Batch ${b.year} · ${b.students.toLocaleString()} students`,
                }))}
              />
            </div>
            {batch && colleges.length > 0 && (
              <div className="w-44">
                <Select
                  id="college"
                  value={collegeId}
                  onChange={(value) => { setCollegeId(value); setBranchId(""); setSectionId(""); }}
                  placeholder="All colleges"
                  options={colleges.map((college) => ({
                    value: String(college.id),
                    label: `${college.code} · ${college.students.toLocaleString()} students`,
                  }))}
                />
              </div>
            )}
            {batch && branches.length > 0 && (
              <div className="w-44">
                <Select
                  id="branch"
                  value={branchId}
                  onChange={(value) => { setBranchId(value); setSectionId(""); }}
                  placeholder="All branches"
                  options={branches
                    .filter((branch) => !collegeId || branch.college_ids.includes(Number(collegeId)))
                    .map((branch) => ({
                      value: String(branch.id),
                      label: `${branch.name} · ${branch.students.toLocaleString()} students`,
                    }))}
                />
              </div>
            )}
            {batch && sections.length > 0 && (
              <div className="w-44">
                <Select
                  id="section"
                  value={sectionId}
                  onChange={setSectionId}
                  placeholder="All sections"
                  options={sections
                    .filter((section) => !collegeId || String(section.college_id) === collegeId)
                    .filter((section) => !branchId || String(section.branch_id) === branchId)
                    .map((section) => ({
                      value: String(section.id),
                      label: `${section.name} · ${section.students.toLocaleString()} students`,
                    }))}
                />
              </div>
            )}
          </div>
        </div>

        {!batch && (
          <div className="mt-10 flex items-center justify-center rounded-[2px] border border-dashed border-rule-2 px-6 py-20">
            <p className="max-w-sm text-center font-sans text-sm leading-relaxed text-ink-3">
              Select a batch, then narrow its statistics by college, branch or section.
            </p>
          </div>
        )}
        {loading && (
          <p className="mt-10 text-center font-sans text-sm text-ink-3">Computing statistics…</p>
        )}
        {error && !loading && (
          <p className="mt-10 text-center font-sans text-sm text-fail">{error}</p>
        )}

        {stats && !loading && (
          <>
            {/* coverage note — stats reflect only what has been ingested */}
            <p className="mt-4 font-sans text-[12px] text-ink-3">
              Based on <span className="font-mono text-ink-2">{stats.coverage.students.toLocaleString()}</span> students
              and <span className="font-mono text-ink-2">{stats.coverage.total_results.toLocaleString()}</span> published
              results · semesters ingested:{" "}
              <span className="font-mono text-ink-2">{stats.coverage.semesters_ingested.join(", ") || "—"}</span>.
              Figures reflect only results published so far.
            </p>

            {/* headline tiles */}
            <dl className="mt-6 grid grid-cols-2 gap-x-8 gap-y-6 sm:grid-cols-3 lg:grid-cols-5">
              <Tile label="Students" value={stats.coverage.students.toLocaleString()} />
              <Tile label="Average CGPA" value={stats.avg_cgpa?.toFixed?.(2) ?? stats.avg_cgpa} />
              <Tile label="Papers passed" value={stats.pass_pct != null ? `${stats.pass_pct}%` : "—"}
                    sub="best attempt per paper" />
              <Tile label="CGPA above 8" value={stats.cgpa_above_8_pct != null ? `${stats.cgpa_above_8_pct}%` : "—"} />
              <Tile label="CGPA above 9" value={stats.cgpa_above_9_pct != null ? `${stats.cgpa_above_9_pct}%` : "—"} />
            </dl>

            {/* charts */}
            <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-3">
              <ChartCard title="Average SGPA by semester" note="Scale 0–10 · semester-wise trend">
                {stats.semester_avg_sgpa.length === 0 && (
                  <p className="font-sans text-sm text-ink-3">No SGPA records.</p>
                )}
                {stats.semester_avg_sgpa.map((s) => (
                  <BarRow
                    key={s.semester}
                    label={`Sem ${s.semester}`}
                    value={s.avg_sgpa}
                    max={maxSgpa}
                    display={s.avg_sgpa.toFixed(2)}
                    title={`Semester ${s.semester}: average SGPA ${s.avg_sgpa} across ${s.students.toLocaleString()} records`}
                  />
                ))}
              </ChartCard>

              <ChartCard title="Grade distribution" note="All recorded attempts">
                {stats.grade_distribution.map((g) => (
                  <BarRow
                    key={g.grade}
                    label={g.grade}
                    value={g.count}
                    max={maxGrade}
                    display={`${g.count.toLocaleString()} · ${g.pct}%`}
                    title={`Grade ${g.grade}: ${g.count.toLocaleString()} results (${g.pct}%)`}
                  />
                ))}
              </ChartCard>

              <ChartCard title="CGPA distribution" note={`Students with a CGPA (${stats.coverage.students_with_cgpa.toLocaleString()})`}>
                {stats.cgpa_distribution.map((b) => (
                  <BarRow
                    key={b.range}
                    label={b.range}
                    value={b.count}
                    max={maxCgpaBin}
                    display={`${b.count.toLocaleString()} · ${b.pct}%`}
                    title={`CGPA ${b.range}: ${b.count.toLocaleString()} students (${b.pct}%)`}
                  />
                ))}
              </ChartCard>
            </div>

            {/* admin-only performer lists */}
            {stats.top_performers && (
              <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
                <PerformerTable title="Top 10 by CGPA (admin view)" rows={stats.top_performers} />
                <PerformerTable title="Bottom 10 by CGPA (admin view)" rows={stats.bottom_performers} />
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
}
