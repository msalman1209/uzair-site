"use client";
import Link from "next/link";
import { useState } from "react";
import { useStore } from "@/lib/store";
export default function Forgot() {
  const { forgotPassword } = useStore();
  const [email, setEmail] = useState(""); const [sent, setSent] = useState(false);
  return (<div className="flex min-h-screen items-center justify-center bg-slate-50 px-4"><div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
    <Link href="/login" className="text-sm font-semibold text-indigo-600">← Back to log in</Link>
    <h1 className="mt-4 text-2xl font-bold">Reset your password</h1><p className="text-sm text-slate-500">We will send a reset link to your email.</p>
    {sent ? <div className="mt-5 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">Reset link sent to <strong>{email}</strong> (demo — no email is actually sent). Check your inbox and follow the link.</div>
    : <form onSubmit={async e=>{e.preventDefault(); if(email.includes("@")) { await forgotPassword(email); setSent(true); }}}><label className="mt-5 block text-sm font-medium">Email<input required type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5" /></label><button className="mt-6 w-full rounded-lg bg-indigo-600 py-3 font-semibold text-white hover:bg-indigo-700">Send reset link</button></form>}
  </div></div>);
}
