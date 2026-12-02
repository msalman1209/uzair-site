"use client";
import { useState } from "react";
import { useStore } from "@/lib/store";
import { fmt } from "@/lib/data";
export default function Referrals() {
  const { referralCode, referrals, setNotify } = useStore();
  const [copied, setCopied] = useState(false);
  const link = `https://nextpva-demo.com/r/${referralCode}`;
  const total = referrals.reduce((s, r) => s + r.earned, 0);
  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-bold">Refer &amp; Earn — 5%</h1><p className="text-sm text-slate-500">Invite friends with your referral link and earn 5% of everything they spend on numbers — credited straight to your wallet, every time.</p></div>
      <div className="grid gap-4 sm:grid-cols-3">
        {[{ l: "Friends invited", v: String(referrals.length) }, { l: "Total earned", v: fmt(total) }, { l: "Commission rate", v: "5%" }].map(c => <div key={c.l} className="rounded-2xl border border-slate-200 bg-white p-5"><p className="text-sm text-slate-500">{c.l}</p><p className="mt-1 text-2xl font-bold">{c.v}</p></div>)}
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <h2 className="font-bold">Your referral link</h2>
        <div className="mt-3 flex flex-wrap gap-2"><input readOnly value={link} className="min-w-64 flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2.5 font-mono text-sm" />
        <button onClick={() => { navigator.clipboard?.writeText(link); setCopied(true); setNotify("Referral link copied."); setTimeout(() => setCopied(false), 2000); }} className="rounded-lg bg-indigo-600 px-5 py-2.5 font-semibold text-white">{copied ? "Copied ✓" : "Copy link"}</button></div>
        <p className="mt-2 text-xs text-slate-400">Share it anywhere — when a friend signs up and buys numbers, you earn 5% automatically.</p>
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white p-6"><h2 className="font-bold">Invited friends</h2>
        <table className="mt-3 w-full text-sm"><thead><tr className="border-b border-slate-100 text-left text-slate-400"><th className="py-2">Friend</th><th className="py-2">Joined</th><th className="py-2 text-right">You earned</th></tr></thead><tbody>{referrals.map(r => <tr key={r.name} className="border-b border-slate-50"><td className="py-2.5">{r.name}</td><td className="py-2.5 text-slate-500">{r.date}</td><td className="py-2.5 text-right font-bold text-emerald-600">{fmt(r.earned)}</td></tr>)}</tbody></table>
      </div>
    </div>
  );
}
