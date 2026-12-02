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
      <div>
        <h1 className="page-title">Wallet</h1>
        <p className="page-sub">Top up with crypto, spend only on numbers you use. No subscription.</p>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-3">
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 p-6 text-white shadow-lift lg:col-span-1">
          <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-indigo-600/40 blur-[70px]" />
          <div className="pointer-events-none absolute -bottom-12 -left-6 h-32 w-32 rounded-full bg-violet-600/25 blur-[60px]" />
          <div className="relative">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-slate-400">Current balance</p>
              <span className="badge !bg-white/10 !text-emerald-300 !ring-white/10"><span className="live-dot h-1.5 w-1.5 rounded-full bg-emerald-400" /> Active</span>
            </div>
            <p className="mt-2 font-display text-4xl font-extrabold tracking-tight sm:text-[2.6rem]">{fmt(balance)}</p>
            <p className="mt-2 text-sm leading-6 text-slate-400">Prices are final — fees are shown before you confirm, never added after.</p>
            <button onClick={() => setShow(true)} className="btn-primary mt-6 w-full !py-3">+ Top up wallet</button>
            <p className="mt-3 text-center text-xs text-slate-500">USDT · BTC · ETH accepted</p>
          </div>
        </div>

        <div className="card p-5 sm:p-6 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="section-title">Transaction history</h2>
            <span className="text-xs font-medium text-slate-400">{transactions.length} transaction{transactions.length === 1 ? "" : "s"}</span>
          </div>
          {transactions.length === 0 ? (
            <div className="mt-5 rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/60 p-8 text-center">
              <p className="text-sm font-semibold text-slate-900">No transactions yet</p>
              <p className="mt-1 text-sm text-slate-500">Top up your wallet or buy a number to see history here.</p>
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[28rem] text-sm">
                <thead>
                  <tr className="border-b border-slate-100 text-left text-xs uppercase tracking-wider text-slate-400">
                    <th className="pb-2.5 font-semibold">Description</th>
                    <th className="pb-2.5 font-semibold">Date</th>
                    <th className="pb-2.5 text-right font-semibold">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {transactions.map(t => (
                    <tr key={t.id} className="border-b border-slate-50 last:border-0">
                      <td className="py-3 pr-3">
                        <span className="flex items-center gap-2.5">
                          <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${t.amount >= 0 ? "bg-emerald-50 text-emerald-600" : "bg-slate-100 text-slate-500"}`}>{t.amount >= 0 ? "+" : "−"}</span>
                          <span className="font-medium text-slate-900">{t.desc}</span>
                        </span>
                      </td>
                      <td className="py-3 pr-3 text-slate-500">{new Date(t.date).toLocaleString()}</td>
                      <td className={`py-3 text-right font-display font-bold ${t.amount >= 0 ? "text-emerald-600" : "text-slate-900"}`}>{t.amount >= 0 ? "+" : ""}{fmt(t.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {show && (
        <div className="fade-up fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-4 backdrop-blur-sm sm:items-center" onClick={() => setShow(false)}>
          <div className="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-start justify-between bg-slate-950 px-6 py-5 text-white">
              <div>
                <h2 className="font-display text-lg font-bold tracking-tight">Top up wallet</h2>
                <p className="mt-0.5 text-sm text-slate-400">Send crypto to the address below, then confirm. Demo only — no real payment is processed.</p>
              </div>
              <button onClick={() => setShow(false)} className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-white" aria-label="Close">
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>
            <div className="p-6">
              <div className="flex gap-2">
                {METHODS.map(m => (
                  <button key={m.id} onClick={() => setMethod(m)} className={`flex-1 rounded-xl px-3 py-2.5 text-sm font-semibold transition-all ${method.id === m.id ? "bg-slate-900 text-white shadow-sm" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>{m.id.split(" ")[0]}</button>
                ))}
              </div>
              <label className="label mt-5">Amount (USD)
                <span className="relative mt-1.5 block">
                  <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-semibold text-slate-400">$</span>
                  <input type="number" min={1} value={amount} onChange={e => setAmount(e.target.value)} className="input !pl-8 !text-base !font-semibold" />
                </span>
              </label>
              <div className="mt-3 flex gap-2">
                {["10", "25", "50", "100"].map(v => (
                  <button key={v} onClick={() => setAmount(v)} className={`rounded-full px-3.5 py-1.5 text-sm font-semibold transition-all ${amount === v ? "bg-indigo-600 text-white shadow-sm" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>${v}</button>
                ))}
              </div>
              <p className="mt-5 text-sm font-semibold text-slate-900">{method.id} <span className="font-normal text-slate-400">— {method.note}</span></p>
              <div className="mt-2 flex items-center gap-2 rounded-xl bg-slate-950 px-3.5 py-3 font-mono text-xs break-all text-emerald-300">
                <span className="min-w-0 flex-1">{method.addr}</span>
                <button onClick={() => { navigator.clipboard?.writeText(method.addr); setCopied(true); setTimeout(() => setCopied(false), 2000); }} className="ml-auto shrink-0 rounded-lg bg-white px-2.5 py-1.5 font-sans text-xs font-semibold text-slate-900 transition hover:bg-slate-100">{copied ? "Copied ✓" : "Copy"}</button>
              </div>
              <p className="mt-2.5 text-xs leading-5 text-slate-400">Send exactly {fmt(parseFloat(amount) || 0)} worth of {method.id.split(" ")[0]}. Your balance is credited as soon as the transfer confirms.</p>
              <div className="mt-6 flex gap-2">
                <button onClick={confirm} className="btn-primary flex-1 !py-3">I have paid — credit {fmt(parseFloat(amount) || 0)}</button>
                <button onClick={() => setShow(false)} className="btn-outline !px-5 !py-3">Cancel</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
