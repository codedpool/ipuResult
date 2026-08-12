'use client';
import React, { useState } from 'react';

const BTN_PRIMARY =
  'inline-flex items-center justify-center rounded-[2px] bg-accent px-5 py-2.5 font-sans text-[11px] font-medium uppercase tracking-[0.18em] text-paper transition-colors hover:bg-accent-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-50';
const INPUT =
  'w-full rounded-[2px] border border-rule-2 bg-surface px-3 py-2.5 font-sans text-base text-ink placeholder:text-ink-3 focus:border-accent focus:outline-none sm:text-sm';

function Eyebrow({ children, className = '' }) {
  return (
    <span
      className={`font-sans text-[10.5px] font-medium uppercase tracking-[0.2em] text-ink-3 ${className}`}
    >
      {children}
    </span>
  );
}

export default function AdminLoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || 'Invalid username or password');
      }
      // Full navigation so the middleware sees the fresh cookie.
      window.location.assign('/admin');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-paper px-6 text-ink">
      <div className="w-full max-w-sm">
        <header>
          <Eyebrow>Examination Office · Administration</Eyebrow>
          <h1 className="mt-3 font-display text-[1.75rem] leading-[1.15] text-ink">
            Records Console
          </h1>
          <p className="mt-2 font-sans text-sm text-ink-2">
            Sign in to ingest, correct, or export declared results.
          </p>
          <div className="mt-5 h-px w-full bg-accent" />
          <div className="mt-[3px] h-px w-full bg-rule-2" />
        </header>

        <form onSubmit={handleSubmit} className="mt-8 flex flex-col gap-4">
          <label className="block">
            <Eyebrow>Username</Eyebrow>
            <input
              className={`${INPUT} mt-2`}
              type="text"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              autoFocus
            />
          </label>
          <label className="block">
            <Eyebrow>Password</Eyebrow>
            <input
              className={`${INPUT} mt-2`}
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </label>
          {error && <p className="font-sans text-sm text-fail">{error}</p>}
          <button type="submit" disabled={busy} className={`${BTN_PRIMARY} mt-2 w-full`}>
            {busy ? 'Signing in' : 'Sign in'}
          </button>
        </form>
      </div>
    </main>
  );
}
