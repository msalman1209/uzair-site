"use client";
import { useState } from "react";
import { useStore } from "@/lib/store";
import { fmt } from "@/lib/format";
export default function Referrals() {
  const { referralCode, referrals, setNotify } = useStore();
  const [copied, setCopied] = useState(false);
  const link = `https://nextpva-demo.com/r/${referralCode}`;
  const total = referrals.reduce((s, r) => s + r.earned, 0);
  const stats = [
    { l: "Friends invited", v: String(referrals.length), s: "Signed up with your link" },
    { l: "Total earned", v: fmt(total), s: "Credited to your wallet" },
    { l: "Commission rate", v: "5%", s: "Of everything they spend" },
  ];
  return (
    <div className="space-y-6">
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-indigo-600 via-indigo-700 to-violet-700 p-6 text-white shadow-glow sm:p-8">
        <div className="bg-grid-dark pointer-events-none absolute inset-0 opacity-60" />
        <div className="pointer-events-none absolute -right-10 -top-16 h-48 w-48 rounded-full bg-white/15 blur-[70px]" />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-xl">
            <span className="badge !bg-white/15 !text-white !ring-white/20">Refer &amp; Earn</span>
            <h1 className="mt-3 font-display text-2xl font-bold tracking-tight sm:text-3xl">Invite friends. Earn 5% — forever.</h1>
            <p className="mt-2 text-sm leading-6 text-indigo-100">Invite friends with your referral link and earn 5% of everything they spend on numbers — credited straight to your wallet, every time.</p>
          </div>
          <div className="shrink-0 rounded-2xl bg-white/10 p-5 text-center backdrop-blur ring-1 ring-white/15">
            <p className="text-xs font-semibold uppercase tracking-wider text-indigo-200">Your rate</p>
            <p className="mt-1 font-display text-4xl font-extrabold">5%</p>
            <p className="mt-1 text-xs text-indigo-200">on every referred purchase</p>
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {stats.map(c => (
          <div key={c.l} className="card card-hover p-5">
            <p className="text-sm font-medium text-slate-500">{c.l}</p>
            <p className="mt-1.5 font-display text-2xl font-bold tracking-tight text-slate-900">{c.v}</p>
            <p className="mt-1 text-xs text-slate-400">{c.s}</p>
          </div>
        ))}
      </div>

      <div className="card p-5 sm:p-6">
        <h2 className="section-title">Your referral link</h2>
        <p className="mt-1 text-sm text-slate-500">Share it anywhere — when a friend signs up and buys numbers, you earn 5% automatically.</p>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5">
            <svg className="h-4 w-4 shrink-0 text-slate-400" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M13.19 8.688a4.5 4.5 0 011.242 7.244l-4.5 4.5a4.5 4.5 0 01-6.364-6.364l1.757-1.757m13.35-.622l1.757-1.757a4.5 4.5 0 00-6.364-6.364l-4.5 4.5a4.5 4.5 0 001.242 7.244" /></svg>
            <input readOnly value={link} className="min-w-0 flex-1 bg-transparent font-mono text-sm text-slate-700 outline-none" aria-label="Referral link" />
          </div>
          <button onClick={() => { navigator.clipboard?.writeText(link); setCopied(true); setNotify("Referral link copied."); setTimeout(() => setCopied(false), 2000); }} className="btn-primary shrink-0">{copied ? "Copied ✓" : "Copy link"}</button>
        </div>
        <p className="mt-3 text-xs text-slate-400">Your code: <span className="font-mono font-semibold text-slate-600">{referralCode}</span></p>
      </div>

      <div className="card p-5 sm:p-6">
        <h2 className="section-title">Invited friends</h2>
        {referrals.length === 0 ? (
          <div className="mt-4 rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/60 p-8 text-center">
            <p className="text-sm font-semibold text-slate-900">No friends invited yet</p>
            <p className="mt-1 text-sm text-slate-500">Share your link — the friends you invite will show up here with what you earned.</p>
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[28rem] text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left text-xs uppercase tracking-wider text-slate-400">
                  <th className="pb-2.5 font-semibold">Friend</th>
                  <th className="pb-2.5 font-semibold">Joined</th>
                  <th className="pb-2.5 text-right font-semibold">You earned</th>
                </tr>
              </thead>
              <tbody>
                {referrals.map(r => (
                  <tr key={r.name} className="border-b border-slate-50 last:border-0">
                    <td className="py-3">
                      <span className="flex items-center gap-2.5">
                        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-indigo-50 font-display text-xs font-bold text-indigo-700">{r.name.charAt(0).toUpperCase()}</span>
                        <span className="font-medium text-slate-900">{r.name}</span>
                      </span>
                    </td>
                    <td className="py-3 text-slate-500">{r.date}</td>
                    <td className="py-3 text-right font-display font-bold text-emerald-600">{fmt(r.earned)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
