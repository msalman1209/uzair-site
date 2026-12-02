"use client";
import Link from "next/link";
import { useStore } from "@/lib/store";
import { ACTIVITY, fmt, SERVERS } from "@/lib/data";
export default function Overview() {
  const { user, balance, activations, transactions } = useStore();
  const active = activations.filter(a => a.status === "listening" || a.status === "received");
  const received = activations.filter(a => a.status === "received").length;
  const spent = transactions.filter(t => t.type === "purchase").reduce((s, t) => s + Math.abs(t.amount), 0);
  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-bold">Welcome back, {user?.name?.split(" ")[0] || "there"} 👋</h1><p className="text-sm text-slate-500">Here is what is happening with your numbers today.</p></div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[{ l: "Wallet balance", v: fmt(balance), s: "Ready to spend" }, { l: "Active numbers", v: String(active.length), s: "Listening for SMS" }, { l: "Codes received", v: String(received), s: "All time in this demo" }, { l: "Total spent", v: fmt(spent), s: "On numbers" }].map(c => (
          <div key={c.l} className="rounded-2xl border border-slate-200 bg-white p-5"><p className="text-sm text-slate-500">{c.l}</p><p className="mt-1 text-2xl font-bold">{c.v}</p><p className="text-xs text-slate-400">{c.s}</p></div>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between"><h2 className="font-bold">Your numbers</h2><Link href="/dashboard/numbers" className="text-sm font-semibold text-indigo-600">View all →</Link></div>
          {activations.length === 0 ? <div className="mt-4 rounded-xl bg-slate-50 p-5 text-center text-sm text-slate-500">No numbers yet. Buy your first number and the code will land here in seconds.<div className="mt-3"><Link href="/dashboard/buy" className="inline-block rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white">Buy a number</Link></div></div>
          : <div className="mt-4 space-y-3">{activations.slice(0, 3).map(a => <div key={a.id} className="flex items-center justify-between rounded-xl border border-slate-100 px-4 py-3 text-sm"><span><strong>{a.service}</strong> · {a.number}</span><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${a.status === "received" ? "bg-emerald-50 text-emerald-700" : a.status === "listening" ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-500"}`}>{a.status === "received" ? `Code: ${a.code}` : a.status}</span></div>)}</div>}
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-bold">Recent transactions</h2>
          <div className="mt-4 space-y-3">{transactions.slice(0, 5).map(t => <div key={t.id} className="flex items-center justify-between text-sm"><span>{t.desc}<br /><span className="text-xs text-slate-400">{new Date(t.date).toLocaleString()}</span></span><span className={`font-bold ${t.amount >= 0 ? "text-emerald-600" : "text-slate-900"}`}>{t.amount >= 0 ? "+" : ""}{fmt(t.amount)}</span></div>)}</div>
          <Link href="/dashboard/wallet" className="mt-4 inline-block text-sm font-semibold text-indigo-600">Wallet &amp; history →</Link>
        </div>
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="font-bold">Quick buy — popular servers</h2>
        <div className="mt-4 grid gap-4 md:grid-cols-4">{SERVERS.map(s => <Link key={s.id} href="/dashboard/buy" className="rounded-xl border border-slate-200 p-4 hover:border-indigo-400"><p className="font-bold">{s.name}</p><p className="text-xs text-slate-500">{s.tag}</p><p className="mt-2 text-sm text-indigo-600 font-semibold">From $0.10 →</p></Link>)}</div>
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="font-bold">Codes landing right now <span className="text-xs font-normal text-slate-400">(demo feed)</span></h2>
        <div className="mt-3 divide-y divide-slate-100">{ACTIVITY.slice(0, 4).map((a, i) => <div key={i} className="flex justify-between py-2 text-sm"><span>{a.time} · <strong>{a.service}</strong> {a.number}</span><span className="font-mono font-bold text-emerald-700">{a.code}</span></div>)}</div>
      </div>
    </div>
  );
}
