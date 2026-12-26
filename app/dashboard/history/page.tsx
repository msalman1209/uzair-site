"use client";
import Link from "next/link";
import { useStore } from "@/lib/store";
import { fmt } from "@/lib/format";

const TYPE_LABELS: Record<string, string> = {
  topup: "Top-up",
  purchase: "Purchase",
  refund: "Refund",
  referral: "Referral",
};

export default function History() {
  const { transactions, balance } = useStore();
  const spent = transactions.filter((t) => t.type === "purchase").reduce((s, t) => s + Math.abs(t.amount), 0);
  const toppedUp = transactions.filter((t) => t.type === "topup").reduce((s, t) => s + Math.abs(t.amount), 0);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">History</h1>
          <p className="page-sub">Every wallet movement — top-ups, purchases, refunds and referral earnings.</p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-3.5 py-1.5 text-sm font-bold text-white shadow-sm">Balance {fmt(balance)}</span>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {[
          { l: "Total topped up", v: fmt(toppedUp) },
          { l: "Total spent on numbers", v: fmt(spent) },
          { l: "Transactions", v: String(transactions.length) },
        ].map((c) => (
          <div key={c.l} className="card card-hover p-5">
            <p className="text-sm font-medium text-slate-500">{c.l}</p>
            <p className="mt-2 font-display text-[1.7rem] font-bold leading-8 tracking-tight text-slate-900">{c.v}</p>
          </div>
        ))}
      </div>

      <div className="card overflow-hidden">
        {transactions.length === 0 ? (
          <div className="p-10 text-center">
            <p className="font-display text-lg font-bold tracking-tight">No transactions yet</p>
            <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-slate-500">Top up your wallet and buy a number — every movement will be listed here.</p>
            <Link href="/dashboard/wallet" className="btn-primary mt-5">Top up wallet</Link>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-xs uppercase tracking-wider text-slate-400">
                  <th className="px-5 py-3.5 font-semibold">Type</th>
                  <th className="px-5 py-3.5 font-semibold">Detail</th>
                  <th className="px-5 py-3.5 font-semibold">Amount</th>
                  <th className="px-5 py-3.5 font-semibold">Date</th>
                </tr>
              </thead>
              <tbody>
                {transactions.map((t) => (
                  <tr key={t.id} className="border-b border-slate-50 last:border-0 hover:bg-slate-50/60">
                    <td className="px-5 py-3.5">
                      <span className={t.amount >= 0 ? "badge-emerald" : "badge-slate"}>{TYPE_LABELS[t.type] || t.type}</span>
                    </td>
                    <td className="px-5 py-3.5 font-medium text-slate-900">{t.desc}</td>
                    <td className={`px-5 py-3.5 font-bold ${t.amount >= 0 ? "text-emerald-600" : "text-slate-900"}`}>
                      {t.amount >= 0 ? "+" : ""}{fmt(t.amount)}
                    </td>
                    <td className="px-5 py-3.5 text-slate-500">{new Date(t.date).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="text-xs leading-5 text-slate-400">
        Looking for a top-up that has not landed yet? Deposits are credited after operator verification — see{" "}
        <Link href="/dashboard/wallet" className="font-semibold text-indigo-600 hover:text-indigo-700">Wallet</Link>.
      </p>
    </div>
  );
}
