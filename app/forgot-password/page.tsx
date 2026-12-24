"use client";
import Link from "next/link";
import { useState } from "react";
import { useStore } from "@/lib/store";
import AuthShell from "@/components/AuthShell";
export default function Forgot() {
  const { forgotPassword, offline, ready } = useStore();
  const [email, setEmail] = useState(""); const [sent, setSent] = useState(false); const [err, setErr] = useState("");
  return (
    <AuthShell>
      <Link href="/login" className="inline-flex items-center gap-1 text-sm font-semibold text-indigo-600 hover:text-indigo-700">
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M10.5 19.5L3 12m0 0l7.5-7.5M3 12h18" /></svg>
        Back to log in
      </Link>
      <h1 className="mt-5 font-display text-3xl font-bold tracking-tight text-slate-900">Reset your password</h1>
      <p className="mt-2 text-sm leading-6 text-slate-500">We will send a reset link to your email.</p>
      {sent ? (
        <div className="fade-up mt-6 flex items-start gap-3 rounded-2xl bg-emerald-50 px-4 py-4 text-sm leading-6 text-emerald-800 ring-1 ring-inset ring-emerald-600/15">
          <svg className="mt-0.5 h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M21.75 6.75v10.5a2.25 2.25 0 01-2.25 2.25h-15a2.25 2.25 0 01-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25m19.5 0v.243a2.25 2.25 0 01-1.07 1.916l-7.5 4.615a2.25 2.25 0 01-2.36 0L3.32 8.91a2.25 2.25 0 01-1.07-1.916V6.75" /></svg>
          <span>Reset link sent to <strong>{email}</strong> (demo — no email is actually sent). Check your inbox and follow the link.</span>
        </div>
      ) : (
        <form onSubmit={async e => { e.preventDefault(); if (!email.includes("@")) return; setErr(""); try { await forgotPassword(email); setSent(true); } catch (ex) { setErr(ex instanceof Error ? ex.message : "Could not send the reset link. Please try again."); } }} className="mt-6 space-y-4">
          <label className="label">Email
            <input required type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" className="input mt-1.5" autoComplete="email" />
          </label>
          {err && <p className="input-error">{err}</p>}
          <button disabled={offline || !ready} className="btn-primary w-full !py-3 !text-base disabled:cursor-not-allowed disabled:opacity-50">Send reset link</button>
        </form>
      )}
    </AuthShell>
  );
}
