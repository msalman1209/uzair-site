"use client";
import { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { publicApiBase } from "@/lib/api";

const ENDPOINTS: [string, string, string][] = [
  ["GET", "/balance", "Wallet balance"],
  ["GET", "/servers", "List servers"],
  ["GET", "/services?server=ltr1", "Services + prices for a server"],
  ["POST", "/orders", "Buy a number"],
  ["GET", "/orders/{id}", "Order status + code"],
  ["POST", "/orders/{id}/cancel", "Cancel an order (provider/server rules apply)"],
  ["GET", "/numbers", "Your numbers"],
];

export default function Api() {
  const { apiKey, apiKeyMasked, hasApiKey, generateKey, regenerateKey, revokeKey, activations, setNotify, demoMode } = useStore();
  const [copied, setCopied] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [base, setBase] = useState("/api/v1");
  useEffect(() => { setBase(publicApiBase()); }, []);
  const copy = (t: string) => { navigator.clipboard?.writeText(t); setCopied(true); setNotify("Copied to clipboard."); setTimeout(() => setCopied(false), 2000); };
  const masked = apiKeyMasked || (apiKey ? apiKey.slice(0, 8) + "••••••••••••••••" + apiKey.slice(-4) : "");
  const curl = `curl "${base}/balance" \\\n  -H "X-API-Key: YOUR_API_KEY"`;
  const act = async (fn: () => Promise<void>, msg: string) => {
    setBusy(true);
    try { await fn(); setNotify(msg); }
    catch (e) { setNotify(e instanceof Error ? e.message : "Request failed — please try again."); }
    finally { setBusy(false); }
  };
  return (
    <div className="space-y-6 pb-2">
      <div>
        <h1 className="page-title">API Access</h1>
        <p className="page-sub">One key covers all five servers, so your panel, bot or script can buy numbers and read incoming codes on its own.{demoMode ? " Demo mode — keys here are simulated." : ""}</p>
      </div>
      <div className="card overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="section-title">Your API key</h2>
            {hasApiKey
              ? <span className="badge-emerald"><span className="live-dot h-1.5 w-1.5 rounded-full bg-emerald-500" /> Active</span>
              : <span className="badge-slate">No key yet</span>}
          </div>
        </div>
        <div className="p-5 sm:p-6">
          {!hasApiKey ? (
            <div className="rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50 p-8 text-center">
              <p className="text-sm font-semibold text-slate-900">No API key yet</p>
              <p className="mx-auto mt-1 max-w-md text-sm leading-6 text-slate-500">Generate a key to use the public API. Keep it secret — anyone with it can spend your wallet balance.</p>
              <button disabled={busy} onClick={() => act(generateKey, "API key generated.")} className="btn-primary mt-4 disabled:opacity-50">{busy ? "Generating…" : "Generate API key"}</button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3.5 font-mono text-sm font-medium text-slate-800">
                <span className="min-w-0 flex-1 break-all">{showKey && apiKey ? apiKey : masked}</span>
                <span className="flex shrink-0 flex-wrap gap-2">
                  <button onClick={() => setShowKey(!showKey)} disabled={!apiKey} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-sans text-xs font-semibold text-slate-700 shadow-sm transition hover:border-indigo-300 hover:text-indigo-700 disabled:opacity-50">{showKey ? "Hide" : "Show"}</button>
                  <button onClick={() => apiKey && copy(apiKey)} disabled={!apiKey} className="rounded-lg bg-indigo-600 px-3 py-1.5 font-sans text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50">Copy key</button>
                  <button disabled={busy} onClick={() => { if (confirm("Regenerate your API key? The old key will stop working immediately.")) void act(regenerateKey, "New API key generated. Update your tools."); }} className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 font-sans text-xs font-semibold text-amber-700 transition hover:bg-amber-100 disabled:opacity-50">Regenerate</button>
                  <button disabled={busy} onClick={() => { if (confirm("Revoke your API key? Tools using it will stop working until you generate a new one.")) void act(revokeKey, "API key revoked."); }} className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 font-sans text-xs font-semibold text-red-700 transition hover:bg-red-100 disabled:opacity-50">Revoke</button>
                </span>
              </div>
              {!apiKey && <p className="mt-2 text-xs text-slate-400">Only the masked key is shown after reload — regenerate if you lost the full key.</p>}
              {copied && <p className="mt-2 text-xs font-medium text-emerald-600">Copied to clipboard</p>}
              <p className="mt-3 text-xs leading-5 text-slate-400">Keep this key secret. Anyone with it can spend your wallet balance.</p>
            </>
          )}
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-4 sm:px-6"><h2 className="section-title">Quick start</h2></div>
        <div className="p-5 sm:p-6">
          <p className="text-sm text-slate-500">Base URL <span className="font-mono font-semibold text-slate-900">{base}</span> — send your key in the <span className="font-mono font-semibold text-slate-900">X-API-Key</span> header.</p>
          <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-slate-50">
            <div className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-2.5">
              <span className="flex gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-red-400/80" /><span className="h-2.5 w-2.5 rounded-full bg-amber-400/80" /><span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" /></span>
              <button onClick={() => copy(curl)} className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 shadow-sm transition hover:border-indigo-300 hover:text-indigo-700">Copy</button>
            </div>
            <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-slate-700">{curl}</pre>
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-sm">
              <thead><tr className="border-b border-slate-100 bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
                <th className="px-3 py-3 pr-4 font-semibold">Method</th><th className="px-3 py-3 pr-4 font-semibold">Endpoint</th><th className="px-3 py-3 font-semibold">What it does</th>
              </tr></thead>
              <tbody>
                {ENDPOINTS.map(([m, path, desc]) => (
                  <tr key={m + path} className="border-b border-slate-50 transition last:border-0 hover:bg-slate-50/60">
                    <td className="px-3 py-3 pr-4"><span className={m === "GET" ? "badge-indigo" : "badge-amber"}>{m}</span></td>
                    <td className="px-3 py-3 pr-4 font-mono text-[13px] font-semibold text-slate-900">{path}</td>
                    <td className="px-3 py-3 text-slate-500">{desc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="mt-4 list-disc space-y-1.5 pl-5 text-sm leading-6 text-slate-500">
            <li>Order statuses: <span className="font-mono text-slate-900">waiting</span>, <span className="font-mono text-slate-900">received</span>, <span className="font-mono text-slate-900">expired</span>, <span className="font-mono text-slate-900">cancelled</span>.</li>
            <li>Rate limit: 60 requests per minute per key.</li>
            <li>Poll <span className="font-mono text-slate-900">GET /orders/{"{id}"}</span> about every 5 seconds until the status is <span className="font-mono text-slate-900">received</span>.</li>
            <li>There is no automatic refund — cancellation is subject to provider/server rules.</li>
          </ul>
        </div>
      </div>

      <div className="card p-5 sm:p-6">
        <h2 className="section-title">Per-number API links</h2>
        <p className="mt-1 text-sm text-slate-500">Every number also has its own link. Open it to get that number&apos;s latest code.</p>
        {activations.length === 0 ? (
          <div className="mt-4 rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50 p-8 text-center">
            <p className="text-sm font-semibold text-slate-900">No numbers yet</p>
            <p className="mt-1 text-sm text-slate-500">Buy one and its API link will appear here and on its card.</p>
          </div>
        ) : (
          <ul className="mt-4 divide-y divide-slate-100">
            {activations.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
                <span className="flex min-w-0 items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 font-display text-xs font-bold text-indigo-700 ring-1 ring-inset ring-indigo-600/10">{a.service.charAt(0)}</span>
                  <span className="text-sm"><strong className="font-semibold text-slate-900">{a.service}</strong> <span className="font-mono text-xs text-slate-500">· {a.number}</span></span>
                </span>
                <button onClick={() => copy(a.apiLink)} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-semibold text-indigo-600 shadow-sm transition hover:border-indigo-300 hover:text-indigo-700">Copy link</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
