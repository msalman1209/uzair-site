"use client";
import { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { fmt } from "@/lib/format";

export default function Referrals() {
  const { referralCode, referralLink, referralStats, referralHistory, commissionRate, referrals, setNotify, demoMode } = useStore();
  const [copied, setCopied] = useState(false);
  const [origin, setOrigin] = useState("");
  useEffect(() => { setOrigin(window.location.origin); }, []);
  // Real link: backend-provided, else this site's own origin. Never a demo domain.
  const link = referralLink || (origin && referralCode ? `${origin}/register?ref=${referralCode}` : "");
  const ratePct = commissionRate <= 1 ? Math.round(commissionRate * 100) : Math.round(commissionRate);
  const stats = [
    { l: "Friends invited", v: String(referralStats.invited), s: "Signed up with your link" },
    { l: "Total earned", v: fmt(referralStats.earned), s: "Credited to your wallet" },
    { l: "Commission rate", v: `${ratePct}%`, s: "Of every purchase they make" },
  ];
  const steps = [
    { t: "Share your link", d: "Send your referral link to friends anywhere." },
    { t: "They sign up & buy", d: "Your friend creates an account with your link and buys numbers." },
    { t: `You earn ${ratePct}%`, d: `You earn ${ratePct}% of every purchase they make, credited to your wallet.` },
  ];
  return (
    <div className="space-y-6 pb-2">
      <div className="card relative overflow-hidden p-6 sm:p-8">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-indigo-600 to-violet-500" />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-xl">
            <span className="badge-indigo">Refer &amp; Earn</span>
            <h1 className="mt-3 font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">Invite friends. Earn <span className="text-indigo-500">{ratePct}%</span> of their purchases.</h1>
            <p className="mt-2 text-sm leading-6 text-slate-500">Invite friends with your referral link and earn {ratePct}% of everything they spend on numbers — credited straight to your wallet.{demoMode ? " Demo mode — figures are simulated." : ""}</p>
          </div>
          <div className="shrink-0 rounded-2xl border border-slate-200 bg-slate-50 p-5 text-center shadow-sm">
            <p className="eyebrow">Your rate</p>
            <p className="mt-1.5 font-display text-4xl font-extrabold tabular-nums text-indigo-500">{ratePct}%</p>
            <p className="mt-1 text-xs font-medium text-slate-500">on every referred purchase</p>
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {stats.map((c) => (
          <div key={c.l} className="card card-hover p-5 sm:p-6">
            <p className="eyebrow">{c.l}</p>
            <p className="mt-2 font-display text-2xl font-extrabold tabular-nums tracking-tight text-slate-900">{c.v}</p>
            <p className="mt-1 text-xs font-medium text-slate-500">{c.s}</p>
          </div>
        ))}
      </div>

      <div className="card p-5 sm:p-6">
        <h2 className="section-title">Your referral link</h2>
        <p className="mt-1 text-sm text-slate-500">Share it anywhere — when a friend signs up and buys numbers, you earn {ratePct}% of their purchases.</p>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3">
            <input readOnly value={link} placeholder="Loading your link…" className="min-w-0 flex-1 bg-transparent font-mono text-sm text-slate-700 outline-none" aria-label="Referral link" />
          </div>
          <button disabled={!link} onClick={() => { navigator.clipboard?.writeText(link); setCopied(true); setNotify("Referral link copied."); setTimeout(() => setCopied(false), 2000); }} className="btn-primary shrink-0 disabled:opacity-50">{copied ? "Copied ✓" : "Copy link"}</button>
        </div>
        <p className="mt-3 text-xs text-slate-400">Your code: <span className="font-mono font-semibold text-slate-600">{referralCode || "—"}</span></p>
      </div>

      <div className="card p-5 sm:p-6">
        <h2 className="section-title">How it works</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          {steps.map((s, i) => (
            <div key={s.t} className="rounded-2xl border border-slate-200 bg-slate-50 p-5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 font-display text-sm font-bold text-white shadow-sm">{i + 1}</span>
              <p className="mt-3 text-sm font-bold text-slate-900">{s.t}</p>
              <p className="mt-1 text-sm leading-6 text-slate-500">{s.d}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-4"><h2 className="section-title">Earnings history</h2></div>
        {referralHistory.length === 0 ? (
          <div className="p-10 text-center">
            <p className="font-display text-lg font-bold tracking-tight text-slate-900">No referral earnings yet</p>
            <p className="mt-1 text-sm text-slate-500">When a friend you invited buys a number, your {ratePct}% will show up here.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead><tr className="border-b border-slate-100 bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
                <th className="px-5 py-3 font-semibold">Friend</th><th className="px-5 py-3 font-semibold">Purchase</th>
                <th className="px-5 py-3 font-semibold">You earned</th><th className="px-5 py-3 font-semibold">Date</th>
              </tr></thead>
              <tbody>
                {referralHistory.map((r, i) => (
                  <tr key={`${r.friend}-${i}`} className="border-b border-slate-50 transition last:border-0 hover:bg-slate-50/60">
                    <td className="px-5 py-3 font-medium text-slate-900">{r.friend}</td>
                    <td className="px-5 py-3 text-slate-500">{fmt(r.purchase)}</td>
                    <td className="px-5 py-3.5 font-display font-extrabold tabular-nums text-emerald-600">+{fmt(r.earned)}</td>
                    <td className="px-5 py-3 text-slate-500">{r.date}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card p-5 sm:p-6">
        <h2 className="section-title">Invited friends</h2>
        {referrals.length === 0 ? (
          <div className="mt-4 rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50 p-10 text-center">
            <p className="text-sm font-semibold text-slate-900">No friends invited yet</p>
            <p className="mt-1 text-sm text-slate-500">Share your link — the friends you invite will show up here with what you earned.</p>
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[28rem] text-sm">
              <thead><tr className="border-b border-slate-100 bg-slate-50 text-left text-xs uppercase tracking-wider text-slate-500">
                <th className="pb-2.5 font-semibold">Friend</th><th className="pb-2.5 font-semibold">Joined</th><th className="pb-2.5 text-right font-semibold">You earned</th>
              </tr></thead>
              <tbody>
                {referrals.map((r) => (
                  <tr key={r.name} className="border-b border-slate-50 transition last:border-0 hover:bg-slate-50/60">
                    <td className="py-3 font-medium text-slate-900">{r.name}</td>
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
