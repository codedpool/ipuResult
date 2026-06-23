'use client';
import React, { useState, useRef, useLayoutEffect } from "react";

/* ── grade semantics ─────────────────────────────────────────────
   Distinction grades read in the examination-green accent, failing /
   absent results in muted oxblood, everything else in plain ink.     */
const DISTINCTION = new Set(["O", "A+"]);
const FAIL = new Set(["F", "RL", "A", "ABS", "CAN"]);
const ABSENT_WORDS = new Set(["ABSENT", "RESULT LATER", "CANCELLED", "DETAINED"]);

function gradeTone(grade) {
  const g = String(grade ?? "").trim().toUpperCase();
  if (!g || g === "-") return "muted";
  if (DISTINCTION.has(g)) return "distinction";
  if (FAIL.has(g) || ABSENT_WORDS.has(g)) return "fail";
  return "pass";
}

const GRADE_CLASS = {
  distinction: "text-accent",
  fail: "text-fail",
  pass: "text-ink",
  muted: "text-ink-3",
};

function fmtMark(v) {
  return v === null || v === undefined || v === "" ? "—" : v;
}

function fmtGpa(v) {
  if (v === null || v === undefined || v === "") return "—";
  const n = Number(v);
  return Number.isFinite(n) ? n.toFixed(2) : String(v);
}

/* small-caps label used throughout the record */
function Eyebrow({ children, className = "" }) {
  return (
    <span
      className={`font-sans text-[10.5px] font-medium uppercase tracking-[0.2em] text-ink-3 ${className}`}
    >
      {children}
    </span>
  );
}

export default function ResultViewer() {
  const [rollno, setRollno] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [notfound, setNotfound] = useState(false);
  const [error, setError] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    const roll = rollno.trim();
    if (!roll) return;
    setLoading(true);
    setNotfound(false);
    setError(false);
    setResult(null);
    setSubmitted(roll);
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
      setResult(data.student);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="bg-paper text-ink lg:h-dvh lg:overflow-hidden">
      <div className="mx-auto flex h-full w-full max-w-[96rem] flex-col px-6 py-6 sm:px-10 lg:py-6">
        {/* ── Masthead ─────────────────────────────────────────── */}
        <header className="shrink-0">
          <Eyebrow>Examination Record</Eyebrow>
          <h1 className="mt-1 font-display text-lg leading-tight text-ink sm:text-[1.45rem]">
            Guru Gobind Singh Indraprastha University
          </h1>
          <p className="mt-0.5 font-sans text-[12.5px] text-ink-2">
            Division of Examinations · Student Result Portal
          </p>
          {/* official double rule */}
          <div className="mt-2.5 h-px w-full bg-accent" />
          <div className="mt-[3px] h-px w-full bg-rule-2" />
        </header>

        {/* ── Lookup ───────────────────────────────────────────── */}
        <form onSubmit={handleSubmit} className="no-print mt-4 shrink-0">
          <label htmlFor="enrollment" className="block">
            <Eyebrow>Enrollment number</Eyebrow>
          </label>
          <div className="mt-1.5 flex max-w-xl items-stretch gap-3">
            <input
              id="enrollment"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={rollno}
              onChange={(e) => setRollno(e.target.value)}
              placeholder="e.g. 12120803123"
              required
              className="w-full border-0 border-b border-rule-2 bg-transparent py-2 font-mono text-base tracking-wide text-ink outline-none transition-colors placeholder:text-ink-3/60 focus:border-accent focus-visible:border-accent"
            />
            <button
              type="submit"
              disabled={loading}
              className="shrink-0 rounded-[2px] bg-accent px-5 py-2.5 font-sans text-[11px] font-medium uppercase tracking-[0.18em] text-paper transition-colors hover:bg-accent-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60"
            >
              {loading ? "Searching" : "View record"}
            </button>
          </div>
        </form>

        {/* ── States ───────────────────────────────────────────── */}
        {loading && (
          <div className="reveal mt-12" role="status" aria-live="polite">
            <Eyebrow>Retrieving record</Eyebrow>
            <div className="mt-3 h-px w-full overflow-hidden bg-rule">
              <div className="rule-scan h-px w-full bg-accent" />
            </div>
          </div>
        )}

        {notfound && (
          <section
            className="reveal mt-12 border-t border-rule pt-6"
            role="status"
            aria-live="polite"
          >
            <h2 className="font-display text-xl text-ink">No record found</h2>
            <p className="mt-1.5 max-w-prose font-sans text-sm leading-relaxed text-ink-2">
              We couldn&apos;t find a result for enrollment number{" "}
              <span className="font-mono text-ink">{submitted}</span>. Check the
              number and try again.
            </p>
          </section>
        )}

        {error && (
          <section
            className="reveal mt-12 border-t border-rule pt-6"
            role="alert"
          >
            <h2 className="font-display text-xl text-fail">
              Couldn&apos;t load the record
            </h2>
            <p className="mt-1.5 font-sans text-sm leading-relaxed text-ink-2">
              Something went wrong reaching the results service. Please try
              again in a moment.
            </p>
          </section>
        )}

        {result && (
          <ResultRecord
            key={result.roll_number}
            student={result}
            onReset={() => {
              setResult(null);
              setRollno("");
              setSubmitted("");
            }}
          />
        )}
      </div>
    </main>
  );
}

function groupBySemester(results) {
  const map = new Map();
  (results || []).forEach((r) => {
    const sem = r.examSession?.semester || "N/A";
    if (!map.has(sem)) map.set(sem, []);
    map.get(sem).push(r);
  });
  return [...map.entries()].sort((a, b) =>
    String(a[0]).localeCompare(String(b[0]), undefined, { numeric: true })
  );
}

function semLabel(sem) {
  const n = parseInt(sem, 10);
  return Number.isFinite(n) ? n : sem;
}

/* The official record — candidate details beside a tabbed set of semesters,
   so the page width is used and only one semester shows at a time. */
export function ResultRecord({ student, onReset }) {
  const semesters = groupBySemester(student.studentResults); // [[sem, marks], …]
  const [activeSem, setActiveSem] = useState(semesters[0]?.[0] ?? null);
  const tablistRef = useRef(null);

  const activeEntry = semesters.find(([s]) => s === activeSem) || semesters[0];
  const activeMarks = activeEntry ? activeEntry[1] : [];
  const activeSgpa = (student.sgpaHistory || []).find(
    (s) => s.semester === activeEntry?.[0]
  );
  const examName = activeMarks[0]?.examSession?.exam_name;

  function focusTab(index) {
    tablistRef.current?.querySelectorAll('[role="tab"]')[index]?.focus();
  }
  function onTabKeyDown(e) {
    const idx = semesters.findIndex(([s]) => s === activeEntry?.[0]);
    let next = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown")
      next = Math.min(semesters.length - 1, idx + 1);
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp")
      next = Math.max(0, idx - 1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = semesters.length - 1;
    if (next === null) return;
    e.preventDefault();
    setActiveSem(semesters[next][0]);
    focusTab(next);
  }

  return (
    <article className="reveal mt-5 grid grid-cols-1 gap-x-16 gap-y-6 lg:mt-5 lg:min-h-0 lg:flex-1 lg:grid-cols-[320px_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)]">
      {/* ── Candidate (sidebar) ──────────────────────────── */}
      <aside className="lg:h-full lg:min-h-0 lg:overflow-y-auto [scrollbar-width:thin]">
        <Eyebrow>Candidate</Eyebrow>
        <h2 className="mt-1.5 font-display text-[1.55rem] leading-tight text-ink">
          {student.name}
        </h2>
        <p className="mt-0.5 font-mono text-[13px] tracking-wide text-ink-2">
          {student.roll_number}
        </p>

        <dl className="mt-4">
          <Particular label="Programme" value={student.programme?.name} />
          <Particular label="College" value={student.college?.name} />
          <Particular label="Batch" value={student.batch?.year} mono />
          <Particular label="Student ID" value={student.sid} mono />
        </dl>

        {student.cgpa != null && (
          <div className="mt-4 flex items-end justify-between gap-4 border-t-2 border-accent pt-2.5">
            <div>
              <Eyebrow>Cumulative</Eyebrow>
              <p className="mt-0.5 font-display text-[15px] text-ink">
                Grade Point Average
              </p>
            </div>
            <p className="font-mono text-[1.75rem] leading-none text-accent">
              {fmtGpa(student.cgpa)}
            </p>
          </div>
        )}

        <div className="no-print mt-4 flex items-center gap-5">
          <button
            type="button"
            onClick={() => window.print()}
            className="font-sans text-[11px] font-medium uppercase tracking-[0.16em] text-accent underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Print record
          </button>
          {onReset && (
            <button
              type="button"
              onClick={onReset}
              className="font-sans text-[11px] font-medium uppercase tracking-[0.16em] text-ink-3 underline-offset-4 hover:text-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              New search
            </button>
          )}
        </div>
      </aside>

      {/* ── Results (tabbed by semester) ─────────────────── */}
      <div className="flex flex-col lg:h-full lg:min-h-0">
        {semesters.length === 0 ? (
          <p className="font-sans text-sm text-ink-3">
            No results are on record for this candidate yet.
          </p>
        ) : (
          <>
            {/* slidable tab strip */}
            <div
              ref={tablistRef}
              role="tablist"
              aria-label="Semesters"
              onKeyDown={onTabKeyDown}
              className="no-print -mb-px flex shrink-0 gap-1 overflow-x-auto border-b border-rule [scrollbar-width:thin]"
            >
              {semesters.map(([sem]) => {
                const selected = sem === activeEntry?.[0];
                return (
                  <button
                    key={sem}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => setActiveSem(sem)}
                    className={`shrink-0 whitespace-nowrap border-b-2 px-4 py-2.5 font-sans text-[12px] font-medium uppercase tracking-[0.14em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                      selected
                        ? "border-accent text-ink"
                        : "border-transparent text-ink-3 hover:text-ink"
                    }`}
                  >
                    Semester {semLabel(sem)}
                  </button>
                );
              })}
            </div>

            {/* active semester panel */}
            <div
              role="tabpanel"
              key={activeEntry?.[0]}
              className="tab-fade mt-4 lg:flex lg:min-h-0 lg:flex-1 lg:flex-col"
            >
              <div className="flex shrink-0 items-end justify-between gap-4 border-b-2 border-ink/85 pb-1.5">
                <div>
                  <Eyebrow>Statement of marks</Eyebrow>
                  <h3 className="mt-0.5 font-display text-xl leading-none text-ink">
                    Semester {semLabel(activeEntry?.[0])}
                  </h3>
                  {examName && (
                    <p className="mt-1 font-sans text-[12px] text-ink-3">
                      {examName}
                    </p>
                  )}
                </div>
                <div className="shrink-0 text-right">
                  <Eyebrow>SGPA</Eyebrow>
                  <p className="font-mono text-[1.6rem] leading-none text-accent">
                    {fmtGpa(activeSgpa?.sgpa)}
                  </p>
                  {activeSgpa?.total_credits != null && (
                    <p className="mt-0.5 font-sans text-[11px] text-ink-3">
                      {activeSgpa.total_credits} credits
                    </p>
                  )}
                </div>
              </div>

              <Marksheet rows={activeMarks} />
            </div>
          </>
        )}

        <p className="mt-4 shrink-0 border-t border-rule pt-3 font-sans text-[11px] leading-relaxed text-ink-3">
          This record is generated from declared results. In case of any
          discrepancy, the official statement of marks issued by the University
          shall prevail.
        </p>
      </div>
    </article>
  );
}

/* one candidate particular — small-caps label above a hairline-topped value */
function Particular({ label, value, mono = false }) {
  return (
    <div className="border-t border-rule py-2">
      <dt>
        <Eyebrow>{label}</Eyebrow>
      </dt>
      <dd
        className={`mt-0.5 text-[14px] leading-snug text-ink ${
          mono ? "font-mono tracking-wide" : "font-sans"
        }`}
      >
        {value || "—"}
      </dd>
    </div>
  );
}

/* A single ruled tabulation sheet. On large screens the rows auto-fit the
   available height (shrinking row height — and font, if needed) so a long
   semester stays on one screen without scrolling. */
function Marksheet({ rows }) {
  const wrapRef = useRef(null);
  const headRef = useRef(null);
  const [rowH, setRowH] = useState(null); // px on lg; null = natural (mobile)

  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    function fit() {
      if (window.innerWidth < 1024) {
        setRowH(null); // mobile keeps natural rows + normal page scroll
        return;
      }
      const avail = wrap.clientHeight;
      const head = headRef.current?.offsetHeight ?? 32;
      const n = Math.max(rows.length, 1);
      setRowH(Math.max(14, Math.min(34, Math.floor((avail - head) / n))));
    }
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(wrap);
    window.addEventListener("resize", fit);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, [rows]);

  const compact = rowH != null;
  const small = compact && rowH < 23;

  return (
    <div
      ref={wrapRef}
      className="overflow-x-auto lg:min-h-0 lg:flex-1 lg:overflow-y-auto"
    >
      <table className="w-full min-w-[34rem] border-collapse">
        <thead ref={headRef} className="sticky top-0 z-10 bg-paper">
          <tr className="text-ink-3">
            <Th className="text-left">Code</Th>
            <Th className="text-left">Paper</Th>
            <Th className="text-right">Cr</Th>
            <Th className="text-right">Int</Th>
            <Th className="text-right">Ext</Th>
            <Th className="text-right">Total</Th>
            <Th className="text-right">Grade</Th>
          </tr>
        </thead>
        <tbody
          className={`${compact ? "[&_td]:py-0 " : ""}${
            small ? "[&_td]:text-[11px]" : ""
          }`}
        >
          {rows.map((r) => {
            const tone = gradeTone(r.grade);
            return (
              <tr
                key={r.id}
                style={compact ? { height: rowH } : undefined}
                className="border-b border-rule last:border-b-0 transition-colors hover:bg-surface"
              >
                <Td className="text-left font-mono text-ink">
                  {r.paper?.code || "—"}
                </Td>
                <Td className="text-left font-sans text-ink-2">
                  {r.paper?.name && r.paper.name !== "-" ? r.paper.name : "—"}
                </Td>
                <Td className="text-right font-mono tabular-nums text-ink-2">
                  {fmtMark(r.paper?.credits)}
                </Td>
                <Td className="text-right font-mono tabular-nums text-ink-2">
                  {fmtMark(r.internal_marks)}
                </Td>
                <Td className="text-right font-mono tabular-nums text-ink-2">
                  {fmtMark(r.external_marks)}
                </Td>
                <Td className="text-right font-mono tabular-nums font-medium text-ink">
                  {fmtMark(r.total_marks)}
                </Td>
                <Td
                  className={`text-right font-mono font-medium ${GRADE_CLASS[tone]}`}
                >
                  {r.grade || "—"}
                </Td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Th({ children, className = "" }) {
  return (
    <th
      className={`bg-paper py-2 font-sans text-[10px] font-semibold uppercase tracking-[0.14em] shadow-[inset_0_-1px_0_#cfcbbe] ${className}`}
    >
      {children}
    </th>
  );
}

function Td({ children, className = "" }) {
  return <td className={`py-1.5 text-[13px] ${className}`}>{children}</td>;
}
