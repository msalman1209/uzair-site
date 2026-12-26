"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useStore } from "@/lib/store";
import AuthShell from "@/components/AuthShell";

function ResetInner() {
  const { resetPassword, setNotify, offline, ready, demoMode } = useStore();
  const router = useRouter();
  const token = useSearchParams().get("token") || "";
  const [pw, setPw] = useState(""); const [pw2, setPw2] = useState("");
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) { setErr("This reset link is missing its token. Request a new reset link."); return; }
    if (pw.length < 6 || pw !== pw2) { setErr("Passwords must match and be at least 6 characters."); return; }
    setErr(""); setBusy(true);
    try {
      const message = await resetPassword(token, pw);
      setNotify(message || "Password reset — log in with your new password.");
      router.push("/login");
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : "Password reset failed. The link may have expired — request a new one.");
    } finally { setBusy(false); }
  };
  return (
    <AuthShell>
      <Link href="/login" className="inline-flex items-center gap-1.5 rounded-lg text-sm font-semibold text-indigo-600 transition-colors hover:text-indigo-700">
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M10.5 19.5L3 12m0 0l7.5-7.5M3 12h18" /></svg>
        Back to log in
      </Link>
      <h1 className="mt-4 font-display text-[1.75rem] font-bold leading-tight tracking-tight text-slate-900">Set a new password</h1>
      <p className="mt-2 text-sm leading-6 text-slate-500">
        {token ? "Choose a new password for your account." : "This page needs a reset link with a token — open the link from your email, or request a new one."}
        {demoMode ? " Demo mode — password reset is not available." : ""}
      </p>
      {err && <p className="input-error mt-5">{err}</p>}
      <form onSubmit={submit} className="mt-7 space-y-5">
        <label className="label">New password
          <input required type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="At least 6 characters" className="input mt-1.5" autoComplete="new-password" />
        </label>
        <label className="label">Confirm new password
          <input required type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} placeholder="Repeat the new password" className="input mt-1.5" autoComplete="new-password" />
        </label>
        <button disabled={busy || offline || !ready || !token} className="btn-primary w-full !py-3 !text-base">{busy ? "Resetting…" : "Reset password"}</button>
      </form>
      {!token && <p className="mt-6 text-center text-sm text-slate-500"><Link href="/forgot-password" className="font-semibold text-indigo-600 transition-colors hover:text-indigo-700">Request a reset link</Link></p>}
    </AuthShell>
  );
}

export default function ResetPassword() {
  return (
    <Suspense fallback={<AuthShell><p className="text-sm text-slate-500">Loading…</p></AuthShell>}>
      <ResetInner />
    </Suspense>
  );
}
