"use client";
import { useState } from "react";
import { useStore } from "@/lib/store";
import { API_URL } from "@/lib/api";
export default function Api() {
  const { apiKey, regenerateKey, activations, setNotify } = useStore();
  const [copied, setCopied] = useState(""); const [showKey, setShowKey] = useState(false);
  const copy = (t: string) => { navigator.clipboard?.writeText(t); setCopied(t.slice(0, 20)); setNotify("Copied to clipboard."); setTimeout(() => setCopied(""), 2000); };
  const masked = apiKey.slice(0, 8) + "••••••••••••••••" + apiKey.slice(-4);
  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-bold">API Access</h1><p className="text-sm text-slate-500">One key covers all four servers, so your panel, bot or script can buy numbers and read incoming codes on its own.</p></div>
      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <h2 className="font-bold">Your API key</h2>
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-4 py-3 font-mono text-sm break-all"><span>{showKey ? apiKey : masked}</span>
          <button onClick={() => setShowKey(!showKey)} className="ml-auto rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold">{showKey ? "Hide" : "Show"}</button>
          <button onClick={() => copy(apiKey)} className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white">Copy key</button>
          <button onClick={async () => { if (confirm("Regenerate your API key? The old key will stop working immediately.")) { await regenerateKey(); setNotify("New API key generated. Update your tools."); } }} className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-600">Regenerate</button></div>
        {copied && <p className="mt-2 text-xs text-emerald-600">Copied ✓</p>}
        <p className="mt-2 text-xs text-slate-400">Keep this key secret. Anyone with it can spend your wallet balance.</p>
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <h2 className="font-bold">Example — read the latest code</h2>
        <pre className="mt-3 overflow-x-auto rounded-xl bg-slate-950 p-4 text-xs leading-relaxed text-emerald-300">{`curl "${API_URL}/api/v1/numbers" -H "X-API-Key: ${apiKey.slice(0, 12)}…"`}</pre>
        <p className="mt-2 text-sm text-slate-500">Codes arrive in your tool the moment they land — no tab to babysit.</p>
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <h2 className="font-bold">Per-number API links</h2><p className="mt-1 text-sm text-slate-500">Every premium number also has its own shareable link. Open the link and you get that number&apos;s latest code.</p>
        {activations.length === 0 ? <p className="mt-3 text-sm text-slate-400">No numbers yet — buy one and its API link will appear here and on its card.</p> :
          <ul className="mt-3 space-y-2">{activations.map(a => <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm"><span><strong>{a.service}</strong> · {a.number}</span><button onClick={() => copy(a.apiLink)} className="font-semibold text-indigo-600">Copy link</button></li>)}</ul>}
      </div>
    </div>
  );
}
