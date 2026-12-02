"use client";
import { useState } from "react";
import { useStore } from "@/lib/store";
import { fmt } from "@/lib/data";
const METHODS = [
  { id: "USDT (TRC20)", addr: "TQa1xDemoAddress9f8K2mP7vL4wX6yZ3bN8cR1tU", note: "Tron network — fastest" },
  { id: "BTC", addr: "bc1qdemoaddress7x9k2m4p6w8y3z5v1n0qrstuvwx", note: "Bitcoin network" },
  { id: "ETH", addr: "0xDemoAddress9f8K2mP7vL4wX6yZ3bN8cR1tU5sW2q", note: "Ethereum network" },
];
export default function Wallet() {
  const { balance, topUp, transactions, setNotify } = useStore();
  const [show, setShow] = useState(false); const [method, setMethod] = useState(METHODS[0]); const [amount, setAmount] = useState("10"); const [copied, setCopied] = useState(false);
  const confirm = async () => { const v = parseFloat(amount); if (!v || v < 1) { setNotify("Enter an amount of at least $1.00."); return; } try { await topUp(v, method.id); setNotify(`${fmt(v)} credited to your wallet via ${method.id} (demo).`); setShow(false); } catch { setNotify("Top-up failed — please try again."); } };
  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-bold">Wallet</h1><p className="text-sm text-slate-500">Top up with crypto, spend only on numbers you use. No subscription.</p></div>
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="rounded-2xl bg-slate-950 p-6 text-white lg:col-span-1"><p className="text-sm text-slate-400">Current balance</p><p className="mt-1 text-4xl font-extrabold">{fmt(balance)}</p><p className="mt-2 text-sm text-slate-400">Prices are final — fees are shown before you confirm, never added after.</p><button onClick={() => setShow(true)} className="mt-5 w-full rounded-lg bg-indigo-600 py-3 font-semibold hover:bg-indigo-500">+ Top up wallet</button></div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-2"><h2 className="font-bold">Transaction history</h2>
          {transactions.length === 0 ? <p className="mt-3 text-sm text-slate-500">No transactions yet.</p> : <div className="mt-3 overflow-x-auto"><table className="w-full min-w-96 text-sm"><thead><tr className="border-b border-slate-100 text-left text-slate-400"><th className="py-2">Description</th><th className="py-2">Date</th><th className="py-2 text-right">Amount</th></tr></thead><tbody>{transactions.map(t => <tr key={t.id} className="border-b border-slate-50"><td className="py-2.5">{t.desc}</td><td className="py-2.5 text-slate-500">{new Date(t.date).toLocaleString()}</td><td className={`py-2.5 text-right font-bold ${t.amount >= 0 ? "text-emerald-600" : ""}`}>{t.amount >= 0 ? "+" : ""}{fmt(t.amount)}</td></tr>)}</tbody></table></div>}
        </div>
      </div>
      {show && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 sm:items-center" onClick={() => setShow(false)}>
          <div className="w-full max-w-md rounded-2xl bg-white p-6" onClick={e => e.stopPropagation()}>
            <h2 className="text-lg font-bold">Top up wallet</h2><p className="text-sm text-slate-500">Send crypto to the address below, then confirm. Demo only — no real payment is processed.</p>
            <div className="mt-4 flex gap-2">{METHODS.map(m => <button key={m.id} onClick={() => setMethod(m)} className={`rounded-lg px-3 py-2 text-sm font-semibold ${method.id === m.id ? "bg-slate-900 text-white" : "bg-slate-100"}`}>{m.id.split(" ")[0]}</button>)}</div>
            <label className="mt-4 block text-sm font-medium">Amount (USD)<input type="number" min={1} value={amount} onChange={e => setAmount(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5" /></label>
            <div className="mt-3 flex gap-2"><button onClick={() => setAmount("10")} className="rounded-lg bg-slate-100 px-3 py-1.5 text-sm">$10</button><button onClick={() => setAmount("25")} className="rounded-lg bg-slate-100 px-3 py-1.5 text-sm">$25</button><button onClick={() => setAmount("50")} className="rounded-lg bg-slate-100 px-3 py-1.5 text-sm">$50</button><button onClick={() => setAmount("100")} className="rounded-lg bg-slate-100 px-3 py-1.5 text-sm">$100</button></div>
            <p className="mt-4 text-sm font-medium">{method.id} — {method.note}</p>
            <div className="mt-1 flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2.5 font-mono text-xs break-all">{method.addr}<button onClick={() => { navigator.clipboard?.writeText(method.addr); setCopied(true); setTimeout(() => setCopied(false), 2000); }} className="ml-auto shrink-0 rounded bg-slate-900 px-2 py-1 font-sans font-semibold text-white">{copied ? "Copied ✓" : "Copy"}</button></div>
            <p className="mt-2 text-xs text-slate-400">Send exactly {fmt(parseFloat(amount) || 0)} worth of {method.id.split(" ")[0]}. Your balance is credited as soon as the transfer confirms.</p>
            <div className="mt-5 flex gap-2"><button onClick={confirm} className="flex-1 rounded-lg bg-indigo-600 py-3 font-semibold text-white hover:bg-indigo-700">I have paid — credit {fmt(parseFloat(amount) || 0)}</button><button onClick={() => setShow(false)} className="rounded-lg border border-slate-200 px-4 py-3 font-medium">Cancel</button></div>
          </div>
        </div>
      )}
    </div>
  );
}
