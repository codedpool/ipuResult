'use client';
import React, { useState, useEffect } from "react";
import { Select } from "@/components/ui/Select";

/* shared theme atoms (match the Examination Record look) */
const BTN_PRIMARY =
  "inline-flex items-center justify-center rounded-[2px] bg-accent px-5 py-2.5 font-sans text-[11px] font-medium uppercase tracking-[0.18em] text-paper transition-colors hover:bg-accent-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-50";
const BTN_OUTLINE =
  "inline-flex items-center justify-center rounded-[2px] border border-rule-2 bg-transparent px-4 py-2 font-sans text-[11px] font-medium uppercase tracking-[0.16em] text-ink transition-colors hover:border-accent hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-50";
const PANEL =
  "rounded-[2px] border border-rule-2 bg-surface p-4 font-mono text-[12px] leading-relaxed text-ink overflow-auto";

function Eyebrow({ children, className = "" }) {
  return (
    <span
      className={`font-sans text-[10.5px] font-medium uppercase tracking-[0.2em] text-ink-3 ${className}`}
    >
      {children}
    </span>
  );
}

export default function AdminUpload() {
  const [pdfFile, setPdfFile] = useState(null);
  const [parsing, setParsing] = useState(false);
  const [jsonOutput, setJsonOutput] = useState(null);
  const [error, setError] = useState(null);
  const [pushStats, setPushStats] = useState(null);
  const [pushing, setPushing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [pushDone, setPushDone] = useState(false);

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
    setPushing(true);
    setPushStats(null);
    setPushDone(false);
    setProgress(0);
    // simulate progress/fake progress bar ticks, real feedback upon completion
    const interval = setInterval(() => {
      setProgress(prev => {
        if (prev >= 90) return prev; // Cap at 90% until done
        return prev + 5;
      });
    }, 400); // Update every 400ms

    try {
      const res = await fetch('/api/push-to-db', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(jsonOutput)
      });
      const resp = await res.json();
      setProgress(100);
      setPushStats(resp.stats || { error: resp.error || "Unknown error" });
      setPushDone(true);
      if (resp.ok) {
        // Success message
        setTimeout(() => { alert('✅ Database push completed successfully!'); }, 250);
      } else {
        setTimeout(() => { alert('❌ Failed: ' + (resp.error || "Unknown error")); }, 250);
      }
    } catch (err) {
      setPushStats({ error: err.message || "Unknown error" });
      setTimeout(() => { alert('❌ Failed: ' + (err.message || "Unknown error")); }, 250);
    } finally {
      clearInterval(interval);
      setPushing(false);
    }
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
    <main className="min-h-dvh bg-paper text-ink">
      <div className="mx-auto max-w-[48rem] px-6 py-14 sm:px-8 md:py-20">
        {/* ── Masthead ─────────────────────────────────────────── */}
        <header>
          <Eyebrow>Examination Office · Administration</Eyebrow>
          <h1 className="mt-3 font-display text-[1.75rem] leading-[1.15] text-ink sm:text-4xl">
            Records Console
          </h1>
          <p className="mt-2 font-sans text-sm text-ink-2">
            Parse tabulation PDFs, publish declared results, and export by batch.
          </p>
          <div className="mt-5 h-px w-full bg-accent" />
          <div className="mt-[3px] h-px w-full bg-rule-2" />
        </header>

        {/* ── 01 · Upload & parse ──────────────────────────────── */}
        <section className="mt-10">
          <Eyebrow>01 — Source document</Eyebrow>
          <h2 className="mt-1 font-display text-xl text-ink">
            Upload a result PDF
          </h2>
          <form onSubmit={handleUpload} className="mt-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <input
                type="file"
                accept=".pdf,application/pdf"
                onChange={(e) => setPdfFile(e.target.files[0])}
                required
                className="w-full font-sans text-sm text-ink-2 file:mr-4 file:cursor-pointer file:rounded-[2px] file:border file:border-rule-2 file:bg-surface file:px-4 file:py-2 file:font-sans file:text-[11px] file:font-medium file:uppercase file:tracking-[0.16em] file:text-ink hover:file:border-accent hover:file:text-accent"
              />
              <button type="submit" disabled={parsing} className={`${BTN_PRIMARY} shrink-0`}>
                {parsing ? "Parsing" : "Upload & parse"}
              </button>
            </div>
          </form>
          {error && (
            <p className="mt-3 font-sans text-sm text-fail">{error}</p>
          )}
        </section>

        {/* ── 02 · Review & publish ────────────────────────────── */}
        {jsonOutput && (
          <section className="mt-12 border-t border-rule pt-10">
            <Eyebrow>02 — Review &amp; publish</Eyebrow>
            <h2 className="mt-1 font-display text-xl text-ink">Parsed records</h2>

            <div className="mt-4">
              <Eyebrow>Parsed JSON</Eyebrow>
              <pre className={`mt-2 max-h-96 ${PANEL}`}>
                {JSON.stringify(jsonOutput, null, 2)}
              </pre>
            </div>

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
                  <div className="h-1.5 w-full overflow-hidden rounded-[1px] bg-rule">
                    <div
                      className="h-full bg-accent transition-all duration-300"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-ink-3">
                    {progress}%
                  </span>
                </div>
                {pushing && (
                  <p className="mt-2 font-sans text-[13px] text-ink-3">
                    Processing records and writing to the database…
                  </p>
                )}
              </div>
            )}

            {pushStats && (
              <div className="mt-6">
                <Eyebrow>Push summary</Eyebrow>
                <pre className={`mt-2 max-h-64 ${PANEL}`}>
                  {JSON.stringify(pushStats, null, 2)}
                </pre>
                {pushStats.errors && pushStats.errors.length > 0 && (
                  <div className="mt-4 border-t border-fail/30 pt-3">
                    <p className="font-sans text-[11px] font-medium uppercase tracking-[0.16em] text-fail">
                      Errors
                    </p>
                    <div className="mt-2 space-y-1">
                      {pushStats.errors.slice(0, 10).map((err, i) => (
                        <p key={i} className="font-mono text-[12px] text-fail">
                          {err}
                        </p>
                      ))}
                      {pushStats.errors.length > 10 && (
                        <p className="font-mono text-[12px] text-ink-3">
                          …and {pushStats.errors.length - 10} more.
                        </p>
                      )}
                    </div>
                  </div>
                )}
                {pushDone && (
                  <p className="mt-4 font-sans text-sm font-medium text-accent">
                    Publish completed.
                  </p>
                )}
              </div>
            )}
          </section>
        )}

        {/* ── Export ───────────────────────────────────────────── */}
        <section className="mt-12 border-t border-rule pt-10">
          <Eyebrow>Export</Eyebrow>
          <h2 className="mt-1 font-display text-xl text-ink">Results to Excel</h2>

          <div className="mt-5">
            <label htmlFor="batch" className="block">
              <Eyebrow>Batch</Eyebrow>
            </label>
            <Select
              id="batch"
              className="mt-2 w-full max-w-xs"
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
                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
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
      </div>
    </main>
  );
}
