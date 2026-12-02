"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { ApiError } from "@/lib/api";
export default function Register() {
  const { register, setNotify } = useStore(); const router = useRouter();
  const [name, setName] = useState(""); const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [referral, setReferral] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => { try { const ref = new URLSearchParams(window.location.search).get("ref"); if (ref) setReferral(ref.toUpperCase()); } catch {} }, []);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.includes("@") || password.length < 6) { setErr("Enter your name, a valid email, and a password of at least 6 characters."); return; }
    setErr(""); setBusy(true);
    try {
      await register(name.trim(), email, password, referral.trim() || undefined);
      setNotify("Account created! $25.00 credit added.");
      router.push("/dashboard");
    } catch (ex) {
      setErr(ex instanceof ApiError ? ex.message : "Could not create the account. Please try again.");
    } finally { setBusy(false); }
  };
  return (<div className="flex min-h-screen items-center justify-center bg-slate-50 px-4"><form onSubmit={submit} className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
    <Link href="/" className="text-sm font-semibold text-indigo-600">← Back to home</Link>
    <h1 className="mt-4 text-2xl font-bold">Create your account</h1><p className="text-sm text-slate-500">Email only — no ID documents, no KYC. Free to start.</p>
    {err && <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
    <label className="mt-5 block text-sm font-medium">Full name<input required value={name} onChange={e=>setName(e.target.value)} placeholder="Muhammad" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5" /></label>
    <label className="mt-4 block text-sm font-medium">Email<input required type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5" /></label>
    <label className="mt-4 block text-sm font-medium">Password<input required type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 6 characters" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5" /></label>
    <label className="mt-4 block text-sm font-medium">Referral code <span className="font-normal text-slate-400">(optional)</span><input value={referral} onChange={e=>setReferral(e.target.value.toUpperCase())} placeholder="e.g. MUHAMMAD25" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5" /></label>
    <button disabled={busy} className="mt-6 w-full rounded-lg bg-indigo-600 py-3 font-semibold text-white hover:bg-indigo-700 disabled:opacity-60">{busy ? "Creating account…" : "Create account"}</button>
    <p className="mt-4 text-center text-sm text-slate-500">Already have an account? <Link href="/login" className="font-semibold text-indigo-600">Log in</Link></p>
  </form></div>);
}
