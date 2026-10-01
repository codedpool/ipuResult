'use client';
import React, { useEffect, useState } from "react";
import { Masthead, ResultRecord, Eyebrow } from "./ResultViewer";

export default function AdminEdit({ onBack }) {
  const [rollno, setRollno] = useState("");
  const [student, setStudent] = useState(null);
  const [loading, setLoading] = useState(false);
  const [notfound, setNotfound] = useState(false);
  const [error, setError] = useState(false);
  const [flash, setFlash] = useState(null);
  const [previousRoll, setPreviousRoll] = useState("");
  const [mapConfirm, setMapConfirm] = useState("");
  const [mapError, setMapError] = useState(null);
  const [mapping, setMapping] = useState(false);
  const [resultOptions, setResultOptions] = useState({ papers: [], exam_sessions: [] });
  const [newResult, setNewResult] = useState({
    paper_id: "", exam_session_id: "", internal_marks: "",
    external_marks: "", total_marks: "", grade: "",
  });
  const [addError, setAddError] = useState(null);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    if (!student?.roll_number) {
      setResultOptions({ papers: [], exam_sessions: [] });
      return;
    }
    fetch(`/api/admin/result-options/${encodeURIComponent(student.roll_number)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || data.error || "Could not load result options");
        setResultOptions(data);
      })
      .catch((e) => setAddError(e.message));
  }, [student?.roll_number]);

  async function handleSearch(e) {
    e.preventDefault();
    const roll = rollno.trim();
    if (!roll) return;
    setLoading(true);
    setNotfound(false);
    setError(false);
    setAddError(null);
    setStudent(null);
    setFlash(null);
    setPreviousRoll("");
    setMapConfirm("");
    setMapError(null);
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

  async function handleMapRoll(e) {
    e.preventDefault();
    if (mapConfirm.trim().toLowerCase() !== "confirm") return;
    setMapping(true);
    setMapError(null);
    const result = await postEdit(
      {
        op: "map_roll",
        old_roll_number: previousRoll,
        new_roll_number: student.roll_number,
      },
      `Mapped ${previousRoll} to ${student.roll_number}.`
    );
    if (result.error) setMapError(result.error);
    else {
      setPreviousRoll("");
      setMapConfirm("");
    }
    setMapping(false);
  }

  async function handleAddResult(e) {
    e.preventDefault();
    setAdding(true);
    setAddError(null);
    try {
      const payload = {
        ...newResult,
        roll_number: student.roll_number,
        paper_id: Number(newResult.paper_id),
        exam_session_id: Number(newResult.exam_session_id),
        internal_marks: newResult.internal_marks === "" ? null : Number(newResult.internal_marks),
        external_marks: newResult.external_marks === "" ? null : Number(newResult.external_marks),
        total_marks: newResult.total_marks === "" ? null : Number(newResult.total_marks),
      };
      const res = await fetch("/api/admin/add-result", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || data.detail || "Could not add result");
      setStudent(data.student);
      setFlash("Result added · SGPA and CGPA recomputed.");
      setNewResult({
        paper_id: "", exam_session_id: "", internal_marks: "",
        external_marks: "", total_marks: "", grade: "",
      });
    } catch (e) {
      setAddError(e.message);
    } finally {
      setAdding(false);
    }
  }

  return (
    <main className="min-h-dvh bg-paper text-ink">
      <div className="mx-auto flex min-h-dvh w-full max-w-[96rem] flex-col px-6 py-6 sm:px-10 lg:py-6">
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

        {student && (
          <>
            <ResultRecord student={student} edit={edit} />
            <form
              onSubmit={handleAddResult}
              className="no-print mt-6 max-w-3xl border-t border-rule-2 pt-4"
            >
              <Eyebrow>Add marks for this student</Eyebrow>
              <p className="mt-1 font-sans text-[12px] text-ink-3">
                Add a missing paper result from an existing exam session. Saving recomputes SGPA and CGPA.
              </p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <Eyebrow>Paper</Eyebrow>
                  <select
                    required
                    value={newResult.paper_id}
                    onChange={(e) => setNewResult({ ...newResult, paper_id: e.target.value })}
                    className="mt-1 w-full border-0 border-b border-rule-2 bg-paper py-2 font-sans text-sm text-ink outline-none focus:border-accent"
                  >
                    <option value="">Select paper</option>
                    {resultOptions.papers.map((paper) => (
                      <option key={paper.id} value={paper.id}>
                        {paper.semester ? `Sem ${paper.semester} · ` : ""}{paper.code}{paper.name ? ` · ${paper.name}` : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <Eyebrow>Exam session</Eyebrow>
                  <select
                    required
                    value={newResult.exam_session_id}
                    onChange={(e) => setNewResult({ ...newResult, exam_session_id: e.target.value })}
                    className="mt-1 w-full border-0 border-b border-rule-2 bg-paper py-2 font-sans text-sm text-ink outline-none focus:border-accent"
                  >
                    <option value="">Select session</option>
                    {resultOptions.exam_sessions.map((session) => (
                      <option key={session.id} value={session.id}>
                        Sem {session.semester} · {session.exam_name}
                      </option>
                    ))}
                  </select>
                </label>
                {["internal_marks", "external_marks", "total_marks", "grade"].map((field) => (
                  <label key={field} className="block">
                    <Eyebrow>{field.replaceAll("_", " ")}</Eyebrow>
                    <input
                      required={field === "grade"}
                      type={field === "grade" ? "text" : "number"}
                      min={field === "grade" ? undefined : 0}
                      step={field === "grade" ? undefined : 1}
                      value={newResult[field]}
                      onChange={(e) => setNewResult({ ...newResult, [field]: e.target.value })}
                      autoComplete="off"
                      className="mt-1 w-full border-0 border-b border-rule-2 bg-transparent py-2 font-mono text-sm uppercase text-ink outline-none focus:border-accent"
                    />
                  </label>
                ))}
              </div>
              {resultOptions.papers.length === 0 && (
                <p className="mt-2 font-sans text-[12px] text-ink-3">No papers are available for this programme.</p>
              )}
              {addError && <p className="mt-2 font-sans text-[12px] text-fail">{addError}</p>}
              <button
                type="submit"
                disabled={adding || resultOptions.papers.length === 0 || resultOptions.exam_sessions.length === 0}
                className="mt-4 rounded-[2px] bg-accent px-4 py-2.5 font-sans text-[10px] font-medium uppercase tracking-[0.16em] text-paper disabled:opacity-50"
              >
                {adding ? "Saving" : "Add result"}
              </button>
            </form>
            <form
              onSubmit={handleMapRoll}
              className="no-print mt-6 max-w-xl border-t border-rule-2 pt-4"
            >
              <Eyebrow>Upgrade student mapping</Eyebrow>
              <p className="mt-1 font-sans text-[12px] text-ink-3">
                Search for the upgraded student first. Then enter the old enrollment
                number below; both student records must already exist.
              </p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <Eyebrow>Old enrollment number</Eyebrow>
                  <input
                    value={previousRoll}
                    onChange={(e) => setPreviousRoll(e.target.value)}
                    required
                    autoComplete="off"
                    className="mt-1 w-full border-0 border-b border-rule-2 bg-transparent py-2 font-mono text-sm text-ink outline-none focus:border-accent"
                  />
                </label>
                <label className="block">
                  <Eyebrow>New enrollment number</Eyebrow>
                  <input
                    value={student.roll_number}
                    readOnly
                    className="mt-1 w-full border-0 border-b border-rule-2 bg-surface py-2 font-mono text-sm text-ink-2 outline-none"
                  />
                </label>
                <label className="block">
                  <Eyebrow>Type confirm</Eyebrow>
                  <input
                    value={mapConfirm}
                    onChange={(e) => setMapConfirm(e.target.value)}
                    required
                    autoComplete="off"
                    className="mt-1 w-full border-0 border-b border-rule-2 bg-transparent py-2 font-sans text-sm text-ink outline-none focus:border-accent"
                  />
                </label>
                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={mapping || mapConfirm.trim().toLowerCase() !== "confirm" || !previousRoll.trim()}
                    className="rounded-[2px] bg-accent px-4 py-2.5 font-sans text-[10px] font-medium uppercase tracking-[0.16em] text-paper disabled:opacity-50"
                  >
                    {mapping ? "Mapping" : "Map old to new"}
                  </button>
                </div>
              </div>
              {previousRoll.trim() && (
                <p className="mt-2 font-sans text-[12px] text-ink-2">
                  Old <span className="font-mono">{previousRoll.trim()}</span> will share
                  the student identity for new <span className="font-mono">{student.roll_number}</span>.
                </p>
              )}
              {mapError && <p className="mt-2 font-sans text-[12px] text-fail">{mapError}</p>}
            </form>
          </>
        )}
      </div>
    </main>
  );
}
