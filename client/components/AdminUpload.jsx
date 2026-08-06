'use client';
import React, { useState, useEffect, useMemo } from "react";
import { Select } from "@/components/ui/Select";

function fmtEta(sec) {
  if (sec == null) return "";
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}

function Stat({ label, value }) {
  return (
    <div className="border-t border-rule pt-2">
      <Eyebrow>{label}</Eyebrow>
      <p className="mt-0.5 font-mono text-[15px] tabular-nums text-ink">{value}</p>
    </div>
  );
}

/* shared theme atoms (match the Examination Record look) */
const BTN_PRIMARY =
  "inline-flex items-center justify-center rounded-[2px] bg-accent px-5 py-2.5 font-sans text-[11px] font-medium uppercase tracking-[0.18em] text-paper transition-colors hover:bg-accent-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-50";
const BTN_OUTLINE =
  "inline-flex items-center justify-center rounded-[2px] border border-rule-2 bg-transparent px-4 py-2 font-sans text-[11px] font-medium uppercase tracking-[0.16em] text-ink transition-colors hover:border-accent hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-50";

function Eyebrow({ children, className = "" }) {
  return (
    <span
      className={`font-sans text-[10.5px] font-medium uppercase tracking-[0.2em] text-ink-3 ${className}`}
    >
      {children}
    </span>
  );
}

export default function AdminUpload({ onBack }) {
  const [pdfFile, setPdfFile] = useState(null);
  const [parsing, setParsing] = useState(false);
  const [jsonOutput, setJsonOutput] = useState(null);
  const [error, setError] = useState(null);
  const [pushStats, setPushStats] = useState(null);
  const [pushing, setPushing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [pushDone, setPushDone] = useState(false);
  const [processed, setProcessed] = useState(0);
  const [total, setTotal] = useState(0);
  const [etaSec, setEtaSec] = useState(null);

  // lightweight summary of the parsed payload (avoids rendering the full JSON)
  const summary = useMemo(() => {
    if (!jsonOutput) return null;
    const studs = jsonOutput.students || [];
    const ov = jsonOutput.overview || {};
    let papers = 0;
    let named = 0;
    for (const s of studs)
      for (const p of s.papers || []) {
        papers++;
        if (p.paper_name) named++;
      }
    const count = (o) => (o ? Object.keys(o).length : 0);
    return {
      students: ov.total_students ?? studs.length,
      papers: ov.total_papers ?? papers,
      named,
      colleges: count(ov.colleges),
      programmes: count(ov.programmes),
      batches: count(ov.batches),
      format: ov.detected_format || "—",
      examTypes: ov.examination_types ? Object.keys(ov.examination_types).join(", ") : "—",
      sample: studs.slice(0, 12),
    };
  }, [jsonOutput]);

  // Download Excel states
  const [batches, setBatches] = useState([]);
  const [selectedBatch, setSelectedBatch] = useState('');
  const [semesters, setSemesters] = useState([]);
  const [loadingBatches, setLoadingBatches] = useState(false);
  const [loadingSemesters, setLoadingSemesters] = useState(false);
  const [downloading, setDownloading] = useState(false);

  async function handleUpload(e) {
    e.preventDefault();
    if (!pdfFile) {
      setError("Please select a PDF file.");
      return;
    }
    setParsing(true);
    setError(null);
    setJsonOutput(null);
    setPushStats(null);
    setPushDone(false);
    const formData = new FormData();
    formData.append("file", pdfFile);

    try {
      const res = await fetch("http://localhost:8000/parse", {
        method: "POST",
        body: formData,
      });
      if (!res.ok) throw new Error("Failed to parse PDF");
      const data = await res.json();
      setJsonOutput(data);
    } catch (err) {
      setError(err.message || "Unknown error");
    } finally {
      setParsing(false);
    }
  }

  async function handlePushToDb() {
    const allStudents = jsonOutput?.students || [];
    const metadata = jsonOutput?.metadata;
    const totalStudents = allStudents.length;
    if (!totalStudents) return;

    setPushing(true);
    setPushStats(null);
    setPushDone(false);
    setProgress(0);
    setProcessed(0);
    setTotal(totalStudents);
    setEtaSec(null);

    // Publish in batches so we get real progress and never send one huge body.
    const CHUNK = 75;
    const agg = {
      students: 0,
      papers: 0,
      results: 0,
      sgpa_records: 0,
      cgpa_records: 0,
      errors: [],
    };
    const startedAt = Date.now();

    for (let i = 0; i < totalStudents; i += CHUNK) {
      const chunk = allStudents.slice(i, i + CHUNK);
      try {
        const res = await fetch("/api/push-to-db", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ students: chunk, metadata }),
        });
        const resp = await res.json();
        const st = resp.stats;
        if (st) {
          agg.students += st.students || 0;
          agg.papers += st.papers || 0;
          agg.results += st.results || 0;
          agg.sgpa_records += st.sgpa_records || 0;
          agg.cgpa_records += st.cgpa_records || 0;
          if (st.errors?.length) agg.errors.push(...st.errors);
        }
        if (resp.ok === false && resp.error)
          agg.errors.push(`Batch at ${i + 1}: ${resp.error}`);
      } catch (e) {
        agg.errors.push(`Batch at ${i + 1}: ${e.message}`);
      }

      const done = Math.min(i + CHUNK, totalStudents);
      const elapsed = (Date.now() - startedAt) / 1000;
      const rate = done / elapsed; // students per second
      setProcessed(done);
      setProgress(Math.round((done / totalStudents) * 100));
      setEtaSec(rate > 0 ? Math.round((totalStudents - done) / rate) : null);
      setPushStats({ ...agg });
    }

    setEtaSec(0);
    setPushDone(true);
    setPushing(false);
    const ok = agg.errors.length === 0;
    setTimeout(() => {
      alert(
        ok
          ? `Published ${agg.students} students to the database.`
          : `Finished with ${agg.errors.length} issue(s). ${agg.students} students published.`
      );
    }, 100);
  }

  // Fetch all batches on component mount
  useEffect(() => {
    async function fetchBatches() {
      setLoadingBatches(true);
      try {
        const res = await fetch('/api/batch-info');
        const data = await res.json();
        if (data.batches) {
          setBatches(data.batches);
        }
      } catch (err) {
        console.error('Error fetching batches:', err);
      } finally {
        setLoadingBatches(false);
      }
    }
    fetchBatches();
  }, []);

  // Fetch semesters when batch is selected
  useEffect(() => {
    if (!selectedBatch) {
      setSemesters([]);
      return;
    }
    async function fetchSemesters() {
      setLoadingSemesters(true);
      try {
        const res = await fetch(`/api/batch-info?batch=${encodeURIComponent(selectedBatch)}`);
        const data = await res.json();
        if (data.semesters) {
          setSemesters(data.semesters);
        }
      } catch (err) {
        console.error('Error fetching semesters:', err);
      } finally {
        setLoadingSemesters(false);
      }
    }
    fetchSemesters();
  }, [selectedBatch]);

  async function handleDownloadExcel(semester = null, downloadAll = false) {
    if (!selectedBatch) {
      alert('Please select a batch first');
      return;
    }

    setDownloading(true);
    try {
      const params = new URLSearchParams({
        batch: selectedBatch,
        downloadAll: downloadAll.toString()
      });

      if (!downloadAll && semester) {
        params.append('semester', semester);
      }

      const res = await fetch(`/api/download-excel?${params}`);

      if (!res.ok) {
        const errorData = await res.json();
        throw new Error(errorData.error || 'Failed to download Excel');
      }

      // Create a blob from the response
      const blob = await res.blob();

      // Create a download link and trigger it
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = downloadAll
        ? `Results_Batch_${selectedBatch}_All_Semesters.xlsx`
        : `Results_Batch_${selectedBatch}_Semester_${semester}.xlsx`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);

      alert('✅ Excel file downloaded successfully!');
    } catch (err) {
      console.error('Error downloading Excel:', err);
      alert('❌ Failed to download Excel: ' + err.message);
    } finally {
      setDownloading(false);
    }
  }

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
        {/* ── Masthead ─────────────────────────────────────────── */}
        <header className="shrink-0">
          <Eyebrow>Examination Office · Administration</Eyebrow>
          <h1 className="mt-2 font-display text-[1.6rem] leading-[1.15] text-ink sm:text-[2rem]">
            Records Console
          </h1>
          <p className="mt-1.5 font-sans text-sm text-ink-2">
            Parse tabulation PDFs, publish declared results, and export by batch.
          </p>
          <div className="mt-3 h-px w-full bg-accent" />
          <div className="mt-[3px] h-px w-full bg-rule-2" />
        </header>

        {/* ── Workspace: controls rail + review column ─────────── */}
        <div className="mt-6 grid grid-cols-1 gap-x-12 gap-y-8 lg:mt-6 lg:min-h-0 lg:flex-1 lg:grid-cols-[360px_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)]">
          {/* ── Left rail · controls ───────────────────────────── */}
          <aside className="flex flex-col gap-9 lg:h-full lg:min-h-0 lg:overflow-y-auto lg:pr-1 [scrollbar-width:thin]">
            {/* 01 · Upload & parse */}
            <section>
              <Eyebrow>01 — Source document</Eyebrow>
              <h2 className="mt-1 font-display text-xl text-ink">
                Upload a result PDF
              </h2>
              <form onSubmit={handleUpload} className="mt-4">
                <div className="flex flex-col gap-3">
                  <input
                    type="file"
                    accept=".pdf,application/pdf"
                    onChange={(e) => setPdfFile(e.target.files[0])}
                    required
                    className="w-full font-sans text-sm text-ink-2 file:mr-4 file:cursor-pointer file:rounded-[2px] file:border file:border-rule-2 file:bg-surface file:px-4 file:py-2 file:font-sans file:text-[11px] file:font-medium file:uppercase file:tracking-[0.16em] file:text-ink hover:file:border-accent hover:file:text-accent"
                  />
                  <button type="submit" disabled={parsing} className={`${BTN_PRIMARY} w-full`}>
                    {parsing ? "Parsing" : "Upload & parse"}
                  </button>
                </div>
              </form>
              {error && (
                <p className="mt-3 font-sans text-sm text-fail">{error}</p>
              )}
            </section>

            {/* Export */}
            <section className="border-t border-rule pt-8">
              <Eyebrow>Export</Eyebrow>
              <h2 className="mt-1 font-display text-xl text-ink">Results to Excel</h2>

              <div className="mt-5">
                <label htmlFor="batch" className="block">
                  <Eyebrow>Batch</Eyebrow>
                </label>
                <Select
                  id="batch"
                  className="mt-2 w-full"
                  value={selectedBatch}
                  onChange={setSelectedBatch}
                  disabled={loadingBatches}
                  placeholder={loadingBatches ? "Loading…" : "Select a batch"}
                  options={batches.map((batch) => ({ value: batch, label: batch }))}
                />
              </div>

              {selectedBatch && (
                <div className="mt-6">
                  {loadingSemesters ? (
                    <p className="font-sans text-sm text-ink-3">Loading semesters…</p>
                  ) : semesters.length > 0 ? (
                    <>
                      <Eyebrow>Download by semester</Eyebrow>
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        {semesters.map((semester) => (
                          <button
                            key={semester}
                            onClick={() => handleDownloadExcel(semester, false)}
                            disabled={downloading}
                            className={BTN_OUTLINE}
                          >
                            {semester}
                          </button>
                        ))}
                      </div>

                      <div className="mt-5 border-t border-rule pt-5">
                        <button
                          onClick={() => handleDownloadExcel(null, true)}
                          disabled={downloading}
                          className={`${BTN_PRIMARY} w-full`}
                        >
                          {downloading ? "Preparing download…" : "Download all semesters"}
                        </button>
                      </div>
                    </>
                  ) : (
                    <p className="font-sans text-sm text-ink-3">
                      No results found for this batch.
                    </p>
                  )}
                </div>
              )}
            </section>
          </aside>

          {/* ── Right column · review & publish ────────────────── */}
          <div className="flex flex-col lg:h-full lg:min-h-0 lg:overflow-y-auto lg:pl-1 [scrollbar-width:thin]">
            {!jsonOutput ? (
              <div className="flex flex-1 items-center justify-center rounded-[2px] border border-dashed border-rule-2 px-6 py-16">
                <p className="max-w-xs text-center font-sans text-sm leading-relaxed text-ink-3">
                  Upload a tabulation PDF on the left to review the parsed
                  records here before publishing them to the database.
                </p>
              </div>
            ) : (
              <section>
                <Eyebrow>02 — Review &amp; publish</Eyebrow>
                <h2 className="mt-1 font-display text-xl text-ink">Parsed records</h2>

                {summary && (
              <>
                <dl className="mt-4 grid grid-cols-2 gap-x-8 sm:grid-cols-4">
                  <Stat label="Students" value={summary.students.toLocaleString()} />
                  <Stat label="Papers" value={summary.papers.toLocaleString()} />
                  <Stat label="Named" value={`${summary.named.toLocaleString()} / ${summary.papers.toLocaleString()}`} />
                  <Stat label="Colleges" value={summary.colleges} />
                  <Stat label="Programmes" value={summary.programmes} />
                  <Stat label="Batches" value={summary.batches} />
                  <Stat label="Layout" value={summary.format} />
                  <Stat label="Exam" value={summary.examTypes} />
                </dl>

                <div className="mt-6">
                  <Eyebrow>
                    Sample — first {summary.sample.length} of{" "}
                    {summary.students.toLocaleString()}
                  </Eyebrow>
                  <div className="mt-2 max-h-80 overflow-auto rounded-[2px] border border-rule-2 bg-surface">
                    <table className="w-full min-w-[40rem] border-collapse">
                      <thead className="sticky top-0 z-10 bg-surface text-ink-3">
                        <tr>
                          <th className="px-3 py-2 text-left font-sans text-[10px] font-semibold uppercase tracking-[0.14em] shadow-[inset_0_-1px_0_#cfcbbe]">Enrollment</th>
                          <th className="px-3 py-2 text-left font-sans text-[10px] font-semibold uppercase tracking-[0.14em] shadow-[inset_0_-1px_0_#cfcbbe]">Name</th>
                          <th className="px-3 py-2 text-left font-sans text-[10px] font-semibold uppercase tracking-[0.14em] shadow-[inset_0_-1px_0_#cfcbbe]">Stream</th>
                          <th className="px-3 py-2 text-right font-sans text-[10px] font-semibold uppercase tracking-[0.14em] shadow-[inset_0_-1px_0_#cfcbbe]">Sem</th>
                          <th className="px-3 py-2 text-right font-sans text-[10px] font-semibold uppercase tracking-[0.14em] shadow-[inset_0_-1px_0_#cfcbbe]">Papers</th>
                          <th className="px-3 py-2 text-right font-sans text-[10px] font-semibold uppercase tracking-[0.14em] shadow-[inset_0_-1px_0_#cfcbbe]">SGPA</th>
                        </tr>
                      </thead>
                      <tbody>
                        {summary.sample.map((s) => (
                          <tr key={s.roll_number} className="border-b border-rule last:border-b-0">
                            <td className="px-3 py-1.5 font-mono text-[12px] text-ink">{s.roll_number}</td>
                            <td className="px-3 py-1.5 font-sans text-[12px] text-ink-2">{s.name}</td>
                            <td className="px-3 py-1.5 font-sans text-[12px] text-ink-3">{s.page_stream || s.page_programme_name || "—"}</td>
                            <td className="px-3 py-1.5 text-right font-mono text-[12px] text-ink-2">{s.page_semester_num || "—"}</td>
                            <td className="px-3 py-1.5 text-right font-mono text-[12px] text-ink-2">{(s.papers || []).length}</td>
                            <td className="px-3 py-1.5 text-right font-mono text-[12px] text-accent">{s.semester_sgpas?.[0]?.sgpa ?? "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}

            <div className="mt-6">
              <button
                disabled={!jsonOutput || pushing}
                onClick={handlePushToDb}
                className={BTN_PRIMARY}
              >
                {pushing ? "Publishing to database" : "Publish to database"}
              </button>
            </div>

            {(pushing || pushDone) && (
              <div className="mt-5">
                <div className="flex items-center gap-4">
                  <div className="h-2 w-full overflow-hidden rounded-[1px] bg-rule">
                    <div
                      className="h-full bg-accent transition-all duration-300"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                  <span className="shrink-0 font-mono text-xs tabular-nums text-ink">
                    {progress}%
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 font-sans text-[12px] text-ink-3">
                  <span>
                    <span className="font-mono tabular-nums text-ink-2">
                      {processed.toLocaleString()}
                    </span>{" "}
                    / {total.toLocaleString()} students{" "}
                    {pushDone ? "published" : "written"}
                    {pushStats ? (
                      <span className="text-ink-3">
                        {" "}· {(pushStats.results || 0).toLocaleString()} results ·{" "}
                        {(pushStats.cgpa_records || 0).toLocaleString()} CGPAs
                      </span>
                    ) : null}
                  </span>
                  {pushing && etaSec != null && etaSec > 0 && (
                    <span>~{fmtEta(etaSec)} remaining</span>
                  )}
                </div>
                {pushing && (
                  <p className="mt-2 font-sans text-[12px] text-ink-3">
                    Publishing in batches — keep this tab open until it finishes.
                  </p>
                )}
              </div>
            )}

            {pushDone && pushStats && (
              <div className="mt-6 border-t border-rule pt-4">
                <Eyebrow>Result</Eyebrow>
                <p className="mt-1 font-sans text-sm text-ink-2">
                  {pushStats.errors?.length ? (
                    <>
                      Published{" "}
                      <span className="font-mono text-ink">
                        {pushStats.students.toLocaleString()}
                      </span>{" "}
                      students with{" "}
                      <span className="font-mono text-fail">
                        {pushStats.errors.length}
                      </span>{" "}
                      issue(s).
                    </>
                  ) : (
                    <>
                      Published{" "}
                      <span className="font-mono text-ink">
                        {pushStats.students.toLocaleString()}
                      </span>{" "}
                      students,{" "}
                      <span className="font-mono text-ink">
                        {pushStats.results.toLocaleString()}
                      </span>{" "}
                      results and{" "}
                      <span className="font-mono text-ink">
                        {pushStats.cgpa_records.toLocaleString()}
                      </span>{" "}
                      CGPAs. <span className="font-medium text-accent">Done.</span>
                    </>
                  )}
                </p>
                {pushStats.errors?.length > 0 && (
                  <div className="mt-3">
                    <p className="font-sans text-[11px] font-medium uppercase tracking-[0.16em] text-fail">
                      Issues
                    </p>
                    <div className="mt-2 max-h-40 space-y-1 overflow-auto">
                      {pushStats.errors.slice(0, 20).map((err, i) => (
                        <p key={i} className="font-mono text-[12px] text-fail">
                          {err}
                        </p>
                      ))}
                      {pushStats.errors.length > 20 && (
                        <p className="font-mono text-[12px] text-ink-3">
                          …and {pushStats.errors.length - 20} more.
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
              </section>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
