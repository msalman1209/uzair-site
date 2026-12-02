"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { fmt } from "@/lib/data";
function copy(text: string, setCopied: (s: string) => void, label: string) { navigator.clipboard?.writeText(text).then(() => setCopied(label)).catch(() => setCopied(label)); }
export default function Numbers() {
  const { activations, cancelActivation, simulateSms, setNotify } = useStore();
  const [copied, setCopied] = useState(""); const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick(x => x + 1), 1000); return () => clearInterval(t); }, []);
  useEffect(() => { if (copied) { const t = setTimeout(() => setCopied(""), 2000); return () => clearTimeout(t); } }, [copied]);
  const remaining = (a: { expiresAt: number }) => Math.max(0, Math.floor((a.expiresAt - Date.now()) / 1000));
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-bold">My Numbers</h1><p className="text-sm text-slate-500">Codes appear here in real time. Numbers partly hidden in shared views.</p></div><Link href="/dashboard/buy" className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700">+ Buy a number</Link></div>
      {copied && <p className="rounded-lg bg-slate-900 px-4 py-2 text-sm text-white">Copied: {copied}</p>}
      {activations.length === 0 ? <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center"><p className="text-lg font-semibold">No numbers yet</p><p className="mt-1 text-sm text-slate-500">Buy your first number — the SMS code will land on its card within seconds (demo).</p><Link href="/dashboard/buy" className="mt-4 inline-block rounded-lg bg-indigo-600 px-5 py-2.5 font-semibold text-white">Buy a number</Link></div> : null}
      <div className="grid gap-5 lg:grid-cols-2">
        {activations.map(a => {
          const secs = remaining(a); const mm = Math.floor(secs / 60); const ss = String(secs % 60).padStart(2, "0");
          return (
          <div key={a.id} className="slide-up rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-start justify-between gap-2"><div><p className="font-bold">{a.service} <span className="text-xs font-normal text-slate-400">· {a.serverName} · {a.country}</span></p><p className="mt-1 font-mono text-lg font-bold">{a.number}</p></div>
            <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${a.status === "received" ? "bg-emerald-50 text-emerald-700" : a.status === "listening" ? "bg-amber-50 text-amber-700" : a.status === "cancelled" ? "bg-red-50 text-red-700" : "bg-slate-100 text-slate-500"}`}>{a.status === "listening" ? "● Listening…" : a.status === "received" ? "✓ Code received" : a.status}</span></div>
            <div className="mt-4 rounded-xl bg-slate-50 p-4 text-center">
              <p className="text-xs uppercase tracking-wider text-slate-400">SMS code</p>
              {a.code ? <p className="mt-1 text-3xl font-extrabold tracking-[0.25em] text-emerald-600">{a.code.slice(0,3)} {a.code.slice(3)}</p> : <p className="mt-1 text-3xl font-extrabold tracking-[0.25em] text-slate-300">– – – &nbsp;– – –</p>}
              <p className="mt-1 text-xs text-slate-400">{a.code ? "Enter this code in the app to finish verification." : "Waiting for the SMS — a demo code arrives automatically in a few seconds."}</p>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm"><span className="text-slate-500">Price {fmt(a.price)} · Expires in <strong className="text-slate-900">{a.status === "listening" || a.status === "received" ? `${mm}:${ss}` : "—"}</strong></span><span className="text-xs text-slate-400">{new Date(a.createdAt).toLocaleString()}</span></div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button onClick={() => copy(a.number, setCopied, a.number)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium hover:bg-slate-50">Copy number</button>
              {a.code && <button onClick={() => copy(a.code!, setCopied, a.code!)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium hover:bg-slate-50">Copy code</button>}
              <button onClick={() => copy(a.apiLink, setCopied, a.apiLink)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium hover:bg-slate-50">Copy API link</button>
              {a.status === "listening" && <button onClick={async () => { try { await simulateSms(a.id); setNotify("Demo SMS simulated — code delivered."); } catch { setNotify("Could not deliver the demo SMS — please try again."); } }} className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700">Simulate incoming SMS</button>}
              {a.status === "listening" && !a.code && <button onClick={async () => { if (a.refundable) { try { await cancelActivation(a.id); setNotify(`Activation cancelled — ${fmt(a.price)} refunded to your wallet.`); } catch { setNotify("Cancellation failed — please try again."); } } else { setNotify(`${a.serverName} numbers are non-refundable, so this activation cannot be cancelled.`); } }} className="rounded-lg border border-red-200 px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50">Cancel{a.refundable ? " & refund" : ""}</button>}
            </div>
            <p className="mt-3 truncate text-xs text-slate-400">API link: {a.apiLink}</p>
          </div>);
        })}
      </div>
      <p className="text-xs text-slate-400">Cancellation rules: numbers from the API Server and Real Sim servers are non-refundable. Other numbers with no code can be cancelled within the stated window for a wallet refund.</p>
    </div>
  );
}
