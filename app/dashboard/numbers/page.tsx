"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { fmt, formatRemaining } from "@/lib/format";
import { serverById } from "@/lib/servers";
function copy(text: string, setCopied: (s: string) => void, label: string) { navigator.clipboard?.writeText(text).then(() => setCopied(label)).catch(() => setCopied(label)); }
export default function Numbers() {
  const { activations, cancelActivation, simulateSms, setNotify, demoMode } = useStore();
  const [copied, setCopied] = useState(""); const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick(x => x + 1), 1000); return () => clearInterval(t); }, []);
  useEffect(() => { if (copied) { const t = setTimeout(() => setCopied(""), 2000); return () => clearTimeout(t); } }, [copied]);
  const remaining = (a: { expiresAt: number }) => Math.max(0, Math.floor((a.expiresAt - Date.now()) / 1000));
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">My Numbers</h1>
          <p className="page-sub">Codes appear here in real time. Numbers partly hidden in shared views.</p>
        </div>
        <Link href="/dashboard/buy" className="btn-primary">+ Buy a number</Link>
      </div>

      {copied && (
        <p className="fade-up flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-medium text-white shadow-md">
          <svg className="h-4 w-4 text-emerald-400" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg>
          Copied: {copied}
        </p>
      )}

      {activations.length === 0 ? (
        <div className="card p-10 text-center sm:p-14">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 ring-1 ring-inset ring-indigo-600/10">
            <svg className="h-7 w-7" fill="none" viewBox="0 0 24 24" strokeWidth={1.6} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M10.5 1.5H8.25A2.25 2.25 0 006 3.75v16.5a2.25 2.25 0 002.25 2.25h7.5A2.25 2.25 0 0018 20.25V3.75a2.25 2.25 0 00-2.25-2.25H13.5m-3 0V3h3V1.5m-3 0h3m-3 18.75h3" /></svg>
          </span>
          <p className="mt-4 font-display text-lg font-bold tracking-tight">No numbers yet</p>
          <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-slate-500">Buy your first number — the SMS code will land on its card when it arrives.</p>
          <Link href="/dashboard/buy" className="btn-primary mt-5">Buy a number</Link>
        </div>
      ) : null}

      <div className="grid items-start gap-5 lg:grid-cols-2">
        {activations.map(a => {
          const secs = remaining(a);
          // Progress over the activation's real window (createdAt →
          // expiresAt): days-long rentals and simulated 20-minute
          // numbers both render correctly.
          const windowMs = Math.max(1, a.expiresAt - a.createdAt);
          const pct = Math.min(100, Math.max(0, ((a.expiresAt - Date.now()) / windowMs) * 100));
          const statusBadge = a.status === "received" ? <span className="badge-emerald">✓ Code received</span>
            : a.status === "listening" ? <span className="badge-amber"><span className="live-dot h-1.5 w-1.5 rounded-full bg-amber-500" /> Listening…</span>
            : a.status === "cancelled" ? <span className="badge-red">Cancelled</span>
            : <span className="badge-slate">{a.status}</span>;
          return (
          <div key={a.id} className="card fade-up overflow-hidden">
            <div className={`h-1 ${a.status === "received" ? "bg-emerald-500" : a.status === "listening" ? "bg-amber-400" : a.status === "cancelled" ? "bg-red-400" : "bg-slate-300"}`} />
            <div className="p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 font-display text-sm font-bold text-indigo-700 ring-1 ring-inset ring-indigo-600/10">{a.service.charAt(0)}</span>
                  <div className="min-w-0">
                    <p className="truncate font-display font-bold tracking-tight text-slate-900">{a.service}</p>
                    <p className="truncate text-xs text-slate-400">{a.serverName || serverById(a.server).name} · {a.country}</p>
                  </div>
                </div>
                {statusBadge}
              </div>

              <div className="mt-4 flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50 px-4 py-3">
                <p className="truncate font-mono text-lg font-bold tracking-wide text-slate-900">{a.number}</p>
                <button onClick={() => copy(a.number, setCopied, a.number)} className="shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 shadow-sm transition hover:bg-slate-50" aria-label="Copy number">
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 17.25v3.375c0 .621-.504 1.125-1.125 1.125h-9.75a1.125 1.125 0 01-1.125-1.125V7.875c0-.621.504-1.125 1.125-1.125H6.75a9.06 9.06 0 011.5.124m7.5 10.376h3.375c.621 0 1.125-.504 1.125-1.125V11.25c0-4.46-3.243-8.161-7.5-8.876a9.06 9.06 0 00-1.5-.124H9.375c-.621 0-1.125.504-1.125 1.125v3.5" /></svg>
                </button>
              </div>

              <div className="relative mt-3 overflow-hidden rounded-2xl bg-slate-950 p-4 text-center">
                <div className="pointer-events-none absolute -top-10 left-1/2 h-24 w-64 -translate-x-1/2 rounded-full bg-indigo-600/25 blur-[60px]" />
                <p className="relative text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">SMS code</p>
                {a.code ? (
                  <p className="relative mt-1 font-mono text-3xl font-extrabold tracking-[0.22em] text-emerald-400">{a.code.slice(0, 3)} {a.code.slice(3)}</p>
                ) : (
                  <p className="relative mt-1 font-mono text-3xl font-extrabold tracking-[0.22em] text-slate-700">––– –––</p>
                )}
                <p className="relative mt-1.5 text-xs text-slate-400">{a.code ? "Enter this code in the app to finish verification." : demoMode ? "Waiting for the SMS — a demo code arrives automatically in a few seconds." : "Waiting for the SMS to arrive on this number."}</p>
              </div>

              {(a.status === "listening" || a.status === "received") && (
                <div className="mt-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-500">Expires in <strong className="text-slate-900">{formatRemaining(a.expiresAt - Date.now())}</strong></span>
                    <span className="text-slate-400">{Math.round(pct)}% of window left</span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <div className={`h-full rounded-full transition-all duration-1000 ${pct < 10 ? "bg-red-500" : pct < 25 ? "bg-amber-400" : "bg-emerald-500"}`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              )}

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="text-slate-500">Price <strong className="text-slate-900">{fmt(a.price)}</strong></span>
                <span className="text-xs text-slate-400">{new Date(a.createdAt).toLocaleString()}</span>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                <button onClick={() => copy(a.number, setCopied, a.number)} className="btn-outline !px-3 !py-2">Copy number</button>
                {a.code && <button onClick={() => copy(a.code!, setCopied, a.code!)} className="btn-outline !px-3 !py-2">Copy code</button>}
                <button onClick={() => copy(a.apiLink, setCopied, a.apiLink)} className="btn-outline !px-3 !py-2">Copy API link</button>
                {a.status === "listening" && <button onClick={async () => { try { await simulateSms(a.id); setNotify("Demo SMS simulated — code delivered."); } catch { setNotify("Could not deliver the demo SMS — please try again."); } }} className="btn-success">Simulate incoming SMS</button>}
                {a.status === "listening" && !a.code && <button onClick={async () => { if (a.refundable) { try { await cancelActivation(a.id); setNotify(`Activation cancelled — ${fmt(a.price)} refunded to your wallet.`); } catch { setNotify("Cancellation failed — please try again."); } } else { setNotify(`No automatic refund on ${a.serverName || serverById(a.server).name} — cancellation is subject to provider/server rules, so this activation cannot be cancelled here.`); } }} className="btn-danger-outline">Cancel{a.refundable ? " & refund" : ""}</button>}
              </div>
              <p className="mt-3 truncate font-mono text-[11px] text-slate-400">API link: {a.apiLink}</p>
            </div>
          </div>);
        })}
      </div>
      <p className="rounded-xl bg-slate-50 px-4 py-3 text-xs leading-5 text-slate-400 ring-1 ring-inset ring-slate-200/70">Cancellation rules: there is no automatic refund on any server. Cancellation and any refund are subject to the provider and server rules for that number; where the backend marks a number refundable, cancelling with no code refunds to your wallet.</p>
    </div>
  );
}
