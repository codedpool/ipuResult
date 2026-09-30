'use client';
import React, { useEffect, useState } from "react";
import AdminUpload from "./AdminUpload";
import AdminEdit from "./AdminEdit";
import AdminChat from "./AdminChat";
import AdminBranches from "./AdminBranches";
import AdminUsers from "./AdminUsers";
import AdminSections from "./AdminSections";

function Eyebrow({ children, className = "" }) {
  return (
    <span
      className={`font-sans text-[10.5px] font-medium uppercase tracking-[0.2em] text-ink-3 ${className}`}
    >
      {children}
    </span>
  );
}

function ConsoleCard({ label, title, desc, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex h-full flex-col items-start rounded-[3px] border border-rule-2 bg-surface p-7 text-left transition-colors hover:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      <Eyebrow>{label}</Eyebrow>
      <h2 className="mt-3 font-display text-2xl text-ink">{title}</h2>
      <p className="mt-2 font-sans text-sm leading-relaxed text-ink-2">{desc}</p>
      <span className="mt-6 font-sans text-[11px] font-medium uppercase tracking-[0.18em] text-accent transition-colors group-hover:text-accent-2">
        Open →
      </span>
    </button>
  );
}

export default function AdminConsole() {
  const [view, setView] = useState("home");
  const [role, setRole] = useState(null);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((res) => res.json())
      .then((data) => setRole(data.role || null))
      .catch(() => setRole(null));
  }, []);

  async function handleSignOut() {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      window.location.assign("/admin/login");
    }
  }

  if (view === "upload") return <AdminUpload onBack={() => setView("home")} />;
  if (view === "edit") return <AdminEdit onBack={() => setView("home")} />;
  if (view === "chat") return <AdminChat onBack={() => setView("home")} />;
  if (view === "branches") return <AdminBranches onBack={() => setView("home")} />;
  if (view === "admins") return <AdminUsers onBack={() => setView("home")} />;
  if (view === "sections") return <AdminSections onBack={() => setView("home")} />;

  return (
    <main className="min-h-dvh bg-paper text-ink">
      <div className="mx-auto max-w-[60rem] px-6 py-14 sm:px-10 md:py-20">
        <header>
          <div className="flex items-baseline justify-between">
            <Eyebrow>Examination Office · Administration</Eyebrow>
            <button
              type="button"
              onClick={handleSignOut}
              className="font-sans text-[11px] font-medium uppercase tracking-[0.16em] text-ink-3 underline-offset-4 hover:text-ink hover:underline"
            >
              Sign out
            </button>
          </div>
          <h1 className="mt-3 font-display text-[1.75rem] leading-[1.15] text-ink sm:text-4xl">
            Records Console
          </h1>
          <p className="mt-2 font-sans text-sm text-ink-2">
            Ingest declared results or correct an individual record.
          </p>
          <div className="mt-5 h-px w-full bg-accent" />
          <div className="mt-[3px] h-px w-full bg-rule-2" />
        </header>

        <div className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2">
          <ConsoleCard
            label="Ingest"
            title="Upload & publish"
            desc="Parse a result PDF, review the parsed records, and publish them to the database. Export results by batch as Excel."
            onClick={() => setView("upload")}
          />
          <ConsoleCard
            label="Correct"
            title="Edit a record"
            desc="Look up a student by enrollment number and correct any wrongly parsed detail. Marks edits recompute SGPA and CGPA automatically."
            onClick={() => setView("edit")}
          />
          <ConsoleCard
            label="Manage"
            title="Sections"
            desc="Create sections and assign students by enrollment number for section-wise statistics."
            onClick={() => setView("sections")}
          />
          {role === "super_admin" && (
            <>
              <ConsoleCard
                label="Manage"
                title="Branches"
                desc="Add a branch under a programme and review the branches available to result uploads."
                onClick={() => setView("branches")}
              />
              <ConsoleCard
                label="Access"
                title="College admins"
                desc="Create and review administrator accounts linked to a college."
                onClick={() => setView("admins")}
              />
            </>
          )}
          {role === "super_admin" && (
            <ConsoleCard
              label="Ask"
              title="SQL Academic Assistant"
              desc="Ask questions about the results in plain English — the assistant answers by running read-only SQL and shows every query it used."
              onClick={() => setView("chat")}
            />
          )}
          <ConsoleCard
            label="Analyze"
            title="Batch statistics"
            desc="Average SGPA and CGPA, pass percentage, grade distribution and top performers — opens the statistics dashboard."
            onClick={() => (window.location.href = "/stats")}
          />
        </div>
      </div>
    </main>
  );
}
