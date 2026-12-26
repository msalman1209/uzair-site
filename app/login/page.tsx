"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useStore } from "@/lib/store";
import { ApiError } from "@/lib/api";
import AuthShell from "@/components/AuthShell";
export default function Login() {
  const { login, setNotify, backendMode, demoMode, offline, ready } = useStore(); const router = useRouter();
  const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const [code, setCode] = useState(""); const [need2fa, setNeed2fa] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.includes("@") || password.length < 4) { setErr("Enter a valid email and a password of at least 4 characters."); return; }
    setErr(""); setBusy(true);
    try {
      await login(email, password, need2fa ? code.trim() : undefined);
      setNotify("Welcome back! Logged in.");
      router.push("/dashboard");
    } catch (ex) {
      if (ex instanceof ApiError && ex.code === "two_factor_required") {
        setNeed2fa(true);
        setErr("Two-factor authentication is on for this account — enter the 6-digit code from your authenticator app.");
      } else {
        setErr(ex instanceof ApiError ? ex.message : "Login failed. Please try again.");
      }
    } finally { setBusy(false); }
  };
  return (
    <AuthShell>
      <Link href="/" className="inline-flex items-center gap-1.5 rounded-lg text-sm font-semibold text-indigo-600 transition-colors hover:text-indigo-700">
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M10.5 19.5L3 12m0 0l7.5-7.5M3 12h18" /></svg>
        Back to home
      </Link>
      <h1 className="mt-4 font-display text-[1.75rem] font-bold leading-tight tracking-tight text-slate-900">Welcome back</h1>
      <p className="mt-2 text-sm leading-6 text-slate-500">Log in to your NEXTPVA dashboard.</p>
      {err && <p className="input-error mt-5">{err}</p>}
      <form onSubmit={submit} className="mt-7 space-y-5">
        <label className="label">Email
          <input required type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" className="input mt-1.5" autoComplete="email" />
        </label>
        <label className="label">Password
          <input required type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="••••••••" className="input mt-1.5" autoComplete="current-password" />
        </label>
        {need2fa && (
          <label className="label">Authenticator code
            <input required inputMode="numeric" value={code} onChange={e => setCode(e.target.value)} placeholder="123456" className="input mt-1.5" autoComplete="one-time-code" autoFocus />
          </label>
        )}
        <div className="flex justify-end">
          <Link href="/forgot-password" className="text-sm font-semibold text-indigo-600 hover:text-indigo-700">Forgot your password?</Link>
        </div>
        <button disabled={busy || offline || !ready} className="btn-primary w-full !py-3 !text-base">{busy ? "Logging in…" : need2fa ? "Verify & log in" : "Log in"}</button>
      </form>
      <p className="mt-6 rounded-2xl bg-indigo-50/60 px-4 py-3.5 text-center text-sm leading-6 text-slate-500 ring-1 ring-inset ring-indigo-100">
        {backendMode ? "Log in with the account you created." : demoMode ? "Demo mode: any email + password works — fake data, not real accounts." : "Server unavailable — please try again in a few minutes."} No account yet? <Link href="/register" className="font-semibold text-indigo-600 transition-colors hover:text-indigo-700">Create one</Link>.
      </p>
    </AuthShell>
  );
}
