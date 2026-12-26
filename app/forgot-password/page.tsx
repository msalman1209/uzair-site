"use client";
import Link from "next/link";
import { useState } from "react";
import { useStore } from "@/lib/store";
import AuthShell from "@/components/AuthShell";
export default function Forgot() {
  const { forgotPassword, offline, ready, demoMode } = useStore();
  const [email, setEmail] = useState(""); const [message, setMessage] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  return (
    <AuthShell>
      <Link href="/login" className="inline-flex items-center gap-1.5 rounded-lg text-sm font-semibold text-indigo-600 transition-colors hover:text-indigo-700">
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M10.5 19.5L3 12m0 0l7.5-7.5M3 12h18" /></svg>
        Back to log in
      </Link>
      <h1 className="mt-4 font-display text-[1.75rem] font-bold leading-tight tracking-tight text-slate-900">Reset your password</h1>
      <p className="mt-2 text-sm leading-6 text-slate-500">
        Enter your account email and we&apos;ll ask the server to send a reset link. If password-reset email isn&apos;t set up yet, we&apos;ll tell you honestly instead of pretending one was sent.
        {demoMode ? " Demo mode — no email is ever sent." : ""}
      </p>
      {message ? (
        <div className="fade-up mt-6 rounded-2xl bg-emerald-50 px-5 py-4 text-sm leading-6 text-emerald-800 ring-1 ring-inset ring-emerald-600/15">
          {message}
        </div>
      ) : (
        <form onSubmit={async (e) => {
          e.preventDefault();
          if (!email.includes("@")) { setErr("Enter a valid email."); return; }
          setErr(""); setBusy(true);
          try { setMessage(await forgotPassword(email)); }
          catch (ex) { setErr(ex instanceof Error ? ex.message : "Could not request a password reset. Please try again."); }
          finally { setBusy(false); }
        }} className="mt-7 space-y-5">
          <label className="label">Email
            <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className="input mt-1.5" autoComplete="email" />
          </label>
          {err && <p className="input-error">{err}</p>}
          <button disabled={busy || offline || !ready} className="btn-primary w-full !py-3 !text-base">{busy ? "Requesting…" : "Send reset link"}</button>
        </form>
      )}
    </AuthShell>
  );
}
