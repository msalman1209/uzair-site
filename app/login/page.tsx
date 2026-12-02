"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useStore } from "@/lib/store";
export default function Login() {
  const { login, setNotify } = useStore(); const router = useRouter();
  const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [err, setErr] = useState("");
  const submit = (e: React.FormEvent) => { e.preventDefault(); if (!email.includes("@") || password.length < 4) { setErr("Enter a valid email and a password of at least 4 characters."); return; } login(email.split("@")[0].replace(/[._-]/g, " ").replace(/\b\w/g, c => c.toUpperCase()), email); setNotify("Welcome back! Logged in (demo)."); router.push("/dashboard"); };
  return (<div className="flex min-h-screen items-center justify-center bg-slate-50 px-4"><form onSubmit={submit} className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
    <Link href="/" className="text-sm font-semibold text-indigo-600">← Back to home</Link>
    <h1 className="mt-4 text-2xl font-bold">Welcome back</h1><p className="text-sm text-slate-500">Log in to your NEXTPVA dashboard.</p>
    {err && <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
    <label className="mt-5 block text-sm font-medium">Email<input required type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5" /></label>
    <label className="mt-4 block text-sm font-medium">Password<input required type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="••••••••" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5" /></label>
    <button className="mt-6 w-full rounded-lg bg-indigo-600 py-3 font-semibold text-white hover:bg-indigo-700">Log in</button>
    <p className="mt-4 text-center text-sm text-slate-500">Demo: any email + password works. No account yet? <Link href="/register" className="font-semibold text-indigo-600">Create one</Link>.</p>
    <p className="mt-2 text-center text-sm"><Link href="/forgot-password" className="text-indigo-600">Forgot your password?</Link></p>
  </form></div>);
}
