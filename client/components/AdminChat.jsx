'use client';
import React, { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/* Markdown renderer for assistant answers, styled to the Examination
   Record theme. Keeps tables scrollable and numbers in mono. */
const MD_COMPONENTS = {
  p: (props) => <p className="my-1.5 leading-relaxed first:mt-0 last:mb-0" {...props} />,
  strong: (props) => <strong className="font-semibold text-accent" {...props} />,
  em: (props) => <em className="italic" {...props} />,
  ul: (props) => <ul className="my-1.5 list-disc space-y-1 pl-5" {...props} />,
  ol: (props) => <ol className="my-1.5 list-decimal space-y-1 pl-5" {...props} />,
  li: (props) => <li className="leading-relaxed" {...props} />,
  code: (props) => (
    <code className="rounded-[2px] bg-rule/50 px-1 py-0.5 font-mono text-[12px] text-ink" {...props} />
  ),
  pre: (props) => (
    <pre className="my-2 overflow-x-auto rounded-[2px] border border-rule bg-paper/60 p-2.5 font-mono text-[12px] leading-relaxed" {...props} />
  ),
  h1: (props) => <p className="mt-2 mb-1 font-semibold text-ink" {...props} />,
  h2: (props) => <p className="mt-2 mb-1 font-semibold text-ink" {...props} />,
  h3: (props) => <p className="mt-2 mb-1 font-semibold text-ink" {...props} />,
  a: (props) => <a className="text-accent underline underline-offset-2" {...props} />,
  hr: () => <div className="my-2 h-px bg-rule" />,
  table: (props) => (
    <div className="my-2 overflow-x-auto rounded-[2px] border border-rule">
      <table className="w-full border-collapse" {...props} />
    </div>
  ),
  thead: (props) => <thead className="bg-paper/70" {...props} />,
  th: (props) => (
    <th className="border-b border-rule px-2.5 py-1.5 text-left font-sans text-[10.5px] font-semibold uppercase tracking-[0.1em] text-ink-3" {...props} />
  ),
  td: (props) => (
    <td className="border-b border-rule/60 px-2.5 py-1.5 font-mono text-[12px] tabular-nums text-ink-2 last:border-b-0" {...props} />
  ),
};

const BTN_PRIMARY =
  "inline-flex items-center justify-center rounded-[2px] bg-accent px-5 py-2.5 font-sans text-[11px] font-medium uppercase tracking-[0.18em] text-paper transition-colors hover:bg-accent-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-50";

function Eyebrow({ children, className = "" }) {
  return (
    <span className={`font-sans text-[10.5px] font-medium uppercase tracking-[0.2em] text-ink-3 ${className}`}>
      {children}
    </span>
  );
}

const SUGGESTIONS = [
  "What is the average CGPA of each batch?",
  "How many students failed more than 3 papers in batch 2022?",
  "Which paper has the lowest pass rate?",
  "Top 5 colleges by average CGPA",
];

function QueryDetails({ q, index }) {
  return (
    <details className="mt-2 rounded-[2px] border border-rule bg-paper/60 px-3 py-2">
      <summary className="cursor-pointer font-sans text-[11px] font-medium uppercase tracking-[0.14em] text-ink-3 hover:text-ink">
        SQL query {index + 1}
        {q.error ? " · failed" : q.row_count != null ? ` · ${q.row_count} row(s)` : ""}
      </summary>
      <pre className="mt-2 overflow-x-auto whitespace-pre-wrap font-mono text-[11.5px] leading-relaxed text-ink-2">
        {q.sql}
      </pre>
      {q.error && <p className="mt-1 font-mono text-[11.5px] text-fail">{q.error}</p>}
      {q.rows?.length > 0 && (
        <div className="mt-2 max-h-48 overflow-auto rounded-[2px] border border-rule">
          <table className="w-full border-collapse bg-surface">
            <thead>
              <tr>
                {q.columns?.map((c) => (
                  <th key={c} className="border-b border-rule px-2 py-1 text-left font-sans text-[10px] font-semibold uppercase tracking-[0.1em] text-ink-3">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {q.rows.map((r, i) => (
                <tr key={i} className="border-b border-rule/60 last:border-b-0">
                  {q.columns?.map((c) => (
                    <td key={c} className="px-2 py-1 font-mono text-[11.5px] text-ink-2">
                      {r[c] == null ? "—" : String(r[c])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  );
}

export default function AdminChat({ onBack }) {
  const [messages, setMessages] = useState([]); // {role, content, queries?}
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy]);

  async function ask(question) {
    const q = question.trim();
    if (!q || busy) return;
    setInput("");
    const history = messages.map((m) => ({ role: m.role, content: m.content }));
    setMessages((ms) => [...ms, { role: "user", content: q }]);
    setBusy(true);
    try {
      const res = await fetch("/api/admin/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q, history }),
      });
      if (res.status === 401) {
        window.location.assign("/admin/login");
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "The assistant is unavailable.");
      setMessages((ms) => [...ms, { role: "assistant", content: data.answer, queries: data.queries }]);
    } catch (e) {
      setMessages((ms) => [...ms, { role: "assistant", content: `⚠ ${e.message}`, queries: [] }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex h-dvh flex-col bg-paper text-ink">
      <div className="mx-auto flex h-full w-full max-w-[64rem] flex-col px-6 py-6 sm:px-10">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="mb-3 shrink-0 self-start font-sans text-[11px] font-medium uppercase tracking-[0.16em] text-ink-3 underline-offset-4 hover:text-ink hover:underline"
          >
            ← Console
          </button>
        )}
        <header className="shrink-0">
          <Eyebrow>Examination Office · Administration</Eyebrow>
          <h1 className="mt-2 font-display text-[1.6rem] leading-[1.15] text-ink">
            Natural Language SQL Academic Assistant
          </h1>
          <p className="mt-1.5 font-sans text-sm text-ink-2">
            Ask questions about the published results in plain English. The assistant runs
            read-only SQL and shows every query it used.
          </p>
          <div className="mt-3 h-px w-full bg-accent" />
          <div className="mt-[3px] h-px w-full bg-rule-2" />
        </header>

        {/* ── conversation ─────────────────────────────────────── */}
        <div className="mt-4 min-h-0 flex-1 overflow-y-auto pr-1 [scrollbar-width:thin]">
          {messages.length === 0 && (
            <div className="mt-8">
              <Eyebrow>Try asking</Eyebrow>
              <div className="mt-3 flex flex-col items-start gap-2">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => ask(s)}
                    className="rounded-[2px] border border-rule-2 bg-surface px-3 py-2 text-left font-sans text-[13px] text-ink-2 transition-colors hover:border-accent hover:text-accent"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m, i) => (
            <div key={i} className={`mt-4 ${m.role === "user" ? "flex justify-end" : ""}`}>
              {m.role === "user" ? (
                <div className="max-w-[92%] rounded-[3px] bg-accent px-4 py-2.5 font-sans text-[13.5px] leading-relaxed text-paper sm:max-w-[85%]">
                  {m.content}
                </div>
              ) : (
                <div className="max-w-full sm:max-w-[92%]">
                  <Eyebrow>Assistant</Eyebrow>
                  <div className="mt-1 rounded-[3px] border border-rule-2 bg-surface px-4 py-3 font-sans text-[13.5px] leading-relaxed text-ink">
                    <ReactMarkdown remarkPlugins={[remarkGfm]} components={MD_COMPONENTS}>
                      {m.content}
                    </ReactMarkdown>
                  </div>
                  {m.queries?.map((q, j) => (
                    <QueryDetails key={j} q={q} index={j} />
                  ))}
                </div>
              )}
            </div>
          ))}
          {busy && (
            <p className="mt-4 font-sans text-[12.5px] text-ink-3">
              Querying the database<span className="animate-pulse">…</span>
            </p>
          )}
          <div ref={endRef} />
        </div>

        {/* ── input ───────────────────────────────────────────── */}
        <form
          className="mt-4 flex shrink-0 items-stretch gap-3 border-t border-rule pt-4"
          onSubmit={(e) => { e.preventDefault(); ask(input); }}
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="e.g. What is the pass percentage of semester 2 in batch 2023?"
            className="w-full rounded-[2px] border border-rule-2 bg-surface px-3 py-2.5 font-sans text-base text-ink outline-none transition-colors placeholder:text-ink-3/60 focus:border-accent sm:text-[13.5px]"
            disabled={busy}
          />
          <button type="submit" disabled={busy || !input.trim()} className={BTN_PRIMARY}>
            Ask
          </button>
        </form>
      </div>
    </main>
  );
}
