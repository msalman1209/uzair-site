"use client";
import { useState } from "react";
import { useStore } from "@/lib/store";
import { API_URL } from "@/lib/api";
export default function Api() {
  const { apiKey, regenerateKey, activations, setNotify } = useStore();
  const [copied, setCopied] = useState(""); const [showKey, setShowKey] = useState(false);
  const copy = (t: string) => { navigator.clipboard?.writeText(t); setCopied(t.slice(0, 20)); setNotify("Copied to clipboard."); setTimeout(() => setCopied(""), 2000); };
  const masked = apiKey.slice(0, 8) + "••••••••••••••••" + apiKey.slice(-4);
  const curl = `curl "${API_URL}/api/v1/numbers" -H "X-API-Key: ${apiKey.slice(0, 12)}…"`;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">API Access</h1>
        <p className="page-sub">One key covers all four servers, so your panel, bot or script can buy numbers and read incoming codes on its own.</p>
      </div>

      <div className="card overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="section-title">Your API key</h2>
            <span className="badge-emerald"><span className="live-dot h-1.5 w-1.5 rounded-full bg-emerald-500" /> Active</span>
          </div>
        </div>
        <div className="p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-950 px-4 py-3.5 font-mono text-sm text-emerald-300 shadow-inner">
            <span className="min-w-0 flex-1 break-all">{showKey ? apiKey : masked}</span>
            <span className="flex shrink-0 gap-2">
              <button onClick={() => setShowKey(!showKey)} className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 font-sans text-xs font-semibold text-white transition hover:bg-white/10">{showKey ? "Hide" : "Show"}</button>
              <button onClick={() => copy(apiKey)} className="rounded-lg bg-white px-3 py-1.5 font-sans text-xs font-semibold text-slate-900 transition hover:bg-slate-100">Copy key</button>
              <button onClick={async () => { if (confirm("Regenerate your API key? The old key will stop working immediately.")) { await regenerateKey(); setNotify("New API key generated. Update your tools."); } }} className="rounded-lg border border-red-400/40 bg-red-500/10 px-3 py-1.5 font-sans text-xs font-semibold text-red-300 transition hover:bg-red-500/20">Regenerate</button>
            </span>
          </div>
          {copied && <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-emerald-600">
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg>
            Copied to clipboard
          </p>}
          <p className="mt-3 flex items-start gap-2 text-xs leading-5 text-slate-400">
            <svg className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" /></svg>
            Keep this key secret. Anyone with it can spend your wallet balance.
          </p>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-4 sm:px-6"><h2 className="section-title">Example — read the latest code</h2></div>
        <div className="p-5 sm:p-6">
          <div className="overflow-hidden rounded-xl bg-slate-950 shadow-inner">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5">
              <span className="flex gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-red-400/80" /><span className="h-2.5 w-2.5 rounded-full bg-amber-400/80" /><span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" /></span>
              <button onClick={() => copy(curl)} className="rounded-md bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-white/20">Copy</button>
            </div>
            <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-emerald-300">{curl}</pre>
          </div>
          <p className="mt-3 text-sm text-slate-500">Codes arrive in your tool the moment they land — no tab to babysit.</p>
        </div>
      </div>

      <div className="card p-5 sm:p-6">
        <h2 className="section-title">Per-number API links</h2>
        <p className="mt-1 text-sm text-slate-500">Every premium number also has its own shareable link. Open the link and you get that number&apos;s latest code.</p>
        {activations.length === 0 ? (
          <div className="mt-4 rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/60 p-6 text-center">
            <p className="text-sm font-semibold text-slate-900">No numbers yet</p>
            <p className="mt-1 text-sm text-slate-500">Buy one and its API link will appear here and on its card.</p>
          </div>
        ) : (
          <ul className="mt-4 divide-y divide-slate-100">
            {activations.map(a => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
                <span className="flex min-w-0 items-center gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-50 font-display text-xs font-bold text-indigo-700">{a.service.charAt(0)}</span>
                  <span className="text-sm"><strong className="font-semibold text-slate-900">{a.service}</strong> <span className="font-mono text-xs text-slate-500">· {a.number}</span></span>
                </span>
                <button onClick={() => copy(a.apiLink)} className="inline-flex items-center gap-1 text-sm font-semibold text-indigo-600 hover:text-indigo-700">Copy link
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 17.25v3.375c0 .621-.504 1.125-1.125 1.125h-9.75a1.125 1.125 0 01-1.125-1.125V7.875c0-.621.504-1.125 1.125-1.125H6.75a9.06 9.06 0 011.5.124m7.5 10.376h3.375c.621 0 1.125-.504 1.125-1.125V11.25c0-4.46-3.243-8.161-7.5-8.876a9.06 9.06 0 00-1.5-.124H9.375c-.621 0-1.125.504-1.125 1.125v3.5" /></svg>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
