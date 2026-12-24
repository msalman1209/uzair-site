"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { ApiError } from "@/lib/api";
import AuthShell from "@/components/AuthShell";
export default function Register() {
  const { register, setNotify, offline, ready } = useStore(); const router = useRouter();
  const [name, setName] = useState(""); const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [referral, setReferral] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => { try { const ref = new URLSearchParams(window.location.search).get("ref"); if (ref) setReferral(ref.toUpperCase()); } catch {} }, []);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.includes("@") || password.length < 6) { setErr("Enter your name, a valid email, and a password of at least 6 characters."); return; }
    setErr(""); setBusy(true);
    try {
      await register(name.trim(), email, password, referral.trim() || undefined);
      setNotify("Account created!");
      router.push("/dashboard");
    } catch (ex) {
      setErr(ex instanceof ApiError ? ex.message : "Could not create the account. Please try again.");
    } finally { setBusy(false); }
  };
  return (
    <AuthShell>
      <Link href="/" className="inline-flex items-center gap-1 text-sm font-semibold text-indigo-600 hover:text-indigo-700">
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M10.5 19.5L3 12m0 0l7.5-7.5M3 12h18" /></svg>
        Back to home
      </Link>
      <h1 className="mt-5 font-display text-3xl font-bold tracking-tight text-slate-900">Create your account</h1>
      <p className="mt-2 text-sm leading-6 text-slate-500">Email only — no ID documents, no KYC. Free to start.</p>
      {err && <p className="input-error mt-5">{err}</p>}
      <form onSubmit={submit} className="mt-6 space-y-4">
        <label className="label">Full name
          <input required value={name} onChange={e => setName(e.target.value)} placeholder="Muhammad" className="input mt-1.5" autoComplete="name" />
        </label>
        <label className="label">Email
          <input required type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" className="input mt-1.5" autoComplete="email" />
        </label>
        <label className="label">Password
          <input required type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="At least 6 characters" className="input mt-1.5" autoComplete="new-password" />
        </label>
        <label className="label">Referral code <span className="font-normal text-slate-400">(optional)</span>
          <input value={referral} onChange={e => setReferral(e.target.value.toUpperCase())} placeholder="e.g. MUHAMMAD25" className="input mt-1.5" />
        </label>
        <button disabled={busy || offline || !ready} className="btn-primary w-full !py-3 !text-base disabled:cursor-not-allowed disabled:opacity-50">{busy ? "Creating account…" : "Create account"}</button>
      </form>
      <p className="mt-6 text-center text-sm text-slate-500">Already have an account? <Link href="/login" className="font-semibold text-indigo-600">Log in</Link></p>
    </AuthShell>
  );
}
