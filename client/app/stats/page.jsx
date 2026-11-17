'use client';
import Link from "next/link";
import { useEffect, useState } from "react";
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

function PerformerTable({ title, rows, metricLabel = "CGPA", bare = false }) {
  const content = (
    <div className="overflow-x-auto">
      <table className="mt-2 w-full min-w-[22rem] border-collapse">
        <thead>
          <tr className="text-left text-ink-3">
            <th className="py-1 pr-3 font-sans text-[10px] font-semibold uppercase tracking-[0.14em]">#</th>
            <th className="py-1 pr-3 font-sans text-[10px] font-semibold uppercase tracking-[0.14em]">Enrollment</th>
            <th className="py-1 pr-3 font-sans text-[10px] font-semibold uppercase tracking-[0.14em]">Name</th>
            <th className="py-1 text-right font-sans text-[10px] font-semibold uppercase tracking-[0.14em]">{metricLabel}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.roll_number} className="border-t border-rule">
              <td className="py-1.5 pr-3 font-mono text-[12px] text-ink-3">{i + 1}</td>
              <td className="py-1.5 pr-3 font-mono text-[12px] text-ink">{r.roll_number}</td>
              <td className="py-1.5 pr-3 font-sans text-[12px] text-ink-2">{r.name}</td>
              <td className="py-1.5 text-right font-mono text-[12px] tabular-nums text-accent">{r.value?.toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  if (bare) return content;
  return (
    <div className="rounded-[3px] border border-rule-2 bg-surface p-4 sm:p-5">
      <Eyebrow>{title}</Eyebrow>
      {content}
    </div>
  );
}

/* Collapsible full list of students above a threshold — can run into the
   thousands for the 8+ bucket, so it stays closed by default with a scroll
   cap once opened. */
function ThresholdList({ label, threshold, rows, metricLabel = "CGPA" }) {
  return (
    <details className="rounded-[3px] border border-rule-2 bg-surface">
      <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 sm:px-5">
        <Eyebrow>{label}</Eyebrow>
        <span className="font-mono text-[11px] text-ink-3">{rows.length.toLocaleString()} students</span>
      </summary>
      <div className="max-h-96 overflow-y-auto border-t border-rule px-4 pb-4 sm:px-5 sm:pb-5">
        {rows.length === 0
          ? <p className="pt-3 font-sans text-sm text-ink-3">No students above {threshold} {metricLabel} in this scope.</p>
          : <PerformerTable rows={rows} metricLabel={metricLabel} bare />}
      </div>
    </details>
  );
}

const TH = "py-1.5 pr-3 text-left font-sans text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-3";
const TD = "py-1.5 pr-3 font-sans text-[12px] text-ink-2";

function TabBar({ tabs, active, onChange }) {
  return (
    <div
      role="tablist"
      aria-label="Statistics view"
      className="no-print -mb-px flex shrink-0 gap-1 overflow-x-auto border-b border-rule [scrollbar-width:thin]"
    >
      {tabs.map((t) => {
        const selected = t.key === active;
        return (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(t.key)}
            className={`shrink-0 whitespace-nowrap border-b-2 px-4 py-2.5 font-sans text-[12px] font-medium uppercase tracking-[0.14em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
              selected
                ? "border-accent text-ink"
                : "border-transparent text-ink-3 hover:text-ink"
            }`}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}

function CompareTable({ rows }) {
  return (
    <div className="overflow-x-auto rounded-[3px] border border-rule-2 bg-surface p-4 sm:p-5">
      <table className="w-full min-w-[36rem] border-collapse">
        <thead>
          <tr className="text-left">
            <th className={TH}>Name</th>
            <th className={`${TH} text-right`}>Students</th>
            <th className={`${TH} text-right`}>Avg CGPA</th>
            <th className={`${TH} text-right`}>CGPA above 8</th>
            <th className={`${TH} text-right`}>Pass %</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-rule">
              <td className={TD}>{r.name}</td>
              <td className={`${TD} text-right font-mono tabular-nums`}>{r.students.toLocaleString()}</td>
              <td className={`${TD} text-right font-mono tabular-nums text-accent`}>{r.avg_cgpa?.toFixed(2) ?? "—"}</td>
              <td className={`${TD} text-right font-mono tabular-nums`}>{r.cgpa_above_8_pct != null ? `${r.cgpa_above_8_pct}%` : "—"}</td>
              <td className={`${TD} text-right font-mono tabular-nums`}>{r.pass_pct != null ? `${r.pass_pct}%` : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function StatsPage() {
  const [tab, setTab] = useState("overview");

  const [batches, setBatches] = useState([]);
  const [batch, setBatch] = useState("");
  const [colleges, setColleges] = useState([]);
  const [branches, setBranches] = useState([]);
  const [sections, setSections] = useState([]);
  const [collegeId, setCollegeId] = useState("");
  const [branchId, setBranchId] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [semester, setSemester] = useState(""); // "" = Overall
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const [compareBy, setCompareBy] = useState("college");
  const [compareRows, setCompareRows] = useState(null);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareError, setCompareError] = useState(null);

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
    setSemester("");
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
    if (semester) params.set("semester", semester);
    fetch(`/api/stats?${params.toString()}`)
      .then(async (r) => {
        if (!r.ok) throw new Error((await r.json()).error || "Failed to load statistics");
        return r.json();
      })
      .then(setStats)
      .catch((e) => { setStats(null); setError(e.message); })
      .finally(() => setLoading(false));
  }, [batch, collegeId, branchId, sectionId, semester]);

  // Compare tab — every college/branch/section side by side. Only scoped by
  // levels ABOVE the one being compared, same rule the backend enforces.
  useEffect(() => {
    if (!batch) { setCompareRows(null); return; }
    setCompareLoading(true);
    setCompareError(null);
    const params = new URLSearchParams({ batch, compare_by: compareBy });
    if (compareBy !== "college" && collegeId) params.set("college_id", collegeId);
    if (compareBy === "section" && branchId) params.set("branch_id", branchId);
    fetch(`/api/stats/compare?${params.toString()}`)
      .then(async (r) => {
        if (!r.ok) throw new Error((await r.json()).error || "Failed to load comparison");
        return r.json();
      })
      .then((d) => setCompareRows(d.rows || []))
      .catch((e) => { setCompareRows(null); setCompareError(e.message); })
      .finally(() => setCompareLoading(false));
  }, [batch, compareBy, collegeId, branchId]);

  const maxSgpa = 10;
  const maxGrade = stats ? Math.max(...stats.grade_distribution.map((g) => g.count), 1) : 1;
  const maxCgpaBin = stats ? Math.max(...stats.metric_distribution.map((b) => b.count), 1) : 1;
  const metricLabel = stats?.metric === "sgpa" ? "SGPA" : "CGPA";
  const selectedScope = [
    colleges.find((college) => String(college.id) === collegeId)?.code,
    branches.find((branch) => String(branch.id) === branchId)?.name,
    sections.find((section) => String(section.id) === sectionId)?.name,
  ].filter(Boolean).join(" · ");

  const TABS = [
    { key: "overview", label: "Overview" },
    { key: "compare", label: "Compare" },
  ];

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

            <div className="mt-6">
              <TabBar tabs={TABS} active={tab} onChange={setTab} />
            </div>

            {tab === "overview" && (
              <div role="tabpanel" className="tab-fade mt-6">
                <div className="mb-5 flex flex-wrap items-center gap-3">
                  <Eyebrow>Semester</Eyebrow>
                  <div className="w-36">
                    <Select
                      id="overview-semester"
                      value={semester}
                      onChange={setSemester}
                      options={[
                        { value: "", label: "Overall" },
                        ...stats.coverage.semesters_ingested.map((s) => ({
                          value: s, label: `Sem ${s}`,
                        })),
                      ]}
                    />
                  </div>
                  <p className="font-sans text-[11.5px] text-ink-3">
                    {semester
                      ? `Showing semester ${stats.semester} — CGPA figures below become that semester's SGPA.`
                      : "Cumulative CGPA across the whole programme so far."}
                  </p>
                </div>

                {/* headline tiles */}
                <dl className="grid grid-cols-2 gap-x-8 gap-y-6 sm:grid-cols-3 lg:grid-cols-6">
                  <Tile label="Students" value={stats.coverage.students.toLocaleString()} />
                  <Tile label={`Average ${metricLabel}`} value={stats.avg_metric?.toFixed?.(2) ?? stats.avg_metric} />
                  <Tile label="Papers passed" value={stats.pass_pct != null ? `${stats.pass_pct}%` : "—"}
                        sub="best attempt per paper" />
                  <Tile label={`${metricLabel} above 8`} value={stats.metric_above_8_pct != null ? `${stats.metric_above_8_pct}%` : "—"} />
                  <Tile label={`${metricLabel} above 9`} value={stats.metric_above_9_pct != null ? `${stats.metric_above_9_pct}%` : "—"} />
                  <Tile label={`${metricLabel} above 9.5`} value={stats.metric_above_9_5_pct != null ? `${stats.metric_above_9_5_pct}%` : "—"} />
                </dl>

                {/* charts */}
                <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-3">
                  <ChartCard title="Average SGPA by semester" note="Scale 0–10 · every ingested semester">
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

                  <ChartCard title="Grade distribution" note={semester ? `Semester ${stats.semester} only` : "All recorded attempts"}>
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

                  <ChartCard title={`${metricLabel} distribution`} note={`Students with a ${metricLabel} (${stats.coverage.students_with_metric.toLocaleString()})`}>
                    {stats.metric_distribution.map((b) => (
                      <BarRow
                        key={b.range}
                        label={b.range}
                        value={b.count}
                        max={maxCgpaBin}
                        display={`${b.count.toLocaleString()} · ${b.pct}%`}
                        title={`${metricLabel} ${b.range}: ${b.count.toLocaleString()} students (${b.pct}%)`}
                      />
                    ))}
                  </ChartCard>
                </div>

                {/* admin-only performer lists */}
                {stats.top_performers && (
                  <>
                    <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
                      <PerformerTable title={`Top 10 by ${metricLabel} (admin view)`} rows={stats.top_performers} metricLabel={metricLabel} />
                      <PerformerTable title={`Bottom 10 by ${metricLabel} (admin view)`} rows={stats.bottom_performers} metricLabel={metricLabel} />
                    </div>

                    <div className="mt-6 flex flex-col gap-3">
                      <Eyebrow>Full lists by {metricLabel} threshold (admin view)</Eyebrow>
                      <ThresholdList label={`Students above 8 ${metricLabel}`} threshold={8} rows={stats.students_above_8} metricLabel={metricLabel} />
                      <ThresholdList label={`Students above 9 ${metricLabel}`} threshold={9} rows={stats.students_above_9} metricLabel={metricLabel} />
                      <ThresholdList label={`Students above 9.5 ${metricLabel}`} threshold={9.5} rows={stats.students_above_9_5} metricLabel={metricLabel} />
                    </div>
                  </>
                )}
              </div>
            )}

            {tab === "compare" && (
              <div role="tabpanel" className="tab-fade mt-6">
                <div className="mb-4 flex flex-wrap items-center gap-3">
                  <Eyebrow>Compare by</Eyebrow>
                  <div className="w-40">
                    <Select
                      id="compare-by"
                      value={compareBy}
                      onChange={setCompareBy}
                      options={[
                        { value: "college", label: "College" },
                        { value: "branch", label: "Branch" },
                        { value: "section", label: "Section" },
                      ]}
                    />
                  </div>
                  <p className="font-sans text-[11.5px] text-ink-3">
                    {compareBy === "branch" && (collegeId ? "Narrowed to the selected college." : "Across all colleges in this batch.")}
                    {compareBy === "section" && (branchId ? "Narrowed to the selected branch." : collegeId ? "Narrowed to the selected college." : "Across the whole batch.")}
                    {compareBy === "college" && "Every college in this batch."}
                  </p>
                </div>
                {compareLoading && <p className="font-sans text-sm text-ink-3">Loading comparison…</p>}
                {compareError && !compareLoading && <p className="font-sans text-sm text-fail">{compareError}</p>}
                {compareRows && !compareLoading && (
                  compareRows.length === 0
                    ? <p className="font-sans text-sm text-ink-3">Nothing to compare in this scope yet.</p>
                    : <CompareTable rows={compareRows} />
                )}
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
}
