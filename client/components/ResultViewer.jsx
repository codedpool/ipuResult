'use client';
import React, { useState, useRef, useEffect } from "react";

/* ── grade semantics ─────────────────────────────────────────────
   Distinction grades read in the examination-green accent, failing /
   absent results in muted oxblood, everything else in plain ink.     */
const DISTINCTION = new Set(["O", "A+"]);
/* "A" is a passing grade (8 points), NOT Absent — keep it out of FAIL. */
const FAIL = new Set(["F", "RL", "ABS", "CAN"]);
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

const GRADE_POINTS = { O: 10, "A+": 9, A: 8, "B+": 7, B: 6, C: 5, P: 4, F: 0 };

function gradePoint(grade) {
  const normalized = String(grade ?? "").trim().toUpperCase();
  return Object.prototype.hasOwnProperty.call(GRADE_POINTS, normalized)
    ? GRADE_POINTS[normalized]
    : null;
}

function fmtMark(v) {
  return v === null || v === undefined || v === "" ? "—" : v;
}

function fmtGpa(v) {
  if (v === null || v === undefined || v === "") return "—";
  const n = Number(v);
  return Number.isFinite(n) ? n.toFixed(2) : String(v);
}

/* small-caps label used throughout the record */
export function Eyebrow({ children, className = "" }) {
  return (
    <span
      className={`font-sans text-[10.5px] font-medium uppercase tracking-[0.2em] text-ink-3 ${className}`}
    >
      {children}
    </span>
  );
}

/* the official masthead, shared by the student view and the admin editor */
export function Masthead({ className = "" }) {
  return (
    <header className={className}>
      <Eyebrow>Examination Record</Eyebrow>
      <h1 className="mt-1 font-display text-lg leading-tight text-ink sm:text-[1.45rem]">
        Guru Gobind Singh Indraprastha University
      </h1>
      <p className="mt-0.5 font-sans text-[12.5px] text-ink-2">
        Division of Examinations · Student Result Portal
      </p>
      <div className="mt-2.5 h-px w-full bg-accent" />
      <div className="mt-[3px] h-px w-full bg-rule-2" />
    </header>
  );
}

const EDIT_INPUT =
  "w-full rounded-[2px] border border-rule-2 bg-paper px-2 py-1 font-mono text-[13px] text-ink outline-none transition-colors focus:border-accent";

/* confirm-gated commit row — admin must type "confirm" to save */
function ConfirmRow({ onConfirm, onCancel, busy, disabled }) {
  const [text, setText] = useState("");
  const ok = text.trim().toLowerCase() === "confirm";
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="type confirm"
        autoComplete="off"
        className="w-[8.5rem] rounded-[2px] border border-rule-2 bg-paper px-2 py-1 font-sans text-[12px] text-ink outline-none focus:border-accent"
      />
      <button
        type="button"
        disabled={!ok || busy || disabled}
        onClick={onConfirm}
        className="rounded-[2px] bg-accent px-2.5 py-1 font-sans text-[10px] font-medium uppercase tracking-[0.14em] text-paper transition-colors hover:bg-accent-2 disabled:opacity-50"
      >
        {busy ? "Saving" : "Save"}
      </button>
      <button
        type="button"
        onClick={onCancel}
        className="rounded-[2px] px-2 py-1 font-sans text-[10px] font-medium uppercase tracking-[0.14em] text-ink-3 hover:text-ink"
      >
        Cancel
      </button>
    </div>
  );
}

/* small "Edit" affordance shown next to editable fields in edit mode */
function EditBtn({ onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="shrink-0 font-sans text-[10px] font-medium uppercase tracking-[0.14em] text-accent opacity-70 transition-opacity hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      Edit
    </button>
  );
}

function Fld({ label, value, onChange, upper }) {
  return (
    <label className="block">
      <Eyebrow>{label}</Eyebrow>
      <input
        className={`${EDIT_INPUT} mt-1 ${upper ? "uppercase" : ""}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete="off"
      />
    </label>
  );
}

/* A floating editor — a fixed overlay so it never shifts the page layout
   (the record underneath keeps its no-scroll, viewport-fit appearance). */
function EditDialog({ dialog, onClose, onStudent, onResult }) {
  const isResult = dialog.kind === "result";
  const r = dialog.result;
  const [val, setVal] = useState(dialog.value ?? "");
  const [internal, setInternal] = useState(isResult ? r.internal_marks ?? "" : "");
  const [external, setExternal] = useState(isResult ? r.external_marks ?? "" : "");
  const [total, setTotal] = useState(isResult ? r.total_marks ?? "" : "");
  const [grade, setGrade] = useState(isResult ? r.grade ?? "" : "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  useEffect(() => {
    function onKey(e) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function reDerive(intl, extl) {
    if (intl === "" && extl === "") return;
    const t = (intl === "" ? 0 : Number(intl)) + (extl === "" ? 0 : Number(extl));
    setTotal(t);
    setGrade(deriveGrade(t));
  }

  async function save() {
    setBusy(true);
    setErr(null);
    const res = isResult
      ? await onResult(r.id, {
          internal_marks: internal,
          external_marks: external,
          total_marks: total,
          grade,
        })
      : await onStudent(dialog.field, val);
    setBusy(false);
    if (res?.error) setErr(res.error);
    else onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="absolute inset-0 bg-ink/25" onClick={onClose} />
      <div className="relative w-full max-w-md rounded-[3px] border border-rule-2 bg-paper p-6 shadow-[0_20px_60px_-20px_rgba(27,26,22,0.5)]">
        <Eyebrow>{isResult ? "Edit marks" : `Edit ${dialog.label.toLowerCase()}`}</Eyebrow>
        <h3 className="mt-1 font-display text-lg leading-tight text-ink">
          {isResult
            ? `${r.paper?.code}${r.paper?.name && r.paper.name !== "-" ? " · " + r.paper.name : ""}`
            : dialog.label}
        </h3>

        <div className="mt-4">
          {isResult ? (
            <div className="grid grid-cols-2 gap-3">
              <Fld label="Internal" value={internal} onChange={(v) => { setInternal(v); reDerive(v, external); }} />
              <Fld label="External" value={external} onChange={(v) => { setExternal(v); reDerive(internal, v); }} />
              <Fld label="Total" value={total} onChange={setTotal} />
              <Fld label="Grade" value={grade} onChange={setGrade} upper />
            </div>
          ) : (
            dialog.currentStatus ? (
              <select
                autoFocus
                value={val || ""}
                onChange={(e) => setVal(e.target.value)}
                className={`${EDIT_INPUT} font-sans`}
              >
                <option value="" disabled>Select current status</option>
                <option value="regular">Regular student</option>
                <option value="not_promoted">Not promoted</option>
              </select>
            ) : (
              <input
                autoFocus
                value={val}
                onChange={(e) => setVal(e.target.value)}
                autoComplete="off"
                className={`${EDIT_INPUT} ${dialog.mono ? "" : "font-sans"}`}
              />
            )
          )}
        </div>

        {isResult && (
          <p className="mt-2 font-sans text-[11px] text-ink-3">
            Total &amp; grade auto-fill from internal + external — override if
            needed. Saving recomputes this semester&apos;s SGPA and the CGPA.
          </p>
        )}
        {isResult && r.attempts?.length > 1 && (
          <div className="mt-4 border-t border-rule pt-3">
            <Eyebrow>Previous attempts</Eyebrow>
            <AttemptList attempts={r.attempts.slice(1)} />
          </div>
        )}
        {err && <p className="mt-2 font-sans text-[12px] text-fail">{err}</p>}
        <ConfirmRow
          busy={busy}
          disabled={!isResult && val === (dialog.value ?? "")}
          onConfirm={save}
          onCancel={onClose}
        />
      </div>
    </div>
  );
}

/* A read-only list of a paper's attempts, newest first — used by the history
   drill-down (and shown beneath the editor so admins see prior attempts too). */
function AttemptList({ attempts, markLatest = false }) {
  return (
    <ol className="mt-2 space-y-2">
      {attempts.map((a, i) => (
        <li
          key={a.id}
          className="rounded-[2px] border border-rule-2 bg-surface px-3 py-2"
        >
          <div className="flex items-center justify-between gap-3">
            <span className="font-sans text-[12px] text-ink-2">
              <span className="font-mono text-ink-3">{a.paper?.code || "—"}</span>
              {" · "}
              {a.examSession?.exam_name || "—"}
            </span>
            <span
              className={`font-mono text-[13px] font-medium ${GRADE_CLASS[gradeTone(a.grade)]}`}
            >
              {a.grade || "—"}
            </span>
          </div>
          <div className="mt-1 flex items-center gap-4 font-mono text-[11px] tabular-nums text-ink-3">
            <span>Int {fmtMark(a.internal_marks)}</span>
            <span>Ext {fmtMark(a.external_marks)}</span>
            <span>Total {fmtMark(a.total_marks)}</span>
            {markLatest && i === 0 && (
              <span className="ml-auto font-sans text-[10px] uppercase tracking-[0.14em] text-accent">
                Latest
              </span>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

/* Floating attempt-history for one paper — the statement shows the latest
   result; this reveals every attempt behind it (backlogs, reappears). */
function HistoryDialog({ result, onClose }) {
  const r = result;
  useEffect(() => {
    function onKey(e) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="absolute inset-0 bg-ink/25" onClick={onClose} />
      <div className="relative w-full max-w-md rounded-[3px] border border-rule-2 bg-paper p-6 shadow-[0_20px_60px_-20px_rgba(27,26,22,0.5)]">
        <Eyebrow>Attempt history</Eyebrow>
        <h3 className="mt-1 font-display text-lg leading-tight text-ink">
          {r.paper?.code}
          {r.paper?.name && r.paper.name !== "-" ? ` · ${r.paper.name}` : ""}
        </h3>
        <p className="mt-1 font-sans text-[12px] text-ink-3">
          {r.attempts.length} attempts — the statement shows the latest result.
        </p>
        <AttemptList attempts={r.attempts} markLatest />
        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-[2px] px-3 py-1.5 font-sans text-[11px] font-medium uppercase tracking-[0.16em] text-ink-3 hover:text-ink"
          >
            Close
          </button>
        </div>
      </div>
    </div>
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
    <main className="min-h-dvh bg-paper text-ink">
      <div className="mx-auto flex h-full w-full max-w-[96rem] flex-col px-6 py-6 sm:px-10 lg:py-6">
        <Masthead className="shrink-0" />

        <nav className="no-print mt-2.5 flex shrink-0 gap-6">
          <a href="/stats" className="font-sans text-[11px] font-medium uppercase tracking-[0.16em] text-accent underline-offset-4 hover:underline">
            Batch statistics →
          </a>
          <a href="/simulator" className="font-sans text-[11px] font-medium uppercase tracking-[0.16em] text-accent underline-offset-4 hover:underline">
            CGPA simulator →
          </a>
        </nav>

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

/* Canonical semester number — bare digits, no leading zero ("01" -> "1").
   The same semester can be filed under "01" or "1" depending on which exam
   declaration / PDF layout it came from; coalesce them into one. */
function normSem(value) {
  const m = String(value ?? "").match(/\d+/);
  return m ? String(parseInt(m[0], 10)) : String(value ?? "");
}

/* ── attempt recency ─────────────────────────────────────────────
   A paper can be attempted more than once (a backlog cleared in a later
   reappear sitting). We order attempts newest-first and show the latest. */
const MONTHS = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

/* A comparable year-month for an attempt. The exam NAME carries the real
   sitting ("June, 2024" / "May, 2025"); `result_date` is only the ingest
   timestamp (a 2024 sheet can be parsed in 2026), so it's a last resort. */
function attemptYearMonth(r) {
  const es = r.examSession || {};
  const name = String(es.exam_name || "").toLowerCase();
  const y = name.match(/20\d{2}/);
  if (y) {
    const m = name.match(/jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec/);
    return parseInt(y[0], 10) * 12 + (m ? MONTHS[m[0]] : 0);
  }
  if (es.result_date) {
    const d = new Date(es.result_date);
    if (!Number.isNaN(d.getTime())) return d.getFullYear() * 12 + d.getMonth();
  }
  return -1;
}

/* newest attempt first */
function compareAttempts(a, b) {
  const ym = attemptYearMonth(b) - attemptYearMonth(a);
  if (ym) return ym;
  const ta = a.inserted_at ? Date.parse(a.inserted_at) : 0;
  const tb = b.inserted_at ? Date.parse(b.inserted_at) : 0;
  if (tb !== ta) return tb - ta;
  return (b.id || 0) - (a.id || 0);
}

/* The session name identifies the sitting; append its declared type when the
   parser stored it separately (for example, "December 2025 · Reappear"). */
function examLabel(r) {
  const es = r.examSession || {};
  const name = String(es.exam_name || "").trim();
  const type = String(es.examination_type || "").trim();
  if (!type || name.toLowerCase().includes(type.toLowerCase())) return name || "—";
  return name ? `${name} · ${type}` : type;
}

/* IPU prints one subject under several codes — a scheme code ("ES157", "BS103")
   and a college/numeric code ("031157", "031103"). Two signals identify the
   same subject: the trailing 3-digit subject number (157 = Engineering Graphics)
   and the subject name. Credits must agree too, so a 3-credit theory paper never
   merges with a 1-credit lab that happens to share a name (e.g. APPLIED CHEMISTRY). */
function subjectName(r) {
  const n = String(r.paper?.name || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return n && n !== "-" ? n : null;
}
function subjectNum(r) {
  const m = String(r.paper?.code || "").match(/(\d{3,})$/);
  return m ? m[1].slice(-3) : null;
}
function sameSubject(a, b) {
  if ((a.paper?.credits ?? null) !== (b.paper?.credits ?? null)) return false;
  const na = subjectName(a), nb = subjectName(b);
  if (na && na === nb) return true;
  const ta = subjectNum(a), tb = subjectNum(b);
  return !!ta && ta === tb;
}

/* Collapse a semester's rows to one row per subject — the latest attempt — with
   every attempt (newest-first) kept on `attempts` for the history drill-down.
   Rows are clustered by `sameSubject` so code aliases merge into one paper. */
function collapseAttempts(rows) {
  const parent = rows.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < rows.length; i++)
    for (let j = i + 1; j < rows.length; j++)
      if (sameSubject(rows[i], rows[j])) parent[find(i)] = find(j);

  const groups = new Map();
  rows.forEach((r, i) => {
    const g = find(i);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(r);
  });

  const out = [];
  for (const attempts of groups.values()) {
    attempts.sort(compareAttempts);
    out.push({ ...attempts[0], attempts });
  }
  return out.sort((a, b) =>
    String(a.paper?.code || "").localeCompare(
      String(b.paper?.code || ""), undefined, { numeric: true }
    )
  );
}

/* Every distinct exam a candidate sat for this semester, oldest first — the
   main sitting and any reappears — so backlog students show their full history. */
function semesterExams(rows) {
  const seen = new Map(); // exam_name -> year-month
  for (const r of rows) {
    for (const a of r.attempts || [r]) {
      const name = examLabel(a);
      if (name && !seen.has(name)) seen.set(name, attemptYearMonth(a));
    }
  }
  return [...seen.entries()].sort((a, b) => a[1] - b[1]).map(([n]) => n);
}

function groupBySemester(results) {
  const map = new Map();
  (results || []).forEach((r) => {
    const sem = normSem(r.examSession?.semester || "N/A");
    if (!map.has(sem)) map.set(sem, []);
    map.get(sem).push(r);
  });
  return [...map.entries()]
    .map(([sem, rows]) => [sem, collapseAttempts(rows)])
    .sort((a, b) =>
      String(a[0]).localeCompare(String(b[0]), undefined, { numeric: true })
    );
}

function semLabel(sem) {
  const n = parseInt(sem, 10);
  return Number.isFinite(n) ? n : sem;
}

const ALL_TAB = "__all__";

/* The official record — candidate details beside a tabbed set of semesters,
   so the page width is used and only one semester shows at a time. The first
   tab ("All") summarises every semester; the rest each show one statement. */
export function ResultRecord({ student, onReset, edit }) {
  const semesters = groupBySemester(student.studentResults); // [[sem, marks], …]
  const [activeSem, setActiveSem] = useState(ALL_TAB);
  const [dialog, setDialog] = useState(null);
  const tablistRef = useRef(null);

  const sgpaFor = (sem) => {
    const matches = (student.sgpaHistory || []).filter(
      (s) => normSem(s.semester) === sem
    );
    if (matches.length <= 1) return matches[0];
    // same semester declared more than once — show the most complete record
    return matches.reduce((a, b) =>
      (b.total_credits || 0) > (a.total_credits || 0) ? b : a
    );
  };

  const tabKeys = [ALL_TAB, ...semesters.map(([s]) => s)];
  const isAll = activeSem === ALL_TAB || !semesters.some(([s]) => s === activeSem);

  const activeEntry = isAll ? null : semesters.find(([s]) => s === activeSem);
  const activeMarks = activeEntry ? activeEntry[1] : [];
  const activeSgpa = activeEntry ? sgpaFor(activeEntry[0]) : null;

  function focusTab(index) {
    tablistRef.current?.querySelectorAll('[role="tab"]')[index]?.focus();
  }
  function onTabKeyDown(e) {
    const idx = tabKeys.indexOf(isAll ? ALL_TAB : activeEntry[0]);
    let next = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown")
      next = Math.min(tabKeys.length - 1, idx + 1);
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp")
      next = Math.max(0, idx - 1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabKeys.length - 1;
    if (next === null) return;
    e.preventDefault();
    setActiveSem(tabKeys[next]);
    focusTab(next);
  }

  return (
    <article className="reveal mt-5 grid grid-cols-1 gap-x-16 gap-y-6 lg:mt-5 lg:grid-cols-[320px_minmax(0,1fr)]">
      {/* ── Candidate (sidebar) ──────────────────────────── */}
      <aside>
        <Eyebrow>Candidate</Eyebrow>
        <div className="mt-1.5 flex items-start gap-2">
          <h2 className="font-display text-[1.55rem] leading-tight text-ink">
            {student.name}
          </h2>
          {edit && (
            <EditBtn
              onClick={() =>
                setDialog({ kind: "student", field: "name", label: "Name", value: student.name })
              }
            />
          )}
        </div>
        <div className="mt-0.5 flex items-center gap-2">
          <p className="font-mono text-[13px] tracking-wide text-ink-2">
            {student.roll_number}
          </p>
          {edit && (
            <EditBtn
              onClick={() =>
                setDialog({ kind: "student", field: "roll_number", label: "Enrollment", value: student.roll_number, mono: true })
              }
            />
          )}
        </div>

        <dl className="mt-4">
          <Particular label="Programme" value={student.programme?.name} />
          <Particular label="College" value={student.college?.name} />
          <Particular label="Batch" value={student.batch?.year} mono />
          <Particular
            label="Current status"
            value={
              student.current_status === "regular"
                ? "Regular student"
                : student.current_status === "not_promoted"
                  ? "Not promoted"
                  : undefined
            }
            onEdit={
              edit
                ? () => setDialog({
                    kind: "student",
                    field: "current_status",
                    label: "Current status",
                    value: student.current_status || "",
                    currentStatus: true,
                  })
                : undefined
            }
          />
          {student.current_status === "not_promoted" && (
            <Particular
              label="Current class / cohort"
              value={student.current_batch?.year || "Not assigned"}
              mono
              onEdit={
                edit
                  ? () => setDialog({
                      kind: "student",
                      field: "current_batch",
                      label: "Current class / cohort",
                      value: student.current_batch?.year || "",
                      mono: true,
                    })
                  : undefined
              }
            />
          )}
          <Particular
            label="Student ID"
            value={student.sid}
            mono
            onEdit={
              edit
                ? () =>
                    setDialog({ kind: "student", field: "sid", label: "Student ID", value: student.sid, mono: true })
                : undefined
            }
          />
        </dl>

        <div className="no-print mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
          {!isAll && (
            <a
              href={`/api/result/${encodeURIComponent(student.roll_number)}/marksheet/${encodeURIComponent(activeEntry[0])}`}
              className="font-sans text-[11px] font-medium uppercase tracking-[0.16em] text-accent underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Download semester PDF
            </a>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="font-sans text-[11px] font-medium uppercase tracking-[0.16em] text-accent underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {isAll ? "Print full record" : `Print semester ${semLabel(activeSem)}`}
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
      <div>
        {student.cgpa != null && (
          <div className="mb-3 flex justify-end border-b-2 border-accent pb-2.5">
            <div className="text-right">
              <Eyebrow>CGPA</Eyebrow>
              <p className="mt-0.5 font-mono text-[1.9rem] leading-none text-accent">
                {fmtGpa(student.cgpa)}
              </p>
            </div>
          </div>
        )}

        {semesters.length === 0 ? (
          <p className="font-sans text-sm text-ink-3">
            No results are on record for this candidate yet.
          </p>
        ) : (
          <>
            {/* slidable tab strip — "All" first, then each semester */}
            <div
              ref={tablistRef}
              role="tablist"
              aria-label="Semesters"
              onKeyDown={onTabKeyDown}
              className="no-print -mb-px flex shrink-0 gap-1 overflow-x-auto border-b border-rule [scrollbar-width:thin]"
            >
              {tabKeys.map((key) => {
                const selected = key === (isAll ? ALL_TAB : activeEntry[0]);
                return (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => setActiveSem(key)}
                    className={`shrink-0 whitespace-nowrap border-b-2 px-4 py-2.5 font-sans text-[12px] font-medium uppercase tracking-[0.14em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                      selected
                        ? "border-accent text-ink"
                        : "border-transparent text-ink-3 hover:text-ink"
                    }`}
                  >
                    {key === ALL_TAB ? "All" : `Semester ${semLabel(key)}`}
                  </button>
                );
              })}
            </div>

            {isAll ? (
              <>
                {/* on screen: a per-semester summary */}
                <div
                  role="tabpanel"
                  key="all"
                  className="tab-fade mt-4 print:hidden"
                >
                  <div className="flex shrink-0 items-end justify-between gap-4 border-b-2 border-ink/85 pb-1.5">
                    <div>
                      <Eyebrow>Academic summary</Eyebrow>
                      <h3 className="mt-0.5 font-display text-xl leading-none text-ink">
                        All semesters
                      </h3>
                    </div>
                    <div className="shrink-0 text-right">
                      <Eyebrow>Semesters</Eyebrow>
                      <p className="font-mono text-[1.6rem] leading-none text-ink">
                        {semesters.length}
                      </p>
                    </div>
                  </div>

                  <OverviewTable
                    semesters={semesters}
                    sgpaFor={sgpaFor}
                    onPick={setActiveSem}
                  />
                </div>

                {/* on print: the entire result, every semester in full */}
                <div className="hidden print:block">
                  {semesters.map(([sem, marks]) => (
                    <SemesterPrintBlock
                      key={sem}
                      sem={sem}
                      rows={marks}
                      sgpa={sgpaFor(sem)}
                    />
                  ))}
                </div>
              </>
            ) : (
              /* active semester panel */
              <div
                role="tabpanel"
                key={activeEntry[0]}
                className="tab-fade mt-4"
              >
                <div className="flex shrink-0 items-end justify-between gap-4 border-b-2 border-ink/85 pb-1.5">
                  <div>
                    <Eyebrow>Statement of marks</Eyebrow>
                    <h3 className="mt-0.5 font-display text-xl leading-none text-ink">
                      Semester {semLabel(activeEntry[0])}
                    </h3>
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

                <Marksheet
                  rows={activeMarks}
                  rowClickable={
                    edit ? () => true : (r) => (r.attempts?.length || 0) > 1
                  }
                  onRowClick={
                    edit
                      ? (r) => setDialog({ kind: "result", result: r })
                      : (r) => setDialog({ kind: "history", result: r })
                  }
                />
              </div>
            )}
          </>
        )}

        <p className="mt-4 shrink-0 border-t border-rule pt-3 font-sans text-[11px] leading-relaxed text-ink-3">
          This record is generated from declared results. In case of any
          discrepancy, the official statement of marks issued by the University
          shall prevail.
        </p>
      </div>

      {dialog?.kind === "history" && (
        <HistoryDialog result={dialog.result} onClose={() => setDialog(null)} />
      )}
      {dialog && dialog.kind !== "history" && (
        <EditDialog
          dialog={dialog}
          onClose={() => setDialog(null)}
          onStudent={edit.onStudent}
          onResult={edit.onResult}
        />
      )}
    </article>
  );
}

/* one candidate particular — small-caps label above a hairline-topped value.
   When `onEdit` is given it shows an Edit affordance that opens the editor. */
function Particular({ label, value, mono = false, onEdit }) {
  return (
    <div className="border-t border-rule py-2">
      <dt className="flex items-center justify-between gap-2">
        <Eyebrow>{label}</Eyebrow>
        {onEdit && <EditBtn onClick={onEdit} />}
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

/* The "All" tab — one summary line per semester. Each row is a shortcut into
   that semester's full statement. Lives in a scroll-safe container so it keeps
   the page's no-scroll, viewport-fit feel even with many semesters. */
function OverviewTable({ semesters, sgpaFor, onPick }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[34rem] border-collapse">
        <thead className="sticky top-0 z-10 bg-paper">
          <tr className="text-ink-3">
            <Th className="text-left">Sem</Th>
            <Th className="text-left">Examination</Th>
            <Th className="text-right">Papers</Th>
            <Th className="text-right">Credits</Th>
            <Th className="text-right">SGPA</Th>
          </tr>
        </thead>
        <tbody>
          {semesters.map(([sem, marks]) => {
            const sg = sgpaFor(sem);
            const exams = semesterExams(marks);
            return (
              <tr
                key={sem}
                onClick={() => onPick(sem)}
                className="cursor-pointer border-b border-rule last:border-b-0 align-top transition-colors hover:bg-surface"
              >
                <Td className="text-left font-mono font-medium text-ink">
                  {semLabel(sem)}
                </Td>
                <Td className="text-left font-sans text-ink-2">
                  {exams.length === 0 ? (
                    "—"
                  ) : exams.length === 1 ? (
                    exams[0]
                  ) : (
                    <span className="flex flex-col gap-0.5">
                      {exams.map((e, i) => (
                        <span
                          key={e}
                          className={i === exams.length - 1 ? "text-ink-2" : "text-ink-3"}
                        >
                          {e}
                        </span>
                      ))}
                    </span>
                  )}
                </Td>
                <Td className="text-right font-mono tabular-nums text-ink-2">
                  {marks.length}
                </Td>
                <Td className="text-right font-mono tabular-nums text-ink-2">
                  {fmtMark(sg?.total_credits)}
                </Td>
                <Td className="text-right font-mono tabular-nums font-medium text-accent">
                  {fmtGpa(sg?.sgpa)}
                </Td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/* A full statement of marks for one semester, laid out for print (natural rows,
   no auto-fit). Used to print every semester when the "All" tab is active. */
function SemesterPrintBlock({ sem, rows, sgpa }) {
  return (
    <section className="mt-6 break-inside-avoid first:mt-0">
      <div className="flex items-end justify-between gap-4 border-b-2 border-ink/85 pb-1.5">
        <div>
          <Eyebrow>Statement of marks</Eyebrow>
          <h3 className="mt-0.5 font-display text-xl leading-none text-ink">
            Semester {semLabel(sem)}
          </h3>
        </div>
        <div className="shrink-0 text-right">
          <Eyebrow>SGPA</Eyebrow>
          <p className="font-mono text-[1.6rem] leading-none text-accent">
            {fmtGpa(sgpa?.sgpa)}
          </p>
          {sgpa?.total_credits != null && (
            <p className="mt-0.5 font-sans text-[11px] text-ink-3">
              {sgpa.total_credits} credits
            </p>
          )}
        </div>
      </div>
      <table className="mt-2 w-full border-collapse">
        <thead>
          <tr className="text-ink-3">
            <Th className="text-left">Code</Th>
            <Th className="text-left">Paper</Th>
            <Th className="text-left">Examination</Th>
            <Th>Cr</Th>
            <Th>Int</Th>
            <Th>Ext</Th>
            <Th>Total</Th>
            <Th className="text-left">Grade</Th>
            <Th className="text-left">Point</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-rule last:border-b-0">
              <MarkCells r={r} />
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function deriveGrade(total) {
  if (total === "" || total == null) return "";
  const t = Number(total);
  if (!Number.isFinite(t)) return "";
  if (t >= 90) return "O";
  if (t >= 75) return "A+";
  if (t >= 65) return "A";
  if (t >= 55) return "B+";
  if (t >= 50) return "B";
  if (t >= 45) return "C";
  if (t >= 40) return "P";
  return "F";
}

/* The ledger cells for one paper — shared by the read-only and editable rows. */
function MarkCells({ r }) {
  const tone = gradeTone(r.grade);
  return (
    <>
      <Td className="text-left font-mono text-ink">
        {r.paper?.code || "—"}
        {r.attempts?.length > 1 && (
          <span
            className="ml-1.5 inline-flex items-center font-sans text-[10px] font-semibold text-accent"
            title={`${r.attempts.length} attempts — click this row to view history`}
          >
            ↻ {r.attempts.length}
          </span>
        )}
      </Td>
      <Td className="text-left font-sans text-ink-2">
        {r.paper?.name && r.paper.name !== "-" ? r.paper.name : "—"}
      </Td>
      <Td className="text-left font-sans text-ink-2">
        {examLabel(r)}
      </Td>
      <Td className="text-center font-mono tabular-nums text-ink-2">
        {fmtMark(r.paper?.credits)}
      </Td>
      <Td className="text-center font-mono tabular-nums text-ink-2">
        {fmtMark(r.internal_marks)}
      </Td>
      <Td className="text-center font-mono tabular-nums text-ink-2">
        {fmtMark(r.external_marks)}
      </Td>
      <Td className="text-center font-mono tabular-nums font-medium text-ink">
        {fmtMark(r.total_marks)}
      </Td>
      <Td className={`text-left font-mono font-medium ${GRADE_CLASS[tone]}`}>
        {r.grade || "—"}
      </Td>
      <Td className="text-left font-mono tabular-nums font-medium text-ink">
        {gradePoint(r.grade) ?? "—"}
      </Td>
    </>
  );
}

/* A single ruled tabulation sheet whose rows auto-fit the available height so a
   long semester stays on one screen without scrolling — in both views. In edit
   mode each row is clickable and opens the floating editor (no layout change). */
function Marksheet({ rows, onRowClick, rowClickable }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[44rem] border-collapse">
        <thead className="bg-paper">
          <tr className="text-ink-3">
            <Th className="text-left">Code</Th>
            <Th className="text-left">Paper</Th>
            <Th className="text-left">Examination</Th>
            <Th>Cr</Th>
            <Th>Int</Th>
            <Th>Ext</Th>
            <Th>Total</Th>
            <Th className="text-left">Grade</Th>
            <Th className="text-left">Point</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const clickable = rowClickable ? rowClickable(r) : false;
            return (
              <tr
                key={r.id}
                onClick={clickable ? () => onRowClick(r) : undefined}
                className={`border-b border-rule last:border-b-0 transition-colors hover:bg-surface ${
                  clickable ? "cursor-pointer" : ""
                }`}
              >
                <MarkCells r={r} />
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
      className={`border-r border-rule-2 bg-paper px-2 py-2 font-sans text-[10px] font-semibold uppercase tracking-[0.14em] shadow-[inset_0_-1px_0_#cfcbbe] ${className}`}
    >
      {children}
    </th>
  );
}

function Td({ children, className = "" }) {
  return <td className={`border-r border-rule-2 px-2 py-1.5 text-[13px] ${className}`}>{children}</td>;
}
